import crypto from "crypto";
import { ENV } from "@/config/env";
import { assertSafeUrl } from "@/utils/safeFetch";
import { Order } from "@/modules/order/model/order.model";
import { AgentWebhook, AgentWebhookEvent } from "../model/agentWebhook.model.js";
import { writeAgentAuditLog } from "../middleware/agentAuth.middleware.js";
import { resolveCourseKey } from "./agentPricing.service.js";

export function signWebhookPayload(
  secret: string,
  timestamp: string,
  rawBody: string
): { signature: string; signatureRaw: string } {
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const sigRaw = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  return {
    signature: `sha256=${sig}`,
    signatureRaw: `sha256=${sigRaw}`,
  };
}

export function generateWebhookSecret(): {
  signingSecret: string;
  secretPrefix: string;
} {
  const signingSecret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
  return {
    signingSecret,
    secretPrefix: signingSecret.slice(0, 12),
  };
}

export async function validateWebhookTargetUrl(rawUrl: string): Promise<void> {
  const parsed = new URL(rawUrl);
  if (
    ENV.NODE_ENV !== "production" &&
    ["localhost", "127.0.0.1"].includes(parsed.hostname) &&
    ["http:", "https:"].includes(parsed.protocol)
  ) {
    return;
  }
  await assertSafeUrl(rawUrl);
}

async function postSignedWebhook(
  webhook: {
    _id: any;
    name: string;
    url: string;
    signingSecret: string;
    environment: string;
  },
  event: AgentWebhookEvent,
  payload: Record<string, any>
): Promise<{ ok: boolean; statusCode: number | null; error: string }> {
  const rawBody = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const deliveryId = crypto.randomUUID();
  const { signature, signatureRaw } = signWebhookPayload(
    webhook.signingSecret,
    timestamp,
    rawBody
  );

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    await validateWebhookTargetUrl(webhook.url);
    const res = await fetch(webhook.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "LearnAndGrow-Webhook/1.0",
        "X-LearnGrow-Event": event,
        "X-LearnGrow-Timestamp": timestamp,
        "X-LearnGrow-Delivery": deliveryId,
        "X-LearnGrow-Signature": signature,
        "X-LearnGrow-Signature-Raw": signatureRaw,
      },
      body: rawBody,
      signal: ctrl.signal,
    });

    const ok = res.ok;
    const errText = ok ? "" : `HTTP ${res.status}`;
    await AgentWebhook.updateOne(
      { _id: webhook._id },
      {
        $set: {
          lastDeliveryAt: new Date(),
          lastStatusCode: res.status,
          lastError: errText,
          ...(ok ? { failureCount: 0 } : {}),
        },
        ...(!ok ? { $inc: { failureCount: 1 } } : {}),
      }
    );

    await writeAgentAuditLog({
      action: "agent.webhook.deliver",
      statusCode: res.status,
      orderId: payload.order_id || null,
      targetEmail: payload.email || "",
      isTest: Boolean(payload.is_test),
      errorMessage: errText,
      metadata: {
        webhookId: webhook._id.toString(),
        webhookName: webhook.name,
        event,
        deliveryId,
      },
    });

    return { ok, statusCode: res.status, error: errText };
  } catch (err: any) {
    const errMsg = err?.message || "Webhook delivery failed";
    await AgentWebhook.updateOne(
      { _id: webhook._id },
      {
        $set: {
          lastDeliveryAt: new Date(),
          lastStatusCode: null,
          lastError: errMsg.slice(0, 300),
        },
        $inc: { failureCount: 1 },
      }
    );
    await writeAgentAuditLog({
      action: "agent.webhook.deliver",
      statusCode: 500,
      orderId: payload.order_id || null,
      targetEmail: payload.email || "",
      isTest: Boolean(payload.is_test),
      errorMessage: errMsg,
      metadata: {
        webhookId: webhook._id.toString(),
        webhookName: webhook.name,
        event,
        deliveryId,
      },
    });
    return { ok: false, statusCode: null, error: errMsg };
  } finally {
    clearTimeout(timer);
  }
}

export async function deliverAgentWebhooksForOrder(
  orderId: string,
  event: AgentWebhookEvent
): Promise<void> {
  try {
    const order = await Order.findById(orderId)
      .populate("courseId", "title slug")
      .populate("comboId", "name")
      .populate("userId", "name email phone mustChangePassword")
      .lean();
    if (!order) return;

    const isAgentOrder = Boolean((order as any).agentSource || (order as any).agentKeyId);
    const envTarget = (order as any).isTest ? "staging" : "live";

    const webhooks = await AgentWebhook.find({
      isActive: true,
      events: event,
      environment: { $in: ["all", envTarget] },
    })
      .select("+signingSecret")
      .lean();

    const eligible = webhooks.filter((wh) => !wh.onlyAgentOrders || isAgentOrder);
    if (eligible.length === 0) return;

    const user = (order as any).userId || {};
    const course = (order as any).courseId || null;
    const combo = (order as any).comboId || null;

    const payload = {
      event,
      order_status: event === "order.verified" ? "verified" : "rejected",
      payment_status: order.paymentStatus,
      order_id: order._id.toString(),
      id: order._id.toString(),
      is_test: Boolean((order as any).isTest),
      source: (order as any).agentSource || "website",
      channel_customer_id: (order as any).channelCustomerId || null,
      student_name: order.studentDetails?.studentName || user.name || "",
      parent_phone: order.studentDetails?.parentPhone || user.phone || "",
      email: order.studentDetails?.parentEmail || user.email || "",
      course_key:
        order.planType === "combo"
          ? "bundle"
          : resolveCourseKey(course),
      course_id: course?._id?.toString() || null,
      combo_id: combo?._id?.toString() || null,
      amount_bdt: order.price,
      trx_id: order.transactionId || "",
      coupon_code: order.couponCode || null,
      kit_included: Boolean(order.includeKit || order.planType === "combo"),
      login_url: `${ENV.FRONTEND_URL.replace(/\/$/, "")}/login`,
      must_change_password: Boolean(user.mustChangePassword),
      decided_at: new Date().toISOString(),
    };

    await Promise.allSettled(
      eligible.map((wh) => postSignedWebhook(wh as any, event, payload))
    );
  } catch (err) {
    console.error("[AgentWebhook] Dispatch failed:", err);
  }
}

export async function sendTestWebhook(
  webhookId: string,
  event: AgentWebhookEvent = "order.verified"
): Promise<{ ok: boolean; statusCode: number | null; error: string }> {
  const wh = await AgentWebhook.findById(webhookId).select("+signingSecret").lean();
  if (!wh) {
    return { ok: false, statusCode: 404, error: "Webhook not found" };
  }
  const payload = {
    event,
    order_status: event === "order.verified" ? "verified" : "rejected",
    payment_status: event === "order.verified" ? "approved" : "rejected",
    order_id: `test_order_${Date.now()}`,
    id: `test_order_${Date.now()}`,
    is_test: true,
    source: "whatsapp_agent_staging",
    channel_customer_id: "8801700000000",
    student_name: "Test Student",
    parent_phone: "01700000000",
    email: "staging-test@learnandgrow.io",
    course_key: "python",
    amount_bdt: 1599,
    trx_id: "TESTTRX123",
    coupon_code: "NEWYEAR200",
    kit_included: false,
    login_url: `${ENV.FRONTEND_URL.replace(/\/$/, "")}/login`,
    must_change_password: true,
    decided_at: new Date().toISOString(),
  };
  return postSignedWebhook(wh as any, event, payload);
}
