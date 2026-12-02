import type { jsPDF } from "jspdf";
import type { Cell } from "jspdf-autotable";
import { cleanProductDescription, sanitizeProductDescriptionHtml } from "@/lib/product-description";

type TextStyle = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
};

type RichRun = { text: string; style: TextStyle };
type RichLine = RichRun[];

const defaultStyle: TextStyle = {
  bold: false,
  italic: false,
  underline: false,
};

function richRuns(value: string): RichRun[] {
  if (!value.trim()) return [];
  const parser = new DOMParser();
  const document = parser.parseFromString(sanitizeProductDescriptionHtml(value), "text/html");
  const runs: RichRun[] = [];
  const add = (text: string, style: TextStyle) => {
    if (text) runs.push({ text, style });
  };
  const visit = (node: Node, inherited: TextStyle, inListItem = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      add(node.textContent ?? "", inherited);
      return;
    }
    if (!(node instanceof Element)) return;
    const tag = node.tagName.toLowerCase();
    const style: TextStyle = {
      bold: inherited.bold || tag === "b" || tag === "strong",
      italic: inherited.italic || tag === "i" || tag === "em",
      underline: inherited.underline || tag === "u",
    };
    if (tag === "p" || tag === "div" || tag === "li") {
      if (tag === "li") {
        if (runs.length && !runs.at(-1)?.text.endsWith("\n")) add("\n", inherited);
        const list = node.parentElement;
        const siblings = list ? [...list.children].filter((child) => child.tagName.toLowerCase() === "li") : [];
        const index = siblings.indexOf(node);
        const prefix = list?.tagName.toLowerCase() === "ol" ? `${index + 1}. ` : "• ";
        add(prefix, style);
        for (const child of [...node.childNodes]) visit(child, style, true);
      } else {
        if (!inListItem && runs.length && !runs.at(-1)?.text.endsWith("\n")) add("\n", inherited);
        for (const child of [...node.childNodes]) visit(child, style, inListItem);
      }
      if (!inListItem && !runs.at(-1)?.text.endsWith("\n")) add("\n", inherited);
      return;
    }
    if (tag === "br") {
      add("\n", inherited);
      return;
    }
    for (const child of [...node.childNodes]) visit(child, style, inListItem);
  };
  for (const child of [...document.body.childNodes]) visit(child, defaultStyle);
  while (runs.at(-1)?.text === "\n") runs.pop();
  return runs;
}

export function productDescriptionPlainText(value: string | undefined) {
  return cleanProductDescription(value);
}

export function productDescriptionCellText(name: string, description: string | undefined) {
  const text = productDescriptionPlainText(description);
  return text ? `${name}\n${text}` : name;
}

function setRunFont(doc: jsPDF, style: TextStyle) {
  const fontStyle = style.bold && style.italic ? "bolditalic" : style.bold ? "bold" : style.italic ? "italic" : "normal";
  doc.setFont("helvetica", fontStyle);
  doc.setFontSize(8);
}

export function productDescriptionMaxFontSize(_value: string | undefined) {
  void _value;
  return 8;
}

function wrappedLines(doc: jsPDF, runs: RichRun[], width: number) {
  const lines: RichLine[] = [[]];
  const pushText = (text: string, style: TextStyle) => {
    if (!text) return;
    const lastLine = lines[lines.length - 1];
    const previous = lastLine[lastLine.length - 1];
    if (previous && JSON.stringify(previous.style) === JSON.stringify(style)) previous.text += text;
    else lastLine.push({ text, style });
  };
  for (const run of runs) {
    for (const part of run.text.split(/(\n|\s+)/).filter(Boolean)) {
      if (part === "\n") {
        lines.push([]);
        continue;
      }
      setRunFont(doc, run.style);
      const current = lines[lines.length - 1];
      const currentWidth = current.reduce((sum, entry) => {
        setRunFont(doc, entry.style);
        return sum + doc.getTextWidth(entry.text);
      }, 0);
      setRunFont(doc, run.style);
      const partWidth = doc.getTextWidth(part);
      if (current.length && !/^\s+$/.test(part) && currentWidth + partWidth > width) lines.push([]);
      const targetLine = lines[lines.length - 1];
      if (!targetLine.length && /^\s+$/.test(part)) continue;
      if (doc.getTextWidth(part) > width) {
        const chunks: string[] = doc.splitTextToSize(part, width);
        chunks.forEach((chunk, index) => {
          if (index > 0) lines.push([]);
          pushText(chunk, run.style);
        });
        continue;
      }
      pushText(part, run.style);
    }
  }
  if (lines.at(-1)?.length === 0) lines.pop();
  return lines;
}

function drawRuns(doc: jsPDF, runs: RichRun[], x: number, y: number, width: number) {
  const lines = wrappedLines(doc, runs, width);
  let cursorY = y;
  for (const line of lines) {
    const lineHeight = Math.max(3.2, ...line.map(() => 8 * 0.42));
    let cursorX = x;
    for (const run of line) {
      setRunFont(doc, run.style);
      doc.setTextColor(45, 52, 60);
      doc.text(run.text, cursorX, cursorY);
      const runWidth = doc.getTextWidth(run.text);
      if (run.style.underline) {
        doc.setDrawColor(45, 52, 60);
        doc.setLineWidth(0.2);
        doc.line(cursorX, cursorY + 0.5, cursorX + runWidth, cursorY + 0.5);
      }
      cursorX += runWidth;
    }
    cursorY += lineHeight;
  }
  return cursorY;
}

export function drawProductDescriptionCell(
  doc: jsPDF,
  cell: Cell,
  name: string,
  description: string | undefined
) {
  const padding = cell.padding("horizontal");
  const x = cell.x + cell.padding("left");
  const width = Math.max(5, cell.width - padding);
  let y = cell.y + cell.padding("top") + 3;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(45, 52, 60);
  const nameLines = doc.splitTextToSize(name, width);
  doc.text(nameLines, x, y);
  y += nameLines.length * 4;
  const runs = richRuns(description ?? "");
  if (runs.length) drawRuns(doc, runs, x, y, width);
}
