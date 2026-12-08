import { readCompanies, readQuotationSettings } from "@/lib/company-data";
import { readRecords } from "@/lib/accounting-store";
import { companyForMessage, financialReadAnswer } from "@/lib/jarvis-financial-summary";

export type JarvisContextDataset = {
  totalRecords: number;
  matchingRecords?: number;
  includedRecords: number;
  records: unknown[];
};

export type JarvisContextSnapshot = {
  modules: string[];
  includedRecords: number;
  records: Record<string, JarvisContextDataset>;
  financialSummary?: {
    answer: string;
    sources: string[];
  };
  quotationDefaults?: {
    defaultCompanyId: number;
    defaultTemplateId: string;
  };
};

type ContextSource = {
  key: string;
  label: string;
  fileNames: readonly string[];
  terms: readonly string[];
};

const sources: readonly ContextSource[] = [
  { key: "companies", label: "Companies", fileNames: [], terms: ["company", "companies", "business", "firm", "legal entity", "कंपनी"] },
  { key: "clients", label: "Clients", fileNames: ["clients.json"], terms: ["client", "clients", "customer", "customers", "ग्राहक", "क्लाइंट"] },
  { key: "products", label: "Products", fileNames: ["products.json"], terms: ["product", "products", "item", "उत्पाद"] },
  { key: "inventoryAdjustments", label: "Inventory", fileNames: ["stock-adjustments.json"], terms: ["inventory", "stock", "item", "स्टॉक"] },
  { key: "quotations", label: "Quotations", fileNames: ["quotations.json"], terms: ["quotation", "quotations", "quote", "estimate", "profit", "loss", "financial", "finance", "कोटेशन", "क्वोटेशन"] },
  { key: "invoices", label: "Invoices", fileNames: ["invoices.json"], terms: ["invoice", "invoices", "inv", "bill", "bills", "billing", "sale", "sales", "revenue", "turnover", "profit", "loss", "p&l", "pnl", "net profit", "gross profit", "margin", "payment", "payments", "pending", "overdue", "receivable", "outstanding", "balance", "financial", "finance", "चालान", "बिल", "बिक्री", "आय"] },
  { key: "purchases", label: "Purchases", fileNames: ["purchases.json"], terms: ["purchase", "purchases", "buy", "supplier bill", "vendor bill", "payable", "profit", "loss", "financial", "finance", "खरीद"] },
  { key: "purchaseOrders", label: "Purchase orders", fileNames: ["purchase-orders.json"], terms: ["purchase order", "purchase orders", "po", "खरीद आदेश"] },
  { key: "purchaseReturns", label: "Purchase returns", fileNames: ["purchase-returns.json"], terms: ["purchase return", "purchase returns", "supplier return", "वापसी"] },
  { key: "expenses", label: "Expenses", fileNames: ["expenses.json"], terms: ["expense", "expenses", "cost", "spend", "overhead", "profit", "loss", "financial", "finance", "खर्च", "व्यय"] },
  { key: "payments", label: "Payments", fileNames: ["payments.json"], terms: ["payment", "payments", "receipt", "cash flow", "cashflow", "pending", "overdue", "profit", "loss", "financial", "finance", "भुगतान", "पेमेंट"] },
  { key: "paymentFollowups", label: "Payment follow-ups", fileNames: ["payment-followups.json"], terms: ["payment follow-up", "payment followups", "follow-up", "follow up", "reminder", "फॉलोअप"] },
  { key: "suppliers", label: "Suppliers", fileNames: ["suppliers.json"], terms: ["supplier", "suppliers", "आपूर्तिकर्ता"] },
  { key: "vendors", label: "Vendors", fileNames: ["vendors.json"], terms: ["vendor", "vendors", "विक्रेता"] },
  { key: "gst", label: "GST and tax", fileNames: ["gst-opening-itc.json", "gst-return-filings.json", "gst-itc-matches.json"], terms: ["gst", "tax", "itc", "gstr", "जीएसटी", "टैक्स"] },
  { key: "crmSales", label: "CRM and sales", fileNames: ["crm-sales-records.json"], terms: ["crm", "lead", "leads", "pipeline", "crm sales", "लीड"] },
  { key: "hrm", label: "HRM", fileNames: ["hrm-records.json"], terms: ["hrm", "human resources", "employee", "employees", "staff", "salary", "attendance", "कर्मचारी", "वेतन"] },
  { key: "workManagement", label: "Work management", fileNames: ["work-management-tasks.json"], terms: ["work", "work management", "task", "tasks", "assignment", "कार्य", "टास्क"] },
  { key: "bossMeetings", label: "Boss Meetings", fileNames: ["boss-meetings.json"], terms: ["meeting", "meetings", "appointment", "schedule", "scheduled", "boss meeting", "calendar", "reminder", "reminders", "alert", "alerts", "baithak", "बैठक", "मीटिंग", "रिमाइंडर"] },
  { key: "tracking", label: "Tracking", fileNames: ["tracking-records.json"], terms: ["tracking", "track", "progress", "where is", "ट्रैक", "स्थिति"] },
  { key: "finalWorkRecords", label: "Final work records", fileNames: ["final-work-records.json"], terms: ["final work", "work certificate", "completion record", "समापन कार्य"] },
  { key: "siteSurveys", label: "Site surveys", fileNames: ["site-surveys.json"], terms: ["site survey", "survey", "rekky", "site visit", "साइट सर्वे", "रिक्की"] },
  { key: "installations", label: "Screen installations", fileNames: ["new-installations.json"], terms: ["installation", "installations", "screen install", "new screen", "इंस्टॉलेशन"] },
  { key: "serviceTickets", label: "Service tickets", fileNames: ["service-tickets.json"], terms: ["service ticket", "service", "complaint", "repair", "सर्विस", "शिकायत"] },
  { key: "amc", label: "LED screen AMC", fileNames: ["amc-records.json"], terms: ["amc", "amcs", "led amc", "screen amc", "maintenance contract", "एएमसी"] },
  { key: "gsbAmc", label: "GSB sign board AMC", fileNames: ["gsb-amc-records.json"], terms: ["gsb", "gsb amc", "sign board amc", "signboard amc", "जीएसबी"] },
];

