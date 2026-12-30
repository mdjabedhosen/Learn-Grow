import { getCoursePricing } from "@/utils/pricing";

/**
 * Single source of truth defaults aligned with live database pricing.
 * Always prefer live API records; use these only as cohesive pre-hydration fallbacks.
 */
export const PRICING_DEFAULTS = {
  SINGLE_PYTHON_REGULAR: 2999,
  SINGLE_PYTHON_OFFER: 1799,
  SINGLE_ROBOTICS_REGULAR: 3499,
  SINGLE_ROBOTICS_OFFER: 2099,
  KIT_PRICE: 3999,
  ROBOTICS_BUNDLE_REGULAR: 7499,
  ROBOTICS_BUNDLE_OFFER: 5799,
  QUARTERLY_PRICE: 9999,
} as const;

export const WHATSAPP_ORDER_NUMBER = "8801706276447";
export const WHATSAPP_DISPLAY_NUMBER = "+880 1706-276447";

export interface RobotBoxSpecItem {
  categoryEn: string;
  categoryBn: string;
  specsEn: string;
  specsBn: string;
  qty: string;
  highlightEn: string;
  highlightBn: string;
}

/**
 * Official "ROBOT BOX" Component List (Junior Robotics Foundations & IoT Innovation, Grade 5-8).
 */
export const OFFICIAL_ROBOT_BOX_COMPONENTS: RobotBoxSpecItem[] = [
  {
    categoryEn: "The Brains",
    categoryBn: "ডুয়াল মাইক্রোকন্ট্রোলার (The Brains)",
    specsEn: "Dual Brain: Arduino Uno R3 (SMD) + ESP32-C3 SuperMini (IoT & Wireless Control)",
    specsBn: "ডুয়াল ব্রেইন: Arduino Uno R3 (SMD) + ESP32-C3 SuperMini (IoT ও ওয়্যারলেস কন্ট্রোল)",
    qty: "2 Boards",
    highlightEn: "Dual-Brain IoT",
    highlightBn: "ডুয়াল-ব্রেইন IoT",
  },
  {
    categoryEn: "Visual Interface",
    categoryBn: "ভিজ্যুয়াল ডিসপ্লে ও অ্যালার্ট",
    specsEn: '0.96" OLED Display (I2C) + LED & Buzzer Pack',
    specsBn: '০.৯৬" OLED ডিসপ্লে (I2C) + LED ও বাজার প্যাক',
    qty: "1 Display + Pack",
    highlightEn: "I2C OLED",
    highlightBn: "OLED ডিসপ্লে",
  },
  {
    categoryEn: "Precision Motion",
    categoryBn: "প্রিসিশন মোটর ও চাকা",
    specsEn: "2x N20 Metal Gear Motors + 2x High-Grip Wheels + 1x SG90 Micro Servo",
    specsBn: "২টি N20 মেটাল গিয়ার মোটর + ২টি হাই-গ্রিপ চাকা + ১টি SG90 মাইক্রো সার্ভো",
    qty: "5 Pcs",
    highlightEn: "Metal Gear",
    highlightBn: "মেটাল গিয়ার",
  },
  {
    categoryEn: "Drive Control",
    categoryBn: "মোটর ড্রাইভ কন্ট্রোল",
    specsEn: "L298N Mini Dual Motor Driver Module",
    specsBn: "L298N মিনি ডুয়াল মোটর ড্রাইভার মডিউল",
    qty: "1 Module",
    highlightEn: "Dual H-Bridge",
    highlightBn: "মোটর ড্রাইভার",
  },
  {
    categoryEn: "The Senses",
    categoryBn: "সেন্সর প্যাক (The Senses)",
    specsEn: "HC-SR04 Ultrasonic + 2x IR Sensors + LDR (Light) + Sound Sensor",
    specsBn: "HC-SR04 আল্ট্রাসোনিক + ২টি IR সেন্সর + LDR (আলো) + সাউন্ড সেন্সর",
    qty: "5 Sensors",
    highlightEn: "Full Sensor Suite",
    highlightBn: "৫টি সেন্সর",
  },
  {
    categoryEn: "Structure & Tools",
    categoryBn: "রোবট চ্যাসিস ও টুলস",
    specsEn: "2WD Acrylic Chassis Kit + Mini-Screwdriver Set (for assembly)",
    specsBn: "2WD অ্যাক্রিলিক চ্যাসিস কিট + মিনি-স্ক্রুড্রাইভার সেট (অ্যাসেম্বলির জন্য)",
    qty: "Chassis + Tools",
    highlightEn: "Tools Included",
    highlightBn: "টুলস অন্তর্ভুক্ত",
  },
  {
    categoryEn: "Power & Prototyping",
    categoryBn: "রিচার্জেবল পাওয়ার ও সার্কিট",
    specsEn: "2x Rechargeable 18650 Li-ion Cells + TP4056 USB Charger + Breadboard + Jumper Wires",
    specsBn: "২টি রিচার্জেবল 18650 লি-আয়ন ব্যাটারি + TP4056 USB চার্জার + ব্রেডবোর্ড + জাম্পার ওয়্যার",
    qty: "Complete Power",
    highlightEn: "USB Rechargeable",
    highlightBn: "রিচার্জেবল",
  },
];

