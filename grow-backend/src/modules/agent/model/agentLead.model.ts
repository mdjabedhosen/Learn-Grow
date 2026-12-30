import { Schema, model, models, Model, Types } from "mongoose";

export interface IAgentLead {
  channelCustomerId?: string;
  source: string;
  parentName?: string;
  parentPhone: string;
  email?: string;
  studentName?: string;
  studentAgeOrClass?: string;
  courseKey?: string;
  intent?: string;
  stage?: string;
  notes?: string;
  isTest: boolean;
  agentKeyId?: Types.ObjectId | null;
  idempotencyKey?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const agentLeadSchema = new Schema<IAgentLead>(
  {
    channelCustomerId: { type: String, trim: true, default: "" },
    source: { type: String, trim: true, default: "whatsapp_agent" },
    parentName: { type: String, trim: true, default: "" },
    parentPhone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true, default: "" },
    studentName: { type: String, trim: true, default: "" },
    studentAgeOrClass: { type: String, trim: true, default: "" },
    courseKey: { type: String, trim: true, default: "" },
    intent: { type: String, trim: true, default: "inquiry" },
    stage: { type: String, trim: true, default: "new" },
    notes: { type: String, trim: true, default: "" },
    isTest: { type: Boolean, default: false },
    agentKeyId: { type: Schema.Types.ObjectId, ref: "AgentApiKey", default: null },
    idempotencyKey: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

agentLeadSchema.index({ parentPhone: 1, createdAt: -1 });
agentLeadSchema.index({ channelCustomerId: 1 });
agentLeadSchema.index({ email: 1 });

export const AgentLead =
  (models.AgentLead as Model<IAgentLead>) ||
  model<IAgentLead>("AgentLead", agentLeadSchema);
