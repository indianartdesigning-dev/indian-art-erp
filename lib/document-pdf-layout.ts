import { jsPDF } from "jspdf";
import { calibratedContentScale, type CompanyDocumentSettings, type CompanySnapshot } from "@/lib/company-types";
import type { QuotationTemplate } from "@/lib/quotation-templates";

export type DocumentPdfFont = "helvetica" | "times" | "courier";

export type DocumentPdfHeaderData = {
  company: CompanySnapshot;
  letterheadEnabled?: boolean;
  title: string;
  number: string;
  issueDate: string;
  secondaryDateLabel?: string;
  secondaryDate?: string;
  description?: string;
  status?: string;
  taxMode: "local" | "interstate";
};

export type DocumentPdfSummaryData = {
  rows: Array<[string, string]>;
  totalLabel: string;
  totalValue: string;
  footerRows?: Array<[string, string]>;
};

export function prepareDocumentLetterhead(
  doc: jsPDF,
  settings: CompanyDocumentSettings & { letterheadBottomMarginMm?: number },
  pageWidth: number,
  pageHeight: number,
) {
  const image = settings.letterheadImage ?? "";
  const bottomMargin = Math.max(0, Math.min(90, Number(settings.letterheadBottomMarginMm ?? 0)));
  const scale = calibratedContentScale(settings.letterheadTopMarginMm, settings.letterheadContentScalePercent, pageHeight, bottomMargin);
  const topMargin = Math.max(0, Math.min(90, Number(settings.letterheadTopMarginMm ?? 0)));
  const scaleFactor = doc.internal.scaleFactor;
  const translateY = ((1 - scale) * pageHeight + 8 * scale - topMargin) * scaleFactor;
  const drawBackgroundAndTransform = () => {
    if (image) {
      const format = image.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.addImage(image, format, 0, 0, pageWidth, pageHeight, undefined, "FAST");
    }
    doc.saveGraphicsState();
    doc.setCurrentTransformationMatrix(doc.Matrix(1, 0, 0, scale, 0, translateY));
  };

  if (image || topMargin > 0 || scale !== 1) {
    doc.internal.events.subscribe("addPage", drawBackgroundAndTransform);
    drawBackgroundAndTransform();
  }
}

function addLogo(doc: jsPDF, logo: string, x: number, y: number, maxWidth = 28) {
  if (!logo.startsWith("data:image/")) return 0;
  try {
    const format = logo.startsWith("data:image/png") ? "PNG" : "JPEG";
    const size = doc.getImageProperties(logo);
    const width = Math.min(maxWidth, size.width / size.height * 16);
    doc.addImage(logo, format, x, y, width, 16, undefined, "FAST");
    return width + 4;
  } catch (error) {
    console.warn("Company logo could not be embedded in document PDF:", error);
    return 0;
  }
}

