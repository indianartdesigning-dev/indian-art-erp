import type { CompanySnapshot, DocumentLetterheadSettings } from "@/lib/company-types";
import type { DocumentItemValues } from "@/lib/document-columns";
import type { ShipToDetails } from "@/lib/ship-to";
import { printDocumentPreview, type DocumentPrintCallbacks } from "@/lib/document-preview-print";

type InvoiceParty = {
  name: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
};

type InvoicePdfItem = DocumentItemValues & {
  discountPercent: number;
  discountAmount: number;
  taxAmount: number;
  taxableAmount: number;
  amount: number;
};

export type InvoicePdfData = {
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string;
  companySnapshot: CompanySnapshot;
  letterheadSettings?: DocumentLetterheadSettings;
  billTo: InvoiceParty;
  shipToSameAsBillTo: boolean;
  shipTo: ShipToDetails & { email: string };
  items: InvoicePdfItem[];
  taxMode: "local" | "interstate" | "without-gst";
  paymentTerms: string;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  grandTotal: number;
  paymentReceived: number;
  balanceDue: number;
  description: string;
  notes: string;
  terms: string;
  status: string;
  templateId: string;
};

export function downloadInvoicePdf(
  invoice: InvoicePdfData,
  filename?: string,
  targetWindow?: Window,
  callbacks?: DocumentPrintCallbacks,
) {
  printDocumentPreview(
    "invoice",
    invoice.invoiceNumber,
    invoice.items.map((item) => item.productDescription),
    filename,
    targetWindow,
    callbacks,
  );
}

export function printInvoicePdf(invoice: InvoicePdfData) {
  printDocumentPreview(
    "invoice",
    invoice.invoiceNumber,
    invoice.items.map((item) => item.productDescription),
  );
}
