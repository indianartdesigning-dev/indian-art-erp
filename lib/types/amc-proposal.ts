export type AmcProposalTemplateId = "gsb" | "digital-led";

export type GsbProposalRate = {
  id: string;
  srNo: string;
  description: string;
  unit: string;
  rate: string;
};

export type GsbProposalValues = {
  issuerAddress: string;
  bankName: string;
  officeAddress: string;
  date: string;
  earlierCircle: string;
  earlierOrderDate: string;
  rates: GsbProposalRate[];
};

export type LedProposalScheduleRow = {
  id: string;
  year: string;
  rate: string;
  charge: string;
};

export type LedProposalValues = {
  issuerAddress: string;
  refNo: string;
  date: string;
  recipientDesignation: string;
  bankName: string;
  officeBranch: string;
  screenTitle: string;
  subject: string;
  originalRef: string;
  originalDate: string;
  schedule: LedProposalScheduleRow[];
};

export type AmcProposalBase = {
  id: string;
  companyId: number;
  createdAt: string;
  updatedAt: string;
};

export type GsbAmcProposal = AmcProposalBase & {
  templateId: "gsb";
  values: GsbProposalValues;
};

export type DigitalLedAmcProposal = AmcProposalBase & {
  templateId: "digital-led";
  values: LedProposalValues;
};

export type AmcProposal = GsbAmcProposal | DigitalLedAmcProposal;

export type ProposalBlock =
  | { type: "title"; text: string }
  | { type: "section"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[]; ordered?: boolean }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "signature"; lines: string[] };

export type ProposalPage = {
  blocks: ProposalBlock[];
};
