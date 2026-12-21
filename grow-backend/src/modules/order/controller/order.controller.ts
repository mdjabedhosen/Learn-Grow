import { Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Order } from "../model/order.model";
import { AbandonedCheckout } from "../model/abandonedCheckout.model";
import { PaymentMethod } from "../../payment/model/payment-method.model";
import { User } from "../../user/model/user.model";
import { isBankTransferName } from "../service/order.service";
import { generateTokens } from "@/utils/jwt";
import mongoose from "mongoose";
import nodemailer from "nodemailer";
import jwt from "jsonwebtoken";
import { Course } from "../../course/model/course.model";
import { Enrollment } from "../../enrollment/model/enrollment.model";
import { getSMTPTransporter } from "../../settings/service/smtp.service";
import { ENV } from "@/config/env";
import { uploadToCloudinary } from "@/utils/cloudinary";
import {
  createOrderService,
  getUserOrdersService,
  getAllOrdersService,
  approveOrderService,
  rejectOrderService,
  getStudentEnrollmentService,
  checkCourseAccessService,
  getEnrolledStudentsService,
  setCourseAccessDurationService,
  extendCourseAccessService,
  reduceCourseAccessService,
  getUserActiveCourseAccessService,
} from "../service/order.service";
import { TrackingService } from "../../tracking/service/tracking.service.js";
import { publicErrorMessage, publicErrorStatus } from "@/utils/publicError";

// Define a type for requests with files (multer)
type RequestWithFile = Request & {
  file?: {
    buffer: Buffer;
  };
};

// Upload payment screenshot to Cloudinary
export const uploadPaymentScreenshot = async (req: RequestWithFile, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: "No file provided" });
    }

    const { url } = await uploadToCloudinary(
      req.file.buffer,
      `payment-screenshot-${req.userId || "guest"}-${Date.now()}`,
      "payments/screenshots"
    );

    res.json({
      success: true,
      message: "Screenshot uploaded successfully",
      data: { url },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Failed to upload screenshot", error: publicErrorMessage(error) });
  }
};

const validateOrderRequestBody = async (body: any): Promise<string | null> => {
  const {
    planType,
    paymentMethodId,
    transactionId,
    senderNumber,
    senderBankDetails,
    paymentScreenshot,
  } = body;
  const allowedPlans = ["single", "quarterly", "kit", "combo"];

  if (!planType || !paymentMethodId) {
    return "Missing required fields: planType, paymentMethodId";
  }

  const method = await PaymentMethod.findById(paymentMethodId).lean();
  const isBankTransfer = isBankTransferName(method?.name);

  if (isBankTransfer) {
    const bank = senderBankDetails || {};
    const accountName = (bank.accountName || "").toString().trim();
    const accountNumber = (bank.accountNumber || "").toString().trim();
    const bankName = (bank.bankName || "").toString().trim();
    const branchName = (bank.branchName || "").toString().trim();

    if (!accountName || !accountNumber || !bankName) {
      return "Account name, account number and bank name are required for a bank transfer";
    }
    for (const [label, value] of [
      ["account name", accountName],
      ["account number", accountNumber],
      ["bank name", bankName],
      ["branch name", branchName],
    ] as const) {
      if (value.length > 200) {
        return `The ${label} is too long`;
      }
    }
  } else {
    if (!senderNumber || !transactionId || !transactionId.toString().trim()) {
      return "Missing required fields: senderNumber and transactionId are required for mobile wallet payments";
    }
  }

  if (paymentScreenshot !== undefined && paymentScreenshot !== null && paymentScreenshot !== "") {
    if (typeof paymentScreenshot !== "string" || !/^https?:\/\/\S+$/i.test(paymentScreenshot.trim())) {
      return "paymentScreenshot must be a valid image URL";
    }
    if (paymentScreenshot.length > 2000) {
      return "paymentScreenshot URL is too long";
    }
  }

  if (!allowedPlans.includes(planType)) {
    return "Invalid plan type";
  }

  if (planType === "single" && !body.courseId) {
    return "courseId is required for single course purchases";
  }

  if (planType === "combo" && !body.comboId) {
    return "comboId is required for combo purchases";
  }

  const includesRoboticsKit =
    body.includeKit === true ||
    body.kitOption === "addon" ||
    body.kitOption === "bundle";

  if ((planType === "quarterly" || planType === "kit" || includesRoboticsKit) && !body.deliveryAddress) {
    return "Delivery address is required for orders with a physical kit";
  }

  return null;
};

// Create new order (authenticated)
export const createOrder = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized - Please login" });
    }

    const validationError = await validateOrderRequestBody(req.body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const result = await createOrderService(userId, req.body);

    if (!result.success) {
      return res.status(400).json({ 
        success: false, 
        message: result.message 
      });
    }

    // Fire Server-Side Tracking Event (Purchase / Order Placed) asynchronously
    if (result.data) {
      const order = result.data as any;
      TrackingService.trackPurchase({
        orderId: order._id?.toString(),
        totalAmount: order.price || 0,
        currency: "BDT",
        courseName: order.courseId?.title || order.comboId?.name || order.planType,
        courseId: order.courseId?._id?.toString() || order.comboId?._id?.toString(),
        userEmail: order.userId?.email,
        userPhone: order.senderNumber || order.userId?.phone,
        userName: order.userId?.name,
        userId: userId,
        req,
      }).catch(() => {});
    }

    return res.status(201).json({
      success: true,
      message: "অর্ডার সফলভাবে তৈরি হয়েছে! প্রশাসকের অনুমোদনের অপেক্ষায়। | Order created successfully! Waiting for admin approval.",
      data: result.data,
    });
  } catch (error: any) {
    res.status(publicErrorStatus(error)).json({
      success: false, 
      message: "Failed to create order", 
      error: publicErrorMessage(error) 
    });
  }
};

