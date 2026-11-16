"use client";

import type { SiteSurveyRecord } from "@/lib/types/site-survey";
import { surveyItemPdfFields, surveyPhotoDimensions } from "@/lib/site-survey-pdf-fields";

async function jpegDataUrl(blob: Blob): Promise<string> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("A survey photo could not be prepared for the certificate.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.84);
  } finally {
    bitmap.close();
  }
}

async function imageDataUrl(photoUrl: string): Promise<string> {
  const response = await fetch(photoUrl, {
    ...(photoUrl.startsWith("data:image/") ? {} : { credentials: "same-origin" as const, cache: "no-store" as const }),
  });
  if (!response.ok) throw new Error("A survey photo could not be loaded for the certificate.");
  return jpegDataUrl(await response.blob());
}

function fittedImageSize(imageWidth: number, imageHeight: number, maxWidth: number, maxHeight: number) {
  const scale = Math.min(maxWidth / imageWidth, maxHeight / imageHeight);
  return { width: imageWidth * scale, height: imageHeight * scale };
}

type SurveyorPhotoDataUrls = {
  aadhaarCardPhoto?: string;
  selfiePhoto?: string;
};

async function appendSignedCertificate(
  pdfData: ArrayBuffer,
  record: SiteSurveyRecord,
): Promise<Uint8Array<ArrayBuffer>> {
  if (!record.signedCertificate) return new Uint8Array(pdfData);
  const response = await fetch(new URL(record.signedCertificate.url, window.location.href), {
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("The signed certificate could not be loaded for export.");
  const certificateBytes = new Uint8Array(await response.arrayBuffer());
  const { PDFDocument, PageSizes } = await import("pdf-lib");
  const mergedPdf = await PDFDocument.load(pdfData);

  if (record.signedCertificate.contentType === "application/pdf") {
    const signedPdf = await PDFDocument.load(certificateBytes);
    const signedPages = await mergedPdf.copyPages(signedPdf, signedPdf.getPageIndices());
    signedPages.forEach((page) => mergedPdf.addPage(page));
  } else {
    const signedImageData = await jpegDataUrl(new Blob([certificateBytes]));
    const base64 = signedImageData.slice(signedImageData.indexOf(",") + 1);
    const signedImage = await mergedPdf.embedJpg(Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)));
    const page = mergedPdf.addPage(PageSizes.A4);
    const margin = 36;
    const scale = Math.min(
      (page.getWidth() - margin * 2) / signedImage.width,
      (page.getHeight() - margin * 2) / signedImage.height,
    );
    const width = signedImage.width * scale;
    const height = signedImage.height * scale;
    page.drawImage(signedImage, {
      x: (page.getWidth() - width) / 2,
      y: (page.getHeight() - height) / 2,
      width,
      height,
    });
  }

  return new Uint8Array(await mergedPdf.save());
}

