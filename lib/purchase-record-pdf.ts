import autoTable from "jspdf-autotable";
import { jsPDF } from "jspdf";
import type { CompanySnapshot } from "@/lib/company-types";
import type { Payment, Purchase, PurchaseReturn } from "@/lib/accounting-types";

type PartyDetails = {
  name: string;
  companyName?: string;
  legalName?: string;
  contactPerson?: string;
  mobile?: string;
  alternateMobile?: string;
  email?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
  gstin?: string;
  pan?: string;
};

type PurchaseReturnPdfData = {
  record: PurchaseReturn;
  purchase?: Purchase;
};

export type PaymentPdfData = {
  payment: Payment;
  party?: PartyDetails;
};

const margin = 14;

function money(value: number) {
  return `INR ${Number(value || 0).toFixed(2)}`;
}

function drawCompany(doc: jsPDF, company: CompanySnapshot, title: string, number: string, date: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const companyWidth = pageWidth - margin * 2 - 68;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(doc.splitTextToSize(company.companyName || "Company", companyWidth), margin, 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  const details = [
    company.legalName ? `Legal name: ${company.legalName}` : "",
    company.taglineBusinessType || company.businessType,
    company.officeAddress,
    [company.city, company.state, company.pincode].filter(Boolean).join(", "),
    [company.mobile, company.alternateMobile, company.email, company.website].filter(Boolean).join(" · "),
    [company.gstin ? `GSTIN: ${company.gstin}` : "", company.pan ? `PAN: ${company.pan}` : "", company.cin ? `CIN: ${company.cin}` : ""].filter(Boolean).join(" · "),
  ].filter((detail): detail is string => Boolean(detail));
  let companyY = 24;
  for (const detail of details) {
    const lines = doc.splitTextToSize(detail, companyWidth);
    doc.text(lines, margin, companyY);
    companyY += lines.length * 3.6;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(title, pageWidth - margin, 18, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(number, pageWidth - margin, 25, { align: "right" });
  doc.text(`Date: ${date}`, pageWidth - margin, 30, { align: "right" });
  return Math.max(43, companyY + 5);
}

function drawParty(doc: jsPDF, party: PartyDetails, title: string, y: number) {
  const width = doc.internal.pageSize.getWidth() - margin * 2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(title, margin, y);
  y += 5;
  doc.setFontSize(10);
  doc.text(doc.splitTextToSize(party.name || "-", width), margin, y);
  y += 4;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const details = [
    party.legalName || party.companyName,
    party.contactPerson ? `Contact: ${party.contactPerson}` : "",
    [party.mobile, party.alternateMobile].filter(Boolean).join(" · "),
    party.email,
    party.address,
    [party.city, party.state, party.pincode].filter(Boolean).join(", "),
    [party.gstin ? `GSTIN: ${party.gstin}` : "", party.pan ? `PAN: ${party.pan}` : ""].filter(Boolean).join(" · "),
  ].filter((detail): detail is string => Boolean(detail));
  for (const detail of details) {
    const lines = doc.splitTextToSize(detail, width);
    doc.text(lines, margin, y);
    y += lines.length * 3.8;
  }
  return y + 5;
}

function drawSummary(doc: jsPDF, rows: Array<[string, number]>, startY: number) {
  const pageHeight = doc.internal.pageSize.getHeight();
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = startY;
  if (y + rows.length * 5 > pageHeight - margin) {
    doc.addPage();
    y = margin + 8;
  }
  for (const [label, value] of rows) {
    doc.setFont("helvetica", label === "Total Credit" || label === "Amount Received" || label === "Amount Paid" ? "bold" : "normal");
    doc.setFontSize(9);
    doc.text(label, pageWidth - margin - 62, y);
    doc.text(money(value), pageWidth - margin, y, { align: "right" });
    y += 5;
  }
  return y;
}

function createPurchaseReturnPdf({ record, purchase }: PurchaseReturnPdfData) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  let y = drawCompany(doc, record.companySnapshot, "PURCHASE RETURN / CREDIT NOTE", `Return No.: ${record.returnNumber}`, record.returnDate);
  y = drawParty(doc, purchase?.supplierSnapshot ?? { name: record.supplierName }, "SUPPLIER", y);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(`Original Purchase Bill: ${record.purchaseNumber}`, margin, y);
  y += 7;

  autoTable(doc, {
    startY: y,
    head: [["Item / Description", "HSN/SAC", "Qty", "Unit", "Rate", "Taxable", "GST %", "GST"]],
    body: record.items.map((item) => [
      item.description ? `${item.productName}\n${item.description}` : item.productName,
      item.hsn || "-",
      String(item.quantity),
      item.unit || "-",
      item.rate.toFixed(2),
      item.taxableAmount.toFixed(2),
      item.gstRate.toFixed(2),
      item.taxAmount.toFixed(2),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5, overflow: "linebreak" },
    headStyles: { fillColor: [30, 41, 59] },
    margin: { left: margin, right: margin },
    rowPageBreak: "avoid",
  });
  const tableEnd = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  const summaryEnd = drawSummary(doc, [
    ["Subtotal", record.subtotal],
    ["Discount", -record.discountAmount],
    ["Taxable Value", record.taxableAmount],
    ...(purchase?.taxMode === "interstate" || (!purchase && record.igst > 0)
      ? [["IGST", record.igst] as [string, number]]
      : [["CGST", record.cgst] as [string, number], ["SGST", record.sgst] as [string, number]]),
    ["Total Credit", record.total],
  ], tableEnd + 9);

  if (record.reason) {
    const pageHeight = doc.internal.pageSize.getHeight();
    let reasonY = summaryEnd + 7;
    if (reasonY + 8 > pageHeight - margin) {
      doc.addPage();
      reasonY = margin + 8;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Return Reason", margin, reasonY);
    doc.setFont("helvetica", "normal");
    doc.text(doc.splitTextToSize(record.reason, doc.internal.pageSize.getWidth() - margin * 2), margin, reasonY + 5);
  }
  return doc;
}

function paymentNumber(payment: Payment) {
  if (payment.voucherNumber) return payment.voucherNumber;
  const prefix = payment.direction === "received" ? "RCP" : "PV";
  return `${payment.companySnapshot.code || "PAY"}-${prefix}-${String(payment.id).padStart(4, "0")}`;
}

function createPaymentPdf({ payment, party }: PaymentPdfData) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const isReceipt = payment.direction === "received";
  let y = drawCompany(
    doc,
    payment.companySnapshot,
    isReceipt ? "PAYMENT RECEIPT" : "SUPPLIER PAYMENT VOUCHER",
    `${isReceipt ? "Receipt" : "Voucher"} No.: ${paymentNumber(payment)}`,
    payment.paymentDate,
  );
  y = drawParty(doc, { ...party, name: payment.partyName }, isReceipt ? "RECEIVED FROM" : "PAID TO", y);

  const referenceLabel = payment.documentType === "invoice" ? "Linked Invoice" : payment.documentType === "purchase" ? "Linked Purchase Bill" : "Linked Expense";
  const details: Array<[string, string]> = [
    [referenceLabel, payment.documentNumber || "-"],
    ["Payment Mode", payment.paymentMode],
    ["Reference Number", payment.referenceNumber || "-"],
    ["Status", payment.status === "Cancelled" ? "CANCELLED" : "Recorded"],
  ];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  for (const [label, value] of details) {
    doc.setFont("helvetica", "bold");
    doc.text(label, margin, y);
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(value, doc.internal.pageSize.getWidth() - margin * 2 - 42);
    doc.text(lines, margin + 42, y);
    y += Math.max(6, lines.length * 4);
  }
  if (payment.notes) {
    y += 2;
    doc.setFont("helvetica", "bold");
    doc.text("Notes", margin, y);
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(payment.notes, doc.internal.pageSize.getWidth() - margin * 2 - 42);
    doc.text(lines, margin + 42, y);
    y += Math.max(6, lines.length * 4);
  }

  drawSummary(doc, [[isReceipt ? "Amount Received" : "Amount Paid", payment.amount]], y + 5);
  return doc;
}

export function paymentDocumentNumber(payment: Payment) {
  return paymentNumber(payment);
}

export function downloadPurchaseReturnPdf(data: PurchaseReturnPdfData) {
  createPurchaseReturnPdf(data).save(`${data.record.returnNumber}.pdf`);
}

export function printPurchaseReturnPdf(data: PurchaseReturnPdfData) {
  const printWindow = window.open("", "_blank");
  const doc = createPurchaseReturnPdf(data);
  doc.autoPrint();
  const url = doc.output("bloburl").toString();
  if (printWindow) printWindow.location.href = url;
  else downloadPurchaseReturnPdf(data);
}

export function downloadPaymentPdf(data: PaymentPdfData) {
  createPaymentPdf(data).save(`${paymentNumber(data.payment)}.pdf`);
}

export function printPaymentPdf(data: PaymentPdfData) {
  const printWindow = window.open("", "_blank");
  const doc = createPaymentPdf(data);
  doc.autoPrint();
  const url = doc.output("bloburl").toString();
  if (printWindow) printWindow.location.href = url;
  else downloadPaymentPdf(data);
}
