import type { CompanySnapshot, DocumentLetterheadSettings } from "@/lib/company-types";
import type { DocumentItemValues } from "@/lib/document-columns";
import type { ShipToDetails } from "@/lib/ship-to";
import { printDocumentPreview, type DocumentPrintCallbacks } from "@/lib/document-preview-print";

type PdfItem = DocumentItemValues & { amount: number };

type PdfQuotation = {
  quotationNumber: string;
  quotationDate: string;
  validUntil: string;
  clientName: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email: string;
  billingAddress: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  shipToSameAsBillTo: boolean;
  shipTo: ShipToDetails;
  items: PdfItem[];
  discountPercent: number;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  taxMode: "local" | "interstate" | "without-gst";
  description: string;
  notes: string;
  terms: string;
  companySnapshot: CompanySnapshot;
  letterheadSettings?: DocumentLetterheadSettings;
  templateId: string;
};

export function downloadQuotationPdf(
  quotation: PdfQuotation,
  filename?: string,
  targetWindow?: Window,
  callbacks?: DocumentPrintCallbacks,
) {
  printDocumentPreview(
    "quotation",
    quotation.quotationNumber,
    quotation.items.map((item) => item.productDescription),
    filename,
    targetWindow,
    callbacks,
  );
}

export function printQuotationPdf(quotation: PdfQuotation) {
  printDocumentPreview(
    "quotation",
    quotation.quotationNumber,
    quotation.items.map((item) => item.productDescription),
  );
}
