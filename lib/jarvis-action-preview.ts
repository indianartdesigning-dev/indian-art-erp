import { normalizeJarvisIntent, type JarvisContextDataset, type JarvisContextSnapshot } from "@/lib/jarvis-context";
import { readInstallationUsers } from "@/lib/installation-auth";
import { DEFAULT_VENDOR_CATEGORIES } from "@/lib/vendor-types";

type JsonRecord = Record<string, unknown>;

type Proposal = {
  kind: "proposal";
  module: string;
  operation: "create" | "update";
  method: "POST" | "PUT" | "PATCH";
  route: string;
  summary: string;
  affected: JsonRecord;
  exactChanges: JsonRecord;
  preActions: [];
  nextAction: string;
  warning?: string;
};

type ActionResult =
  | Proposal
  | { kind: "answer"; answer: string; sources: string[] };

type Entity = {
  key: string;
  label: string;
  route: string;
  module: string;
  aliases: RegExp;
};

const entities: readonly Entity[] = [
  { key: "purchaseOrders", label: "purchase order", route: "/api/purchase-orders", module: "Purchase Orders", aliases: /\b(?:purchase\s+orders?|pos?)\b|खरीद\s+आदेश/iu },
  { key: "purchases", label: "purchase", route: "/api/purchases", module: "Purchases", aliases: /\b(?:purchases?|supplier\s+bills?)\b|खरीद/iu },
  { key: "invoices", label: "invoice", route: "/api/invoices", module: "Invoices", aliases: /\b(?:invoices?|inv|bills?|billing)\b|चालान|इनवॉइस|बिल/iu },
  { key: "quotations", label: "quotation", route: "/api/quotations", module: "Quotations", aliases: /\b(?:quotations?|qoution|qoiution|qtoution|quotes?|estimates?)\b|कोटेशन|क्वोटेशन/iu },
  { key: "clients", label: "client", route: "/api/clients", module: "Clients", aliases: /\b(?:clients?|customers?|parties)\b|ग्राहक|क्लाइंट/iu },
  { key: "vendors", label: "vendor", route: "/api/vendors", module: "Vendors", aliases: /\bvendors?\b|विक्रेता/iu },
  { key: "suppliers", label: "supplier", route: "/api/suppliers", module: "Suppliers", aliases: /\bsuppliers?\b|आपूर्तिकर्ता/iu },
  { key: "products", label: "product", route: "/api/products", module: "Products", aliases: /\b(?:products?|items?)\b|उत्पाद|प्रोडक्ट/iu },
  { key: "expenses", label: "expense", route: "/api/expenses", module: "Expenses", aliases: /\bexpenses?\b|खर्च|व्यय/iu },
  { key: "workManagement", label: "task", route: "/api/work-management", module: "Work Management", aliases: /\b(?:tasks?|work\s+items?|assignments?|projects?)\b|कार्य|टास्क/iu },
  { key: "crmSales", label: "CRM and sales record", route: "/api/crm-sales", module: "CRM & Sales", aliases: /\b(?:crm|lead|leads|sales\s+record)\b|लीड/iu },
  { key: "hrm", label: "HRM record", route: "/api/hrm", module: "HRM", aliases: /\b(?:hrm|employee|employees|staff)\b|कर्मचारी/iu },
  { key: "payments", label: "payment", route: "/api/payments", module: "Payments", aliases: /\bpayments?\b|भुगतान|पेमेंट/iu },
  { key: "amc", label: "AMC record", route: "/api/amc", module: "AMC", aliases: /\bamcs?\b|maintenance\s+contracts?|एएमसी/iu },
  { key: "gsbAmc", label: "GSB AMC record", route: "/api/gsb-amc", module: "GSB AMC", aliases: /\bgsb\b|जीएसबी/iu },
  { key: "tracking", label: "tracking record", route: "/api/tracking", module: "Tracking", aliases: /\btracking\b|ट्रैकिंग/iu },
  { key: "serviceTickets", label: "service ticket", route: "/api/service-tickets", module: "Service Tickets", aliases: /\b(?:service\s+)?tickets?\b|शिकायत|सर्विस/iu },
  { key: "finalWorkRecords", label: "final work record", route: "/api/final-work-records", module: "Final Work Records", aliases: /\b(?:final\s+work|completion\s+record)\b/iu },
  { key: "siteSurveys", label: "site survey", route: "/api/site-survey", module: "Site Surveys", aliases: /\bsite\s+surveys?\b|साइट\s+सर्वे/iu },
  { key: "installations", label: "installation", route: "/api/installations", module: "Installations", aliases: /\binstallations?\b|इंस्टॉलेशन/iu },
];

const createIntent = /\b(?:create|add|new|make|prepare|generate|record|bana(?:o|iye|do)?|banaiye|banado|jodo|daalo)\b|(?:^|\s)ad\s+(?:kare|karo|kar)\b|बनाओ|बनाइए|तैयार|जोड़ो|जोडो|दर्ज/iu;
const updateIntent = /\b(?:update|edit|change|modify|correct|revise|badlo|sudhar(?:o|iye)?)\b|अपडेट|बदल|सुधार/iu;

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeText(value: string) {
  return normalizeJarvisIntent(value)
    .replace(/\bunite\b/giu, "unit")
    .replace(/\bred(?=\s*(?:(?:is|hai|hain|of|at|:|=|-)\s*)?(?:₹|rs\.?\s*|inr\s*|rupees?\s*)?\d)/giu, "rate")
    .replace(/\b(?:रेट|रेड)(?=\s*\d)/gu, "rate")
    .replace(/\b(?:regioan|regiona)\b/g, "regional")
    .replace(/\b(?:bhoal|hbopal)\b/g, "bhopal");
}

function normalizeName(value: string) {
  return normalizeText(value).replace(/[^\p{L}\p{N}]/gu, "");
}

