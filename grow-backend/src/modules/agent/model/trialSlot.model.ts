import { Schema, model, models, Model, Types } from "mongoose";

export interface ITrialSlot {
  label: string;
  startAt: Date;
  endAt: Date;
  program: "python" | "robotics" | "any";
  instructorId?: Types.ObjectId | null;
  instructorName?: string;
  capacity: number;
  bookedCount: number;
  isActive: boolean;
  notes?: string;
  createdBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

const trialSlotSchema = new Schema<ITrialSlot>(
  {
    label: { type: String, trim: true, default: "" },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    program: {
      type: String,
      enum: ["python", "robotics", "any"],
      default: "any",
    },
    instructorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    instructorName: { type: String, trim: true, default: "" },
    capacity: { type: Number, required: true, min: 1, default: 1 },
    bookedCount: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true },
    notes: { type: String, trim: true, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

trialSlotSchema.index({ startAt: 1, isActive: 1 });

export const TrialSlot =
  (models.TrialSlot as Model<ITrialSlot>) ||
  model<ITrialSlot>("TrialSlot", trialSlotSchema);