const intentAliases: Record<string, string> = {
  profti: "profit",
  profitt: "profit",
  munafa: "profit",
  nuksan: "loss",
  kharcha: "expense",
  kharch: "expense",
  expanse: "expense",
  expence: "expense",
  expences: "expenses",
  purchse: "purchase",
  purchaes: "purchases",
  pruchase: "purchase",
  payemnt: "payment",
  paymnt: "payment",
  payemnts: "payments",
  invioce: "invoice",
  invoce: "invoice",
  invocie: "invoice",
  inv: "invoice",
  qoution: "quotation",
  qoiution: "quotation",
  qtoution: "quotation",
  qoutation: "quotation",
  qutation: "quotation",
  quation: "quotation",
  quotaton: "quotation",
  certicate: "certificate",
  regioan: "regional",
  regiona: "regional",
  bhoal: "bhopal",
  hbopal: "bhopal",
  vender: "vendor",
  vendr: "vendor",
  clinet: "client",
  cliet: "client",
  party: "client",
  meetin: "meeting",
  appointment: "meeting",
  project: "work",
  prodcut: "product",
  प्रोडक्ट: "product",
  unite: "unit",
  compny: "company",
  comapny: "company",
  wrok: "work",
  क्रिएट: "create",
  बनाओ: "create",
  बना: "create",
  बनादो: "create",
  बनाइए: "create",
  बनाए: "create",
  कोटेशन: "quotation",
  क्वोटेशन: "quotation",
  इनवॉइस: "invoice",
  चालान: "invoice",
  केनरा: "canara",
  बैंक: "bank",
  ऑफ: "of",
  इंडिया: "india",
  स्टेट: "state",
  एसबीआई: "state bank of india",
  पंजाब: "punjab",
  नेशनल: "national",
  यूनियन: "union",
  एचडीएफसी: "hdfc",
  आईसीआईसीआई: "icici",
  जोनल: "zonal",
  रीजनल: "regional",
  ऑफिस: "office",
  कैटेगरी: "category",
  बिफोर: "before",
  ब्रांच: "branch",
  साइट: "site",
  भोपाल: "bhopal",
  इंदौर: "indore",
  एलईडी: "led",
  स्क्रीन: "screen",
  ग्लो: "glow",
  साइन: "sign",
  बोर्ड: "board",
  ऐक्रेलिक: "acrylic signage",
  विनाइल: "vinyl",
  फ्लेक्स: "flex",
  रूपीस: "rupees",
  रूपए: "rupees",
  रुपए: "rupees",
  रुपये: "rupees",
  रुपया: "rupees",
  रेट: "rate",
  रेड: "rate",
  जीएसटी: "gst",
  टैक्स: "tax",
  वर्ग: "square",
  फीट: "feet",
  फुट: "feet",
  पीस: "pieces",
  नग: "nos",
  रनिंग: "running",
  इंच: "inch",
  एमएम: "mm",
  जॉब: "job",
  सर्विस: "service",
  यूनिट: "unit",
  स्क्वायर: "square",
};

