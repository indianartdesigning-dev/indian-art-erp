import fs from "node:fs";
import path from "node:path";
import { PDFDocument, PageSizes } from "pdf-lib";
import { jsPDF } from "jspdf";
import sharp from "sharp";
import type { SiteSurveyRecord } from "@/lib/types/site-survey";
import { surveyItemPdfFields, surveyPhotoDimensions } from "@/lib/site-survey-pdf-fields";

const margin = 15;

export function createArchivedSiteSurveyPdf(record: SiteSurveyRecord, mediaDirectory: string): Buffer {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  let y = margin;

  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
  };
  const writeText = (value: string, bold = false, size = 9) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(value || "-", pageWidth - margin * 2) as string[];
    ensureSpace(lines.length * 4.5 + 2);
    doc.text(lines, margin, y);
    y += lines.length * 4.5 + 2;
  };
  const writeSection = (title: string, fields: Array<[string, string]>) => {
    const visibleFields = fields.filter(([, value]) => value.trim());
    if (visibleFields.length === 0) return;
    ensureSpace(13);
    y += 2;
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, y - 4, pageWidth - margin * 2, 8, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(title, margin + 2, y + 1.5);
    doc.setTextColor(15, 23, 42);
    y += 8;
    visibleFields.forEach(([label, value]) => writeText(`${label}: ${value}`));
  };

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("SITE SURVEY & MEASUREMENT CERTIFICATE", margin, y);
  y += 8;
  const clientAndBranch = [record.bankClientName, record.branchName].filter(Boolean).join(" - ");
  if (clientAndBranch) writeText(`${clientAndBranch}${record.branchCode ? ` (${record.branchCode})` : ""}`, true, 11);
  writeText(`Survey date: ${record.surveyDate} | Certificate ID: ${record.id}`, false, 8);
  writeText(`Generated: ${new Date().toLocaleString("en-IN")}`, false, 8);

  writeSection("1. Surveyor details", [
    ["Name", record.surveyor?.name ?? ""],
    ["Company / firm", record.surveyor?.companyName ?? ""],
    ["Address", record.surveyor?.address ?? ""],
    ["Contact number", record.surveyor?.contactNumber ?? ""],
  ]);
  const surveyorPhotos = [
    { label: "Aadhaar Card Photo", photo: record.surveyor?.aadhaarCardPhoto },
    { label: "Selfie Photo", photo: record.surveyor?.selfiePhoto },
  ].filter((entry): entry is {
    label: string;
    photo: NonNullable<typeof record.surveyor.aadhaarCardPhoto>;
  } => Boolean(entry.photo?.url));
  if (surveyorPhotos.length > 0) {
    const gap = 6;
    const cardWidth = (pageWidth - margin * 2 - gap) / 2;
    const cardHeight = 58;
    ensureSpace(cardHeight + 8);
    for (const [index, entry] of surveyorPhotos.entries()) {
      const fileName = path.basename(entry.photo.url);
      const photoPath = path.join(mediaDirectory, fileName);
      const imageType = entry.photo.contentType === "image/png" ? "PNG" : "JPEG";
      if (!fs.existsSync(photoPath)) throw new Error(`${entry.label} could not be loaded for the certificate.`);
      const imageData = `data:${entry.photo.contentType};base64,${fs.readFileSync(photoPath).toString("base64")}`;
      const properties = doc.getImageProperties(imageData);
      const x = margin + index * (cardWidth + gap);
      const frameY = y + 7;
      const padding = 3;
      const scale = Math.min((cardWidth - padding * 2) / properties.width, (cardHeight - 14) / properties.height);
      const imageWidth = properties.width * scale;
      const imageHeight = properties.height * scale;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.text(entry.label, x, y + 4);
      doc.setDrawColor(148, 163, 184);
      doc.roundedRect(x, frameY, cardWidth, cardHeight - 7, 2, 2, "S");
      doc.addImage(
        imageData,
        imageType,
        x + (cardWidth - imageWidth) / 2,
        frameY + ((cardHeight - 7) - imageHeight) / 2,
        imageWidth,
        imageHeight,
      );
    }
    y += cardHeight + 3;
  }
  writeSection("2. Branch and site details", [
    ["Bank / client", record.bankClientName],
    ["Branch name", record.branchName],
    ["Branch code", record.branchCode],
    ["Latitude", record.location?.latitude ?? ""],
    ["Longitude", record.location?.longitude ?? ""],
    ["Site incharge", record.siteIncharge?.name ?? ""],
    ["Site contact", record.siteIncharge?.phone ?? ""],
    ["Site email", record.siteIncharge?.email ?? ""],
  ]);

  const categories = [
    ["3. GSB signboards", "gsb"],
    ["4. Branch branding", "branding"],
    ["5. Digital screens", "screen"],
  ] as const;
  for (const [title, category] of categories) {
    const items = (record.items ?? []).filter((item) => item.category === category);
    writeSection(title, items.flatMap((item, index) => surveyItemPdfFields(item, index)));
  }

  if (record.photos.length > 0) {
    const photoFields: Array<[string, string]> = [];
    record.photos.forEach((photo, index) => {
      photoFields.push(
        [`Photo ${index + 1}`, photo.caption || photo.fileName || "Photo attached"],
        ["Captured", photo.capturedAt],
        ["GPS coordinates", [photo.latitude, photo.longitude].filter(Boolean).join(", ")],
      );
    });
    writeSection("6. Site photos and field observations", photoFields);
  }
  for (const photo of record.photos) {
    const fileName = photo.url ? path.basename(photo.url) : "";
    const photoPath = fileName ? path.join(mediaDirectory, fileName) : "";
    const imageType = photo.contentType === "image/png" ? "PNG" : photo.contentType === "image/jpeg" ? "JPEG" : "";
    if (!imageType || !photoPath || !fs.existsSync(photoPath)) continue;
    const imageData = `data:${photo.contentType};base64,${fs.readFileSync(photoPath).toString("base64")}`;
    const properties = doc.getImageProperties(imageData);
    const maxWidth = pageWidth - margin * 2;
    const maxHeight = 65;
    const scale = Math.min(maxWidth / properties.width, maxHeight / properties.height);
    const imageWidth = properties.width * scale;
    const imageHeight = properties.height * scale;
    ensureSpace(imageHeight + 17);
    writeText(photo.caption || photo.fileName || "Site photo", true, 8);
    doc.addImage(imageData, imageType, margin + (maxWidth - imageWidth) / 2, y, imageWidth, imageHeight);
    y += imageHeight + 2;
    writeText(surveyPhotoDimensions(record, photo, properties.width, properties.height), false, 8);
  }

  if (record.signedCertificate) {
    writeSection("7. Signed and sealed certificate", [
      ["File", record.signedCertificate.fileName],
      ["Uploaded by / at", `${record.signedCertificate.uploadedBy} · ${record.signedCertificate.uploadedAt}`],
      ["Attachment", "The signed document follows this survey certificate."],
    ]);
  }

  ensureSpace(38);
  y += 8;
  doc.setDrawColor(100, 116, 139);
  doc.line(margin, y, margin + 65, y);
  doc.line(pageWidth - margin - 65, y, pageWidth - margin, y);
  doc.setFontSize(8);
  doc.text("Site representative signature / date", margin, y + 5);
  doc.text("Surveyor signature / date", pageWidth - margin - 65, y + 5);
  y += 19;
  doc.line(margin, y, margin + 65, y);
  doc.line(pageWidth - margin - 65, y, pageWidth - margin, y);
  doc.text("Site seal", margin, y + 5);
  doc.text("Company seal", pageWidth - margin - 65, y + 5);

  doc.setProperties({
    title: `Site Survey Certificate - ${record.branchName}`,
    subject: "Archived Site Survey and Measurement Certificate",
    author: "Indian Art ERP",
  });
  return Buffer.from(doc.output("arraybuffer"));
}