// One-step express / guest checkout (works logged-in OR for new/guest parents without leaving checkout)
export const createExpressOrder = async (req: Request, res: Response) => {
  try {
    const validationError = await validateOrderRequestBody(req.body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    let userId = req.userId;
    let newUserSession: { accessToken: string; refreshToken: string; user: any } | null = null;

    if (!userId) {
      const details = req.body.studentDetails || {};
      const studentName = (details.studentName || req.body.deliveryAddress?.name || "").toString().trim();
      const parentPhone = (details.parentPhone || req.body.deliveryAddress?.phone || req.body.senderNumber || "").toString().trim();
      const parentEmail = (details.parentEmail || "").toString().trim().toLowerCase();

      if (!studentName || studentName.length < 2) {
        return res.status(400).json({
          success: false,
          message: "Student name is required for express checkout",
        });
      }
      if (!parentPhone || parentPhone.replace(/\D/g, "").length < 10) {
        return res.status(400).json({
          success: false,
          message: "Valid parent mobile number (at least 10 digits) is required",
        });
      }

      const normalizedEmail = parentEmail || undefined;
      let existingUser: any = null;
      if (normalizedEmail) {
        existingUser = await User.findOne({ email: normalizedEmail });
      }
      if (!existingUser) {
        existingUser = await User.findOne({ phone: parentPhone });
      }

      if (existingUser) {
        if (existingUser.role !== "student") {
          return res.status(403).json({
            success: false,
            message: "This phone/email belongs to a staff/instructor account. Please use a student phone or sign in.",
          });
        }
        // Attach the pending manual order without exposing an existing account's auth session
        userId = existingUser._id.toString();
      } else {
        const randomPassword = crypto.randomBytes(24).toString("hex");
        const hashedPassword = await bcrypt.hash(randomPassword, 10);
        const created = await User.create({
          name: studentName,
          phone: parentPhone,
          ...(normalizedEmail ? { email: normalizedEmail } : {}),
          password: hashedPassword,
          role: "student",
          isVerified: true,
          isApproved: true,
        });
        userId = created._id.toString();
        const tokens = generateTokens(userId, "student");
        await User.findByIdAndUpdate(created._id, { refreshToken: tokens.refreshToken });
        newUserSession = {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          user: {
            id: userId,
            _id: userId,
            name: created.name,
            email: created.email || "",
            phone: created.phone || "",
            role: created.role,
          },
        };
      }
    }

    const result = await createOrderService(userId!, req.body);
    if (!result.success) {
      return res.status(400).json({
        success: false,
        message: result.message,
      });
    }

    if (result.data) {
      const order = result.data as any;
      TrackingService.trackPurchase({
        orderId: order._id?.toString(),
        totalAmount: order.price || 0,
        currency: "BDT",
        courseName: order.courseId?.title || order.comboId?.name || order.planType,
        courseId: order.courseId?._id?.toString() || order.comboId?._id?.toString(),
        userEmail: order.userId?.email || req.body.studentDetails?.parentEmail,
        userPhone: order.senderNumber || req.body.studentDetails?.parentPhone || order.userId?.phone,
        userName: req.body.studentDetails?.studentName || order.userId?.name,
        userId,
        req,
      }).catch(() => {});
    }

    return res.status(201).json({
      success: true,
      message: "অর্ডার সফলভাবে তৈরি হয়েছে! প্রশাসকের অনুমোদনের অপেক্ষায়। | Order created successfully! Waiting for admin approval.",
      data: result.data,
      session: newUserSession,
    });
  } catch (error: any) {
    res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to create express order",
      error: publicErrorMessage(error),
    });
  }
};

// Get all orders (Admin only)
export const getAllOrders = async (req: Request, res: Response) => {
  try {
    const { status, planType, userId, page = 1, limit = 10 } = req.query;

    const result = await getAllOrdersService({
      status: status as string,
      planType: planType as string,
      userId: userId as string,
      page: parseInt(page as string) || 1,
      limit: parseInt(limit as string) || 10,
    });

    if (!result.success) {
      return res.status(400).json({ success: false, message: result.message });
    }

    return res.json({
      success: true,
      orders: result.data,
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Failed to fetch orders", error: publicErrorMessage(error) });
  }
};

// Get order by ID
export const getOrderById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(id)
      .populate("userId", "name email role phone")
      .populate("courseId", "title thumbnail instructor")
      .populate("comboId", "name duration")
      .populate("paymentMethodId", "name accountNumber accountName bankName branchName routingNumber swiftCode paymentNote");

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    res.json({ order });
  } catch (error: any) {
    res.status(500).json({ message: "Failed to fetch order", error: publicErrorMessage(error) });
  }
};

