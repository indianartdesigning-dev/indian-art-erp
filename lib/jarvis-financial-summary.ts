import { readCompanies } from "@/lib/company-data";
import { readRecords } from "@/lib/accounting-store";
import { financialYearForDate, financialYearRange, roundMoney } from "@/lib/accounting-math";
import type { Expense, Payment, Purchase, Supplier } from "@/lib/accounting-types";

type SummaryInvoice = {
  id: number;
  companyId: number;
  invoiceNumber?: string;
  clientName?: string;
  billTo?: { name?: string };
  invoiceDate: string;
  dueDate: string;
  status: string;
  grandTotal: number;
  balanceDue: number;
};

type SummaryQuotation = {
  companyId?: number;
  quotationDate: string;
  grandTotal: number;
  status: string;
  convertedInvoiceNumber?: string;
};

type DatePeriod = {
  start: string;
  end: string;
  label: string;
};

function indiaDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  const date = new Date(Date.UTC(value("year"), value("month") - 1, value("day") + offsetDays));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function datePeriod(message: string, today: string): DatePeriod | null {
  if (/\b(?:all time|overall|lifetime|since the beginning|ever|abhi tak|ab tak)\b|अब तक|शुरू से/iu.test(message)) return null;
  if (/\b(?:yesterday|kal)\b|कल/iu.test(message)) {
    const date = indiaDate(-1);
    return { start: date, end: date, label: date };
  }
  if (/\b(?:today|aaj)\b|आज/iu.test(message)) return { start: today, end: today, label: today };
  if (/\b(?:this month|month to date|monthly|is mahine|iss mahine)\b|इस महीने|इस माह/iu.test(message)) {
    return { start: `${today.slice(0, 7)}-01`, end: today, label: `${today.slice(0, 7)} to date` };
  }
  if (/\b(?:total\s+(?:sales?|business|revenue|turnover|profit|loss)|(?:sales?|revenue|turnover|profit|loss)\s+total)\b/iu.test(message)) return null;
  const financialYear = financialYearForDate(today);
  const range = financialYearRange(financialYear);
  return {
    start: range?.start ?? `${today.slice(0, 4)}-01-01`,
    end: today,
    label: `${financialYear} to date`,
  };
}

function inPeriod(date: string, period: DatePeriod | null) {
  return !period || (date >= period.start && date <= period.end);
}

function amount(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sumMoney<T>(records: T[], getValue: (record: T) => unknown) {
  return roundMoney(records.reduce((total, record) => total + amount(getValue(record)), 0));
}

function formatMoney(value: number) {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function companySearchText(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase().replace(/\bindia\b/g, "indian").replace(/[^a-z0-9]+/g, " ").trim();
}

function editDistance(left: string, right: string) {
  const distances = Array.from(
    { length: left.length + 1 },
    () => Array<number>(right.length + 1).fill(0),
  );
  for (let leftIndex = 0; leftIndex <= left.length; leftIndex += 1) distances[leftIndex][0] = leftIndex;
  for (let rightIndex = 0; rightIndex <= right.length; rightIndex += 1) distances[0][rightIndex] = rightIndex;
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      distances[leftIndex][rightIndex] = Math.min(
        distances[leftIndex - 1][rightIndex] + 1,
        distances[leftIndex][rightIndex - 1] + 1,
        distances[leftIndex - 1][rightIndex - 1] + substitution,
      );
      if (
        leftIndex > 1
        && rightIndex > 1
        && left[leftIndex - 1] === right[rightIndex - 2]
        && left[leftIndex - 2] === right[rightIndex - 1]
      ) {
        distances[leftIndex][rightIndex] = Math.min(
          distances[leftIndex][rightIndex],
          distances[leftIndex - 2][rightIndex - 2] + 1,
        );
      }
    }
  }
  return distances[left.length][right.length];
}

function preferredCompany(left: ReturnType<typeof readCompanies>[number], right: ReturnType<typeof readCompanies>[number]) {
  return Number(Boolean(right.legalName.trim())) - Number(Boolean(left.legalName.trim()))
    || Math.max(right.companyName.length, right.legalName.length) - Math.max(left.companyName.length, left.legalName.length);
}