function datasetRows(context: JarvisContextSnapshot, key: string): JsonRecord[] {
  const dataset: JarvisContextDataset | undefined = context.records[key];
  return dataset?.records.filter(isRecord) ?? [];
}

function detectEntity(message: string) {
  return entities.map((entity, order) => {
    const match = entity.aliases.exec(message);
    return match ? { entity, index: match.index, length: match[0].length, order } : null;
  }).filter((entry): entry is { entity: Entity; index: number; length: number; order: number } => Boolean(entry))
    .sort((left, right) => left.index - right.index || right.length - left.length || left.order - right.order)[0]?.entity ?? null;
}

function detectOperation(message: string): "create" | "update" | null {
  if (updateIntent.test(message)) return "update";
  if (createIntent.test(message)) return "create";
  return null;
}

function detectFollowUpAction(message: string, history: Array<{ role: string; content: string }>) {
  if (detectOperation(message)) return message;
  const assistantIndex = history.map((turn) => turn.role).lastIndexOf("assistant");
  if (assistantIndex < 1) return message;
  const lastAssistant = history[assistantIndex].content;
  const previousUser = history.slice(0, assistantIndex).reverse().find((turn) => turn.role === "user");
  if (!previousUser || !detectOperation(previousUser.content) || !detectEntity(normalizeText(previousUser.content))) return message;
  const previousEntity = detectEntity(normalizeText(previousUser.content));
  const productPreviewFollowUp = previousEntity?.key === "products" && /\bpreview\b|preview/iu.test(lastAssistant);
  if (!productPreviewFollowUp
    && !/\b(?:provide|share|enter|need|required|please|mobile|phone|category|unit|assignee|department)\b|चाहिए|भेजिए|बताइए/iu.test(lastAssistant)) {
    return message;
  }
  return `${previousUser.content}\n${message}`;
}

export function contextualActionMessage(
  message: string,
  history: Array<{ role: string; content: string }> = [],
) {
  return detectFollowUpAction(message, history);
}

function languageOf(message: string) {
  if (/[\u0900-\u097f]/u.test(message)) return "hindi";
  if (/\b(?:kare|karo|ka|ki|ke|batao|chahiye|hai|hain|bana|do)\b/iu.test(message)) return "hinglish";
  return "english";
}

function answer(message: string, english: string, hinglish: string, hindi: string, source: string): ActionResult {
  const language = languageOf(message);
  return {
    kind: "answer",
    answer: language === "hindi" ? hindi : language === "hinglish" ? hinglish : english,
    sources: [source],
  };
}

function titleCase(value: string) {
  const minorWords = new Set(["and", "of", "the", "for"]);
  return value.trim().replace(/\s+/g, " ").split(" ").map((word, index) => (
    index > 0 && minorWords.has(word.toLocaleLowerCase())
      ? word.toLocaleLowerCase()
      : word.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase())
  )).join(" ");
}

function branchDetails(message: string) {
  const forward = message.match(/\b(regional\s+office|branch)\s+(?:(?:in|at)\s+)?([\p{L}-]+)\b/iu);
  const reverse = message.match(/\b([\p{L}-]+)\s+(regional\s+office|branch)\b/iu);
  const label = forward?.[1] ?? reverse?.[2];
  const city = forward?.[2] ?? reverse?.[1];
  if (!label) return null;
  return {
    city: city ? titleCase(city) : "",
    address: [titleCase(label), city ? titleCase(city) : ""].filter(Boolean).join(" "),
    matchedText: forward?.[0] ?? reverse?.[0] ?? "",
  };
}

function extractEntityName(message: string, entity: Entity) {
  const branch = branchDetails(message);
  let searchable = message;
  if (branch?.matchedText) {
    searchable = searchable.replace(branch.matchedText, " ");
    if (branch.city) {
      const citySuffix = new RegExp(`\\b${branch.city.toLocaleLowerCase()}\\s*[-,]?\\s*(?=\\r?\\n|$)`, "iu");
      searchable = searchable.replace(citySuffix, " ");
    }
  }
  const match = entity.aliases.exec(searchable);
  if (!match || match.index === undefined) return "";
  let candidate = searchable.slice(match.index + match[0].length);
  candidate = candidate
    .replace(/^\s*(?:[-,:]\s*)?(?:(?:please|kindly|new|add|ad|create|make|prepare|generate|record|update|edit|change|modify|kare|karo|kar|do|bana|banao|banaiye|banado|jodo|daalo|of)\s+)+/iu, "")
    .replace(/^\s*(?:name|company|is|called|named|as)\s*(?::|=|-)?\s*/iu, "")
    .replace(/\b(?:mobile|phone|contact|email|address|city|branch|regional\s+office|gstin|pan|category|cat|unit|unite|rate|red|rat|price|cost|amount|quantity|qty|pieces?|pcs?|pc|nos|no\.?|sq\.?\s*(?:ft|feet|foot|inch|inches|m)|sqft|sqinch|inch(?:es)?|mm|running\s*ft|rft|job|service|ls|gst|tax|phone|at|in)\b[\s\S]*$/iu, "")
    .replace(/[\s,;:|()—-]+$/gu, "")
    .trim();
  if (!candidate || candidate.length > 100) return "";
  return titleCase(candidate);
}

function extractPhone(message: string) {
  const match = message.match(/\b(?:mobile|phone|contact(?:\s+number)?|mob|number)(?:\s+(?:number|no\.?))?\s*(?:is|:|-)?\s*(\+?\d[\d\s()-]{7,16})/iu);
  const digits = match?.[1]?.replace(/\D/g, "") ?? "";
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

function extractEmail(message: string) {
  return message.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu)?.[0] ?? "";
}