function writeCompanyDetails(doc: jsPDF, company: CompanySnapshot, x: number, y: number, width: number, color: [number, number, number], font: "helvetica" | "times" | "courier", size = 7.5, maxLines = 6) {
  const lines = [
    company.legalName,
    company.taglineBusinessType,
    company.officeAddress,
    [company.city, company.state, company.pincode].filter(Boolean).join(", "),
    [company.mobile, company.alternateMobile, company.email, company.website].filter(Boolean).join(" · "),
    [company.gstin ? `GSTIN ${company.gstin}` : "", company.pan ? `PAN ${company.pan}` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
  doc.setFont(font, "normal");
  doc.setFontSize(size);
  doc.setTextColor(...color);
  for (const value of lines.slice(0, maxLines)) {
    const wrapped = doc.splitTextToSize(value, width);
    doc.text(wrapped, x, y);
    y += wrapped.length * 3.5;
  }
}

function drawMetadata(
  doc: jsPDF,
  values: Array<[string, string]>,
  x: number,
  y: number,
  width: number,
  accent: [number, number, number],
  font: "helvetica" | "times" | "courier",
  columns: number,
) {
  const gap = 2;
  const cellWidth = (width - gap * (columns - 1)) / columns;
  const rows = Math.ceil(values.length / columns);
  const cellHeight = 12;
  values.forEach(([label, value], index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const left = x + column * (cellWidth + gap);
    const top = y + row * (cellHeight + gap);
    doc.setDrawColor(...accent);
    doc.rect(left, top, cellWidth, cellHeight);
    doc.setFont(font, "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...accent);
    doc.text(label.toUpperCase(), left + 2, top + 4);
    doc.setFont(font, "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(35, 42, 50);
    doc.text(doc.splitTextToSize(value || "-", cellWidth - 4).slice(0, 1), left + 2, top + 9);
  });
  return rows * (cellHeight + gap) - gap;
}

export function documentFont(layout: QuotationTemplate["layout"]): "helvetica" | "times" | "courier" {
  if (layout === "elegant-gold") return "times";
  return "helvetica";
}

export function drawDocumentParagraph(
  doc: jsPDF,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number,
  pageHeight: number,
  font: DocumentPdfFont,
): number {
  const lines = doc.splitTextToSize(value, width) as string[];
  const lineHeight = 4.5;
  const topMargin = 22;
  const bottomMargin = 20;
  const completeHeight = 8 + lines.length * lineHeight;
  let cursor = y;

  if (completeHeight <= pageHeight - topMargin - bottomMargin && cursor + completeHeight > pageHeight - bottomMargin) {
    doc.addPage();
    cursor = topMargin;
  }
  if (cursor + 5 + lineHeight > pageHeight - bottomMargin) {
    doc.addPage();
    cursor = topMargin;
  }

  doc.setFont(font, "bold");
  doc.setFontSize(8);
  doc.setTextColor(90, 100, 110);
  doc.text(label.toUpperCase(), x, cursor);
  cursor += 5;

  let lineIndex = 0;
  while (lineIndex < lines.length) {
    const availableLines = Math.floor((pageHeight - bottomMargin - cursor) / lineHeight);
    if (availableLines <= 0) {
      doc.addPage();
      cursor = topMargin;
      continue;
    }

    const pageLines = lines.slice(lineIndex, lineIndex + availableLines);
    doc.setFont(font, "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(35, 42, 50);
    doc.text(pageLines, x, cursor);
    lineIndex += pageLines.length;
    cursor += pageLines.length * lineHeight;
    if (lineIndex < lines.length) {
      doc.addPage();
      cursor = topMargin;
    }
  }

  return cursor + 3;
}

export function drawDocumentHeader(
  doc: jsPDF,
  template: QuotationTemplate,
  data: DocumentPdfHeaderData,
  margin: number,
  rightMargin = margin,
): number {
  const layout = template.layout;
  const accent = template.accent.match(/[a-f\d]{2}/gi)!.map((part) => Number.parseInt(part, 16)) as [number, number, number];
  const accentText = template.accentText.match(/[a-f\d]{2}/gi)!.map((part) => Number.parseInt(part, 16)) as [number, number, number];
  const pageWidth = doc.internal.pageSize.getWidth();
  const font = documentFont(layout);
  const company = data.company;
  const details = [
    company.legalName,
    company.taglineBusinessType,
    company.officeAddress,
    [company.city, company.state, company.pincode].filter(Boolean).join(", "),
    [company.mobile, company.alternateMobile, company.email, company.website].filter(Boolean).join(" · "),
    [company.gstin ? `GSTIN ${company.gstin}` : "", company.pan ? `PAN ${company.pan}` : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);
  const secondary = data.secondaryDateLabel && data.secondaryDate
    ? `${data.secondaryDateLabel}: ${data.secondaryDate}`
    : "";
  const metadata = [
    ["Document No.", data.number],
    ["Date", data.issueDate],
    ...(secondary ? [[data.secondaryDateLabel ?? "Due", data.secondaryDate]] : []),
    ...(data.status ? [["Status", data.status]] : []),
  ] as Array<[string, string]>;
  const taxLabel = data.taxMode === "local" ? "LOCAL SUPPLY · CGST + SGST" : "INTERSTATE SUPPLY · IGST";

  doc.setFont(font, "normal");
  if (data.letterheadEnabled) {
    doc.setTextColor(...accent);
    doc.setFont(font, "bold");
    doc.setFontSize(15);
    doc.text(data.title, pageWidth - rightMargin, 14, { align: "right" });
    doc.setTextColor(51, 65, 85);
    doc.setFontSize(8.5);
    doc.text(data.number, pageWidth - rightMargin, 21, { align: "right" });
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(`Date: ${data.issueDate}`, pageWidth - rightMargin, 27, { align: "right" });
    if (secondary) doc.text(secondary, pageWidth - rightMargin, 33, { align: "right" });
    if (data.status) doc.text(`Status: ${data.status}`, pageWidth - rightMargin, secondary ? 39 : 33, { align: "right" });
    return 40;
  }

  if (layout === "tally-classic") {
    const logoOffset = addLogo(doc, company.logo, margin, 9, 24);
    const companyX = margin + logoOffset;
    doc.setTextColor(30, 41, 59);
    doc.setFont(font, "bold");
    doc.setFontSize(15);
    doc.text(company.companyName || "Company", companyX, 15);
    writeCompanyDetails(doc, company, companyX, 21, 94 - logoOffset, [71, 85, 105], font, 7.2, 5);

    doc.setTextColor(...accent);
    doc.setFont(font, "bold");
    doc.setFontSize(17);
    doc.text(data.title, pageWidth - rightMargin, 15, { align: "right" });
    doc.setTextColor(51, 65, 85);
    doc.setFontSize(8.5);
    doc.text(data.number, pageWidth - rightMargin, 23, { align: "right" });
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(`Date: ${data.issueDate}`, pageWidth - rightMargin, 29, { align: "right" });
    if (secondary) doc.text(secondary, pageWidth - rightMargin, 35, { align: "right" });
    if (data.status) doc.text(`Status: ${data.status}`, pageWidth - rightMargin, secondary ? 41 : 35, { align: "right" });

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.35);
    doc.line(margin, 46, pageWidth - rightMargin, 46);
    return 51;
  }

  if (layout === "classic") {
    doc.setFillColor(...accent);
    doc.rect(0, 0, pageWidth, 43, "F");
    const logoOffset = addLogo(doc, company.logo, margin, 9);
    const companyX = margin + logoOffset;
    doc.setTextColor(...accentText);
    doc.setFont(font, "bold");
    doc.setFontSize(15);
    doc.text(company.companyName || "Company", companyX, 15);
    writeCompanyDetails(doc, company, companyX, 21, 100 - logoOffset, accentText, font);
    doc.setFont(font, "bold");
    doc.setFontSize(13);
    doc.text(data.title, pageWidth - rightMargin, 14, { align: "right" });
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(metadata.map(([, value]) => value).join(" · "), pageWidth - rightMargin, 22, { align: "right" });
    if (data.description) doc.text(doc.splitTextToSize(data.description, 65), pageWidth - rightMargin, 29, { align: "right" });
    return Math.max(51, 47 + details.length * 3.5);
  }

  if (layout === "modern") {
    doc.setFillColor(...accent);
    doc.rect(margin, 8, 3, 32, "F");
    const logoOffset = addLogo(doc, company.logo, margin + 7, 9, 22);
    const companyX = margin + 7 + logoOffset;
    doc.setTextColor(30, 41, 59);
    doc.setFont(font, "bold");
    doc.setFontSize(13);
    doc.text(company.companyName || "Company", companyX, 15);
    writeCompanyDetails(doc, company, companyX, 21, 84 - logoOffset, [71, 85, 105], font);
    doc.setTextColor(...accent);
    doc.setFont(font, "bold");
    doc.setFontSize(18);
    doc.text(data.title, pageWidth - rightMargin, 15, { align: "right" });
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(data.number, pageWidth - rightMargin, 22, { align: "right" });
    doc.text(metadata.slice(1).map(([label, value]) => `${label}: ${value}`).join(" · "), pageWidth - rightMargin, 28, { align: "right" });
    doc.setDrawColor(...accent);
    doc.setLineWidth(0.6);
    doc.line(margin + 7, 42, pageWidth - rightMargin, 42);
    return 49;
  }

  if (layout === "premium-dark") {
    doc.setFillColor(...accent);
    doc.rect(0, 0, pageWidth, 49, "F");
    const logoOffset = addLogo(doc, company.logo, margin, 9, 25);
    const companyX = margin + logoOffset;
    doc.setTextColor(255, 255, 255);
    doc.setFont(font, "bold");
    doc.setFontSize(16);
    doc.text(company.companyName || "Company", companyX, 15);
    writeCompanyDetails(doc, company, companyX, 21, 105 - logoOffset, [226, 232, 240], font);
    doc.setTextColor(...accentText);
    doc.setFont(font, "bold");
    doc.setFontSize(14);
    doc.text(data.title, pageWidth - rightMargin, 14, { align: "right" });
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(data.number, pageWidth - rightMargin, 22, { align: "right" });
    doc.text(metadata.slice(1).map(([, value]) => value).join(" · "), pageWidth - rightMargin, 28, { align: "right" });
    if (data.description) doc.text(doc.splitTextToSize(data.description, 62), pageWidth - rightMargin, 35, { align: "right" });
    return 57;
  }

  if (layout === "minimal") {
    const logoOffset = addLogo(doc, company.logo, margin, 9, 22);
    const companyX = margin + logoOffset;
    doc.setTextColor(51, 65, 85);
    doc.setFont(font, "bold");
    doc.setFontSize(12);
    doc.text(company.companyName || "Company", companyX, 15);
    writeCompanyDetails(doc, company, companyX, 21, 95 - logoOffset, [100, 116, 139], font, 7);
    doc.setTextColor(...accent);
    doc.setFont(font, "normal");
    doc.setFontSize(21);
    doc.text(data.title, pageWidth - rightMargin, 17, { align: "right" });
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(metadata.map(([, value]) => value).join(" · "), pageWidth - rightMargin, 25, { align: "right" });
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, 40, pageWidth - rightMargin, 40);
    return 47;
  }

  if (layout === "indian-business") {
    const stripeWidth = pageWidth / 3;
    doc.setFillColor(255, 153, 51);
    doc.rect(0, 0, stripeWidth, 3, "F");
    doc.setFillColor(245, 245, 245);
    doc.rect(stripeWidth, 0, stripeWidth, 3, "F");
    doc.setFillColor(19, 136, 8);
    doc.rect(stripeWidth * 2, 0, stripeWidth, 3, "F");
    doc.setTextColor(41, 51, 45);
    doc.setFont(font, "bold");
    doc.setFontSize(16);
    doc.text(company.companyName || "Company", pageWidth / 2, 13, { align: "center" });
    writeCompanyDetails(doc, company, margin + 10, 19, pageWidth - margin - rightMargin - 20, [71, 85, 105], font, 7.2);
    doc.setDrawColor(...accent);
    doc.setLineWidth(0.5);
    doc.line(margin, 38, pageWidth - rightMargin, 38);
    doc.setTextColor(...accent);
    doc.setFont(font, "bold");
    doc.setFontSize(12);
    doc.text(data.title, margin, 46);
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(`${data.number} · ${data.issueDate}`, pageWidth - rightMargin, 46, { align: "right" });
    return 54;
  }

  if (layout === "bold-header") {
    doc.setFillColor(...accent);
    doc.rect(0, 0, pageWidth, 29, "F");
    doc.setTextColor(...accentText);
    doc.setFont(font, "bold");
    doc.setFontSize(20);
    doc.text(data.title, margin, 19);
    doc.setFontSize(10);
    doc.text(data.number, pageWidth - rightMargin, 18, { align: "right" });
    const logoOffset = addLogo(doc, company.logo, margin, 35, 20);
    const companyX = margin + logoOffset;
    doc.setTextColor(30, 41, 59);
    doc.setFont(font, "bold");
    doc.setFontSize(13);
    doc.text(company.companyName || "Company", companyX, 39);
    writeCompanyDetails(doc, company, companyX, 45, 78 - logoOffset, [71, 85, 105], font, 7, 4);
    doc.setDrawColor(...accent);
    doc.setLineWidth(1.2);
    doc.line(pageWidth - 63, 34, pageWidth - 63, 52);
    doc.setFont(font, "bold");
    doc.setFontSize(8);
    doc.setTextColor(...accent);
    doc.text(metadata.slice(1).map(([label, value]) => `${label}: ${value}`).join("\n"), pageWidth - rightMargin, 40, { align: "right" });
    return 63;
  }

  if (layout === "elegant-gold") {
    doc.setDrawColor(...accent);
    doc.setLineWidth(0.7);
    doc.rect(margin, 6, pageWidth - margin - rightMargin, 54);
    doc.setLineWidth(0.25);
    doc.rect(margin + 2, 8, pageWidth - margin - rightMargin - 4, 50);
    doc.setTextColor(...accent);
    doc.setFont(font, "bold");
    doc.setFontSize(16);
    doc.text(company.companyName || "Company", pageWidth / 2, 17, { align: "center" });
    writeCompanyDetails(doc, company, margin + 10, 23, pageWidth - margin - rightMargin - 20, [71, 85, 105], font, 6.8, 4);
    doc.setFont(font, "bold");
    doc.setFontSize(12);
    doc.setTextColor(...accent);
    doc.text(data.title, pageWidth / 2, 51, { align: "center" });
    doc.setFont(font, "normal");
    doc.setFontSize(7);
    doc.text(`${data.number} · ${data.issueDate}${secondary ? ` · ${secondary}` : ""}`, pageWidth / 2, 59, { align: "center" });
    return 66;
  }

  if (layout === "simple-gst") {
    const logoOffset = addLogo(doc, company.logo, margin, 7, 18);
    const companyX = margin + logoOffset;
    doc.setTextColor(30, 41, 59);
    doc.setFont(font, "bold");
    doc.setFontSize(14);
    doc.text(company.companyName || "Company", companyX, 14);
    writeCompanyDetails(doc, company, companyX, 20, 68 - logoOffset, [71, 85, 105], font, 6.8, 3);
    doc.setTextColor(...accent);
    doc.setFont(font, "bold");
    doc.setFontSize(13);
    doc.text(data.title, pageWidth - rightMargin, 13, { align: "right" });
    doc.setFont(font, "normal");
    doc.setFontSize(8);
    doc.text(taxLabel, pageWidth - rightMargin, 19, { align: "right" });
    drawMetadata(doc, metadata, pageWidth / 2 + 5, 27, pageWidth - rightMargin - pageWidth / 2 - 5, accent, font, 2);
    return 58;
  }

  doc.setDrawColor(...accent);
  doc.setLineWidth(0.9);
  doc.rect(margin, 6, pageWidth - margin - rightMargin, 41);
  doc.setFillColor(241, 245, 249);
  doc.rect(margin + 0.5, 6.5, pageWidth - margin - rightMargin - 1, 8, "F");
  doc.setTextColor(...accent);
  doc.setFont(font, "bold");
  doc.setFontSize(10);
  doc.text(`ACCOUNTING VOUCHER · ${data.title}`, pageWidth / 2, 12, { align: "center" });
  doc.setFont(font, "bold");
  doc.setFontSize(11);
  doc.text(company.companyName || "Company", margin + 4, 22);
  doc.setFont(font, "normal");
  doc.setFontSize(7);
  doc.text(doc.splitTextToSize(details.slice(0, 4).join(" · "), pageWidth / 2 - margin - 8), margin + 4, 27);
  doc.setFont(font, "bold");
  doc.setFontSize(7);
  doc.text(taxLabel, pageWidth - rightMargin - 4, 22, { align: "right" });
  drawMetadata(doc, metadata, margin + 4, 33, pageWidth - margin - rightMargin - 8, accent, font, metadata.length > 3 ? 4 : metadata.length);
  return 54;
}

export function drawDocumentSummary(
  doc: jsPDF,
  template: QuotationTemplate,
  data: DocumentPdfSummaryData,
  x: number,
  y: number,
  width: number,
  pageHeight?: number,
): number {
  const accent = template.accent.match(/[a-f\d]{2}/gi)!.map((part) => Number.parseInt(part, 16)) as [number, number, number];
  const font = documentFont(template.layout);
  const rows = [...data.rows, [data.totalLabel, data.totalValue] as [string, string], ...(data.footerRows ?? [])];
  const rowHeight = template.layout === "tally-classic" ? 5 : 6;
  const height = rows.length * rowHeight + 5;
  if (pageHeight && y + height > pageHeight - 22) {
    doc.addPage();
    y = 22;
  }

  if (template.layout !== "tally-classic") {
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.rect(x, y, width, height);
  }
  doc.setDrawColor(...accent);
  doc.setLineWidth(template.layout === "tally-classic" ? 0.8 : 0.5);
  doc.line(x, y, x + width, y);

  let cursor = y + 5;
  rows.forEach(([label, value], index) => {
    const isTotal = index === data.rows.length;
    const isFooter = index > data.rows.length;
    if (template.layout === "tally-classic" && (isTotal || isFooter)) {
      doc.setFillColor(isTotal ? 241 : 248, isTotal ? 245 : 250, isTotal ? 249 : 252);
      doc.rect(x, cursor - rowHeight + 1, width, rowHeight, "F");
    }
    if (index > 0) {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.15);
      doc.line(
        template.layout === "tally-classic" ? x : x + 2,
        cursor - rowHeight + 1,
        template.layout === "tally-classic" ? x + width : x + width - 2,
        cursor - rowHeight + 1,
      );
    }
    doc.setFont(font, isTotal || isFooter ? "bold" : "normal");
    doc.setFontSize(isTotal ? 9 : isFooter ? 8.5 : 8);
    doc.setTextColor(...(isTotal || isFooter ? accent : [55, 62, 70] as [number, number, number]));
    doc.text(doc.splitTextToSize(label, width * 0.55)[0], x + 3, cursor);
    doc.text(doc.splitTextToSize(value, width * 0.4)[0], x + width - 3, cursor, { align: "right" });
    cursor += rowHeight;
  });
  return y + height;
}
