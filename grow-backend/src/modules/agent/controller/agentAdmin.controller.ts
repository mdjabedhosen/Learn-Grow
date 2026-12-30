import { Request, Response } from "express";
import { Types } from "mongoose";
import { Order } from "@/modules/order/model/order.model";
import { approveOrderService, rejectOrderService } from "@/modules/order/service/order.service";
import {
  AGENT_SCOPES,
  AgentApiKey,
} from "../model/agentApiKey.model.js";
import { AgentAuditLog } from "../model/agentAuditLog.model.js";
import { AgentLead } from "../model/agentLead.model.js";
import {
  AGENT_WEBHOOK_EVENTS,
  AgentWebhook,
} from "../model/agentWebhook.model.js";
import { TrialSlot } from "../model/trialSlot.model.js";
import {
  generateRawAgentKey,
  writeAgentAuditLog,
} from "../middleware/agentAuth.middleware.js";
import {
  generateWebhookSecret,
  sendTestWebhook,
  validateWebhookTargetUrl,
} from "../service/agentWebhook.service.js";

// ---------------------------------------------------------------------------
// API Key Management (Admin UI only)
// ---------------------------------------------------------------------------
export const listAgentKeysAdmin = async (_req: Request, res: Response) => {
  try {
    const keys = await AgentApiKey.find({})
      .select("-keyHash")
      .populate("createdBy", "name email")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, data: keys });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to list keys" });
  }
};

export const createAgentKeyAdmin = async (req: Request, res: Response) => {
  try {
    const name = (req.body?.name || "").trim();
    const environment = req.body?.environment === "staging" ? "staging" : "live";
    const notes = (req.body?.notes || "").trim();
    if (!name) {
      return res.status(400).json({ success: false, message: "Key name is required" });
    }

    const { rawKey, keyPrefix, keyHash } = generateRawAgentKey(environment);
    const created = await AgentApiKey.create({
      name,
      keyPrefix,
      keyHash,
      environment,
      scopes: [...AGENT_SCOPES],
      isActive: true,
      notes,
      createdBy: req.userId ? new Types.ObjectId(req.userId) : undefined,
    });

    await writeAgentAuditLog({
      action: "admin.key.create",
      statusCode: 201,
      isTest: environment === "staging",
      metadata: {
        keyId: created._id.toString(),
        keyPrefix,
        actorName: req.userEmail || req.userId,
      },
    });

    return res.status(201).json({
      success: true,
      message: "Agent API key created. Copy the raw token now — it will never be shown again.",
      data: {
        _id: created._id,
        name: created.name,
        keyPrefix: created.keyPrefix,
        environment: created.environment,
        scopes: created.scopes,
        isActive: created.isActive,
        rawKey,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to create API key" });
  }
};

export const rotateAgentKeyAdmin = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const oldKey = await AgentApiKey.findById(id);
    if (!oldKey) {
      return res.status(404).json({ success: false, message: "API key not found" });
    }

    const { rawKey, keyPrefix, keyHash } = generateRawAgentKey(oldKey.environment);
    oldKey.isActive = false;
    oldKey.revokedAt = new Date();
    await oldKey.save();

    const newKey = await AgentApiKey.create({
      name: oldKey.name,
      keyPrefix,
      keyHash,
      environment: oldKey.environment,
      scopes: oldKey.scopes,
      isActive: true,
      rotatedFromId: oldKey._id,
      notes: oldKey.notes,
      createdBy: req.userId ? new Types.ObjectId(req.userId) : oldKey.createdBy,
    });

    await writeAgentAuditLog({
      action: "admin.key.rotate",
      statusCode: 200,
      isTest: oldKey.environment === "staging",
      metadata: {
        oldKeyId: oldKey._id.toString(),
        newKeyId: newKey._id.toString(),
        newPrefix: keyPrefix,
        actorName: req.userEmail || req.userId,
      },
    });

    return res.status(200).json({
      success: true,
      message: "API key rotated cleanly. Old key revoked immediately.",
      data: {
        _id: newKey._id,
        name: newKey.name,
        keyPrefix: newKey.keyPrefix,
        environment: newKey.environment,
        isActive: newKey.isActive,
        rawKey,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to rotate key" });
  }
};

export const toggleAgentKeyAdmin = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const key = await AgentApiKey.findById(id);
    if (!key) return res.status(404).json({ success: false, message: "API key not found" });
    if (key.revokedAt) {
      return res.status(400).json({
        success: false,
        message: "Permanently revoked keys cannot be re-enabled; create or rotate instead.",
      });
    }
    key.isActive = !key.isActive;
    await key.save();

    await writeAgentAuditLog({
      action: "admin.key.toggle",
      statusCode: 200,
      isTest: key.environment === "staging",
      metadata: { keyId: id, isActive: key.isActive, actorName: req.userEmail || req.userId },
    });

    return res.status(200).json({ success: true, data: key });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to toggle key" });
  }
};

export const revokeAgentKeyAdmin = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const key = await AgentApiKey.findByIdAndUpdate(
      id,
      { isActive: false, revokedAt: new Date() },
      { new: true }
    ).select("-keyHash");
    if (!key) return res.status(404).json({ success: false, message: "API key not found" });

    await writeAgentAuditLog({
      action: "admin.key.revoke",
      statusCode: 200,
      isTest: key.environment === "staging",
      metadata: { keyId: id, actorName: req.userEmail || req.userId },
    });

    return res.status(200).json({ success: true, message: "API key permanently revoked", data: key });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to revoke key" });
  }
};