const ignoredSearchTerms = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "could", "do", "for", "from",
  "give", "has", "have", "help", "how", "i", "in", "is", "it", "kindly", "me", "my", "of",
  "on", "or", "please", "show", "some", "summarise", "summarize", "tell", "the", "to", "what", "when", "where",
  "which", "who", "with", "would", "you", "your", "all", "any", "data", "details", "list",
  "many", "record", "records", "report", "reports", "summary", "overview", "overall", "status", "total", "count",
  "today", "yesterday", "this", "current", "latest", "recent", "month", "monthly", "year",
  "week", "day", "management", "balance", "balances", "hand", "due", "aaj", "ka", "ki", "ke",
  "hai", "hain", "kya", "dikhao", "batao", "bataye", "kitni", "wise", "companywise", "mujhe", "mera", "meri", "mere",
]);

const statusSearchTerms = new Set(["active", "due", "overdue", "paid", "pending", "unpaid"]);
const ignoredModuleTerms = new Set(sources
  .flatMap((source) => source.terms.flatMap(tokenize))
  .filter((term) => !statusSearchTerms.has(term)));

const sensitiveKeyPattern = /aadhaar|aadhar|(?:^|[_-])(?:pin|password|token|secret)(?:hash|salt)?(?:$|[_-])|receipt.?data|attachment.?data|document.?data|image.?data|base64|letterhead|logo|storage.?key|idempotency.?key|account.?number|ifsc|upi|bank.?name/i;
const writeIntentPattern = /\b(create|add|new|naya|nayi|make|prepare|generate|update|edit|delete|cancel|record|assign|move|mark|change|bana|banao|banaye|jod|jodo|hatao|badlo|daalo)\b|(?:^|\s)ad\s+(?:kare|karo|kar)\b|क्रिएट|बन(?:ाओ|ाइए|ा|ाएं)|तैयार|जोड़ो|जोडो|अपडेट|बदल|हटाओ|रद्द|दर्ज|सौंप|नियुक्त/iu;
const meetingWriteIntentPattern = /\b(?:schedule|reschedule|postpone|book|arrange|complete|finish|fix|set|rakh)\b/iu;
const maxRowsPerModule = 8;
const maxArrayItems = 6;
const maxStringLength = 180;
const maxContextCharacters = 40_000;
const companyScopedSources = new Set(["invoices", "quotations", "purchases", "expenses", "payments", "bossMeetings"]);

