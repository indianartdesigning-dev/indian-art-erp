import autoTable from "jspdf-autotable";
import { jsPDF } from "jspdf";
import { calculateTax } from "@/lib/accounting-math";
import type { Purchase, PurchaseOrder } from "@/lib/accounting-types";

function createPurchasePdf(purchase: Purchase) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const company = purchase.companySnapshot;
  const supplier = purchase.supplierSnapshot;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const companyWidth = pageWidth - margin * 2 - 68;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text(doc.splitTextToSize(company.companyName || "Company", companyWidth), margin, 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  const companyDetails = [
    company.legalName ? `Legal name: ${company.legalName}` : "",
    company.taglineBusinessType || company.businessType,
    company.officeAddress,
    [company.city, company.state, company.pincode].filter(Boolean).join(", "),
    [company.mobile, company.alternateMobile, company.email, company.website].filter(Boolean).join(" · "),
    [company.gstin ? `GSTIN: ${company.gstin}` : "", company.pan ? `PAN: ${company.pan}` : "", company.cin ? `CIN: ${company.cin}` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
  let companyY = 24;
  for (const detail of companyDetails) {
    const lines = doc.splitTextToSize(detail, companyWidth);
    doc.text(lines, margin, companyY);
    companyY += lines.length * 3.6;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("PURCHASE BILL", pageWidth - margin, 18, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Purchase No.: ${purchase.purchaseNumber}`, pageWidth - margin, 25, { align: "right" });
  doc.text(`Supplier Bill: ${purchase.billNumber || "-"}`, pageWidth - margin, 30, { align: "right" });
  doc.text(`Bill Date: ${purchase.billDate}`, pageWidth - margin, 35, { align: "right" });
  if (purchase.dueDate) doc.text(`Due Date: ${purchase.dueDate}`, pageWidth - margin, 40, { align: "right" });

  let y = Math.max(47, companyY + 7);
  doc.setFont("helvetica", "bold");
  doc.text("Supplier", margin, y);
  y += 5;
  doc.setFontSize(10);
  doc.text(doc.splitTextToSize(supplier.name || "-", pageWidth - margin * 2), margin, y);
  y += 4;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const supplierDetails = [
    supplier.legalName,
    supplier.contactPerson ? `Contact: ${supplier.contactPerson}` : "",
    [supplier.mobile, supplier.alternateMobile].filter(Boolean).join(" · "),
    supplier.email,
    supplier.address,
    [supplier.city, supplier.state, supplier.pincode].filter(Boolean).join(", "),
    [supplier.gstin ? `GSTIN: ${supplier.gstin}` : "", supplier.pan ? `PAN: ${supplier.pan}` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
  for (const detail of supplierDetails) {
    const lines = doc.splitTextToSize(detail, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 3.8;
  }
  y += 5;
  autoTable(doc, {
    startY: y,
    head: [["Item / Description", "HSN/SAC", "Qty", "Unit", "Rate", "Taxable", "GST %", "GST"]],
    body: purchase.items.map((item) => [
      item.description ? `${item.productName}\n${item.description}` : item.productName,
      item.hsn || "-",
      String(item.quantity),
      item.unit || "-",
      item.rate.toFixed(2),
      item.taxableAmount.toFixed(2),
      item.gstRate.toFixed(2),
      item.taxAmount.toFixed(2),
    ]),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 41, 59] },
    margin: { left: margin, right: margin },
  });
  const tableEnd = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  const totalsX = pageWidth - margin;
  let totalY = tableEnd + 9;
  const rows: Array<[string, number]> = [
    ["Subtotal", purchase.subtotal],
    ["Discount", -purchase.discountAmount],
    ["Taxable Value", purchase.taxableAmount],
    ...(purchase.taxMode === "local" ? [["CGST", purchase.cgst] as [string, number], ["SGST", purchase.sgst] as [string, number]] : [["IGST", purchase.igst] as [string, number]]),
    ["Grand Total", purchase.total],
    ["Payments Made", purchase.paymentMade],
    ["Purchase Returns", purchase.returnAmount],
    ["Balance Payable", purchase.payable],
  ];
  doc.setFontSize(9);
  if (totalY + rows.length * 5 > pageHeight - margin) {
    doc.addPage();
    totalY = margin + 8;
  }
  for (const [label, value] of rows) {
    doc.setFont("helvetica", label === "Grand Total" || label === "Balance Payable" ? "bold" : "normal");
    doc.text(label, totalsX - 55, totalY);
    doc.text(`INR ${value.toFixed(2)}`, totalsX, totalY, { align: "right" });
    totalY += 5;
  }
  if (purchase.notes) {
    const noteLines = doc.splitTextToSize(purchase.notes, pageWidth - margin * 2);
    let notesY = totalY + 7;
    if (notesY + 5 + noteLines.length * 4 > pageHeight - margin) {
      doc.addPage();
      notesY = margin + 7;
    }
    doc.setFont("helvetica", "bold");
    doc.text("Notes", margin, notesY);
    doc.setFont("helvetica", "normal");
    doc.text(noteLines, margin, notesY + 5);
  }
  return doc;
}

export function downloadPurchasePdf(purchase: Purchase) {
  createPurchasePdf(purchase).save(`${purchase.purchaseNumber}.pdf`);
}

export function printPurchasePdf(purchase: Purchase) {
  const printWindow = window.open("", "_blank");
  const doc = createPurchasePdf(purchase);
  doc.autoPrint();
  const url = doc.output("bloburl").toString();
  if (printWindow) printWindow.location.href = url;
  else downloadPurchasePdf(purchase);
}

export function downloadPurchaseOrderPdf(order: PurchaseOrder) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const company = order.companySnapshot;
  const supplier = order.supplierSnapshot;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const companyWidth = pageWidth - margin * 2 - 68;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text(doc.splitTextToSize(company.companyName || "Company", companyWidth), margin, 18);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  const companyDetails = [
    company.legalName ? `Legal name: ${company.legalName}` : "",
    company.taglineBusinessType || company.businessType,
    company.officeAddress,
    [company.city, company.state, company.pincode].filter(Boolean).join(", "),
    [company.mobile, company.alternateMobile, company.email, company.website].filter(Boolean).join(" · "),
    [company.gstin ? `GSTIN: ${company.gstin}` : "", company.pan ? `PAN: ${company.pan}` : "", company.cin ? `CIN: ${company.cin}` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
  let companyY = 24;
  for (const detail of companyDetails) {
    const lines = doc.splitTextToSize(detail, companyWidth);
    doc.text(lines, margin, companyY);
    companyY += lines.length * 3.6;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("PURCHASE ORDER", pageWidth - margin, 18, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Order No.: ${order.orderNumber}`, pageWidth - margin, 25, { align: "right" });
  doc.text(`Order Date: ${order.date}`, pageWidth - margin, 30, { align: "right" });
  doc.text(`Status: ${order.status}`, pageWidth - margin, 35, { align: "right" });
  if (order.expectedDeliveryDate) doc.text(`Expected: ${order.expectedDeliveryDate}`, pageWidth - margin, 40, { align: "right" });

  let y = Math.max(47, companyY + 7);
  doc.setFont("helvetica", "bold");
  doc.text("Supplier", margin, y);
  y += 5;
  doc.setFontSize(10);
  doc.text(doc.splitTextToSize(supplier.name || "-", pageWidth - margin * 2), margin, y);
  y += 4;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  const supplierDetails = [
    supplier.legalName,
    supplier.contactPerson ? `Contact: ${supplier.contactPerson}` : "",
    [supplier.mobile, supplier.alternateMobile].filter(Boolean).join(" · "),
    supplier.email,
    supplier.address,
    [supplier.city, supplier.state, supplier.pincode].filter(Boolean).join(", "),
    [supplier.gstin ? `GSTIN: ${supplier.gstin}` : "", supplier.pan ? `PAN: ${supplier.pan}` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
  for (const detail of supplierDetails) {
    const lines = doc.splitTextToSize(detail, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 3.8;
  }
  const deliveryDetails = [
    order.deliveryLocation ? `Delivery location: ${order.deliveryLocation}` : "",
    order.deliveryInstructions ? `Instructions: ${order.deliveryInstructions}` : "",
  ].filter(Boolean);
  for (const detail of deliveryDetails) {
    const lines = doc.splitTextToSize(detail, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 3.8;
  }
  y += 5;

  autoTable(doc, {
    startY: y,
    head: [["Item / Description", "HSN/SAC", "Ordered Qty", "Received Qty", "Unit", "Rate", "Taxable", "GST %", "GST"]],
    body: order.items.map((item) => [
      item.description ? `${item.productName}\n${item.description}` : item.productName,
      item.hsn || "-",
      String(item.quantity),
      String(item.receivedQuantity ?? 0),
      item.unit || "-",
      item.rate.toFixed(2),
      item.taxableAmount.toFixed(2),
      item.gstRate.toFixed(2),
      item.taxAmount.toFixed(2),
    ]),
    styles: { fontSize: 7.5, cellPadding: 2.2 },
    headStyles: { fillColor: [30, 41, 59] },
    margin: { left: margin, right: margin },
  });

  const tableEnd = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
  const totals = calculateTax(order.items, order.taxMode);
  const totalX = pageWidth - margin;
  let totalY = tableEnd + 9;
  const rows: Array<[string, number]> = [
    ["Subtotal", totals.subtotal],
    ["Discount", -totals.discountAmount],
    ["Taxable Value", totals.taxableAmount],
    ...(order.taxMode === "local" ? [["CGST", totals.cgst] as [string, number], ["SGST", totals.sgst] as [string, number]] : [["IGST", totals.igst] as [string, number]]),
    ["Grand Total", order.total],
  ];
  doc.setFontSize(9);
  for (const [label, value] of rows) {
    doc.setFont("helvetica", label === "Grand Total" ? "bold" : "normal");
    doc.text(label, totalX - 55, totalY);
    doc.text(`INR ${value.toFixed(2)}`, totalX, totalY, { align: "right" });
    totalY += 5;
  }
  if (order.terms || order.notes) {
    if (totalY + 15 > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      totalY = margin + 8;
    }
    if (order.terms) {
      doc.setFont("helvetica", "bold");
      doc.text("Terms & Conditions", margin, totalY + 7);
      doc.setFont("helvetica", "normal");
      doc.text(doc.splitTextToSize(order.terms, pageWidth - margin * 2), margin, totalY + 12);
      totalY += 18;
    }
    if (order.notes) {
    doc.setFont("helvetica", "bold");
    doc.text("Notes", margin, totalY + 7);
    doc.setFont("helvetica", "normal");
    doc.text(doc.splitTextToSize(order.notes, pageWidth - margin * 2), margin, totalY + 12);
    }
  }
  doc.save(`${order.orderNumber}.pdf`);
}
