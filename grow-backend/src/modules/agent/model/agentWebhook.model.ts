import { Schema, model, models, Model, Types } from "mongoose";

export const AGENT_WEBHOOK_EVENTS = [
  "order.verified",
  "order.rejected",
] as const;

export type AgentWebhookEvent = (typeof AGENT_WEBHOOK_EVENTS)[number];

export interface IAgentWebhook {
  name: string;
  url: string;
  signingSecret: string;
  secretPrefix: string;
  events: AgentWebhookEvent[];
  environment: "live" | "staging" | "all";
  onlyAgentOrders: boolean;
  isActive: boolean;
  lastDeliveryAt?: Date | null;
  lastStatusCode?: number | null;
  lastError?: string;
  failureCount: number;
  createdBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const agentWebhookSchema = new Schema<IAgentWebhook>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    url: { type: String, required: true, trim: true, maxlength: 500 },
    signingSecret: { type: String, required: true, select: false },
    secretPrefix: { type: String, required: true, trim: true },
    events: {
      type: [String],
      default: ["order.verified", "order.rejected"],
    },
    environment: {
      type: String,
      enum: ["live", "staging", "all"],
      default: "all",
    },
    onlyAgentOrders: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    lastDeliveryAt: { type: Date, default: null },
    lastStatusCode: { type: Number, default: null },
    lastError: { type: String, default: "" },
    failureCount: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

agentWebhookSchema.index({ isActive: 1, environment: 1 });

export const AgentWebhook =
  (models.AgentWebhook as Model<IAgentWebhook>) ||
  model<IAgentWebhook>("AgentWebhook", agentWebhookSchema);