function companyInMessage(message: string, companies: ReturnType<typeof readCompanies>) {
  const normalizedMessage = companySearchText(message);
  const paddedMessage = ` ${normalizedMessage} `;
  const names = companies.flatMap((company) => [company.companyName, company.legalName]
    .map((name) => ({ company, normalizedName: companySearchText(name) }))
    .filter(({ normalizedName }) => normalizedName.length > 2));
  const exact = names
    .filter(({ normalizedName }) => paddedMessage.includes(` ${normalizedName} `))
    .map(({ company }) => company)
    .sort(preferredCompany)[0];
  if (exact) return exact;

  const messageTokens = normalizedMessage.split(/\s+/).filter(Boolean);
  const tokens = new Set(messageTokens);
  const codeMatch = companies
    .filter((company) => {
      const code = companySearchText(company.code);
      return code && !code.includes(" ") && tokens.has(code);
    })
    .sort(preferredCompany)[0];
  if (codeMatch) return codeMatch;

  const fuzzyMatches: Array<{ company: ReturnType<typeof readCompanies>[number]; score: number }> = [];
  for (const { company, normalizedName } of names) {
    const nameTokens = normalizedName.split(/\s+/);
    let bestScore = Number.POSITIVE_INFINITY;
    if (nameTokens.length <= messageTokens.length) {
      for (let start = 0; start <= messageTokens.length - nameTokens.length; start += 1) {
        const window = messageTokens.slice(start, start + nameTokens.length);
        let totalDistance = 0;
        let totalLength = 0;
        let matches = true;
        for (let index = 0; index < nameTokens.length; index += 1) {
          const expected = nameTokens[index];
          const actual = window[index];
          const distance = editDistance(expected, actual);
          const maxDistance = expected.length >= 5 ? Math.max(1, Math.floor(expected.length * 0.2)) : expected.length >= 3 ? 1 : 0;
          if (distance > maxDistance) {
            matches = false;
            break;
          }
          totalDistance += distance;
          totalLength += expected.length;
        }
        if (matches) bestScore = Math.min(bestScore, totalDistance / totalLength);
      }
    }

    const compactName = nameTokens.join("");
    for (const token of messageTokens) {
      const distance = editDistance(compactName, token);
      const maxDistance = compactName.length >= 5 ? Math.max(1, Math.floor(compactName.length * 0.15)) : 0;
      if (distance <= maxDistance) bestScore = Math.min(bestScore, distance / compactName.length);
    }
    if (Number.isFinite(bestScore)) fuzzyMatches.push({ company, score: bestScore });
  }
  return fuzzyMatches
    .sort((left, right) => left.score - right.score || preferredCompany(left.company, right.company))[0]?.company;
}

export function companyForMessage(message: string) {
  return companyInMessage(message, readCompanies());
}

function isWriteRequest(message: string) {
  return /\b(?:create|add|make|prepare|generate|update|edit|delete|remove|cancel|approve|issue|submit|bana|banao|banaiye|banado)\b|बनाओ|बनाइए|तैयार|जोड़ो|हटाओ|बदलो|रद्द/iu.test(message);
}

