import fs from "fs";
import path from "path";
import { branchKeyForRecord, workerCanAccessRecord, workerHasModulePermission } from "@/lib/worker-access";
import { readCustomWorkerModules, type CustomWorkerModule } from "@/lib/custom-worker-modules";
import { documentItemSearchText } from "@/lib/document-item-search";
import { ERP_MODULES } from "@/lib/worker-modules";
import type { InstallationSession } from "@/lib/types/installation-user";
import type { WorkerModuleId } from "@/lib/types/worker-access";

export type GlobalSearchItem = {
  id: string;
  title: string;
  subtitle: string;
  href: string;
};

export type GlobalSearchResults = {
  pages: GlobalSearchItem[];
  records: GlobalSearchItem[];
};

type SearchPage = {
  id: string;
  title: string;
  href: string;
  keywords: string;
  moduleId?: WorkerModuleId;
  adminOnly?: boolean;
};

type SearchStore = {
  filename: string;
  records: unknown[];
  moduleId?: WorkerModuleId;
  href: string;
  adminOnly?: boolean;
};

type StoreRoute = {
  href: string;
  moduleId?: WorkerModuleId;
  adminOnly?: boolean;
};

const dataDirectory = process.env.TRUST_CORE_DATA_DIR
  ? path.resolve(process.env.TRUST_CORE_DATA_DIR)
  : path.join(process.cwd(), "data");

const aliasWords: Record<string, string> = {
  qoutation: "quotation",
  quotiaon: "quotation",
  quotatoin: "quotation",
  invoce: "invoice",
  inovice: "invoice",
  expence: "expense",
  suppler: "supplier",
  traking: "tracking",
  finace: "finance",
  discription: "description",
};

const storeRouteAliases: Record<string, string> = {
  "boss-meetings.json": "/operations",
  "credit-notes.json": "/invoices",
  "final-work-records.json": "/final-work-records",
  "gst-itc-matches.json": "/gst",
  "gst-opening-itc.json": "/gst",
  "gst-return-filings.json": "/gst",
  "installation-users.json": "/",
  "jarvis-audit.json": "/operations",
  "jarvis-pending.json": "/operations",
  "new-installations.json": "/installations",
  "oplis_officers.json": "/oplis",
  "oplis-officers.json": "/oplis",
  "oplis-users.json": "/oplis",
  "payment-followups.json": "/accounts-finance",
  "sales-returns.json": "/invoices",
  "service-tickets.json": "/service-management",
  "site-surveys.json": "/site-survey/new",
  "stock-adjustments.json": "/inventory",
  "site-survey-id-sequences.json": "/site-survey/new",
  "tracking-records.json": "/tracking",
  "vendor-categories.json": "/vendors",
};

const sensitiveField = /password|passwd|pin|secret|hash|salt|token|credential|private.?key|api.?key|signature|base64|binary|file.?content|authorization|^content$/i;
const ignoredDataFiles = new Set(["custom-worker-modules.json", "installation-recovery.json"]);
const suffixWords = new Set([
  "record", "records", "data", "item", "items", "task", "tasks", "activity", "activities",
  "attachment", "attachments", "notification", "notifications", "setting", "settings",
  "sequence", "sequences", "match", "matches", "filing", "filings",
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeInternalHref(value: string): string | null {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value, "http://internal.invalid");
    return url.origin === "http://internal.invalid" ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch {
    return null;
  }
}

function safeInternalPath(value: string): string | null {
  const href = safeInternalHref(value);
  if (!href) return null;
  return new URL(href, "http://internal.invalid").pathname;
}

function routeMatches(pathname: string, route: string): boolean {
  return pathname === route || (route !== "/" && pathname.startsWith(`${route}/`));
}

function moduleForPath(pathname: string, customModules: CustomWorkerModule[]): WorkerModuleId | undefined {
  if (pathname === "/accounts-finance" || pathname.startsWith("/accounts-finance/")
    || pathname === "/gst" || pathname.startsWith("/gst/")) return "accounts-finance";
  const customModule = customModules.find((custom) => {
    const href = safeInternalPath(custom.href);
    return href !== null && routeMatches(pathname, href);
  });
  if (customModule) return customModule.id;
  return ERP_MODULES.find((erpModule) => {
    const href = safeInternalPath(erpModule.href);
    return href !== null && routeMatches(pathname, href);
  })?.id;
}

function moduleLabel(moduleId: WorkerModuleId | undefined, customModules: CustomWorkerModule[]): string {
  if (!moduleId) return "";
  return ERP_MODULES.find((erpModule) => erpModule.id === moduleId)?.label
    ?? customModules.find((custom) => custom.id === moduleId)?.label
    ?? "";
}

function humanize(value: string): string {
  return value
    .replace(/^\[|\]$/g, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toLocaleUpperCase());
}

function collectPageFiles(directory: string, found: string[] = []): string[] {
  if (!fs.existsSync(directory)) return found;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "api") continue;
      collectPageFiles(entryPath, found);
    } else if (/^page\.(tsx?|jsx?)$/i.test(entry.name)) {
      found.push(entryPath);
    }
  }
  return found;
}

