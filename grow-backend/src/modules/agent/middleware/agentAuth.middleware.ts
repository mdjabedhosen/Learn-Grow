import crypto from "crypto";
import { Request, Response, NextFunction } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { AgentApiKey, AgentScope, IAgentApiKey } from "../model/agentApiKey.model.js";
import { AgentAuditLog } from "../model/agentAuditLog.model.js";

export interface AuthenticatedAgentKey {
  _id: string;
  name: string;
  keyPrefix: string;
  environment: "live" | "staging";
  scopes: AgentScope[];
}

declare global {
  namespace Express {
    interface Request {
      agentKey?: AuthenticatedAgentKey;
    }
  }
}

export function hashAgentApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

export function hashIdempotencyKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey.trim()).digest("hex");
}

export function generateRawAgentKey(environment: "live" | "staging"): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const envTag = environment === "staging" ? "test" : "live";
  const secret = crypto.randomBytes(24).toString("base64url");
  const rawKey = `lg_agt_${envTag}_${secret}`;
  const keyPrefix = rawKey.slice(0, 18);
  const keyHash = hashAgentApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export async function writeAgentAuditLog(entry: {
  req?: Request;
  action: string;
  statusCode: number;
  orderId?: string | null;
  trialBookingId?: string | null;
  targetEmail?: string;
  idempotencyKey?: string;
  isDuplicate?: boolean;
  isTest?: boolean;
  durationMs?: number;
  errorMessage?: string;
  metadata?: Record<string, any>;
}): Promise<void> {
  try {
    const req = entry.req;
    const key = req?.agentKey;
    await AgentAuditLog.create({
      keyId: key?._id || null,
      keyName: key?.name || (entry.metadata?.actorName as string) || "",
      keyPrefix: key?.keyPrefix || "",
      environment: key?.environment || (entry.isTest ? "staging" : "live"),
      action: entry.action,
      method: req?.method || "SYSTEM",
      path: req?.originalUrl || req?.path || "",
      statusCode: entry.statusCode,
      orderId: entry.orderId || null,
      trialBookingId: entry.trialBookingId || null,
      targetEmail: entry.targetEmail || "",
      idempotencyKey: entry.idempotencyKey || "",
      isDuplicate: Boolean(entry.isDuplicate),
      isTest: Boolean(entry.isTest ?? key?.environment === "staging"),
      ipAddress: (req?.ip || (req?.headers["x-forwarded-for"] as string) || "").slice(0, 80),
      userAgent: ((req?.headers["user-agent"] as string) || "").slice(0, 200),
      durationMs: entry.durationMs || 0,
      errorMessage: entry.errorMessage ? entry.errorMessage.slice(0, 500) : "",
      metadata: entry.metadata || {},
    });
  } catch (err) {
    console.error("[AgentAuditLog] Failed to persist log:", err);
  }
}

export const agentRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) => {
    const auth = req.headers.authorization || "";
    if (auth.startsWith("Bearer ") && auth.length > 15) {
      return `agt:${hashAgentApiKey(auth.slice(7).trim()).slice(0, 24)}`;
    }
    return ipKeyGenerator(req.ip || "127.0.0.1");
  },
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      success: false,
      error: "rate_limit_exceeded",
      message: "Agent API rate limit exceeded (max 120 requests/minute). Please retry shortly.",
    });
  },
});

export const requireAgentAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        error: "missing_bearer_token",
        message: "Authorization: Bearer <agent_api_key> header is required.",
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token.startsWith("lg_agt_") || token.length < 24) {
      return res.status(401).json({
        success: false,
        error: "invalid_api_key",
        message: "Invalid or malformed Agent API key.",
      });
    }

    const keyHash = hashAgentApiKey(token);
    const keyDoc = (await AgentApiKey.findOne({ keyHash }).lean()) as
      | (IAgentApiKey & { _id: any })
      | null;

    if (!keyDoc || !keyDoc.isActive || keyDoc.revokedAt) {
      return res.status(401).json({
        success: false,
        error: "revoked_or_inactive_key",
        message: "API key is invalid, disabled, or revoked.",
      });
    }

    req.agentKey = {
      _id: keyDoc._id.toString(),
      name: keyDoc.name,
      keyPrefix: keyDoc.keyPrefix,
      environment: keyDoc.environment,
      scopes: keyDoc.scopes || [],
    };

    void AgentApiKey.updateOne(
      { _id: keyDoc._id },
      { $set: { lastUsedAt: new Date() }, $inc: { usageCount: 1 } }
    ).catch(() => {});

    next();
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: "auth_error",
      message: "Failed to verify Agent API key.",
    });
  }
};

export const requireAgentScope = (scope: AgentScope) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const scopes = req.agentKey?.scopes || [];
    if (!scopes.includes(scope)) {
      return res.status(403).json({
        success: false,
        error: "insufficient_scope",
        message: `API key lacks required scope: ${scope}`,
      });
    }
    next();
  };
};