export function purchaseReadAnswer(message: string) {
  const query = message.normalize("NFKC").toLocaleLowerCase()
    .replace(/\b(?:purchse|purchaes|pruchase|purchasses)\b/g, "purchase");
  const purchaseTopic = /\b(?:purchase|purchases|khareed|खरीद)\b/iu.test(query);
  const readIntent = /\b(?:how|what|total|amount|count|number|list|show|display|records?|details?|batao|dikhao|kitna|kitne|kitni|hai|hain|purchases?)\b|कितना|कितने|कितनी|कुल|दिखाओ|बताओ/iu.test(query);
  const companyWise = /\b(?:companies?|company)\s*[- ]?wise\b|\bby\s+(?:each\s+)?companies?\b|\bper\s+companies?\b/iu.test(query);
  if (!purchaseTopic || !readIntent || companyWise || isWriteRequest(query)) return null;

  const companies = readCompanies();
  const company = companyInMessage(message, companies);
  const today = indiaDate();
  const asksSpecificPeriod = /\b(?:today|aaj|yesterday|kal|this month|month to date|monthly|is mahine|iss mahine)\b|आज|कल|इस महीने|इस माह/iu.test(query);
  const period = asksSpecificPeriod ? datePeriod(query, today) : null;
  const purchases = readRecords<Purchase>("purchases.json")
    .filter((purchase) => purchase.status !== "Cancelled")
    .filter((purchase) => !company || purchase.companyId === company.id)
    .filter((purchase) => inPeriod(purchase.billDate, period));
  const total = sumMoney(purchases, (purchase) => purchase.total);
  const language = /[\u0900-\u097f]/u.test(message)
    ? "hindi"
    : /\b(?:ka|ki|ke|batao|dikhao|kitna|kitne|kitni|hai|hain)\b/iu.test(message)
      ? "hinglish"
      : "english";
  const companyLabel = company ? ` (${company.companyName})` : "";
  if (!purchases.length) {
    const answer = language === "hindi"
      ? `${companyLabel || "ERP"} में इस अवधि के लिए कोई खरीद दर्ज नहीं है।`
      : language === "hinglish"
        ? `${company?.companyName ?? "ERP"} mein is period ke liye koi purchase saved nahi hai.`
        : `No purchases are recorded${companyLabel} for ${period?.label ?? "all recorded time"}.`;
    return { kind: "answer", answer, sources: ["Purchases"] };
  }

  const lines = purchases.slice(0, 10).map((purchase) => {
    const supplier = purchase.supplierSnapshot?.name || "Supplier not recorded";
    const status = purchase.status || "Status not recorded";
    const companyName = purchase.companySnapshot?.companyName;
    const companyCode = purchase.companySnapshot?.code;
    const companyDetail = companyName ? ` · ${companyName}${companyCode ? ` (${companyCode})` : ""}` : "";
    return `• ${purchase.purchaseNumber || `Purchase #${purchase.id}`} — ${supplier} · ${purchase.billDate} · ${status} · ${formatMoney(amount(purchase.total))}${companyDetail}`;
  });
  const suffix = purchases.length > lines.length
    ? language === "hindi"
      ? `\nपहले ${lines.length} रिकॉर्ड दिखाए गए; कुल ${purchases.length} हैं।`
      : language === "hinglish"
        ? `\nPehle ${lines.length} records dikhaye; total ${purchases.length} hain.`
        : `\nShowing ${lines.length} of ${purchases.length} records.`
    : "";
  const countLabel = language === "hindi"
    ? "रिकॉर्ड"
    : purchases.length === 1 ? "purchase" : "purchases";
  const heading = language === "hindi"
    ? `खरीद${companyLabel} (${period?.label ?? "सभी दर्ज समय"}): ${purchases.length} ${countLabel}, कुल ${formatMoney(total)}`
    : language === "hinglish"
        ? `Purchases${companyLabel} (${period?.label ?? "all recorded time"}): ${purchases.length} ${countLabel}, total ${formatMoney(total)}`
        : `Purchases${companyLabel} (${period?.label ?? "all recorded time"}): ${purchases.length} ${countLabel}, total ${formatMoney(total)}`;
  return { kind: "answer", answer: `${heading}\n${lines.join("\n")}${suffix}`, sources: ["Purchases"] };
}

