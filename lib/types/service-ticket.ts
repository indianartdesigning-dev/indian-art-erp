export const SERVICE_CATEGORIES = [
  "Complaint",
  "Warranty Claim",
  "Breakdown",
  "Spare Replacement",
] as const;

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];
export const SERVICE_PRIORITIES = ["Critical", "Standard"] as const;
export type ServicePriority = (typeof SERVICE_PRIORITIES)[number];
export const SERVICE_STATUSES = [
  "Open",
  "Assigned",
  "In Progress",
  "Waiting on Customer",
  "Resolved",
  "Closed",
] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export type ServiceTicket = {
  id: string;
  ticketNumber: string;
  category: ServiceCategory;
  priority: ServicePriority;
  status: ServiceStatus;
  customerName: string;
  bankName: string;
  branchName: string;
  assetId: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  issueDescription: string;
  assignedTechnician: string;
  openedAt: string;
  targetResponseAt: string;
  resolvedAt: string;
  resolutionNotes: string;
  sparePart: string;
  oldSerialNumber: string;
  replacementSerialNumber: string;
  warrantyStatus: "Unknown" | "In Warranty" | "Out of Warranty";
  createdAt: string;
  updatedAt: string;
};
