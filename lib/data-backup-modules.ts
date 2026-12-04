export const DATA_BACKUP_MODULES = [
  { id: "companies", label: "Companies", paths: ["/companies"] },
  { id: "clients", label: "Clients", paths: ["/clients"] },
  { id: "products", label: "Products", paths: ["/products"] },
  { id: "inventory", label: "Inventory", paths: ["/inventory"] },
  { id: "quotations", label: "Quotations", paths: ["/quotations"] },
  { id: "invoices", label: "Invoices", paths: ["/invoices"] },
  { id: "purchases", label: "Purchases", paths: ["/purchases"] },
  { id: "purchase-orders", label: "Purchase Orders", paths: ["/purchase-orders"] },
  { id: "purchase-returns", label: "Purchase Returns", paths: ["/purchase-returns"] },
  { id: "vendors", label: "Vendors", paths: ["/vendors"] },
  { id: "suppliers", label: "Suppliers", paths: ["/suppliers"] },
  { id: "expenses", label: "Expenses", paths: ["/expenses"] },
  { id: "payments", label: "Payments", paths: ["/payments"] },
  { id: "hrm", label: "HRM / Workers", paths: ["/hrm"] },
  { id: "operations", label: "Operations", paths: ["/operations"] },
  { id: "final-work-records", label: "Final Work Records", paths: ["/final-work-records"] },
  { id: "tracking", label: "Tracking", paths: ["/tracking"] },
  { id: "site-survey", label: "Site Surveys", paths: ["/site-survey"] },
  { id: "installations", label: "Installations", paths: ["/installations"] },
  { id: "work-management", label: "Work Management", paths: ["/work-management", "/worker"] },
  { id: "service-management", label: "Service Management", paths: ["/service-management"] },
  { id: "amc", label: "AMC", paths: ["/amc"] },
  { id: "amc-management", label: "AMC Management", paths: ["/amc-management"] },
  { id: "gsb-amc", label: "GSB AMC", paths: ["/gsb-amc"] },
  { id: "crm-sales", label: "CRM / Sales", paths: ["/crm-sales"] },
  { id: "gst", label: "GST", paths: ["/gst"] },
  { id: "oplis", label: "OPLIS", paths: ["/oplis"] },
  { id: "accounts-finance", label: "Accounts & Finance", paths: ["/accounts-finance"] },
] as const;

export type DataBackupModuleId = (typeof DATA_BACKUP_MODULES)[number]["id"];

export function dataBackupModuleForPath(pathname: string) {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return [...DATA_BACKUP_MODULES]
    .sort((left, right) => Math.max(...right.paths.map((path) => path.length)) - Math.max(...left.paths.map((path) => path.length)))
    .find((module) => module.paths.some((path) => normalizedPath === path || normalizedPath.startsWith(`${path}/`)));
}
