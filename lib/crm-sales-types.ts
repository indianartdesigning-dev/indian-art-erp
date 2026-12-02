export const CRM_SALES_CATEGORIES = [
  "leads",
  "bank-contacts",
  "pipeline",
  "partners",
  "tenders",
] as const;

export type CrmSalesCategory = (typeof CRM_SALES_CATEGORIES)[number];
export type CrmSalesFieldType = "text" | "email" | "tel" | "date" | "number" | "select" | "textarea";
export type CallingRemark = {
  id: string;
  at: string;
  callerName: string;
  text: string;
};

export const BANK_CONTACT_ROLES = ["Branch Manager", "Landlord", "Accountant", "Coordinator", "Custom"] as const;
export type BankContactRole = (typeof BANK_CONTACT_ROLES)[number];
export type BankContact = {
  id: string;
  role: BankContactRole;
  customRoleLabel?: string;
  name: string;
  phone: string;
  email?: string;
  status: "current" | "transferred";
  transferNote?: string;
  updatedAt: string;
};

export type CrmSalesField = {
  key: string;
  label: string;
  type: CrmSalesFieldType;
  required?: boolean;
  options?: readonly string[];
  placeholder?: string;
};

type CrmSalesSection = {
  title: string;
  description: string;
  icon: string;
  fields: readonly CrmSalesField[];
  tableFields: readonly string[];
};

