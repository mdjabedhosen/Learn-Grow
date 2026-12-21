import mongoose, { Schema, Document, Model } from "mongoose";

export interface IAbandonedCheckout extends Document {
  sessionKey: string;
  phone: string;
  name?: string;
  email?: string;
  studentName?: string;
  studentAgeOrClass?: string;
  planType: "single" | "quarterly" | "kit" | "school" | "combo";
  courseId?: mongoose.Types.ObjectId;
  courseTitle?: string;
  comboId?: mongoose.Types.ObjectId;
  comboName?: string;
  kitOption?: "none" | "addon" | "bundle";
  amount?: number;
  lastStep?: string;
  status: "abandoned" | "contacted" | "converted" | "dismissed";
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const abandonedCheckoutSchema = new Schema<IAbandonedCheckout>(
  {
    sessionKey: {
      type: String,
      required: true,
      index: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      trim: true,
      default: "",
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
    },
    studentName: {
      type: String,
      trim: true,
      default: "",
    },
    studentAgeOrClass: {
      type: String,
      trim: true,
      default: "",
    },
    planType: {
      type: String,
      enum: ["single", "quarterly", "kit", "school", "combo"],
      default: "single",
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
    },
    courseTitle: {
      type: String,
      trim: true,
      default: "",
    },
    comboId: {
      type: Schema.Types.ObjectId,
      ref: "Combo",
    },
    comboName: {
      type: String,
      trim: true,
      default: "",
    },
    kitOption: {
      type: String,
      enum: ["none", "addon", "bundle"],
      default: "none",
    },
    amount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastStep: {
      type: String,
      trim: true,
      default: "checkout_started",
    },
    status: {
      type: String,
      enum: ["abandoned", "contacted", "converted", "dismissed"],
      default: "abandoned",
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { timestamps: true }
);

abandonedCheckoutSchema.index({ createdAt: -1 });

export const AbandonedCheckout =
  (mongoose.models.AbandonedCheckout as Model<IAbandonedCheckout>) ||
  mongoose.model<IAbandonedCheckout>("AbandonedCheckout", abandonedCheckoutSchema);
