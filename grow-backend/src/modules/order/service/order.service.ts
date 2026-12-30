import { Order, IOrder } from "../model/order.model";
import { User } from "../../user/model/user.model";
import { Course } from "../../course/model/course.model";
import { Combo } from "../../course/model/combo.model";
import { PaymentMethod } from "../../payment/model/payment-method.model";
import { getGlobalSettings } from "../../settings/service/settings.service";
import { Enrollment } from "../../enrollment/model/enrollment.model";
import { ENV } from "@/config/env";
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import jwt from "jsonwebtoken";
import { getSMTPTransporter } from "@/modules/settings/service/smtp.service";
import { SMTPConfig } from "@/modules/settings/model/smtpConfig.model";
import { getOrderConfirmationEmail, getAdminOrderApprovalEmail, getOrderApprovedEmail, getOrderRejectedEmail } from "@/utils/emailTemplates";
import { calculateAccessEndDate } from "@/utils/access-control";
import { publicErrorMessage, publicErrorStatus } from "@/utils/publicError";



import {
  deriveSingleCourseOrderPricing,
  getCoursePricing,
  type ValidatedCoupon,
} from "@/utils/pricing";

/**
 * True when a payment method is a bank transfer.
 *
 * The checkout page uses the same rule to decide when the payment
 * screenshot becomes mandatory.
 */
export const isBankTransferName = (name?: string | null): boolean =>
  !!name && /bank|transfer|npsb/i.test(name);


// ENROLLMENT PRICING
export const ENROLLMENT_PRICES = {
  single: 3500, // Single Course - 3 months
  quarterly: 9999, // All Courses - 3 months
  kit: 4500, // Kit Only
};

// The kit price is read from the global settings on every order.
//
// It used to be cached in a module-level variable that was never invalidated,
// so an admin changing the kit price had no effect until the server was
// restarted - and the server, orders and the price shown to the customer
// disagreed.
const getKitPrice = async () => {
  try {
    const settings = await getGlobalSettings();
    return settings.kitPrice ?? ENROLLMENT_PRICES.kit;
  } catch (err) {
    return ENROLLMENT_PRICES.kit;
  }
};

const formatPrice = (amount: number) =>
  `৳${Number(amount || 0).toLocaleString("en-US")}`;

export const sendOrderEmail = async (order: any) => {
  try {
    const transporter = await getSMTPTransporter();
    const smtpConfig = await SMTPConfig.findOne({ isActive: true }).select("fromEmail fromName").lean();
    if (!smtpConfig) {
      throw new Error("SMTP configuration not found");
    }

    const fromEmail = `"${smtpConfig.fromName || "Learn & Grow"}" <${smtpConfig.fromEmail}>`;
    const adminEmail = smtpConfig.fromEmail;

    const user = order.userId || {};
    const course = order.courseId || {};
    const paymentMethod = order.paymentMethodId || {};

    // Prepare order details for templates
    const orderDetails = {
      orderId: String(order._id),
      studentName: order.studentDetails?.studentName || user.name || "Student",
      studentAgeOrClass: order.studentDetails?.studentAgeOrClass || "",
      parentPhone: order.studentDetails?.parentPhone || user.phone || order.senderNumber || "",
      studentEmail: user.email || order.studentDetails?.parentEmail || "",
      planType: order.planType,
      courseTitle: course.title || undefined,
      includeKit: Boolean(order.includeKit),
      kitOption: order.kitOption || "none",
      kitPrice: Number(order.kitPrice || 0),
      price: order.price,
      transactionId: order.transactionId,
      paymentMethod: paymentMethod.name || undefined,
      paymentAccount: paymentMethod.accountNumber || undefined,
      paymentScreenshot: order.paymentScreenshot || undefined,
      // The account the student paid FROM - the admin matches it against
      // the bank statement.
      senderBankDetails: order.senderBankDetails?.accountNumber
        ? {
            accountName: order.senderBankDetails.accountName || "",
            accountNumber: order.senderBankDetails.accountNumber || "",
            bankName: order.senderBankDetails.bankName || "",
            branchName: order.senderBankDetails.branchName || "",
          }
        : undefined,
      deliveryAddress: order.deliveryAddress || undefined,
      // The bank details are flat fields on the payment method now.
      bankDetails:
        paymentMethod.bankName || paymentMethod.accountName
          ? {
              bankName: paymentMethod.bankName || "",
              accountHolder: paymentMethod.accountName || "",
              accountNumber: paymentMethod.accountNumber || "",
              routingNumber: paymentMethod.routingNumber || undefined,
              branchName: paymentMethod.branchName || undefined,
              swiftCode: paymentMethod.swiftCode || undefined,
            }
          : undefined,
      createdAt: new Date(order.createdAt || Date.now()).toLocaleString("en-US", { timeZone: "Asia/Dhaka" }),
    };

    // 1) Send acknowledgement to student with professional template
    if (user.email) {
      await transporter.sendMail({
        from: fromEmail,
        to: user.email,
        subject: `Order Confirmation - ${order.planType.toUpperCase()} | Learn & Grow`,
        html: getOrderConfirmationEmail(orderDetails),
      });
    }

    // 2) Send admin email with approve/reject buttons (no auth, signed token)
    if (adminEmail) {
      const payloadBase = { orderId: String(order._id) } as any;
      const approveToken = jwt.sign(
        { ...payloadBase, action: "approve" },
        ENV.JWT_SECRET,
        { expiresIn: "2d" }
      );
      const rejectToken = jwt.sign(
        { ...payloadBase, action: "reject" },
        ENV.JWT_SECRET,
        { expiresIn: "2d" }
      );

      // Construct the email action URLs - handle BACKEND_URL with or without /api suffix
      let baseUrl = ENV.BACKEND_URL || "http://localhost:5000";

      // Remove trailing /api if present to avoid double /api
      if (baseUrl.endsWith("/api")) {
        baseUrl = baseUrl.slice(0, -4);
      }

      const approveUrl = `${baseUrl}/api/orders/email-action/${approveToken}`;
      const rejectUrl = `${baseUrl}/api/orders/email-action/${rejectToken}`;

      await transporter.sendMail({
        from: fromEmail,
        to: adminEmail,
        subject: `🔔 New Order Pending Review - ${user.name || "Student"} | Learn & Grow`,
        html: getAdminOrderApprovalEmail(orderDetails, approveUrl, rejectUrl),
      });
    }
  } catch (error) {
  }
};