// Get user's own orders
export const getUserOrders = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const page = parseInt((req.query.page as string) || "1", 10) || 1;
    const limit = parseInt((req.query.limit as string) || "6", 10) || 6;

    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const result = await getUserOrdersService(userId, page, limit);

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json({ success: true, orders: result.data, data: result.data, pagination: result.pagination });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Failed to fetch orders", error: publicErrorMessage(error) });
  }
};

// Approve order (Admin only)
export const approveOrder = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid order ID" });
    }

    const result = await approveOrderService(id);

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json({ success: true, message: result.message, order: result.data, data: result.data });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Failed to approve order", error: publicErrorMessage(error) });
  }
};

// Reject order (Admin only)
export const rejectOrder = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (order.paymentStatus === "rejected") {
      return res.status(400).json({ message: "Order already rejected" });
    }

    order.paymentStatus = "rejected";
    order.isActive = false;
    if (reason) {
      order.paymentNote = `${order.paymentNote || ""}\n[Admin Rejection Reason: ${reason}]`;
    }

    await order.save();

    await order.populate([
      { path: "userId", select: "name email" },
      { path: "courseId", select: "title" },
    ]);

    // TODO: Send rejection email notification

    res.json({
      success: true,
      message: "Order rejected",
      order,
      data: order,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: "Failed to reject order", error: publicErrorMessage(error) });
  }
};

// Delete order (Admin only)
export const deleteOrder = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid order ID" });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    // Protect approved orders because they can affect enrollment/access history.
    if (order.paymentStatus === "approved") {
      return res.status(400).json({
        success: false,
        message: "Approved orders cannot be deleted. Please use status actions instead.",
      });
    }

    await Order.findByIdAndDelete(id);

    return res.json({
      success: true,
      message: "Order deleted successfully",
      data: { id },
    });
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to delete order",
      error: publicErrorMessage(error),
    });
  }
};

// Approve/Reject via signed email token (no auth)
export const emailOrderAction = async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    if (!token) {
      return res.status(400).send("Missing token");
    }

    let decoded: any;
    try {
      decoded = jwt.verify(token, ENV.JWT_SECRET);
    } catch (e: any) {
      return res.status(401).send("Invalid or expired token");
    }

    const { orderId, action } = decoded || {};
    if (!orderId || !["approve", "reject"].includes(action)) {
      return res.status(400).send("Invalid token payload");
    }

    const order = await Order.findById(orderId).populate("userId", "name email").populate("courseId", "title").populate("paymentMethodId");
    if (!order) {
      return res.status(404).send("Order not found");
    }

    // Only allow when pending to prevent replay
    if (order.paymentStatus !== "pending") {
      return res.status(400).send("Order already processed");
    }

    let result;
    if (action === "approve") {
      result = await approveOrderService(orderId);
    } else {
      result = await rejectOrderService(orderId);
    }

    if (!result.success) {
      return res.status(500).send(result.message || "Failed to process order");
    }

    const updated = await Order.findById(orderId).populate("userId", "name email").populate("courseId", "title").populate("paymentMethodId");

    // Notify user via email with professional template
    try {
      const transporter = await getSMTPTransporter();
      const smtpConfig = await (await import("@/modules/settings/model/smtpConfig.model")).SMTPConfig.findOne({ isActive: true }).select("fromEmail fromName").lean();
      if (!smtpConfig) {
        throw new Error("SMTP configuration not found");
      }
      const fromEmail = `"${smtpConfig.fromName || "Learn & Grow"}" <${smtpConfig.fromEmail}>`;
      
      const toUser = (updated as any)?.userId?.email;
      if (toUser) {
        const user = (updated as any)?.userId;
        const course = (updated as any)?.courseId;
        const paymentMethod = (updated as any)?.paymentMethodId;
        
        const orderDetails = {
          orderId: String(updated?._id),
          studentName: user?.name || "Student",
          studentEmail: user?.email || "",
          planType: (updated as any)?.planType,
          courseTitle: course?.title || undefined,
          price: (updated as any)?.price,
          transactionId: (updated as any)?.transactionId,
          paymentMethod: paymentMethod?.name || undefined,
          deliveryAddress: (updated as any)?.deliveryAddress || undefined,
          createdAt: new Date().toLocaleString("en-US", { timeZone: "Asia/Dhaka" }),
        };
        
        if (action === "approve") {
          const { getOrderApprovedEmail } = await import("@/utils/emailTemplates");
          await transporter.sendMail({
            from: fromEmail,
            to: toUser,
            subject: "🎉 Your Order Has Been Approved | Learn & Grow",
            html: getOrderApprovedEmail(orderDetails),
          });
        } else {
          const { getOrderRejectedEmail } = await import("@/utils/emailTemplates");
          await transporter.sendMail({
            from: fromEmail,
            to: toUser,
            subject: "Order Status Update | Learn & Grow",
            html: getOrderRejectedEmail(orderDetails, "Payment verification failed"),
          });
        }
      }
    } catch (mailErr) {
    }

    // Simple HTML response for email clients
    return res.send(`<!doctype html><html><head><meta charset="utf-8"><title>Order ${action}</title></head><body style="font-family:Arial;max-width:640px;margin:40px auto;padding:20px;border:1px solid #eee;border-radius:8px"><h2>Order ${action === "approve" ? "Approved" : "Rejected"}</h2><p>Order ID: ${String(orderId)}</p><p>Status updated successfully.</p><p>You may close this window.</p></body></html>`);
  } catch (error: any) {
    return res.status(500).send("Server error");
  }
};