export function expenseReadAnswer(message: string) {
  const query = message.normalize("NFKC").toLocaleLowerCase()
    .replace(/\b(?:expanse|expence|expences)\b/g, "expense");
  const expenseTopic = /\b(?:expenses?|kharcha|kharch|खर्च|व्यय)\b/iu.test(query);
  const asksProfitLoss = /\b(?:profit|loss|p&l|pnl|net\s+profit|gross\s+profit|margin|munafa|nuksan)\b|मुनाफा|नुकसान|लाभ/iu.test(query);
  const asksBroadSummary = /\b(?:financial|finance|accounts?|overall|erp)\b.{0,40}\b(?:summary|overview|report)\b|\b(?:summary|overview|report)\b.{0,40}\b(?:financial|finance|accounts?|overall|erp)\b/iu.test(query);
  const asksOtherFinancialTopic = /\b(?:sales?|revenue|invoices?|bills?|purchases?|quotations?|quotes?)\b/iu.test(query);
  if (!expenseTopic || asksProfitLoss || asksBroadSummary || asksOtherFinancialTopic || isWriteRequest(query)) return null;

  const companies = readCompanies();
  const company = companyInMessage(message, companies);
  const today = indiaDate();
  const period = datePeriod(query, today);
  const expenses = readRecords<Expense>("expenses.json")
    .filter((expense) => expense.status !== "Cancelled")
    .filter((expense) => !company || expense.companyId === company.id)
    .filter((expense) => inPeriod(expense.expenseDate, period));
  const expenseOutstanding = (expense: Expense) => Math.max(
    0,
    amount(expense.outstanding ?? (amount(expense.amount) - amount(expense.paidAmount))),
  );
  const expensePaid = (expense: Expense) => Math.min(
    Math.max(0, amount(expense.amount)),
    Math.max(0, amount(expense.paidAmount ?? (amount(expense.amount) - expenseOutstanding(expense)))),
  );
  const total = sumMoney(expenses, (expense) => expense.amount);
  const paid = sumMoney(expenses, expensePaid);
  const outstanding = sumMoney(expenses, expenseOutstanding);
  const language = /[\u0900-\u097f]/u.test(message)
    ? "hindi"
    : /\b(?:ka|ki|ke|batao|dikhao|kitna|kitne|kitni|hai|hain|kharcha)\b/iu.test(message)
      ? "hinglish"
      : "english";
  const companyLabel = company ? ` (${company.companyName} / ${company.code})` : "";
  const periodLabel = period?.label ?? "all recorded time";
  if (!expenses.length) {
    const answer = language === "hindi"
      ? `${company?.companyName ?? "ERP"} में ${periodLabel} के लिए कोई खर्च दर्ज नहीं है।`
      : language === "hinglish"
        ? `${company?.companyName ?? "ERP"} mein ${periodLabel} ke liye koi expense saved nahi hai.`
        : `No expenses are recorded${companyLabel} for ${periodLabel}.`;
    return { kind: "answer", answer, sources: ["Expenses"] };
  }

  const lines = expenses.slice(0, 10).map((expense) => {
    const due = expenseOutstanding(expense);
    const paidAmount = expensePaid(expense);
    const paymentStatus = expense.paymentStatus
      ?? (due <= 0 ? "Paid" : paidAmount > 0 ? "Partially Paid" : expense.dueDate && expense.dueDate < today ? "Overdue" : "Unpaid");
    const companyName = expense.companySnapshot?.companyName;
    const companyCode = expense.companySnapshot?.code;
    const companyDetail = companyName
      ? ` · ${companyName}${companyCode ? ` (${companyCode})` : ""}`
      : "";
    const payee = expense.vendor ? ` · Payee ${expense.vendor}` : "";
    return `• ${expense.expenseNumber || `Expense #${expense.id}`} — ${expense.category || "Uncategorized"}${payee} · ${expense.expenseDate || "Date not recorded"} · ${formatMoney(amount(expense.amount))} · ${paymentStatus}${companyDetail}`;
  });
  const suffix = expenses.length > lines.length
    ? `\nShowing ${lines.length} of ${expenses.length} records.`
    : "";
  const countLabel = expenses.length === 1 ? "expense" : "expenses";
  const heading = language === "hindi"
    ? `खर्च${companyLabel} (${periodLabel}): ${expenses.length} रिकॉर्ड, कुल ${formatMoney(total)}`
    : `Expenses${companyLabel} (${periodLabel}): ${expenses.length} ${countLabel}, total ${formatMoney(total)}`;
  const paymentSummary = language === "hindi"
    ? `• भुगतान हुआ: ${formatMoney(paid)}; बकाया/अवैतनिक: ${formatMoney(outstanding)}`
    : `• Paid: ${formatMoney(paid)}; outstanding/unpaid: ${formatMoney(outstanding)}`;
  return {
    kind: "answer",
    answer: `${heading}\n${paymentSummary}\n${lines.join("\n")}${suffix}`,
    sources: ["Expenses"],
  };
}

