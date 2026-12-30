import crypto from "crypto";
import bcrypt from "bcryptjs";
import { Request, Response } from "express";
import { Types } from "mongoose";
import { ENV } from "@/config/env";
import { Course } from "@/modules/course/model/course.model";
import { Combo } from "@/modules/course/model/combo.model";
import { Batch } from "@/modules/batch/model/batch.model";
import { Coupon } from "@/modules/coupon/model/coupon.model";
import { Enrollment } from "@/modules/enrollment/model/enrollment.model";
import { AbandonedCheckout } from "@/modules/order/model/abandonedCheckout.model";
import { Order } from "@/modules/order/model/order.model";
import { PaymentMethod } from "@/modules/payment/model/payment-method.model";
import { TrialBooking } from "@/modules/trialBooking/model/trialBooking.model";
import { User } from "@/modules/user/model/user.model";
import { getCoursePricing } from "@/utils/pricing";
import { sendOrderEmail } from "@/modules/order/service/order.service";
import { autoAssignStudentToBatch } from "@/modules/batch/service/batch.service";
import { AgentIdempotency } from "../model/agentIdempotency.model.js";
import { AgentLead } from "../model/agentLead.model.js";
import { TrialSlot } from "../model/trialSlot.model.js";
import { VERIFIED_AGENT_FAQS } from "../service/agentFaq.data.js";
import {
  hashIdempotencyKey,
  writeAgentAuditLog,
} from "../middleware/agentAuth.middleware.js";
import {
  NEWYEAR200_CODE,
  VERIFIED_PAYMENT_CONSTANTS,
  evaluateAgentCoupon,
  isConfirmedScheduleText,
  isWhatsAppNumberUsedAsPayment,
  resolveCourseAgeRange,
  resolveCourseKey,
  resolveCourseOrBundleTarget,
  resolveWebSlug,
} from "../service/agentPricing.service.js";

function mapOrderStatusForAgent(paymentStatus?: string): string {
  switch (paymentStatus) {
    case "approved":
      return "verified";
    case "rejected":
      return "rejected";
    default:
      return "payment_pending_manual_verification";
  }
}

function getIdempotencyKeyFromRequest(req: Request): string {
  const header = req.headers["idempotency-key"] || req.headers["x-idempotency-key"];
  const body = req.body || {};
  const raw =
    (typeof header === "string" ? header : Array.isArray(header) ? header[0] : "") ||
    body.idempotency_key ||
    body.idempotencyKey ||
    "";
  return typeof raw === "string" ? raw.trim().slice(0, 128) : "";
}

async function findIdempotentReplay(endpoint: string, rawKey: string) {
  if (!rawKey) return null;
  const keyHash = hashIdempotencyKey(rawKey);
  return AgentIdempotency.findOne({ endpoint, keyHash }).lean();
}

async function saveIdempotentResponse(
  endpoint: string,
  rawKey: string,
  resourceId: string,
  responseStatus: number,
  responseBody: Record<string, any>
) {
  if (!rawKey) return;
  try {
    const keyHash = hashIdempotencyKey(rawKey);
    await AgentIdempotency.updateOne(
      { endpoint, keyHash },
      {
        $setOnInsert: {
          endpoint,
          keyHash,
          rawKey,
          resourceId,
          responseStatus,
          responseBody,
        },
      },
      { upsert: true }
    );
  } catch {
    // Race condition safe via unique index
  }
}

// ---------------------------------------------------------------------------
// 1. GET /api/agent/courses
// ---------------------------------------------------------------------------
export const getAgentCourses = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const couponQuery =
      typeof req.query.coupon === "string" && req.query.coupon.trim()
        ? req.query.coupon.trim().toUpperCase()
        : NEWYEAR200_CODE;
    const environment = req.agentKey?.environment || "live";

    const [courses, batches, bundle] = await Promise.all([
      Course.find({ isPublished: true })
        .populate("instructorId", "name")
        .populate("instructorIds", "name")
        .sort({ isFeatured: -1, createdAt: 1 })
        .lean(),
      Batch.find({ status: { $in: ["upcoming", "ongoing"] } })
        .sort({ startDate: 1, batchNumber: -1 })
        .lean(),
      Combo.findOne({ isActive: true }).sort({ featured: -1, createdAt: -1 }).lean(),
    ]);

    const baseUrl = ENV.FRONTEND_URL.replace(/\/$/, "");
    const enrichedCourses = await Promise.all(
      courses.map(async (c: any) => {
        const pricing = getCoursePricing(c);
        const slug = resolveCourseKey(c);
        const webSlug = resolveWebSlug(c);
        const couponEval = await evaluateAgentCoupon({
          code: couponQuery,
          orderAmount: pricing.effectivePrice,
          courseId: c._id.toString(),
          environment,
        });

        const activeBatch = batches.find(
          (b: any) => b.courseId?.toString() === c._id.toString()
        );
        const now = new Date();
        const upcomingBatch = batches.find(
          (b: any) =>
            b.courseId?.toString() === c._id.toString() &&
            (b.status === "upcoming" || (b.startDate && new Date(b.startDate) >= now))
        );
        const batchSeatsLeft = activeBatch
          ? Math.max(0, (activeBatch.maxStudents || 15) - (activeBatch.enrolledStudents?.length || 0))
          : null;
        const seatsLeft =
          typeof c.seatsLeft === "number"
            ? c.seatsLeft
            : batchSeatsLeft ?? c.maxBatchSize ?? 15;

        const rawSchedule = c.batchSchedule || activeBatch?.schedule || "";
        const confirmed = isConfirmedScheduleText(rawSchedule);

        const durationHours = Number(c.duration) || (slug === "python" ? 48 : 64);
        const classesPerWeek = 2;
        const hoursPerClass = 2;
        const durationWeeks = Math.max(1, Math.round(durationHours / (classesPerWeek * hoursPerClass)));

        const primaryTeacher = c.instructorId && typeof c.instructorId === "object"
          ? { id: c.instructorId._id?.toString(), name: c.instructorId.name }
          : null;

        const batchStartDisplay =
          (c.nextBatchStartDate && String(c.nextBatchStartDate).trim()) ||
          (upcomingBatch?.startDate
            ? new Date(upcomingBatch.startDate).toISOString().split("T")[0]
            : "10 Jan 2027");

        return {
          id: c._id.toString(),
          slug,
          webSlug,
          title: c.title,
          type: c.type,
          price: pricing.originalPrice,
          offerPrice: pricing.effectivePrice,
          discountPercent: pricing.discountPercent,
          coupon: {
            code: couponEval.code,
            isValid: couponEval.isValid,
            discountAmount: couponEval.discountAmount,
            finalPrice: couponEval.finalAmount,
            validUntil: couponEval.validUntil,
            reason: couponEval.reason || null,
          },
          duration: `${durationHours} Hours`,
          durationHours,
          classesPerWeek,
          hoursPerClass,
          durationWeeks,
          weeklySchedule: "2 classes/week • 2 hrs/class",
          ageRange: resolveCourseAgeRange(c),
          batchStart: batchStartDisplay,
          batchStartIso: batchStartDisplay === "10 Jan 2027" ? "2027-01-10" : batchStartDisplay,
          classSchedule: {
            confirmed,
            text: confirmed ? rawSchedule.trim() : null,
          },
          seatsLeft,
          maxBatchSize: c.maxBatchSize || activeBatch?.maxStudents || 15,
          teacher: primaryTeacher,
          teachers: Array.isArray(c.instructorIds)
            ? c.instructorIds
                .filter((t: any) => t && t.name)
                .map((t: any) => ({ id: t._id?.toString(), name: t.name }))
            : [],
          url: `${baseUrl}/courses/${webSlug}/`,
        };
      })
    );

    let bundleInfo: any = null;
    if (bundle) {
      const bOffer =
        typeof bundle.discountPrice === "number" &&
        bundle.discountPrice > 0 &&
        bundle.discountPrice < bundle.price
          ? bundle.discountPrice
          : bundle.price;
      const bCoupon = await evaluateAgentCoupon({
        code: couponQuery,
        orderAmount: bOffer,
        environment,
      });
      bundleInfo = {
        id: bundle._id.toString(),
        slug: "bundle",
        title: bundle.name,
        price: bundle.price,
        offerPrice: bOffer,
        coupon: {
          code: bCoupon.code,
          isValid: bCoupon.isValid,
          discountAmount: bCoupon.discountAmount,
          finalPrice: bCoupon.finalAmount,
          validUntil: bCoupon.validUntil,
          reason: bCoupon.reason || null,
        },
        includesKit: true,
        freeDelivery: true,
        url: `${baseUrl}/bundle/${bundle._id.toString()}/`,
      };
    }

    await writeAgentAuditLog({
      req,
      action: "agent.courses.list",
      statusCode: 200,
      durationMs: Date.now() - startedAt,
    });

    return res.status(200).json({
      success: true,
      courses: enrichedCourses,
      bundle: bundleInfo,
      paymentInfo: VERIFIED_PAYMENT_CONSTANTS,
    });
  } catch (err: any) {
    await writeAgentAuditLog({
      req,
      action: "agent.courses.list",
      statusCode: 500,
      durationMs: Date.now() - startedAt,
      errorMessage: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: "courses_fetch_failed",
      message: "Failed to fetch live course data.",
    });
  }
};

