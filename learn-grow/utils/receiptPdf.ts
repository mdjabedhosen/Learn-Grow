import { jsPDF } from "jspdf";

export interface ReceiptData {
  orderId: string;
  studentName: string;
  studentAgeOrClass?: string;
  parentPhone?: string;
  itemTitle: string;
  amount: number;
  date: string;
  seatNumber?: string;
  transactionId?: string;
  paymentMethod?: string;
  paymentStatus?: string;
  includeKit?: boolean;
}

export function generateOrderReceiptPdf(data: ReceiptData): void {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // Header bar
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 110, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.text("Learn & Grow STEM Academy", 48, 52);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(148, 163, 184);
  doc.text("Official Enrollment & Payment Receipt", 48, 76);

  // Receipt Meta Pill
  const shortOrder = `#${String(data.orderId || "").slice(-8).toUpperCase()}`;
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`Receipt ${shortOrder}`, pageW - 48, 52, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`Date: ${data.date}`, pageW - 48, 74, { align: "right" });

  // Body card
  let y = 150;
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(48, y, pageW - 96, 260, 10, 10, "FD");

  const row = (label: string, value: string, rowY: number, bold = false) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(100, 116, 139);
    doc.text(label, 72, rowY);

    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(value || "-", pageW - 72, rowY, { align: "right" });
  };

  y += 36;
  row("Student Name", data.studentName || "Student", y, true);
  y += 28;
  if (data.studentAgeOrClass) {
    row("Age / Class", data.studentAgeOrClass, y);
    y += 28;
  }
  if (data.parentPhone) {
    row("Parent Mobile", data.parentPhone, y);
    y += 28;
  }
  row("Program / Course", data.itemTitle, y, true);
  y += 28;
  row(
    "Robotics Kit",
    data.includeKit ? "Included (Official ROBOT BOX)" : "Course Only",
    y
  );
  y += 28;
  row("Seat / Cohort", data.seatNumber || "10 Jan 2027 Cohort (Micro-batch)", y);
  y += 28;
  row("Payment Method", `${data.paymentMethod || "Manual Transfer"} (${(data.paymentStatus || "pending").toUpperCase()})`, y);
  y += 28;
  if (data.transactionId) {
    row("Transaction ID", data.transactionId, y);
    y += 28;
  }

  // Amount banner
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(147, 197, 253);
  doc.roundedRect(48, 435, pageW - 96, 62, 10, 10, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(30, 58, 138);
  doc.text("Total Paid / Order Amount", 72, 471);
  doc.setFontSize(18);
  doc.text(`BDT ${Number(data.amount || 0).toLocaleString("en-US")}`, pageW - 72, 473, { align: "right" });

  // Footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text("WhatsApp Helpline: +880 1706-276447 | Email: info@learnandgrow.io | https://learnandgrow.io", pageW / 2, 540, { align: "center" });
  doc.text("7-Day 100% Money-Back Guarantee • Verification & seat assignment confirmed within 30 minutes (9 AM – 9 PM BD).", pageW / 2, 560, { align: "center" });

  doc.save(`LearnAndGrow-Receipt-${String(data.orderId || "").slice(-6)}.pdf`);
}
