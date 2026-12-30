import { Types } from "mongoose";
import { Course } from "@/modules/course/model/course.model";
import { Combo } from "@/modules/course/model/combo.model";
import { getCoursePricing } from "@/utils/pricing";
import { validateCoupon } from "@/modules/coupon/service/coupon.service";

export const NEWYEAR200_CODE = "NEWYEAR200";
export const NEWYEAR200_DISCOUNT_BDT = 200;
// End of 1 Jan 2027 Bangladesh Standard Time (UTC+6) = 2027-01-01T17:59:59.999Z
export const NEWYEAR200_EXPIRY_ISO = "2027-01-01T17:59:59.999Z";
export const STAGING_TEST_COUPON = "AGENTTEST100";

export const VERIFIED_PAYMENT_CONSTANTS = {
  bkashNumber: "01917046911",
  whatsappNumber: "+8801706276447",
  whatsappIsPaymentNumber: false,
};

export function resolveCourseKey(course: any): string {
  if (!course) return "course";
  const text = `${course.slug || ""} ${course.title || ""}`.toLowerCase();
  if (text.includes("python")) return "python";
  if (text.includes("robot") || text.includes("arduino")) return "robotics";
  return course.slug || course._id?.toString() || "course";
}

export function resolveWebSlug(course: any): string {
  if (!course) return "";
  if (course.slug) return course.slug;
  const title = (course.title || "").toLowerCase();
  if (title.includes("python")) return "python-programming-for-teens";
  if (title.includes("robot")) return "junior-robotics";
  return course._id?.toString() || "";
}

export function resolveCourseAgeRange(course: any): string {
  const key = resolveCourseKey(course);
  if (key === "python") return "12-18";
  if (key === "robotics") return "10-16";
  return "10-18";
}

export function isConfirmedScheduleText(schedule?: string | null): boolean {
  if (!schedule) return false;
  const clean = schedule.trim();
  if (!clean) return false;
  if (/tbd|to be decided|pending|confirm/i.test(clean)) return false;
  return true;
}

export function isWhatsAppNumberUsedAsPayment(raw?: string | null): boolean {
  if (!raw) return false;
  const digits = raw.replace(/\D/g, "");
  return digits.endsWith("1706276447");
}

export interface AgentCouponEvaluation {
  isValid: boolean;
  code: string;
  discountType: "fixed" | "percentage";
  discountValue: number;
  discountAmount: number;
  originalAmount: number;
  finalAmount: number;
  validUntil: string | null;
  reason?: string;
}

