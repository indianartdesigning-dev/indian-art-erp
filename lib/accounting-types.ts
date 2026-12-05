export type InventoryMovementType =
  | "Opening Stock"
  | "Purchase Receipt"
  | "Supplier Return"
  | "Stock Issue"
  | "Consumption"
  | "Adjustment In"
  | "Adjustment Out"
  | "Transfer In"
  | "Transfer Out";

export type InventoryMovement = {
  id: number;
  movementReference: string;
  date: string;
  companyId: number;
  productId: number;
  productName: string;
  unit: string;
  movementType: InventoryMovementType;
  quantityIn: number;
  quantityOut: number;
  unitCost: number;
  totalValue: number;
  sourceType: "manual";
  sourceId: number | null;
  location: string;
  remarks: string;
  idempotencyKey: string;
};

export type InventoryBalance = {
  companyId: number;
  productId: number;
  productName: string;
  category: string;
  unit: string;
  quantityIn: number;
  quantityOut: number;
  onHand: number;
  averageUnitCost: number;
  stockValue: number;
  reorderLevel: number;
  lowStock: boolean;
};

export type FinalWorkStatus = "Planned" | "In Progress" | "Completed" | "Pending Certificate" | "Submitted" | "Approved" | "Closed";

export type FinalWorkDocument = {
  id: string;
  kind: "certificate" | "seal-signature" | "supporting" | "work-photo";
  photoPhase?: "before" | "after";
  fileName: string;
  mediaType: "application/pdf" | "image/jpeg" | "image/png";
  size: number;
  uploadedAt: string;
  storageKey: string;
};

export type FinalWorkRecord = {
  id: number;
  createdBy?: { id: string; name: string };
  recordNumber: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  workName: string;
  workForName: string;
  workOrderNumber: string;
  workOrderDate: string;
  workLocation: string;
  workValue: number;
  workStartDate: string;
  completionDate: string;
  status: FinalWorkStatus;
  clientId: number | null;
  clientName: string;
  quotationReference: string;
  invoiceReference: string;
  purchaseOrderReference: string;
  certificateOfficerName: string;
  certificateOfficerDesignation: string;
  documents: FinalWorkDocument[];
  remarks: string;
  financialYear: string;
  archived: boolean;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
};
import type { CompanySnapshot } from "./company-types";

export type TransactionStatus = "Draft" | "Sent" | "Paid" | "Partially Paid" | "Overdue" | "Cancelled";
export type InvoiceStatus = TransactionStatus;
export type TaxMode = "local" | "interstate";
export type PaymentMode = "Cash" | "Bank Transfer" | "UPI" | "Cheque" | "Card" | "Other";

export type Supplier = {
  id: number;
  supplierCode?: string;
  companyId: number;
  name: string;
  legalName: string;
  contactPerson: string;
  mobile: string;
  alternateMobile: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  gstin: string;
  pan: string;
  paymentTerms: string;
  openingBalance: number;
  openingBalanceType?: "payable" | "advance";
  active: boolean;
  notes: string;
};

export type AccountingItem = {
  id: number;
  productId: number | null;
  productName: string;
  description?: string;
  hsn?: string;
  unit: string;
  quantity: number;
  rate: number;
  discountPercent: number;
  discountAmount: number;
  gstRate: number;
  grossAmount: number;
  taxableAmount: number;
  taxAmount: number;
  amount: number;
};

export type Purchase = {
  id: number;
  purchaseNumber: string;
  purchaseOrderId?: number | null;
  billNumber: string;
  billDate: string;
  dueDate: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  supplierId: number;
  supplierSnapshot: Supplier;
  items: AccountingItem[];
  taxMode: TaxMode;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  paymentMade: number;
  returnAmount: number;
  payable: number;
  status: TransactionStatus | "Received" | "Unpaid";
  notes: string;
  financialYear: string;
  purchaseOrderReceiptKey?: string;
  purchaseOrderReceiptFingerprint?: string;
  purchaseOrderReceiptLines?: PurchaseOrderReceiptLine[];
};

