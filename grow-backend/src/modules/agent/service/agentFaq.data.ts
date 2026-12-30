export interface AgentFaqItem {
  id: string;
  category: "live" | "curriculum" | "pricing" | "hardware" | "trial" | "payment" | "certificate" | "support";
  questionEn: string;
  questionBn: string;
  answerEn: string;
  answerBn: string;
}

export const VERIFIED_AGENT_FAQS: AgentFaqItem[] = [
  {
    id: "live-classes",
    category: "live",
    questionEn: "Are classes live interactive or pre-recorded?",
    questionBn: "ক্লাসগুলো কি লাইভ নাকি রেকর্ডেড?",
    answerEn:
      "All classes at Learn & Grow are 100% live and interactive (not pre-recorded). Students interact directly with mentors, share screens, and get instant feedback.",
    answerBn:
      "Learn & Grow-এর প্রতিটি ক্লাস ১০০% লাইভ ও ইন্টারঅ্যাক্টিভ (প্রি-রেকর্ডেড নয়)। শিক্ষার্থীরা সরাসরি মেন্টরের সাথে প্রশ্নোত্তর ও হাতে-কলমে অনুশীলন করে।",
  },
  {
    id: "course-duration-schedule",
    category: "curriculum",
    questionEn: "What is the course duration and weekly class schedule?",
    questionBn: "কোর্সের সময়কাল কত ঘণ্টা এবং সপ্তাহে কয়দিন ক্লাস হয়?",
    answerEn:
      "Python & AI for Teens is 48 hours total (2 classes per week, 2 hours per class). Junior Robotics with Arduino is 64 hours total (2 classes per week, 2 hours per class). Next batch starts 10 January 2027.",
    answerBn:
      "পাইথন ও এআই কোর্স মোট ৪৮ ঘণ্টা (সপ্তাহে ২টি ক্লাস, প্রতিটি ২ ঘণ্টা) এবং জুনিয়র রোবটিক্স কোর্স মোট ৬৪ ঘণ্টা (সপ্তাহে ২টি ক্লাস, প্রতিটি ২ ঘণ্টা)। পরবর্তী ব্যাচ শুরু ১০ জানুয়ারি ২০২৭।",
  },
  {
    id: "batch-size",
    category: "live",
    questionEn: "What is the maximum batch size?",
    questionBn: "প্রতিটি ব্যাচে কতজন শিক্ষার্থী থাকে?",
    answerEn:
      "Each live cohort is capped at 10–15 students so instructors can give individual attention and debug code/circuits live.",
    answerBn:
      "প্রতিটি ব্যাচে সর্বোচ্চ ১০ থেকে ১৫ জন শিক্ষার্থী থাকে যাতে মেন্টর সবাইকে আলাদাভাবে গাইড করতে পারেন।",
  },
  {
    id: "age-groups",
    category: "curriculum",
    questionEn: "Which age groups can join? Do students need prior coding experience?",
    questionBn: "কোন বয়সীরা ভর্তি হতে পারবে এবং আগে থেকে কোডিং জানা লাগবে কি?",
    answerEn:
      "Courses are designed for students aged 10–18 (Python & AI: ages 12–18; Junior Robotics: ages 10–16). Zero prior coding or robotics experience is required—we start from basics.",
    answerBn:
      "১০–১৮ বছর বয়সী শিক্ষার্থীরা অংশ নিতে পারবে (পাইথন: ১২–১৮ বছর; রোবটিক্স: ১০–১৬ বছর)। কোনো পূর্ব অভিজ্ঞতার প্রয়োজন নেই, একদম বেসিক থেকে শুরু হয়।",
  },
  {
    id: "pricing-coupon",
    category: "pricing",
    questionEn: "What are the current course fees and offers?",
    questionBn: "কোর্স ফি ও বর্তমান অফার মূল্য কত?",
    answerEn:
      "Offer prices: Python & AI ৳1,799, Junior Robotics ৳2,099, Robotics Course + Kit Bundle ৳5,799 (Free Delivery). With coupon NEWYEAR200 (valid through 1 January 2027): Python ৳1,599, Robotics ৳1,899, Kit Bundle ৳5,599.",
    answerBn:
      "বর্তমান অফার ফি: পাইথন ও এআই ৳১,৭৯৯, জুনিয়র রোবটিক্স ৳২,০৯৯, কোর্স + রোবটিক্স কিট বান্ডেল ৳৫,৭৯৯ (ফ্রি হোম ডেলিভারি)। NEWYEAR200 কুপন (১ জানুয়ারি ২০২৭ পর্যন্ত): পাইথন ৳১,৫৯৯, রোবটিক্স ৳১,৮৯৯ এবং কিট বান্ডেল ৳৫,৫৯৯।",
  },
  {
    id: "robotics-kit",
    category: "hardware",
    questionEn: "What is included in the ROBOT BOX kit and how is it delivered?",
    questionBn: "রোবটিক্স কিটে কী কী থাকে এবং কীভাবে ডেলিভারি দেওয়া হয়?",
    answerEn:
      "The official ROBOT BOX includes Arduino Uno R3 + ESP32-C3 SuperMini, 0.96\" OLED display, 2x N20 metal gear motors, wheels, SG90 servo, L298N mini driver, HC-SR04 ultrasonic + 2x IR + LDR + sound sensors, 2WD chassis, screwdriver set, 2x rechargeable 18650 Li-ion cells, TP4056 USB charger, breadboard, and jumper wires—delivered free nationwide via courier.",
    answerBn:
      "অফিশিয়াল ROBOT BOX-এ রয়েছে Arduino Uno R3 + ESP32-C3, OLED ডিসপ্লে, ২টি N20 মেটাল গিয়ার মোটর, চাকা, SG90 সার্ভো, L298N ড্রাইভার, ৫টি সেন্সর, চ্যাসিস, স্ক্রুড্রাইভার, ২টি রিচার্জেবল ১৮৬৫০ ব্যাটারি ও চার্জার। সারাদেশে ফ্রি কুরিয়ার ডেলিভারি দেওয়া হয়।",
  },
  {
    id: "payment-bkash",
    category: "payment",
    questionEn: "How do parents pay and confirm admission?",
    questionBn: "পেমেন্ট কীভাবে করতে হয় এবং কনফার্মেশন কতক্ষণে পাওয়া যায়?",
    answerEn:
      "Payment is manual via bKash (01917046911) or Bank Transfer. WhatsApp (+8801706276447) is support only, NOT a payment number. Submit sender number & TrxID; the team manually verifies and confirms within 30 minutes.",
    answerBn:
      "পেমেন্ট ম্যানুয়ালি বিকাশ (01917046911) অথবা ব্যাংক ট্রান্সফারের মাধ্যমে করা হয়। হোয়াটসঅ্যাপ (+8801706276447) পেমেন্ট নম্বর নয়। সেন্ডার নম্বর ও TrxID দিলে টিম ম্যানুয়ালি যাচাই করে ৩০ মিনিটের মধ্যে কনফার্ম করে।",
  },
  {
    id: "free-trial",
    category: "trial",
    questionEn: "Is there a free trial class before enrolling?",
    questionBn: "ভর্তির আগে ফ্রি ট্রায়াল ক্লাস করা যায় কি?",
    answerEn:
      "Yes! We offer a free 45-minute live 1-on-1 trial session so parents and students can experience our teaching before enrolling.",
    answerBn:
      "হ্যাঁ! ভর্তির আগে শিক্ষার্থী আমাদের ৪৫ মিনিটের ফ্রি লাইভ ১-অন-১ ট্রায়াল ক্লাস করে দেখতে পারবে।",
  },
  {
    id: "missed-recordings",
    category: "support",
    questionEn: "What if a student misses a live class? What device is needed?",
    questionBn: "কোনো ক্লাস মিস করলে কী হবে এবং ক্লাসের জন্য কী ডিভাইস লাগবে?",
    answerEn:
      "HD recordings, slides, and code are saved in the Student Dashboard plus weekend doubt-clearing support via WhatsApp/Discord. A laptop or desktop PC with Chrome and stable internet is needed.",
    answerBn:
      "প্রতিটি ক্লাসের রেকর্ডিং ও নোট স্টুডেন্ট ড্যাশবোর্ডে থাকে এবং সাপোর্ট গ্রুপে ডাউট ক্লিয়ার করা হয়। ক্লাসের জন্য একটি ল্যাপটপ বা ডেস্কটপ পিসি প্রয়োজন।",
  },
  {
    id: "refund-certificate",
    category: "certificate",
    questionEn: "Do students get a certificate and refund guarantee?",
    questionBn: "সার্টিফিকেট ও মানি-ব্যাক গ্যারান্টি কি আছে?",
    answerEn:
      "Students receive a verified digital certificate after completing their final project. We also offer a 7-day / first-2-classes 100% money-back guarantee.",
    answerBn:
      "কোর্স ও প্রজেক্ট শেষে ভেরিফায়েড ডিজিটাল সার্টিফিকেট দেওয়া হয় এবং ৭ দিনের (প্রথম ২ ক্লাস) ১০০% মানি-ব্যাক গ্যারান্টি রয়েছে।",
  },
];