/**
 * Create new order (checkout)
 */
export const createOrderService = async (
  userId: string,
  data: {
    planType: "single" | "quarterly" | "kit" | "combo";
    courseId?: string;
    comboId?: string;
    includeKit?: boolean;
    kitOption?: "none" | "addon" | "bundle";
    paymentMethodId: string;
    transactionId: string;
    senderNumber: string;
    /**
     * The bank account the customer paid FROM. A bank transfer is made from
     * a bank account, not from a mobile wallet number, so the customer
     * fills these in instead of the sender number.
     */
    senderBankDetails?: {
      accountName?: string;
      accountNumber?: string;
      bankName?: string;
      branchName?: string;
    };
    /**
     * Cloudinary URL of the payment screenshot. Sent by the checkout page for
     * bank transfers, where the screenshot is mandatory evidence for the
     * admin. It used to be dropped here, so the upload was thrown away.
     */
    paymentScreenshot?: string;
    price?: number;
    paymentNote?: string;
    deliveryAddress?: {
      name: string;
      phone: string;
      fullAddress: string;
      city: string;
      postalCode: string;
    };
    studentDetails?: {
      studentName?: string;
      studentAgeOrClass?: string;
      parentPhone?: string;
      parentEmail?: string;
    };
    sessionKey?: string;
    couponCode?: string;
  }
) => {
  try {

    // Validate user exists
    const user = await User.findById(userId);
    if (!user) {
      return { success: false, message: "User not found" };
    }

    // Only students can purchase
    if (user.role !== "student") {
      return { success: false, message: "Only students can make purchases" };
    }

    const {
      planType,
      courseId,
      comboId,
      includeKit,
      kitOption,
      paymentMethodId,
      transactionId,
      senderNumber,
      senderBankDetails,
      paymentScreenshot,
      paymentNote,
      deliveryAddress,
      studentDetails,
      sessionKey,
    } = data;

    let combo: any = null;
    let course: any = null;

    // Validate payment method exists and is active
    const paymentMethod = await PaymentMethod.findById(paymentMethodId);
    if (!paymentMethod) {
      return { success: false, message: "Payment method not found" };
    }
    if (!paymentMethod.isActive) {
      return {
        success: false,
        message: "This payment method is currently inactive",
      };
    }

    // Validate courseId for single plan
    if (planType === "single") {
      if (!courseId) {
        return {
          success: false,
          message: "Course ID is required for single course purchase",
        };
      }
      course = await Course.findById(courseId);
      if (!course) {
        return { success: false, message: "Course not found" };
      }
      if (!course.isPublished) {
        return { success: false, message: "Course is not available for purchase" };
      }
    }

    if (planType === "combo") {
      if (!comboId) {
        return {
          success: false,
          message: "Combo ID is required for combo purchase",
        };
      }

      combo = await Combo.findById(comboId);
      if (!combo) {
        return { success: false, message: "Combo not found" };
      }

      if (!combo.isActive) {
        return { success: false, message: "This combo is currently inactive" };
      }
    }

    // Determine whether this single-course order includes the Robotics Starter Kit
    const isRoboticsCourse =
      planType === "single" &&
      course &&
      /robot|arduino/i.test(`${course.title || ""} ${(course as any).slug || ""}`);

    let effectiveKitOption: "none" | "addon" | "bundle" = "none";
    if (planType === "single" && isRoboticsCourse) {
      if (kitOption === "bundle") {
        effectiveKitOption = "bundle";
      } else if (kitOption === "addon" || includeKit === true) {
        effectiveKitOption = "addon";
      }
    }
    const effectiveIncludeKit = effectiveKitOption !== "none";

    // Validate delivery address for quarterly, kit, or single course with kit add-on
    if (planType === "quarterly" || planType === "kit" || effectiveIncludeKit) {
      if (
        !deliveryAddress ||
        !deliveryAddress.name ||
        !deliveryAddress.phone ||
        !deliveryAddress.fullAddress
      ) {
        return {
          success: false,
          message: "Complete delivery address is required for this plan",
        };
      }
    }

    // ---------------------------------------------------------------------------
    // Determine the price - the SERVER is the only source of truth.
    // A client supplied `data.price` is NEVER trusted.
    // ---------------------------------------------------------------------------
    const couponCodeInput = (data as any).couponCode?.trim();

    // Base amount per plan, derived from the database record.
    let basePrice: number;
    let kitFee = 0;
    let pricingCourse: any = null;

    if (planType === "combo" && combo) {
      // `??` not `||`: a discountPrice of 0 is invalid, and must not silently
      // fall back to the list price.
      basePrice = combo.discountPrice ?? combo.price;
    } else if (planType === "single" && course) {
      pricingCourse = course;
      basePrice = getCoursePricing(course).effectivePrice;
      if (effectiveKitOption === "addon") {
        kitFee = await getKitPrice();
      } else if (effectiveKitOption === "bundle") {
        const activeBundle = await Combo.findOne({
          isActive: true,
          courses: course._id,
        }).lean();
        const bundleTotal =
          activeBundle && (activeBundle.discountPrice ?? activeBundle.price) > basePrice
            ? Number(activeBundle.discountPrice ?? activeBundle.price)
            : 5799;
        kitFee = Math.max(0, bundleTotal - basePrice);
      }
    } else if (planType === "kit") {
      basePrice = await getKitPrice();
    } else {
      basePrice = ENROLLMENT_PRICES[planType as keyof typeof ENROLLMENT_PRICES];
    }

    if (basePrice === undefined || basePrice === null || Number.isNaN(basePrice)) {
      return { success: false, message: "Price is required for this plan" };
    }

    // Validate and apply the coupon ONLY on the course fee (never discounting the hardware kit).
    let appliedCoupon: ValidatedCoupon | null = null;
    if (couponCodeInput) {
      try {
        const { validateCoupon } = await import("../../coupon/service/coupon.service.js");
        const result = await validateCoupon(
          couponCodeInput,
          basePrice,
          planType === "single" ? courseId : undefined
        );
        appliedCoupon = {
          code: result.code,
          discountAmount: result.discountAmount,
        };
      } catch (couponError: any) {
        return {
          success: false,
          message: couponError?.message || "Invalid coupon code",
        };
      }
    }

    const derived = deriveSingleCourseOrderPricing(pricingCourse ?? { price: basePrice }, appliedCoupon);
    const price = derived.price + kitFee;

    // Create order with pending status
    const orderData: any = {
      userId: new mongoose.Types.ObjectId(userId),
      planType,
      includeKit: effectiveIncludeKit,
      kitOption: effectiveKitOption,
      kitPrice: kitFee,
      paymentMethodId: new mongoose.Types.ObjectId(paymentMethodId),
      transactionId: transactionId.trim(),
      senderNumber: senderNumber.trim(),
      paymentNote,
      paymentStatus: "pending", // Admin will approve
      isActive: false,
      price,
    };

    if (planType === "single" && courseId) {
      orderData.courseId = new mongoose.Types.ObjectId(courseId);
    }

    if (planType === "combo" && comboId) {
      orderData.comboId = new mongoose.Types.ObjectId(comboId);
    }

    if ((planType === "quarterly" || planType === "kit" || planType === "combo" || effectiveIncludeKit) && deliveryAddress) {
      orderData.deliveryAddress = deliveryAddress;
    }

    if (studentDetails && (studentDetails.studentName || studentDetails.studentAgeOrClass || studentDetails.parentPhone)) {
      orderData.studentDetails = {
        studentName: (studentDetails.studentName || user.name || "").trim().slice(0, 120),
        studentAgeOrClass: (studentDetails.studentAgeOrClass || "").trim().slice(0, 80),
        parentPhone: (studentDetails.parentPhone || user.phone || senderNumber || "").trim().slice(0, 40),
        parentEmail: (studentDetails.parentEmail || user.email || "").trim().toLowerCase().slice(0, 160),
      };
    }

    // Bank transfer only: the account the customer paid FROM. The admin
    // matches it against the bank statement, so it is only kept for a
    // method that really is a bank transfer.
    if (isBankTransferName(paymentMethod?.name)) {
      const bank = senderBankDetails || {};
      const accountName = (bank.accountName || "").trim();
      const accountNumber = (bank.accountNumber || "").trim();
      const bankName = (bank.bankName || "").trim();
      const branchName = (bank.branchName || "").trim();

      if (accountName || accountNumber || bankName || branchName) {
        orderData.senderBankDetails = {
          accountName,
          accountNumber,
          bankName,
          branchName,
        };
        // The sender number is what the admin column shows and searches by.
        // For a bank transfer the account number identifies the payer.
        if (!orderData.senderNumber && accountNumber) {
          orderData.senderNumber = accountNumber;
        }
      }

      // Payment screenshot - the admin needs it to verify a bank transfer.
      // Only trusted for a method that actually is one: a screenshot
      // attached to a bKash order is not evidence of anything.
      if (paymentScreenshot) {
        orderData.paymentScreenshot = paymentScreenshot;
      }
    }

    if (derived.couponCode) {
      orderData.couponCode = derived.couponCode;
      orderData.discountAmount = derived.discountAmount;
      orderData.originalPrice = derived.originalPrice + kitFee;
    }

    const order = await Order.create(orderData);
    const createdOrder = Array.isArray(order) ? order[0] : order;

    // Mark any abandoned checkout record for this sessionKey or parent phone as converted
    try {
      const { AbandonedCheckout } = await import("../model/abandonedCheckout.model.js");
      const phones = [
        studentDetails?.parentPhone?.trim(),
        user.phone?.trim(),
        senderNumber?.trim(),
      ].filter(Boolean);
      const matchOr: any[] = [];
      if (sessionKey) matchOr.push({ sessionKey: sessionKey.trim() });
      if (phones.length > 0) matchOr.push({ phone: { $in: phones } });
      if (matchOr.length > 0) {
        await AbandonedCheckout.updateMany(
          { status: { $in: ["abandoned", "contacted"] }, $or: matchOr },
          { $set: { status: "converted" } }
        );
      }
    } catch {
      // Non-critical rescue conversion sync
    }

    // Populate the order before returning
    const populatedOrder = await Order.findById(createdOrder._id)
      .populate("courseId", "title thumbnail")
      .populate("comboId", "name duration")
      .populate("paymentMethodId", "name accountNumber accountName bankName branchName routingNumber swiftCode paymentNote")
      .populate("userId", "name email phone");

    await sendOrderEmail(populatedOrder);

    return {
      success: true,
      message: "Order created successfully. Waiting for admin approval.",
      data: populatedOrder,
    };
  } catch (error: any) {
    return {
      success: false,
      message: publicErrorMessage(error, "Failed to create order"),
    };
  }
};