function discoverPages(customModules: CustomWorkerModule[]): SearchPage[] {
  const pages = new Map<string, SearchPage>();
  const addPage = (hrefValue: string, title: string, keywords = "", adminOnly = false) => {
    const href = safeInternalHref(hrefValue);
    const routePath = href ? safeInternalPath(href) : null;
    if (!href || !routePath || routePath === "/login") return;
    const moduleId = moduleForPath(routePath, customModules);
    const existing = pages.get(routePath);
    if (existing) {
      existing.keywords = `${existing.keywords} ${title} ${keywords}`.trim();
      return;
    }
    pages.set(routePath, {
      id: `page:${routePath}`,
      title,
      href,
      keywords,
      ...(moduleId ? { moduleId } : {}),
      ...(adminOnly ? { adminOnly: true } : {}),
    });
  };

  for (const erpModule of ERP_MODULES) addPage(erpModule.href, erpModule.label, `${erpModule.id} ${erpModule.href}`);
  for (const customModule of customModules) addPage(customModule.href, customModule.label, `${customModule.id} ${customModule.href}`);
  addPage("/crm-sales", "Calling & Follow-ups", "crm sales lead bank branch landlord bm follow-up calling");

  const appDirectory = path.join(process.cwd(), "app");
  for (const file of collectPageFiles(appDirectory)) {
    const relativeDirectory = path.relative(appDirectory, path.dirname(file));
    const routeSegments = relativeDirectory === "."
      ? []
      : relativeDirectory.split(path.sep).filter((segment) => !segment.startsWith("(") && !segment.startsWith("@"));
    const staticSegments = routeSegments.filter((segment) => !segment.startsWith("["));
    const href = staticSegments.length ? `/${staticSegments.join("/")}` : "/";
    const dynamicKeywords = routeSegments.filter((segment) => segment.startsWith("[")).map(humanize).join(" ");
    const defaultTitle = staticSegments.length ? humanize(staticSegments[staticSegments.length - 1]) : "Dashboard";
    const moduleId = moduleForPath(href, customModules);
    const title = moduleLabel(moduleId, customModules) || defaultTitle;
    addPage(href, title, `${routeSegments.join(" ")} ${dynamicKeywords}`);
  }

  return [...pages.values()];
}

function canAccessPage(session: InstallationSession, page: SearchPage): boolean {
  const routePath = safeInternalPath(page.href);
  if (!routePath) return false;
  if (session.role === "admin") return true;
  if (page.adminOnly) return false;
  if (session.role === "worker") {
    return routePath === "/worker"
      || (page.moduleId !== undefined && workerHasModulePermission(session.permissions, page.moduleId));
  }
  if (session.role === "gsb_worker") return routePath === "/gsb-amc" || routePath.startsWith("/gsb-amc/");
  if (session.role === "field_technician") {
    return routePath === "/installations" || routePath.startsWith("/installations/")
      || routePath === "/site-survey" || routePath.startsWith("/site-survey/");
  }
  return false;
}

function walkJsonFiles(directory: string, files: string[] = []): string[] {
  if (!fs.existsSync(directory)) return files;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) walkJsonFiles(fullPath, files);
    else if (entry.isFile() && entry.name.toLocaleLowerCase().endsWith(".json")) files.push(fullPath);
  }
  return files;
}

function normalizeTokens(value: string): string[] {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => aliasWords[token] ?? token.replace(/s$/, ""));
}

