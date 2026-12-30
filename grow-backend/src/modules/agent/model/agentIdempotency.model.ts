import { Schema, model, models, Model } from "mongoose";

export interface IAgentIdempotency {
  endpoint: string;
  keyHash: string;
  rawKey: string;
  resourceId: string;
  responseStatus: number;
  responseBody: Record<string, any>;
  expiresAt: Date;
}

const agentIdempotencySchema = new Schema<IAgentIdempotency>(
  {
    endpoint: { type: String, required: true },
    keyHash: { type: String, required: true },
    rawKey: { type: String, required: true },
    resourceId: { type: String, required: true },
    responseStatus: { type: Number, required: true, default: 201 },
    responseBody: { type: Schema.Types.Mixed, required: true },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

agentIdempotencySchema.index({ endpoint: 1, keyHash: 1 }, { unique: true });
agentIdempotencySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AgentIdempotency =
  (models.AgentIdempotency as Model<IAgentIdempotency>) ||
  model<IAgentIdempotency>("AgentIdempotency", agentIdempotencySchema);