export const ROBOT_BOX_NOTES = [
  {
    en: "Integrated Self-Contained Setup: Contains rechargeable Li-ion batteries, USB charger & tools — 100% ready for all 32 lectures.",
    bn: "সম্পূর্ণ স্বয়ংসম্পূর্ণ কিট: রিচার্জেবল লি-আয়ন ব্যাটারি, USB চার্জার ও স্ক্রুড্রাইভারসহ ৩২টি লেকচারের সব উপকরণ অন্তর্ভুক্ত।",
  },
  {
    en: "Dual-Brain Strategy: Arduino Uno R3 for 5V fundamentals (Modules 1–3) and ESP32-C3 SuperMini for wireless/IoT projects (Module 4).",
    bn: "ডুয়াল-ব্রেইন লার্নিং: মডিউল ১–৩-এ Arduino Uno এবং মডিউল ৪-এ ESP32-C3 দিয়ে ওয়্যারলেস ও IoT রোবট তৈরি।",
  },
  {
    en: "Rechargeable 18650 Li-ion power replaces disposable 9V batteries for stable motor torque, paired with N20 Metal Gear motors for maze solving & line following.",
    bn: "সাধারণ ৯ ভোল্ট ব্যাটারির বদলে ১৮৬৫০ রিচার্জেবল সেল ও N20 মেটাল গিয়ার মোটর থাকায় লাইন-ফলোয়িং ও মেইজ সলভিং নিখুঁত হয়।",
  },
];

export interface CourseBatchInfo {
  startDateEn: string;
  startDateBn: string;
  scheduleEn: string;
  scheduleBn: string;
  durationEn: string;
  durationBn: string;
  seatsLeft: number;
  maxBatchSize: number;
  ageRangeEn: string;
  ageRangeBn: string;
}

export function resolveCourseBatchInfo(course: any): CourseBatchInfo {
  const titleText = `${course?.title || ""} ${course?.slug || ""}`.toLowerCase();
  const isPython = /python|ai|coding|programming/.test(titleText);
  const isRobotics = /robot|arduino/.test(titleText);

  const maxBatchSize = Number(course?.maxBatchSize) > 0 ? Number(course.maxBatchSize) : 15;
  const enrolledCount = Math.max(0, Number(course?.studentsEnrolled) || 0);
  const computedSeatsLeft = Math.max(1, Math.min(maxBatchSize, maxBatchSize - enrolledCount));
  const seatsLeft =
    typeof course?.seatsLeft === "number" && course.seatsLeft >= 0
      ? course.seatsLeft
      : computedSeatsLeft;

  const customStart = typeof course?.nextBatchStartDate === "string" ? course.nextBatchStartDate.trim() : "";
  const customSchedule = typeof course?.batchSchedule === "string" ? course.batchSchedule.trim() : "";

  if (isPython) {
    return {
      startDateEn: customStart || "10 Jan 2027",
      startDateBn: customStart || "১০ জানুয়ারি ২০২৭",
      scheduleEn: customSchedule || "Fri & Sat • 8:00 PM – 9:00 PM",
      scheduleBn: customSchedule || "শুক্র ও শনি • রাত ৮:০০ – ৯:০০",
      durationEn: "48 Hours (2 classes/wk • 2 hrs/class)",
      durationBn: "৪৮ ঘণ্টা (সপ্তাহে ২ ক্লাস • ২ ঘণ্টা)",
      seatsLeft,
      maxBatchSize,
      ageRangeEn: "Ages 12–18",
      ageRangeBn: "১২–১৮ বছর",
    };
  }

  if (isRobotics) {
    return {
      startDateEn: customStart || "10 Jan 2027",
      startDateBn: customStart || "১০ জানুয়ারি ২০২৭",
      scheduleEn: customSchedule || "Fri & Sat • 4:00 PM – 5:00 PM",
      scheduleBn: customSchedule || "শুক্র ও শনি • বিকাল ৪:০০ – ৫:০০",
      durationEn: "64 Hours (2 classes/wk • 2 hrs/class)",
      durationBn: "৬৪ ঘণ্টা (সপ্তাহে ২ ক্লাস • ২ ঘণ্টা)",
      seatsLeft,
      maxBatchSize,
      ageRangeEn: "Ages 10–16",
      ageRangeBn: "১০–১৬ বছর",
    };
  }

  return {
    startDateEn: customStart || "10 Jan 2027",
    startDateBn: customStart || "১০ জানুয়ারি ২০২৭",
    scheduleEn: customSchedule || "Fri & Sat • Evening Live Slot",
    scheduleBn: customSchedule || "শুক্র ও শনি • সন্ধ্যার লাইভ স্লট",
    durationEn: course?.duration ? `${course.duration} Hours` : "48 Hours",
    durationBn: course?.duration ? `${course.duration} ঘণ্টা` : "৪৮ ঘণ্টা",
    seatsLeft,
    maxBatchSize,
    ageRangeEn: "Ages 10–18",
    ageRangeBn: "১০–১৮ বছর",
  };
}

/**
 * Derive single canonical combo pricing matching DB record and aligned fallback.
 */
export function resolveBundlePricing(combo?: any) {
  if (combo) {
    const live = getCoursePricing(combo);
    if (live.originalPrice > 0) {
      return {
        originalPrice: live.originalPrice,
        effectivePrice: live.effectivePrice,
        hasDiscount: live.hasDiscount,
        savings: live.hasDiscount ? live.originalPrice - live.effectivePrice : 0,
      };
    }
  }
  return {
    originalPrice: PRICING_DEFAULTS.ROBOTICS_BUNDLE_REGULAR,
    effectivePrice: PRICING_DEFAULTS.ROBOTICS_BUNDLE_OFFER,
    hasDiscount: true,
    savings: PRICING_DEFAULTS.ROBOTICS_BUNDLE_REGULAR - PRICING_DEFAULTS.ROBOTICS_BUNDLE_OFFER,
  };
}

export function buildWhatsAppOrderUrl(message: string): string {
  return `https://wa.me/${WHATSAPP_ORDER_NUMBER}?text=${encodeURIComponent(message)}`;
}
