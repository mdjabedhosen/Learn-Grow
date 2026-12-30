import { Schema, model, models, Model, Types } from "mongoose";

export interface IAgentAuditLog {
  keyId?: Types.ObjectId | null;
  keyName?: string;
  keyPrefix?: string;
  environment?: string;
  action: string;
  method: string;
  path: string;
  statusCode: number;
  orderId?: Types.ObjectId | null;
  trialBookingId?: Types.ObjectId | null;
  targetEmail?: string;
  idempotencyKey?: string;
  isDuplicate?: boolean;
  isTest?: boolean;
  ipAddress?: string;
  userAgent?: string;
  durationMs?: number;
  errorMessage?: string;
  metadata?: Record<string, any>;
  createdAt?: Date;
}

const agentAuditLogSchema = new Schema<IAgentAuditLog>(
  {
    keyId: { type: Schema.Types.ObjectId, ref: "AgentApiKey", default: null },
    keyName: { type: String, default: "" },
    keyPrefix: { type: String, default: "" },
    environment: { type: String, default: "" },
    action: { type: String, required: true },
    method: { type: String, required: true },
    path: { type: String, required: true },
    statusCode: { type: Number, required: true },
    orderId: { type: Schema.Types.ObjectId, ref: "Order", default: null },
    trialBookingId: { type: Schema.Types.ObjectId, ref: "TrialBooking", default: null },
    targetEmail: { type: String, default: "" },
    idempotencyKey: { type: String, default: "" },
    isDuplicate: { type: Boolean, default: false },
    isTest: { type: Boolean, default: false },
    ipAddress: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    durationMs: { type: Number, default: 0 },
    errorMessage: { type: String, default: "" },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

agentAuditLogSchema.index({ createdAt: -1 });
agentAuditLogSchema.index({ keyId: 1, createdAt: -1 });
agentAuditLogSchema.index({ orderId: 1 });
agentAuditLogSchema.index({ action: 1, createdAt: -1 });

export const AgentAuditLog =
  (models.AgentAuditLog as Model<IAgentAuditLog>) ||
  model<IAgentAuditLog>("AgentAuditLog", agentAuditLogSchema);