export async function appendSignedCertificate(
  surveyPdf: Buffer,
  signedFilePath: string,
  contentType: NonNullable<SiteSurveyRecord["signedCertificate"]>["contentType"],
): Promise<Buffer> {
  const mergedPdf = await PDFDocument.load(surveyPdf);

  if (contentType === "application/pdf") {
    const signedPdf = await PDFDocument.load(fs.readFileSync(signedFilePath));
    const signedPages = await mergedPdf.copyPages(signedPdf, signedPdf.getPageIndices());
    signedPages.forEach((page) => mergedPdf.addPage(page));
  } else {
    const sourceBytes = fs.readFileSync(signedFilePath);
    const imageBytes = contentType === "image/webp"
      ? await sharp(sourceBytes).jpeg().toBuffer()
      : sourceBytes;
    const image = contentType === "image/png"
      ? await mergedPdf.embedPng(imageBytes)
      : await mergedPdf.embedJpg(imageBytes);
    const page = mergedPdf.addPage(PageSizes.A4);
    const imageMargin = 36;
    const scale = Math.min(
      (page.getWidth() - imageMargin * 2) / image.width,
      (page.getHeight() - imageMargin * 2) / image.height,
    );
    const width = image.width * scale;
    const height = image.height * scale;
    page.drawImage(image, {
      x: (page.getWidth() - width) / 2,
      y: (page.getHeight() - height) / 2,
      width,
      height,
    });
  }
  return Buffer.from(await mergedPdf.save());
}
