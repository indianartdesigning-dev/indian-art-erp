import Image from "next/image";
import type { CSSProperties } from "react";
import type { CompanySnapshot } from "@/lib/company-types";
import type { DocumentItemValues, DocumentTaxMode } from "@/lib/document-columns";
import { amountInIndianWords, tallyGSTBreakdown } from "@/lib/tally-gst-standard";

export type TallyGSTStandardCompany = Pick<
  CompanySnapshot,
  | "companyName"
  | "logo"
  | "logoUrl"
  | "officeAddress"
  | "city"
  | "state"
  | "pincode"
  | "mobile"
  | "email"
  | "gstin"
  | "pan"
  | "bankName"
  | "accountNumber"
  | "ifsc"
  | "branch"
  | "termsAndConditions"
  | "authorisedSignatoryName"
  | "authorisedSignatoryDesignation"
> & {
  companySealSignature?: string;
};

export type TallyGSTStandardParty = {
  name: string;
  companyName?: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
};

type TallyGSTStandardHeaderProps = {
  title: "QUOTATION" | "TAX INVOICE";
  isInvoice: boolean;
};

type TallyGSTStandardContinuationProps = {
  pageNumber: number;
  pageCount: number;
  showPageNumbers: boolean;
};

export function TallyGSTStandardContinuation({
  pageNumber,
  pageCount,
  showPageNumbers,
}: TallyGSTStandardContinuationProps) {
  if (!showPageNumbers) return null;

  return (
    <div className="mt-auto shrink-0 border-t border-slate-300 py-1 text-center text-[8px] leading-3 text-slate-500" style={{ fontSize: "calc(8px * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
      Page {pageNumber} of {pageCount} | Continued on next page...
    </div>
  );
}

export function TallyGSTStandardHeader({
  title,
  isInvoice,
}: TallyGSTStandardHeaderProps) {
  return (
    <div className="relative border-b border-slate-800 px-5 py-2 text-center text-sm font-bold uppercase tracking-wider text-slate-900" style={{ ...densityPadding(8), fontSize: "calc(14px * var(--doc-scale, 1))" }}>
      {title}
      {isInvoice && (
        <span className="absolute right-3 top-1/2 -translate-y-1/2 border border-slate-600 px-2 py-1 text-[8px] font-semibold tracking-normal" style={{ ...densityPadding(4), fontSize: "calc(8px * var(--doc-scale, 1))" }}>
          ORIGINAL FOR RECIPIENT
        </span>
      )}
    </div>
  );
}

function partyAddress(party: TallyGSTStandardParty) {
  return [
    party.address,
    [party.city, party.state, party.pincode].filter(Boolean).join(", "),
  ].filter(Boolean).join("\n");
}

function stripGstinPrefix(gstin: string | undefined) {
  return gstin?.replace(/^(?:gstin|gst\s*no\.?)\s*:?\s*/i, "").trim() || "";
}

function formatCompanyAddress(company: TallyGSTStandardCompany | null) {
  const seen = new Set<string>();
  return [
    ...(company?.officeAddress ?? "").split(/[,\n]/),
    company?.city,
    company?.state,
    company?.pincode,
  ]
    .map((part) => part?.trim() ?? "")
    .filter((part) => {
      const key = part.toLowerCase();
      if (!part || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join(", ");
}

function densityPadding(basePixels: number): CSSProperties {
  return {
    paddingTop: `calc(${basePixels}px * var(--doc-density, 1))`,
    paddingBottom: `calc(${basePixels}px * var(--doc-density, 1))`,
    lineHeight: "var(--doc-line-height, 1.22)",
  };
}

function densityMargin(basePixels: number): CSSProperties {
  return { marginTop: `calc(${basePixels}px * var(--doc-density, 1))` };
}

function densityRowGap(basePixels: number): CSSProperties {
  return { rowGap: `calc(${basePixels}px * var(--doc-density, 1))` };
}

function documentPreviewCellStyle(): CSSProperties {
  return {
    paddingTop: "var(--doc-cell-padding-top, max(3.5px, calc(6px * var(--doc-density, 1) * var(--doc-scale, 1))))",
    paddingBottom: "var(--doc-cell-padding-bottom, max(4.5px, calc(6.5px * var(--doc-density, 1) * var(--doc-scale, 1))))",
    fontSize: "calc(8.5pt * var(--doc-scale, 1))",
    lineHeight: "calc(1.22 * var(--doc-scale, 1))",
  };
}

type TallyGSTStandardPartyBlockProps = {
  company: TallyGSTStandardCompany | null;
  billTo: TallyGSTStandardParty;
  shipTo: TallyGSTStandardParty;
  placeOfSupply: string;
  documentNumberLabel: "Quotation No." | "Invoice No.";
  documentNumber: string;
  documentDateLabel: "Dated";
  documentDate: string;
  paymentTerms?: string;
  reference?: string;
  repeatPartyOnAllPages?: boolean;
  "data-document-page-one-only"?: boolean;
};

export function TallyGSTStandardPartyBlock({
  company,
  billTo,
  shipTo,
  placeOfSupply,
  documentNumberLabel,
  documentNumber,
  documentDateLabel,
  documentDate,
  paymentTerms,
  reference,
  repeatPartyOnAllPages = false,
}: TallyGSTStandardPartyBlockProps) {
  const companyAddress = formatCompanyAddress(company);
  const companyGstin = stripGstinPrefix(company?.gstin);
  const companyLogo = company?.logoUrl || company?.logo;
  const billToGstin = stripGstinPrefix(billTo.gstin);
  const shipToGstin = stripGstinPrefix(shipTo.gstin);

  return (
    <section {...(!repeatPartyOnAllPages ? { "data-document-page-one-only": true } : {})} className="box-border grid w-full max-w-full grid-cols-[55fr_45fr] border-x border-b border-slate-800 text-[10px] leading-[1.25] text-slate-800" style={{ fontSize: "calc(10px * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
      <div className="border-r border-slate-800 px-4 py-1.5" style={densityPadding(6)}>
        <div className="min-h-24 border-b border-slate-400 pb-1" style={{ minHeight: "calc(96px * var(--doc-density, 1))" }}>
          <div className="flex min-w-0 items-center gap-3.5">
            {companyLogo && <Image src={companyLogo} alt={company?.companyName || "Company Logo"} width={192} height={112} unoptimized className="h-14 w-auto max-w-[96px] shrink-0 object-contain" />}
            <div className="min-w-0 flex-1 leading-snug">
              <h2 className="mb-0.5 break-words text-[15px] font-extrabold uppercase leading-tight tracking-wide text-slate-900" style={{ fontSize: "calc(15px * var(--doc-scale, 1))" }}>{company?.companyName || "Indian Art"}</h2>
              <p className="break-words text-[9.5px] leading-[1.3] text-slate-700" style={{ fontSize: "calc(9.5px * var(--doc-scale, 1))" }}>OFFICE ADDRESS: {companyAddress || "-"}</p>
              <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[9.5px] text-slate-800" style={{ fontSize: "calc(9.5px * var(--doc-scale, 1))" }}>
                <p className="min-w-0 break-words"><span className="font-semibold">GSTIN:</span> {companyGstin || "-"}</p>
                <p className="min-w-0 break-words"><span className="font-semibold">PAN:</span> {company?.pan || "-"}</p>
                <p className="min-w-0 break-words"><span className="font-semibold">Email:</span> {company?.email || "-"}</p>
                <p className="min-w-0 break-words"><span className="font-semibold">Mob.:</span> {company?.mobile || "-"}</p>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-1 pt-1" style={{ ...densityMargin(4), ...densityPadding(4) }}>
          <h3 className="font-bold uppercase tracking-wider text-slate-950">Bill To</h3>
          <p className="mt-1 font-bold text-slate-950" style={densityMargin(4)}>{billTo.name || "-"}</p>
          {billTo.companyName && <p className="font-medium">{billTo.companyName}</p>}
          <p className="mt-1 whitespace-pre-line" style={densityMargin(4)}>{partyAddress(billTo) || "-"}</p>
          <p className="mt-1" style={densityMargin(4)}><span className="font-semibold">GSTIN:</span> {billToGstin || "-"}</p>
          <p><span className="font-semibold">Place of Supply:</span> {placeOfSupply || "-"}</p>
        </div>
      </div>
      <div className="px-4 py-1.5" style={densityPadding(6)}>
        <div className="grid min-h-24 grid-cols-2 content-start gap-x-3 gap-y-1" style={{ rowGap: "calc(4px * var(--doc-density, 1))", minHeight: "calc(96px * var(--doc-density, 1))" }}>
          <div className="min-w-0">
            <p className="font-semibold text-slate-600">{documentNumberLabel}</p>
            <p className="mt-0.5 break-words font-bold text-slate-950" style={densityMargin(2)}>{documentNumber || "-"}</p>
          </div>
          <div>
            <p className="font-semibold text-slate-600">{documentDateLabel}</p>
            <p className="mt-0.5 font-bold text-slate-950" style={densityMargin(2)}>{documentDate || "-"}</p>
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-slate-600">Payment Terms</p>
            <p className="mt-0.5 whitespace-pre-line" style={densityMargin(2)}>{paymentTerms || "-"}</p>
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-slate-600">Ref.</p>
            <p className="mt-0.5 break-words" style={densityMargin(2)}>{reference || "-"}</p>
          </div>
        </div>
        <div className="mt-1 border-t border-slate-400 pt-1" style={{ ...densityMargin(4), ...densityPadding(4) }}>
          <h3 className="font-bold uppercase tracking-wider text-slate-950">Ship To</h3>
          <p className="mt-1 font-bold text-slate-950" style={densityMargin(4)}>{shipTo.name || "-"}</p>
          {shipTo.companyName && <p className="font-medium">{shipTo.companyName}</p>}
          <p className="mt-1 whitespace-pre-line" style={densityMargin(4)}>{partyAddress(shipTo) || "-"}</p>
          {shipToGstin && <p className="mt-1" style={densityMargin(4)}><span className="font-semibold">GSTIN:</span> {shipToGstin}</p>}
        </div>
      </div>
    </section>
  );
}

type TallyGSTStandardSummaryProps = {
  items: DocumentItemValues[];
  currency: (amount: number) => string;
  taxMode: DocumentTaxMode;
  subtotal: number;
  discountAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  paymentReceived?: number;
  balanceDue?: number;
  showGstInPrint?: boolean;
};

type TallyGSTStandardFooterProps = {
  company: TallyGSTStandardCompany | null;
  "data-document-repeated-footer"?: boolean;
};

type TallyGSTStandardTaxSummaryProps = {
  items: DocumentItemValues[];
  currency: (amount: number) => string;
  taxMode: DocumentTaxMode;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  "data-document-repeated-summary"?: boolean;
};

function taxRateLabel(items: DocumentItemValues[], halfRate = false) {
  const rates = [...new Set(items.map((item) => Number(item.gstRate) || 0))];
  if (rates.length !== 1) return "";
  const rate = halfRate ? rates[0] / 2 : rates[0];
  return ` @${Number(rate.toFixed(2))}%`;
}

export function TallyGSTStandardSummary({
  items,
  currency,
  taxMode,
  subtotal,
  discountAmount,
  cgst,
  sgst,
  igst,
  grandTotal,
  paymentReceived,
  balanceDue,
  showGstInPrint = true,
}: TallyGSTStandardSummaryProps) {
  if (!showGstInPrint) return null;

  const summaryRows: Array<[string, number, boolean]> = [
    ["Subtotal", subtotal, false],
    ...(discountAmount > 0 ? [["Discount", -discountAmount, false] as [string, number, boolean]] : []),
    ...(taxMode === "local" ? [
      [`CGST${taxRateLabel(items, true)}`, cgst, false] as [string, number, boolean],
      [`SGST${taxRateLabel(items, true)}`, sgst, false] as [string, number, boolean],
    ] : taxMode === "interstate" ? [
      [`IGST${taxRateLabel(items)}`, igst, false] as [string, number, boolean],
    ] : []),
    ["GRAND TOTAL", grandTotal, true],
    ...(paymentReceived === undefined ? [] : [["Payment Received", paymentReceived, false] as [string, number, boolean]]),
    ...(balanceDue === undefined ? [] : [["Balance Due", balanceDue, true] as [string, number, boolean]]),
  ];

  return (
    <section className="w-full max-w-full text-[10px] leading-[1.28] text-slate-900" style={{ fontSize: "calc(10px * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
      <table className="w-full max-w-full table-fixed border-collapse">
        <colgroup>
          <col style={{ width: "6%" }} />
          <col style={{ width: "52%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "15%" }} />
          <col style={{ width: "15%" }} />
        </colgroup>
        <tbody>
          {summaryRows.map(([label, amount, isGrandTotal]) => (
            <tr key={label} className={isGrandTotal ? "font-bold" : ""}>
              {label === "GRAND TOTAL" ? (
                <th colSpan={4} className="border border-black px-2 py-0.5 text-right uppercase tracking-wide" style={{ ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" }}>{label}</th>
              ) : (
                <>
                  <td colSpan={2} className="border-b border-slate-300 p-0" />
                  <th className="border-x border-b border-slate-300 px-2 py-0.5 text-right" style={documentPreviewCellStyle()}>{label}</th>
                  <td className="border-b border-slate-300 px-2 py-0.5 text-right" style={documentPreviewCellStyle()}>-</td>
                </>
              )}
              <td className={`whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums ${label === "GRAND TOTAL" ? "font-bold" : "border-slate-300"}`} style={label === "GRAND TOTAL" ? { ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" } : documentPreviewCellStyle()}>
                {label === "GRAND TOTAL" ? currency(amount).replace(/\.00$/, "") : currency(amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

    </section>
  );
}

export function TallyGSTStandardTaxSummary({
  items,
  currency,
  taxMode,
  taxableAmount,
  cgst,
  sgst,
  igst,
  grandTotal,
  "data-document-repeated-summary": repeatedSummary = false,
}: TallyGSTStandardTaxSummaryProps) {
  const breakdown = tallyGSTBreakdown(items, taxMode);
  const totalTax = taxMode === "local" ? cgst + sgst : taxMode === "interstate" ? igst : 0;
  return (
    <section
      data-document-repeated-summary={repeatedSummary || undefined}
      className="w-full max-w-full bg-white text-slate-900"
      style={{ fontSize: "calc(8.5pt * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}
    >
      <table className="w-full max-w-full table-fixed border-collapse text-[8px] leading-tight" style={{ fontSize: "calc(8.5pt * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
        <colgroup>
          <col style={{ width: "14%" }} />
          <col style={{ width: "18%" }} />
          <col style={{ width: "10%" }} />
          <col style={{ width: "14%" }} />
          <col style={{ width: "10%" }} />
          <col style={{ width: "14%" }} />
          <col style={{ width: "20%" }} />
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold uppercase tracking-wide" style={{ ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" }}>HSN/SAC</th>
            <th rowSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" }}>Taxable Value</th>
            <th colSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" }}>{taxMode === "interstate" ? "IGST" : "CGST"}</th>
            <th colSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" }}>SGST</th>
            <th rowSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" }}>Total Tax Amount</th>
          </tr>
          <tr>
            {["Rate", "Amount", "Rate", "Amount"].map((label, index) => (
              <th key={`${label}-${index}`} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), backgroundColor: "#dce8d3" }}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {breakdown.map((row, index) => (
            <tr key={`${row.hsn}-${row.gstRate}-${index}`}>
              <td className="border border-black px-2 py-0.5 text-center" style={documentPreviewCellStyle()}>{row.hsn}</td>
              <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(row.taxableValue)}</td>
              <td className="whitespace-nowrap border border-black px-2 py-0.5 text-center" style={documentPreviewCellStyle()}>{taxMode === "interstate" ? `${row.gstRate}%` : `${row.cgstRate}%`}</td>
              <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(taxMode === "interstate" ? row.igstAmount : row.cgstAmount)}</td>
              {taxMode === "interstate" ? (
                <td colSpan={2} className="border border-black px-2 py-0.5 text-center" style={documentPreviewCellStyle()}>-</td>
              ) : (
                <>
                  <td className="whitespace-nowrap border border-black px-2 py-0.5 text-center" style={documentPreviewCellStyle()}>{row.sgstRate}%</td>
                  <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(row.sgstAmount)}</td>
                </>
              )}
              <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(row.totalTax)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <th className="border border-black px-2 py-0.5 text-left" style={documentPreviewCellStyle()}>Total</th>
            <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(taxableAmount)}</td>
            <td className="border border-black px-2 py-0.5" style={documentPreviewCellStyle()} />
            <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(taxMode === "interstate" ? igst : cgst)}</td>
            {taxMode === "interstate" ? (
              <td colSpan={2} className="border border-black px-2 py-0.5" style={documentPreviewCellStyle()} />
            ) : (
              <>
                <td className="border border-black px-2 py-0.5" style={documentPreviewCellStyle()} />
                <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(sgst)}</td>
              </>
            )}
            <td className="whitespace-nowrap border border-black px-2 py-0.5 text-right tabular-nums" style={documentPreviewCellStyle()}>{currency(totalTax)}</td>
          </tr>
        </tbody>
      </table>
      <div className="border-x border-b border-black px-2 py-0.5 text-[10px] leading-[1.28]" style={{ ...densityPadding(2), fontSize: "calc(10px * var(--doc-scale, 1))" }}>
        <p className="font-bold uppercase tracking-wide">Total Amount (in words)</p>
        <p className="font-bold">{amountInIndianWords(grandTotal)}</p>
      </div>
    </section>
  );
}

export function TallyGSTStandardFooter({
  company,
  "data-document-repeated-footer": repeatedFooter = false,
}: TallyGSTStandardFooterProps) {
  const terms = (company?.termsAndConditions || "")
    .split(/\r?\n/)
    .map((term) => term.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean);

  return (
    <section
      data-document-repeated-footer={repeatedFooter || undefined}
      className={`grid w-full max-w-full ${terms.length > 0 ? "grid-cols-[1fr_1.35fr_1fr]" : "grid-cols-2"} border border-black bg-white text-[9px] leading-4 text-slate-900`}
      style={{ fontSize: "calc(9px * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}
    >
      <div className="px-2 py-0.5" style={densityPadding(2)}>
        <h3 className="font-bold uppercase tracking-wider text-slate-950">Bank Details</h3>
        <div className="mt-1 grid grid-cols-1 gap-y-0.5" style={{ ...densityMargin(4), ...densityRowGap(2) }}>
          <p><span className="font-semibold">Name:</span> {company?.companyName || "Indian Art"}</p>
          <p><span className="font-semibold">IFSC Code:</span> {company?.ifsc || "-"}</p>
          <p><span className="font-semibold">Account No:</span> {company?.accountNumber || "-"}</p>
          <p><span className="font-semibold">Bank:</span> {company?.bankName || "-"}</p>
        </div>
      </div>
      {terms.length > 0 && (
        <div className="border-x border-black px-2 py-0.5" style={densityPadding(2)}>
          <h3 className="font-bold uppercase tracking-wider text-slate-950">Terms and Conditions</h3>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4" style={densityMargin(4)}>
            {terms.map((term, index) => <li key={`${index}-${term}`} style={index > 0 ? densityMargin(2) : undefined}>{term}</li>)}
          </ol>
        </div>
      )}
      <div className="flex flex-col items-center p-2 text-center" style={densityPadding(8)}>
        {company?.companySealSignature && (
          <>
            <Image
              src={company.companySealSignature}
              alt=""
              width={320}
              height={160}
              unoptimized
              className="h-20 w-full max-w-40 object-contain"
            />
            <p className="mt-1 font-semibold" style={densityMargin(4)}>Authorised Signatory</p>
            {company.authorisedSignatoryName && <p>{company.authorisedSignatoryName}</p>}
            {company.authorisedSignatoryDesignation && <p>{company.authorisedSignatoryDesignation}</p>}
          </>
        )}
      </div>
    </section>
  );
}
