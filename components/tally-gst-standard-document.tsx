import Image from "next/image";
import type { CSSProperties } from "react";
import type { CompanySnapshot } from "@/lib/company-types";
import type { QuotationAnnexurePhoto } from "@/lib/company-types";
import type { DocumentItemValues, DocumentTaxMode } from "@/lib/document-columns";
import { renderProductDescriptionHtml } from "@/lib/product-description";
import { amountInIndianWords, tallyGSTBreakdown } from "@/lib/tally-gst-standard";

const tableHeaderStyle: CSSProperties = {
  backgroundColor: "var(--doc-table-header-bg, #e2e8f0)",
  color: "var(--doc-table-header-text, #0f172a)",
  WebkitPrintColorAdjust: "exact",
  printColorAdjust: "exact",
};

export type TallyGSTStandardCompany = Partial<Pick<
  CompanySnapshot,
  | "companyName"
  | "logo"
  | "logoUrl"
  | "officeAddress"
  | "country"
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
>> & {
  companySealSignature?: string;
  sealUrl?: string;
  stampUrl?: string;
  signatureUrl?: string;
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

export function TallyGSTStandardAnnexurePage({
  photos,
  documentKind,
  documentNumber,
  clientName,
  pageNumber,
  pageCount,
  letterheadImage,
  useLetterhead,
  letterheadSettings,
}: {
  photos: QuotationAnnexurePhoto[];
  documentKind: "invoice" | "quotation";
  documentNumber: string;
  clientName: string;
  pageNumber: number;
  pageCount: number;
  letterheadImage: string;
  useLetterhead: boolean;
  letterheadSettings: {
    letterheadTopMarginMm: number;
    letterheadBottomMarginMm: number;
    letterheadLeftPaddingMm: number;
    letterheadRightPaddingMm: number;
  };
}) {
  if (photos.length === 0) return null;
  const isSingle = photos.length === 1;
  const isDense = photos.length > 4;
  const gridLayout = isSingle
    ? "grid-cols-1 place-items-center"
    : isDense
      ? "grid-cols-3 grid-rows-2"
      : "grid-cols-2 grid-rows-2";
  const top = Math.max(12, letterheadSettings.letterheadTopMarginMm);
  const bottom = Math.max(12, letterheadSettings.letterheadBottomMarginMm);
  const left = Math.max(12, letterheadSettings.letterheadLeftPaddingMm);
  const right = Math.max(12, letterheadSettings.letterheadRightPaddingMm);

  return (
    <section
      data-document-preview-page
      data-document-annexure-page
      data-document-annexure-index={pageNumber}
      className="document-preview-page relative box-border flex h-[297mm] w-[210mm] shrink-0 flex-col overflow-hidden bg-white"
      style={{
        width: "210mm",
        height: "297mm",
        breakBefore: "page",
        pageBreakBefore: "always",
        backgroundImage: useLetterhead && letterheadImage ? `url("${letterheadImage}")` : undefined,
        backgroundSize: "100% 297mm",
        backgroundRepeat: "no-repeat",
      }}
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        style={{ padding: `${top}mm ${right}mm ${bottom}mm ${left}mm` }}
      >
        <header className="mb-5 flex shrink-0 items-start justify-between gap-5 border-b border-slate-300 pb-3">
          <div className="min-w-0">
            <h1 className="text-base font-extrabold tracking-[0.12em] text-slate-900">PRODUCT VISUALS &amp; REFERENCE ANNEXURE</h1>
            {pageCount > 1 && <p className="mt-1 text-[10px] font-semibold text-slate-500">(Page {pageNumber} of {pageCount})</p>}
          </div>
          <div className="max-w-[45%] text-right text-xs leading-relaxed text-slate-700">
            <p><span className="font-semibold">{documentKind === "invoice" ? "Invoice No.:" : "Quotation No.:"}</span> {documentNumber || "-"}</p>
            <p className="break-words"><span className="font-semibold">Client:</span> {clientName || "-"}</p>
          </div>
        </header>
        <div className={`grid min-h-0 flex-1 gap-4 ${gridLayout}`}>
          {photos.map((photo, index) => (
            <article
              key={photo.id || `annexure-${index}`}
              className={`flex min-h-0 min-w-0 flex-col overflow-hidden rounded border border-slate-300 bg-white/95 p-3 ${isSingle ? "w-full max-w-[150mm]" : ""}`}
            >
              <div className={`flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-white ${isSingle ? "max-h-[190mm]" : isDense ? "min-h-[35mm]" : "min-h-[55mm]"}`}>
                <Image
                  src={photo.imageUrl}
                  alt={photo.title || `Reference photo ${index + 1}`}
                  width={1200}
                  height={900}
                  unoptimized
                  loading="eager"
                  decoding="sync"
                  className="h-full w-full object-contain"
                />
              </div>
              <div className="mt-2 shrink-0 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="min-w-0 flex-1 break-words text-sm font-bold text-slate-900">{photo.title || `Reference ${index + 1}`}</h2>
                  {photo.sizeText?.trim() && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700">{photo.sizeText}</span>}
                </div>
                {photo.description?.trim() && <p className="line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-slate-600">{photo.description}</p>}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function TallyGSTStandardHeader({
  title,
  isInvoice,
}: TallyGSTStandardHeaderProps) {
  return (
    <div className="relative mt-2 mb-2 pt-3 text-center text-[15px] font-extrabold tracking-[0.18em] uppercase text-slate-900" style={{ fontSize: "calc(15px * var(--doc-scale, 1))" }}>
      {title}
      {isInvoice && (
        <span className="absolute right-0 top-1/2 -translate-y-1/2 border border-slate-600 px-2 py-1 text-[8px] font-semibold tracking-normal" style={{ ...densityPadding(4), fontSize: "calc(8px * var(--doc-scale, 1))" }}>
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

export function stripGstinPrefix(gstin: string | undefined) {
  return gstin?.replace(/^(?:gstin|gst\s*no\.?)\s*:?\s*/i, "").trim() || "";
}

export function stripRepeatedGstinPrefix(gstin: string | undefined) {
  return gstin?.replace(/^(?:(?:gstin|gst\s*no\.?)\s*:?\s*)+/i, "").trim() || "";
}

export function formatCompanyAddress(company: TallyGSTStandardCompany | null) {
  const officeAddress = (company?.officeAddress ?? "")
    .replace(/^\s*(?:office\s+address\s*:?\s*)+/i, "");
  const locationParts = [company?.city, company?.state, company?.pincode, company?.country]
    .map((part) => normalizeAddressText(part ?? ""))
    .filter(Boolean);
  const locationWords = new Set(locationParts.flatMap((part) => part.split(" ")));
  const officeParts = officeAddress.split(/[,\n]/).filter((part) => {
    const words = normalizeAddressText(part).split(" ");
    return !words.every((word) => locationWords.has(word));
  });
  const normalizedOfficeAddress = normalizeAddressText(officeParts.join(" "));
  const seen = new Set<string>();
  const parts: string[] = [];
  const addPart = (value: string | undefined, skipIfInOfficeAddress = false) => {
    const part = value?.trim().replace(/^[,.;\s]+|[,.;\s]+$/g, "") ?? "";
    const normalizedPart = normalizeAddressText(part);
    if (!normalizedPart || seen.has(normalizedPart)) return;
    if (skipIfInOfficeAddress && ` ${normalizedOfficeAddress} `.includes(` ${normalizedPart} `)) return;
    seen.add(normalizedPart);
    parts.push(part);
  };

  officeParts.forEach((part) => addPart(part));
  [company?.city, company?.state, company?.pincode, company?.country]
    .forEach((part) => addPart(part, true));

  return parts.join(", ");
}

function normalizeAddressText(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function densityPadding(basePixels: number): CSSProperties {
  return {
    paddingTop: `calc(${basePixels}px * var(--doc-density, 1) * var(--doc-scale, 1))`,
    paddingBottom: `calc(${basePixels}px * var(--doc-density, 1) * var(--doc-scale, 1))`,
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
  shipToLabel?: string;
  placeOfSupply: string;
  documentNumberLabel: "Quotation No." | "Invoice No.";
  documentNumber: string;
  documentDateLabel: "Dated";
  documentDate: string;
  validUntil?: string;
  reference?: string;
  repeatPartyOnAllPages?: boolean;
  "data-document-page-one-only"?: boolean;
};

export function TallyGSTStandardPartyBlock({
  company,
  billTo,
  shipTo,
  shipToLabel,
  placeOfSupply,
  documentNumberLabel,
  documentNumber,
  documentDateLabel,
  documentDate,
  validUntil,
  reference,
  repeatPartyOnAllPages = false,
}: TallyGSTStandardPartyBlockProps) {
  const companyAddress = formatCompanyAddress(company);
  const companyGstin = stripGstinPrefix(company?.gstin);
  const companyLogo = company?.logoUrl || company?.logo;
  const companySeal = company?.companySealSignature || company?.sealUrl || company?.stampUrl || company?.signatureUrl;
  const billToGstin = stripGstinPrefix(billTo.gstin);
  const shipToGstin = stripGstinPrefix(shipTo.gstin);
  const cleanReference = reference?.trim();
  const cleanValidUntil = validUntil?.trim();
  const customShipToHeading = (shipToLabel || "").trim() || "Ship To";

  return (
    <section {...(!repeatPartyOnAllPages ? { "data-document-page-one-only": true } : {})} className="box-border grid w-full max-w-full grid-cols-[55fr_45fr] border border-slate-800 text-[10px] leading-[1.25] text-slate-800" style={{ fontSize: "calc(10px * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
      <div className="border-r border-slate-800 px-4 py-1.5" style={densityPadding(6)}>
        <div className="min-h-24 border-b border-slate-400 pb-1" style={{ minHeight: "calc(96px * var(--doc-density, 1))" }}>
          <div className="flex min-w-0 items-center gap-3.5">
            {companyLogo && <Image src={companyLogo} alt={company?.companyName || "Company logo"} width={192} height={112} unoptimized loading="eager" decoding="sync" className="h-14 w-auto max-w-[90px] shrink-0 object-contain" />}
            <div className="min-w-0 flex-1 leading-snug">
              <h2 className="mb-1 break-words text-[17px] font-extrabold uppercase leading-tight tracking-wide text-slate-900" style={{ fontSize: "calc(17px * var(--doc-scale, 1))" }}>{company?.companyName || "Indian Art"}</h2>
              <p className="break-words text-[11px] leading-[1.38] text-slate-800" style={{ fontSize: "calc(11px * var(--doc-scale, 1))" }}>OFFICE ADDRESS: {companyAddress || "-"}</p>
              <div className="mt-1.5 space-y-0.5 text-[11px] leading-[1.4] text-slate-900" style={{ fontSize: "calc(11px * var(--doc-scale, 1))" }}>
                <div className="grid grid-cols-2 gap-x-3">
                  <p className="min-w-0 break-words"><span className="font-bold">GSTIN:</span> {companyGstin || "-"}</p>
                  <p className="min-w-0 break-words"><span className="font-bold">PAN:</span> {company?.pan || "-"}</p>
                </div>
                <div className="flex min-w-0 items-center gap-3 whitespace-nowrap">
                  <p className="min-w-0 flex-1 truncate"><span className="font-bold">Email:</span> {company?.email || "-"}</p>
                  <p className="shrink-0"><span className="font-bold">Mob.:</span> {company?.mobile || "-"}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-1 pt-1" style={{ ...densityMargin(4), ...densityPadding(4) }}>
          <h3 className="text-[10.5px] font-bold uppercase tracking-wide text-slate-700" style={{ fontSize: "calc(10.5px * var(--doc-scale, 1))" }}>Bill To</h3>
          <p className="mt-1 text-[12.5px] font-bold leading-snug text-slate-900" style={{ ...densityMargin(4), fontSize: "calc(12.5px * var(--doc-scale, 1))" }}>{billTo.name || "-"}</p>
          {billTo.companyName && <p className="text-[11px] leading-[1.4] text-slate-800" style={{ fontSize: "calc(11px * var(--doc-scale, 1))" }}>{billTo.companyName}</p>}
          <p className="mt-1 whitespace-pre-line text-[11px] leading-[1.4] text-slate-800" style={{ ...densityMargin(4), fontSize: "calc(11px * var(--doc-scale, 1))" }}>{partyAddress(billTo) || "-"}</p>
          <p className="mt-1 text-[11px] leading-[1.4] text-slate-800" style={{ ...densityMargin(4), fontSize: "calc(11px * var(--doc-scale, 1))" }}><span className="font-bold">GSTIN:</span> {billToGstin || "-"}</p>
          <p className="text-[11px] leading-[1.4] text-slate-800" style={{ fontSize: "calc(11px * var(--doc-scale, 1))" }}><span className="font-bold">Place of Supply:</span> {placeOfSupply || "-"}</p>
        </div>
      </div>
      <div className="px-4 py-1.5" style={densityPadding(6)}>
        <div className="grid grid-cols-2 content-start gap-x-3 gap-y-1.5 border border-slate-300 px-2 py-1.5 text-[11px] leading-[1.4]" style={{ rowGap: "calc(6px * var(--doc-density, 1))", fontSize: "calc(11px * var(--doc-scale, 1))" }}>
          <div className="min-w-0">
            <p className="font-semibold text-slate-600">{documentNumberLabel}</p>
            <p className="break-words text-[11.5px] font-bold text-slate-900" style={{ fontSize: "calc(11.5px * var(--doc-scale, 1))" }}>{documentNumber || "-"}</p>
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-slate-600">{documentDateLabel}</p>
            <p className="break-words text-[11.5px] font-bold text-slate-900" style={{ fontSize: "calc(11.5px * var(--doc-scale, 1))" }}>{documentDate || "-"}</p>
          </div>
          {cleanValidUntil && (
            <div className="min-w-0">
              <p className="font-semibold text-slate-600">Valid Until</p>
              <p className="break-words text-[11.5px] font-bold text-slate-900" style={{ fontSize: "calc(11.5px * var(--doc-scale, 1))" }}>{cleanValidUntil}</p>
            </div>
          )}
          {cleanReference && cleanReference !== "-" && cleanReference !== cleanValidUntil && (
            <div className="min-w-0">
              <p className="font-semibold text-slate-600">Ref.</p>
              <p className="break-words text-[11.5px] font-bold text-slate-900" style={{ fontSize: "calc(11.5px * var(--doc-scale, 1))" }}>{cleanReference}</p>
            </div>
          )}
        </div>
        <div className="mt-1 border-t border-slate-400 pt-1" style={{ ...densityMargin(4), ...densityPadding(4) }}>
          <h3 className="text-[10.5px] font-bold tracking-wide text-slate-700" style={{ fontSize: "calc(10.5px * var(--doc-scale, 1))" }}>{customShipToHeading}</h3>
          <p className="mt-1 text-[12.5px] font-bold leading-snug text-slate-900" style={{ ...densityMargin(4), fontSize: "calc(12.5px * var(--doc-scale, 1))" }}>{shipTo.name || "-"}</p>
          {shipTo.companyName && <p className="text-[11px] leading-[1.4] text-slate-800" style={{ fontSize: "calc(11px * var(--doc-scale, 1))" }}>{shipTo.companyName}</p>}
          <p className="mt-1 whitespace-pre-line text-[11px] leading-[1.4] text-slate-800" style={{ ...densityMargin(4), fontSize: "calc(11px * var(--doc-scale, 1))" }}>{partyAddress(shipTo) || "-"}</p>
          {shipToGstin && <p className="mt-1 text-[11px] leading-[1.4] text-slate-800" style={{ ...densityMargin(4), fontSize: "calc(11px * var(--doc-scale, 1))" }}><span className="font-bold">GSTIN:</span> {shipToGstin}</p>}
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
  roundOff?: number;
  grandTotal: number;
  paymentReceived?: number;
  balanceDue?: number;
  showGstInPrint?: boolean;
};

type TallyGSTStandardFooterProps = {
  company: TallyGSTStandardCompany | null;
  terms?: string;
  termsFontSize?: number;
  notes?: string;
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
  roundOff = 0,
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
    ...(Math.abs(roundOff) > 0 ? [["Round Off", roundOff, false] as [string, number, boolean]] : []),
    ["GRAND TOTAL", grandTotal, true],
    ...(paymentReceived === undefined ? [] : [["Payment Received", paymentReceived, false] as [string, number, boolean]]),
    ...(balanceDue === undefined ? [] : [["Balance Due", balanceDue, true] as [string, number, boolean]]),
  ];
  const summaryDetailStyle = {
    ...documentPreviewCellStyle(),
    fontSize: "calc(11.5px * var(--doc-scale, 1))",
  };
  const grandTotalLabelStyle = {
    ...documentPreviewCellStyle(),
    ...tableHeaderStyle,
    paddingTop: "10px",
    paddingBottom: "10px",
    fontSize: "calc(14px * var(--doc-scale, 1))",
  };
  const grandTotalAmountStyle = {
    ...documentPreviewCellStyle(),
    ...tableHeaderStyle,
    paddingTop: "10px",
    paddingBottom: "10px",
    fontSize: "calc(14.5px * var(--doc-scale, 1))",
  };

  return (
    <section className="w-full max-w-full text-[10px] leading-[1.28] text-slate-900" style={{ fontSize: "calc(10px * var(--doc-scale, 1))", lineHeight: "calc(1.22 * var(--doc-scale, 1))" }}>
      <table className="w-full max-w-full table-fixed border-collapse">
        <colgroup>
          <col style={{ width: "6%" }} />
          <col style={{ width: "51%" }} />
          <col style={{ width: "12%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "15%" }} />
        </colgroup>
        <tbody>
          {summaryRows.map(([label, amount, isGrandTotal]) => (
            <tr key={label} className={isGrandTotal ? "font-bold" : "text-[11.5px] font-semibold"}>
              {label === "GRAND TOTAL" ? (
                <th colSpan={3} className="border border-black px-3 py-2.5 text-right text-[14px] font-extrabold uppercase tracking-wide" style={grandTotalLabelStyle}>{label}</th>
              ) : (
                <>
                  <td colSpan={2} className="border-b border-slate-300 p-0" />
                  <th className="border-x border-b border-slate-300 px-2 py-0.5 text-right text-[11.5px] font-semibold" style={summaryDetailStyle}>{label}</th>
                  <td className="border-b border-slate-300 px-2 py-0.5 text-right text-[11.5px] font-semibold" style={summaryDetailStyle}>-</td>
                </>
              )}
              <td colSpan={label === "GRAND TOTAL" ? 2 : 1} className={`border border-black text-right ${label === "GRAND TOTAL" ? "overflow-visible whitespace-nowrap px-2.5 py-2.5 tabular-nums text-[14.5px] font-extrabold" : "whitespace-nowrap border-slate-300 px-2 py-0.5 text-[11.5px] font-semibold tabular-nums"}`} style={label === "GRAND TOTAL" ? grandTotalAmountStyle : summaryDetailStyle}>
                {label === "Round Off"
                  ? amount > 0
                    ? `+ ${currency(amount)}`
                    : amount < 0
                      ? `- ${currency(Math.abs(amount))}`
                      : currency(amount)
                  : currency(amount)}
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
  if (taxMode === "without-gst") return null;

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
            <th rowSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold uppercase tracking-wide" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>HSN/SAC</th>
            <th rowSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>Taxable Value</th>
            <th colSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>{taxMode === "interstate" ? "IGST" : "CGST"}</th>
            <th colSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>SGST</th>
            <th rowSpan={2} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>Total Tax Amount</th>
          </tr>
          <tr>
            {["Rate", "Amount", "Rate", "Amount"].map((label, index) => (
              <th key={`${label}-${index}`} className="border border-black px-2 py-0.5 text-center align-middle font-semibold" style={{ ...documentPreviewCellStyle(), ...tableHeaderStyle }}>{label}</th>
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
  terms,
  termsFontSize = 8.5,
  notes,
  "data-document-repeated-footer": repeatedFooter = false,
}: TallyGSTStandardFooterProps) {
  const termsContent = [terms, company?.termsAndConditions]
    .map((value) => value?.trim() ?? "")
    .filter((value, index, values) => value.length > 0 && values.indexOf(value) === index)
    .join("\n");
  const notesContent = notes?.trim() ?? "";
  const hasLegalContent = Boolean(termsContent || notesContent);
  const termsHtml = renderProductDescriptionHtml(termsContent);
  const companySeal = company?.companySealSignature || company?.sealUrl || company?.stampUrl || company?.signatureUrl;

  return (
    <section
      data-document-repeated-footer={repeatedFooter || undefined}
      className={`grid w-full max-w-full ${hasLegalContent ? "grid-cols-[1fr_1.35fr_1fr]" : "grid-cols-2"} border border-black bg-white text-[9px] leading-4 text-slate-900`}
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
      {hasLegalContent && (
        <div className="border-x border-black px-2 py-0.5" style={densityPadding(2)}>
          {termsContent && (
            <div>
              <h3 className="font-bold uppercase tracking-wider text-slate-950">Terms &amp; Conditions</h3>
              <div
                className="mt-1 whitespace-pre-line text-slate-800 [&_ol]:list-decimal [&_ol]:pl-4 [&_ul]:list-disc [&_ul]:pl-4"
                style={{ ...densityMargin(4), fontSize: `${termsFontSize}pt`, lineHeight: 1.35 }}
                dangerouslySetInnerHTML={{ __html: termsHtml }}
              />
            </div>
          )}
          {notesContent && (
            <div className={termsContent ? "mt-2" : ""} style={termsContent ? densityMargin(8) : undefined}>
              <h3 className="font-bold uppercase tracking-wider text-slate-950">Notes</h3>
              <p className="mt-1 whitespace-pre-line text-[9px] leading-[1.35] text-slate-800" style={{ ...densityMargin(4), fontSize: "calc(9px * var(--doc-scale, 1))", lineHeight: "calc(1.35 * var(--doc-scale, 1))" }}>{notesContent}</p>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-col items-center p-2 text-center" style={densityPadding(8)}>
        {companySeal && (
          <>
            <Image
              src={companySeal}
              alt=""
              width={320}
              height={160}
              unoptimized
              loading="eager"
              decoding="sync"
              className="h-20 w-full max-w-40 object-contain"
            />
            <p className="mt-1 font-semibold" style={densityMargin(4)}>Authorised Signatory</p>
            {company?.authorisedSignatoryName && <p>{company.authorisedSignatoryName}</p>}
            {company?.authorisedSignatoryDesignation && <p>{company.authorisedSignatoryDesignation}</p>}
          </>
        )}
      </div>
    </section>
  );
}