// ---------------------------------------------------------------------------
// Outbound HMAC Webhook Management (Admin UI only)
// ---------------------------------------------------------------------------
export const listAgentWebhooksAdmin = async (_req: Request, res: Response) => {
  try {
    const hooks = await AgentWebhook.find({})
      .select("-signingSecret")
      .sort({ createdAt: -1 })
      .lean();
    return res.status(200).json({ success: true, data: hooks });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to list webhooks" });
  }
};

export const createAgentWebhookAdmin = async (req: Request, res: Response) => {
  try {
    const name = (req.body?.name || "WhatsApp Agent Webhook").trim();
    const url = (req.body?.url || "").trim();
    const environment = ["live", "staging", "all"].includes(req.body?.environment)
      ? req.body.environment
      : "all";
    const onlyAgentOrders = req.body?.onlyAgentOrders !== false;
    const requestedEvents = Array.isArray(req.body?.events)
      ? req.body.events.filter((e: string) => (AGENT_WEBHOOK_EVENTS as readonly string[]).includes(e))
      : [...AGENT_WEBHOOK_EVENTS];

    if (!url) {
      return res.status(400).json({ success: false, message: "Webhook URL is required" });
    }
    await validateWebhookTargetUrl(url);

    const { signingSecret, secretPrefix } = generateWebhookSecret();
    const hook = await AgentWebhook.create({
      name,
      url,
      signingSecret,
      secretPrefix,
      events: requestedEvents.length > 0 ? requestedEvents : [...AGENT_WEBHOOK_EVENTS],
      environment,
      onlyAgentOrders,
      isActive: true,
      createdBy: req.userId ? new Types.ObjectId(req.userId) : undefined,
    });

    return res.status(201).json({
      success: true,
      message: "Webhook registered. Save the HMAC signing secret now — it will not be displayed again.",
      data: {
        _id: hook._id,
        name: hook.name,
        url: hook.url,
        secretPrefix: hook.secretPrefix,
        signingSecret,
        events: hook.events,
        environment: hook.environment,
        onlyAgentOrders: hook.onlyAgentOrders,
        isActive: hook.isActive,
      },
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, message: err?.message || "Failed to create webhook" });
  }
};

export const toggleAgentWebhookAdmin = async (req: Request, res: Response) => {
  try {
    const hook = await AgentWebhook.findById(req.params.id);
    if (!hook) return res.status(404).json({ success: false, message: "Webhook not found" });
    hook.isActive = !hook.isActive;
    await hook.save();
    return res.status(200).json({ success: true, data: hook });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to toggle webhook" });
  }
};

export const deleteAgentWebhookAdmin = async (req: Request, res: Response) => {
  try {
    const deleted = await AgentWebhook.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: "Webhook not found" });
    return res.status(200).json({ success: true, message: "Webhook deleted" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to delete webhook" });
  }
};