export const CRM_SALES_SECTIONS: Record<CrmSalesCategory, CrmSalesSection> = {
  leads: {
    title: "Calling & Follow-ups",
    description: "Excel-style bank and branch calling sheet for client calls, landlord coordination, BM follow-ups, and next actions.",
    icon: "◎",
    fields: [
      { key: "clientName", label: "Client Name", type: "text", required: true, placeholder: "Canara Bank" },
      { key: "workSubject", label: "Work / Subject", type: "text", required: true, placeholder: "LED Screen Installation" },
      { key: "state", label: "State", type: "text", required: true, placeholder: "Madhya Pradesh" },
      { key: "cityDistrict", label: "City / District", type: "text", required: true, placeholder: "Jabalpur" },
      { key: "branch", label: "Branch", type: "text", required: true, placeholder: "Vijay Nagar" },
      { key: "landlordName", label: "Landlord Name", type: "text", placeholder: "Landlord name" },
      { key: "landlordPhone", label: "Landlord Mobile", type: "tel", placeholder: "10-digit mobile number" },
      { key: "bmName", label: "Branch Manager (BM) Name", type: "text", placeholder: "BM name" },
      { key: "bmPhone", label: "BM Mobile", type: "tel", placeholder: "10-digit mobile number" },
      { key: "nocStatus", label: "Landlord Discussion / NOC Status", type: "textarea", placeholder: "No objection, you can move forward" },
      { key: "nextFollowUp", label: "Next Follow-up Date", type: "date" },
      { key: "resultStatus", label: "Result / Status", type: "select", options: ["Interested / Approved", "Photos Shared", "Not Answering", "Pending with BM", "Landlord NOC Pending", "Converted to Order", "Rejected"] },
    ],
    tableFields: ["clientName", "workSubject", "state", "cityDistrict", "branch", "landlordName", "landlordPhone", "bmName", "bmPhone", "nocStatus", "nextFollowUp", "resultStatus"],
  },
  "bank-contacts": {
    title: "Bank contacts & branches",
    description: "Manage bank branches, role-based contacts, and transfer history in one bank-wise directory.",
    icon: "⌂",
    fields: [
      { key: "bankName", label: "Bank name", type: "text", required: true },
      { key: "state", label: "State", type: "text" },
      { key: "city", label: "City", type: "text", required: true },
      { key: "branchName", label: "Branch name", type: "text", required: true },
      { key: "branchCode", label: "Branch code", type: "text" },
      { key: "address", label: "Address", type: "textarea" },
    ],
    tableFields: ["bankName", "state", "city", "branchName", "branchCode", "address"],
  },
  pipeline: {
    title: "Sales pipeline & meetings",
    description: "Manage opportunities from qualification through meetings, quotations, and closure.",
    icon: "↗",
    fields: [
      { key: "opportunityName", label: "Opportunity", type: "text", required: true },
      { key: "bankName", label: "Bank / client", type: "text", required: true },
      { key: "branchName", label: "Branch", type: "text" },
      { key: "stage", label: "Pipeline stage", type: "select", required: true, options: ["Qualification", "Needs Analysis", "Meeting", "Quotation", "Negotiation", "Won", "Lost"] },
      { key: "estimatedValue", label: "Estimated value (₹)", type: "number", required: true },
      { key: "probability", label: "Win probability (%)", type: "number" },
      { key: "expectedCloseDate", label: "Expected close date", type: "date" },
      { key: "nextMeetingDate", label: "Next meeting", type: "date" },
      { key: "meetingNotes", label: "Meeting notes", type: "textarea" },
      { key: "quotationReference", label: "Quotation reference", type: "text" },
      { key: "owner", label: "Opportunity owner", type: "text" },
    ],
    tableFields: ["opportunityName", "bankName", "stage", "estimatedValue", "probability", "expectedCloseDate", "quotationReference"],
  },
  partners: {
    title: "Channel partners & commissions",
    description: "Maintain partner agreements and track commission rates, earnings, and settlements.",
    icon: "◇",
    fields: [
      { key: "partnerName", label: "Partner name", type: "text", required: true },
      { key: "partnerType", label: "Partner type", type: "select", required: true, options: ["Referral Partner", "Reseller", "Consultant", "System Integrator", "Other"] },
      { key: "contactPerson", label: "Contact person", type: "text", required: true },
      { key: "phone", label: "Phone", type: "tel" },
      { key: "email", label: "Email", type: "email" },
      { key: "region", label: "Region", type: "text" },
      { key: "commissionRate", label: "Commission rate (%)", type: "number", required: true },
      { key: "agreementStatus", label: "Agreement status", type: "select", required: true, options: ["Draft", "Active", "Expired", "Suspended"] },
      { key: "commissionEarned", label: "Commission earned (₹)", type: "number" },
      { key: "commissionPaid", label: "Commission paid (₹)", type: "number" },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
    tableFields: ["partnerName", "partnerType", "contactPerson", "region", "commissionRate", "agreementStatus", "commissionEarned", "commissionPaid"],
  },
  tenders: {
    title: "Tender tracking & order conversion",
    description: "Track tender timelines, submission status, and conversion of awarded tenders into orders.",
    icon: "▤",
    fields: [
      { key: "tenderTitle", label: "Tender title", type: "text", required: true },
      { key: "bankName", label: "Issuing bank / organization", type: "text", required: true },
      { key: "tenderReference", label: "Tender reference", type: "text", required: true },
      { key: "publishDate", label: "Publish date", type: "date" },
      { key: "submissionDeadline", label: "Submission deadline", type: "date", required: true },
      { key: "estimatedValue", label: "Estimated value (₹)", type: "number" },
      { key: "tenderStage", label: "Tender stage", type: "select", required: true, options: ["Identified", "Under Review", "Preparing Bid", "Submitted", "Evaluation", "Awarded", "Lost", "Cancelled"] },
      { key: "owner", label: "Tender owner", type: "text" },
      { key: "orderStatus", label: "Order conversion", type: "select", required: true, options: ["Not Applicable", "Pending", "Converted"] },
      { key: "orderReference", label: "Sales order reference", type: "text" },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
    tableFields: ["tenderTitle", "bankName", "tenderReference", "submissionDeadline", "estimatedValue", "tenderStage", "orderStatus", "orderReference"],
  },
};

export type CrmSalesRecord = {
  id: number;
  category: CrmSalesCategory;
  values: Record<string, string>;
  remarks?: CallingRemark[];
  contacts?: BankContact[];
  createdAt: string;
  updatedAt: string;
};