// Check active subscription for user
export const checkActiveSubscription = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const now = new Date();

    // Find active quarterly subscription
    const subscription = await Order.findOne({
      userId,
      planType: "quarterly",
      paymentStatus: "approved",
      isActive: true,
      endDate: { $gte: now },
    }).sort({ endDate: -1 });

    if (subscription) {
      return res.json({
        hasActiveSubscription: true,
        subscription: {
          startDate: subscription.startDate,
          endDate: subscription.endDate,
          daysRemaining: Math.ceil((subscription.endDate!.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)),
        },
      });
    }

    // Check if subscription expired
    const expiredSubscription = await Order.findOne({
      userId,
      planType: "quarterly",
      paymentStatus: "approved",
      endDate: { $lt: now },
    }).sort({ endDate: -1 });

    if (expiredSubscription) {
      // Auto-deactivate expired subscription
      expiredSubscription.isActive = false;
      await expiredSubscription.save();

      return res.json({
        hasActiveSubscription: false,
        expired: true,
        lastExpiredDate: expiredSubscription.endDate,
      });
    }

    res.json({
      hasActiveSubscription: false,
      expired: false,
    });
  } catch (error: any) {
    res.status(500).json({ message: "Failed to check subscription", error: publicErrorMessage(error) });
  }
};

// Get user's purchased courses (for single course plan)
export const getUserPurchasedCourses = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const page = parseInt(req.query.page as string) || 1;
    const limit = 9;
    const skip = (page - 1) * limit;

    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const now = new Date();

    // Get single course purchases (active: not expired or lifetime)
    const singleCourses = await Order.find({
      userId,
      planType: "single",
      paymentStatus: "approved",
      isActive: true,
      $or: [
        { endDate: null }, // Lifetime access
        { endDate: { $gte: now } } // Not expired
      ]
    })
      .populate("courseId", "title thumbnail instructor duration")
      .select("courseId startDate endDate planType");

    // Get combo purchases (active: not expired or lifetime)
    const comboPurchases = await Order.find({
      userId,
      planType: "combo",
      paymentStatus: "approved",
      isActive: true,
      $or: [
        { endDate: null }, // Lifetime access
        { endDate: { $gte: now } } // Not expired
      ]
    })
      .populate({
        path: "comboId",
        populate: {
          path: "courses",
          select: "title thumbnail instructorId duration",
          populate: {
            path: "instructorId",
            select: "name email"
          }
        }
      })
      .select("comboId startDate endDate planType");

    // Get quarterly subscription (active: not expired or lifetime)
    const quarterlyOrder = await Order.findOne({
      userId,
      planType: "quarterly",
      paymentStatus: "approved",
      isActive: true,
      $or: [
        { endDate: null }, // Lifetime access
        { endDate: { $gte: now } } // Not expired
      ]
    });

    let allCourses: any[] = [];
    let totalCourses = 0;

    if (quarterlyOrder) {
      // If user has quarterly access, show all published courses
      totalCourses = await Course.countDocuments({
        isPublished: true,
        isAdminApproved: true,
      });

      const allPublishedCourses = await Course.find({
        isPublished: true,
        isAdminApproved: true,
      })
        .populate("instructorId", "name email")
        .select("_id title thumbnail instructorId duration")
        .limit(limit)
        .skip(skip)
        .lean();

      allCourses = allPublishedCourses.map((course: any) => ({
        course: {
          _id: course._id,
          title: course.title,
          thumbnail: course.thumbnail,
          instructor: course.instructorId,
          duration: course.duration,
        },
        accessUntil: quarterlyOrder.endDate,
        accessType: "quarterly",
      }));
    } else {
      // Combine single and combo courses
      const combinedCourses: any[] = [];

      // Add single courses
      singleCourses.forEach(order => {
        if (order.courseId) {
          combinedCourses.push({
            course: order.courseId,
            accessUntil: order.endDate,
            accessType: "single",
          });
        }
      });

      // Add courses from combos with combo information
      comboPurchases.forEach(order => {
        if (order.comboId && (order.comboId as any).courses) {
          const combo = order.comboId as any;
          combo.courses.forEach((course: any) => {
            combinedCourses.push({
              course: {
                _id: course._id,
                title: course.title,
                thumbnail: course.thumbnail,
                instructor: course.instructorId,
                duration: course.duration,
              },
              accessUntil: order.endDate,
              accessType: "combo",
              comboName: combo.name,
              comboId: combo._id,
            });
          });
        }
      });

      totalCourses = combinedCourses.length;
      
      // Paginate combined courses
      const paginatedCourses = combinedCourses.slice(skip, skip + limit);
      allCourses = paginatedCourses;
    }

    res.json({
      courses: allCourses,
      pagination: {
        total: totalCourses,
        page,
        limit,
        totalPages: Math.ceil(totalCourses / limit),
      },
      hasQuarterlyAccess: !!quarterlyOrder,
    });
  } catch (error: any) {
    res.status(500).json({ message: "Failed to fetch purchased courses", error: publicErrorMessage(error) });
  }
};

