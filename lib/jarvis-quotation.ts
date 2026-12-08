import { isQuotationTemplateId } from "@/lib/quotation-templates";
import { readExistingRecords } from "@/lib/accounting-store";
import { normalizeJarvisIntent, type JarvisContextSnapshot } from "@/lib/jarvis-context";
import { allocateDiscountAmounts, grossItemAmount, roundItemAmount } from "@/lib/item-calculations";
import type { JarvisActionPrerequisite } from "@/lib/types/jarvis";

type JsonRecord = Record<string, unknown>;

type QuotationProposal = {
  kind: "proposal";
  module: "Quotations";
  operation: "create";
  method: "POST";
  route: "/api/quotations";
  summary: string;
  affected: Record<string, unknown>;
  exactChanges: Record<string, unknown>;
  preActions: JarvisActionPrerequisite[];
  nextAction: string;
  warning?: string;
};

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function recordsFor(context: JarvisContextSnapshot, key: string): JsonRecord[] {
  if (key === "clients" || key === "products") {
    const fileName = key === "clients" ? "clients.json" : "products.json";
    return readExistingRecords<unknown>(fileName).filter(isRecord);
  }
  const dataset = context.records[key];
  return dataset?.records.filter(isRecord) ?? [];
}

function normalizeName(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

const invoiceDocumentPattern = /\b(?:bill|invoice|inv|invioce|invoce|invocie|billing)\b|बिल|इनवॉइस|चालान/iu;
const documentCreatePattern = /\b(?:create|add|new|make|prepare|generate|draft|issue|record|bana(?:o|iye|do)?|banaiye|banado|kar\s+do|kar\s+dijiye)\b|(?:^|\s)ad\s+(?:kare|karo|kar)\b|क्रिएट|बन(?:ाओ|ाइए|ा|ाएं)|तैयार/iu;

function documentWordTokens(value: string) {
  return normalizeJarvisIntent(value).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function fuzzyWordMatch(left: string, right: string) {
  if (left === right) return true;
  if (left.length < 4 || right.length < 4 || Math.abs(left.length - right.length) > 1) return false;
  let mismatches = 0;
  let leftIndex = 0;
  let rightIndex = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex += 1;
      rightIndex += 1;
    } else {
      mismatches += 1;
      if (mismatches > 1) return false;
      if (left.length > right.length) leftIndex += 1;
      else if (right.length > left.length) rightIndex += 1;
      else {
        leftIndex += 1;
        rightIndex += 1;
      }
    }
  }
  return mismatches + (left.length - leftIndex) + (right.length - rightIndex) <= 1;
}

function tokenMatchScore(text: string, candidate: string) {
  const textTokens = documentWordTokens(text);
  const candidateTokens = documentWordTokens(candidate);
  if (!candidateTokens.length) return 0;
  const matched = candidateTokens.filter((candidateToken) =>
    textTokens.some((textToken) => fuzzyWordMatch(textToken, candidateToken))
  ).length;
  return matched / candidateTokens.length;
}

export function isInvoiceCreateRequest(message: string) {
  const normalized = normalizedDocumentText(message);
  if (/\bpurchases?\s+bills?\b/iu.test(normalized) && !/\b(?:invoices?|inv)\b/iu.test(normalized)) return false;
  return invoiceDocumentPattern.test(normalized) && documentCreatePattern.test(normalized);
}

export function isQuotationCreateRequest(message: string) {
  if (isInvoiceCreateRequest(message)) return false;
  const normalized = normalizedDocumentText(message);
  return /\b(?:quotations?|quotes?|estimates?)\b|कोटेशन|क्वोटेशन/iu.test(normalized)
    && documentCreatePattern.test(normalized);
}

function normalizedDocumentText(message: string) {
  return normalizeJarvisIntent(message)
    .replace(/\bunite\b/giu, "unit")
    .replace(/\b(?:regioan|regiona)\b/g, "regional")
    .replace(/\b(?:bhoal|hbopal)\b/g, "bhopal")
    .replace(/\bglosign\b/g, "glow sign")
    .replace(/\b(quotation|quote|invoice)\s+इस\s+before\b/giu, "$1 is before")
    .replace(/\bquotation\s+बना(?:ओ|इए|ए|एं|दो|दीजिए)?\b/giu, "create quotation")
    .replace(/\bbill\s+बना(?:ओ|इए|ए|एं|दो|दीजिए)?\b/giu, "create bill")
    .replace(/\b(?:state\s+bank(?:\s+of\s+india)?|sbi)\b/giu, "State Bank of India")
    .replace(/\bhdfc(?:\s+bank)?\b/giu, "HDFC Bank")
    .replace(/\b(?:icici)(?:\s+bank)?\b/giu, "ICICI Bank")
    .replace(/\b(?:led\s+)?screen\b/giu, "LED Screen")
    .replace(/\bglow\s+sign(?:\s+board)?\b/giu, "Glow Sign Board")
    .replace(/(?<!sign\s)\bboard\b/giu, "Sign Board")
    .replace(/\bacrylic(?:\s+signage)?\b/giu, "Acrylic Signage")
    .replace(/\bsquare\s+(?:feet|foot|ft)\b/giu, "Sq.ft")
    .replace(/\bsquare\s+meters?\b/giu, "Sq.m")
    .replace(/\bsq\.?\s*feet\b/giu, "Sq.ft")
    .replace(/\bsq\.?\s*meters?\b/giu, "Sq.m")
    .replace(/\brunning\s+feet\b/giu, "Running Ft")
    .replace(/\b(?:red|rat)(?=\s*(?:(?:is|hai|hain|of|at|:|=|-)\s*)?(?:₹|rs\.?\s*|inr\s*|rupees?\s*)?\d)/giu, "rate")
    .replace(/(\d[\d,]*(?:\.\d+)?)\s+(?:red|rat)\b/giu, "$1 rate")
    .replace(/\b(?:is\s+)?before\s+(?=led\s+screen\b)/giu, " ");
}

export function requestsCreateIfMissing(message: string, entity: "client" | "product") {
  const names = entity === "product" ? "(?:product|item|उत्पाद)" : "(?:client|customer|ग्राहक|क्लाइंट)";
  const missing = "(?:if\\s+(?:it\\s+)?(?:is\\s+)?missing|if\\s+not\\s+found|if\\s+it\\s+does(?:n't| not)\\s+exist|agar.{0,20}(?:nahi|missing)|(?:अगर|यदि).{0,30}(?:नहीं|मौजूद|उपलब्ध))";
  return new RegExp(`(?:${names}).{0,50}${missing}|${missing}.{0,50}(?:${names})`, "iu").test(message);
}

function parseAreaAndRate(message: string) {
  const dimensions = message.match(/(\d+(?:\.\d+)?)\s*(ft|feet|foot|m|meters?|metres?|cm|in|inches?)?\s*(?:[x×*]|by)\s*(\d+(?:\.\d+)?)\s*(ft|feet|foot|m|meters?|metres?|cm|in|inches?)?/i);
  const areaUnitPattern = "(?:sq\\.?\\s*(?:f|ft|feet|foot|m|meters?|metres?|inch(?:es)?)|sqft|sqm|sqinch|square\\s*(?:feet|foot|ft|meters?|metres?|inch(?:es)?))";
  const areaUnitMatch = new RegExp(areaUnitPattern, "i").exec(message);
  const areaQuantity = new RegExp(`([\\d,]+(?:\\.\\d+)?)\\s*${areaUnitPattern}`, "i").exec(message);
  const rate = spokenRate(message);
  if ((!dimensions && !areaQuantity) || (!areaUnitMatch && !dimensions) || rate === null) return null;

  const rateUnit = areaUnitMatch && /(?:sq\.?\s*inch(?:es)?|sqinch|square\s*inches?)/i.test(areaUnitMatch[0])
    ? "Sq.inch"
    : areaUnitMatch && /(?:sq\.?\s*(?:m|meters?|metres?)|sqm|square\s*(?:meters?|metres?))/i.test(areaUnitMatch[0])
      ? "Sq.m"
      : "Sq.ft";
  const rateValue = rate;
  if (!Number.isFinite(rateValue) || rateValue < 0) return null;
  const roundedRate = Math.round((rateValue + Number.EPSILON) * 100) / 100;
  if (!dimensions) {
    const area = Number(areaQuantity?.[1].replace(/,/g, ""));
    if (!Number.isFinite(area) || area <= 0) return null;
    return {
      dimensionLabel: `${area} ${rateUnit}`,
      area: Math.round((area + Number.EPSILON) * 100) / 100,
      rate: roundedRate,
      unit: rateUnit,
      subtotal: Math.round((area * roundedRate + Number.EPSILON) * 100) / 100,
      kind: "area" as const,
    };
  }

  const firstValue = Number(dimensions[1]);
  const secondValue = Number(dimensions[3]);
  if (![firstValue, secondValue].every(Number.isFinite) || firstValue <= 0 || secondValue <= 0) {
    return null;
  }

  const firstUnit = dimensions[2] || dimensions[4];
  const secondUnit = dimensions[4] || dimensions[2];
  const defaultUnit = rateUnit === "Sq.ft" ? "ft" : rateUnit === "Sq.inch" ? "in" : "m";
  const unitToMeters = (unit: string | undefined) => {
    if (!unit) return defaultUnit === "ft" ? 0.3048 : 1;
    if (/^(?:m|meter|meters|metre|metres)$/i.test(unit)) return 1;
    if (/^cm$/i.test(unit)) return 0.01;
    if (/^(?:in|inch|inches)$/i.test(unit)) return 0.0254;
    return 0.3048;
  };
  const areaSquareMeters = firstValue * unitToMeters(firstUnit) * secondValue * unitToMeters(secondUnit);
  const area = rateUnit === "Sq.ft"
    ? areaSquareMeters / 0.09290304
    : rateUnit === "Sq.inch" ? areaSquareMeters / (0.0254 * 0.0254) : areaSquareMeters;
  const roundedArea = Math.round((area + Number.EPSILON) * 100) / 100;
  const subtotal = Math.round((roundedArea * roundedRate + Number.EPSILON) * 100) / 100;
  const firstDimensionUnit = firstUnit || secondUnit || defaultUnit;
  const secondDimensionUnit = secondUnit || firstUnit || defaultUnit;
  const unitLabel = (unit: string) => /^(?:m|meter|meters|metre|metres)$/i.test(unit)
    ? "m"
    : /^(?:cm)$/i.test(unit)
      ? "cm"
      : /^(?:in|inch|inches)$/i.test(unit)
        ? "in"
        : "ft";
  const dimensionLabel = `${firstValue} ${unitLabel(firstDimensionUnit)} × ${secondValue} ${unitLabel(secondDimensionUnit)}`;
  return {
    width: firstValue,
    height: secondValue,
    dimensionStart: dimensions.index ?? 0,
    dimensionLabel,
    area: roundedArea,
    rate: roundedRate,
    unit: rateUnit,
    subtotal,
    kind: "area" as const,
  };
}

