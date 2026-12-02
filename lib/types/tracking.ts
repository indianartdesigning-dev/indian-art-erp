export const SURVEY_CERTIFICATE_STATUSES = ["Pending", "Yes", "No"] as const;
export const SURVEY_STATUSES = ["Pending", "Completed", "Not required"] as const;
export const APPROVAL_STATUSES = ["Pending", "Approved", "Rejected"] as const;
export const INSTALLATION_STATUSES = ["Not Started", "Scheduled", "In Progress", "On Hold", "Completed"] as const;
export const COMPLETION_STATUSES = ["Pending", "Done"] as const;
export const PAYMENT_STATUSES = ["Pending", "Partially paid", "Done"] as const;

export type SurveyCertificateStatus = (typeof SURVEY_CERTIFICATE_STATUSES)[number];
export type SurveyStatus = (typeof SURVEY_STATUSES)[number];
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];
export type InstallationStatus = (typeof INSTALLATION_STATUSES)[number];
export type CompletionStatus = (typeof COMPLETION_STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const TRACKING_STAGE_FIELDS = [
  "surveyStatus",
  "surveyCertificateStatus",
  "approvalStatus",
  "designApprovalStatus",
  "printingStatus",
  "workOrderStatus",
  "installationStatus",
  "installationCertificateStatus",
  "invoiceStatus",
  "paymentStatus",
] as const;

export type TrackingStageField = (typeof TRACKING_STAGE_FIELDS)[number];

export type TrackingRecord = {
  id: string;
  clientId: number;
  workName: string;
  quotationId: number | null;
  surveyId: string;
  invoiceId: number | null;
  invoiceNumber: string;
  finalWorkRecordId: number | null;
  finalWorkRecordNumber: string;
  clientName: string;
  surveyStatus: SurveyStatus;
  surveyCertificateStatus: SurveyCertificateStatus;
  surveyCertificateRemarks: string;
  quotationNumber: string;
  approvalStatus: ApprovalStatus;
  designApprovalStatus: ApprovalStatus;
  printingStatus: CompletionStatus;
  workOrderStatus: CompletionStatus;
  designApprovedBy: string;
  designProofUrl: string;
  designFilePath: string;
  printingVendorName: string;
  printingSpecs: string;
  workOrderAttachmentUrl: string;
  workOrderRemarks: string;
  scheduledExecutionDate: string;
  stageDueDate: string;
  installationStatus: InstallationStatus;
  installationCertificateStatus: SurveyCertificateStatus;
  installationCertificateRemarks: string;
  invoiceStatus: CompletionStatus;
  paymentStatus: PaymentStatus;
  paymentPendingReason: string;
  manualOverrides?: TrackingStageField[];
  projectId?: number | null;
  projectTitle?: string;
  createdAt: string;
  updatedAt: string;
};

export type TrackingClientOption = {
  id: number;
  name: string;
  active: boolean;
};

export type TrackingSurveyOption = {
  id: string;
  surveyDate: string;
  clientName: string;
  branchName: string;
  clientId: number | null;
  archived: boolean;
};

export type TrackingQuotationOption = {
  id: number;
  quotationNumber: string;
  clientId: number;
  status: string;
  workName: string;
  surveyId: string;
};

export type TrackingDashboardData = {
  records: TrackingRecord[];
  clients: TrackingClientOption[];
  surveys: TrackingSurveyOption[];
  quotations: TrackingQuotationOption[];
};