// ---------------------------------------------------------------------------
// 2. GET /api/agent/batches
// ---------------------------------------------------------------------------
export const getAgentBatches = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const statusParam = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const filter: any = statusParam
      ? { status: statusParam }
      : { status: { $in: ["upcoming", "ongoing"] } };

    const batches = await Batch.find(filter)
      .populate("courseId", "title slug duration nextBatchStartDate batchSchedule seatsLeft")
      .populate("instructorId", "name")
      .sort({ startDate: 1, batchNumber: 1 })
      .lean();

    const courseSlugFilter =
      typeof (req.query.courseSlug || req.query.course_key || req.query.course) === "string"
        ? String(req.query.courseSlug || req.query.course_key || req.query.course).trim().toLowerCase()
        : "";
    const courseIdFilter =
      typeof (req.query.course_id || req.query.courseId) === "string"
        ? String(req.query.course_id || req.query.courseId).trim()
        : "";

    const formatted = batches
      .map((b: any) => {
        const course = b.courseId && typeof b.courseId === "object" ? b.courseId : null;
        const courseKey = resolveCourseKey(course);
        const webSlug = resolveWebSlug(course);
        if (courseIdFilter && course?._id?.toString() !== courseIdFilter) {
          return null;
        }
        if (courseSlugFilter && courseKey !== courseSlugFilter && webSlug !== courseSlugFilter) {
          return null;
        }
        const enrolledCount = Array.isArray(b.enrolledStudents) ? b.enrolledStudents.length : 0;
        const maxStudents = b.maxStudents || 15;
        const scheduleText = b.schedule || course?.batchSchedule || "";
        return {
          id: b._id.toString(),
          batchNumber: b.batchNumber,
          batchName: b.batchName,
          courseId: course?._id?.toString() || null,
          courseTitle: course?.title || "",
          courseSlug: courseKey,
          status: b.status,
          startDate: b.startDate || null,
          nextBatchStartDate: course?.nextBatchStartDate || "10 Jan 2027",
          durationHours: course?.duration || null,
          classesPerWeek: 2,
          hoursPerClass: 2,
          endDate: b.endDate || null,
          scheduleConfirmed: isConfirmedScheduleText(scheduleText),
          schedule: isConfirmedScheduleText(scheduleText) ? scheduleText.trim() : null,
          maxStudents,
          enrolledCount,
          seatsLeft:
            typeof course?.seatsLeft === "number"
              ? course.seatsLeft
              : Math.max(0, maxStudents - enrolledCount),
          instructor:
            b.instructorId && typeof b.instructorId === "object"
              ? { id: b.instructorId._id?.toString(), name: b.instructorId.name }
              : null,
        };
      })
      .filter(Boolean);

    await writeAgentAuditLog({
      req,
      action: "agent.batches.list",
      statusCode: 200,
      durationMs: Date.now() - startedAt,
    });

    return res.status(200).json({
      success: true,
      count: formatted.length,
      batches: formatted,
    });
  } catch (err: any) {
    await writeAgentAuditLog({
      req,
      action: "agent.batches.list",
      statusCode: 500,
      durationMs: Date.now() - startedAt,
      errorMessage: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: "batches_fetch_failed",
      message: "Failed to load live batches.",
    });
  }
};