export async function downloadSiteSurveyPdf(
  record: SiteSurveyRecord,
  photoDataUrls: string[] = [],
  surveyorPhotoDataUrls: SurveyorPhotoDataUrls = {},
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const margin = 15;
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  let y = margin;

  const ensureSpace = (amount: number) => {
    if (y + amount > height - margin) {
      doc.addPage();
      y = margin;
    }
  };
  const text = (value: string, bold = false, size = 9) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(value || "-", width - margin * 2);
    ensureSpace(lines.length * 4.5 + 2);
    doc.text(lines, margin, y);
    y += lines.length * 4.5 + 2;
  };
  const section = (title: string, fields: Array<[string, string]>) => {
    const visibleFields = fields.filter(([, value]) => value.trim());
    if (visibleFields.length === 0) return;
    ensureSpace(12);
    y += 2;
    doc.setFillColor(30, 41, 59);
    doc.roundedRect(margin, y - 4, width - margin * 2, 8, 1, 1, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(title, margin + 2, y + 1.5);
    doc.setTextColor(15, 23, 42);
    y += 8;
    visibleFields.forEach(([label, value]) => text(`${label}: ${value}`));
  };
  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("SITE SURVEY & MEASUREMENT CERTIFICATE", margin, y);
  y += 8;
  const clientAndBranch = [record.bankClientName, record.branchName].filter(Boolean).join(" - ");
  if (clientAndBranch) text(`${clientAndBranch}${record.branchCode ? ` (${record.branchCode})` : ""}`, true, 11);
  text(`Survey date: ${record.surveyDate} | Certificate ID: ${record.id}`, false, 8);
  text(`Generated: ${new Date().toLocaleString("en-IN")}`, false, 8);
  if (record.createdBy) text(`Survey recorded by: ${record.createdBy.name} (${record.createdBy.id})`, false, 8);

  section("1. Surveyor details", [
    ["Name", record.surveyor?.name ?? ""],
    ["Company / firm", record.surveyor?.companyName ?? ""],
    ["Address", record.surveyor?.address ?? ""],
    ["Contact number", record.surveyor?.contactNumber ?? ""],
  ]);
  const surveyorPhotos = [
    {
      label: "Aadhaar Card Photo",
      source: surveyorPhotoDataUrls.aadhaarCardPhoto || record.surveyor?.aadhaarCardPhoto?.url,
    },
    {
      label: "Selfie Photo",
      source: surveyorPhotoDataUrls.selfiePhoto || record.surveyor?.selfiePhoto?.url,
    },
  ].filter((photo): photo is { label: string; source: string } => Boolean(photo.source));
  if (surveyorPhotos.length > 0) {
    const gap = 6;
    const cardWidth = (width - margin * 2 - gap) / 2;
    const cardHeight = 58;
    ensureSpace(cardHeight + 8);
    for (const [index, photo] of surveyorPhotos.entries()) {
      const x = margin + index * (cardWidth + gap);
      const image = await imageDataUrl(photo.source);
      const properties = doc.getImageProperties(image);
      const frameY = y + 7;
      const padding = 3;
      const fitted = fittedImageSize(properties.width, properties.height, cardWidth - padding * 2, cardHeight - 14);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.text(photo.label, x, y + 4);
      doc.setDrawColor(148, 163, 184);
      doc.roundedRect(x, frameY, cardWidth, cardHeight - 7, 2, 2, "S");
      doc.addImage(
        image,
        "JPEG",
        x + (cardWidth - fitted.width) / 2,
        frameY + ((cardHeight - 7) - fitted.height) / 2,
        fitted.width,
        fitted.height,
      );
    }
    y += cardHeight + 3;
  }
  section("2. Branch and site details", [
    ["Bank / Client", record.bankClientName],
    ["Branch name", record.branchName],
    ["Branch code", record.branchCode],
    ["Latitude", record.location.latitude],
    ["Longitude", record.location.longitude],
    ["Location capture mode", record.location.latitude || record.location.longitude ? record.location.mode : ""],
    ["Site incharge", record.siteIncharge.name],
    ["Contact", record.siteIncharge.phone],
    ["Email", record.siteIncharge.email],
  ]);
  const categories = [
    ["3. GSB signboards", "gsb"],
    ["4. Branch branding", "branding"],
    ["5. Digital screens", "screen"],
  ] as const;
  for (const [title, category] of categories) {
    const items = (record.items ?? []).filter((item) => item.category === category);
    const surveyItems = items.flatMap((item, index) => surveyItemPdfFields(item, index));
    section(title, surveyItems);
  }

  if (record.photos.length > 0) {
    section("6. Site photos and field markings", record.photos.map((photo, index) => [
      `Photo ${index + 1}`,
      [photo.caption, photo.fileName, photo.latitude && photo.longitude ? `${photo.latitude}, ${photo.longitude}` : ""]
        .filter(Boolean)
        .join(" · ") || "Photo attached",
    ]));
    for (const [index, photo] of record.photos.entries()) {
      const source = photoDataUrls[index] || photo.url;
      if (!source) continue;
      const image = await imageDataUrl(source);
      const properties = doc.getImageProperties(image);
      const fitted = fittedImageSize(properties.width, properties.height, width - margin * 2, 75);
      text(photo.caption || photo.fileName || `Site photo ${index + 1}`, true, 8);
      ensureSpace(fitted.height + 12);
      doc.addImage(image, "JPEG", margin + (width - margin * 2 - fitted.width) / 2, y, fitted.width, fitted.height);
      y += fitted.height + 2;
      text(surveyPhotoDimensions(record, photo, properties.width, properties.height), false, 8);
    }
  }

  if (record.signedCertificate) {
    section("7. Signed and sealed certificate", [
      ["File", record.signedCertificate.fileName],
      ["Uploaded by / at", `${record.signedCertificate.uploadedBy} · ${new Date(record.signedCertificate.uploadedAt).toLocaleString("en-IN")}`],
      ["Attachment", "The signed document follows this survey certificate."],
    ]);
  }

  if (record.auditHistory?.length) {
    section("8. Survey audit trail", record.auditHistory.map((event) => [
      new Date(event.at).toLocaleString("en-IN"),
      `${event.actorName} (${event.actorId}) — ${event.action}${event.evidenceUrl ? " · Signed certificate copy archived" : ""}`,
    ]));
  }

  ensureSpace(26);
  y += 9;
  doc.setDrawColor(100, 116, 139);
  doc.line(margin, y, margin + 65, y);
  doc.line(width - margin - 65, y, width - margin, y);
  doc.setFontSize(8);
  doc.text("Site representative", margin, y + 5);
  doc.text("Surveyor", width - margin - 65, y + 5);
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text("This certificate records the site conditions, measurements, and field observations captured during the survey.", margin, y + 14);

  doc.setProperties({
    title: `Site Survey Certificate - ${record.branchName}`,
    subject: "Site Survey and Measurement Certificate",
    author: "Indian Art ERP",
  });
  const safeName = `${record.bankClientName}-${record.branchName}`.replace(/[^a-z0-9_-]+/gi, "_").replace(/^_+|_+$/g, "") || "site-survey";
  const pdfData = await appendSignedCertificate(doc.output("arraybuffer"), record);
  const downloadUrl = URL.createObjectURL(new Blob([pdfData], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = `${safeName}-site-survey-certificate.pdf`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
}