function routeTokens(href: string): string[] {
  return normalizeTokens((safeInternalPath(href) ?? href).replace(/^\//, "").replace(/\//g, " "));
}

function storeRoute(filename: string, pages: SearchPage[], customModules: CustomWorkerModule[]): StoreRoute | null {
  if (ignoredDataFiles.has(filename)) return null;
  if (filename === "installation-users.json") return { href: "/", adminOnly: true };

  const aliasedHref = storeRouteAliases[filename];
  if (aliasedHref) {
    const moduleId = moduleForPath(aliasedHref, customModules);
    return moduleId ? { href: aliasedHref, moduleId } : { href: aliasedHref, adminOnly: true };
  }

  const baseName = path.basename(filename, ".json").toLocaleLowerCase();
  let baseTokens = normalizeTokens(baseName);
  while (baseTokens.length && suffixWords.has(baseTokens[baseTokens.length - 1])) baseTokens = baseTokens.slice(0, -1);
  if (!baseTokens.length) return { href: "/", adminOnly: true };

  let best: { score: number; page: SearchPage } | undefined;
  for (const page of pages) {
    if (page.href === "/") continue;
    const candidateTokens = routeTokens(page.href);
    const exact = candidateTokens.length === baseTokens.length
      && candidateTokens.every((token, index) => token === baseTokens[index]);
    const storeExtendsRoute = candidateTokens.length >= 2 && candidateTokens.length <= baseTokens.length
      && candidateTokens.every((token, index) => token === baseTokens[index]);
    const routeExtendsStore = baseTokens.length >= 2 && baseTokens.length <= candidateTokens.length
      && baseTokens.every((token, index) => token === candidateTokens[index]);
    if (!exact && !storeExtendsRoute && !routeExtendsStore) continue;
    const score = exact ? 1 : Math.min(candidateTokens.length, baseTokens.length) / Math.max(candidateTokens.length, baseTokens.length);
    if (!best || score > best.score) best = { score, page };
  }
  if (!best) return { href: "/", adminOnly: true };
  return best.page.moduleId
    ? { href: best.page.href, moduleId: best.page.moduleId }
    : { href: best.page.href, adminOnly: true };
}

function recordsFromValue(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!isObject(value)) return [];
  const recordIdentityKeys = ["id", "recordId", "recordNumber", "taskNumber", "invoiceNumber", "quotationNumber", "name", "title"];
  if (recordIdentityKeys.some((key) => key in value)) return [value];
  const arrays = Object.entries(value).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]));
  const preferredArray = arrays.find(([key]) => /^(records|items|results|data|rows|entries|tasks|clients|quotations|invoices)$/i.test(key));
  if (preferredArray) return preferredArray[1];
  if (arrays.length === 1) return arrays[0][1];
  const values = Object.values(value);
  if (values.length > 0 && values.every(isObject)) {
    return values.map((entry, index) => ("id" in entry ? entry : { ...entry, id: Object.keys(value)[index] }));
  }
  return [value];
}

