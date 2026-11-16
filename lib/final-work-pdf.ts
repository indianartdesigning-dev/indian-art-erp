import autoTable from "jspdf-autotable";
import { jsPDF } from "jspdf";
import type { FinalWorkDocument, FinalWorkRecord } from "@/lib/accounting-types";

type PhotoImage = { document: FinalWorkDocument; dataUrl: string };

const navy: [number, number, number] = [20, 38, 64];
const amber: [number, number, number] = [180, 119, 36];
const slate: [number, number, number] = [72, 82, 94];
const muted: [number, number, number] = [111, 121, 132];
const line: [number, number, number] = [218, 224, 230];
const pale: [number, number, number] = [244, 247, 250];

function dateLabel(value: string) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function addCompanyLogo(doc: jsPDF, logo: string, x: number, y: number) {
  if (!logo.startsWith("data:image/")) return 0;
  try {
    const format = logo.startsWith("data:image/png") ? "PNG" : "JPEG";
    const image = doc.getImageProperties(logo);
    const width = Math.min(20, image.width / image.height * 16);
    doc.addImage(logo, format, x, y, width, 16, undefined, "FAST");
    return width + 5;
  } catch (error) {
    console.warn("Company logo could not be added to final work PDF:", error);
    return 0;
  }
}

function drawHeader(doc: jsPDF, record: FinalWorkRecord, isPhotoPage: boolean) {
  const company = record.companySnapshot;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  doc.setFillColor(...navy);
  doc.rect(0, 0, pageWidth, isPhotoPage ? 34 : 48, "F");

  const companyX = margin + (isPhotoPage ? 0 : addCompanyLogo(doc, company.logo || "", margin, 7));
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isPhotoPage ? 11 : 15);
  doc.setTextColor(255, 255, 255);
  doc.text(company.companyName || "Company", companyX, isPhotoPage ? 13 : 15, {
    maxWidth: pageWidth - companyX - margin,
  });

  if (!isPhotoPage) {
    const companyDetails = [
      company.legalName,
      company.taglineBusinessType,
      company.officeAddress,
      [company.city, company.state, company.pincode].filter(Boolean).join(", "),
      [company.mobile, company.email, company.website].filter(Boolean).join("  |  "),
      [company.gstin ? `GSTIN ${company.gstin}` : "", company.pan ? `PAN ${company.pan}` : ""].filter(Boolean).join("  |  "),
    ].filter(Boolean);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(225, 231, 238);
    let detailY = 21;
    for (const detail of companyDetails) {
      const lines = doc.splitTextToSize(detail, pageWidth - companyX - margin);
      doc.text(lines, companyX, detailY);
      detailY += lines.length * 3.5;
    }
  } else {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(225, 231, 238);
    doc.text(record.recordNumber, pageWidth - margin, 13, { align: "right" });
  }
}

function addFooter(doc: jsPDF, record: FinalWorkRecord) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...line);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...muted);
    doc.text(`${record.recordNumber}  |  ${record.companySnapshot.companyName}`, margin, pageHeight - 7);
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - margin, pageHeight - 7, { align: "right" });
  }
}

