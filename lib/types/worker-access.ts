export type WorkerModuleId =
  | "dashboard"
  | "reports"
  | "companies"
  | "clients"
  | "products"
  | "inventory"
  | "final-work-records"
  | "oplis"
  | "amc"
  | "gsb-amc"
  | "installations"
  | "site-survey"
  | "quotations"
  | "invoices"
  | "purchases"
  | "purchase-orders"
  | "purchase-returns"
  | "suppliers"
  | "expenses"
  | "payments"
  | `custom-${string}`;

export type WorkerScope = { mode: "own" | "assigned"; branchKeys: string[] };
export type WorkerScopes = Partial<Record<WorkerModuleId, WorkerScope>>;