export async function evaluateAgentCoupon(params: {
  code?: string | null;
  orderAmount: number;
  courseId?: string;
  environment?: "live" | "staging";
  now?: Date;
}): Promise<AgentCouponEvaluation> {
  const cleanCode = (params.code || "").trim().toUpperCase();
  const baseAmount = Math.max(0, Number(params.orderAmount) || 0);
  if (!cleanCode) {
    return {
      isValid: false,
      code: "",
      discountType: "fixed",
      discountValue: 0,
      discountAmount: 0,
      originalAmount: baseAmount,
      finalAmount: baseAmount,
      validUntil: null,
      reason: "No coupon code supplied",
    };
  }

  // Staging-only test coupon so external test suites never need a live coupon mutation
  if (cleanCode === STAGING_TEST_COUPON) {
    if (params.environment !== "staging") {
      return {
        isValid: false,
        code: cleanCode,
        discountType: "fixed",
        discountValue: 0,
        discountAmount: 0,
        originalAmount: baseAmount,
        finalAmount: baseAmount,
        validUntil: null,
        reason: "Staging test coupon can only be used with a staging API key",
      };
    }
    const discountAmount = Math.min(100, baseAmount);
    return {
      isValid: true,
      code: STAGING_TEST_COUPON,
      discountType: "fixed",
      discountValue: 100,
      discountAmount,
      originalAmount: baseAmount,
      finalAmount: Math.max(0, baseAmount - discountAmount),
      validUntil: null,
    };
  }

  // First consult DB coupon table (allows admin overrides/additions in /admin/coupons)
  try {
    const dbRes = await validateCoupon(cleanCode, baseAmount, params.courseId);
    return {
      isValid: true,
      code: dbRes.code,
      discountType: dbRes.discountType,
      discountValue: dbRes.discountValue,
      discountAmount: dbRes.discountAmount,
      originalAmount: dbRes.originalAmount,
      finalAmount: dbRes.finalAmount,
      validUntil: cleanCode === NEWYEAR200_CODE ? NEWYEAR200_EXPIRY_ISO : null,
    };
  } catch (err: any) {
    // Built-in NEWYEAR200 rule fallback if not yet added in DB coupons
    if (cleanCode === NEWYEAR200_CODE && err?.message === "Invalid coupon code") {
      const now = params.now || new Date();
      const deadline = new Date(NEWYEAR200_EXPIRY_ISO);
      if (now.getTime() > deadline.getTime()) {
        return {
          isValid: false,
          code: NEWYEAR200_CODE,
          discountType: "fixed",
          discountValue: NEWYEAR200_DISCOUNT_BDT,
          discountAmount: 0,
          originalAmount: baseAmount,
          finalAmount: baseAmount,
          validUntil: NEWYEAR200_EXPIRY_ISO,
          reason: "NEWYEAR200 expired after 1 Jan 2027",
        };
      }
      const discountAmount = Math.min(NEWYEAR200_DISCOUNT_BDT, baseAmount);
      return {
        isValid: true,
        code: NEWYEAR200_CODE,
        discountType: "fixed",
        discountValue: NEWYEAR200_DISCOUNT_BDT,
        discountAmount,
        originalAmount: baseAmount,
        finalAmount: Math.max(0, baseAmount - discountAmount),
        validUntil: NEWYEAR200_EXPIRY_ISO,
      };
    }

    return {
      isValid: false,
      code: cleanCode,
      discountType: "fixed",
      discountValue: 0,
      discountAmount: 0,
      originalAmount: baseAmount,
      finalAmount: baseAmount,
      validUntil: null,
      reason: err?.message || "Invalid coupon",
    };
  }
}

export async function resolveCourseOrBundleTarget(rawTarget: string): Promise<
  | { kind: "single"; course: any; basePrice: number; originalPrice: number }
  | { kind: "bundle"; combo: any; basePrice: number; originalPrice: number }
  | null
> {
  const input = (rawTarget || "").trim();
  if (!input) return null;
  const lower = input.toLowerCase();

  // Direct bundle/combo lookup
  if (
    lower === "bundle" ||
    lower === "kit-bundle" ||
    lower === "robotics-kit-bundle" ||
    lower === "robotics_bundle" ||
    lower === "combo"
  ) {
    const combo = await Combo.findOne({ isActive: true })
      .sort({ featured: -1, createdAt: -1 })
      .lean();
    if (!combo) return null;
    const basePrice =
      typeof combo.discountPrice === "number" &&
      combo.discountPrice > 0 &&
      combo.discountPrice < combo.price
        ? combo.discountPrice
        : combo.price;
    return { kind: "bundle", combo, basePrice, originalPrice: combo.price };
  }

  // ObjectId could match either Course or Combo
  if (Types.ObjectId.isValid(input)) {
    const courseById = await Course.findById(input).lean();
    if (courseById) {
      const p = getCoursePricing(courseById);
      return {
        kind: "single",
        course: courseById,
        basePrice: p.effectivePrice,
        originalPrice: p.originalPrice,
      };
    }
    const comboById = await Combo.findById(input).lean();
    if (comboById) {
      const basePrice =
        typeof comboById.discountPrice === "number" &&
        comboById.discountPrice > 0 &&
        comboById.discountPrice < comboById.price
          ? comboById.discountPrice
          : comboById.price;
      return { kind: "bundle", combo: comboById, basePrice, originalPrice: comboById.price };
    }
  }

  // Slug or keyword match against published courses
  const courses = await Course.find({ isPublished: true }).lean();
  const matched = courses.find((c: any) => {
    const key = resolveCourseKey(c);
    const webSlug = resolveWebSlug(c);
    return (
      key === lower ||
      webSlug === lower ||
      c.title.toLowerCase().includes(lower)
    );
  });

  if (!matched) return null;
  const pricing = getCoursePricing(matched);
  return {
    kind: "single",
    course: matched,
    basePrice: pricing.effectivePrice,
    originalPrice: pricing.originalPrice,
  };
}