// Get enrolled students for a course (Instructor only)
export const getEnrolledStudents = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const { courseId } = req.params;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;

    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ success: false, message: "Invalid course ID" });
    }

    const result = await getEnrolledStudentsService(courseId, userId, { page, limit });

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    res.status(publicErrorStatus(error)).json({
      success: false, 
      message: "Failed to fetch enrolled students", 
      error: publicErrorMessage(error) 
    });
  }
};

// Send order email (approval/rejection with invoice)
export const sendOrderEmail = async (req: Request, res: Response) => {
  try {
    const { to, subject, type, orderDetails } = req.body;

    if (!to || !subject || !type || !orderDetails) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: to, subject, type, orderDetails"
      });
    }

    // SECURITY: this endpoint used to be reachable without authentication, so
    // anyone could send arbitrary mail from the organisation's SMTP account
    // to any address - a phishing relay on the brand's own domain. The
    // recipient is now pinned to the user the order actually belongs to.
    const recipient = String(to).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      return res.status(400).json({
        success: false,
        message: "Invalid recipient address"
      });
    }

    const orderId = (orderDetails as any)?.orderId;
    if (!orderId) {
      return res.status(400).json({
        success: false,
        message: "orderDetails.orderId is required"
      });
    }

    const { Order } = await import("@/modules/order/model/order.model");
    const order = await Order.findById(orderId).select("userId email user").lean();
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    const orderUser = await (await import("@/modules/user/model/user.model")).User
      .findById(order.userId)
      .select("email")
      .lean();

    const orderEmail = String(orderUser?.email || (order as any)?.email || "").trim().toLowerCase();

    if (!orderEmail || recipient !== orderEmail) {
      return res.status(403).json({
        success: false,
        message: "Recipient must be the email address of the order's own user"
      });
    }

    const transporter = await getSMTPTransporter();
    const smtpConfig = await (await import("@/modules/settings/model/smtpConfig.model")).SMTPConfig.findOne({ isActive: true }).select("fromEmail fromName").lean();
    if (!smtpConfig) {
      throw new Error("SMTP configuration not found");
    }
    const fromEmail = `"${smtpConfig.fromName || "Learn & Grow"}" <${smtpConfig.fromEmail}>`;

    let htmlContent = "";

    if (type === "approval") {
      const { userName, orderId, courseTitle, price, approvalDate, planType, transactionId } = orderDetails;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #f9f9f9; padding: 20px; border-radius: 8px;">
          <div style="background-color: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
            <div style="text-align: center; margin-bottom: 30px; border-bottom: 2px solid #3b82f6; padding-bottom: 20px;">
              <h1 style="color: #3b82f6; margin: 0; font-size: 28px;">✅ Order Approved!</h1>
              <p style="color: #666; margin: 5px 0 0 0;">Learn Grow Academy</p>
            </div>
            <p style="font-size: 16px; color: #333; margin-bottom: 20px;">Hello <strong>${userName}</strong>,</p>
            <p style="font-size: 14px; color: #666; line-height: 1.6; margin-bottom: 20px;">
              We're excited to inform you that your payment has been <strong style="color: #10b981;">verified and approved</strong>! Your account is now activated.
            </p>
            <div style="background-color: #f0f9ff; border-left: 4px solid #3b82f6; padding: 15px; margin: 20px 0; border-radius: 4px;">
              <h2 style="color: #3b82f6; margin-top: 0; font-size: 18px;">📋 Invoice Details</h2>
              <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                <tr style="border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 10px 0; color: #666;"><strong>Order ID:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right;"><code style="background: white; padding: 4px 8px; border-radius: 3px;">${orderId.slice(-8)}</code></td>
                </tr>
                <tr style="border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 10px 0; color: #666;"><strong>Plan Type:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right;">${planType}</td>
                </tr>
                <tr style="border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 10px 0; color: #666;"><strong>Course/Plan:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right;">${courseTitle}</td>
                </tr>
                <tr style="border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 10px 0; color: #666;"><strong>Amount:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right; font-weight: bold; font-size: 14px;">৳${price.toLocaleString('bn-BD')}</td>
                </tr>
                <tr style="border-bottom: 1px solid #e5e7eb;">
                  <td style="padding: 10px 0; color: #666;"><strong>Transaction ID:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right; font-size: 12px;">${transactionId.slice(-10)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 0; color: #666;"><strong>Approval Date:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right;">${approvalDate}</td>
                </tr>
              </table>
            </div>
            <div style="background-color: #f0fdf4; border-left: 4px solid #10b981; padding: 15px; margin: 20px 0; border-radius: 4px;">
              <h3 style="color: #10b981; margin-top: 0; font-size: 16px;">🎓 Next Steps</h3>
              <ul style="color: #666; font-size: 13px; line-height: 1.8; margin: 0; padding-left: 20px;">
                <li>Your access will be activated within 24 hours</li>
                <li>You'll receive another email with your login credentials</li>
                <li>Check your dashboard at https://learngrow.com</li>
                <li>Start learning with unlimited course access</li>
              </ul>
            </div>
            <div style="text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #999;">
              <p style="margin: 5px 0;">Learn Grow Academy | Making Education Accessible</p>
              <p style="margin: 5px 0;">© 2026 Learn Grow. All rights reserved.</p>
            </div>
          </div>
        </div>
      `;
    } else if (type === "rejection") {
      const { userName, orderId, transactionId, price } = orderDetails;
      htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background-color: #f9f9f9; padding: 20px; border-radius: 8px;">
          <div style="background-color: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
            <div style="text-align: center; margin-bottom: 30px; border-bottom: 2px solid #ef4444; padding-bottom: 20px;">
              <h1 style="color: #ef4444; margin: 0; font-size: 28px;">❌ Order Rejected</h1>
              <p style="color: #666; margin: 5px 0 0 0;">Learn Grow Academy</p>
            </div>
            <p style="font-size: 16px; color: #333; margin-bottom: 20px;">Hello <strong>${userName}</strong>,</p>
            <p style="font-size: 14px; color: #666; line-height: 1.6; margin-bottom: 20px;">
              Unfortunately, your order payment could not be verified and has been <strong style="color: #ef4444;">rejected</strong>.
            </p>
            <div style="background-color: #fef2f2; border-left: 4px solid #ef4444; padding: 15px; margin: 20px 0; border-radius: 4px;">
              <h3 style="color: #ef4444; margin-top: 0; font-size: 16px;">Rejection Details</h3>
              <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
                <tr style="border-bottom: 1px solid #fee2e2;">
                  <td style="padding: 10px 0; color: #666;"><strong>Order ID:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right;"><code style="background: white; padding: 4px 8px; border-radius: 3px;">${orderId.slice(-8)}</code></td>
                </tr>
                <tr style="border-bottom: 1px solid #fee2e2;">
                  <td style="padding: 10px 0; color: #666;"><strong>Amount:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right; font-weight: bold;">৳${price.toLocaleString('bn-BD')}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 0; color: #666;"><strong>Transaction ID:</strong></td>
                  <td style="padding: 10px 0; color: #333; text-align: right; font-size: 12px;">${transactionId.slice(-10)}</td>
                </tr>
              </table>
            </div>
            <div style="background-color: #eff6ff; border-left: 4px solid #3b82f6; padding: 15px; margin: 20px 0; border-radius: 4px;">
              <h3 style="color: #3b82f6; margin-top: 0; font-size: 16px;">💡 What Now?</h3>
              <ul style="color: #666; font-size: 13px; line-height: 1.8; margin: 0; padding-left: 20px;">
                <li>Verify the transaction details provided</li>
                <li>Contact our support team for more information</li>
                <li>You can retry with corrected payment information</li>
                <li>Our team will assist you within 24 hours</li>
              </ul>
            </div>
            <div style="text-align: center; margin-top: 30px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #999;">
              <p style="margin: 5px 0;">Learn Grow Academy | Making Education Accessible</p>
              <p style="margin: 5px 0;">© 2026 Learn Grow. All rights reserved.</p>
            </div>
          </div>
        </div>
      `;
    }

    const mailOptions = {
      from: fromEmail,
      to: recipient,
      subject,
      html: htmlContent,
    };

    await transporter.sendMail(mailOptions);

    res.status(200).json({
      success: true,
      message: "Email sent successfully"
    });
  } catch (error: any) {
    res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to send email",
      error: publicErrorMessage(error)
    });
  }
};