export function normalizeJarvisIntent(value: string): string {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[\p{L}\p{M}\p{N}]+/gu, (word) => intentAliases[word] ?? word);
}

function tokenize(value: string): string[] {
  return normalizeJarvisIntent(value).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function termMatches(messageTokens: readonly string[], term: string): boolean {
  const termTokens = tokenize(term);
  if (!termTokens.length || termTokens.length > messageTokens.length) return false;
  return messageTokens.some((_, start) => termTokens.every((token, offset) => messageTokens[start + offset] === token));
}

function publicObject(value: unknown, depth = 0): unknown {
  if (depth >= 5) return undefined;
  if (typeof value === "string") {
    return value.length > maxStringLength ? `${value.slice(0, maxStringLength)}...` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, maxArrayItems).map((entry) => publicObject(entry, depth + 1));
  }
  if (!value || typeof value !== "object") return value;
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (sensitiveKeyPattern.test(key)) continue;
    const safeEntry = publicObject(entry, depth + 1);
    if (safeEntry !== undefined) result[key] = safeEntry;
  }
  return result;
}

function searchableText(value: unknown, depth = 0): string {
  if (depth >= 5 || value == null) return "";
  if (typeof value === "string") return value.slice(0, maxStringLength).toLocaleLowerCase();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.slice(0, maxArrayItems).map((entry) => searchableText(entry, depth + 1)).join(" ");
  }
  if (typeof value !== "object") return "";
  return Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !sensitiveKeyPattern.test(key))
    .map(([key, entry]) => `${key} ${searchableText(entry, depth + 1)}`)
    .join(" ")
    .toLocaleLowerCase();
}

function recordDate(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const record = value as Record<string, unknown>;
  for (const key of ["invoiceDate", "quotationDate", "paymentDate", "expenseDate", "billDate", "date", "workStartDate", "createdAt", "updatedAt"]) {
    if (typeof record[key] === "string") return record[key] as string;
  }
  return "";
}

function compactRecords(records: unknown[], message: string) {
  const requestsRecordList = /\b(?:list|show|display|all|records?|names?|details|dikhao|batao)\b|सूची|दिखाओ|बताओ|लिस्ट/iu.test(message);
  const searchTerms = [...new Set(tokenize(message).filter((term) => (
    (term.length >= 3 || /^\d{3,}$/.test(term))
    && !ignoredSearchTerms.has(term)
    && !ignoredModuleTerms.has(term)
  )))];
  const ranked = records.map((record, index) => {
    const text = searchableText(record);
    const searchable = new Set(tokenize(text));
    const compactSearchable = normalizeJarvisIntent(text).replace(/[^\p{L}\p{N}]/gu, "");
    const score = searchTerms.reduce((total, term) => (
      total + (searchable.has(term) || (term.length >= 5 && compactSearchable.includes(term)) ? 1 : 0)
    ), 0);
    return { record, score, date: recordDate(record), index };
  });
  const matching = searchTerms.length ? ranked.filter((entry) => entry.score > 0) : ranked;
  const selectedRecords = requestsRecordList && matching.length === 0 ? ranked : matching;
  const selected = selectedRecords
    .sort((left, right) => right.score - left.score || right.date.localeCompare(left.date) || right.index - left.index)
    .slice(0, maxRowsPerModule)
    .map((entry) => publicObject(entry.record));

  return {
    totalRecords: records.length,
    matchingRecords: searchTerms.length ? matching.length : undefined,
    includedRecords: selected.length,
    records: selected,
  };
}

