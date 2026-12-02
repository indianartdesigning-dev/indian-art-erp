import autoTable from "jspdf-autotable";
import { jsPDF } from "jspdf";
import type { AmcDocument, AmcYearEntry, ScreenAmcRecord } from "@/lib/types/amc";

type PdfDocument = jsPDF & { lastAutoTable?: { finalY: number } };

const maroon: [number, number, number] = [106, 19, 42];
const gold: [number, number, number] = [183, 137, 54];
const ink: [number, number, number] = [36, 36, 36];
const yearKeys = ["year_2", "year_3", "year_4", "year_5"] as const;
const yearLabels = ["Year 2", "Year 3", "Year 4", "Year 5"] as const;

function money(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function dateLabel(value: string) {
  if (!value) return "—";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(date);
}

function currentYearStatus(year: AmcYearEntry) {
  if (year.status !== "Upcoming" || !year.due_date) return year.status;
  const due = new Date(`${year.due_date}T00:00:00.000Z`).getTime();
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return due <= today + 30 * 24 * 60 * 60 * 1000 ? "Due / Pending" : "Upcoming";
}

function hardwareSummary(record: ScreenAmcRecord) {
  return [
    record.controller_model_sn && `Controller: ${record.controller_model_sn}`,
    record.receiving_card_model_sn && `Receiving card: ${record.receiving_card_model_sn}`,
    (record.receiving_card_serials ?? []).length && `Card serials: ${record.receiving_card_serials?.join(", ")}`,
    record.smps_power_supply_details && `SMPS: ${record.smps_power_supply_details}`,
    record.smps_batch_no && `SMPS batch: ${record.smps_batch_no}`,
    record.led_module_batch_no && `LED batch: ${record.led_module_batch_no}`,
    record.module_lot_number && `Module lot: ${record.module_lot_number}`,
    record.on_site_spares_available && `On-site spares: ${record.on_site_spares_available}`,
    record.on_site_spares?.length && `Spare serials: ${record.on_site_spares.map((spare) => `${spare.part_name} ×${spare.quantity} ${spare.serial_or_batch_no}`).join(", ")}`,
  ].filter(Boolean).join("\n") || "—";
}

function pageChrome(doc: jsPDF, subtitle: string) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  doc.setFillColor(...maroon);
  doc.rect(0, 0, width, 20, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("INDIAN ART", 10, 8);
  doc.setFontSize(8);
  doc.text("LED Screen AMC & Warranty Register", 10, 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(subtitle, width - 10, 12, { align: "right", maxWidth: width * 0.55 });
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.5);
  doc.line(10, 22, width - 10, 22);
  doc.setTextColor(...ink);
  doc.setFontSize(6.5);
  doc.text("Indian Art · Screen AMC & Warranty Register", 10, height - 5);
  doc.text(`Page ${doc.getCurrentPageInfo().pageNumber}`, width - 10, height - 5, { align: "right" });
}

function tableStyles(doc: jsPDF, subtitle: string) {
  return {
    theme: "grid" as const,
    styles: {
      font: "helvetica",
      fontSize: 6,
      cellPadding: 1.4,
      overflow: "linebreak" as const,
      textColor: ink,
      valign: "top" as const,
    },
    headStyles: {
      fillColor: maroon,
      textColor: [255, 255, 255] as [number, number, number],
      fontStyle: "bold" as const,
    },
    alternateRowStyles: { fillColor: [250, 248, 246] as [number, number, number] },
    margin: { left: 10, right: 10, top: 28, bottom: 12 },
    didDrawPage: () => pageChrome(doc, subtitle),
  };
}

function renewalCell(year: AmcYearEntry) {
  return [
    `Due: ${dateLabel(year.due_date)}`,
    `Status: ${currentYearStatus(year)}`,
    year.manual_invoice_no ? `Invoice: ${year.manual_invoice_no}` : "",
    year.billed_date ? `Billed: ${dateLabel(year.billed_date)}` : "",
    year.billed_amount_base ? `Base: ${money(year.billed_amount_base)}` : "",
    year.billed_amount_with_gst ? `With GST: ${money(year.billed_amount_with_gst)}` : "",
    year.payment_received_date ? `Paid: ${dateLabel(year.payment_received_date)}` : "",
  ].filter(Boolean).join("\n");
}

function safeFileName(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "screen";
}

export function downloadAmcRegisterPdf(records: ScreenAmcRecord[]) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true }) as PdfDocument;
  const screenTotal = records.reduce((sum, record) => sum + record.screen_amount_without_gst, 0);
  const invoiceTotal = records.reduce((sum, record) => sum + record.original_invoice_amount, 0);
  const baseTotal = records.reduce((sum, record) => sum + record.amc_base_10_percent, 0);
  const amcTotal = records.reduce((sum, record) => sum + record.amc_total_with_gst, 0);
  const pendingCycles = records.reduce((sum, record) => sum + yearKeys.filter((key) => currentYearStatus(record[key]) === "Due / Pending").length, 0);

  pageChrome(doc, "Register Summary");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.text(`Screens: ${records.length}    Screen amount: ${money(screenTotal)}    Invoice amount: ${money(invoiceTotal)}    AMC base: ${money(baseTotal)}    AMC total (+18% GST): ${money(amcTotal)}    Due / pending cycles: ${pendingCycles}`, 10, 29, {
    maxWidth: doc.internal.pageSize.getWidth() - 20,
  });

  autoTable(doc, {
    ...tableStyles(doc, "Screen & Financial Summary"),
    startY: 34,
    head: [["Sr.", "Bank / Client", "Branch / Location", "Contact", "Sanction / Section / GeM", "Screen Amount", "Invoice Amount / Bill No.", "Warranty / Tenure", "AMC Base / Total", "Hardware / Controller Serial Info"]],
    body: records.map((record, index) => [
      String(index + 1),
      record.bank_name || "—",
      [record.branch_name, record.screen_location].filter(Boolean).join("\n") || "—",
      [record.contact_no, record.second_contact_no].filter(Boolean).join("\n") || "—",
      [`Sanction: ${dateLabel(record.sanction_date)}`, `Section / RO: ${record.bank_section_no || "—"}`, `GeM: ${record.sanction_gem_no || "—"}`].join("\n"),
      money(record.screen_amount_without_gst),
      [`Amount: ${money(record.original_invoice_amount)}`, `Bill: ${record.original_bill_no || "—"}`].join("\n"),
      [`Start: ${dateLabel(record.warranty_start_date)}`, `Tenure: ${record.amc_tenure || "—"}`].join("\n"),
      [`Base: ${money(record.amc_base_10_percent)}`, `Total: ${money(record.amc_total_with_gst)}`].join("\n"),
      hardwareSummary(record),
    ]),
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 24 },
      2: { cellWidth: 28 },
      3: { cellWidth: 20 },
      4: { cellWidth: 34 },
      5: { cellWidth: 20 },
      6: { cellWidth: 25 },
      7: { cellWidth: 23 },
      8: { cellWidth: 24 },
      9: { cellWidth: 71 },
    },
  });

  doc.addPage();
  pageChrome(doc, "Year 2–5 Renewal & Billing Timeline");
  autoTable(doc, {
    ...tableStyles(doc, "Year 2–5 Renewal & Billing Timeline"),
    startY: 28,
    head: [["Sr.", "Bank / Branch", ...yearLabels]],
    body: records.map((record, index) => [
      String(index + 1),
      `${record.bank_name || "—"}\n${record.branch_name || "—"}`,
      ...yearKeys.map((key) => renewalCell(record[key])),
    ]),
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 48 },
      2: { cellWidth: 54 },
      3: { cellWidth: 54 },
      4: { cellWidth: 54 },
      5: { cellWidth: 54 },
    },
  });

  doc.save(`LED-Screen-AMC-Register-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function downloadScreenAmcPdf(record: ScreenAmcRecord) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true }) as PdfDocument;
  pageChrome(doc, `${record.bank_name} · ${record.branch_name}`);

  autoTable(doc, {
    ...tableStyles(doc, "Screen Details"),
    startY: 28,
    head: [["Bank & Branch", "Contact", "Order & Sanction", "Screen & Invoice", "Warranty & AMC"]],
    body: [[
      [`Bank: ${record.bank_name || "—"}`, `Branch: ${record.branch_name || "—"}`, `Location: ${record.screen_location || "—"}`].join("\n"),
      [`Contact: ${record.contact_no || "—"}`, `Second: ${record.second_contact_no || "—"}`, `Email: ${record.email || "—"}`].join("\n"),
      [`Sanction: ${dateLabel(record.sanction_date)}`, `Section / RO: ${record.bank_section_no || "—"}`, `GeM: ${record.sanction_gem_no || "—"}`, `Bill: ${record.original_bill_no || "—"}`].join("\n"),
      [`Screen (no GST): ${money(record.screen_amount_without_gst)}`, `Invoice: ${money(record.original_invoice_amount)}`].join("\n"),
      [`Warranty start: ${dateLabel(record.warranty_start_date)}`, `Tenure: ${record.amc_tenure || "—"}`, `AMC base: ${money(record.amc_base_10_percent)}`, `AMC total (+18% GST): ${money(record.amc_total_with_gst)}`].join("\n"),
    ]],
    columnStyles: {
      0: { cellWidth: 55 },
      1: { cellWidth: 55 },
      2: { cellWidth: 60 },
      3: { cellWidth: 50 },
      4: { cellWidth: 57 },
    },
  });

  let startY = (doc as PdfDocument).lastAutoTable?.finalY ?? 45;
  autoTable(doc, {
    ...tableStyles(doc, "Renewal & Billing Timeline"),
    startY: startY + 5,
    head: [["Renewal", "Due Date", "Billing Status", "Invoice / Billed Date", "Billed Amount"]],
    body: yearKeys.map((key, index) => {
      const year = record[key];
      return [
        yearLabels[index],
        dateLabel(year.due_date),
        currentYearStatus(year),
        [year.manual_invoice_no ? `Invoice: ${year.manual_invoice_no}` : "", year.billed_date ? `Billed: ${dateLabel(year.billed_date)}` : ""].filter(Boolean).join("\n") || "—",
        [`Base: ${money(year.billed_amount_base)}`, `With GST: ${money(year.billed_amount_with_gst)}`].join("\n"),
      ];
    }),
    columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 40 }, 2: { cellWidth: 45 }, 3: { cellWidth: 75 }, 4: { cellWidth: 60 } },
  });

  startY = (doc as PdfDocument).lastAutoTable?.finalY ?? startY + 30;
  autoTable(doc, {
    ...tableStyles(doc, "Hardware & Serial Information"),
    startY: startY + 5,
    head: [["Hardware / Serial Information", "Value"]],
    body: [
      ["Pixel pitch / Access type", `${record.pixel_pitch_size || "—"} · ${record.access_type}`],
      ["Controller model / serial", record.controller_model_sn || "—"],
      ["Receiving card model / serial", record.receiving_card_model_sn || "—"],
      ["Receiving card serial numbers", record.receiving_card_serials?.join(", ") || "—"],
      ["SMPS / power supply", record.smps_power_supply_details || "—"],
      ["SMPS batch / LED module batch / module lot", [record.smps_batch_no, record.led_module_batch_no, record.module_lot_number].filter(Boolean).join(" · ") || "—"],
      ["On-site spares", record.on_site_spares_available || record.on_site_spares?.map((spare) => `${spare.part_name} ×${spare.quantity} (${spare.serial_or_batch_no || "no serial"})`).join(", ") || "—"],
    ],
    columnStyles: { 0: { cellWidth: 75 }, 1: { cellWidth: 202 } },
  });

  if (record.replacement_logs.length > 0) {
    startY = (doc as PdfDocument).lastAutoTable?.finalY ?? startY + 30;
    autoTable(doc, {
      ...tableStyles(doc, "Hardware Replacement History"),
      startY: startY + 5,
      head: [["Date", "Technician", "Part Replaced", "Old Serial No.", "New Serial No."]],
      body: record.replacement_logs.map((log) => [
        dateLabel(log.date),
        log.technician || "—",
        log.part_replaced || "—",
        log.old_sn || "—",
        log.new_sn || "—",
      ]),
      columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 45 }, 2: { cellWidth: 70 }, 3: { cellWidth: 66 }, 4: { cellWidth: 66 } },
    });
  }

  const documents: Array<[string, AmcDocument | undefined]> = [
    ["Original Work Order", record.work_order_file],
    ["GeM Sanction Copy", record.sanction_letter_file],
    ["Installation Report", record.installation_report_file],
  ];
  const attachedDocuments = documents.filter((entry): entry is [string, AmcDocument] => Boolean(entry[1]));
  if (attachedDocuments.length) {
    startY = (doc as PdfDocument).lastAutoTable?.finalY ?? startY + 30;
    autoTable(doc, {
      ...tableStyles(doc, "Attached Work Order Files"),
      startY: startY + 5,
      head: [["Attached Document", "File Name", "Uploaded"]],
      body: attachedDocuments.map(([title, file]) => [title, file.name, dateLabel(file.uploadedAt.slice(0, 10))]),
      columnStyles: { 0: { cellWidth: 65 }, 1: { cellWidth: 145 }, 2: { cellWidth: 67 } },
    });
  }

  doc.save(`LED-Screen-AMC-${safeFileName(record.bank_name)}-${safeFileName(record.branch_name)}.pdf`);
}