// ---------------------------------------------------------------------------
// 3. GET /api/agent/trial-slots (strictly real slots only, never fabricated)
// ---------------------------------------------------------------------------
export const getAgentTrialSlots = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    let programFilter =
      typeof (req.query.program || req.query.course_key || req.query.courseSlug) === "string"
        ? String(req.query.program || req.query.course_key || req.query.courseSlug).trim().toLowerCase()
        : "";
    const courseIdParam =
      typeof (req.query.course_id || req.query.courseId) === "string"
        ? String(req.query.course_id || req.query.courseId).trim()
        : "";

    if (!programFilter && courseIdParam && Types.ObjectId.isValid(courseIdParam)) {
      const courseDoc = await Course.findById(courseIdParam).select("title slug").lean();
      if (courseDoc) {
        programFilter = resolveCourseKey(courseDoc);
      }
    }

    const query: any = {
      isActive: true,
      startAt: { $gte: new Date() },
      $expr: { $lt: ["$bookedCount", "$capacity"] },
    };

    if (programFilter && ["python", "robotics"].includes(programFilter)) {
      query.program = { $in: [programFilter, "any"] };
    }

    const slots = await TrialSlot.find(query)
      .populate("instructorId", "name")
      .sort({ startAt: 1 })
      .lean();

    const formatted = slots.map((s: any) => ({
      id: s._id.toString(),
      label: s.label || "",
      start: s.startAt,
      end: s.endAt,
      program: s.program,
      capacity: s.capacity,
      booked: s.bookedCount,
      availableSeats: Math.max(0, s.capacity - s.bookedCount),
      instructorName:
        (s.instructorId && typeof s.instructorId === "object" ? s.instructorId.name : "") ||
        s.instructorName ||
        null,
    }));

    await writeAgentAuditLog({
      req,
      action: "agent.trial_slots.list",
      statusCode: 200,
      durationMs: Date.now() - startedAt,
    });

    return res.status(200).json({
      success: true,
      count: formatted.length,
      slots: formatted,
      message:
        formatted.length === 0
          ? "No confirmed trial slots are currently scheduled; submit trial booking for manual team scheduling."
          : undefined,
    });
  } catch (err: any) {
    await writeAgentAuditLog({
      req,
      action: "agent.trial_slots.list",
      statusCode: 500,
      durationMs: Date.now() - startedAt,
      errorMessage: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: "trial_slots_fetch_failed",
      message: "Failed to load trial slots.",
    });
  }
};

// ---------------------------------------------------------------------------
// 4. POST /api/agent/trial-bookings
// ---------------------------------------------------------------------------
export const createAgentTrialBooking = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const isTest = req.agentKey?.environment === "staging" || Boolean(req.body?.isTest || req.body?.is_test);
  const idempotencyKey = getIdempotencyKeyFromRequest(req);

  try {
    if (idempotencyKey) {
      const replay = await findIdempotentReplay("trial-booking", idempotencyKey);
      if (replay) {
        await writeAgentAuditLog({
          req,
          action: "agent.trial_booking.create",
          statusCode: 200,
          trialBookingId: replay.resourceId,
          idempotencyKey,
          isDuplicate: true,
          isTest,
          durationMs: Date.now() - startedAt,
        });
        return res.status(200).json({ ...replay.responseBody, duplicate: true });
      }
    }

    const body = req.body || {};
    const parentName = (body.parentName || body.parent_name || body.student_name || "").trim();
    const parentPhone = (
      body.mobile ||
      body.whatsapp ||
      body.parentPhone ||
      body.parent_phone ||
      body.channel_customer_id ||
      ""
    ).trim();
    const parentEmail = (body.email || body.parentEmail || body.parent_email || "").trim().toLowerCase();
    const childAge = (
      body.childAge ||
      body.child_age ||
      body.studentAge ||
      body.student_age ||
      body.studentClass ||
      body.student_class ||
      ""
    ).toString().trim();
    const program = (body.program || body.course || body.course_key || body.trackInterest || "Python & AI").trim();
    const preferredWindow = (body.preferredWindow || body.preferred_window || "").trim();
    const slotId = (body.slotId || body.slot_id || "").trim();

    if (!parentName || !parentPhone || !childAge) {
      const msg = "parent_name, parent_phone/mobile, and child_age/class are required.";
      await writeAgentAuditLog({
        req,
        action: "agent.trial_booking.create",
        statusCode: 400,
        idempotencyKey,
        isTest,
        durationMs: Date.now() - startedAt,
        errorMessage: msg,
      });
      return res.status(400).json({ success: false, error: "validation_error", message: msg });
    }

    let bookedSlot: any = null;
    if (slotId) {
      if (!Types.ObjectId.isValid(slotId)) {
        return res.status(400).json({
          success: false,
          error: "invalid_slot_id",
          message: "slot_id is not a valid trial slot ID.",
        });
      }
      bookedSlot = await TrialSlot.findOneAndUpdate(
        {
          _id: slotId,
          isActive: true,
          startAt: { $gte: new Date() },
          $expr: { $lt: ["$bookedCount", "$capacity"] },
        },
        { $inc: { bookedCount: 1 } },
        { new: true }
      );
      if (!bookedSlot) {
        return res.status(409).json({
          success: false,
          error: "slot_unavailable",
          message: "Selected trial slot is unavailable or already full.",
        });
      }
    }

    const booking = await TrialBooking.create({
      parentName,
      parentPhone,
      parentEmail,
      studentAge: childAge,
      trackInterest: program,
      source: isTest ? "whatsapp_agent_staging" : "whatsapp_agent",
      status: bookedSlot ? "scheduled" : "pending",
      scheduledDate: bookedSlot ? bookedSlot.startAt.toISOString().split("T")[0] : "",
      scheduledTime: bookedSlot ? bookedSlot.startAt.toISOString() : "",
      assignedInstructorId: bookedSlot?.instructorId || undefined,
      notes: [
        preferredWindow ? `Preferred window: ${preferredWindow}` : "",
        body.channel_customer_id ? `WhatsApp: ${body.channel_customer_id}` : "",
        isTest ? "[STAGING TEST]" : "",
      ]
        .filter(Boolean)
        .join(" | "),
    });

    const responseBody = {
      success: true,
      id: booking._id.toString(),
      trial_id: booking._id.toString(),
      status: bookedSlot ? "scheduled" : "pending_schedule",
      db_status: booking.status,
      slot_id: bookedSlot?._id?.toString() || null,
      is_test: isTest,
      duplicate: false,
    };

    if (idempotencyKey) {
      await saveIdempotentResponse(
        "trial-booking",
        idempotencyKey,
        booking._id.toString(),
        201,
        responseBody
      );
    }

    await writeAgentAuditLog({
      req,
      action: "agent.trial_booking.create",
      statusCode: 201,
      trialBookingId: booking._id.toString(),
      targetEmail: parentEmail,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
    });

    return res.status(201).json(responseBody);
  } catch (err: any) {
    await writeAgentAuditLog({
      req,
      action: "agent.trial_booking.create",
      statusCode: 500,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      errorMessage: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: "trial_booking_failed",
      message: err?.message || "Failed to create trial booking.",
    });
  }
};