function cleanText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const point = Number(code);
      return Number.isInteger(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => {
      const point = parseInt(code, 16);
      return Number.isInteger(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function searchableValues(value: unknown, key = "", depth = 0, output: string[] = []): string[] {
  if (depth > 6 || (key && sensitiveField.test(key))) return output;
  if (typeof value === "string") {
    if (value.length > 5000 || /^data:[^,]+;base64,/i.test(value)) return output;
    const cleaned = cleanText(value);
    if (cleaned) output.push(cleaned.slice(0, 1500));
  } else if (typeof value === "number" || typeof value === "boolean") {
    output.push(String(value));
  } else if (Array.isArray(value)) {
    for (const item of value.slice(0, 200)) searchableValues(item, key, depth + 1, output);
  } else if (isObject(value)) {
    for (const [childKey, child] of Object.entries(value)) searchableValues(child, childKey, depth + 1, output);
  }
  return output;
}

function directText(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" || typeof value === "number") {
      const text = cleanText(String(value));
      if (text) return text.slice(0, 180);
    }
  }
  return "";
}

function ownerId(record: Record<string, unknown>): string | undefined {
  for (const key of ["createdById", "ownerId", "userId", "workerId", "staffId"]) {
    if (typeof record[key] === "string") return record[key];
  }
  const creator = record.createdBy;
  if (isObject(creator) && typeof creator.id === "string") return creator.id;
  return undefined;
}

function canAccessRecord(
  session: InstallationSession,
  store: SearchStore,
  record: Record<string, unknown>,
  accessibleTaskIds: Set<string>,
): boolean {
  if (session.role === "admin") return true;
  if (store.adminOnly || !store.moduleId) return false;

  if (session.role === "worker") {
    if (!workerHasModulePermission(session.permissions, store.moduleId)) return false;
    if (store.moduleId === "work-management") {
      if (store.filename === "work-management-tasks.json") return record.assignedToId === session.userId;
      if (store.filename === "work-management-notifications.json") return record.userId === session.userId;
      if (store.filename === "work-management-activities.json" || store.filename === "work-management-attachments.json") {
        return typeof record.taskId === "string" && accessibleTaskIds.has(record.taskId);
      }
    }
    const permissionModule = ERP_MODULES.find((item) => item.id === store.moduleId);
    if (store.moduleId !== "accounts-finance" && (permissionModule?.workerEnabled || session.workerScopes?.[store.moduleId])) {
      return workerCanAccessRecord(
        session,
        store.moduleId,
        ownerId(record),
        branchKeyForRecord(store.moduleId, record),
      );
    }
    return true;
  }

  if (session.role === "gsb_worker") {
    return store.moduleId === "gsb-amc"
      && Array.isArray(record.assigned_worker_ids)
      && record.assigned_worker_ids.includes(session.userId);
  }

  if (session.role === "field_technician") {
    return store.moduleId === "installations" || store.moduleId === "site-survey";
  }
  return false;
}

function extractRecordItem(
  store: SearchStore,
  record: Record<string, unknown>,
  index: number,
  customModules: CustomWorkerModule[],
): { item: GlobalSearchItem; searchable: string } {
  const pageTitle = moduleLabel(store.moduleId, customModules)
    || (store.filename === "installation-users.json" ? "Staff Users" : humanize(path.basename(store.href)) || "ERP");
  const title = directText(record, [
    "invoiceNumber", "quotationNumber", "recordNumber", "taskNumber", "installationNumber",
    "name", "clientName", "productName", "supplierName", "title", "workName",
    "branch_name", "branchName", "description", "subject",
  ]) || `Record ${index + 1}`;
  const subtitleParts = [
    directText(record, ["clientName", "companyName", "supplierName", "projectName", "branch_name", "branchName"]),
    directText(record, ["status", "invoiceDate", "quotationDate", "recordDate", "date", "updatedAt"]),
  ].filter((part) => part && part !== title);
  const idValue = record.id ?? record.recordId ?? record.uuid ?? index;
  let href = store.href;
  if (store.moduleId === "work-management" && typeof record.id === "string") {
    href = `/work-management/${encodeURIComponent(record.id)}`;
  }
  const item: GlobalSearchItem = {
    id: `${store.filename}:${String(idValue)}:${index}`,
    title,
    subtitle: [pageTitle, ...subtitleParts].join(" · "),
    href,
  };
  return {
    item,
    searchable: [
      title,
      item.subtitle,
      store.filename,
      ...searchableValues(record),
      documentItemSearchText(record.items),
    ].join(" "),
  };
}

function decodeQuery(query: string): string {
  return cleanText(query).slice(0, 120);
}

function levenshteinDistance(left: string, right: string, maximum: number): number {
  if (Math.abs(left.length - right.length) > maximum) return maximum + 1;
  let previous = Array.from({ length: right.length + 1 }, (_value, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let rowMinimum = row;
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      const value = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + cost,
      );
      current.push(value);
      rowMinimum = Math.min(rowMinimum, value);
    }
    if (rowMinimum > maximum) return maximum + 1;
    previous = current;
  }
  return previous[right.length];
}

function tokenSimilarity(queryToken: string, candidateToken: string): number {
  if (queryToken === candidateToken) return 1;
  if (candidateToken.includes(queryToken) || queryToken.includes(candidateToken)) return 0.86;
  if (queryToken.length < 4 || candidateToken.length < 4) return 0;
  const maximum = Math.max(queryToken.length, candidateToken.length) >= 8 ? 2 : 1;
  return levenshteinDistance(queryToken, candidateToken, maximum) <= maximum ? 0.72 : 0;
}

