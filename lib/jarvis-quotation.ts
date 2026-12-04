import { isQuotationTemplateId } from "@/lib/quotation-templates";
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
  const dataset = context.records[key];
  return dataset?.records.filter(isRecord) ?? [];
}

function normalizeName(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

const invoiceDocumentPattern = /\b(?:bill|invoice|inv|invioce|invoce|invocie|billing)\b|बिल|इनवॉइस|चालान/iu;
const documentCreatePattern = /\b(?:create|add|new|make|prepare|generate|draft|issue|record|bana(?:o|iye|do)?|banaiye|banado|kar\s+do|kar\s+dijiye)\b|(?:^|\s)ad\s+(?:kare|karo|kar)\b|बनाओ|बनाइए|तैयार/iu;

export function isInvoiceCreateRequest(message: string) {
  const normalized = normalizeJarvisIntent(message);
  if (/\bpurchases?\s+bills?\b/iu.test(normalized) && !/\b(?:invoices?|inv)\b/iu.test(normalized)) return false;
  return invoiceDocumentPattern.test(normalized) && documentCreatePattern.test(normalized);
}

export function isQuotationCreateRequest(message: string) {
  if (isInvoiceCreateRequest(message)) return false;
  const normalized = normalizeJarvisIntent(message);
  return /\b(?:quotations?|quotes?|estimates?)\b|कोटेशन|क्वोटेशन/iu.test(normalized)
    && documentCreatePattern.test(normalized);
}

function normalizedDocumentText(message: string) {
  return normalizeJarvisIntent(message)
    .replace(/\b(?:regioan|regiona)\b/g, "regional")
    .replace(/\b(?:bhoal|hbopal)\b/g, "bhopal")
    .replace(/\bglosign\b/g, "glow sign");
}

export function requestsCreateIfMissing(message: string, entity: "client" | "product") {
  const names = entity === "product" ? "(?:product|item|उत्पाद)" : "(?:client|customer|ग्राहक|क्लाइंट)";
  const missing = "(?:if\\s+(?:it\\s+)?(?:is\\s+)?missing|if\\s+not\\s+found|if\\s+it\\s+does(?:n't| not)\\s+exist|agar.{0,20}(?:nahi|missing)|(?:अगर|यदि).{0,30}(?:नहीं|मौजूद|उपलब्ध))";
  return new RegExp(`(?:${names}).{0,50}${missing}|${missing}.{0,50}(?:${names})`, "iu").test(message);
}

function parseAreaAndRate(message: string) {
  const dimensions = message.match(/(\d+(?:\.\d+)?)\s*(ft|feet|foot|m|meters?|metres?|cm|in|inches?)?\s*(?:[x×*]|by)\s*(\d+(?:\.\d+)?)\s*(ft|feet|foot|m|meters?|metres?|cm|in|inches?)?/i);
  const rate = message.match(/(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)\s*(?:\/|per)\s*(?:sq\.?\s*(?:f|ft|feet|foot|m|meters?|metres?)|sqft|sqm|square\s*(?:feet|foot|ft|meters?|metres?))/i);
  if (!dimensions || !rate) return null;

  const rateUnit = /(?:sq\.?\s*(?:m|meters?|metres?)|sqm|square\s*(?:meters?|metres?))/i.test(rate[0]) ? "Sq.m" : "Sq.ft";
  const firstValue = Number(dimensions[1]);
  const secondValue = Number(dimensions[3]);
  const rateValue = Number(rate[1].replace(/,/g, ""));
  if (![firstValue, secondValue, rateValue].every(Number.isFinite) || firstValue <= 0 || secondValue <= 0 || rateValue < 0) {
    return null;
  }

  const firstUnit = dimensions[2] || dimensions[4];
  const secondUnit = dimensions[4] || dimensions[2];
  const defaultUnit = rateUnit === "Sq.ft" ? "ft" : "m";
  const unitToMeters = (unit: string | undefined) => {
    if (!unit) return defaultUnit === "ft" ? 0.3048 : 1;
    if (/^(?:m|meter|meters|metre|metres)$/i.test(unit)) return 1;
    if (/^cm$/i.test(unit)) return 0.01;
    if (/^(?:in|inch|inches)$/i.test(unit)) return 0.0254;
    return 0.3048;
  };
  const areaSquareMeters = firstValue * unitToMeters(firstUnit) * secondValue * unitToMeters(secondUnit);
  const area = rateUnit === "Sq.ft" ? areaSquareMeters / 0.09290304 : areaSquareMeters;
  const roundedArea = Math.round((area + Number.EPSILON) * 100) / 100;
  const roundedRate = Math.round((rateValue + Number.EPSILON) * 100) / 100;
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
  const normalizedMessage = normalizeName(message);
  const matches = clients.flatMap((client) => {
    if (client.active === false) return [];
    const aliases = [client.name, client.companyName]
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter(Boolean);
    const matchedAlias = aliases
      .filter((alias) => normalizeName(alias).length >= 4 && normalizedMessage.includes(normalizeName(alias)))
      .sort((left, right) => normalizeName(right).length - normalizeName(left).length)[0];
    return matchedAlias ? [{ client, alias: matchedAlias, score: normalizeName(matchedAlias).length }] : [];
  }).sort((left, right) => right.score - left.score);
  if (!matches.length || (matches[1] && matches[0].score === matches[1].score
    && Number(matches[0].client.id) !== Number(matches[1].client.id))) return null;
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
  const quantity = /\b\d[\d,]*(?:\.\d+)?\s*(?:qty|quantity|pieces?|pcs?|nos|units?)\b/i.exec(message);
  if (!quantity || quantity.index === undefined) return "";
  let candidate = message.slice(0, quantity.index);
  if (clientAlias) {
    const aliasIndex = candidate.toLocaleLowerCase().indexOf(clientAlias.toLocaleLowerCase());
    if (aliasIndex >= 0) candidate = candidate.slice(aliasIndex + clientAlias.length);
  }
  candidate = candidate
    .replace(/\b(?:regional\s+office|branch)\b(?:\s+(?:in|at))?\s+[\p{L}-]+/giu, " ")
    .replace(/\b(?:bill|invoice|billing|quotation|quote|estimate|create|make|prepare|generate|draft|issue|bana|banao|banaiye|do|please|kindly|for|client|customer|product|item|ka|ke|ki|hai|hain|h|me|mein|diya|di|the|a|an)\b/giu, " ")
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
    .replace(/\b(?:regional\s+office|branch)\b(?:\s+(?:in|at))?\s+[\p{L}-]+/giu, " ")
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
      .replace(/\b(?:regional\s+office|branch)\b(?:\s+(?:in|at))?\s+[\p{L}-]+/giu, " ")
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
    .find((value) => /\b(?:regional\s+office|branch)\b/i.test(value));
  const locationText = (parenthetical || normalized).replace(/[;,|]/g, " ");
  const forwardMatch = locationText.match(/\b(regional\s+office|branch)\s+(?:(?:in|at)\s+)?([\p{L}][\p{L}-]*)/iu);
  const reverseMatch = locationText.match(/\b([\p{L}][\p{L}-]*)\s+(regional\s+office|branch)\b/iu);
  const branchLabel = forwardMatch?.[1] || reverseMatch?.[2] || "";
  const requestedCity = forwardMatch?.[2] || reverseMatch?.[1] || "";
  const city = /^(?:ka|ke|ki|hai|hain|wala|wale|wali)$/iu.test(requestedCity) ? "" : requestedCity;
  if (!branchLabel) return null;
  const titleCase = (value: string) => value.replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());
  const formattedLabel = titleCase(branchLabel);
  const formattedCity = titleCase(city);
  const branch = [formattedLabel, formattedCity].filter(Boolean).join(", ");
  return { branch, city: formattedCity, billingAddress: formattedLabel };
}