// ---------------------------------------------------------------------------
// 5. POST /api/agent/orders
// ---------------------------------------------------------------------------
export const createAgentOrder = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const environment = req.agentKey?.environment || "live";
  const isTest = environment === "staging" || Boolean(req.body?.isTest || req.body?.is_test);
  const idempotencyKey = getIdempotencyKeyFromRequest(req);

  try {
    // 1) Idempotent replay check
    if (idempotencyKey) {
      const replay = await findIdempotentReplay("order", idempotencyKey);
      if (replay) {
        await writeAgentAuditLog({
          req,
          action: "agent.order.create",
          statusCode: 200,
          orderId: replay.resourceId,
          idempotencyKey,
          isDuplicate: true,
          isTest,
          durationMs: Date.now() - startedAt,
        });
        return res.status(200).json({ ...replay.responseBody, duplicate: true });
      }
    }

    const body = req.body || {};
    const studentName = (body.student_full_name || body.studentName || "").trim();
    const studentAge = (body.student_age || body.studentAge || "").toString().trim();
    const studentClass = (body.student_class || body.studentClass || "").toString().trim();
    const studentAgeOrClass = (
      body.studentAgeOrClass ||
      [studentAge ? `Age ${studentAge}` : "", studentClass ? `Class ${studentClass}` : ""]
        .filter(Boolean)
        .join(" / ")
    ).trim();
    const parentPhone = (body.parent_phone || body.parentPhone || body.mobile || "").trim();
    const email = (body.email || body.parent_email || "").trim().toLowerCase();
    const courseInput = (
      body.course_key ||
      body.courseSlug ||
      body.course_slug ||
      body.course ||
      body.courseId ||
      body.comboId ||
      ""
    ).toString().trim();

    const paymentObj = body.payment && typeof body.payment === "object" ? body.payment : {};
    const paymentMethodInput = (
      paymentObj.method ||
      body.paymentMethod ||
      body.payment_method ||
      "bkash"
    ).toString().trim().toLowerCase();
    const bkashTarget = (paymentObj.bkash_number || body.bkashNumber || "").toString().trim();
    const senderNumber = (
      paymentObj.sender_number ||
      body.senderNumber ||
      body.sender_number ||
      ""
    ).toString().trim();
    const trxId = (
      paymentObj.trx_id ||
      body.trxId ||
      body.trx_id ||
      body.transactionId ||
      ""
    ).toString().trim();

    const deliveryObj =
      (body.delivery && typeof body.delivery === "object" ? body.delivery : null) ||
      (body.deliveryAddress && typeof body.deliveryAddress === "object" ? body.deliveryAddress : null);

    const consentAccepted =
      body.terms_accepted === true ||
      body.termsAccepted === true ||
      Boolean(body.consent && (body.consent.accepted !== false));

    if (!studentName || !studentAgeOrClass || !parentPhone || !courseInput || !trxId || !senderNumber) {
      const msg =
        "student_full_name, student age/class, parent_phone, course_key, sender_number, and trx_id are required.";
      return res.status(400).json({ success: false, error: "validation_error", message: msg });
    }

    if (!consentAccepted) {
      return res.status(400).json({
        success: false,
        error: "consent_required",
        message: "Customer enrolment consent (terms_accepted / consent) is required.",
      });
    }

    if (isWhatsAppNumberUsedAsPayment(bkashTarget)) {
      return res.status(400).json({
        success: false,
        error: "invalid_payment_receiver",
        message: `WhatsApp contact ${VERIFIED_PAYMENT_CONSTANTS.whatsappNumber} is NOT a bKash payment number. Use bKash ${VERIFIED_PAYMENT_CONSTANTS.bkashNumber}.`,
      });
    }

    // 2) Duplicate TrxID protection (never create a second order for an existing TrxID)
    const existingByTrx = await Order.findOne({ transactionId: trxId }).lean();
    if (existingByTrx) {
      const sameCustomer =
        existingByTrx.senderNumber === senderNumber ||
        existingByTrx.studentDetails?.parentPhone === parentPhone;

      const existingPayload = {
        success: sameCustomer,
        duplicate: true,
        existing_id: existingByTrx._id.toString(),
        id: existingByTrx._id.toString(),
        order_id: existingByTrx._id.toString(),
        status: mapOrderStatusForAgent(existingByTrx.paymentStatus),
        payment_status: existingByTrx.paymentStatus,
        message: sameCustomer
          ? "Order already exists for this TrxID; returning existing order."
          : "Duplicate TrxID belongs to an existing order.",
      };

      await writeAgentAuditLog({
        req,
        action: "agent.order.create",
        statusCode: sameCustomer ? 200 : 409,
        orderId: existingByTrx._id.toString(),
        idempotencyKey,
        isDuplicate: true,
        isTest,
        durationMs: Date.now() - startedAt,
        metadata: { trxId },
      });

      return res.status(sameCustomer ? 200 : 409).json(existingPayload);
    }

    // 3) Resolve Course / Bundle target and validate server-side pricing
    const target = await resolveCourseOrBundleTarget(courseInput);
    if (!target) {
      return res.status(404).json({
        success: false,
        error: "course_or_bundle_not_found",
        message: `Could not find published course or bundle matching "${courseInput}".`,
      });
    }

    const isBundle = target.kind === "bundle";
    if (isBundle) {
      const recipientName = (deliveryObj?.recipient_name || deliveryObj?.name || "").trim();
      const deliveryPhone = (deliveryObj?.phone || "").trim();
      const fullAddress = (deliveryObj?.full_address || deliveryObj?.fullAddress || "").trim();
      const city = (deliveryObj?.city_district || deliveryObj?.city || "").trim();
      if (!recipientName || !deliveryPhone || !fullAddress || !city) {
        return res.status(400).json({
          success: false,
          error: "delivery_address_required",
          message:
            "Delivery fields (recipient_name, phone, full_address, city_district) are required for bundle orders.",
        });
      }
    }

    // Server-side coupon calculation (ignores client expected_amount_bdt for pricing)
    const rawCoupon = (body.coupon_code || body.couponCode || body.coupon || "").trim();
    let discountAmount = 0;
    let appliedCouponCode = "";
    if (rawCoupon) {
      const couponEval = await evaluateAgentCoupon({
        code: rawCoupon,
        orderAmount: target.basePrice,
        courseId: target.kind === "single" ? target.course._id.toString() : undefined,
        environment,
      });
      if (!couponEval.isValid) {
        return res.status(400).json({
          success: false,
          error: "invalid_coupon",
          message: couponEval.reason || `Coupon "${rawCoupon}" is not valid.`,
        });
      }
      discountAmount = couponEval.discountAmount;
      appliedCouponCode = couponEval.code;
    }

    const computedFinalPrice = Math.max(0, target.basePrice - discountAmount);

    // 4) Resolve payment method in DB (bKash vs Bank)
    const activeMethods = await PaymentMethod.find({ isActive: true }).sort({ order: 1 }).lean();
    if (activeMethods.length === 0) {
      return res.status(503).json({
        success: false,
        error: "payment_methods_unavailable",
        message: "No active payment methods configured on website.",
      });
    }
    const matchedMethod =
      activeMethods.find((m: any) => m.name.toLowerCase().includes(paymentMethodInput)) ||
      (paymentMethodInput === "bkash"
        ? activeMethods.find((m: any) => /bkash/i.test(m.name))
        : activeMethods.find((m: any) => /bank/i.test(m.name)));

    if (!matchedMethod) {
      return res.status(400).json({
        success: false,
        error: "unsupported_payment_method",
        message: `Supported payment methods: ${activeMethods.map((m: any) => m.name).join(", ")}`,
      });
    }

    // 5) Resolve or create customer user cleanly (no password exposure here)
    const cleanPhoneDigits = parentPhone.replace(/\D/g, "") || Date.now().toString();
    const resolvedEmail = email || `wa-${cleanPhoneDigits}@checkout.learnandgrow.io`;
    let user = await User.findOne({
      $or: [{ email: resolvedEmail }, { phone: parentPhone }],
    });
    if (!user) {
      const placeholderPass = await bcrypt.hash(crypto.randomBytes(16).toString("hex"), 10);
      user = await User.create({
        name: (body.parent_name || body.parentName || studentName).trim(),
        email: resolvedEmail,
        phone: parentPhone,
        password: placeholderPass,
        role: "student",
        isVerified: Boolean(email),
        mustChangePassword: true,
      });
    }

    // 6) Create pending order (NEVER approved / active here)
    const orderPayload: any = {
      userId: user._id,
      planType: isBundle ? "combo" : "single",
      ...(target.kind === "single"
        ? { courseId: target.course._id }
        : { comboId: target.combo._id }),
      includeKit: isBundle,
      kitOption: isBundle ? "bundle" : "none",
      kitPrice: 0,
      paymentMethodId: matchedMethod._id,
      transactionId: trxId,
      senderNumber,
      paymentNote: isTest
        ? `[STAGING AGENT ORDER] Created by ${req.agentKey?.name}`
        : `Submitted via WhatsApp AI Agent (${req.agentKey?.name || "agent"})`,
      paymentStatus: "pending",
      isActive: false,
      price: computedFinalPrice,
      originalPrice: target.originalPrice,
      discountAmount,
      ...(appliedCouponCode ? { couponCode: appliedCouponCode } : {}),
      studentDetails: {
        studentName,
        studentAgeOrClass,
        parentPhone,
        parentEmail: email || user.email || "",
      },
      ...(deliveryObj && isBundle
        ? {
            deliveryAddress: {
              name: (deliveryObj.recipient_name || deliveryObj.name || studentName).trim(),
              phone: (deliveryObj.phone || parentPhone).trim(),
              fullAddress: (deliveryObj.full_address || deliveryObj.fullAddress || "").trim(),
              city: (deliveryObj.city_district || deliveryObj.city || "").trim(),
              postalCode: (deliveryObj.postal_code || deliveryObj.postalCode || "1200").trim(),
            },
          }
        : {}),
      isTest,
      agentSource: isTest ? "whatsapp_agent_staging" : "whatsapp_agent",
      agentKeyId: req.agentKey?._id ? new Types.ObjectId(req.agentKey._id) : undefined,
      channelCustomerId: (body.channel_customer_id || body.channelCustomerId || "").trim(),
      idempotencyKey,
      consent: {
        method: body.consent?.method || "whatsapp_chat",
        acceptedAt: body.consent?.at ? new Date(body.consent.at) : new Date(),
        termsAccepted: consentAccepted,
      },
    };

    const createdOrder = await new Order(orderPayload).save();

    if (!isTest) {
      const populatedOrder = await Order.findById(createdOrder._id)
        .populate("courseId", "title thumbnail")
        .populate("comboId", "name duration")
        .populate("paymentMethodId", "name accountNumber accountName bankName branchName routingNumber swiftCode paymentNote")
        .populate("userId", "name email phone");
      void sendOrderEmail(populatedOrder).catch(() => {});
    }

    const responseBody = {
      success: true,
      id: createdOrder._id.toString(),
      order_id: createdOrder._id.toString(),
      enrolment_id: null,
      status: "payment_pending_manual_verification",
      payment_status: "pending",
      enrolment_status: "payment_pending_manual_verification",
      amount_bdt: computedFinalPrice,
      original_amount_bdt: target.originalPrice,
      discount_amount_bdt: discountAmount,
      coupon_code: appliedCouponCode || null,
      free_delivery: isBundle,
      is_test: isTest,
      duplicate: false,
    };

    if (idempotencyKey) {
      await saveIdempotentResponse(
        "order",
        idempotencyKey,
        createdOrder._id.toString(),
        201,
        responseBody
      );
    }

    await writeAgentAuditLog({
      req,
      action: "agent.order.create",
      statusCode: 201,
      orderId: createdOrder._id.toString(),
      targetEmail: email,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      metadata: {
        courseKey: courseInput,
        amountBdt: computedFinalPrice,
        coupon: appliedCouponCode || null,
      },
    });

    return res.status(201).json(responseBody);
  } catch (err: any) {
    await writeAgentAuditLog({
      req,
      action: "agent.order.create",
      statusCode: 500,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      errorMessage: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: "order_creation_failed",
      message: err?.message || "Failed to create order.",
    });
  }
};

