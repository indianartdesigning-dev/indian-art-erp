export const CRM_SALES_CATEGORIES = [
  "leads",
  "bank-contacts",
  "pipeline",
  "partners",
  "tenders",
] as const;

export type CrmSalesCategory = (typeof CRM_SALES_CATEGORIES)[number];
export type CrmSalesFieldType = "text" | "email" | "tel" | "date" | "number" | "select" | "textarea";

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
    title: "Lead management & follow-ups",
    description: "Track prospects, telecalling activity, lead ownership, and next follow-up commitments.",
    icon: "◎",
    fields: [
      { key: "leadName", label: "Lead / organization", type: "text", required: true },
      { key: "bankName", label: "Bank / organization", type: "text" },
      { key: "contactPerson", label: "Contact person", type: "text", required: true },
      { key: "phone", label: "Phone", type: "tel", required: true },
      { key: "email", label: "Email", type: "email" },
      { key: "leadSource", label: "Lead source", type: "select", required: true, options: ["Referral", "Website", "Tender", "Telecalling", "Existing Client", "Other"] },
      { key: "leadStage", label: "Lead stage", type: "select", required: true, options: ["New", "Contacted", "Qualified", "Proposal", "Negotiation", "Won", "Lost"] },
      { key: "owner", label: "Lead owner", type: "text" },
      { key: "lastContactDate", label: "Last contact date", type: "date" },
      { key: "callOutcome", label: "Call outcome", type: "select", options: ["Connected", "No Answer", "Callback Requested", "Meeting Scheduled", "Not Interested"] },
      { key: "nextFollowUp", label: "Next follow-up", type: "date" },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
    tableFields: ["leadName", "contactPerson", "phone", "leadSource", "leadStage", "owner", "nextFollowUp"],
  },
  "bank-contacts": {
    title: "Bank contacts & branches",
    description: "Build a bank-wise directory of branches, key contacts, and decision makers.",
    icon: "⌂",
    fields: [
      { key: "bankName", label: "Bank name", type: "text", required: true },
      { key: "branchName", label: "Branch name", type: "text", required: true },
      { key: "branchCode", label: "Branch code", type: "text" },
      { key: "city", label: "City", type: "text", required: true },
      { key: "state", label: "State", type: "text" },
      { key: "contactPerson", label: "Contact / decision maker", type: "text", required: true },
      { key: "designation", label: "Designation", type: "text" },
      { key: "phone", label: "Phone", type: "tel" },
      { key: "email", label: "Email", type: "email" },
      { key: "decisionRole", label: "Decision role", type: "select", options: ["Decision Maker", "Influencer", "Procurement", "Technical", "Other"] },
      { key: "relationshipStatus", label: "Relationship status", type: "select", required: true, options: ["Prospect", "Active", "Dormant"] },
      { key: "notes", label: "Notes", type: "textarea" },
    ],
    tableFields: ["bankName", "branchName", "branchCode", "city", "contactPerson", "designation", "phone", "relationshipStatus"],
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
  createdAt: string;
  updatedAt: string;
};