export function financialReadAnswer(message: string) {
  const writeIntent = isWriteRequest(message);
  const query = message.normalize("NFKC").toLocaleLowerCase()
    .replace(/\b(?:profitt|profti)\b/g, "profit")
    .replace(/\b(?:revnue|revanue)\b/g, "revenue")
    .replace(/\b(?:salse|saels)\b/g, "sales")
    .replace(/\b(?:expanse|expence|expences)\b/g, "expense")
    .replace(/\b(?:purchse|pruchase)\b/g, "purchase")
    .replace(/\b(?:payemnt|paymnt)\b/g, "payment")
    .replace(/\b(?:pendng|pendinng)\b/g, "pending")
    .replace(/\bover\s+due\b/g, "overdue");
  const financialTopic = /\b(?:financial|finance|accounts?|billing|billling|bills?|invoices?|invioce|invoce|quotations?|quation|quotes?|expenses?|expence|payments?|payemnt|purchases?|purchse|receivables?|payables?|cash\s*flow|sales?|salse|revenue|revnue|turn\s*over|collections?|total\s+business|profit|loss|p&l|pnl|margin|munafa|nuksan|kharcha|balance|pending|overdue)\b|वित्त|खाता|बिल|चालान|कोटेशन|खर्च|भुगतान|बिक्री|कारोबार|लाभ|मुनाफा|नुकसान/iu;
  const readIntent = /\b(?:summary|overview|report|total|totals|amount|balance|outstanding|sale|sales|salse|revenue|revnue|turn\s*over|billing|income|collection|collections|paid|received|profit|loss|p&l|pnl|net\s+profit|gross\s+profit|margin|munafa|nuksan|kharcha|pending|overdue|expenses?|expence|purchases?|purchse|payments?|payemnt|quotations?|quation|invoices?|invioce|bills?|list|records?|show|details|tell|batao|dikhao|kitna|kitne|kitni)\b|सारांश|कुल|रकम|बकाया|दिखाओ|बताओ|कितना|कितने|कितनी|लाभ|मुनाफा|नुकसान|खर्च/iu;
  const companyWise = /\b(?:companies?|company)\s*[- ]?wise\b|\bby\s+(?:each\s+)?companies?\b|\bper\s+companies?\b/iu.test(query);
  if ((!financialTopic.test(query) && !companyWise) || !readIntent.test(query) || writeIntent) return null;

  const today = indiaDate();
  const period = datePeriod(query, today);
  const dateMatches = (date: string) => inPeriod(date, period);
  const companies = readCompanies();
  const company = companyInMessage(message, companies);
  const allInvoices = readRecords<SummaryInvoice>("invoices.json")
    .filter((invoice) => invoice.status !== "Cancelled");
  const allPurchases = readRecords<Purchase>("purchases.json")
    .filter((purchase) => purchase.status !== "Cancelled");
  const allExpenses = readRecords<Expense>("expenses.json")
    .filter((expense) => expense.status !== "Cancelled");
  const allQuotations = readRecords<SummaryQuotation>("quotations.json")
    .filter((quotation) => quotation.status !== "Cancelled" && !quotation.convertedInvoiceNumber);
  const matchesCompany = (record: { companyId?: number }) => !company || record.companyId === company.id;
  const invoices = allInvoices.filter(matchesCompany);
  const purchases = allPurchases.filter(matchesCompany);
  const expenses = allExpenses.filter(matchesCompany);
  const suppliers = readRecords<Supplier>("suppliers.json").filter(matchesCompany);
  const quotations = allQuotations.filter(matchesCompany);
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const purchaseIds = new Set(purchases.map((purchase) => purchase.id));
  const expenseIds = new Set(expenses.map((expense) => expense.id));
  const payments = readRecords<Payment>("payments.json").filter((payment) => (
    payment.status !== "Cancelled"
      && matchesCompany(payment)
      && dateMatches(payment.paymentDate)
      && (payment.documentType === "invoice"
        ? invoiceIds.has(payment.documentId)
        : payment.documentType === "purchase"
          ? purchaseIds.has(payment.documentId)
          : expenseIds.has(payment.documentId))
  ));
  const periodInvoices = invoices.filter((invoice) => dateMatches(invoice.invoiceDate));
  const periodPurchases = purchases.filter((purchase) => dateMatches(purchase.billDate));
  const periodExpenses = expenses.filter((expense) => dateMatches(expense.expenseDate));
  const periodQuotations = quotations.filter((quotation) => dateMatches(quotation.quotationDate));
  const receivable = sumMoney(invoices, (invoice) => invoice.balanceDue);
  const overdue = sumMoney(invoices.filter((invoice) => (
    invoice.status !== "Paid"
      && invoice.dueDate < today
      && invoice.balanceDue > 0
  )), (invoice) => invoice.balanceDue);
  const openingPayable = sumMoney(suppliers, (supplier) => (
    supplier.openingBalanceType === "advance"
      ? -Math.abs(supplier.openingBalance)
      : Math.abs(supplier.openingBalance)
  ));
  const payable = roundMoney(sumMoney(purchases, (purchase) => purchase.payable) + openingPayable);
  const expenseOutstanding = sumMoney(expenses, (expense) => (
    expense.outstanding ?? Math.max(0, expense.amount - (expense.paidAmount ?? 0))
  ));
  const received = sumMoney(payments.filter((payment) => payment.direction === "received"), (payment) => payment.amount);
  const paid = sumMoney(payments.filter((payment) => payment.direction === "made"), (payment) => payment.amount);
  const billed = sumMoney(periodInvoices, (invoice) => invoice.grandTotal);
  const purchaseTotal = sumMoney(periodPurchases, (purchase) => purchase.total);
  const expenseTotal = sumMoney(periodExpenses, (expense) => expense.amount);
  const netProfit = roundMoney(billed - (purchaseTotal + expenseTotal));
  const quotationTotal = sumMoney(periodQuotations, (quotation) => quotation.grandTotal);
  const hindi = /[\u0900-\u097f]/u.test(message);
  const hinglish = !hindi && /\b(?:ka|ki|ke|batao|bataye|dikhao|kitna|kitne|kitni|hai|hain|aaj|kal|abhi|tak|munafa|nuksan|kharcha)\b/iu.test(message);
  const companyLabel = company ? ` (${company.companyName})` : "";
  const asksPaymentStatus = /\b(?:pending|overdue)\b/iu.test(query)
    && /\b(?:payments?|invoices?|bills?|receivables?|payables?)\b/iu.test(query)
    && !/\b(?:profit|loss|p&l|pnl|munafa|nuksan)\b/iu.test(query);
  if (asksPaymentStatus) {
    const pendingInvoices = invoices.filter((invoice) => (
      invoice.status !== "Cancelled" && invoice.status !== "Paid" && amount(invoice.balanceDue) > 0
    ));
    const overdueInvoices = pendingInvoices.filter((invoice) => invoice.dueDate && invoice.dueDate < today);
    const pendingPurchases = purchases.filter((purchase) => purchase.status !== "Cancelled" && amount(purchase.payable) > 0);
    const pendingExpenses = expenses.filter((expense) => (
      expense.status !== "Cancelled"
      && amount(expense.outstanding ?? Math.max(0, expense.amount - (expense.paidAmount ?? 0))) > 0
    ));
    const invoiceRow = (invoice: SummaryInvoice) => {
      const number = invoice.invoiceNumber || `Invoice #${invoice.id}`;
      const clientName = invoice.clientName || invoice.billTo?.name || "Client";
      const dueDate = invoice.dueDate ? `, due ${invoice.dueDate}` : "";
      return `• ${number} — ${clientName}: ${formatMoney(amount(invoice.balanceDue))}${dueDate}`;
    };
    const purchaseRow = (purchase: Purchase) => {
      const number = purchase.billNumber || purchase.purchaseNumber || `Purchase #${purchase.id}`;
      const supplierName = purchase.supplierSnapshot?.name || "Supplier";
      return `• ${number} — ${supplierName}: ${formatMoney(amount(purchase.payable))}${purchase.dueDate ? `, due ${purchase.dueDate}` : ""}`;
    };
    const expenseRow = (expense: Expense) => {
      const outstanding = amount(expense.outstanding ?? Math.max(0, expense.amount - (expense.paidAmount ?? 0)));
      return `• ${expense.expenseNumber || `Expense #${expense.id}`} — ${expense.vendor || expense.category}: ${formatMoney(outstanding)}${expense.dueDate ? `, due ${expense.dueDate}` : ""}`;
    };
    const incomingTotal = sumMoney(pendingInvoices, (invoice) => invoice.balanceDue);
    const outgoingTotal = roundMoney(
      sumMoney(pendingPurchases, (purchase) => purchase.payable)
      + sumMoney(pendingExpenses, (expense) => expense.outstanding ?? Math.max(0, expense.amount - (expense.paidAmount ?? 0))),
    );
    const overdueTotal = sumMoney(overdueInvoices, (invoice) => invoice.balanceDue);
    const heading = hindi
      ? `लंबित भुगतान${companyLabel}`
      : hinglish
        ? `Pending payments${companyLabel}`
        : `Pending payments${companyLabel}`;
    const answer = [
      `${heading}:`,
      `Incoming receivables (${pendingInvoices.length}; ${formatMoney(incomingTotal)}):`,
      ...(pendingInvoices.length ? pendingInvoices.map(invoiceRow) : ["• कोई बकाया invoice नहीं है।"]),
      `Outgoing payables (${pendingPurchases.length + pendingExpenses.length}; ${formatMoney(outgoingTotal)}):`,
      ...(pendingPurchases.length || pendingExpenses.length
        ? [...pendingPurchases.map(purchaseRow), ...pendingExpenses.map(expenseRow)]
        : ["• कोई बकाया purchase या expense नहीं है।"]),
      `Overdue invoices (${overdueInvoices.length}; ${formatMoney(overdueTotal)}):`,
      ...(overdueInvoices.length ? overdueInvoices.map(invoiceRow) : ["• कोई overdue invoice नहीं है।"]),
    ].join("\n");
    return {
      kind: "answer",
      answer,
      sources: ["Invoices", "Purchases", "Expenses"],
    };
  }
  if (companyWise && !company) {
    const rows = companies.map((entry) => {
      const companyInvoices = allInvoices.filter((invoice) => invoice.companyId === entry.id && dateMatches(invoice.invoiceDate));
      const companyPurchases = allPurchases.filter((purchase) => purchase.companyId === entry.id && dateMatches(purchase.billDate));
      const companyExpenses = allExpenses.filter((expense) => expense.companyId === entry.id && dateMatches(expense.expenseDate));
      const companyQuotations = allQuotations.filter((quotation) => quotation.companyId === entry.id && dateMatches(quotation.quotationDate));
      return `• ${entry.companyName} (${entry.code}): Sales ${formatMoney(sumMoney(companyInvoices, (invoice) => invoice.grandTotal))} (${companyInvoices.length}), Purchases ${formatMoney(sumMoney(companyPurchases, (purchase) => purchase.total))} (${companyPurchases.length}), Expenses ${formatMoney(sumMoney(companyExpenses, (expense) => expense.amount))} (${companyExpenses.length}), Quotations ${formatMoney(sumMoney(companyQuotations, (quotation) => quotation.grandTotal))} (${companyQuotations.length})`;
    });
    const hindi = /[\u0900-\u097f]/u.test(message);
    const hinglish = !hindi && /\b(?:ka|ki|ke|batao|dikhao|kitna|kitne|kitni|hai|hain)\b/iu.test(message);
    const heading = hindi
      ? "कंपनी-वार वित्तीय totals"
      : hinglish
        ? "Company-wise financial totals"
        : "Company-wise financial totals";
    return {
      kind: "answer",
      answer: `${heading} (${period?.label ?? "all recorded time"}):\n${rows.join("\n")}`,
      sources: ["Companies", "Invoices", "Purchases", "Expenses", "Quotations"],
    };
  }
  const periodLabel = period?.label ?? "all recorded time";
  const profitLabel = netProfit < 0
    ? `Loss: ${formatMoney(Math.abs(netProfit))}`
    : `Profit: ${formatMoney(netProfit)}`;
  const marginLabel = billed > 0 ? `${roundMoney((netProfit / billed) * 100).toFixed(2)}%` : "N/A (no billed sales)";

  if (hindi) {
    return {
      kind: "answer",
      answer: `वित्तीय सारांश${companyLabel} (${periodLabel}):\n• कुल बिक्री / invoices: ${periodInvoices.length}, ${formatMoney(billed)}\n• कुल खरीद: ${periodPurchases.length}, ${formatMoney(purchaseTotal)}\n• कुल खर्च: ${formatMoney(expenseTotal)}\n• ${netProfit < 0 ? "कुल नुकसान" : "कुल मुनाफा"} (Sales - (Purchases + Expenses)): ${formatMoney(Math.abs(netProfit))}\n• Net margin: ${marginLabel}\n• प्राप्त भुगतान: ${formatMoney(received)}; लंबित receivables: ${formatMoney(receivable)}; overdue invoices: ${formatMoney(overdue)}\n• Pending payables: ${formatMoney(payable)}; unpaid expenses: ${formatMoney(expenseOutstanding)}\n• Quotation pipeline: ${periodQuotations.length}, ${formatMoney(quotationTotal)}`,
      sources: ["Invoices", "Purchases", "Expenses", "Payments", "Quotations"],
    };
  }

  if (hinglish) {
    return {
      kind: "answer",
      answer: `Financial summary${companyLabel} (${periodLabel}):\n• Total billed sales / invoices: ${periodInvoices.length}, ${formatMoney(billed)}\n• Total purchases: ${periodPurchases.length}, ${formatMoney(purchaseTotal)}\n• Total expenses / kharcha: ${formatMoney(expenseTotal)}\n• Net ${netProfit < 0 ? "Loss (nuksan)" : "Profit (munafa)"}: ${formatMoney(Math.abs(netProfit))} (Sales - (Purchases + Expenses))\n• Net margin: ${marginLabel}\n• Received payments: ${formatMoney(received)}; pending receivables: ${formatMoney(receivable)}; overdue invoices: ${formatMoney(overdue)}\n• Pending payables: ${formatMoney(payable)}; unpaid expenses: ${formatMoney(expenseOutstanding)}\n• Quotation pipeline: ${periodQuotations.length}, ${formatMoney(quotationTotal)}`,
      sources: ["Invoices", "Purchases", "Expenses", "Payments", "Quotations"],
    };
  }

  return {
    kind: "answer",
    answer: `Financial summary${companyLabel} (${periodLabel}):\n• Total billed sales / invoices: ${periodInvoices.length}, ${formatMoney(billed)}\n• Total purchases: ${periodPurchases.length}, ${formatMoney(purchaseTotal)}\n• Total expenses: ${formatMoney(expenseTotal)}\n• Net ${profitLabel} (Sales - (Purchases + Expenses))\n• Net margin: ${marginLabel}\n• Payments: ${formatMoney(received)} received, ${formatMoney(paid)} paid; pending receivables ${formatMoney(receivable)}; overdue invoices ${formatMoney(overdue)}\n• Pending payables ${formatMoney(payable)}; unpaid expenses ${formatMoney(expenseOutstanding)}\n• Quotation pipeline: ${periodQuotations.length}, ${formatMoney(quotationTotal)}`,
    sources: ["Invoices", "Purchases", "Expenses", "Payments", "Quotations"],
  };
}