export const testAgentWebhookAdmin = async (req: Request, res: Response) => {
  try {
    const event = req.body?.event === "order.rejected" ? "order.rejected" : "order.verified";
    const result = await sendTestWebhook(req.params.id, event);
    return res.status(result.ok ? 200 : 502).json({
      success: result.ok,
      statusCode: result.statusCode,
      error: result.error || null,
      message: result.ok
        ? `Test HMAC webhook delivered (HTTP ${result.statusCode}).`
        : `Webhook delivery failed: ${result.error}`,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to send test webhook" });
  }
};

// ---------------------------------------------------------------------------
// Audit Logs, Trial Slots & Staging Test Orders (Admin UI)
// ---------------------------------------------------------------------------
export const listAgentAuditLogsAdmin = async (req: Request, res: Response) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 40));
    const filter: any = {};
    if (req.query.environment && ["live", "staging"].includes(String(req.query.environment))) {
      filter.environment = String(req.query.environment);
    }
    if (req.query.action) {
      filter.action = String(req.query.action);
    }

    const [logs, total] = await Promise.all([
      AgentAuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AgentAuditLog.countDocuments(filter),
    ]);
    return res.status(200).json({
      success: true,
      data: logs,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to fetch audit logs" });
  }
};

export const listStagingOrdersAdmin = async (_req: Request, res: Response) => {
  try {
    const orders = await Order.find({
      $or: [{ isTest: true }, { agentSource: "whatsapp_agent_staging" }],
    })
      .populate("courseId", "title")
      .populate("comboId", "name")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    return res.status(200).json({ success: true, data: orders });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to list staging orders" });
  }
};

export const decideStagingOrderAdmin = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const action = req.body?.action === "reject" ? "reject" : "approve";
    const order = await Order.findById(id).lean();
    if (!order || (!(order as any).isTest && (order as any).agentSource !== "whatsapp_agent_staging")) {
      return res.status(404).json({ success: false, message: "Staging test order not found" });
    }
    const result =
      action === "approve" ? await approveOrderService(id) : await rejectOrderService(id);
    return res.status(result.success ? 200 : 400).json(result);
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to process staging order" });
  }
};

export const listTrialSlotsAdmin = async (_req: Request, res: Response) => {
  try {
    const slots = await TrialSlot.find({})
      .populate("instructorId", "name")
      .sort({ startAt: 1 })
      .lean();
    return res.status(200).json({ success: true, data: slots });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to load trial slots" });
  }
};

export const createTrialSlotAdmin = async (req: Request, res: Response) => {
  try {
    const { startAt, endAt, program, capacity, instructorName, label } = req.body || {};
    if (!startAt) {
      return res.status(400).json({ success: false, message: "startAt is required" });
    }
    const start = new Date(startAt);
    if (isNaN(start.getTime())) {
      return res.status(400).json({ success: false, message: "Invalid startAt date" });
    }
    const end = endAt ? new Date(endAt) : new Date(start.getTime() + 45 * 60 * 1000);
    const slot = await TrialSlot.create({
      label: label || "",
      startAt: start,
      endAt: end,
      program: ["python", "robotics", "any"].includes(program) ? program : "any",
      capacity: Math.max(1, Number(capacity) || 1),
      instructorName: instructorName || "",
      createdBy: req.userId ? new Types.ObjectId(req.userId) : undefined,
    });
    return res.status(201).json({ success: true, data: slot });
  } catch (err: any) {
    return res.status(400).json({ success: false, message: err?.message || "Failed to create trial slot" });
  }
};

export const deleteTrialSlotAdmin = async (req: Request, res: Response) => {
  try {
    const deleted = await TrialSlot.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: "Slot not found" });
    return res.status(200).json({ success: true, message: "Trial slot deleted" });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to delete slot" });
  }
};

export const listAgentLeadsAdmin = async (_req: Request, res: Response) => {
  try {
    const leads = await AgentLead.find({}).sort({ createdAt: -1 }).limit(100).lean();
    return res.status(200).json({ success: true, data: leads });
  } catch (err: any) {
    return res.status(500).json({ success: false, message: err?.message || "Failed to list agent leads" });
  }
};