// ---------------------------------------------------------------------------
// 6. GET /api/agent/orders/:id
// ---------------------------------------------------------------------------
export const getAgentOrderStatus = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const { id } = req.params;
    if (!Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        error: "invalid_order_id",
        message: "Order ID must be a valid ID.",
      });
    }

    const order: any = await Order.findById(id)
      .populate("courseId", "title slug duration")
      .populate("comboId", "name courses duration")
      .populate("paymentMethodId", "name accountNumber")
      .populate("userId", "name email phone mustChangePassword")
      .lean();

    if (!order) {
      return res.status(404).json({
        success: false,
        error: "order_not_found",
        message: "Order not found.",
      });
    }

    let enrolment: any = null;
    if (order.paymentStatus === "approved") {
      const targetCourseId =
        order.planType === "single"
          ? order.courseId?._id || order.courseId
          : order.comboId?.courses?.[0];
      if (targetCourseId) {
        enrolment = await Enrollment.findOne({
          studentId: order.userId?._id || order.userId,
          courseId: targetCourseId,
        })
          .select("_id batchId batchNumber accessStartDate accessEndDate")
          .lean();
      }
    }

    await writeAgentAuditLog({
      req,
      action: "agent.order.read",
      statusCode: 200,
      orderId: order._id.toString(),
      isTest: Boolean(order.isTest),
      durationMs: Date.now() - startedAt,
    });

    return res.status(200).json({
      success: true,
      id: order._id.toString(),
      order_id: order._id.toString(),
      status: mapOrderStatusForAgent(order.paymentStatus),
      payment_status: order.paymentStatus,
      is_active: Boolean(order.isActive),
      is_test: Boolean(order.isTest),
      plan_type: order.planType,
      course: order.courseId
        ? {
            id: order.courseId._id?.toString(),
            slug: resolveCourseKey(order.courseId),
            title: order.courseId.title,
          }
        : null,
      bundle: order.comboId
        ? {
            id: order.comboId._id?.toString(),
            name: order.comboId.name,
          }
        : null,
      amount_bdt: order.price,
      original_amount_bdt: order.originalPrice ?? order.price,
      discount_amount_bdt: order.discountAmount ?? 0,
      coupon_code: order.couponCode || null,
      trx_id: order.transactionId || null,
      sender_number: order.senderNumber || null,
      payment_method: order.paymentMethodId?.name || null,
      kit_included: Boolean(order.includeKit || order.planType === "combo"),
      delivery_address: order.deliveryAddress || null,
      student_details: order.studentDetails || null,
      enrolment: enrolment
        ? {
            enrolled: true,
            enrolment_id: enrolment._id.toString(),
            batch_number: enrolment.batchNumber || null,
          }
        : { enrolled: false, enrolment_id: null },
      created_at: order.createdAt,
      updated_at: order.updatedAt,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "order_lookup_failed",
      message: err?.message || "Failed to fetch order status.",
    });
  }
};

