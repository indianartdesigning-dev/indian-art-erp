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

export function sanitizeProductDescriptionHtml(value: string | null | undefined) {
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
          sanitized += `<${closing ? "/" : ""}${tagName}>`;
        }
      }
    } else {
      sanitized += escapeHtmlText(token);
    }
    cursor = tagEnd + 1;
  }

  return sanitized;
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