export type ExpenseCategory = "Office Expense" | "Rent" | "Electricity" | "Internet" | "Salary" | "Transport" | "Advertising" | "Printing" | "Software" | "Maintenance" | "Travel" | "Miscellaneous" | string;

export type Expense = {
  id: number;
  expenseNumber?: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  expenseDate: string;
  dueDate?: string;
  category: ExpenseCategory;
  description: string;
  vendor: string;
  amount: number;
  paidAmount?: number;
  outstanding?: number;
  paymentStatus?: "Unpaid" | "Partially Paid" | "Paid" | "Overdue";
  taxableAmount: number;
  gstRate: number;
  gstAmount: number;
  taxMode?: TaxMode;
  cgst?: number;
  sgst?: number;
  igst?: number;
  inputGstEligible?: boolean;
  paymentMode: PaymentMode;
  referenceNumber: string;
  notes: string;
  attachmentName: string;
  attachmentData: string;
  financialYear: string;
  status?: "Recorded" | "Cancelled";
};

export type Payment = {
  id: number;
  companyId: number;
  companySnapshot: CompanySnapshot;
  direction: "received" | "made";
  documentType: "invoice" | "purchase" | "expense";
  documentId: number;
  documentNumber: string;
  voucherNumber?: string;
  partyName: string;
  paymentDate: string;
  amount: number;
  paymentMode: PaymentMode;
  referenceNumber: string;
  notes: string;
  financialYear: string;
  idempotencyKey?: string;
  status?: "Recorded" | "Cancelled";
};

export type PaymentFollowUpRemark = {
  text: string;
  createdAt: string;
};

export type PaymentFollowUp = {
  id: number;
  clientName: string;
  contactNumber: string;
  invoiceNumber: string;
  totalAmount: number;
  dueDate: string;
  status: "Paid" | "Unpaid";
  paidDate?: string;
  paymentMode?: string;
  paymentReference?: string;
  remarksHistory: PaymentFollowUpRemark[];
  createdAt: string;
};

export type SalesAdjustment = {
  id: number;
  number: string;
  date: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  clientId: number;
  clientName: string;
  referenceInvoiceId: number | null;
  referenceInvoiceNumber: string;
  documentType: "credit-note" | "sales-return";
  taxMode: TaxMode;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  reason: string;
  financialYear: string;
};

export type PurchaseOrderReceiptLine = {
  purchaseOrderItemId: number;
  orderedQuantity: number;
  previouslyReceivedQuantity: number;
  receivedQuantity: number;
  remainingQuantity: number;
};

export type PurchaseOrderReceipt = {
  idempotencyKey: string;
  fingerprint: string;
  receiptDate: string;
  purchaseId: number;
  purchaseNumber: string;
  items: PurchaseOrderReceiptLine[];
};

export type PurchaseOrder = {
  id: number;
  orderNumber: string;
  date: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  supplierId: number;
  supplierSnapshot: Supplier;
  items: Array<AccountingItem & { receivedQuantity?: number }>;
  taxMode: TaxMode;
  total: number;
  status: "Draft" | "Pending Approval" | "Approved" | "Sent to Supplier" | "Partially Received" | "Completed/Received" | "Cancelled" | "Pending" | "Fully Received" | "Sent" | "Received" | "Completed";
  statusHistory?: Array<{ date: string; from?: string; to: string; notes: string }>;
  expectedDeliveryDate?: string;
  deliveryLocation?: string;
  deliveryInstructions?: string;
  terms?: string;
  purchaseId?: number | null;
  purchaseIds?: number[];
  receipts?: PurchaseOrderReceipt[];
  notes: string;
  financialYear: string;
};

export type PurchaseReturn = {
  id: number;
  returnNumber: string;
  purchaseId: number;
  purchaseNumber: string;
  returnDate: string;
  companyId: number;
  companySnapshot: CompanySnapshot;
  supplierId: number;
  supplierName: string;
  items: Array<AccountingItem & { purchaseItemId?: number }>;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  reason: string;
  financialYear: string;
  idempotencyKey?: string;
  idempotencyFingerprint?: string;
  status?: "Recorded" | "Cancelled";
};
