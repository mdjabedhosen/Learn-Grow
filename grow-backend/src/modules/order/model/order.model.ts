import mongoose, { Schema, Document } from "mongoose";

export interface IOrder extends Document {
  userId: mongoose.Types.ObjectId;
  planType: "single" | "quarterly" | "kit" | "school" | "combo";
  courseId?: mongoose.Types.ObjectId;
  comboId?: mongoose.Types.ObjectId; // For combo purchases
  includeKit?: boolean;
  kitOption?: "none" | "addon" | "bundle";
  kitPrice?: number;
  paymentMethodId: mongoose.Types.ObjectId;
  transactionId: string;
  senderNumber: string;
  /**
   * The bank account the customer paid FROM.
   *
   * A bank transfer is made from a bank account, not from a mobile wallet
   * number, so the customer fills in these four fields instead of the
   * sender number. The admin matches them against the bank statement.
   */
  senderBankDetails?: {
    accountName: string;
    accountNumber: string;
    bankName: string;
    branchName?: string;
  };
  paymentScreenshot?: string;
  paymentNote?: string;
  paymentStatus: "pending" | "approved" | "rejected";
  deliveryAddress?: {
    name: string;
    phone: string;
    fullAddress: string;
    city: string;
    postalCode: string;
  };
  studentDetails?: {
    studentName: string;
    studentAgeOrClass: string;
    parentPhone: string;
    parentEmail?: string;
  };
  startDate?: Date;
  endDate?: Date;
  isActive: boolean;
  price: number;
  originalPrice?: number;
  discountAmount?: number;
  couponCode?: string;
  isTest?: boolean;
  agentSource?: string;
  agentKeyId?: mongoose.Types.ObjectId;
  channelCustomerId?: string;
  idempotencyKey?: string;
  consent?: {
    method?: string;
    acceptedAt?: Date;
    termsAccepted?: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const orderSchema = new Schema<IOrder>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    planType: {
      type: String,
      enum: ["single", "quarterly", "kit", "school", "combo"],
      required: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: function (this: IOrder) {
        return this.planType === "single";
      },
    },
    comboId: {
      type: Schema.Types.ObjectId,
      ref: "Combo",
      required: function (this: IOrder) {
        return this.planType === "combo";
      },
    },
    includeKit: {
      type: Boolean,
      default: false,
    },
    kitOption: {
      type: String,
      enum: ["none", "addon", "bundle"],
      default: "none",
    },
    kitPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    paymentMethodId: {
      type: Schema.Types.ObjectId,
      ref: "PaymentMethod",
      required: true,
    },
    transactionId: {
      type: String,
      required: false,
      default: "",
      trim: true,
    },
    senderNumber: {
      type: String,
      required: true,
      trim: true,
    },
    senderBankDetails: {
      accountName: {
        type: String,
        trim: true,
        default: "",
      },
      accountNumber: {
        type: String,
        trim: true,
        default: "",
      },
      bankName: {
        type: String,
        trim: true,
        default: "",
      },
      branchName: {
        type: String,
        trim: true,
        default: "",
      },
    },
    paymentScreenshot: {
      type: String,
      trim: true,
    },
    paymentNote: {
      type: String,
      trim: true,
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    deliveryAddress: {
      name: { type: String, trim: true },
      phone: { type: String, trim: true },
      fullAddress: { type: String, trim: true },
      city: { type: String, trim: true },
      postalCode: { type: String, trim: true },
    },
    studentDetails: {
      studentName: { type: String, trim: true, default: "" },
      studentAgeOrClass: { type: String, trim: true, default: "" },
      parentPhone: { type: String, trim: true, default: "" },
      parentEmail: { type: String, trim: true, lowercase: true, default: "" },
    },
    startDate: {
      type: Date,
    },
    endDate: {
      type: Date,
    },
    isActive: {
      type: Boolean,
      default: false,
    },
    price: {
      type: Number,
      required: true,
    },
    originalPrice: {
      type: Number,
    },
    discountAmount: {
      type: Number,
      default: 0,
    },
    couponCode: {
      type: String,
      trim: true,
      uppercase: true,
    },
    isTest: {
      type: Boolean,
      default: false,
    },
    agentSource: {
      type: String,
      trim: true,
    },
    agentKeyId: {
      type: Schema.Types.ObjectId,
      ref: "AgentApiKey",
    },
    channelCustomerId: {
      type: String,
      trim: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
    },
    consent: {
      method: { type: String, trim: true },
      acceptedAt: { type: Date },
      termsAccepted: { type: Boolean, default: false },
    },
  },
  {
    timestamps: true,
  }
);

// Index for checking active subscriptions
orderSchema.index({ userId: 1, planType: 1, isActive: 1 });
orderSchema.index({ paymentStatus: 1, createdAt: -1 });

// Check if subscription is still valid (auto-expire)
orderSchema.methods.checkAndUpdateExpiry = function () {
  if (this.planType === "quarterly" && this.endDate && this.isActive) {
    const now = new Date();
    if (now > this.endDate) {
      this.isActive = false;
      return this.save();
    }
  }
  return Promise.resolve(this);
};

export const Order = mongoose.model<IOrder>("Order", orderSchema);