// Get student's orders for guardian or student viewing own data
export const getStudentOrdersForGuardian = async (req: Request, res: Response) => {
  try {
    const userId = req.userId;
    const userRole = req.userRole;
    const { studentId: queryStudentId } = req.query;

    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const { User } = await import("../../user/model/user.model");
    const { Enrollment } = await import("../../enrollment/model/enrollment.model");
    const { Lesson } = await import("../../course/model/lesson.model");

    let studentIdToFetch = userId;

    // If guardian, get their linked child (student) from GuardianProfile
    if (userRole === "guardian") {
      const { GuardianProfile } = await import("../../user/model/guardianProfile.model");
      
      // Query GuardianProfile to get the authoritative student link
      const guardianProfiles = await GuardianProfile.find({ userId }).select("studentId");

      if (!guardianProfiles || guardianProfiles.length === 0) {
        return res.json({ 
          success: true, 
          data: { 
            orders: [], 
            enrollments: [],
            message: "No linked student found"
          } 
        });
      }

      // If studentId is provided as query param, verify it belongs to this guardian
      if (queryStudentId && typeof queryStudentId === 'string') {
        const linkedStudentIds = guardianProfiles.map((gp: any) => 
          gp.studentId?.toString()
        );
        
        if (linkedStudentIds.includes(queryStudentId)) {
          studentIdToFetch = queryStudentId;
        } else {
          return res.status(403).json({ 
            success: false, 
            message: "You do not have permission to view this student's data. This student is not linked to your account." 
          });
        }
      } else {
        // Otherwise, get their first linked student from GuardianProfile
        const firstProfile = guardianProfiles[0];
        studentIdToFetch = firstProfile.studentId?.toString() || (firstProfile.studentId ? firstProfile.studentId.toString() : '');
      }
    }
    // If student, verify they're trying to access their own data
    else if (userRole === "student") {
      // Student can only view their own data
      studentIdToFetch = userId;
    } else {
      // Other roles not allowed
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    // Get student's orders
    const orders = await Order.find({ userId: studentIdToFetch })
      .populate("courseId", "title thumbnail price")
      .populate("paymentMethodId", "name accountNumber accountName bankName branchName routingNumber swiftCode paymentNote")
      .sort({ createdAt: -1 })
      .lean();

    // Get student's enrollments
    const enrollments = await Enrollment.find({ studentId: studentIdToFetch })
      .populate("courseId", "title thumbnail price level")
      .sort({ createdAt: -1 })
      .lean();
    
    if (enrollments.length > 0) {
    }

    // Check for quarterly (all-access) subscription
    const now = new Date();
    const quarterlyOrder = await Order.findOne({
      userId: studentIdToFetch,
      planType: "quarterly",
      paymentStatus: "approved",
      isActive: true,
      endDate: { $gte: now },
    }).lean();

    let allCourseEnrollments: any[] = [...enrollments];
    let hasQuarterlyAccess = false;

    // If student has quarterly subscription, fetch all published courses
    if (quarterlyOrder) {
      hasQuarterlyAccess = true;
      
      const allPublishedCourses = await Course.find({
        isPublished: true,
        isAdminApproved: true,
      })
        .select("_id title thumbnail price discountPrice level")
        .lean();

      // Filter out courses already in enrollments
      const enrolledCourseIds = enrollments.map((e: any) => e.courseId._id.toString());
      const additionalCourses = allPublishedCourses.filter(
        (c: any) => !enrolledCourseIds.includes(c._id.toString())
      );

      // Add courses without enrollment records (quarterly access)
      const quarterlyEnrollments = additionalCourses.map((course: any) => ({
        _id: `quarterly-${course._id}`,
        studentId: studentIdToFetch,
        courseId: course,
        progress: 0,
        completionPercentage: 0,
        isCompleted: false,
        completedLessons: [],
        completedModules: [],
        completedAssignments: [],
        completedQuizzes: [],
        completedProjects: [],
        createdAt: quarterlyOrder.createdAt,
        updatedAt: quarterlyOrder.updatedAt,
        accessType: "quarterly",
      }));

      allCourseEnrollments = [...enrollments, ...quarterlyEnrollments];
    }

    // Fetch module data for each course to calculate progress
    const { Module } = await import("../../course/model/module.model");
    
    const enrichedEnrollments = await Promise.all(
      allCourseEnrollments.map(async (enrollment: any) => {
        try {
          const modules = await Module.find({ courseId: enrollment.courseId._id }).lean();
          
          // For each module, get lesson count
          const modulesWithLessons = await Promise.all(
            modules.map(async (module: any) => {
              const lessons = await Lesson.find({ moduleId: module._id }).lean();
              return {
                _id: module._id,
                title: module.title,
                orderIndex: module.orderIndex,
                lessons: lessons
              };
            })
          );
          
          return {
            _id: enrollment._id,
            studentId: enrollment.studentId,
            courseId: {
              _id: enrollment.courseId._id,
              title: enrollment.courseId.title,
              thumbnail: enrollment.courseId.thumbnail,
              price: enrollment.courseId.price,
              level: enrollment.courseId.level,
              modules: modulesWithLessons
            },
            progress: enrollment.progress || 0,
            completionPercentage: enrollment.completionPercentage || 0,
            isCompleted: enrollment.isCompleted || false,
            completedLessons: enrollment.completedLessons || [],
            createdAt: enrollment.createdAt,
            updatedAt: enrollment.updatedAt,
            accessType: enrollment.accessType || "enrollment",
          };
        } catch (enrollmentError) {
          return null;
        }
      })
    );

    // Filter out any null enrollments (errors)
    const validEnrollments = enrichedEnrollments.filter(e => e !== null);

    return res.json({
      success: true,
      data: {
        orders,
        enrollments: validEnrollments,
        hasQuarterlyAccess,
        student: {
          _id: studentIdToFetch,
        },
        _debug: {
          guardianId: userId,
          linkedStudentId: studentIdToFetch,
          enrollmentCount: validEnrollments.length,
          orderCount: orders.length
        }
      }
    });
  } catch (error: any) {
    res.status(publicErrorStatus(error)).json({
      success: false, 
      message: "Failed to fetch student data", 
      error: publicErrorMessage(error) 
    });
  }
};
// ===== ADMIN: Course Access Duration Management =====

/**
 * Set course access duration for a single enrollment (Admin only)
 */
export const setAccessDuration = async (req: Request, res: Response) => {
  try {
    const { enrollmentId, duration } = req.body;

    if (!enrollmentId || !duration) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: enrollmentId, duration",
      });
    }

    if (!["1-month", "2-months", "3-months", "lifetime"].includes(duration)) {
      return res.status(400).json({
        success: false,
        message: "Invalid duration. Must be: 1-month, 2-months, 3-months, or lifetime",
      });
    }

    const result = await setCourseAccessDurationService(enrollmentId, duration);

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to set access duration",
      error: publicErrorMessage(error),
    });
  }
};

