const htmlEntities: Record<string, string> = {
  amp: "&",
  apos: "'",
  bull: "•",
  copy: "©",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: " ",
  ndash: "–",
  quot: "\"",
  rdquo: "”",
  reg: "®",
  rsquo: "’",
  trade: "™",
};

const allowedDescriptionTags = new Set([
  "p",
  "div",
  "br",
  "strong",
  "b",
  "i",
  "em",
  "u",
  "ul",
  "ol",
  "li",
  "span",
]);

function decodeHtmlEntities(value: string) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]+);/gi, (entity, reference: string) => {
    if (reference.startsWith("#x") || reference.startsWith("#X")) {
      const codePoint = Number.parseInt(reference.slice(2), 16);
      return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : entity;
    }
    if (reference.startsWith("#")) {
      const codePoint = Number.parseInt(reference.slice(1), 10);
      return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : entity;
    }
    return htmlEntities[reference.toLowerCase()] ?? entity;
  });
}

function escapeHtmlText(value: string) {
  return value
    .replace(/&(?!(?:#x[\da-f]+|#\d+|[a-z][a-z\d]+);)/gi, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function findTagEnd(value: string, start: number) {
  let quote = "";
  for (let index = start + 1; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === quote) quote = "";
    } else if (character === "\"" || character === "'") {
      quote = character;
    } else if (character === ">") {
      return index;
    }
  }
  return -1;
}

export function sanitizeProductDescriptionHtml(
  value: string | null | undefined,
  scaleFontSizes = false,
  preserveInlineFontSizes = true,
) {
  let html = value ?? "";
  for (let pass = 0; pass < 3; pass += 1) {
    const decoded = decodeHtmlEntities(html);
    if (decoded === html) break;
    html = decoded;
  }

  html = html
    .replace(/<(script|style|iframe|object|embed|svg|math|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  let sanitized = "";
  let cursor = 0;
  while (cursor < html.length) {
    const tagStart = html.indexOf("<", cursor);
    if (tagStart < 0) {
      sanitized += escapeHtmlText(html.slice(cursor));
      break;
    }
    if (tagStart > cursor) sanitized += escapeHtmlText(html.slice(cursor, tagStart));

    const tagEnd = findTagEnd(html, tagStart);
    if (tagEnd < 0) {
      sanitized += escapeHtmlText(html.slice(tagStart));
      break;
    }

    const token = html.slice(tagStart, tagEnd + 1);
    const match = token.match(/^<\s*(\/?)\s*([a-z][a-z\d:-]*)\b/i);
    if (match) {
      const tagName = match[2].toLowerCase();
      if (allowedDescriptionTags.has(tagName)) {
        const closing = Boolean(match[1]);
        if (tagName === "br") {
          if (!closing) sanitized += "<br>";
        } else {
          const styleAttribute = tagName === "span" && !closing
            ? token.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i)
            : null;
          const styleValue = styleAttribute?.[1] ?? styleAttribute?.[2] ?? styleAttribute?.[3] ?? "";
          const fontSizeMatch = styleValue.match(/(?:^|;)\s*font-size\s*:\s*(\d+(?:\.\d+)?)pt\s*(?:;|$)/i);
          const fontSize = Number(fontSizeMatch?.[1]);
          const safeFontSize = preserveInlineFontSizes && fontSizeMatch && Number.isFinite(fontSize)
            && fontSize >= 6.5 && fontSize <= 14 && Number.isInteger(fontSize * 2)
            ? scaleFontSizes
              ? ` style="--item-inline-font-size: ${fontSize}pt; font-size: calc(var(--item-inline-font-size) * var(--doc-scale, 1))"`
              : ` style="font-size: ${fontSize}pt"`
            : "";
          sanitized += `<${closing ? "/" : ""}${tagName}${safeFontSize}>`;
        }
      }
    } else {
      sanitized += escapeHtmlText(token);
    }
    cursor = tagEnd + 1;
  }

  return sanitized;
}

export function normalizeProductDescriptionFontSizes(value: string | null | undefined) {
  return sanitizeProductDescriptionHtml(value, false, false);
}

export function normalizeDocumentTermsFontSize(value: unknown) {
  if (value === undefined || value === null || value === "") return 8.5;
  const parsedSize = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsedSize)) return 8.5;
  return Math.min(12, Math.max(7, Math.round(parsedSize * 2) / 2));
}

export function itemDescriptionForDocument(
  itemDescription: string | undefined,
  productDescription: string | undefined,
  wasEdited = false
) {
  if (wasEdited) return itemDescription ?? "";
  return itemDescription?.trim() || productDescription || "";
}

export function renderProductDescriptionHtml(value: string | null | undefined, scaleFontSizes = false) {
  const source = value ?? "";
  const sanitized = sanitizeProductDescriptionHtml(source, scaleFontSizes);
  if (/<\s*\/?\s*[a-z][^>]*>/i.test(source)) {
    return sanitized.replace(/<p>\s*•\s*([\s\S]*?)<\/p>/gi, "<ul><li>$1</li></ul>");
  }

  const formatPlainLine = (line: string) => sanitizeProductDescriptionHtml(line, scaleFontSizes)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const lines = source.split(/\r\n?|\n/);
  const output: string[] = [];
  let bullets: string[] = [];
  const flushBullets = () => {
    if (bullets.length > 0) output.push(`<ul>${bullets.map((line) => `<li>${line}</li>`).join("")}</ul>`);
    bullets = [];
  };

  lines.forEach((line, index) => {
    const bullet = line.match(/^\s*•\s?(.*)$/);
    if (bullet) {
      bullets.push(formatPlainLine(bullet[1]));
      return;
    }
    flushBullets();
    output.push(formatPlainLine(line));
    if (index < lines.length - 1) output.push("<br>");
  });
  flushBullets();
  return sanitizeProductDescriptionHtml(output.join(""), scaleFontSizes);
}

export function cleanProductDescription(value: string | null | undefined) {
  let text = value ?? "";
  for (let pass = 0; pass < 3; pass += 1) {
    const decoded = decodeHtmlEntities(text);
    if (decoded === text) break;
    text = decoded;
  }

  return text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/(?:p|div|li|h[1-6]|blockquote|pre|ul|ol)\s*>/gi, "\n")
    .replace(/<(?:p|div|h[1-6]|blockquote|pre)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
