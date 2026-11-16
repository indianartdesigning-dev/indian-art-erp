"use client";

import type { ScreenInstallationRecord, InstallationMedia, InstallationMediaField } from "@/lib/types/installation";

const mediaLabels: Record<InstallationMediaField, string> = {
  dayViewPhoto: "Day View Photo",
  nightViewPhoto: "Night View Photo",
  wiringSmpsBoxPhoto: "Internal Wiring & SMPS Box Photo",
  signedHandoverCertificate: "Signed Handover Certificate",
};

async function imageDataUrl(media: InstallationMedia): Promise<string> {
  const response = await fetch(media.url, { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error(`${media.fileName} could not be loaded for the PDF.`);
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image preview could not be prepared for the PDF.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    bitmap.close();
  }
}

export async function downloadInstallationPdf(record: ScreenInstallationRecord): Promise<void> {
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
  const text = (value: string, bold = false, fontSize = 9) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(value || "—", width - margin * 2);
    ensureSpace(lines.length * 4.5 + 2);
    doc.text(lines, margin, y);
    y += lines.length * 4.5 + 2;
  };
  const section = (title: string, fields: Array<[string, string]>) => {
    ensureSpace(12);
    y += 2;
    doc.setFillColor(238, 242, 255);
    doc.roundedRect(margin, y - 4, width - margin * 2, 8, 1, 1, "F");
    doc.setTextColor(49, 46, 129);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.text(title, margin + 2, y + 1.5);
    doc.setTextColor(15, 23, 42);
    y += 8;
    for (const [label, value] of fields) text(`${label}: ${value || "—"}`);
  };

  doc.setTextColor(15, 23, 42);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("LED SCREEN INSTALLATION REPORT", margin, y);
  y += 8;
  text(`Screen ID: ${record.screenUniqueId}`, true, 11);
  text(`${record.bankClientName} · ${record.branchName}`, true, 10);
  text(`Generated: ${new Date().toLocaleString("en-IN")}`, false, 8);

  section("1. Site Identification", [
    ["Client / Bank", record.bankClientName], ["Branch", record.branchName],
    ["Exact Location", record.installationLocation], ["GPS Link", record.googleMapsLink],
    ["Contact Person", record.contactPersonName], ["Designation", record.contactPersonDesignation],
    ["Direct Mobile", record.contactPersonMobile],
  ]);
  section("2. Schedule & Field Assignment", [
    ["Scheduled Installation Date", record.scheduledDate ?? ""],
    ["Assigned Engineer / Technician", record.assignedEngineer ?? ""],
    ["Project Status", record.operationalStatus ?? "Planned"],
  ]);
  section("3. Display Hardware", [
    ["Screen Type", record.screenType], ["Pixel Pitch", record.pixelPitch],
    ["Dimensions (H × W)", `${record.dimensionsHeight} × ${record.dimensionsWidth}`],
    ["Cabinets", String(record.cabinetCount)], ["Total Modules", String(record.totalModulesCount)],
  ]);
  section("4. Power & Electrical", [
    ["SMPS Make / Model", record.smpsMakeModel], ["Total SMPS Count", String(record.totalSmpsCount)],
    ["Load Mapping", record.loadMappingDetails], ["Main AC MCB Rating", record.mainAcMcbRating],
    ["Earth-to-Neutral Voltage", record.earthNeutralVoltage],
  ]);
  section("5. Controller & Networking", [
    ["Sending Card / Cloud Player", record.sendingCardCloudPlayerModel],
    ["Receiving Cards Model / Count", `${record.receivingCardsModel} / ${record.receivingCardsCount}`],
    ["Cloud Terminal ID / IP Address", record.cloudTerminalIdIp],
    ["Connectivity", `${record.connectivityType} — ${record.connectivityDetails}`],
  ]);
  section("6. Structure & Access", [
    ["Service Access Type", record.serviceAccessType], ["Mounting Height", record.mountingHeight],
    ["Lock & Key Location", record.lockKeyLocation],
  ]);
  section("7. Batch & Spares", [
    ["LED Module Batch / Lot Number", record.ledModuleBatchLotNumber],
    ["On-Site Spares Summary", record.onSiteSparesSummary],
  ]);
  section("8. Media Vault", []);

  for (const field of Object.keys(mediaLabels) as InstallationMediaField[]) {
    const media = record[field];
    if (!media) {
      text(`${mediaLabels[field]}: Not uploaded`);
      continue;
    }
    text(`${mediaLabels[field]}: ${media.fileName}`, true);
    const mediaUrl = new URL(media.url, window.location.href).href;
    if (media.contentType.startsWith("image/")) {
      const dataUrl = await imageDataUrl(media);
      const imageWidth = width - margin * 2;
      const imageHeight = Math.min(72, imageWidth * 0.56);
      ensureSpace(imageHeight + 8);
      doc.addImage(dataUrl, "JPEG", margin, y, imageWidth, imageHeight);
      doc.link(margin, y, imageWidth, imageHeight, { url: mediaUrl });
      y += imageHeight + 5;
    } else {
      const linkLines = doc.splitTextToSize(mediaUrl, width - margin * 2);
      ensureSpace(linkLines.length * 4 + 3);
      doc.setTextColor(37, 99, 235);
      for (const line of linkLines) {
        doc.textWithLink(line, margin, y, { url: mediaUrl });
        y += 4;
      }
      doc.setTextColor(15, 23, 42);
      y += 1;
    }
  }

  doc.setProperties({
    title: `Installation Report - ${record.screenUniqueId}`,
    subject: "LED Screen Installation Technical Vault",
    author: "Indian Art ERP",
  });
  const safeName = record.screenUniqueId.replace(/[^a-z0-9_-]+/gi, "_") || "installation";
  doc.save(`${safeName}-installation-report.pdf`);
}