function mentionedClient(message: string, clients: JsonRecord[]) {
  const matches = clients.flatMap((client) => {
    if (client.active === false) return [];
    const mainNames = [client.name, client.companyName]
      .filter((value): value is string => typeof value === "string" && value.trim().length > 0);
    const candidates = [...mainNames, ...mainNames.flatMap((name) =>
      [client.city, client.branch]
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((location) => `${name} ${location}`)
    )];
    const ranked = candidates.map((alias) => {
      const score = tokenMatchScore(message, alias);
      const isDirect = normalizeName(message).includes(normalizeName(alias));
      return { alias, score: isDirect ? 1.1 + normalizeName(alias).length / 10000 : score };
    }).sort((left, right) => right.score - left.score);
    const best = ranked[0];
    return best && best.score >= 0.6
      ? [{ client, alias: best.alias, score: best.score }]
      : [];
  }).sort((left, right) => right.score - left.score);
  if (!matches.length || (matches[1] && Math.abs(matches[0].score - matches[1].score) < 0.0001
    && String(matches[0].client.id) !== String(matches[1].client.id))) return null;
  return matches[0];
}

function guessedClientName(message: string) {
  const match = message.match(/\b(?:for|client|customer)\s+(?:the\s+)?(?:client\s+)?["']?(.+?)["']?(?=\s*[\(:,;]|$|\s+(?:with|at|size|rate)\b)/i);
  return match?.[1]?.trim().replace(/[.,;:]+$/, "") || "";
}

function displayProductName(value: string) {
  const clean = value.replace(/\s+/g, " ").replace(/^[\s"'`.,;:()-]+|[\s"'`.,;:()-]+$/g, "");
  if (!clean || clean.length > 100 || /\b(?:qty|quantity|rate|per|peace|pieces?|pcs?|pc|nos|units?|invoice|bill|bana|create|make|hai|hain|wala)\b/i.test(clean)) {
    return "";
  }
  if (/^certicate$/i.test(clean)) return "Certificate";
  if (clean === clean.toLocaleLowerCase()) {
    return clean.replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());
  }
  return clean;
}

function explicitlyNamedProduct(message: string) {
  const match = message.match(/\b(?:product|item)\s*(?:name\s*)?(?:(?:is|called|named)\s+|[:=-]\s*)?["']?(.+?)["']?(?=\s*[,;)]|\s+(?:(?:size|dimension|rate|at|with|gst|tax|qty|quantity|mobile|phone|regional office|branch|hai|hain|wala)\b|\d[\d,]*(?:\.\d+)?\s*(?:qty|quantity|pieces?|peace|pcs?|pc|nos|units?)\b)|$)/i);
  const name = match?.[1]?.replace(/^(?:like|such as)\s+/i, "") ?? "";
  return /^(?:if|when|missing|not found|not available|create|add|make)\b/i.test(name) ? "" : displayProductName(name);
}

function productBeforeQuantity(message: string, clientAlias: string) {
  const quantity = /\b\d[\d,]*(?:\.\d+)?\s*(?:qty|quantity|pieces?|pcs?|nos|units?|sq\.?\s*ft|sqft|sq\.?\s*m|sqm)\b/i.exec(message);
  if (!quantity || quantity.index === undefined) return "";
  let candidate = message.slice(0, quantity.index);
  if (clientAlias) {
    const aliasIndex = candidate.toLocaleLowerCase().indexOf(clientAlias.toLocaleLowerCase());
    if (aliasIndex >= 0) candidate = candidate.slice(aliasIndex + clientAlias.length);
  }
  candidate = candidate
    .replace(/\b(?:(?:regional|zonal)\s+office|branch|site)\b(?:\s+(?:in|at))?\s+[\p{L}-]+/giu, " ")
    .replace(/\b(?:bill|invoice|billing|quotation|quote|estimate|create|make|prepare|generate|draft|issue|bana|banao|banaiye|do|please|kindly|for|client|customer|product|item|ka|ke|ki|hai|hain|h|me|mein|diya|di|the|a|an|rate|price|rupees?|rs|sq\.?\s*(?:ft|feet|foot|m|meters?|metres?)|sqft|sqm|feet|foot|running)\b/giu, " ")
    .replace(/\d[\d,]*(?:\.\d+)?/gu, " ")
    .replace(/^[\s,:(—-]+|[\s,:(—-]+$/g, "");
  return displayProductName(candidate);
}

function productBeforeSize(message: string, clientAlias: string) {
  const sizeCue = /\b(?:size|dimension|dimensions)\b/iu.exec(message);
  if (!sizeCue || sizeCue.index === undefined) return "";
  let candidate = message.slice(0, sizeCue.index);
  if (clientAlias) {
    const clientPattern = clientAlias.split(/\s+/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[\\s-]*");
    candidate = candidate.replace(new RegExp(clientPattern, "iu"), " ");
  }
  candidate = candidate
    .replace(/\b(?:(?:regional|zonal)\s+office|branch|site)\b(?:\s+(?:in|at))?\s+[\p{L}-]+/giu, " ")
    .replace(/\b(?:quotation|quote|estimate|create|add|new|make|prepare|generate|draft|issue|bana(?:o|iye|do)?|do|please|kindly|client|customer|ka|ki|ke|for)\b/giu, " ")
    .replace(/^[\s,:(—-]+|[\s,:(—-]+$/g, "");
  const productName = displayProductName(candidate);
  return /^(?:regional office|branch|office|bhopal)$/i.test(productName) ? "" : productName;
}

function guessedProductName(message: string, clientAlias: string, modelItemName?: string) {
  const modelName = modelItemName ? displayProductName(modelItemName) : "";
  if (modelName) return modelName;
  const explicitName = explicitlyNamedProduct(message);
  if (explicitName) return explicitName.replace(/^(?:like|such as)\s+/i, "").trim();

  const parentheticals = [...message.matchAll(/\(([^)]*)\)/g)].reverse();
  for (const match of parentheticals) {
    const parenthetical = match[1];
    if (/\b(?:regional|branch|site)\s+(?:office|branch)?\b/i.test(parenthetical)) continue;
    const productClause = parenthetical.split(/[;,|]/).map((clause) => clause.trim()).find((clause) => (
      clause && !/^(?:rate|size|dimension|gst|tax|regional office|branch|office|bhopal)\b/i.test(clause)
    ));
    if (productClause) {
      const cleanName = displayProductName(productClause
        .replace(/^(?:product|item|with|using)\s+(?:(?:named|called)\s+)?/i, "")
        .replace(/\s+if\s+(?:it\s+)?(?:is\s+)?(?:missing|not\s+found).*$/i, "")
        .trim());
      if (cleanName) return cleanName;
    }
  }

  const beforeQuantity = productBeforeQuantity(message, clientAlias);
  if (beforeQuantity) return beforeQuantity;

  const beforeSize = productBeforeSize(message, clientAlias);
  if (beforeSize) return beforeSize;

  const clientIndex = message.toLocaleLowerCase().indexOf(clientAlias.toLocaleLowerCase());
  if (clientIndex >= 0) {
    const tail = message.slice(clientIndex + clientAlias.length).replace(/^[\s,:(—-]+/, "");
    const candidate = tail
      .replace(/\b(?:(?:regional|zonal)\s+office|branch|site)\b(?:\s+(?:in|at))?\s+[\p{L}-]+/giu, " ")
      .split(/[;,)]|\b(?:rate|size|dimension|gst|if\s+missing|if\s+not\s+found)\b/i)[0]
      .replace(/^(?:for|quotation|quote|product|item|with|using)\s*(?:for|:)?\s*/i, "")
      .replace(/\b(?:ka|ki|ke|hai|hain)\b/giu, " ")
      .replace(/\b(?:at|with|and)\s*$/i, "")
      .trim();
    const cleanName = displayProductName(candidate);
    if (cleanName) return cleanName;
  }
  return "";
}

function branchDetails(message: string) {
  const normalized = normalizedDocumentText(message);
  const parenthetical = [...normalized.matchAll(/\(([^)]*)\)/g)].reverse()
    .map((match) => match[1])
    .find((value) => /\b(?:(?:regional|zonal)\s+office|branch|site)\b/i.test(value));
  const locationText = (parenthetical || normalized).replace(/[;,|]/g, " ");
  const forwardMatch = locationText.match(/\b((?:regional|zonal)\s+office|branch|site)\s+(?:(?:in|at)\s+)?([\p{L}][\p{L}-]*)/iu);
  const reverseMatch = locationText.match(/\b([\p{L}][\p{L}-]*)\s+((?:regional|zonal)\s+office|branch|site)\b/iu);
  const shipToMatch = locationText.match(/\bship\s+to\s+(?:(?:in|at)\s+)?([\p{L}][\p{L}-]*)/iu);
  const branchLabel = forwardMatch?.[1] || reverseMatch?.[2] || (shipToMatch ? "Ship To" : "");
  const requestedCity = forwardMatch?.[2] || reverseMatch?.[1] || shipToMatch?.[1] || "";
  const city = /^(?:ka|ke|ki|hai|hain|wala|wale|wali)$/iu.test(requestedCity) ? "" : requestedCity;
  if (!branchLabel) return null;
  const titleCase = (value: string) => value.replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());
  const formattedLabel = titleCase(branchLabel);
  const formattedCity = titleCase(city);
  const branch = [formattedLabel, formattedCity].filter(Boolean).join(", ");
  return { branch, name: formattedLabel, city: formattedCity, billingAddress: "" };
}

function mentionedProduct(products: JsonRecord[], productName: string) {
  const candidates = products
    .filter((product) => product.active !== false && typeof product.name === "string")
    .map((product) => {
      const name = String(product.name);
      const description = String(product.description ?? "");
      const exactName = normalizeName(name) === normalizeName(productName);
      const describedMatch = description
        && normalizeName(description).includes(normalizeName(productName));
      const score = Math.max(
        tokenMatchScore(productName, name),
        tokenMatchScore(productName, description),
      );
      return {
        product,
        score: exactName
          ? 1.1 + normalizeName(name).length / 10000
          : describedMatch ? 0.9 + normalizeName(productName).length / 10000 : score,
      };
    })
    .filter((entry) => entry.score >= 0.6)
    .sort((left, right) => right.score - left.score);
  if (candidates[1] && Math.abs(candidates[0].score - candidates[1].score) < 0.0001
    && String(candidates[0].product.id) !== String(candidates[1].product.id)) return null;
  return candidates[0]?.product ?? null;
}

function normalizeProductUnit(value: string) {
  const normalized = normalizeName(value);
  if (/^(?:sqft|squarefeet|sqfoot|squarefoot)$/.test(normalized)) return "sqft";
  if (/^(?:sqm|squaremeters?|squaremetres?)$/.test(normalized)) return "sqm";
  if (/^(?:sqinch|squareinch|squareinches)$/.test(normalized)) return "sqinch";
  if (/^(?:inch|inches|in)$/.test(normalized)) return "inch";
  if (normalized === "mm") return "mm";
  if (/^(?:no|nos|pieces?|peace|pcs?|pc|unit|units?)$/.test(normalized)) return "nos";
  if (/^(?:runningft|runningfeet|rft)$/.test(normalized)) return "runningft";
  if (normalized === "job") return "job";
  if (normalized === "service") return "service";
  if (/^(?:ls|lumpsum)$/.test(normalized)) return "ls";
  return normalized;
}

function isCountUnit(value: string) {
  return /^(?:no|nos|pieces?|peace|pcs?|pc|unit|units?|job|service|ls)$/i.test(value.trim());
}

function spokenUnit(message: string) {
  const normalized = normalizedDocumentText(message);
  const units: Array<[RegExp, string]> = [
    [/\b(?:sq\.?\s*inch(?:es)?|sqinch|square\s+inches?)\b/iu, "Sq.inch"],
    [/\b(?:sq\.?\s*(?:f|ft|feet|foot)|sqft|square\s+feet|square\s+foot)\b/iu, "Sq.ft"],
    [/\b(?:sq\.?\s*(?:m|meters?|metres?)|sqm|square\s+meters?|square\s+metres?)\b/iu, "Sq.m"],
    [/\b(?:running\s*(?:ft|feet)|rft)\b/iu, "Running Ft"],
    [/\b(?:lump\s+sum|ls)\b/iu, "LS"],
    [/\bjob\b/iu, "Job"],
    [/\bservice\b/iu, "Service"],
    [/\b(?:inch(?:es)?|in)\b/iu, "Inch"],
    [/\bmm\b/iu, "mm"],
    [/\b(?:nos?|pieces?|peace|pcs?|pc|units?)\b/iu, "Nos"],
  ];
  return units.find(([pattern]) => pattern.test(normalized))?.[1] ?? "Nos";
}

function canonicalDocumentUnit(value: string) {
  const normalized = normalizedDocumentText(value);
  return /\b(?:sq\.?\s*(?:inch(?:es)?|ft|feet|foot|m|meters?|metres?)|sqinch|sqft|sqm|square\s*(?:inches?|feet|foot|meters?|metres?)|running\s*(?:ft|feet)|rft|lump\s+sum|ls|job|service|inch(?:es)?|in|mm|nos?|pieces?|peace|pcs?|pc|units?)\b/iu.test(normalized)
    ? spokenUnit(normalized)
    : "";
}

function todayInIndia() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function money(value: number) {
  return `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function parseQuantityAndRate(message: string) {
  const quantityMatch = message.match(/\b(?:qty|quantity)\b\s*(?:(?:is|hai|hain|:|=|-)\s*)?([\d,]+(?:\.\d+)?)/i)
    ?? message.match(/\b([\d,]+(?:\.\d+)?)\s*(?:qty|quantity|pieces?|peace|pcs?|nos?|units?|job|service|ls|sq\.?\s*inch(?:es)?|inch(?:es)?|mm|running\s*(?:ft|feet))\b/i);
  const rate = spokenRate(message);
  if (!quantityMatch || rate === null) return null;
  const quantity = Number(quantityMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(rate) || rate < 0) return null;
  const roundedQuantity = Math.round((quantity + Number.EPSILON) * 100) / 100;
  const roundedRate = Math.round((rate + Number.EPSILON) * 100) / 100;
  const subtotal = Math.round((roundedQuantity * roundedRate + Number.EPSILON) * 100) / 100;
  const unit = spokenUnit(message);
  return {
    dimensionLabel: `${roundedQuantity} ${unit}`,
    area: roundedQuantity,
    quantity: roundedQuantity,
    quantityStart: quantityMatch.index ?? 0,
    rate: roundedRate,
    unit,
    subtotal,
    kind: "quantity" as const,
  };
}

type ParsedDocumentCalculation = {
  quantity: number;
  area: number;
  rate: number;
  unit: string;
  label: string;
  dimensionLabel: string;
  subtotal: number;
  kind: "quantity" | "area";
};

type ParsedDocumentItem = {
  productName: string;
  isPlaceholder: boolean;
  calculation: ParsedDocumentCalculation;
};

function documentItemName(prefix: string, clientAlias: string) {
  let candidate = prefix;
  const itemIntroductions = [...candidate.matchAll(/\b(?:jisme|including|items?\s+like|such\s+as)\b/giu)];
  const lastIntroduction = itemIntroductions[itemIntroductions.length - 1];
  if (lastIntroduction?.index !== undefined) {
    candidate = candidate.slice(lastIntroduction.index + lastIntroduction[0].length);
  }
  if (clientAlias) {
    const clientPattern = clientAlias.split(/\s+/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[\\s-]*");
    candidate = candidate.replace(new RegExp(clientPattern, "iu"), " ");
  }
  candidate = normalizedDocumentText(candidate)
    .replace(/\b(?:regional\s+office|branch)\b(?:\s+(?:in|at))?\s+[\p{L}-]+/giu, " ")
    .replace(/\b(?:quotation|quote|estimate|invoice|bill|billing|create|add|make|prepare|generate|draft|issue|schedule|book|arrange|bana(?:o|iye|do)?|banado|do|karo|kar|client|customer|product|item|ka|ki|ke|hai|hain|size|dimensions?|qty|quantity|nos|pieces?|peace|pcs?|pc|units?|sq\.?\s*ft|sqft|jisme|and|then)\b/giu, " ")
    .replace(/\d[\d,]*(?:\.\d+)?/gu, " ")
    .replace(/^[\s,:(—-]+|[\s,:(—-]+$/gu, "");
  return displayProductName(candidate);
}

function parsePricedDocumentItems(message: string, clientAlias: string): ParsedDocumentItem[] | null {
  const areaUnit = "(?:sq\\.?\\s*(?:f|ft|feet|foot|m|meters?|metres?)|sqft|sqm|square\\s*(?:feet|foot|ft|meters?|metres?))";
  const countUnit = "(?:pieces?|peace|pcs?|pc|nos?|units?|each|job|service|ls|sq\\.?\\s*inch(?:es)?|inch(?:es)?|mm|running\\s*(?:ft|feet))";
  const number = "([\\d,]+(?:\\.\\d+)?)";
  const rateKeyword = "(?:sales\\s+rate|rate|red|rat|price|cost)";
  const currency = "(?:₹|rs\\.?|inr|rupees?)";
  const ratePattern = new RegExp(
    `\\b${rateKeyword}\\b\\s*(?:(?:is|hai|hain|of|at|to|:|=|-)\\s*)?${currency}?\\s*${number}(?:\\s*(?:(?:\\/|per)\\s*)?(${areaUnit}|${countUnit}))?`
      + `|${currency}\\s*${number}(?:\\s*(?:(?:\\/|per)\\s*)?(${areaUnit}|${countUnit}))?`
      + `|${number}\\s*(?:\\/|per)\\s*(${areaUnit}|${countUnit})`,
    "giu",
  );
  const prices: Array<{ index: number; end: number; value: number; unit: string }> = [];
  let priceMatch: RegExpExecArray | null;
  while ((priceMatch = ratePattern.exec(message)) !== null) {
    const rawValue = priceMatch[1] ?? priceMatch[3] ?? priceMatch[5];
    const rawUnit = priceMatch[2] ?? priceMatch[4] ?? priceMatch[6] ?? "";
    const value = Number(rawValue?.replace(/,/g, ""));
    if (Number.isFinite(value) && value >= 0) {
      prices.push({ index: priceMatch.index, end: ratePattern.lastIndex, value, unit: rawUnit });
    }
  }
  if (prices.length < 2) return null;

  const parsed: ParsedDocumentItem[] = [];
  let regionStart = 0;
  for (const price of prices) {
    const region = message.slice(regionStart, price.end);
    const isAreaRate = /sq|square/i.test(price.unit);
    if (isAreaRate) {
      const calculation = parseAreaAndRate(region);
      if (calculation) {
        const productName = documentItemName(
          message.slice(regionStart, regionStart + (calculation.dimensionStart ?? 0)),
          clientAlias,
        );
        parsed.push({
          productName,
          isPlaceholder: !productName,
          calculation: {
            quantity: calculation.area,
            area: calculation.area,
            rate: calculation.rate,
            unit: calculation.unit,
            label: calculation.dimensionLabel,
            dimensionLabel: calculation.dimensionLabel,
            subtotal: calculation.subtotal,
            kind: "area",
          },
        });
      }
    } else {
      const calculation = parseQuantityAndRate(region);
      if (calculation) {
        const productName = documentItemName(
          message.slice(regionStart, regionStart + calculation.quantityStart),
          clientAlias,
        );
        parsed.push({
          productName,
          isPlaceholder: !productName,
          calculation: {
            quantity: calculation.quantity,
            area: calculation.area,
            rate: calculation.rate,
            unit: calculation.unit,
            label: calculation.dimensionLabel,
            dimensionLabel: calculation.dimensionLabel,
            subtotal: calculation.subtotal,
            kind: "quantity",
          },
        });
      }
    }
    regionStart = price.end;
  }
  if (parsed.length < 2) return null;
  return parsed.map((item, index) => ({
    ...item,
    isPlaceholder: !item.productName,
    productName: item.productName || `General Item ${index + 1}`,
  }));
}

export type JarvisConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

function assistantAskedFor(
  assistantMessage: string,
  field: "mobile" | "product" | "client" | "branch" | "quantity" | "rate" | "size" | "unit" | "gst",
) {
  const fieldPattern = {
    mobile: /mobile|phone|contact|मोबाइल|फोन|संपर्क/i,
    product: /product|item|which\s+(?:product|item)|kaunsa?\s+(?:product|item)|kaunsi\s+(?:product|item)|(?:product|item)\s+(?:kaunsa|kaunsi)|कौन(?:सा|सी)?\s*(?:product|item|उत्पाद|वस्तु)|उत्पाद|वस्तु/i,
    client: /(?:client|customer|ग्राहक|क्लाइंट)(?:'s)?\s+(?:name|naam|नाम)|(?:client|customer|क्लाइंट)\s+(?:का|की)\s+(?:name|naam|नाम)|(?:name|naam|नाम)\s+(?:of|for|का|की)?\s*(?:the\s+)?(?:client|customer|ग्राहक|क्लाइंट)|which\s+(?:client|customer)|kaunsa?\s+(?:client|customer)|kaunsi\s+(?:client|customer)|(?:client|customer)\s+(?:kaunsa|kaunsi)|कौन(?:सा|सी)?\s*(?:client|customer|ग्राहक|क्लाइंट)/i,
    branch: /branch|regional office|city|location|शाखा|क्षेत्रीय कार्यालय|शहर|कौन(?:सी|सा)?\s+शाखा/i,
    quantity: /quantity|qty|number of (?:pieces|items|units)|कितनी|कितने|कितना|मात्रा/i,
    rate: /rate|price|per (?:piece|unit|sq\.?\s*ft)|दर|दाम|कीमत|रेट/i,
    size: /size|dimension|width|height|आकार|लंबाई|चौड़ाई/i,
    unit: /unit|unite|इकाई|यूनिट/i,
    gst: /gst|tax|जीएसटी|टैक्स/i,
  }[field];
  const requestPattern = /[?¿]|\b(?:which|what|please|provide|send|share|tell|enter|need|required|missing|kripya|bataye|batao|bheje|dijiye|chahiye|kaunsa|kaunsi)\b|बताइए|बताओ|दीजिए|चाहिए|भेजें/i;
  return fieldPattern.test(assistantMessage) && requestPattern.test(assistantMessage);
}

export function relevantDocumentConversation(
  currentMessage: string,
  turns: JarvisConversationTurn[],
): JarvisConversationTurn[] {
  if (isInvoiceCreateRequest(currentMessage) || isQuotationCreateRequest(currentMessage)) return [];
  let assistantIndex = -1;
  for (let index = turns.length - 1; index >= 0; index -= 1) {
    if (turns[index].role === "assistant") {
      assistantIndex = index;
      break;
    }
  }
  if (assistantIndex < 0) return [];
  const assistantMessage = turns[assistantIndex].content;
  const asksForDocumentDetail = (["mobile", "product", "client", "branch", "quantity", "rate", "size", "unit", "gst"] as const)
    .some((field) => assistantAskedFor(assistantMessage, field));
  if (!asksForDocumentDetail) return [];

  let requestIndex = -1;
  for (let index = assistantIndex - 1; index >= 0; index -= 1) {
    if (turns[index].role === "user"
      && (isInvoiceCreateRequest(turns[index].content) || isQuotationCreateRequest(turns[index].content))) {
      requestIndex = index;
      break;
    }
  }
  if (requestIndex < 0 || requestIndex >= assistantIndex) return [];
  return turns.slice(requestIndex, assistantIndex + 1);
}

export function calculatedQuotationProposal(
  message: string,
  context: JarvisContextSnapshot,
  modelResult?: JsonRecord,
  recentTurns: JarvisConversationTurn[] = [],
): QuotationProposal | null {
  if (isInvoiceCreateRequest(message)) return null;
  const activeTurns = relevantDocumentConversation(message, recentTurns);
  const priorUserMessages = activeTurns
    .filter((turn) => turn.role === "user")
    .map((turn) => turn.content);
  const latestAssistantMessage = [...activeTurns].reverse()
    .find((turn) => turn.role === "assistant")?.content ?? "";
  const replyValue = message.trim();
  const isShortReply = replyValue.length > 0 && replyValue.length <= 120 && !/[\r\n]/.test(replyValue);
  const mobileFollowUp = assistantAskedFor(latestAssistantMessage, "mobile")
    && /^\+?\d[\d\s-]{8,14}\d$/.test(replyValue);
  const productFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "product")
    ? replyValue.replace(/^["']|["']$/g, "")
    : "";
  const clientFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "client")
    ? replyValue.replace(/^["']|["']$/g, "")
    : "";
  const branchFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "branch")
    ? replyValue
    : "";
  const quantityFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "quantity")
    && /^\d+(?:\.\d+)?(?:\s*(?:pieces?|pcs?|pc|nos?|units?|job|service|ls))?$/iu.test(replyValue);
  const rateFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "rate")
    && /^(?:₹|rs\.?\s*|inr\s*)?[\d,]+(?:\.\d+)?(?:\s*%?)$/iu.test(replyValue);
  const unitFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "unit")
    ? canonicalDocumentUnit(replyValue)
    : "";
  const sizeFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "size")
    && /^\d+(?:\.\d+)?(?:\s*(?:sq\.?\s*ft|sqft))?$/iu.test(replyValue)
    ? `${replyValue} Sq.ft`
    : "";
  const gstFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "gst")
    && /^\d+(?:\.\d+)?\s*%?$/u.test(replyValue);
  const inferredDetails = [
    mobileFollowUp ? `mobile ${replyValue}` : "",
    productFollowUp ? `product ${productFollowUp}` : "",
    clientFollowUp ? `client ${clientFollowUp}` : "",
    branchFollowUp
      ? /\b(?:branch|regional office)\b/i.test(branchFollowUp)
        ? branchFollowUp
        : `regional office ${branchFollowUp}`
      : "",
    quantityFollowUp ? `quantity ${replyValue}` : "",
    rateFollowUp ? `rate ${replyValue}` : "",
    unitFollowUp ? `unit ${unitFollowUp}` : "",
    sizeFollowUp,
    gstFollowUp ? `gst ${replyValue}` : "",
  ].filter(Boolean);
  const extractionText = normalizedDocumentText([...priorUserMessages, ...inferredDetails, message].join("\n"));
  const followUpIncludesQuoteDetails = parseAreaAndRate(message) !== null
    || /\d+(?:\.\d+)?\s*(?:ft|feet|foot|m|meters?|metres?|cm|in|inches?)?\s*(?:[x×*]|by)\s*\d+(?:\.\d+)?/i.test(message)
    || /(?:₹|rs\.?\s*)?[\d,]+(?:\.\d+)?\s*(?:\/|per)\s*(?:sq\.?\s*(?:ft|feet|foot|m|meters?|metres?)|sqft|sqm|square\s*(?:feet|foot|ft|meters?|metres?))/i.test(message)
    || /\b(?:product|item|branch|regional\s+office|mobile|phone|gst|tax)\b|जीएसटी|कर/iu.test(message)
    || (["quantity", "rate", "size", "unit", "gst"] as const).some((field) => assistantAskedFor(latestAssistantMessage, field))
    || inferredDetails.length > 0;
  if (!isQuotationCreateRequest(message)
    && !(priorUserMessages.some(isQuotationCreateRequest) && followUpIncludesQuoteDetails)) return null;
  const calculation = parseAreaAndRate(message) ?? parseAreaAndRate(extractionText)
    ?? parseQuantityAndRate(extractionText);
  if (!calculation) return null;

  const clients = recordsFor(context, "clients");
  const clientMatch = mentionedClient(message, clients) ?? mentionedClient(extractionText, clients);
  if (clientMatch && (!Number.isInteger(Number(clientMatch.client.id)) || Number(clientMatch.client.id) <= 0)) return null;
  const createClientIfMissing = requestsCreateIfMissing(extractionText, "client");
  const requestedClientName = clientMatch?.alias || clientFollowUp || guessedClientName(message) || guessedClientName(extractionText);
  const mobile = extractionText.match(/(?:mobile|phone|contact)\s*(?:number|no\.?)?\s*[:=-]?\s*([+]?\d[\d\s-]{8,14}\d)/i)?.[1]?.replace(/[\s-]/g, "") ?? "";
  if (!clientMatch && (!createClientIfMissing || !requestedClientName || mobile.replace(/\D/g, "").length < 10)) return null;

  const modelItems = isRecord(modelResult?.exactChanges) && Array.isArray(modelResult.exactChanges.items)
    ? modelResult.exactChanges.items
    : [];
  const modelItemName = productFollowUp || (isRecord(modelItems[0]) && typeof modelItems[0].productName === "string"
    ? modelItems[0].productName
    : undefined);
  const products = recordsFor(context, "products");
  const parsedItems = parsePricedDocumentItems(extractionText, clientMatch?.alias || requestedClientName);
  const guessedProduct = guessedProductName(extractionText, clientMatch?.alias || requestedClientName, modelItemName);
  const mentionedProductRecord = guessedProduct ? mentionedProduct(products, guessedProduct) : null;
  const requestedProductName = String(mentionedProductRecord?.name ?? guessedProduct);
  const itemInputs = parsedItems ?? [{
    productName: requestedProductName || "General Item",
    isPlaceholder: !requestedProductName,
    calculation: {
      quantity: calculation.area,
      area: calculation.area,
      rate: calculation.rate,
      unit: calculation.unit,
      label: calculation.dimensionLabel,
      dimensionLabel: calculation.dimensionLabel,
      subtotal: calculation.subtotal,
      kind: calculation.kind,
    },
  }];
  if (itemInputs.some((item) => /^(?:regional office|branch|office|bhopal)$/i.test(item.productName))) return null;
  const companies = recordsFor(context, "companies");
  const preferredCompanyId = Number(context.quotationDefaults?.defaultCompanyId);
  const company = companies.find((entry) => (
    entry.active !== false && (Number(entry.id) === preferredCompanyId || entry.isDefaultQuotationCompany === true)
  )) ?? companies.find((entry) => entry.active !== false);
  if (!company || !Number(company.id)) return null;

  const explicitGst = extractionText.match(/(?:\b(?:gst|tax)\s*(?:rate|at|of)?\s*|(?:जीएसटी|टैक्स|कर)\s*)(\d+(?:\.\d+)?)\s*%?/iu);
  const explicitGstRate = explicitGst ? Number(explicitGst[1]) : null;
  if (explicitGstRate !== null && (!Number.isFinite(explicitGstRate) || explicitGstRate < 0 || explicitGstRate > 100)) return null;
  const explicitDiscount = message.match(/\bdiscount\s*(?:of|at|:)?\s*(\d+(?:\.\d+)?)\s*%|(\d+(?:\.\d+)?)\s*%\s*discount\b/i);
  const discountPercent = explicitDiscount ? Number(explicitDiscount[1] ?? explicitDiscount[2]) : 0;
  if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) return null;
  const lineItems = itemInputs.map((item) => {
    const product = item.isPlaceholder ? null : mentionedProduct(products, item.productName);
    if (product && normalizeProductUnit(String(product.unit ?? "")) !== normalizeProductUnit(item.calculation.unit)
      && !(isCountUnit(String(product.unit ?? "")) && isCountUnit(item.calculation.unit))) return null;
    const gstRate = explicitGstRate
      ?? (product && Number.isFinite(Number(product.gst ?? product.gstRate)) ? Number(product.gst ?? product.gstRate) : 18);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) return null;
    return { ...item, product, gstRate };
  });
  if (lineItems.some((item) => !item)) return null;
  const resolvedLineItems = lineItems.filter((item): item is NonNullable<typeof item> => item !== null);

  const client = clientMatch?.client;
  const clientName = String(client?.name || client?.companyName || requestedClientName);
  const clientCompanyName = String(client?.companyName || client?.name || requestedClientName);
  const requestedBranch = branchDetails(message) ?? branchDetails(extractionText);
  const branchIsDifferentCity = Boolean(
    requestedBranch?.city
      && typeof client?.city === "string"
      && normalizeName(requestedBranch.city) !== normalizeName(client.city),
  );
  const branch = requestedBranch?.branch || (typeof client?.branch === "string" ? client.branch : "");
  const quotationClientName = clientName;
  const preActions: JarvisActionPrerequisite[] = [];
  if (!clientMatch && createClientIfMissing) {
    preActions.push({
      entity: "client",
      summary: `Create client ${clientName}`,
      exactChanges: {
        name: clientName,
        companyName: clientCompanyName,
        mobile,
        clientType: "Corporate",
        active: true,
        paymentTerms: "Immediate",
      },
      binding: { target: "clientId" },
    });
  }

  resolvedLineItems.forEach((item, index) => {
    if (item.product || item.isPlaceholder) return;
    preActions.push({
      entity: "product",
      summary: `Create product ${item.productName}`,
      exactChanges: {
        name: item.productName,
        category: /sign|board|banner|hoarding|display/i.test(item.productName) ? "Signage" : "General",
        unit: item.calculation.unit,
        description: item.productName,
        salesRate: item.calculation.rate,
        gst: item.gstRate,
        active: true,
      },
      binding: { target: "itemProductId", itemIndex: index },
    });
  });

  const companyState = String(company.state ?? "").trim().toLocaleLowerCase();
  const branchState = /^(?:bhopal|indore)$/i.test(requestedBranch?.city ?? "") ? "Madhya Pradesh" : "";
  const quotationState = String(client?.state ?? "");
  const clientState = (branchState || quotationState).trim().toLocaleLowerCase();
  const taxMode = companyState && clientState && companyState !== clientState ? "interstate" : "local";
  const grossAmounts = resolvedLineItems.map((item) => grossItemAmount(item.calculation.quantity, item.calculation.rate));
  const subtotal = roundItemAmount(grossAmounts.reduce((sum, amount) => sum + amount, 0));
  const discountAmounts = allocateDiscountAmounts(grossAmounts, discountPercent);
  const discountAmount = roundItemAmount(discountAmounts.reduce((sum, amount) => sum + amount, 0));
  const taxableAmounts = resolvedLineItems.map((item, index) => roundItemAmount(grossAmounts[index] - discountAmounts[index]));
  const taxableAmount = roundItemAmount(taxableAmounts.reduce((sum, amount) => sum + amount, 0));
  const tax = roundItemAmount(resolvedLineItems.reduce((sum, item, index) => (
    sum + roundItemAmount(taxableAmounts[index] * item.gstRate / 100)
  ), 0));
  const grandTotal = roundItemAmount(taxableAmount + tax);
  const templateId = isQuotationTemplateId(context.quotationDefaults?.defaultTemplateId)
    ? context.quotationDefaults.defaultTemplateId
    : "classic";
  const quotationDate = todayInIndia();
  const clientId = Number(client?.id) || null;
  const discountSummary = discountPercent > 0 ? `; discount ${discountPercent}% (${money(discountAmount)})` : "";
  const itemSummaries = resolvedLineItems.map((item, index) => {
    const itemCalculation = item.calculation.kind === "quantity"
      ? `${item.calculation.quantity} ${item.calculation.unit} × ${money(item.calculation.rate)}/${item.calculation.unit} = ${money(item.calculation.subtotal)}`
      : `${item.calculation.dimensionLabel} = ${item.calculation.area} ${item.calculation.unit}, ${money(item.calculation.rate)}/${item.calculation.unit} = ${money(item.calculation.subtotal)}`;
    const itemTax = roundItemAmount(taxableAmounts[index] * item.gstRate / 100);
    return `${index + 1}. ${item.productName} — ${itemCalculation} (GST ${item.gstRate}%: ${money(itemTax)})`;
  }).join("; ");
  const summary = `Quotation for ${quotationClientName}: ${itemSummaries}; subtotal ${money(subtotal)}${discountSummary}; GST ${money(tax)}, total ${money(grandTotal)}.`;
  const warnings: string[] = [];
  if (!explicitGst && resolvedLineItems.some((item) => !item.product)) {
    warnings.push("GST was not specified. The 18% ERP default is used for any item without a product tax rate; verify tax before approving.");
  }
  if (branchIsDifferentCity) {
    warnings.push("The linked client record is for a different city. This draft uses the requested branch and omits the other branch's contact and GSTIN; confirm any branch-specific details before sending.");
  }
  const warning = warnings.length ? warnings.join(" ") : undefined;

  return {
    kind: "proposal",
    module: "Quotations",
    operation: "create",
    method: "POST",
    route: "/api/quotations",
    summary,
    affected: {
      client: clientName,
      branch: branch || String(client?.city ?? ""),
      company: String(company.companyName ?? ""),
      product: resolvedLineItems.map((item) => item.productName).join(", "),
    },
    exactChanges: {
      companyId: Number(company.id),
      templateId,
      quotationDate,
      validUntil: "",
      clientId,
      clientName: quotationClientName,
      companyName: clientCompanyName,
      contactPerson: String(client?.contactPerson ?? ""),
      mobile: String(client?.mobile ?? ""),
      email: String(client?.email ?? ""),
      billingAddress: String(client?.billingAddress ?? ""),
      city: String(client?.city ?? ""),
      state: quotationState,
      pincode: String(client?.pincode ?? ""),
      gstin: String(client?.gstin ?? ""),
      shipToSameAsBillTo: !requestedBranch,
      shipTo: requestedBranch ? {
        name: `${clientCompanyName} - ${requestedBranch.name}`,
        companyName: clientCompanyName,
        contactPerson: "",
        mobile: "",
        email: "",
        address: requestedBranch.name,
        city: requestedBranch.city,
        state: branchState || quotationState,
        pincode: "",
        gstin: "",
      } : undefined,
      items: resolvedLineItems.map((item, index) => ({
        id: index + 1,
        productId: Number(item.product?.id) || null,
        productName: String(item.product?.name ?? item.productName),
        productDescription: String(item.product?.description ?? item.productName),
        hsn: String(item.product?.hsn ?? item.product?.hsnCode ?? ""),
        size: item.calculation.dimensionLabel,
        unit: String(item.product?.unit ?? item.calculation.unit),
        quantity: item.calculation.quantity,
        rate: item.calculation.rate,
        gstRate: Number(item.product?.gst ?? item.product?.gstRate ?? item.gstRate),
      })),
      discountPercent,
      taxMode,
      description: resolvedLineItems.map((item) => `${item.productName} - ${item.calculation.dimensionLabel}`).join("; "),
      notes: "",
      terms: String(company.termsAndConditions ?? ""),
      status: "Draft",
    },
    preActions,
    nextAction: preActions.length
      ? "On approval, resolve or create the missing record, then save this quotation as a draft."
      : "On approval, save this quotation as a draft.",
    warning,
  };
}

function parseInvoiceQuantityAndRate(message: string) {
  const area = parseAreaAndRate(message);
  if (area) {
    return {
      quantity: area.area,
      rate: area.rate,
      unit: area.unit,
      label: area.dimensionLabel,
      subtotal: area.subtotal,
    };
  }

  const quantityMatch = message.match(/\b(?:qty|quantity)\b\s*(?:(?:is|hai|hain|:|=|-)\s*)?([\d,]+(?:\.\d+)?)/i)
    ?? message.match(/\b([\d,]+(?:\.\d+)?)\s*(?:qty|quantity|pieces?|peace|pcs?|pc|nos?|units?|job|service|ls|sq\.?\s*inch(?:es)?|inch(?:es)?|mm|running\s*(?:ft|feet))\b/i);
  const rate = spokenRate(message);
  if (!quantityMatch || rate === null) return null;

  const quantity = Number(quantityMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(rate) || rate < 0) return null;
  const unit = spokenUnit(message);
  const roundedQuantity = Math.round((quantity + Number.EPSILON) * 100) / 100;
  const roundedRate = Math.round((rate + Number.EPSILON) * 100) / 100;
  const subtotal = Math.round((roundedQuantity * roundedRate + Number.EPSILON) * 100) / 100;
  return {
    quantity: roundedQuantity,
    rate: roundedRate,
    unit,
    label: `${roundedQuantity} ${unit}`,
    subtotal,
  };
}

export function calculatedInvoiceProposal(
  message: string,
  context: JarvisContextSnapshot,
  modelResult?: JsonRecord,
  recentTurns: JarvisConversationTurn[] = [],
) {
  const activeTurns = relevantDocumentConversation(message, recentTurns);
  const priorUserMessages = activeTurns
    .filter((turn) => turn.role === "user")
    .map((turn) => turn.content);
  if (!isInvoiceCreateRequest(message)
    && !priorUserMessages.some(isInvoiceCreateRequest)) return null;

  const latestAssistantMessage = [...activeTurns].reverse()
    .find((turn) => turn.role === "assistant")?.content ?? "";
  const replyValue = message.trim();
  const isShortReply = replyValue.length > 0 && replyValue.length <= 120 && !/[\r\n]/.test(replyValue);
  const branchFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "branch")
    ? /\b(?:branch|regional office|zonal office)\b/i.test(replyValue) ? replyValue : `regional office ${replyValue}`
    : "";
  const unitFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "unit")
    ? canonicalDocumentUnit(replyValue)
    : "";
  const sizeFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "size")
    && /^\d+(?:\.\d+)?(?:\s*(?:sq\.?\s*ft|sqft))?$/iu.test(replyValue)
    ? `${replyValue} Sq.ft`
    : "";
  const inferredDetails = [
    isShortReply && assistantAskedFor(latestAssistantMessage, "client")
      ? `client ${replyValue}`
      : "",
    isShortReply && assistantAskedFor(latestAssistantMessage, "product")
      ? `product ${replyValue}`
      : "",
    branchFollowUp,
    isShortReply && assistantAskedFor(latestAssistantMessage, "quantity")
      && /^\d+(?:\.\d+)?(?:\s*(?:pieces?|pcs?|pc|nos?|units?|job|service|ls))?$/iu.test(replyValue)
      ? `quantity ${replyValue}`
      : "",
    isShortReply && assistantAskedFor(latestAssistantMessage, "rate")
      && /^(?:₹|rs\.?\s*|inr\s*)?[\d,]+(?:\.\d+)?(?:\s*%?)$/iu.test(replyValue)
      ? `rate ${replyValue}`
      : "",
    unitFollowUp ? `unit ${unitFollowUp}` : "",
    sizeFollowUp,
    isShortReply && assistantAskedFor(latestAssistantMessage, "gst")
      && /^\d+(?:\.\d+)?\s*%?$/u.test(replyValue)
      ? `gst ${replyValue}`
      : "",
  ].filter(Boolean);
  const extractionText = normalizedDocumentText([...priorUserMessages, ...inferredDetails, message].join("\n"));
  const calculation = parseInvoiceQuantityAndRate(extractionText);
  if (!calculation) return null;

  const clients = recordsFor(context, "clients");
  const clientMatch = mentionedClient(extractionText, clients);
  const client = clientMatch?.client;
  const clientId = Number(client?.id);
  if (!client || !Number.isInteger(clientId) || clientId <= 0) return null;

  const products = recordsFor(context, "products");
  const modelItems = isRecord(modelResult?.exactChanges) && Array.isArray(modelResult.exactChanges.items)
    ? modelResult.exactChanges.items
    : [];
  const modelItemName = isRecord(modelItems[0]) && typeof modelItems[0].productName === "string"
    ? modelItems[0].productName
    : undefined;
  const guessedProduct = guessedProductName(extractionText, clientMatch.alias, modelItemName);
  const matchedProduct = guessedProduct ? mentionedProduct(products, guessedProduct) : null;
  const requestedProductName = String(matchedProduct?.name ?? guessedProduct);
  const parsedItems = parsePricedDocumentItems(extractionText, clientMatch.alias);
  if (!parsedItems && !requestedProductName) return null;
  const itemInputs = parsedItems ?? [{
    productName: requestedProductName,
    isPlaceholder: false,
    calculation: {
      quantity: calculation.quantity,
      area: calculation.quantity,
      rate: calculation.rate,
      unit: calculation.unit,
      label: calculation.label,
      dimensionLabel: calculation.label,
      subtotal: calculation.subtotal,
      kind: "quantity" as const,
    },
  }];
  const explicitGst = extractionText.match(/(?:\b(?:gst|tax)\s*(?:rate|at|of)?\s*|(?:जीएसटी|टैक्स|कर)\s*)(\d+(?:\.\d+)?)\s*%?/iu);
  const explicitGstRate = explicitGst ? Number(explicitGst[1]) : null;
  if (explicitGstRate !== null && (!Number.isFinite(explicitGstRate) || explicitGstRate < 0 || explicitGstRate > 100)) return null;
  const lineItems = itemInputs.map((item) => {
    const product = item.isPlaceholder ? null : mentionedProduct(products, item.productName);
    if (product && normalizeProductUnit(String(product.unit ?? "")) !== normalizeProductUnit(item.calculation.unit)
      && !(isCountUnit(String(product.unit ?? "")) && isCountUnit(item.calculation.unit))) return null;
    const gstRate = explicitGstRate
      ?? (product && Number.isFinite(Number(product.gst ?? product.gstRate)) ? Number(product.gst ?? product.gstRate) : 18);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) return null;
    return {
      ...item,
      product,
      productUnit: String(product?.unit ?? item.calculation.unit).trim() || item.calculation.unit,
      productRecordName: String(product?.name ?? item.productName),
      gstRate,
    };
  });
  if (lineItems.some((item) => !item)) return null;
  const resolvedLineItems = lineItems.filter((item): item is NonNullable<typeof item> => item !== null);

  const companies = recordsFor(context, "companies");
  const preferredCompanyId = Number(context.quotationDefaults?.defaultCompanyId);
  const company = companies.find((entry) => (
    entry.active !== false && (Number(entry.id) === preferredCompanyId || entry.isDefaultQuotationCompany === true)
  )) ?? companies.find((entry) => entry.active !== false);
  if (!company || !Number(company.id)) return null;

  const clientName = String(client.name || client.companyName || "").trim();
  const companyName = String(client.companyName || client.name || "").trim();
  const requestedBranch = branchDetails(extractionText);
  const state = String(client.state ?? "");
  const companyState = String(company.state ?? "").trim().toLocaleLowerCase();
  const clientState = (/^(?:bhopal|indore)$/i.test(requestedBranch?.city ?? "")
    ? "Madhya Pradesh"
    : state).trim().toLocaleLowerCase();
  const taxMode = companyState && clientState && companyState !== clientState ? "interstate" : "local";
  const subtotal = roundItemAmount(resolvedLineItems.reduce((sum, item) => (
    sum + grossItemAmount(item.calculation.quantity, item.calculation.rate)
  ), 0));
  const tax = roundItemAmount(resolvedLineItems.reduce((sum, item) => (
    sum + roundItemAmount(grossItemAmount(item.calculation.quantity, item.calculation.rate) * item.gstRate / 100)
  ), 0));
  const cgst = Math.round((tax / 2 + Number.EPSILON) * 100) / 100;
  const sgst = Math.round((tax - cgst + Number.EPSILON) * 100) / 100;
  const grandTotal = roundItemAmount(subtotal + tax);
  const branch = requestedBranch?.branch || String(client.branch ?? client.city ?? "");
  const taxSummary = taxMode === "interstate"
    ? `IGST (${money(tax)})`
    : `CGST (${money(cgst)}) + SGST (${money(sgst)})`;
  const itemSummaries = resolvedLineItems.map((item, index) => {
    const itemSubtotal = grossItemAmount(item.calculation.quantity, item.calculation.rate);
    const itemTax = roundItemAmount(itemSubtotal * item.gstRate / 100);
    return `${index + 1}. ${item.productRecordName} — ${item.calculation.label} × ${money(item.calculation.rate)}/${item.productUnit} = ${money(itemSubtotal)} (GST ${item.gstRate}%: ${money(itemTax)})`;
  }).join("; ");
  const summary = `Invoice for ${clientName}${branch ? ` (${branch})` : ""}: ${itemSummaries}; subtotal ${money(subtotal)}; ${taxSummary}, total ${money(grandTotal)}.`;
  const preActions: JarvisActionPrerequisite[] = [];
  resolvedLineItems.forEach((item, index) => {
    if (item.product || item.isPlaceholder) return;
    preActions.push({
      entity: "product",
      summary: `Create product ${item.productName}`,
      exactChanges: {
        name: item.productName,
        category: /sign|board|banner|hoarding|display/i.test(item.productName) ? "Signage" : "General",
        unit: item.calculation.unit,
        description: item.productName,
        purchaseRate: 0,
        salesRate: item.calculation.rate,
        gst: item.gstRate,
        hsn: "",
        active: true,
        stockTracked: false,
        reorderLevel: 0,
      },
      binding: { target: "itemProductId", itemIndex: index },
    });
  });

  const invoiceDate = todayInIndia();
  const address = String(client.billingAddress ?? "");
  const city = String(client.city ?? "");
  const exactChanges = {
    quotationId: null,
    quotationNumber: "",
    invoiceDate,
    dueDate: "",
    companyId: Number(company.id),
    clientId,
    billTo: {
      name: clientName,
      companyName,
      contactPerson: String(client.contactPerson ?? ""),
      mobile: String(client.mobile ?? ""),
      email: String(client.email ?? ""),
      address,
      city,
      state,
      pincode: String(client.pincode ?? ""),
      gstin: String(client.gstin ?? ""),
    },
    shipToSameAsBillTo: !requestedBranch,
    shipTo: requestedBranch ? {
      name: `${companyName} - ${requestedBranch.name}`,
      companyName,
      contactPerson: "",
      mobile: "",
      email: "",
      address: requestedBranch.name,
      city: requestedBranch.city,
      state: /^(?:bhopal|indore)$/i.test(requestedBranch.city) ? "Madhya Pradesh" : String(client.state ?? ""),
      pincode: "",
      gstin: "",
    } : undefined,
    items: resolvedLineItems.map((item, index) => ({
      id: index + 1,
      productId: Number(item.product?.id) || null,
      productName: item.productRecordName,
      productDescription: String(item.product?.description ?? item.productRecordName),
      hsn: String(item.product?.hsn ?? item.product?.hsnCode ?? ""),
      size: item.calculation.label,
      category: String(item.product?.category ?? (/sign|board|banner|hoarding|display/i.test(item.productRecordName) ? "Signage" : "General")),
      unit: item.productUnit,
      quantity: item.calculation.quantity,
      rate: item.calculation.rate,
      discountPercent: 0,
      gstRate: item.gstRate,
    })),
    taxMode,
    paymentTerms: String(client.paymentTerms ?? "Immediate"),
    paymentReceived: 0,
    description: resolvedLineItems.map((item) => `${item.productRecordName} - ${item.calculation.label}`).join("; "),
    notes: "",
    terms: String(company.termsAndConditions ?? ""),
    status: "Draft",
    templateId: "classic",
  };
  const warning = !explicitGst && resolvedLineItems.some((item) => !item.product)
    ? "GST was not specified. The ERP's 18% default is used for items without a product tax rate; verify tax before approving."
    : undefined;

  return {
    kind: "proposal" as const,
    module: "Invoices",
    operation: "create" as const,
    method: "POST" as const,
    route: "/api/invoices" as const,
    summary,
    affected: {
      client: clientName,
      branch,
      company: String(company.companyName ?? ""),
      product: resolvedLineItems.map((item) => item.productRecordName).join(", "),
    },
    exactChanges,
    preActions,
    nextAction: preActions.length
      ? "On approval, resolve or create the product, then save this invoice as a draft."
      : "On approval, save this invoice as a draft.",
    warning,
  };
}

type CalculatedDocumentProposal =
  | NonNullable<ReturnType<typeof calculatedInvoiceProposal>>
  | QuotationProposal;

export type DeterministicDocumentResolution =
  | { kind: "proposal"; proposal: CalculatedDocumentProposal }
  | { kind: "answer"; answer: string };

function spokenRate(message: string) {
  const number = "[\\d,]+(?:\\.\\d+)?";
  const cuePattern = /\b(?:sales\s+rate|rate|red|rat|price|cost)\b/giu;
  let cue: RegExpExecArray | null;
  while ((cue = cuePattern.exec(message)) !== null) {
    const prefix = message.slice(Math.max(0, cue.index - 16), cue.index);
    if (/\b(?:gst|tax|purchase)\s*$/iu.test(prefix)) continue;
    const before = message.slice(0, cue.index).match(new RegExp(`(${number})\\s*$`, "iu"))?.[1];
    const after = message.slice(cue.index + cue[0].length)
      .match(new RegExp(`^\\s*(?:(?:is|hai|hain|of|at|to|:|=|-)\\s*)?(?:₹|rs\\.?|inr|rupees?)?\\s*(${number})`, "iu"))?.[1];
    const raw = after ?? before;
    if (raw !== undefined) {
      const value = Number(raw.replace(/,/g, ""));
      return Number.isFinite(value) && value >= 0 ? value : null;
    }
  }
  const currencyMatch = message.match(new RegExp(
    `(?:₹|rs\\.?|inr|rupees?)\\s*(${number})|(${number})\\s*(?:₹|rs\\.?|inr|rupees?)(?![\\p{L}\\p{N}])`,
    "iu",
  ));
  const rawCurrency = currencyMatch?.[1] ?? currencyMatch?.[2];
  if (rawCurrency !== undefined) {
    const value = Number(rawCurrency.replace(/,/g, ""));
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const hindiMatch = message.match(new RegExp(`(?:रेट|रेड)\\s*(${number})|(${number})\\s*(?:रेट|रेड)`, "iu"));
  const rawHindi = hindiMatch?.[1] ?? hindiMatch?.[2];
  if (rawHindi !== undefined) {
    const value = Number(rawHindi.replace(/,/g, ""));
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const perUnit = message.match(new RegExp(
    `(${number})\\s*(?:\\/|per)\\s*(?:sq\\.?\\s*(?:ft|feet|foot|m|meters?|metres?|inch(?:es)?)|sqft|sqm|sqinch|square\\s*(?:feet|foot|ft|meters?|metres?|inch(?:es)?)|pieces?|pcs?|pc|nos|units?|each|job|service|ls|running\\s*(?:ft|feet))\\b`,
    "iu",
  ));
  const raw = perUnit?.[1];
  if (!raw) return null;
  const value = Number(raw.replace(/,/g, ""));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function hasAreaQuantity(message: string) {
  return /\d+(?:\.\d+)?\s*(?:sq\.?\s*(?:ft|feet|foot|m|meters?|metres?|inch(?:es)?)|sqft|sqm|sqinch|square\s*(?:feet|foot|ft|meters?|metres?|inch(?:es)?))/i.test(message)
    || /\d+(?:\.\d+)?\s*(?:ft|feet|foot|m|meters?|metres?|cm|in|inches?)?\s*(?:[x×*]|by)\s*\d+(?:\.\d+)?/i.test(message);
}

function hasCountQuantity(message: string) {
  return /\b(?:qty|quantity)\b\s*(?:(?:is|hai|hain|:|=|-)\s*)?[\d,]+(?:\.\d+)?/i.test(message)
    || /\b[\d,]+(?:\.\d+)?\s*(?:pieces?|peace|pcs?|pc|nos?|units?|job|service|ls|inch(?:es)?|mm|running\s*(?:ft|feet))\b/i.test(message);
}

function followUpDocumentType(message: string, turns: JarvisConversationTurn[]) {
  if (isInvoiceCreateRequest(message)) return "invoice" as const;
  if (isQuotationCreateRequest(message)) return "quotation" as const;
  const activeTurns = relevantDocumentConversation(message, turns);
  const priorRequests = activeTurns.filter((turn) => turn.role === "user").map((turn) => turn.content);
  if (priorRequests.some(isInvoiceCreateRequest)) return "invoice" as const;
  if (priorRequests.some(isQuotationCreateRequest)) return "quotation" as const;
  return null;
}

export function resolveDeterministicDocumentRequest(
  message: string,
  context: JarvisContextSnapshot,
  turns: JarvisConversationTurn[] = [],
): DeterministicDocumentResolution | null {
  const documentType = followUpDocumentType(message, turns);
  if (!documentType) return null;

  const activeTurns = relevantDocumentConversation(message, turns);
  const priorUserMessages = activeTurns.filter((turn) => turn.role === "user").map((turn) => turn.content);
  const latestAssistantMessage = [...activeTurns].reverse().find((turn) => turn.role === "assistant")?.content ?? "";
  const reply = message.trim();
  const shortReply = reply.length > 0 && reply.length <= 120 && !/[\r\n]/.test(reply);
  const sizeReply = shortReply && assistantAskedFor(latestAssistantMessage, "size")
    && /^\d+(?:\.\d+)?(?:\s*(?:sq\.?\s*ft|sqft))?$/iu.test(reply);
  const branchFollowUp = shortReply && assistantAskedFor(latestAssistantMessage, "branch")
    ? /\b(?:branch|regional office|zonal office)\b/i.test(reply) ? reply : `regional office ${reply}`
    : "";
  const unitFollowUp = shortReply && assistantAskedFor(latestAssistantMessage, "unit")
    ? canonicalDocumentUnit(reply)
    : "";
  const inferredDetails = [
    shortReply && assistantAskedFor(latestAssistantMessage, "client") ? `client ${reply}` : "",
    shortReply && assistantAskedFor(latestAssistantMessage, "product") ? `product ${reply}` : "",
    branchFollowUp,
    shortReply && assistantAskedFor(latestAssistantMessage, "quantity")
      && /^\d+(?:\.\d+)?(?:\s*(?:pieces?|pcs?|pc|nos?|units?|job|service|ls))?$/iu.test(reply)
      ? `quantity ${reply}` : "",
    shortReply && assistantAskedFor(latestAssistantMessage, "rate")
      && /^(?:₹|rs\.?\s*|inr\s*)?[\d,]+(?:\.\d+)?(?:\s*%?)$/iu.test(reply)
      ? `rate ${reply}` : "",
    unitFollowUp ? `unit ${unitFollowUp}` : "",
    shortReply && assistantAskedFor(latestAssistantMessage, "gst")
      && /^\d+(?:\.\d+)?\s*%?$/u.test(reply)
      ? `gst ${reply}` : "",
  ].filter(Boolean);
  const baseCombinedMessage = normalizedDocumentText([...priorUserMessages, ...inferredDetails, message].join("\n"));
  const clients = recordsFor(context, "clients");
  const clientMatch = mentionedClient(baseCombinedMessage, clients);
  const clientName = clientMatch
    ? String(clientMatch.client.name || clientMatch.client.companyName)
    : guessedClientName(baseCombinedMessage);
  const products = recordsFor(context, "products");
  const requestedProduct = clientMatch
    ? guessedProductName(baseCombinedMessage, clientMatch.alias)
    : "";
  const product = requestedProduct ? mentionedProduct(products, requestedProduct) : null;
  const combinedMessage = sizeReply
    ? normalizedDocumentText(`${baseCombinedMessage}\n${reply} ${String(product?.unit ?? "Sq.ft")}`)
    : baseCombinedMessage;
  const userRate = spokenRate(combinedMessage);
  const savedRate = Number(product?.salesRate ?? product?.rate);
  const effectiveRate = userRate ?? (Number.isFinite(savedRate) && savedRate >= 0 ? savedRate : null);
  const productUnit = String(product?.unit ?? "");
  const isAreaUnit = /sq\.?\s*(?:ft|feet|foot|m|meters?|metres|inch|inches)|sqft|sqm|sqinch|square/i.test(productUnit)
    || /(?:sq\.?\s*(?:ft|feet|foot|m|meters?|metres|inch|inches)|sqft|sqm|sqinch|square)/i.test(combinedMessage);
  let combinedWithSavedRate = userRate === null && effectiveRate !== null
    ? `${combinedMessage}\nrate ${effectiveRate}`
    : combinedMessage;
  if (product && !isAreaUnit && !hasCountQuantity(combinedWithSavedRate)) {
    combinedWithSavedRate = `${combinedWithSavedRate}\nquantity 1 ${productUnit || "Nos"}`;
  }

  const proposal = documentType === "invoice"
    ? calculatedInvoiceProposal(combinedWithSavedRate, context)
    : calculatedQuotationProposal(combinedWithSavedRate, context);
  if (proposal) {
    if (proposal.preActions.length > 0) {
      return {
        kind: "answer",
        answer: requestedProduct && !product
          ? `Mujhe "${requestedProduct}" ka matching saved product nahi mila. Kripya Products list mein se exact product name batayein; main bina product details match kiye draft save nahi karunga.`
          : "Draft safely banane ke liye client/product ka matching saved ERP record chahiye. Kripya existing record ka exact naam batayein.",
      };
    }
    return { kind: "proposal", proposal };
  }

  if (!clientMatch) {
    return {
      kind: "answer",
      answer: clientName
        ? `"${clientName}" ke liye matching saved client nahi mila. Kripya **Client ka exact naam** batayein; main naya client record automatically nahi banaunga.`
        : "Samajh gaya, main draft taiyar kar dunga. Pehle **Client ka exact naam** bata dijiye.",
    };
  }
  if (!product) {
    return {
      kind: "answer",
      answer: requestedProduct
        ? `"${requestedProduct}" ka matching saved product nahi mila. Kripya Products mein saved exact product ka naam batayein, taaki uska unit, HSN aur GST sahi tarah use ho.`
        : `Samajh gaya! **${clientName}** ke liye ${documentType === "invoice" ? "Invoice" : "Quotation"} banaunga. Kaunsa saved product/item add karna hai?`,
    };
  }
  if (effectiveRate === null) {
    return {
      kind: "answer",
      answer: `Samajh gaya! **${clientName}** ke liye **${String(product.name)}** ka ${documentType === "invoice" ? "Invoice" : "Quotation"} banaunga. Is product ka ERP sales rate available nahi hai; kripya per-unit rate bata dijiye.`,
    };
  }

  if (isAreaUnit && !hasAreaQuantity(combinedMessage)) {
    const branch = branchDetails(combinedMessage)?.branch;
    return {
      kind: "answer",
      answer: `Samajh gaya! **${clientName}${branch ? ` (${branch})` : ""}** ke liye **${String(product.name)} @ ₹${effectiveRate}/${productUnit || "Sq.ft"}** ka ${documentType === "invoice" ? "Invoice" : "Quotation"} taiyar kar raha hoon. Bas **Size (jaise 10x5 ft) ya Total Sq.ft (jaise 50 sq.ft)** bata dijiye, main turant draft bana doonga!`,
    };
  }
  if (!isAreaUnit && !hasCountQuantity(combinedMessage)) {
    return {
      kind: "answer",
      answer: `Samajh gaya! **${clientName}** ke liye **${String(product.name)} @ ₹${effectiveRate}/${productUnit || "unit"}** ka ${documentType === "invoice" ? "Invoice" : "Quotation"} banaunga. Bas quantity bata dijiye.`,
    };
  }
  return {
    kind: "answer",
    answer: "Details mil gaye, lekin ERP ke saved defaults se draft safely calculate nahi ho saka. Kripya item ki quantity/size aur rate ko ek message mein confirm karein.",
  };
}