/**
 * Get orders for a user
 */
export const getUserOrdersService = async (
  userId: string,
  page = 1,
  limit = 6
) => {
  try {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(Math.max(1, limit), 50);
    const skip = (safePage - 1) * safeLimit;

    const [orders, total] = await Promise.all([
      Order.find({ userId: new mongoose.Types.ObjectId(userId) })
        .populate("courseId", "title thumbnail")
        .populate({
          path: "comboId",
          select: "name duration courses",
          populate: {
            path: "courses",
            select: "_id title"
          }
        })
        .populate("paymentMethodId", "name accountNumber accountName bankName branchName routingNumber swiftCode paymentNote")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit),
      Order.countDocuments({ userId: new mongoose.Types.ObjectId(userId) }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    return {
      success: true,
      data: orders,
      pagination: {
        total,
        page: safePage,
        limit: safeLimit,
        totalPages,
      },
    };
  } catch (error: any) {
    return { success: false, message: error.message };
  }
};

/**
 * Get all orders (admin)
 */
export const getAllOrdersService = async (filter?: {
  status?: string;
  planType?: string;
  userId?: string;
  page?: number;
  limit?: number;
}) => {
  try {
    const query: any = {};
    if (filter?.status) query.paymentStatus = filter.status;
    if (filter?.planType) query.planType = filter.planType;
    if (filter?.userId) query.userId = filter.userId;

    // SECURITY: the limit was taken straight from the query string, so
    // `?limit=1000000` loaded a million orders into memory and `?limit=-5`
    // produced a 500. Clamp it.
    const page = Math.max(1, Number(filter?.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(filter?.limit) || 10));
    const skip = (page - 1) * limit;

    const total = await Order.countDocuments(query);

    const orders = await Order.find(query)
      .populate("userId", "name email phone")
      .populate("courseId", "title")
      .populate("comboId", "name duration")
      .populate("paymentMethodId", "name accountNumber accountName bankName branchName routingNumber swiftCode paymentNote")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const totalPages = Math.ceil(total / limit);

    return {
      success: true,
      data: orders,
      pagination: {
        total,
        page,
        limit,
        totalPages,
      },
    };
  } catch (error: any) {
    return { success: false, message: error.message };
  }
};

/**
 * Approve order (admin action)
 * Sets access and subscription dates based on plan type
 */
export const approveOrderService = async (orderId: string) => {
  try {
    const order = await Order.findById(orderId);
    if (!order) {
      return { success: false, message: "Order not found" };
    }

    const now = new Date();

    // Set dates based on plan type
    let startDate = now;
    let endDate: Date | null = null;

    // For quarterly plan, check if user has existing active subscription
    if (order.planType === "quarterly") {
      const existingActiveOrder = await Order.findOne({
        userId: order.userId,
        planType: "quarterly",
        paymentStatus: "approved",
        isActive: true,
        endDate: { $gt: now },
        _id: { $ne: orderId }, // Exclude current order
      }).sort({ endDate: -1 });

      if (existingActiveOrder && existingActiveOrder.endDate) {
        // Extend from existing end date
        startDate = existingActiveOrder.endDate;
        endDate = new Date(
          existingActiveOrder.endDate.getTime() + 90 * 24 * 60 * 60 * 1000
        );
      } else {
        // New subscription - 3 months from now
        endDate = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
      }
    } else if (order.planType === "single" && order.courseId) {
      // Single course - default to lifetime access (admin can change)
      // For now, setting to lifetime by not setting endDate
      endDate = null; // Lifetime by default
    } else if (order.planType === "combo" && order.comboId) {
      // Combo purchase - use combo's default duration
      const combo = await Combo.findById(order.comboId);
      if (combo) {
        endDate = calculateAccessEndDate(combo.duration, now);
      }
    }
    // Kit only: no end date needed (one-time delivery)

    // SECURITY/DATA-INTEGRITY: the enrollment used to be written BEFORE the
    // order was marked approved. If the order update then failed, the catch
    // returned `{success:false}` but the student kept LIFETIME access to a
    // course they never paid for.
    //
    // The order is now approved FIRST (it is the gate for access), and the
    // enrollment work happens after. If the enrollment write fails, the
    // order is rolled back to pending so the two can never disagree.
    const updatedOrder = await Order.findByIdAndUpdate(
      orderId,
      {
        paymentStatus: "approved",
        isActive: true,
        startDate,
        endDate,
      },
      { new: true }
    );

    if (!updatedOrder) {
      return { success: false, message: "Order not found" };
    }

    // Create Enrollment if not exists
    if (order.planType === "single" && order.courseId) {
      const existingEnrollment = await Enrollment.findOne({
        studentId: order.userId,
        courseId: order.courseId,
      });

      if (!existingEnrollment) {
        await Enrollment.create({
          studentId: order.userId,
          courseId: order.courseId,
          progress: 0,
          isCompleted: false,
          completedLessons: [],
          completedModules: [],
          completedAssignments: [],
          completedQuizzes: [],
          completedProjects: [],
          accessDuration: "lifetime",
          accessStartDate: now,
          accessEndDate: endDate, // null = lifetime
          purchaseType: "single",
        });
      } else {
        // Update existing enrollment with new access dates
        await Enrollment.findByIdAndUpdate(existingEnrollment._id, {
          accessDuration: "lifetime",
          accessStartDate: now,
          accessEndDate: endDate,
          purchaseType: "single",
        });
      }

      // Auto-assign student to active batch (15 students per batch capacity)
      try {
        const { autoAssignStudentToBatch } = await import("../../batch/service/batch.service");
        await autoAssignStudentToBatch(order.courseId, order.userId);
      } catch (batchErr) {
        console.error("[Order Approval Batch Assignment Error]:", batchErr);
      }
    } else if (order.planType === "combo" && order.comboId) {
      // Handle combo enrollment - enroll user in all courses in the combo
      const combo = await Combo.findById(order.comboId).populate("courses");
      if (combo) {
        // SECURITY/DATA-INTEGRITY: the progress fields used to be in `$set`,
        // so approving a combo that contained a course the student had
        // already finished RESET their progress to 0. Progress and the
        // completion arrays are only ever initialised, never overwritten.
        const enrollmentUpdates = (combo.courses as any[]).map((courseId) => ({
          updateOne: {
            filter: {
              studentId: order.userId,
              courseId: courseId._id || courseId,
            },
            update: {
              $set: {
                studentId: order.userId,
                courseId: courseId._id || courseId,
                accessDuration: combo.duration,
                accessStartDate: now,
                accessEndDate: endDate,
                purchaseType: "combo",
                comboId: order.comboId,
              },
              $setOnInsert: {
                progress: 0,
                completionPercentage: 0,
                isCompleted: false,
                completedLessons: [],
                completedModules: [],
                completedAssignments: [],
                completedQuizzes: [],
                completedProjects: [],
              },
            },
            upsert: true,
          },
        }));

        if (enrollmentUpdates.length > 0) {
          await Enrollment.bulkWrite(enrollmentUpdates as any);

          // Auto-assign student to batches for all courses in the combo
          try {
            const { autoAssignStudentToBatch } = await import("../../batch/service/batch.service");
            for (const courseItem of combo.courses as any[]) {
              const cId = courseItem._id || courseItem;
              await autoAssignStudentToBatch(cId, order.userId);
            }
          } catch (batchErr) {
            console.error("[Combo Approval Batch Assignment Error]:", batchErr);
          }
        }
      }
    }

    // SECURITY/DATA-INTEGRITY: the order was updated to "approved" AFTER the
    // enrollments were written. If the update failed, the catch returned
    // `{success:false}` but the student kept LIFETIME access to a course
    // they never paid for. The order is now marked approved FIRST - it is
    // the gate for access - and the enrollment work happens after.
    // Record coupon usage only on APPROVAL, so a rejected order does not burn
    // the coupon's usage slot.
    if (order.couponCode) {
      try {
        const { recordCouponUsage } = await import(
          "../../coupon/service/coupon.service.js"
        );
        await recordCouponUsage(order.couponCode);
      } catch (couponError) {
        console.error("[Order Approval] Coupon usage record failed:", couponError);
      }
    }

    try {
      const { deliverAgentWebhooksForOrder } = await import(
        "../../agent/service/agentWebhook.service.js"
      );
      void deliverAgentWebhooksForOrder(orderId, "order.verified");
    } catch {
      // Non-critical webhook dispatch
    }

    return {
      success: true,
      message: "Order approved successfully",
      data: updatedOrder,
    };
  } catch (error: any) {
    // Roll the order back to pending so a failed enrollment never leaves an
    // approved (active) order behind. Access is granted by the order, so an
    // approved order without an enrollment would be the inconsistent state.
    try {
      await Order.findByIdAndUpdate(orderId, {
        paymentStatus: "pending",
        isActive: false,
      });
      console.error(
        `[Order Approval] Rolled back order ${orderId} after failure:`,
        error
      );
    } catch (rollbackError) {
      console.error(
        `[Order Approval] Could not roll back order ${orderId}:`,
        rollbackError
      );
    }
    return { success: false, message: error.message };
  }
};

/**
 * Reject order (admin action)
 */
export const rejectOrderService = async (orderId: string) => {
  try {
    const order = await Order.findByIdAndUpdate(
      orderId,
      { paymentStatus: "rejected", isActive: false },
      { new: true }
    );

    if (!order) {
      return { success: false, message: "Order not found" };
    }

    try {
      const { deliverAgentWebhooksForOrder } = await import(
        "../../agent/service/agentWebhook.service.js"
      );
      void deliverAgentWebhooksForOrder(orderId, "order.rejected");
    } catch {
      // Non-critical webhook dispatch
    }

    return {
      success: true,
      message: "Order rejected",
      data: order,
    };
  } catch (error: any) {
    return { success: false, message: error.message };
  }
};

/**
 * Check if student has access to a course
 */
export const checkCourseAccessService = async (
  userId: string,
  courseId: string
) => {
  try {
    const now = new Date();

    // Check for active orders
    const activeOrder = await Order.findOne({
      userId: new mongoose.Types.ObjectId(userId),
      paymentStatus: "approved",
      isActive: true,
      $or: [
        { endDate: { $gt: now } }, // Subscription not expired
        { endDate: null }, // Kit only (no expiration)
      ],
    });

    if (!activeOrder) {
      return { hasAccess: false, reason: "No active order" };
    }

    // Check plan type
    if (activeOrder.planType === "quarterly") {
      // All courses access
      return {
        hasAccess: true,
        planType: "quarterly",
        endDate: activeOrder.endDate,
      };
    }

    if (activeOrder.planType === "single") {
      // Only specific course
      if (activeOrder.courseId?.toString() === courseId) {
        return {
          hasAccess: true,
          planType: "single",
          endDate: activeOrder.endDate,
        };
      }
      return { hasAccess: false, reason: "Different course purchased" };
    }

    if (activeOrder.planType === "kit") {
      // No course access
      return {
        hasAccess: false,
        reason: "Kit purchase does not include course access",
      };
    }

    return { hasAccess: false, reason: "Unknown plan type" };
  } catch (error: any) {
    return { hasAccess: false, reason: error.message };
  }
};

/**
 * Get student's active subscriptions and courses
 */
export const getStudentEnrollmentService = async (userId: string) => {
  try {
    const now = new Date();

    const activeOrders = await Order.find({
      userId: new mongoose.Types.ObjectId(userId),
      paymentStatus: "approved",
      isActive: true,
    })
      .populate("courseId", "title thumbnail price level")
      .sort({ createdAt: -1 });

    const enrollment = {
      subscriptions: [] as any[],
      courses: [] as any[],
      kitOrders: [] as any[],
    };

    for (const order of activeOrders) {
      if (order.planType === "quarterly") {
        const isExpired = order.endDate && order.endDate < now;
        enrollment.subscriptions.push({
          type: "quarterly",
          startDate: order.startDate,
          endDate: order.endDate,
          isExpired,
          allCoursesAccess: true,
        });
      } else if (order.planType === "single") {
        const isExpired = order.endDate && order.endDate < now;
        if (!isExpired) {
          enrollment.courses.push({
            courseId: order.courseId,
            course: order.courseId,
            purchasedDate: order.createdAt,
            endDate: order.endDate,
            planType: "single",
          });
        }
      } else if (order.planType === "kit") {
        enrollment.kitOrders.push({
          status: order.paymentStatus,
          deliveryAddress: order.deliveryAddress,
          purchasedDate: order.createdAt,
        });
      }
    }

    // Attach student's batch and assigned teacher info to enrolled courses
    try {
      const { getStudentBatch } = await import("../../batch/service/batch.service");
      for (const item of enrollment.courses) {
        const cId = item.courseId?._id || item.courseId;
        if (cId) {
          const batchInfo = await getStudentBatch(cId.toString(), userId);
          item.batch = batchInfo;
        }
      }
    } catch (batchErr) {
      console.error("[Student Enrollment Batch Load Error]:", batchErr);
    }

    return { success: true, data: enrollment };
  } catch (error: any) {
    return { success: false, message: error.message };
  }
};

/**
 * Get enrolled students for a course (instructor view)
 */
export const getEnrolledStudentsService = async (
  courseId: string,
  instructorId: string,
  options?: { page?: number; limit?: number }
) => {
  try {
    // Verify instructor owns or is assigned to the course
    const course = await Course.findById(courseId);
    if (!course) {
      return { success: false, message: "Course not found" };
    }

    const isAssignedInstructor =
      course.instructorId.toString() === instructorId ||
      (Array.isArray(course.instructorIds) &&
        course.instructorIds.some((id: any) => id.toString() === instructorId));

    if (!isAssignedInstructor) {
      return {
        success: false,
        message: "You don't have permission to view students for this course",
      };
    }

    const now = new Date();
    const page = Math.max(1, options?.page || 1);
    const limit = Math.max(1, Math.min(10, options?.limit || 10));
    const skip = (page - 1) * limit;

    // Use aggregation pipeline for efficient pagination and deduplication
    const studentsAggregation = await Order.aggregate([
      {
        $match: {
          paymentStatus: "approved",
          isActive: true,
          $and: [
            {
              $or: [{ endDate: { $gt: now } }, { endDate: null }],
            },
            {
              $or: [
                {
                  courseId: new mongoose.Types.ObjectId(courseId),
                  planType: "single",
                },
                { planType: "quarterly" },
              ],
            },
          ],
        },
      },
      {
        $lookup: {
          from: "users",
          localField: "userId",
          foreignField: "_id",
          as: "userInfo",
        },
      },
      {
        $unwind: "$userInfo",
      },
      {
        $group: {
          _id: "$userId",
          name: { $first: "$userInfo.name" },
          email: { $first: "$userInfo.email" },
          phone: { $first: "$userInfo.phone" },
          profileImage: { $first: "$userInfo.profileImage" },
          enrolledAt: { $min: "$createdAt" },
          planType: { $first: "$planType" },
          expiresAt: { $first: "$endDate" },
          orderId: { $first: "$_id" },
        },
      },
      {
        $addFields: {
          accessType: {
            $cond: [
              { $eq: ["$planType", "quarterly"] },
              "quarterly",
              "single",
            ] as any,
          },
        },
      },
      {
        $sort: { enrolledAt: -1 },
      },
      {
        $facet: {
          metadata: [{ $count: "totalCount" }],
          students: [
            { $skip: skip },
            { $limit: limit },
            {
              $project: {
                _id: 1,
                name: 1,
                email: 1,
                phone: 1,
                profileImage: 1,
                enrolledAt: 1,
                accessType: 1,
                expiresAt: 1,
                orderId: 1,
              },
            },
          ],
        },
      },
    ]);

    const totalCount = studentsAggregation[0]?.metadata[0]?.totalCount || 0;
    const students = studentsAggregation[0]?.students || [];

    return {
      success: true,
      message: "Enrolled students retrieved",
      data: {
        students,
        pagination: {
          total: totalCount,
          page,
          limit,
          totalPages: Math.ceil(totalCount / limit),
        },
      },
    };
  } catch (error: any) {
    return {
      success: false,
      message: publicErrorMessage(error, "Failed to fetch enrolled students"),
    };
  }
};
/**
 * Set or update course access duration for a single course purchase (Admin only)
 */
export const setCourseAccessDurationService = async (
  enrollmentId: string,
  duration: "1-month" | "2-months" | "3-months" | "lifetime"
) => {
  try {
    const enrollment = await Enrollment.findById(enrollmentId);
    if (!enrollment) {
      return { success: false, message: "Enrollment not found" };
    }

    const accessStartDate = new Date();
    const accessEndDate = calculateAccessEndDate(duration, accessStartDate);

    const updatedEnrollment = await Enrollment.findByIdAndUpdate(
      enrollmentId,
      {
        accessDuration: duration,
        accessStartDate,
        accessEndDate,
      },
      { new: true }
    );

    return {
      success: true,
      message: "Course access duration set successfully",
      data: updatedEnrollment,
    };
  } catch (error: any) {
    return {
      success: false,
      message: "Failed to set access duration",
      error: publicErrorMessage(error),
    };
  }
};

/**
 * Extend course access for a user (Admin only)
 */
export const extendCourseAccessService = async (
  enrollmentId: string,
  newDuration: "1-month" | "2-months" | "3-months" | "lifetime"
) => {
  try {
    const enrollment = await Enrollment.findById(enrollmentId);
    if (!enrollment) {
      return { success: false, message: "Enrollment not found" };
    }

    const accessStartDate = new Date();
    const accessEndDate = calculateAccessEndDate(newDuration, accessStartDate);

    const updatedEnrollment = await Enrollment.findByIdAndUpdate(
      enrollmentId,
      {
        accessDuration: newDuration,
        accessStartDate,
        accessEndDate,
      },
      { new: true }
    );

    return {
      success: true,
      message: "Course access extended successfully",
      data: updatedEnrollment,
    };
  } catch (error: any) {
    return {
      success: false,
      message: "Failed to extend course access",
      error: publicErrorMessage(error),
    };
  }
};

/**
 * Reduce course access for a user (Admin only)
 */
export const reduceCourseAccessService = async (
  enrollmentId: string,
  newDuration: "1-month" | "2-months" | "3-months" | "lifetime"
) => {
  try {
    const enrollment = await Enrollment.findById(enrollmentId);
    if (!enrollment) {
      return { success: false, message: "Enrollment not found" };
    }

    // For reducing, we calculate from today
    const today = new Date();
    const accessEndDate = calculateAccessEndDate(newDuration, today);

    // But only if it's earlier than the current access end date
    if (
      enrollment.accessEndDate &&
      accessEndDate &&
      accessEndDate < enrollment.accessEndDate
    ) {
      // Reduce is allowed
      const updatedEnrollment = await Enrollment.findByIdAndUpdate(
        enrollmentId,
        {
          accessDuration: newDuration,
          accessEndDate,
        },
        { new: true }
      );

      return {
        success: true,
        message: "Course access reduced successfully",
        data: updatedEnrollment,
      };
    } else if (enrollment.accessEndDate === null && newDuration !== "lifetime") {
      // User has lifetime, reducing to time-limited
      const updatedEnrollment = await Enrollment.findByIdAndUpdate(
        enrollmentId,
        {
          accessDuration: newDuration,
          accessEndDate,
        },
        { new: true }
      );

      return {
        success: true,
        message: "Course access reduced successfully",
        data: updatedEnrollment,
      };
    } else {
      return {
        success: false,
        message: "Cannot reduce access to a later date",
      };
    }
  } catch (error: any) {
    return {
      success: false,
      message: "Failed to reduce course access",
      error: publicErrorMessage(error),
    };
  }
};

/**
 * Get user's active courses with access info
 */
export const getUserActiveCourseAccessService = async (userId: string) => {
  try {
    const userObjectId = new mongoose.Types.ObjectId(userId);

    // Get all enrollments for the user with valid access
    const enrollments = await Enrollment.find({
      studentId: userObjectId,
    })
      .populate("courseId", "title description thumbnail price level rating")
      .sort({ accessEndDate: -1 })
      .lean();

    const now = new Date();
    const activeAccess = enrollments.filter((enrollment) => {
      // If no end date, it's lifetime = active
      if (enrollment.accessEndDate === null) return true;
      // If end date is in future = active
      return enrollment.accessEndDate > now;
    });

    const expiredAccess = enrollments.filter((enrollment) => {
      // If no end date, not expired
      if (enrollment.accessEndDate === null) return false;
      // If end date is in past = expired
      return enrollment.accessEndDate <= now;
    });

    return {
      success: true,
      data: {
        activeAccess,
        expiredAccess,
        total: enrollments.length,
      },
    };
  } catch (error: any) {
    return {
      success: false,
      message: "Failed to fetch user course access",
      error: publicErrorMessage(error),
    };
  }
};