import type { WorkerModuleId } from "@/lib/types/worker-access";

export const ERP_MODULES = [
  { id: "dashboard", label: "Dashboard", href: "/", icon: "⌂", workerEnabled: false },
  { id: "reports", label: "Reports", href: "/reports", icon: "◎", workerEnabled: false },
  { id: "companies", label: "Companies", href: "/companies", icon: "◎", workerEnabled: false },
  { id: "clients", label: "Clients", href: "/clients", icon: "♙", workerEnabled: false },
  { id: "products", label: "Products", href: "/products", icon: "▤", workerEnabled: false },
  { id: "inventory", label: "Inventory", href: "/inventory", icon: "▣", workerEnabled: false },
  { id: "final-work-records", label: "Final Work Records", href: "/final-work-records", icon: "▦", workerEnabled: true },
  { id: "oplis", label: "OPLIS Intelligence", href: "/oplis", icon: "🏛", workerEnabled: false },
  { id: "amc", label: "🖥️ LED Screen AMC", href: "/amc", icon: "🖥️", workerEnabled: false },
  { id: "gsb-amc", label: "💡 GSB Sign Board AMC", href: "/gsb-amc", icon: "💡", workerEnabled: true },
  { id: "installations", label: "🖥️ New Screen Installations", href: "/installations", icon: " ", workerEnabled: true },
  { id: "site-survey", label: "📍 Site Survey & Rekky", href: "/site-survey/new", icon: "▤", workerEnabled: true },
  { id: "quotations", label: "Quotations", href: "/quotations", icon: "▥", workerEnabled: false },
  { id: "invoices", label: "Invoices", href: "/invoices", icon: "◈", workerEnabled: false },
  { id: "purchases", label: "Purchases", href: "/purchases", icon: "▦", workerEnabled: false },
  { id: "purchase-orders", label: "Purchase Orders", href: "/purchase-orders", icon: "♟", workerEnabled: false },
  { id: "purchase-returns", label: "Purchase Returns", href: "/purchase-returns", icon: "✓", workerEnabled: false },
  { id: "suppliers", label: "Suppliers", href: "/suppliers", icon: "₹", workerEnabled: false },
  { id: "expenses", label: "Expenses", href: "/expenses", icon: "✓", workerEnabled: false },
  { id: "payments", label: "Payments", href: "/payments", icon: "₹", workerEnabled: false },
] as const satisfies ReadonlyArray<{ id: WorkerModuleId; label: string; href: string; icon: string; workerEnabled: boolean }>;