/**
 * Extend course access for a user (Admin only)
 */
export const extendAccess = async (req: Request, res: Response) => {
  try {
    const { enrollmentId, newDuration } = req.body;

    if (!enrollmentId || !newDuration) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: enrollmentId, newDuration",
      });
    }

    if (!["1-month", "2-months", "3-months", "lifetime"].includes(newDuration)) {
      return res.status(400).json({
        success: false,
        message: "Invalid duration. Must be: 1-month, 2-months, 3-months, or lifetime",
      });
    }

    const result = await extendCourseAccessService(enrollmentId, newDuration);

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to extend access",
      error: publicErrorMessage(error),
    });
  }
};

/**
 * Reduce course access for a user (Admin only)
 */
export const reduceAccess = async (req: Request, res: Response) => {
  try {
    const { enrollmentId, newDuration } = req.body;

    if (!enrollmentId || !newDuration) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields: enrollmentId, newDuration",
      });
    }

    if (!["1-month", "2-months", "3-months", "lifetime"].includes(newDuration)) {
      return res.status(400).json({
        success: false,
        message: "Invalid duration. Must be: 1-month, 2-months, 3-months, or lifetime",
      });
    }

    const result = await reduceCourseAccessService(enrollmentId, newDuration);

    if (!result.success) {
      return res.status(400).json(result);
    }

    return res.json(result);
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to reduce access",
      error: publicErrorMessage(error),
    });
  }
};

