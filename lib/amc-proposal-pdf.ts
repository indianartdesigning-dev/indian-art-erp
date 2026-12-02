import autoTable from "jspdf-autotable";
import { jsPDF } from "jspdf";
import { buildAmcProposalPages, AMC_PROPOSAL_FACTORY_ADDRESS } from "@/lib/amc-proposal-templates";
import type { CompanyProfile } from "@/lib/company-types";
import type { AmcProposal, ProposalBlock } from "@/lib/types/amc-proposal";

const maroon: [number, number, number] = [106, 19, 42];
const gold: [number, number, number] = [183, 137, 54];
const ink: [number, number, number] = [36, 36, 36];
const pageMargin = 15;
const bodyTop = 42;
const bodyBottom = 266;
let geistFontData: Promise<string> | null = null;

function getGeistFontData() {
  if (!geistFontData) {
    geistFontData = fetch("/fonts/Geist-Regular.ttf")
      .then(async (response) => {
        if (!response.ok) throw new Error("The PDF font could not be loaded.");
        const bytes = new Uint8Array(await response.arrayBuffer());
        const chunks: string[] = [];
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
        }
        return btoa(chunks.join(""));
      })
      .catch((error: unknown) => {
        geistFontData = null;
        throw error;
      });
  }
  return geistFontData;
}

function addBrandHeader(doc: jsPDF, company: CompanyProfile) {
  const width = doc.internal.pageSize.getWidth();
  doc.setFillColor(...maroon);
  doc.circle(15, 15, 7, "F");
  doc.setFillColor(...gold);
  doc.circle(24, 15, 4, "F");

  let logoOffset = 0;
  if (company.logo.startsWith("data:image/")) {
    try {
      const format = company.logo.startsWith("data:image/png") ? "PNG" : "JPEG";
      const image = doc.getImageProperties(company.logo);
      const logoWidth = Math.min(24, (image.width / image.height) * 15);
      doc.addImage(company.logo, format, 32, 7, logoWidth, 15, undefined, "FAST");
      logoOffset = logoWidth + 4;
    } catch (error) {
      console.warn("AMC proposal logo could not be added:", error);
    }
  }

  doc.setTextColor(...maroon);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.text(`${company.companyName || "INDIAN ART"} — An ISO 9001:2015 Certified Company`, 32 + logoOffset, 14, {
    maxWidth: width - 32 - logoOffset - pageMargin,
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...gold);
  doc.text("SINCE 1980", width - pageMargin, 11, { align: "right" });
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.5);
  doc.line(pageMargin, 25, width - pageMargin, 25);
}

function addWatermark(doc: jsPDF) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  doc.setTextColor(247, 241, 239);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(38);
  doc.text("INDIAN ART", width / 2, height / 2, { align: "center", angle: 35 });
}

function addFooter(doc: jsPDF, company: CompanyProfile, issuerAddress: string) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.4);
  doc.line(pageMargin, height - 27, width - pageMargin, height - 27);
  doc.setTextColor(...ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.text(`${company.mobile || "+91 7869751702"}  |  ${company.email || "indianart346@gmail.com"}`, pageMargin, height - 22);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.7);
  const branchLine = doc.splitTextToSize(`Branch Office: ${issuerAddress}`, width - pageMargin * 2);
  doc.text(branchLine, pageMargin, height - 17);
  doc.text(doc.splitTextToSize(`Factory address: ${AMC_PROPOSAL_FACTORY_ADDRESS}`, width - pageMargin * 2), pageMargin, height - 11);
}

function blockText(doc: jsPDF, block: ProposalBlock, y: number, pageNumber: number) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - pageMargin * 2;
  if (block.type === "title") {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...maroon);
    doc.setFontSize(pageNumber === 1 ? 12 : 11);
    const lines = doc.splitTextToSize(block.text, contentWidth);
    doc.text(lines, pageMargin, y);
    return y + lines.length * 5 + 2;
  }
  if (block.type === "section") {
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...maroon);
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(block.text, contentWidth);
    doc.text(lines, pageMargin, y);
    return y + lines.length * 4 + 1;
  }
  if (block.type === "paragraph") {
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...ink);
    doc.setFontSize(pageNumber === 3 ? 7.2 : 8.2);
    const lines = doc.splitTextToSize(block.text, contentWidth);
    doc.text(lines, pageMargin, y);
    return y + lines.length * (pageNumber === 3 ? 3.2 : 3.8) + 2;
  }
  if (block.type === "list") {
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...ink);
    doc.setFontSize(pageNumber === 3 ? 7.1 : 8);
    let cursor = y;
    block.items.forEach((item, index) => {
      const prefix = block.ordered ? `${index + 1}. ` : "- ";
      const lines = doc.splitTextToSize(`${prefix}${item}`, contentWidth - 2);
      doc.text(lines, pageMargin + 1, cursor);
      cursor += lines.length * (pageNumber === 3 ? 3.15 : 3.6) + 1;
    });
    return cursor + 1;
  }
  if (block.type === "table") {
    autoTable(doc, {
      startY: y,
      head: [block.headers],
      body: block.rows,
      margin: { left: pageMargin, right: pageMargin, bottom: 32 },
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: pageNumber === 2 ? 6.6 : 8,
        cellPadding: pageNumber === 2 ? 1.25 : 2,
        overflow: "linebreak",
        textColor: ink,
      },
      headStyles: { fillColor: maroon, textColor: [255, 255, 255], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [250, 248, 246] },
      columnStyles: block.headers.length === 4
        ? { 0: { cellWidth: 13 }, 1: { cellWidth: 112 }, 2: { cellWidth: 23 }, 3: { cellWidth: 32 } }
        : undefined,
      didParseCell: (data) => {
        if (block.headers[3] === "Proposed Rate (₹)" && data.section === "head" && data.column.index === 3) {
          data.cell.styles.font = "Geist";
          data.cell.styles.fontStyle = "normal";
        }
      },
      pageBreak: "avoid",
      rowPageBreak: "avoid",
    });
    const endY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
    return endY + 4;
  }

  doc.setTextColor(...ink);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  for (const line of block.lines) {
    doc.text(line, pageMargin, y);
    y += 5;
  }
  return y + 3;
}

export async function downloadAmcProposalPdf(proposal: AmcProposal, company: CompanyProfile) {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  if (proposal.templateId === "gsb") {
    doc.addFileToVFS("Geist-Regular.ttf", await getGeistFontData());
    doc.addFont("Geist-Regular.ttf", "Geist", "normal");
  }
  const pages = buildAmcProposalPages(proposal);
  const issuerAddress = proposal.values.issuerAddress;

  pages.forEach((page, pageIndex) => {
    if (pageIndex > 0) doc.addPage();
    addWatermark(doc);
    addBrandHeader(doc, company);
    let y = bodyTop;
    page.blocks.forEach((block) => {
      if (y > bodyBottom && block.type !== "signature") {
        console.warn(`AMC proposal page ${pageIndex + 1} content reached the footer area.`);
      }
      y = blockText(doc, block, y, pageIndex + 1);
    });
    addFooter(doc, company, issuerAddress);
  });

  const name = proposal.templateId === "gsb" ? "glow-sign-board-amc" : "digital-led-screen-amc";
  doc.save(`${name}-${proposal.values.bankName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`);
}