function drawPhotoGridPage(doc: jsPDF, record: FinalWorkRecord, title: string, images: PhotoImage[]) {
  const margin = 16;
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - margin * 2;
  const gap = 8;
  const cardWidth = (contentWidth - gap) / 2;
  const cardHeight = 96;
  const rowGap = 9;
  const gridTop = 49;
  const imageBoxHeight = 70;

  for (let offset = 0; offset < images.length; offset += 4) {
    doc.addPage();
    drawHeader(doc, record, true);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...navy);
    doc.text(title, margin, 44);
    doc.setDrawColor(...amber);
    doc.setLineWidth(0.7);
    doc.line(margin, 47, pageWidth - margin, 47);
    doc.setLineWidth(0.2);

    for (let index = 0; index < Math.min(4, images.length - offset); index += 1) {
      const image = images[offset + index];
      const column = index % 2;
      const row = Math.floor(index / 2);
      const x = margin + column * (cardWidth + gap);
      const y = gridTop + row * (cardHeight + rowGap);
      const imageX = x + 4;
      const imageY = y + 4;
      const imageWidth = cardWidth - 8;
      const imageHeight = imageBoxHeight;
      const format = image.dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG";
      const dimensions = doc.getImageProperties(image.dataUrl);
      const scale = Math.min(imageWidth / dimensions.width, imageHeight / dimensions.height);
      const renderedWidth = dimensions.width * scale;
      const renderedHeight = dimensions.height * scale;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...line);
      doc.roundedRect(x, y, cardWidth, cardHeight, 2, 2, "FD");
      doc.setFillColor(...pale);
      doc.rect(imageX, imageY, imageWidth, imageHeight, "F");
      doc.addImage(
        image.dataUrl,
        format,
        imageX + (imageWidth - renderedWidth) / 2,
        imageY + (imageHeight - renderedHeight) / 2,
        renderedWidth,
        renderedHeight,
        undefined,
        "FAST",
      );

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...slate);
      const caption = doc.splitTextToSize(image.document.fileName, cardWidth - 8).slice(0, 2);
      doc.text(caption, x + 4, y + 79);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...muted);
      const metadata = image.document.kind === "work-photo"
        ? `${image.document.photoPhase === "after" ? "After" : "Before"} work · ${dateLabel(image.document.uploadedAt.slice(0, 10))}`
        : `${image.document.kind.replaceAll("-", " ")} · ${dateLabel(image.document.uploadedAt.slice(0, 10))}`;
      doc.text(metadata, x + 4, y + 91);
    }
  }
}

