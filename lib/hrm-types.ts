export const HRM_CATEGORIES = [
  "employees",
  "attendance",
  "payroll",
  "performance",
  "hiring",
  "roles",
] as const;

export type HrmCategory = (typeof HRM_CATEGORIES)[number];
export type HrmFieldType = "text" | "email" | "tel" | "date" | "month" | "number" | "select" | "textarea";

export type HrmField = {
  key: string;
  label: string;
  type: HrmFieldType;
  required?: boolean;
  options?: readonly string[];
  placeholder?: string;
};

type HrmSection = {
  title: string;
  description: string;
  icon: string;
  fields: readonly HrmField[];
  tableFields: readonly string[];
};

export const HRM_SECTIONS: Record<HrmCategory, HrmSection> = {
  employees: {
    title: "Employee database",
    description: "Maintain employee profiles, joining details, and document verification.",
    icon: "♙",
    fields: [
      { key: "employeeId", label: "Employee ID", type: "text", required: true },
      { key: "employeeName", label: "Employee name", type: "text", required: true },
      { key: "department", label: "Department", type: "text", required: true },
      { key: "designation", label: "Designation", type: "text", required: true },
      { key: "workEmail", label: "Work email", type: "email" },
      { key: "phone", label: "Phone", type: "tel" },
      { key: "joiningDate", label: "Joining date", type: "date", required: true },
      { key: "employmentStatus", label: "Employment status", type: "select", required: true, options: ["Active", "Probation", "On Leave", "Exited"] },
      { key: "reportingManager", label: "Reporting manager", type: "text" },
      { key: "documentStatus", label: "Document status", type: "select", required: true, options: ["Pending", "Submitted", "Verified"] },
      { key: "identityProof", label: "Identity proof", type: "select", options: ["Pending", "Submitted", "Verified"] },
      { key: "taxDocument", label: "Tax document", type: "select", options: ["Pending", "Submitted", "Verified"] },
      { key: "addressProof", label: "Address proof", type: "select", options: ["Pending", "Submitted", "Verified"] },
      { key: "educationCertificates", label: "Education certificates", type: "select", options: ["Pending", "Submitted", "Verified"] },
    ],
    tableFields: ["employeeId", "employeeName", "department", "designation", "joiningDate", "employmentStatus", "documentStatus"],
  },
  attendance: {
    title: "Attendance, leave & shifts",
    description: "Record daily attendance, shift assignments, and leave requests and approvals.",
    icon: "◷",
    fields: [
      { key: "employeeName", label: "Employee name", type: "text", required: true },
      { key: "attendanceDate", label: "Attendance date", type: "date", required: true },
      { key: "attendanceStatus", label: "Attendance status", type: "select", required: true, options: ["Present", "Absent", "Work From Home", "Leave"] },
      { key: "shift", label: "Shift", type: "select", required: true, options: ["General", "Morning", "Evening", "Night"] },
      { key: "leaveType", label: "Leave type", type: "select", options: ["Casual", "Sick", "Earned", "Unpaid"] },
      { key: "leaveFrom", label: "Leave from", type: "date" },
      { key: "leaveTo", label: "Leave to", type: "date" },
      { key: "leaveStatus", label: "Leave approval", type: "select", required: true, options: ["Not Requested", "Pending", "Approved", "Rejected"] },
      { key: "hoursWorked", label: "Hours worked", type: "number", placeholder: "e.g. 8" },
    ],
    tableFields: ["employeeName", "attendanceDate", "attendanceStatus", "shift", "leaveType", "leaveStatus", "hoursWorked"],
  },
  payroll: {
    title: "Payroll & reimbursements",
    description: "Track monthly salary, incentives, reimbursements, deductions, and payment status.",
    icon: "₹",
    fields: [
      { key: "employeeName", label: "Employee name", type: "text", required: true },
      { key: "payPeriod", label: "Pay period", type: "month", required: true },
      { key: "baseSalary", label: "Base salary (₹)", type: "number", required: true },
      { key: "incentives", label: "Incentives (₹)", type: "number" },
      { key: "reimbursement", label: "Reimbursement (₹)", type: "number" },
      { key: "deductions", label: "Deductions (₹)", type: "number" },
      { key: "paymentStatus", label: "Payment status", type: "select", required: true, options: ["Draft", "Approved", "Paid"] },
      { key: "paymentDate", label: "Payment date", type: "date" },
    ],
    tableFields: ["employeeName", "payPeriod", "baseSalary", "incentives", "reimbursement", "deductions", "paymentStatus"],
  },
  performance: {
    title: "Targets & performance",
    description: "Set employee targets, record results, and document periodic reviews.",
    icon: "↗",
    fields: [
      { key: "employeeName", label: "Employee name", type: "text", required: true },
      { key: "reviewPeriod", label: "Review period", type: "text", required: true, placeholder: "e.g. Q1 2026" },
      { key: "target", label: "Target", type: "text", required: true },
      { key: "achievement", label: "Achievement", type: "text" },
      { key: "rating", label: "Performance rating", type: "select", required: true, options: ["Needs Improvement", "Meets Expectations", "Exceeds Expectations", "Outstanding"] },
      { key: "reviewStatus", label: "Review status", type: "select", required: true, options: ["Draft", "In Review", "Completed"] },
      { key: "managerComments", label: "Manager comments", type: "textarea" },
    ],
    tableFields: ["employeeName", "reviewPeriod", "target", "achievement", "rating", "reviewStatus"],
  },
  hiring: {
    title: "Hiring & employee lifecycle",
    description: "Manage candidate pipelines, onboarding milestones, and employee exits.",
    icon: "＋",
    fields: [
      { key: "candidateName", label: "Candidate / employee name", type: "text", required: true },
      { key: "jobTitle", label: "Job title", type: "text", required: true },
      { key: "department", label: "Department", type: "text", required: true },
      { key: "applicationDate", label: "Application date", type: "date" },
      { key: "hiringStage", label: "Hiring / onboarding stage", type: "select", required: true, options: ["Applied", "Interview", "Offer", "Onboarding", "Joined", "Exited", "Rejected"] },
      { key: "offerStatus", label: "Offer status", type: "select", options: ["Not Sent", "Sent", "Accepted", "Declined"] },
      { key: "joiningDate", label: "Joining date", type: "date" },
      { key: "exitDate", label: "Exit date", type: "date" },
      { key: "exitReason", label: "Exit reason", type: "textarea" },
    ],
    tableFields: ["candidateName", "jobTitle", "department", "hiringStage", "offerStatus", "joiningDate", "exitDate"],
  },
  roles: {
    title: "Roles & reporting",
    description: "Keep an auditable register of employee roles and reporting relationships.",
    icon: "⌘",
    fields: [
      { key: "employeeName", label: "Employee name", type: "text", required: true },
      { key: "department", label: "Department", type: "text", required: true },
      { key: "systemRole", label: "System role", type: "select", required: true, options: ["Administrator", "HR Manager", "Department Manager", "Employee", "Finance"] },
      { key: "reportingManager", label: "Reporting manager", type: "text" },
      { key: "accessStatus", label: "Access status", type: "select", required: true, options: ["Active", "Pending", "Suspended"] },
      { key: "effectiveDate", label: "Effective date", type: "date", required: true },
    ],
    tableFields: ["employeeName", "department", "systemRole", "reportingManager", "accessStatus", "effectiveDate"],
  },
};

export type HrmRecord = {
  id: number;
  category: HrmCategory;
  values: Record<string, string>;
  createdAt: string;
  updatedAt: string;
};
