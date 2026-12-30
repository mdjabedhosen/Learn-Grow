import { Schema, model, models, Model, Types } from "mongoose";

export const AGENT_SCOPES = [
  "agent:read",
  "agent:trial-bookings:write",
  "agent:orders:write",
  "agent:accounts:write",
  "agent:enrolments:write",
] as const;

export type AgentScope = (typeof AGENT_SCOPES)[number];
export type AgentEnvironment = "live" | "staging";

export interface IAgentApiKey {
  name: string;
  keyPrefix: string;
  keyHash: string;
  environment: AgentEnvironment;
  scopes: AgentScope[];
  isActive: boolean;
  revokedAt?: Date | null;
  rotatedFromId?: Types.ObjectId | null;
  lastUsedAt?: Date | null;
  usageCount: number;
  notes?: string;
  createdBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const agentApiKeySchema = new Schema<IAgentApiKey>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    keyPrefix: { type: String, required: true, trim: true },
    keyHash: { type: String, required: true, unique: true },
    environment: {
      type: String,
      enum: ["live", "staging"],
      default: "live",
    },
    scopes: {
      type: [String],
      default: [...AGENT_SCOPES],
    },
    isActive: { type: Boolean, default: true },
    revokedAt: { type: Date, default: null },
    rotatedFromId: { type: Schema.Types.ObjectId, ref: "AgentApiKey", default: null },
    lastUsedAt: { type: Date, default: null },
    usageCount: { type: Number, default: 0 },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

agentApiKeySchema.index({ isActive: 1, environment: 1 });

export const AgentApiKey =
  (models.AgentApiKey as Model<IAgentApiKey>) ||
  model<IAgentApiKey>("AgentApiKey", agentApiKeySchema);