function mentionedProduct(products: JsonRecord[], productName: string) {
  const target = normalizeName(productName);
  const candidates = products.filter((product) => (
    product.active !== false
    && typeof product.name === "string"
    && normalizeName(product.name) === target
  ));
  return candidates.sort((left, right) => Number(right.id) - Number(left.id))[0] ?? null;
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
    ?? message.match(/\b([\d,]+(?:\.\d+)?)\s*(?:qty|quantity|pieces?|peace|pcs?|nos|units?)\b/i);
  const rateMatch = message.match(/\b(?:rate|price)\b\s*(?:(?:is|hai|hain|of|at|:|=|-)\s*)?(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/i)
    ?? message.match(/(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)\s*(?:\/|per)\s*(?:pieces?|peace|pcs?|pc|nos|units?|each)\b/i);
  if (!quantityMatch || !rateMatch) return null;
  const quantity = Number(quantityMatch[1].replace(/,/g, ""));
  const rate = Number(rateMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(rate) || rate < 0) return null;
  const roundedQuantity = Math.round((quantity + Number.EPSILON) * 100) / 100;
  const roundedRate = Math.round((rate + Number.EPSILON) * 100) / 100;
  const subtotal = Math.round((roundedQuantity * roundedRate + Number.EPSILON) * 100) / 100;
  return {
    dimensionLabel: `${roundedQuantity} Nos`,
    area: roundedQuantity,
    quantity: roundedQuantity,
    quantityStart: quantityMatch.index ?? 0,
    rate: roundedRate,
    unit: "Nos",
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
  const countUnit = "(?:pieces?|peace|pcs?|pc|nos|units?|each)";
  const number = "([\\d,]+(?:\\.\\d+)?)";
  const ratePattern = new RegExp(
    `\\b(?:rate|price)\\b\\s*(?:(?:is|hai|hain|of|at|to|:|=|-)\\s*)?(?:₹|rs\\.?\\s*)?${number}(?:\\s*(?:\\/|per)\\s*(${areaUnit}|${countUnit}))?`
      + `|(?:₹|rs\\.?\\s*)${number}(?:\\s*(?:\\/|per)\\s*(${areaUnit}|${countUnit}))?`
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
          message.slice(regionStart, regionStart + calculation.dimensionStart),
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
  field: "mobile" | "product" | "client" | "branch" | "quantity" | "rate" | "size" | "gst",
) {
  const fieldPattern = {
    mobile: /mobile|phone|contact|मोबाइल|फोन|संपर्क/i,
    product: /product|item|which\s+(?:product|item)|kaunsa?\s+(?:product|item)|kaunsi\s+(?:product|item)|(?:product|item)\s+(?:kaunsa|kaunsi)|कौन(?:सा|सी)?\s*(?:product|item|उत्पाद|वस्तु)|उत्पाद|वस्तु/i,
    client: /(?:client|customer|ग्राहक|क्लाइंट)(?:'s)?\s+(?:name|naam|नाम)|(?:client|customer|क्लाइंट)\s+(?:का|की)\s+(?:name|naam|नाम)|(?:name|naam|नाम)\s+(?:of|for|का|की)?\s*(?:the\s+)?(?:client|customer|ग्राहक|क्लाइंट)|which\s+(?:client|customer)|kaunsa?\s+(?:client|customer)|kaunsi\s+(?:client|customer)|(?:client|customer)\s+(?:kaunsa|kaunsi)|कौन(?:सा|सी)?\s*(?:client|customer|ग्राहक|क्लाइंट)/i,
    branch: /branch|regional office|city|location|शाखा|क्षेत्रीय कार्यालय|शहर|कौन(?:सी|सा)?\s+शाखा/i,
    quantity: /quantity|qty|number of (?:pieces|items|units)|कितनी|कितने|कितना|मात्रा/i,
    rate: /rate|price|per (?:piece|unit|sq\.?\s*ft)|दर|दाम|कीमत|रेट/i,
    size: /size|dimension|width|height|आकार|लंबाई|चौड़ाई/i,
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
  const asksForDocumentDetail = (["mobile", "product", "client", "branch", "quantity", "rate", "size", "gst"] as const)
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
    && /^\d+(?:\.\d+)?(?:\s*(?:pieces?|pcs?|pc|nos|units?))?$/iu.test(replyValue);
  const rateFollowUp = isShortReply && assistantAskedFor(latestAssistantMessage, "rate")
    && /^(?:₹|rs\.?\s*)?[\d,]+(?:\.\d+)?(?:\s*%?)$/iu.test(replyValue);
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
    gstFollowUp ? `gst ${replyValue}` : "",
  ].filter(Boolean);
  const extractionText = normalizedDocumentText([...priorUserMessages, ...inferredDetails, message].join("\n"));
  const followUpIncludesQuoteDetails = parseAreaAndRate(message) !== null
    || /\d+(?:\.\d+)?\s*(?:ft|feet|foot|m|meters?|metres?|cm|in|inches?)?\s*(?:[x×*]|by)\s*\d+(?:\.\d+)?/i.test(message)
    || /(?:₹|rs\.?\s*)?[\d,]+(?:\.\d+)?\s*(?:\/|per)\s*(?:sq\.?\s*(?:ft|feet|foot|m|meters?|metres?)|sqft|sqm|square\s*(?:feet|foot|ft|meters?|metres?))/i.test(message)
    || /\b(?:product|item|branch|regional\s+office|mobile|phone|gst|tax)\b|जीएसटी|कर/iu.test(message)
    || (["quantity", "rate", "size", "gst"] as const).some((field) => assistantAskedFor(latestAssistantMessage, field))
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
  const mentionedProductRecord = products
    .filter((entry) => typeof entry.name === "string" && entry.active !== false
      && normalizeName(extractionText).includes(normalizeName(entry.name)))
    .sort((left, right) => normalizeName(String(right.name)).length - normalizeName(String(left.name)).length)[0];
  const requestedProductName = guessedProductName(extractionText, clientMatch?.alias || requestedClientName, modelItemName)
    || String(mentionedProductRecord?.name ?? "");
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
    if (product && normalizeName(String(product.unit ?? "")) !== normalizeName(item.calculation.unit)) return null;
    const gstRate = explicitGstRate
      ?? (product && Number.isFinite(Number(product.gst)) ? Number(product.gst) : 18);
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
  const quotationClientName = branch ? `${clientName} (${branch})` : clientName;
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
  const branchState = requestedBranch?.city.toLocaleLowerCase() === "bhopal" ? "Madhya Pradesh" : "";
  const quotationState = branchState || String(client?.state ?? "");
  const clientState = quotationState.trim().toLocaleLowerCase();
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
      contactPerson: branchIsDifferentCity ? "" : String(client?.contactPerson ?? ""),
      mobile: branchIsDifferentCity ? "" : String(client?.mobile ?? ""),
      email: branchIsDifferentCity ? "" : String(client?.email ?? ""),
      billingAddress: requestedBranch?.billingAddress || String(client?.billingAddress ?? ""),
      city: requestedBranch?.city || String(client?.city ?? ""),
      state: quotationState,
      pincode: branchIsDifferentCity ? "" : String(client?.pincode ?? ""),
      gstin: branchIsDifferentCity ? "" : String(client?.gstin ?? ""),
      shipToSameAsBillTo: true,
      items: resolvedLineItems.map((item, index) => ({
        id: index + 1,
        productId: Number(item.product?.id) || null,
        productName: String(item.product?.name ?? item.productName),
        productDescription: String(item.product?.description ?? item.productName),
        unit: item.calculation.unit,
        quantity: item.calculation.quantity,
        rate: item.calculation.rate,
        gstRate: item.gstRate,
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
    ?? message.match(/\b([\d,]+(?:\.\d+)?)\s*(?:qty|quantity|pieces?|peace|pcs?|pc|nos|units?)\b/i);
  const rateMatch = message.match(/\b(?:rate|price)\b\s*(?:(?:is|hai|hain|of|at|:|=|-)\s*)?(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/i)
    ?? message.match(/₹\s*([\d,]+(?:\.\d+)?)/i)
    ?? message.match(/(?:rs\.?\s*)([\d,]+(?:\.\d+)?)/i)
    ?? message.match(/([\d,]+(?:\.\d+)?)\s*(?:\/|per)\s*(?:pieces?|peace|pcs?|pc|nos|units?|each)\b/i);
  if (!quantityMatch || !rateMatch) return null;

  const quantity = Number(quantityMatch[1].replace(/,/g, ""));
  const rate = Number(rateMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(rate) || rate < 0) return null;
  const unit = /^(?:pieces?|peace|pcs?|pc|nos)$/i.test(rateMatch[2] ?? "Nos") ? "Nos" : "Unit";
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
  const inferredDetails = [
    isShortReply && assistantAskedFor(latestAssistantMessage, "client")
      ? `client ${replyValue}`
      : "",
    isShortReply && assistantAskedFor(latestAssistantMessage, "product")
      ? `product ${replyValue}`
      : "",
    isShortReply && assistantAskedFor(latestAssistantMessage, "quantity")
      && /^\d+(?:\.\d+)?(?:\s*(?:pieces?|pcs?|pc|nos|units?))?$/iu.test(replyValue)
      ? `quantity ${replyValue}`
      : "",
    isShortReply && assistantAskedFor(latestAssistantMessage, "rate")
      && /^(?:₹|rs\.?\s*)?[\d,]+(?:\.\d+)?(?:\s*%?)$/iu.test(replyValue)
      ? `rate ${replyValue}`
      : "",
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
  const requestedProductName = guessedProductName(extractionText, clientMatch.alias)
    || (typeof modelItemName === "string" ? displayProductName(modelItemName) : "");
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
  const isCountUnit = (unit: string) => /^(?:nos|pieces?|peace|pcs?|pc)$/i.test(unit.trim());
  const explicitGst = extractionText.match(/(?:\b(?:gst|tax)\s*(?:rate|at|of)?\s*|(?:जीएसटी|टैक्स|कर)\s*)(\d+(?:\.\d+)?)\s*%?/iu);
  const explicitGstRate = explicitGst ? Number(explicitGst[1]) : null;
  if (explicitGstRate !== null && (!Number.isFinite(explicitGstRate) || explicitGstRate < 0 || explicitGstRate > 100)) return null;
  const lineItems = itemInputs.map((item) => {
    const product = item.isPlaceholder ? null : mentionedProduct(products, item.productName);
    if (product && normalizeName(String(product.unit ?? "")) !== normalizeName(item.calculation.unit)
      && !(isCountUnit(String(product.unit ?? "")) && isCountUnit(item.calculation.unit))) return null;
    const gstRate = explicitGstRate
      ?? (product && Number.isFinite(Number(product.gst)) ? Number(product.gst) : 18);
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
  const branchIsDifferentCity = Boolean(
    requestedBranch?.city
      && typeof client.city === "string"
      && normalizeName(requestedBranch.city) !== normalizeName(client.city),
  );
  const state = requestedBranch?.city.toLocaleLowerCase() === "bhopal"
    ? "Madhya Pradesh"
    : String(client.state ?? "");
  const companyState = String(company.state ?? "").trim().toLocaleLowerCase();
  const clientState = state.trim().toLocaleLowerCase();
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
  const address = requestedBranch?.billingAddress || String(client.billingAddress ?? "");
  const city = requestedBranch?.city || String(client.city ?? "");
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
      contactPerson: branchIsDifferentCity ? "" : String(client.contactPerson ?? ""),
      mobile: branchIsDifferentCity ? "" : String(client.mobile ?? ""),
      email: branchIsDifferentCity ? "" : String(client.email ?? ""),
      address,
      city,
      state,
      pincode: branchIsDifferentCity ? "" : String(client.pincode ?? ""),
      gstin: branchIsDifferentCity ? "" : String(client.gstin ?? ""),
    },
    shipToSameAsBillTo: true,
    items: resolvedLineItems.map((item, index) => ({
      id: index + 1,
      productId: Number(item.product?.id) || null,
      productName: item.productRecordName,
      productDescription: String(item.product?.description ?? item.productRecordName),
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