export function downloadFinalWorkRecordPdf(
  record: FinalWorkRecord,
  imageDataByDocumentId: Readonly<Record<string, string>> = {},
) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const company = record.companySnapshot;
  const margin = 16;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  const documents = record.documents ?? [];
  const imageDocuments = documents.filter((attachment) => attachment.mediaType.startsWith("image/"));
  const photosByKind = new Map<string, PhotoImage[]>();

  for (const document of imageDocuments) {
    const dataUrl = imageDataByDocumentId[document.id];
    if (!dataUrl) throw new Error(`Image attachment could not be loaded: ${document.fileName}`);
    const title = document.kind === "work-photo"
      ? document.photoPhase === "after" ? "AFTER WORK PHOTOS" : "BEFORE WORK PHOTOS"
      : document.kind === "seal-signature"
        ? "SEALS & SIGNATURES"
        : document.kind === "certificate"
          ? "CERTIFICATE IMAGES"
          : "SUPPORTING DOCUMENT IMAGES";
    photosByKind.set(title, [...(photosByKind.get(title) ?? []), { document, dataUrl }]);
  }

  drawHeader(doc, record, false);
  doc.setFillColor(...pale);
  doc.roundedRect(margin, 54, contentWidth, 23, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...navy);
  doc.text("FINAL WORK RECORD", margin + 6, 63);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...slate);
  doc.text("Official project delivery record", margin + 6, 70);
  doc.setFont("helvetica", "bold");
  doc.text(`Record No.  ${record.recordNumber}`, pageWidth - margin - 6, 62, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.text(`Issued  ${dateLabel(record.createdAt.slice(0, 10))}`, pageWidth - margin - 6, 68, { align: "right" });
  doc.setTextColor(...amber);
  doc.setFont("helvetica", "bold");
  doc.text(record.status.toUpperCase(), pageWidth - margin - 6, 73, { align: "right" });

  const labelWidth = 31;
  const valueWidth = (contentWidth - labelWidth * 2) / 2;
  const tableState = doc as jsPDF & { lastAutoTable?: { finalY: number } };
  let y = 83;
  const drawSection = (title: string, rows: Array<[string, string, string, string]>) => {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [[{ content: title, colSpan: 4 }]],
      body: rows,
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 8,
        cellPadding: 2.5,
        lineColor: line,
        lineWidth: 0.2,
        textColor: slate,
        overflow: "linebreak",
      },
      headStyles: { fillColor: navy, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
      columnStyles: {
        0: { cellWidth: labelWidth, fontStyle: "bold", textColor: navy, fillColor: pale },
        1: { cellWidth: valueWidth },
        2: { cellWidth: labelWidth, fontStyle: "bold", textColor: navy, fillColor: pale },
        3: { cellWidth: valueWidth },
      },
      rowPageBreak: "avoid",
    });
    y = (tableState.lastAutoTable?.finalY ?? y) + 3;
  };

  drawSection("PROJECT DETAILS", [
    ["Work / project", record.workName, "For", record.workForName],
    ["Linked client", record.clientName || "—", "Location", record.workLocation || "—"],
    ["Status", record.status, "Work value", `INR ${Number(record.workValue || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
  ]);
  drawSection("WORK ORDER & PROJECT DATES", [
    ["Work order no.", record.workOrderNumber, "Order date", dateLabel(record.workOrderDate)],
    ["Start date", dateLabel(record.workStartDate), "Completion date", dateLabel(record.completionDate)],
  ]);
  drawSection("DOCUMENT REFERENCES", [
    ["Quotation", record.quotationReference, "Invoice", record.invoiceReference],
    ["Purchase order", record.purchaseOrderReference, "Financial year", record.financialYear],
  ]);

  if (record.remarks) {
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      head: [["REMARKS"]],
      body: [[record.remarks]],
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8, cellPadding: 2.5, lineColor: line, lineWidth: 0.2, textColor: slate },
      headStyles: { fillColor: navy, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
    });
    y = (tableState.lastAutoTable?.finalY ?? y) + 3;
  }

  const signatureTop = pageHeight - 48;
  if (y > signatureTop - 8) throw new Error("Record details are too long to fit on the first PDF page.");
  const signatureY = pageHeight - 31;
  const officerName = record.certificateOfficerName || company.authorisedSignatoryName || "Authorised Officer";
  const officerDesignation = record.certificateOfficerDesignation || company.authorisedSignatoryDesignation;

  doc.setDrawColor(...line);
  doc.line(margin, signatureTop - 4, pageWidth - margin, signatureTop - 4);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...navy);
  doc.text("AUTHORISATION", margin, signatureTop);
  doc.setDrawColor(...muted);
  doc.line(margin, signatureY, margin + 72, signatureY);
  doc.line(pageWidth - margin - 58, signatureY, pageWidth - margin, signatureY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...slate);
  doc.text(officerName, margin, signatureY + 5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...muted);
  doc.text(officerDesignation || "Authorised Officer", margin, signatureY + 9);
  doc.text("Signature & date", pageWidth - margin, signatureY + 5, { align: "right" });
  doc.text("Company seal", pageWidth - margin, signatureY + 9, { align: "right" });

  const photoGroupOrder = [
    "BEFORE WORK PHOTOS",
    "AFTER WORK PHOTOS",
    "SEALS & SIGNATURES",
    "CERTIFICATE IMAGES",
    "SUPPORTING DOCUMENT IMAGES",
  ];
  for (const title of photoGroupOrder) {
    const images = photosByKind.get(title);
    if (images) drawPhotoGridPage(doc, record, title, images);
  }

  const otherDocuments = documents.filter((document) => document.mediaType === "application/pdf");
  if (otherDocuments.length > 0) {
    doc.addPage();
    drawHeader(doc, record, true);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...navy);
    doc.text("OTHER ATTACHED DOCUMENTS", margin, 44);
    autoTable(doc, {
      startY: 51,
      margin: { left: margin, right: margin, bottom: 18 },
      head: [["DOCUMENT TYPE", "FILE NAME", "UPLOADED"]],
      body: otherDocuments.map((document) => [
        document.kind.replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
        document.fileName,
        dateLabel(document.uploadedAt.slice(0, 10)),
      ]),
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8, cellPadding: 3, lineColor: line, lineWidth: 0.2, textColor: slate, overflow: "linebreak" },
      headStyles: { fillColor: navy, textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 42 }, 2: { cellWidth: 31 } },
      rowPageBreak: "avoid",
    });
  }

  addFooter(doc, record);
  doc.save(`${record.recordNumber}.pdf`);
}