function selectedSources(message: string): ContextSource[] {
  const messageTokens = tokenize(message);
  const selected = new Set(sources.filter((source) => source.terms.some((term) => termMatches(messageTokens, term))).map((source) => source.key));
  const isWriteIntent = writeIntentPattern.test(message)
    || (selected.has("bossMeetings") && meetingWriteIntentPattern.test(message));
  const isBroadReport = ["dashboard", "report", "reports", "overview", "summary", "erp"].some((term) => termMatches(messageTokens, term));

  if (isBroadReport && selected.size === 0) {
    for (const key of ["invoices", "purchases", "purchaseReturns", "expenses", "payments", "paymentFollowups", "quotations", "gst", "workManagement", "tracking", "finalWorkRecords"]) {
      selected.add(key);
    }
  }

  if (isWriteIntent && (selected.has("invoices") || selected.has("quotations"))) {
    selected.add("companies");
    selected.add("clients");
    selected.add("products");
  }
  if (isWriteIntent && (selected.has("purchases") || selected.has("purchaseOrders"))) {
    selected.add("companies");
    selected.add("suppliers");
    selected.add("vendors");
    selected.add("products");
  }
  if (isWriteIntent && selected.has("expenses")) selected.add("companies");
  if (isWriteIntent && selected.has("workManagement")) selected.add("clients");
  if (isWriteIntent && selected.has("payments")) selected.add("invoices");
  if (isWriteIntent && selected.has("paymentFollowups")) {
    selected.add("invoices");
    selected.add("clients");
  }
  if (isWriteIntent && selected.has("bossMeetings")) {
    selected.add("companies");
    selected.add("clients");
    selected.add("finalWorkRecords");
  }

  return sources.filter((source) => selected.has(source.key));
}

function sourceRecords(source: ContextSource, quotationSettings?: ReturnType<typeof readQuotationSettings>): unknown[] {
  if (source.key === "companies") {
    return readCompanies().map((company) => ({
      id: company.id,
      code: company.code,
      companyName: company.companyName,
      businessType: company.businessType,
      state: company.state,
      gstin: company.gstin,
      active: company.active,
      isDefaultQuotationCompany: company.id === quotationSettings?.defaultCompanyId,
    }));
  }
  return source.fileNames.flatMap((fileName) => readRecords<unknown>(fileName));
}

export function jarvisContext(message: string): JarvisContextSnapshot {
  const selected = selectedSources(message);
  const isWriteIntent = writeIntentPattern.test(message)
    || (selected.some((source) => source.key === "bossMeetings") && meetingWriteIntentPattern.test(message));
  const financialSummary = financialReadAnswer(message);
  const quotationSettings = selected.some((source) => source.key === "companies" || source.key === "quotations")
    ? readQuotationSettings()
    : undefined;
  const company = companyForMessage(message);
  const records = Object.fromEntries(selected.map((source) => {
    const companyScoped = Boolean(company && companyScopedSources.has(source.key));
    const moduleRecords = sourceRecords(source, quotationSettings);
    const filteredRecords = companyScoped
      ? moduleRecords.filter((record) => (
        Boolean(record)
        && typeof record === "object"
        && !Array.isArray(record)
        && Number((record as Record<string, unknown>).companyId) === company.id
      ))
      : moduleRecords;
    return [
      source.key,
      compactRecords(filteredRecords, source.key === "companies" || companyScoped || (source.key === "bossMeetings" && isWriteIntent) ? "" : message),
    ];
  })) as Record<string, JarvisContextDataset>;

  while (JSON.stringify(records).length > maxContextCharacters) {
    const largest = Object.values(records).sort((left, right) => (
      JSON.stringify(right.records).length - JSON.stringify(left.records).length
    ))[0];
    if (!largest || largest.records.length <= 1) break;
    largest.records.pop();
    largest.includedRecords = largest.records.length;
  }

  const includedRecords = Object.values(records).reduce((total, entry) => (
    total + entry.includedRecords
  ), 0);

  return {
    modules: selected.map((source) => source.label),
    includedRecords,
    records,
    financialSummary: financialSummary
      ? { answer: financialSummary.answer, sources: financialSummary.sources }
      : undefined,
    quotationDefaults: quotationSettings
      ? {
        defaultCompanyId: quotationSettings.defaultCompanyId,
        defaultTemplateId: quotationSettings.defaultTemplateId,
      }
      : undefined,
  };
}