// ---------------------------------------------------------------------------
// 7. POST /api/agent/accounts
// ---------------------------------------------------------------------------
export const createAgentAccount = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const isTest = req.agentKey?.environment === "staging" || Boolean(req.body?.isTest);
  const idempotencyKey = getIdempotencyKeyFromRequest(req);

  try {
    const body = req.body || {};
    const email = (body.email || "").trim().toLowerCase();
    const name = (body.name || "").trim();
    const phone = (body.phone || body.mobile || "").trim();
    // Strictly allow only student or guardian accounts via agent API
    const role = body.role === "guardian" ? "guardian" : "student";

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) {
      return res.status(400).json({
        success: false,
        error: "validation_error",
        message: "Valid email and name are required.",
      });
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      // Security: Never reset or reveal an existing user's password!
      await writeAgentAuditLog({
        req,
        action: "agent.account.create",
        statusCode: 200,
        targetEmail: email,
        idempotencyKey,
        isDuplicate: true,
        isTest,
        durationMs: Date.now() - startedAt,
      });

      return res.status(200).json({
        success: true,
        created: false,
        id: existingUser._id.toString(),
        user_id: existingUser._id.toString(),
        email: existingUser.email,
        name: existingUser.name,
        role: existingUser.role,
        must_change_password: Boolean(existingUser.mustChangePassword),
        login_url: `${ENV.FRONTEND_URL.replace(/\/$/, "")}/login`,
        message: "Account already exists; existing password was kept unchanged.",
      });
    }

    // Generate strong temporary password returned ONCE in response
    const tempPassword = `Lg${crypto.randomBytes(6).toString("base64url")}9`;
    const hashedPassword = await bcrypt.hash(tempPassword, 10);

    const newUser = await User.create({
      name,
      email,
      ...(phone ? { phone } : {}),
      password: hashedPassword,
      role,
      isVerified: true,
      mustChangePassword: true,
    });

    await writeAgentAuditLog({
      req,
      action: "agent.account.create",
      statusCode: 201,
      targetEmail: email,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      metadata: { userId: newUser._id.toString(), role },
    });

    return res.status(201).json({
      success: true,
      created: true,
      id: newUser._id.toString(),
      user_id: newUser._id.toString(),
      email: newUser.email,
      name: newUser.name,
      role: newUser.role,
      temporary_password: tempPassword,
      temp_password: tempPassword,
      must_change_password: true,
      login_url: `${ENV.FRONTEND_URL.replace(/\/$/, "")}/login`,
    });
  } catch (err: any) {
    await writeAgentAuditLog({
      req,
      action: "agent.account.create",
      statusCode: 500,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      errorMessage: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: "account_creation_failed",
      message: err?.message || "Failed to create account.",
    });
  }
};

// ---------------------------------------------------------------------------
// 8. POST /api/agent/enrolments  (also mounted at /api/agent/access/grant)
// ---------------------------------------------------------------------------
export const createAgentEnrolment = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const isTest = req.agentKey?.environment === "staging" || Boolean(req.body?.isTest);
  const idempotencyKey = getIdempotencyKeyFromRequest(req);

  try {
    if (idempotencyKey) {
      const replay = await findIdempotentReplay("enrolment", idempotencyKey);
      if (replay) {
        return res.status(200).json({ ...replay.responseBody, duplicate: true });
      }
    }

    const body = req.body || {};
    const orderId = (body.order_id || body.orderId || "").toString().trim();
    const email = (body.email || body.accountEmail || "").toString().trim().toLowerCase();
    const courseInput = (body.course || body.course_key || body.courseSlug || body.courseId || "").toString().trim();
    const acceptedBy = (body.accepted_by || body.acceptedBy || "").toString().trim();

    if (!orderId || !Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({
        success: false,
        error: "invalid_order_id",
        message: "Valid order_id is required.",
      });
    }

    const order: any = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({
        success: false,
        error: "order_not_found",
        message: "Order not found.",
      });
    }

    // HARD GUARD: Never allow enrolment before Riyad/team manually approves payment
    if (order.paymentStatus !== "approved") {
      await writeAgentAuditLog({
        req,
        action: "agent.enrolment.create",
        statusCode: 409,
        orderId,
        targetEmail: email,
        idempotencyKey,
        isTest,
        durationMs: Date.now() - startedAt,
        errorMessage: `Order status is ${order.paymentStatus}, verification required`,
      });
      return res.status(409).json({
        success: false,
        error: "order_not_verified",
        message: "Enrolment is allowed only after manual payment verification (paymentStatus=approved).",
        order_id: orderId,
        status: mapOrderStatusForAgent(order.paymentStatus),
      });
    }

    // Resolve target student account (email if given, else order.userId)
    let targetUser: any = null;
    if (email) {
      targetUser = await User.findOne({ email });
      if (!targetUser) {
        return res.status(404).json({
          success: false,
          error: "account_not_found",
          message: `No user account found for ${email}. Create account first via POST /api/agent/accounts.`,
        });
      }
      // If order was placed without email (shadow checkout user), link order cleanly to real account
      if (order.userId?.toString() !== targetUser._id.toString()) {
        const orderUser = await User.findById(order.userId).select("email").lean();
        if (!orderUser || orderUser.email?.endsWith("@checkout.learnandgrow.io")) {
          order.userId = targetUser._id;
          await order.save();
        }
      }
    } else {
      targetUser = await User.findById(order.userId);
    }

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        error: "account_not_found",
        message: "Target student account could not be resolved.",
      });
    }

    // Determine course IDs to enrol
    let courseIds: Types.ObjectId[] = [];
    if (order.planType === "combo" && order.comboId) {
      const combo = await Combo.findById(order.comboId).lean();
      if (combo?.courses?.length) {
        courseIds = combo.courses as Types.ObjectId[];
      }
    } else if (order.courseId) {
      courseIds = [order.courseId as Types.ObjectId];
    }

    if (courseIds.length === 0 && courseInput) {
      const resolved = await resolveCourseOrBundleTarget(courseInput);
      if (resolved?.kind === "single") {
        courseIds = [resolved.course._id];
      } else if (resolved?.kind === "bundle" && resolved.combo?.courses?.length) {
        courseIds = resolved.combo.courses;
      }
    }

    if (courseIds.length === 0) {
      return res.status(400).json({
        success: false,
        error: "course_unresolved",
        message: "Could not resolve any course to enrol from order or request.",
      });
    }

    const now = new Date();
    const createdOrUpdatedIds: string[] = [];
    for (const cId of courseIds) {
      const doc = await Enrollment.findOneAndUpdate(
        { studentId: targetUser._id, courseId: cId },
        {
          $set: {
            accessDuration: order.planType === "combo" ? "lifetime" : "lifetime",
            accessStartDate: now,
            accessEndDate: order.endDate || null,
            purchaseType: order.planType === "combo" ? "combo" : "single",
            ...(order.comboId ? { comboId: order.comboId } : {}),
          },
          $setOnInsert: {
            studentId: targetUser._id,
            courseId: cId,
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
        { new: true, upsert: true }
      );
      createdOrUpdatedIds.push(doc._id.toString());
      await autoAssignStudentToBatch(cId, targetUser._id).catch(() => {});
    }

    const responseBody = {
      success: true,
      id: createdOrUpdatedIds[0],
      enrolment_id: createdOrUpdatedIds[0],
      enrolment_ids: createdOrUpdatedIds,
      order_id: orderId,
      email: targetUser.email,
      course_ids: courseIds.map((c) => c.toString()),
      status: "access_granted",
    };

    if (idempotencyKey) {
      await saveIdempotentResponse(
        "enrolment",
        idempotencyKey,
        createdOrUpdatedIds[0],
        200,
        responseBody
      );
    }

    await writeAgentAuditLog({
      req,
      action: "agent.enrolment.create",
      statusCode: 200,
      orderId,
      targetEmail: targetUser.email || "",
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      metadata: {
        enrolmentIds: createdOrUpdatedIds,
        acceptedBy: acceptedBy || null,
      },
    });

    return res.status(200).json(responseBody);
  } catch (err: any) {
    await writeAgentAuditLog({
      req,
      action: "agent.enrolment.create",
      statusCode: 500,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      errorMessage: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: "enrolment_failed",
      message: err?.message || "Failed to create enrolment.",
    });
  }
};