function extractCueValue(message: string, cue: RegExp, stops: string) {
  const match = cue.exec(message);
  if (!match || match.index === undefined) return "";
  const value = message.slice(match.index + match[0].length)
    .replace(/^\s*(?:(?:to|as|is|of|=|:|-)\s*)+/iu, "")
    .split(new RegExp(`\\b(?:${stops})\\b`, "iu"))[0]
    .replace(/^[\s"'`]+|[\s"'`.,;:]+$/gu, "")
    .trim();
  return value;
}

function explicitCategory(message: string) {
  return titleCase(extractCueValue(
    message,
    /\b(?:category|type|cat)\b\s*(?::|=)?\s*/iu,
    "unit|rate|amount|mobile|phone|city|branch|gst|tax|email|quantity|qty",
  ));
}

function explicitUnit(message: string) {
  const normalized = normalizeText(message);
  const unit = extractCueValue(normalized, /\bunit\b\s*(?::|=|-)?\s*/iu, "category|cat|rate|amount|gst|tax|quantity|qty|description");
  const canonical = canonicalUnit(unit);
  if (canonical) return canonical;
  const spokenUnits = [
    /\b(?:sq\.?\s*(?:inch(?:es)?|inches)|sqinch|square\s+inches?)\b/iu,
    /\b(?:sq\.?\s*(?:ft|feet|foot)|sqft|square\s+feet|square\s+foot)\b/iu,
    /\b(?:sq\.?\s*(?:m|meters?|metres?)|sqm|square\s*(?:meters?|metres?))\b/iu,
    /\b(?:running\s*(?:ft|feet)|rft)\b/iu,
    /\b(?:lump\s+sum|ls)\b/iu,
    /\b(?:nos?|pieces?|pcs?|pc)\b/iu,
    /\b(?:inches?|inch|in)\b/iu,
    /\bmm\b/iu,
    /\bjob\b/iu,
    /\bservice\b/iu,
  ];
  for (const pattern of spokenUnits) {
    const match = normalized.match(pattern);
    if (match) {
      const value = canonicalUnit(match[0]);
      if (value) return value;
    }
  }
  return "";
}

function canonicalUnit(value: string) {
  const normalized = normalizeText(value).toLocaleLowerCase().replace(/[.\s-]+/g, "");
  if (/^(?:nos?|pieces?|pcs?|pc)$/.test(normalized)) return "Nos";
  if (/^(?:sqft|squarefeet|squarefoot|sqfeet|sqfoot)$/.test(normalized)) return "Sq.ft";
  if (/^(?:sqinch|sqinches|squareinch|squareinches)$/.test(normalized)) return "Sq.inch";
  if (/^(?:sqm|squaremeters?|squaremetres?)$/.test(normalized)) return "Sq.m";
  if (/^(?:inch|inches|in)$/.test(normalized)) return "Inch";
  if (normalized === "mm") return "mm";
  if (/^(?:runningft|rft|runningfeet)$/.test(normalized)) return "Running Ft";
  if (normalized === "job") return "Job";
  if (normalized === "service") return "Service";
  if (/^(?:ls|lumpsum)$/.test(normalized)) return "LS";
  return "";
}

function explicitNumber(message: string, cue: RegExp) {
  const match = cue.exec(message);
  const value = match?.[1]?.replace(/,/g, "");
  if (!value) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function explicitRate(message: string) {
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
  if (rawHindi === undefined) return null;
  const value = Number(rawHindi.replace(/,/g, ""));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function indiaToday(offsetDays = 0) {
  const date = new Date();
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  const today = new Date(Date.UTC(part("year"), part("month") - 1, part("day") + offsetDays));
  return `${today.getUTCFullYear()}-${String(today.getUTCMonth() + 1).padStart(2, "0")}-${String(today.getUTCDate()).padStart(2, "0")}`;
}

function requestedCompany(message: string, context: JarvisContextSnapshot) {
  const companies = datasetRows(context, "companies").filter((company) => company.active !== false);
  const normalizedMessage = normalizeName(message);
  const matches = companies.filter((company) => [company.companyName, company.legalName]
    .some((name) => typeof name === "string" && normalizeName(name).length > 2 && normalizedMessage.includes(normalizeName(name))));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) return null;
  const configuredDefault = context.quotationDefaults?.defaultCompanyId;
  const defaultCompany = companies.find((company) => Number(company.id) === configuredDefault || company.isDefaultQuotationCompany === true);
  if (defaultCompany) return defaultCompany;
  return companies.length === 1 ? companies[0] : null;
}

function makeProposal(
  entity: Entity,
  operation: "create" | "update",
  method: "POST" | "PUT" | "PATCH",
  summary: string,
  affected: JsonRecord,
  exactChanges: JsonRecord,
  warning?: string,
): Proposal {
  return {
    kind: "proposal",
    module: entity.module,
    operation,
    method,
    route: entity.route,
    summary,
    affected,
    exactChanges,
    preActions: [],
    nextAction: "Review this preview. It will run only after you approve it in this chat.",
    warning,
  };
}

function makeClientPreview(message: string, entity: Entity, operation: "create" | "update", context: JarvisContextSnapshot): ActionResult {
  if (operation === "create") {
    const name = extractEntityName(message, entity);
    const mobile = extractPhone(message);
    const branch = branchDetails(message);
    if (!name) {
      return answer(message,
        "What is the client or company name?",
        "Client/company ka naam kya hai?",
        "क्लाइंट या कंपनी का नाम बताइए।",
        entity.module);
    }
    const email = extractEmail(message);
    const body: JsonRecord = {
      name,
      companyName: name,
      contactPerson: titleCase(extractCueValue(message, /\b(?:contact\s+person|manager)\b\s*(?::|=)?\s*/iu, "mobile|phone|email|city|branch|address")),
      mobile,
      alternateMobile: "",
      email,
      billingAddress: branch?.address ?? "",
      city: branch?.city ?? "",
      state: "",
      pincode: "",
      gstin: "",
      pan: "",
      clientType: "Corporate",
      openingBalance: 0,
      creditLimit: 0,
      paymentTerms: "Immediate",
      notes: "",
      active: true,
    };
    return makeProposal(entity, "create", "POST", `Create client ${name}${branch ? ` — ${branch.address}` : ""}.`,
      { name, city: body.city, mobile }, body);
  }

  return updateNamedEntity(message, entity, context, "client");
}

function makeVendorPreview(message: string, entity: Entity, operation: "create" | "update", context: JarvisContextSnapshot): ActionResult {
  if (operation === "create") {
    const name = extractEntityName(message, entity);
    const phone = extractPhone(message);
    const category = explicitCategory(message)
      || DEFAULT_VENDOR_CATEGORIES.find((value) => normalizeName(message).includes(normalizeName(value)))
      || "";
    const branch = branchDetails(message);
    const missing = [
      !name ? "vendor/company name" : "",
      !phone ? "direct contact number" : "",
        !category || category === "Other" ? "a valid vendor category" : "",
    ].filter(Boolean);
    if (missing.length) {
      return answer(message,
        `To prepare the vendor preview, please provide ${missing.join(", ")}.`,
        `Vendor preview ke liye ${missing.join(", ")} bhejiye.`,
        `विक्रेता preview के लिए ${missing.join(", ")} बताइए।`,
        entity.module);
    }
    const body: JsonRecord = {
      name,
      managerName: "",
      phone,
      email: extractEmail(message),
      address: branch?.address ?? "",
      state: "",
      city: branch?.city ?? "",
      category,
      creditDays: 0,
      creditLimitAmount: 0,
      rating: 3,
      remarks: "",
      active: true,
    };
    return makeProposal(entity, "create", "POST", `Create vendor ${name}${branch ? ` — ${branch.address}` : ""}.`,
      { name, city: body.city, phone, category }, body,
      "A default 3-star rating and zero credit terms are included in this preview.");
  }
  return updateNamedEntity(message, entity, context, "vendor");
}

function makeProductPreview(message: string, entity: Entity, operation: "create" | "update", context: JarvisContextSnapshot): ActionResult {
  if (operation === "create") {
    const name = extractEntityName(message, entity);
    if (!name) {
      return answer(message,
        "What is the product name?",
        "Product ka naam kya hai?",
        "उत्पाद का नाम बताइए।",
        entity.module);
    }
    const category = explicitCategory(message) || "General";
    const unit = explicitUnit(message) || "Nos";
    const salesRate = explicitRate(message);
    const purchaseRate = explicitNumber(message, /\bpurchase\s+rate\b\s*(?:is|of|:|=|-)?\s*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/iu);
    const gst = explicitNumber(message, /\b(?:gst|tax)\b\s*(?:is|of|:|=|-)?\s*([\d.]+)\s*%?/iu);
    const hsn = extractCueValue(message, /\b(?:hsn(?:\s+code)?)\b\s*(?::|=|-)?\s*/iu, "description|category|unit|rate|gst|tax");
    const description = extractCueValue(message, /\bdescription\b\s*(?::|=|-)?\s*/iu, "category|unit|rate|gst|tax|hsn");
    const body: JsonRecord = {
      name,
      category,
      unit,
      description,
      purchaseRate: purchaseRate ?? 0,
      salesRate: salesRate ?? 0,
      gst: gst ?? 18,
      hsn,
      active: true,
      stockTracked: false,
      reorderLevel: 0,
    };
    return makeProposal(entity, "create", "POST", `Create product ${name} (${category}, ${unit}).`,
      { name, category, unit, salesRate: body.salesRate, gst: body.gst }, body);
  }
  return updateNamedEntity(message, entity, context, "product");
}

function makeExpensePreview(message: string, entity: Entity, context: JarvisContextSnapshot): ActionResult {
  const amount = explicitNumber(message, /(?:₹\s*|rs\.?\s*|inr\s*|\b(?:amount|expense)\s*(?:is|of|:|=|-)?\s*)([\d,]+(?:\.\d+)?)/iu);
  const company = requestedCompany(message, context);
  const categories = ["Office Expense", "Rent", "Electricity", "Internet", "Salary", "Transport", "Advertising", "Printing", "Software", "Maintenance", "Travel", "Miscellaneous"];
  const describedCategory = message.match(/\b(?:expense|expanse|kharcha)\s+(?:for|on)\s+([\p{L}\p{N}&' -]{2,60}?)(?=\s+(?:amount|gst|tax|date|company|vendor|paid)\b|[₹,;]|$)/iu)?.[1]?.trim() ?? "";
  const category = explicitCategory(message)
    || categories.find((value) => normalizeName(message).includes(normalizeName(value)))
    || titleCase(describedCategory)
    || "";
  if (!company || amount === null || amount <= 0 || !category) {
    const missing = [
      amount === null || amount <= 0 ? "a positive expense amount" : "",
      !category ? "expense category" : "",
      !company ? "which company should record it" : "",
    ].filter(Boolean);
    return answer(message,
      `To prepare the expense preview, please provide ${missing.join(", ")}.`,
      `Expense preview ke liye ${missing.join(", ")} batayein.`,
      `खर्च preview के लिए ${missing.join(", ")} बताइए।`,
      entity.module);
  }
  const date = explicitDate(message) ?? indiaToday();
  const gstRate = explicitNumber(message, /\b(?:gst|tax)\b\s*(?:is|of|:|=|-)?\s*([\d.]+)\s*%?/iu) ?? 0;
  const body: JsonRecord = {
    companyId: Number(company.id),
    expenseDate: date,
    category,
    description: titleCase(extractCueValue(message, /\bdescription\b\s*(?::|=|is)?\s*/iu, "amount|gst|tax|date|company"))
      || category,
    vendor: "",
    taxableAmount: amount,
    gstRate,
    taxMode: "local",
    inputGstEligible: false,
    paymentMode: "Other",
    paidAmount: 0,
    referenceNumber: "",
    notes: "",
  };
  const total = amount * (1 + gstRate / 100);
  return makeProposal(entity, "create", "POST",
    `Record ${category} expense of ₹${total.toLocaleString("en-IN")} for ${String(company.companyName ?? "the selected company")}.`,
    { category, amount: total, company: company.companyName }, body,
    gstRate === 0 ? "No GST rate was provided; this preview uses 0% GST." : undefined);
}

function explicitDate(message: string) {
  const iso = message.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
  if (iso && !Number.isNaN(Date.parse(`${iso}T00:00:00`))) return iso;
  const local = message.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (local) {
    const date = `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`;
    if (!Number.isNaN(Date.parse(`${date}T00:00:00`))) return date;
  }
  if (/\b(?:tomorrow|kal)\b|कल/iu.test(message)) return indiaToday(1);
  return null;
}

function extractPurchaseItem(message: string, excludedNames: string[] = []) {
  const match = message.match(/\b(?:item|product)\s+(?:name\s*)?(?:(?:is|called|named)\s+|[:=-]\s*)?(.+?)(?=\s+\d[\d,]*(?:\.\d+)?\s*(?:qty|quantity|pieces?|peace|pcs?|pc|nos|units?)\b|\s+\b(?:qty|quantity|rate|price|gst|tax|amount)\b|$)/iu);
  if (match?.[1]) return titleCase(match[1].replace(/[\s,;:|—-]+$/gu, "").trim());

  const quantity = /\b\d[\d,]*(?:\.\d+)?\s*(?:qty|quantity|pieces?|peace|pcs?|pc|nos|units?)\b/iu.exec(message);
  if (!quantity || quantity.index === undefined) return "";
  let candidate = message.slice(0, quantity.index);
  for (const name of excludedNames.filter(Boolean)) {
    const index = candidate.toLocaleLowerCase().indexOf(name.toLocaleLowerCase());
    if (index >= 0) candidate = `${candidate.slice(0, index)} ${candidate.slice(index + name.length)}`;
  }
  candidate = candidate
    .replace(/\b(?:purchase\s+orders?|purchases?|bills?|supplier|vendor|company|create|add|new|make|prepare|generate|record|bana(?:o|iye|do)?|banaiye|banado|please|kindly|from|for|to|of|ka|ke|ki|hai|hain|do|the|a|an)\b/giu, " ")
    .replace(/[\s,;:|()—-]+/gu, " ")
    .trim();
  return candidate && candidate.length <= 100 ? titleCase(candidate) : "";
}

function makePurchasePreview(message: string, entity: Entity, context: JarvisContextSnapshot): ActionResult {
  const company = requestedCompany(message, context);
  const suppliers = datasetRows(context, "suppliers").filter((supplier) => supplier.active !== false);
  const normalizedMessage = normalizeName(message);
  const supplierMatches = suppliers.filter((supplier) => (
    typeof supplier.name === "string"
    && normalizeName(supplier.name).length > 2
    && normalizedMessage.includes(normalizeName(supplier.name))
    && (!company || Number(supplier.companyId) === Number(company.id))
  ));
  const supplier = supplierMatches.length === 1 ? supplierMatches[0] : null;
  const itemName = extractPurchaseItem(message, [
    typeof supplier?.name === "string" ? supplier.name : "",
    typeof company?.companyName === "string" ? company.companyName : "",
  ]);
  const quantity = explicitNumber(message, /\b([\d,]+(?:\.\d+)?)\s*(?:qty|quantity|pieces?|peace|pcs?|nos|units?)\b/iu);
  const rate = explicitNumber(message, /\b(?:rate|price|at)\s*(?:is|of|:|=|-)?\s*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/iu)
    ?? explicitNumber(message, /(?:₹|rs\.?\s*)([\d,]+(?:\.\d+)?)/iu);
  if (!company || !supplier || !itemName || quantity === null || quantity <= 0 || rate === null || rate < 0) {
    const missing = [
      !company ? "which company should record it" : "",
      !supplier ? supplierMatches.length > 1 ? "which supplier" : "an existing supplier name" : "",
      !itemName ? "item/product name (use `item <name>`)" : "",
      quantity === null || quantity <= 0 ? "a positive quantity" : "",
      rate === null || rate < 0 ? "the item rate" : "",
    ].filter(Boolean);
    return answer(message,
      `To prepare the ${entity.label} preview, please provide ${missing.join(", ")}.`,
      `${entity.label} preview ke liye ${missing.join(", ")} batayein.`,
      `${entity.label} preview के लिए ${missing.join(", ")} बताइए।`,
      entity.module);
  }
  const products = datasetRows(context, "products");
  const product = products.find((entry) => typeof entry.name === "string" && normalizeName(entry.name) === normalizeName(itemName));
  const gstRate = explicitNumber(message, /\b(?:gst|tax)\b\s*(?:is|of|:|=|-)?\s*([\d.]+)\s*%?/iu)
    ?? Number(product?.gst ?? 0);
  const discountPercent = explicitNumber(message, /\bdiscount\b\s*(?:is|of|:|=|-)?\s*([\d.]+)\s*%?/iu) ?? 0;
  const unit = explicitUnit(message) || String(product?.unit ?? "Nos");
  const companyState = typeof company.state === "string" ? company.state : "";
  const supplierState = typeof supplier.state === "string" ? supplier.state : "";
  const taxMode = normalizeName(companyState) === normalizeName(supplierState) ? "local" : "interstate";
  const billDate = explicitDate(message) ?? indiaToday();
  const body: JsonRecord = {
    companyId: Number(company.id),
    supplierId: Number(supplier.id),
    billDate,
    dueDate: "",
    taxMode,
    items: [{
      productId: Number(product?.id) || null,
      productName: itemName,
      description: "",
      unit,
      quantity,
      rate,
      discountPercent,
      gstRate,
    }],
    notes: "",
  };
  const subtotal = Number(quantity) * Number(rate);
  const total = subtotal * (1 - discountPercent / 100) * (1 + gstRate / 100);
  return makeProposal(entity, "create", "POST",
    `${entity.module === "Purchase Orders" ? "Prepare" : "Record"} ${entity.label} for ${String(supplier.name)}: ${quantity} × ₹${Number(rate).toLocaleString("en-IN")} = ₹${total.toLocaleString("en-IN")}.`,
    { supplier: supplier.name, item: itemName, quantity, rate, total, company: company.companyName },
    body,
    gstRate === 0 && !product ? "No GST rate was found; this preview uses 0% GST." : undefined);
}

function makeSupplierPreview(message: string, entity: Entity, context: JarvisContextSnapshot): ActionResult {
  const name = extractEntityName(message, entity);
  const company = requestedCompany(message, context);
  if (!name || !company) {
    const missing = [!name ? "supplier name" : "", !company ? "which company should own the supplier record" : ""].filter(Boolean);
    return answer(message,
      `To prepare the supplier preview, please provide ${missing.join(", ")}.`,
      `Supplier preview ke liye ${missing.join(", ")} batayein.`,
      `Supplier preview के लिए ${missing.join(", ")} बताइए।`,
      entity.module);
  }
  const branch = branchDetails(message);
  const body: JsonRecord = {
    companyId: Number(company.id),
    name,
    legalName: name,
    contactPerson: titleCase(extractCueValue(message, /\b(?:contact\s+person|manager)\b\s*(?::|=)?\s*/iu, "mobile|phone|email|city|branch|address")),
    mobile: extractPhone(message),
    email: extractEmail(message),
    address: branch?.address ?? "",
    city: branch?.city ?? "",
    state: "",
    pincode: "",
    gstin: "",
    pan: "",
    paymentTerms: "Immediate",
    openingBalance: 0,
    openingBalanceType: "payable",
    active: true,
    notes: "",
  };
  return makeProposal(entity, "create", "POST", `Create supplier ${name} for ${String(company.companyName ?? "the selected company")}.`,
    { name, company: company.companyName, city: body.city }, body);
}

function updateNamedEntity(message: string, entity: Entity, context: JarvisContextSnapshot, type: "client" | "vendor" | "product"): ActionResult {
  const rows = datasetRows(context, entity.key);
  const normalizedMessage = normalizeName(message);
  const matches = rows.filter((record) => {
    const names = [record.name, record.companyName, record.productName]
      .filter((name): name is string => typeof name === "string")
      .map(normalizeName)
      .filter((name) => name.length >= 4);
    return names.some((name) => normalizedMessage.includes(name));
  });
  if (matches.length !== 1) {
    return answer(message,
      `Please identify one exact ${type} record by its current name or ID, then state the field and new value.`,
      `Ek exact ${type} record ka current naam ya ID, aur kaunsa field kis value se update karna hai, batayein.`,
      `कृपया ${type} का सटीक वर्तमान नाम या ID, और कौन-सा field किस नई value से update करना है, बताइए।`,
      entity.module);
  }
  const current = matches[0];
  const field = updateFieldValue(message, type);
  if (!field) {
    return answer(message,
      `Which field and new value should I use to update ${String(current.name ?? current.companyName ?? current.id)}?`,
      `${String(current.name ?? current.companyName ?? current.id)} mein kaunsa field aur nayi value update karni hai?`,
      `${String(current.name ?? current.companyName ?? current.id)} में कौन-सा field और नई value update करनी है?`,
      entity.module);
  }
  const body = { ...current, [field.key]: field.value };
  const displayName = String(current.name ?? current.companyName ?? current.id);
  return makeProposal(entity, "update", "PUT", `Update ${type} ${displayName}: ${field.label} → ${String(field.value)}.`,
    { id: current.id, name: displayName, field: field.label, value: field.value }, body);
}

function updateFieldValue(message: string, type: "client" | "vendor" | "product") {
  const fieldCues: Record<string, { key: string; label: string; pattern: RegExp; numeric?: boolean }[]> = {
    client: [
      { key: "mobile", label: "mobile", pattern: /\b(?:mobile|phone|contact\s+number)\b/iu },
      { key: "email", label: "email", pattern: /\bemail\b/iu },
      { key: "city", label: "city", pattern: /\bcity\b/iu },
      { key: "billingAddress", label: "billing address", pattern: /\b(?:billing\s+)?address\b/iu },
      { key: "gstin", label: "GSTIN", pattern: /\bgstin\b/iu },
      { key: "contactPerson", label: "contact person", pattern: /\b(?:contact\s+person|manager)\b/iu },
    ],
    vendor: [
      { key: "phone", label: "phone", pattern: /\b(?:phone|mobile|contact\s+number)\b/iu },
      { key: "email", label: "email", pattern: /\bemail\b/iu },
      { key: "city", label: "city", pattern: /\bcity\b/iu },
      { key: "address", label: "address", pattern: /\baddress\b/iu },
      { key: "category", label: "category", pattern: /\bcategory\b/iu },
      { key: "managerName", label: "manager", pattern: /\bmanager\b/iu },
    ],
    product: [
      { key: "purchaseRate", label: "purchase rate", pattern: /\bpurchase\s+rate\b/iu, numeric: true },
      { key: "salesRate", label: "sales rate", pattern: /\b(?:(?:sales\s+)?rate|red|rat|price|cost)\b/iu, numeric: true },
      { key: "category", label: "category", pattern: /\b(?:category|cat)\b/iu },
      { key: "unit", label: "unit", pattern: /\b(?:unit|unite)\b/iu },
      { key: "gst", label: "GST rate", pattern: /\b(?:gst|tax)\b/iu, numeric: true },
      { key: "description", label: "description", pattern: /\bdescription\b/iu },
    ],
  };
  const cues = fieldCues[type].map((field) => ({ field, match: field.pattern.exec(message) }))
    .filter((entry): entry is { field: (typeof fieldCues)[string][number]; match: RegExpExecArray } => Boolean(entry.match))
    .sort((left, right) => (left.match.index ?? 0) - (right.match.index ?? 0));
  const selected = cues[0];
  if (!selected || selected.match.index === undefined) return null;
  const rawValue = message.slice(selected.match.index + selected.match[0].length)
    .replace(/^\s*(?:to|as|is|:|=|-)\s*/iu, "")
    .split(/\b(?:and|but|please|then)\b/iu)[0]
    .replace(/[\s,;:]+$/gu, "")
    .trim();
  if (selected.field.key === "mobile" || selected.field.key === "phone") {
    const value = extractPhone(message);
    return value ? { key: selected.field.key, label: selected.field.label, value } : null;
  }
  if (selected.field.key === "email") {
    const value = extractEmail(message);
    return value ? { key: selected.field.key, label: selected.field.label, value } : null;
  }
  if (selected.field.numeric) {
    if (selected.field.key === "salesRate") {
      const value = explicitRate(message);
      return value === null ? null : { key: selected.field.key, label: selected.field.label, value };
    }
    const value = Number(rawValue.match(/[\d,]+(?:\.\d+)?/)?.[0]?.replace(/,/g, ""));
    return Number.isFinite(value) ? { key: selected.field.key, label: selected.field.label, value } : null;
  }
  if (selected.field.key === "unit") {
    const value = canonicalUnit(rawValue);
    return value ? { key: selected.field.key, label: selected.field.label, value } : null;
  }
  return rawValue ? { key: selected.field.key, label: selected.field.label, value: titleCase(rawValue) } : null;
}

function makeTaskPreview(message: string, entity: Entity, context: JarvisContextSnapshot, operation: "create" | "update"): ActionResult {
  if (operation === "update") {
    const rows = datasetRows(context, entity.key);
    const normalizedMessage = normalizeName(message);
    const matches = rows.filter((task) => (
      [task.title, task.taskNumber].some((value) => typeof value === "string" && normalizeName(value).length > 3 && normalizedMessage.includes(normalizeName(value)))
    ));
    if (matches.length !== 1) {
      return answer(message,
        "Please name one exact task (or task number) and include the field and new value.",
        "Ek exact task ka naam ya task number, field aur nayi value batayein.",
        "एक सटीक task का नाम या task number, field और नई value बताइए।",
        entity.module);
    }
    const task = matches[0];
    const statusMatch = message.match(/\b(?:status|mark|set)\b\s*(?:to|as|is|:|=|-)?\s*(not\s+started|assigned|in\s+progress|on\s+hold|pending\s+approval|completed|cancelled)\b/iu);
    const progress = explicitNumber(message, /\bprogress\b\s*(?:to|as|is|:|=|-)?\s*(\d{1,3})\s*%?/iu);
    const remarks = extractCueValue(message, /\bremarks?\b\s*(?:to|as|is|:|=|-)?\s*/iu, "status|progress|deadline");
    const exactChanges: JsonRecord = { id: String(task.id) };
    if (statusMatch) {
      const status = statusMatch[1].replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());
      exactChanges.status = status;
      if (status === "Completed") exactChanges.progress = 100;
    } else if (progress !== null) {
      exactChanges.progress = progress;
    } else if (remarks) {
      exactChanges.remarks = remarks;
    } else {
      return answer(message,
        "State the task status, progress percentage, or remarks you want to update.",
        "Task ka naya status, progress percentage, ya remarks batayein.",
        "Task का नया status, progress percentage या remarks बताइए।",
        entity.module);
    }
    const detail = Object.entries(exactChanges).filter(([key]) => key !== "id").map(([key, value]) => `${key}: ${String(value)}`).join(", ");
    return makeProposal(entity, "update", "PATCH", `Update task ${String(task.title ?? task.taskNumber)} (${detail}).`,
      { id: task.id, title: task.title, taskNumber: task.taskNumber }, exactChanges);
  }
  const titleMatch = message.match(/\b(?:task|work\s+item|project)\s+(?:title\s*)?(?:(?:is|called|named)\s+|[:=-]\s*)?["']?(.+?)["']?(?=\s+\b(?:description|category|department|assignee|assigned|priority|deadline|due|start\s+date|client)\b|[,;]|$)/iu);
  const title = titleCase(titleMatch?.[1]?.replace(/\b(?:create|add|new|make|prepare|generate|record|bana|do|task)\b/giu, " ").trim() ?? "");
  const description = titleCase(extractCueValue(message, /\bdescription\b\s*(?::|=|is)?\s*/iu, "category|department|assignee|assigned|priority|deadline|due|start|client|project"));
  const department = titleCase(extractCueValue(message, /\bdepartment\b\s*(?::|=|is)?\s*/iu, "category|assignee|assigned|priority|deadline|due|start|description|client|project"));
  const categoryValue = explicitCategory(message);
  const categories = ["Design", "Printing", "Installation", "Fabrication", "Purchase", "Accounts", "Maintenance", "Client Follow-up", "Other"];
  const category = categories.find((value) => normalizeName(value) === normalizeName(categoryValue))
    ?? categories.find((value) => normalizeName(message).includes(normalizeName(value)))
    ?? "Other";
  const deadline = explicitDate(message);
  const assigneeName = extractCueValue(message, /\b(?:assignee|assigned\s+to|assign\s+to|worker|employee)\b\s*(?::|=|is|to)?\s*/iu, "description|department|category|priority|deadline|due|start|client|project");
  const normalizedAssignee = normalizeName(assigneeName);
  const workers = readInstallationUsers().filter((user) => user.role === "worker" && user.active);
  const assignees = normalizedAssignee
    ? workers.filter((user) => normalizeName(user.name) === normalizedAssignee
      || normalizeName(user.name).includes(normalizedAssignee)
      || normalizedAssignee.includes(normalizeName(user.name)))
    : [];
  const assignee = assignees.length === 1 ? assignees[0] : null;
  const clients = datasetRows(context, "clients");
  const clientMatches = clients.filter((client) => [client.name, client.companyName]
    .some((value) => typeof value === "string" && normalizeName(value).length > 2 && normalizeName(message).includes(normalizeName(value))));
  const client = clientMatches.length === 1 ? clientMatches[0] : null;
  const missing = [
    !title ? "task title" : "",
    !description ? "task description" : "",
    !department ? "department" : "",
    !deadline ? "deadline" : "",
    !assignee ? assignees.length > 1 ? "one unambiguous active worker's name" : "an active worker's name to assign the task to" : "",
  ].filter(Boolean);
  if (!title || !description || !department || !deadline || !assignee) {
    return answer(message,
      `I captured${title ? ` “${title}”` : " the task"}${description ? " and its description" : ""}${department ? ` for ${department}` : ""}. To prepare the approval preview, please provide ${missing.join(", ")}.`,
      `${title ? `“${title}” task` : "Task"} ki di hui details capture kar li hain. Approval preview ke liye ${missing.join(", ")} bhejiye.`,
      `${title ? `“${title}” task` : "Task"} की दी गई details capture की हैं। Approval preview के लिए ${missing.join(", ")} बताइए।`,
      entity.module);
  }

  const body: JsonRecord = {
    title,
    description,
    category,
    clientId: client ? Number(client.id) : null,
    projectId: null,
    assignedToId: assignee.id,
    department,
    priority: "Medium",
    status: "Not Started",
    startDate: indiaToday(),
    deadline,
    progress: 0,
    remarks: "",
  };
  return makeProposal(entity, "create", "POST", `Create task “${title}” for ${assignee.name}, due ${deadline}.`,
    { title, description, department, assignee: assignee.name, client: client?.name ?? client?.companyName ?? "" }, body,
    `Category defaults to ${category}; priority defaults to Medium and status to Not Started. Start date defaults to today.`);
}

function fallbackForAction(message: string, entity: Entity | null): ActionResult {
  if (!entity) {
    return answer(message,
      "I can prepare an approval preview. Which ERP module and record should I change, and what exact values should it use?",
      "Approval preview bana dunga. Kaunsa ERP module/record aur kaunsi exact values chahiye?",
      "मैं approval preview बना सकता हूँ। किस ERP module/record में कौन-सी exact values चाहिए?",
      "JARVIS");
  }
  if (entity.key === "invoices" || entity.key === "quotations") {
    return answer(message,
      `To prepare the ${entity.label} preview, include the client, item/product, quantity or dimensions, and rate. I will calculate the totals before asking for approval.`,
      `${entity.label} preview ke liye client, item/product, quantity ya dimensions, aur rate bhejiye. Approval se pehle main total calculate karunga.`,
      `${entity.label} preview के लिए client, item/product, quantity या dimensions, और rate बताइए। Approval से पहले मैं total calculate कर दूँगा।`,
      entity.module);
  }
  return answer(message,
    `I recognized a ${entity.label} action in ${entity.module}. Please include the record name or ID and the exact fields and values so I can prepare a safe approval preview.`,
    `${entity.module} ke ${entity.label} action ke liye record ka naam/ID aur exact fields/values bhejiye; main approval preview bana dunga.`,
    `${entity.module} के ${entity.label} action के लिए record का नाम/ID और exact fields/values बताइए; मैं सुरक्षित approval preview तैयार कर दूँगा।`,
    entity.module);
}

export function buildJarvisActionPreview(message: string, context: JarvisContextSnapshot): ActionResult | null {
  const normalizedMessage = normalizeText(message);
  const operation = detectOperation(normalizedMessage);
  if (!operation) return null;
  const entity = detectEntity(normalizedMessage);
  if (!entity) return fallbackForAction(message, null);
  if (entity.key === "clients") return makeClientPreview(normalizedMessage, entity, operation, context);
  if (entity.key === "vendors") return makeVendorPreview(normalizedMessage, entity, operation, context);
  if (entity.key === "suppliers" && operation === "create") return makeSupplierPreview(normalizedMessage, entity, context);
  if (entity.key === "products") return makeProductPreview(normalizedMessage, entity, operation, context);
  if (entity.key === "expenses" && operation === "create") return makeExpensePreview(normalizedMessage, entity, context);
  if ((entity.key === "purchases" || entity.key === "purchaseOrders") && operation === "create") return makePurchasePreview(normalizedMessage, entity, context);
  if (entity.key === "workManagement") return makeTaskPreview(normalizedMessage, entity, context, operation);
  return fallbackForAction(normalizedMessage, entity);
}

export function buildJarvisActionFallback(message: string, context: JarvisContextSnapshot): ActionResult | null {
  const result = buildJarvisActionPreview(message, context);
  if (result) return result;
  const normalizedMessage = normalizeText(message);
  if (!detectOperation(normalizedMessage)) return null;
  return fallbackForAction(normalizedMessage, detectEntity(normalizedMessage));
}