/**
 * Get user's active and expired course access info
 */
export const getUserCourseAccess = async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "userId is required",
      });
    }

    const result = await getUserActiveCourseAccessService(userId);

    return res.json(result);
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to fetch user course access",
      error: publicErrorMessage(error),
    });
  }
};

// Capture phone/WhatsApp at checkout start for abandoned checkout rescue calls
export const captureAbandonedCheckout = async (req: Request, res: Response) => {
  try {
    const phone = (req.body.phone || "").toString().trim();
    const sessionKey = (req.body.sessionKey || "").toString().trim();
    if (!phone || phone.replace(/\D/g, "").length < 8) {
      return res.status(400).json({ success: false, message: "Valid phone number is required" });
    }

    const effectiveKey = sessionKey || `phone-${phone.replace(/\D/g, "")}`;
    const updateDoc: any = {
      sessionKey: effectiveKey,
      phone: phone.slice(0, 40),
      name: (req.body.name || "").toString().trim().slice(0, 120),
      email: (req.body.email || "").toString().trim().toLowerCase().slice(0, 160),
      studentName: (req.body.studentName || "").toString().trim().slice(0, 120),
      studentAgeOrClass: (req.body.studentAgeOrClass || "").toString().trim().slice(0, 80),
      planType: ["single", "quarterly", "kit", "school", "combo"].includes(req.body.planType) ? req.body.planType : "single",
      courseTitle: (req.body.courseTitle || "").toString().trim().slice(0, 200),
      comboName: (req.body.comboName || "").toString().trim().slice(0, 200),
      kitOption: ["none", "addon", "bundle"].includes(req.body.kitOption) ? req.body.kitOption : "none",
      amount: Math.max(0, Number(req.body.amount) || 0),
      lastStep: (req.body.lastStep || "contact_entered").toString().trim().slice(0, 60),
    };

    if (req.body.courseId && mongoose.Types.ObjectId.isValid(req.body.courseId)) {
      updateDoc.courseId = new mongoose.Types.ObjectId(req.body.courseId);
    }
    if (req.body.comboId && mongoose.Types.ObjectId.isValid(req.body.comboId)) {
      updateDoc.comboId = new mongoose.Types.ObjectId(req.body.comboId);
    }

    const lead = await AbandonedCheckout.findOneAndUpdate(
      { sessionKey: effectiveKey, status: { $ne: "converted" } },
      { $set: updateDoc, $setOnInsert: { status: "abandoned" } },
      { upsert: true, new: true }
    );

    return res.status(200).json({ success: true, data: lead });
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to capture checkout lead",
      error: publicErrorMessage(error),
    });
  }
};

// List abandoned checkouts for Admin rescue call queue
export const listAbandonedCheckouts = async (req: Request, res: Response) => {
  try {
    const status = req.query.status as string | undefined;
    const query: any = {};
    if (status && status !== "all") {
      query.status = status;
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      AbandonedCheckout.find(query).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
      AbandonedCheckout.countDocuments(query),
    ]);

    return res.json({
      success: true,
      data: items,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to load abandoned checkouts",
      error: publicErrorMessage(error),
    });
  }
};

// Update abandoned checkout status / notes (Admin & Manager)
export const updateAbandonedCheckout = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid record ID" });
    }

    const updates: any = {};
    if (req.body.status && ["abandoned", "contacted", "converted", "dismissed"].includes(req.body.status)) {
      updates.status = req.body.status;
    }
    if (typeof req.body.notes === "string") {
      updates.notes = req.body.notes.trim().slice(0, 500);
    }

    const updated = await AbandonedCheckout.findByIdAndUpdate(id, { $set: updates }, { new: true });
    if (!updated) {
      return res.status(404).json({ success: false, message: "Record not found" });
    }

    return res.json({ success: true, data: updated });
  } catch (error: any) {
    return res.status(publicErrorStatus(error)).json({
      success: false,
      message: "Failed to update record",
      error: publicErrorMessage(error),
    });
  }
};