function fuzzyScore(query: string, candidate: string): number {
  const queryTokens = normalizeTokens(query);
  const candidateTokens = normalizeTokens(candidate);
  if (!queryTokens.length || !candidateTokens.length) return 0;
  const normalizedQuery = queryTokens.join(" ");
  const normalizedCandidate = candidateTokens.join(" ");
  if (normalizedCandidate.includes(normalizedQuery)) return 1;

  let total = 0;
  let matched = 0;
  for (const queryToken of queryTokens) {
    const best = candidateTokens.reduce((score, token) => Math.max(score, tokenSimilarity(queryToken, token)), 0);
    if (best > 0) {
      total += best;
      matched += 1;
    }
  }
  if (!matched) return 0;
  const coverage = matched / queryTokens.length;
  return (total / queryTokens.length) * (0.65 + coverage * 0.35);
}

function rank<T extends { searchable: string; item: GlobalSearchItem }>(
  candidates: T[],
  query: string,
  limit: number,
): GlobalSearchItem[] {
  return candidates
    .map((candidate) => ({ item: candidate.item, score: fuzzyScore(query, candidate.searchable) }))
    .filter((candidate) => candidate.score >= 0.38)
    .sort((left, right) => right.score - left.score || left.item.title.localeCompare(right.item.title))
    .slice(0, limit)
    .map(({ item }) => item);
}

function pageSearchCandidates(pages: SearchPage[], session: InstallationSession) {
  return pages.filter((page) => canAccessPage(session, page)).map((page) => ({
    item: { id: page.id, title: page.title, subtitle: page.href, href: page.href },
    searchable: `${page.title} ${page.href} ${page.keywords}`,
  }));
}

function readStores(pages: SearchPage[], customModules: CustomWorkerModule[]): SearchStore[] {
  const filePaths = walkJsonFiles(dataDirectory);
  const stores: SearchStore[] = [];

  for (const filePath of filePaths) {
    const filename = path.basename(filePath).toLocaleLowerCase();
    if (ignoredDataFiles.has(filename)) continue;
    const route = storeRoute(filename, pages, customModules);
    if (!route) continue;
    const contents = fs.readFileSync(filePath, "utf-8");
    const parsed: unknown = JSON.parse(contents);
    stores.push({
      filename,
      records: recordsFromValue(parsed),
      href: safeInternalHref(route.href) ?? "/",
      ...(route.moduleId ? { moduleId: route.moduleId } : {}),
      ...(route.adminOnly ? { adminOnly: true } : {}),
    });
  }
  return stores;
}

export function searchGlobalRecords(queryValue: string, session: InstallationSession): GlobalSearchResults {
  const query = decodeQuery(queryValue);
  if (query.length < 2) return { pages: [], records: [] };

  const customModules = readCustomWorkerModules();
  const pages = discoverPages(customModules);
  const pageCandidates = pageSearchCandidates(pages, session);
  const stores = readStores(pages, customModules);
  const taskStore = stores.find((store) => store.filename === "work-management-tasks.json");
  const accessibleTaskIds = new Set(
    taskStore?.records.filter(isObject)
      .filter((record) => session.role === "admin" || record.assignedToId === session.userId)
      .map((record) => String(record.id))
      ?? [],
  );
  const recordCandidates: Array<{ item: GlobalSearchItem; searchable: string }> = [];
  for (const store of stores) {
    for (const [index, rawRecord] of store.records.entries()) {
      if (!isObject(rawRecord) || rawRecord.archived === true || rawRecord.archivedAt) continue;
      if (!canAccessRecord(session, store, rawRecord, accessibleTaskIds)) continue;
      recordCandidates.push(extractRecordItem(store, rawRecord, index, customModules));
    }
  }

  const documentCandidates = recordCandidates.filter(({ item }) =>
    item.id.startsWith("invoices.json:") || item.id.startsWith("quotations.json:")
  );
  const otherCandidates = recordCandidates.filter(({ item }) =>
    !item.id.startsWith("invoices.json:") && !item.id.startsWith("quotations.json:")
  );

  return {
    pages: rank(pageCandidates, query, 8),
    records: [
      ...rank(documentCandidates, query, documentCandidates.length),
      ...rank(otherCandidates, query, 10),
    ],
  };
}