// ---------------------------------------------------------------------------
// 9. GET /api/agent/faqs
// ---------------------------------------------------------------------------
export const getAgentFaqs = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const category = typeof req.query.category === "string" ? req.query.category.trim().toLowerCase() : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase() : "";

    const faqs = VERIFIED_AGENT_FAQS.filter((item) => {
      if (category && item.category !== category) return false;
      if (q) {
        const hay = `${item.questionEn} ${item.questionBn} ${item.answerEn} ${item.answerBn}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    await writeAgentAuditLog({
      req,
      action: "agent.faqs.list",
      statusCode: 200,
      durationMs: Date.now() - startedAt,
    });

    return res.status(200).json({
      success: true,
      count: faqs.length,
      faqs,
      data: faqs,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "faqs_fetch_failed",
      message: err?.message || "Failed to fetch FAQs.",
    });
  }
};

// ---------------------------------------------------------------------------
// 10. GET /api/agent/coupons & POST /api/agent/coupons/validate
// ---------------------------------------------------------------------------
export const getAgentCoupons = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const environment = req.agentKey?.environment || "live";
    const now = new Date();
    const coupons = await Coupon.find({ isActive: true }).sort({ createdAt: -1 }).lean();

    const formatted = coupons.map((c: any) => {
      const expiry = c.expiryDate ? new Date(c.expiryDate) : null;
      const isExpired = Boolean(
        expiry &&
          new Date(
            expiry.getHours() === 0 && expiry.getMinutes() === 0
              ? expiry.getTime() + 24 * 60 * 60 * 1000 - 1
              : expiry.getTime()
          ) < now
      );
      return {
        code: c.code,
        description: c.description || "",
        discountType: c.discountType,
        discountValue: c.discountValue,
        minOrderAmount: c.minOrderAmount || 0,
        maxDiscountAmount: c.maxDiscountAmount || null,
        maxUses: c.maxUses || null,
        usedCount: c.usedCount || 0,
        expiryDate: c.expiryDate || null,
        isActive: Boolean(c.isActive) && !isExpired,
        isExpired,
      };
    });

    if (environment === "staging") {
      formatted.push({
        code: "AGENTTEST100",
        description: "Staging sandbox test coupon (staging API keys only)",
        discountType: "fixed",
        discountValue: 100,
        minOrderAmount: 0,
        maxDiscountAmount: null,
        maxUses: null,
        usedCount: 0,
        expiryDate: null,
        isActive: true,
        isExpired: false,
      });
    }

    await writeAgentAuditLog({
      req,
      action: "agent.coupons.list",
      statusCode: 200,
      durationMs: Date.now() - startedAt,
    });

    return res.status(200).json({
      success: true,
      count: formatted.length,
      coupons: formatted,
      data: formatted,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "coupons_fetch_failed",
      message: err?.message || "Failed to load coupons.",
    });
  }
};

export const validateAgentCouponEndpoint = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const code = (
      req.params.code ||
      req.body?.code ||
      req.body?.coupon_code ||
      req.query.code ||
      ""
    )
      .toString()
      .trim()
      .toUpperCase();
    const courseKey = (
      req.body?.course_key ||
      req.body?.courseId ||
      req.query.course_key ||
      req.query.courseId ||
      ""
    )
      .toString()
      .trim();
    const rawAmount = Number(req.body?.amount ?? req.query.amount ?? 0);

    if (!code) {
      return res.status(400).json({
        success: false,
        error: "coupon_code_required",
        message: "Coupon code is required.",
      });
    }

    let orderAmount = rawAmount;
    let resolvedCourseId: string | undefined;
    if (courseKey) {
      const target = await resolveCourseOrBundleTarget(courseKey);
      if (target) {
        orderAmount = target.basePrice;
        if (target.kind === "single") {
          resolvedCourseId = target.course._id.toString();
        }
      }
    }
    if (!orderAmount || orderAmount <= 0) {
      orderAmount = 1799;
    }

    const result = await evaluateAgentCoupon({
      code,
      orderAmount,
      courseId: resolvedCourseId,
      environment: req.agentKey?.environment || "live",
    });

    await writeAgentAuditLog({
      req,
      action: "agent.coupons.validate",
      statusCode: result.isValid ? 200 : 400,
      durationMs: Date.now() - startedAt,
      metadata: { code, courseKey, isValid: result.isValid },
    });

    return res.status(result.isValid ? 200 : 400).json({
      success: result.isValid,
      ...result,
      ...(result.isValid ? {} : { error: "invalid_coupon", message: result.reason || "Invalid coupon code" }),
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "coupon_validation_failed",
      message: err?.message || "Failed to validate coupon.",
    });
  }
};

// ---------------------------------------------------------------------------
// 11. GET /api/agent/leads & POST /api/agent/leads
// ---------------------------------------------------------------------------
export const getAgentLeads = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  try {
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const phone = typeof req.query.phone === "string" ? req.query.phone.trim() : "";
    const email = typeof req.query.email === "string" ? req.query.email.trim().toLowerCase() : "";

    const leadFilter: any = {};
    if (phone) leadFilter.parentPhone = { $regex: phone.replace(/\D/g, ""), $options: "i" };
    if (email) leadFilter.email = email;

    const [agentLeads, trialLeads, abandonedLeads] = await Promise.all([
      AgentLead.find(leadFilter).sort({ createdAt: -1 }).limit(limit).lean(),
      TrialBooking.find(
        phone
          ? { parentPhone: { $regex: phone.replace(/\D/g, ""), $options: "i" } }
          : email
            ? { parentEmail: email }
            : {}
      )
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
      AbandonedCheckout.find(phone ? { phone: { $regex: phone.replace(/\D/g, ""), $options: "i" } } : {})
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
    ]);

    const combined = [
      ...agentLeads.map((l: any) => ({
        id: l._id.toString(),
        type: "agent_lead",
        source: l.source,
        parentName: l.parentName || "",
        phone: l.parentPhone,
        email: l.email || "",
        studentName: l.studentName || "",
        studentAgeOrClass: l.studentAgeOrClass || "",
        courseKey: l.courseKey || "",
        intent: l.intent || "inquiry",
        stage: l.stage || "new",
        isTest: Boolean(l.isTest),
        createdAt: l.createdAt,
      })),
      ...trialLeads.map((t: any) => ({
        id: t._id.toString(),
        type: "trial_booking",
        source: t.source || "website",
        parentName: t.parentName,
        phone: t.parentPhone,
        email: t.parentEmail || "",
        studentAgeOrClass: t.studentAge,
        courseKey: t.trackInterest,
        stage: t.status,
        createdAt: t.createdAt,
      })),
      ...abandonedLeads.map((a: any) => ({
        id: a._id.toString(),
        type: "checkout_lead",
        source: "website_checkout",
        parentName: a.studentName || "",
        phone: a.phone,
        email: a.email || "",
        courseKey: a.courseTitle || a.planType || "",
        stage: a.status,
        createdAt: a.createdAt,
      })),
    ]
      .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);

    await writeAgentAuditLog({
      req,
      action: "agent.leads.list",
      statusCode: 200,
      durationMs: Date.now() - startedAt,
    });

    return res.status(200).json({
      success: true,
      count: combined.length,
      leads: combined,
      data: combined,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "leads_fetch_failed",
      message: err?.message || "Failed to load leads.",
    });
  }
};

export const createAgentLead = async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const isTest = req.agentKey?.environment === "staging" || Boolean(req.body?.isTest || req.body?.is_test);
  const idempotencyKey = getIdempotencyKeyFromRequest(req);

  try {
    if (idempotencyKey) {
      const replay = await findIdempotentReplay("lead", idempotencyKey);
      if (replay) {
        return res.status(200).json({ ...replay.responseBody, duplicate: true });
      }
    }

    const body = req.body || {};
    const parentPhone = (
      body.phone ||
      body.mobile ||
      body.whatsapp ||
      body.parent_phone ||
      body.parentPhone ||
      body.channel_customer_id ||
      ""
    )
      .toString()
      .trim();

    if (!parentPhone) {
      return res.status(400).json({
        success: false,
        error: "validation_error",
        message: "phone / parent_phone / mobile is required.",
      });
    }

    const parentName = (body.parent_name || body.parentName || body.name || "").toString().trim();
    const studentName = (body.student_name || body.studentName || body.student_full_name || "").toString().trim();
    const studentAgeOrClass = (
      body.student_age_or_class ||
      body.studentAgeOrClass ||
      body.child_age ||
      body.student_age ||
      body.student_class ||
      ""
    )
      .toString()
      .trim();
    const email = (body.email || body.parent_email || "").toString().trim().toLowerCase();
    const courseKey = (body.course_key || body.course || body.program || "").toString().trim();
    const intent = (body.intent || "inquiry").toString().trim();
    const stage = (body.stage || "new").toString().trim();
    const notes = (body.notes || "").toString().trim();
    const channelCustomerId = (body.channel_customer_id || body.channelCustomerId || parentPhone).toString().trim();

    const doc = await AgentLead.create({
      channelCustomerId,
      source: isTest ? "whatsapp_agent_staging" : "whatsapp_agent",
      parentName,
      parentPhone,
      email,
      studentName,
      studentAgeOrClass,
      courseKey,
      intent,
      stage,
      notes,
      isTest,
      agentKeyId: req.agentKey?._id ? new Types.ObjectId(req.agentKey._id) : null,
      idempotencyKey,
    });

    const responseBody = {
      success: true,
      id: doc._id.toString(),
      lead_id: doc._id.toString(),
      status: stage,
      is_test: isTest,
      duplicate: false,
    };

    if (idempotencyKey) {
      await saveIdempotentResponse("lead", idempotencyKey, doc._id.toString(), 201, responseBody);
    }

    await writeAgentAuditLog({
      req,
      action: "agent.lead.create",
      statusCode: 201,
      targetEmail: email,
      idempotencyKey,
      isTest,
      durationMs: Date.now() - startedAt,
      metadata: { leadId: doc._id.toString(), parentPhone, stage },
    });

    return res.status(201).json(responseBody);
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: "lead_creation_failed",
      message: err?.message || "Failed to create lead.",
    });
  }
};

export const getAgentCapabilities = async (req: Request, res: Response) => {
  return res.status(200).json({
    success: true,
    service: "Learn & Grow Scoped Agent API",
    environment: req.agentKey?.environment || "live",
    baseUrl: `${ENV.FRONTEND_URL.replace(/\/$/, "")}/api/agent`,
    endpoints: [
      "GET /api/agent/courses",
      "GET /api/agent/batches",
      "GET /api/agent/trial-slots",
      "GET /api/agent/faqs",
      "GET /api/agent/coupons",
      "POST /api/agent/coupons/validate",
      "GET /api/agent/leads",
      "POST /api/agent/leads",
      "POST /api/agent/trial-bookings",
      "POST /api/agent/orders",
      "GET /api/agent/orders/:id",
      "POST /api/agent/accounts",
      "POST /api/agent/enrolments",
    ],
  });
};
