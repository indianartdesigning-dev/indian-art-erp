export const quotationTemplates = [
  {
    id: "classic",
    name: "Classic Corporate",
    description: "A familiar formal layout for client and tender submissions.",
    accent: "#245b50",
    accentText: "#ffffff",
    layout: "classic",
  },
  {
    id: "modern",
    name: "Modern Professional",
    description: "Structured typography with a crisp contemporary header.",
    accent: "#155e75",
    accentText: "#ffffff",
    layout: "modern",
  },
  {
    id: "premium-dark",
    name: "Premium Dark",
    description: "A confident dark masthead for premium proposals.",
    accent: "#17212b",
    accentText: "#f4d47c",
    layout: "premium-dark",
  },
  {
    id: "minimal",
    name: "Clean Minimal",
    description: "Quiet lines and generous whitespace for clear reading.",
    accent: "#475569",
    accentText: "#ffffff",
    layout: "minimal",
  },
  {
    id: "corporate",
    name: "Indian Business",
    description: "A balanced business format with a strong quote summary.",
    accent: "#984321",
    accentText: "#ffffff",
    layout: "indian-business",
  },
  {
    id: "bold-header",
    name: "Bold Header",
    description: "A high-contrast title bar that makes the quote easy to scan.",
    accent: "#263b63",
    accentText: "#ffffff",
    layout: "bold-header",
  },
  {
    id: "elegant-gold",
    name: "Elegant Gold",
    description: "Restrained gold accents for polished client proposals.",
    accent: "#8b6a27",
    accentText: "#fffaf0",
    layout: "elegant-gold",
  },
  {
    id: "simple-gst",
    name: "Simple GST Quote",
    description: "A straightforward tax-first layout with clearly separated GST.",
    accent: "#17623f",
    accentText: "#ffffff",
    layout: "simple-gst",
  },
  {
    id: "tally-classic",
    name: "Tally Classic / Prime",
    description: "A premium A4 invoice and quotation with clear GST detail and polished corporate styling.",
    accent: "#1f2937",
    accentText: "#ffffff",
    layout: "tally-classic",
  },
  {
    id: "tally-gst-standard",
    name: "Tally GST Standard",
    description: "A traditional GST document layout with party details, HSN tax summary, and bank information.",
    accent: "#334155",
    accentText: "#ffffff",
    layout: "tally-gst-standard",
  },
  {
    id: "custom-letterhead",
    name: "Custom Letterhead Overlay",
    description: "Use your own full-page A4 letterhead image with calibrated content margins.",
    accent: "#245b50",
    accentText: "#ffffff",
    layout: "minimal",
  },
  {
    id: "executive-striped",
    name: "Executive Striped Grid",
    description: "A crisp executive statement with alternating rows and compact document metadata.",
    accent: "#0f766e",
    accentText: "#ffffff",
    layout: "executive-striped",
  },
  {
    id: "architectural-minimal",
    name: "Architectural Minimal",
    description: "A spacious proposal format with refined horizontal rules and restrained typography.",
    accent: "#475569",
    accentText: "#ffffff",
    layout: "architectural-minimal",
  },
  {
    id: "corporate-double-frame",
    name: "Corporate Double-Frame",
    description: "A formal tender ledger with a framed document edge and structured party details.",
    accent: "#1e3a8a",
    accentText: "#ffffff",
    layout: "corporate-double-frame",
  },
  {
    id: "modern-accent-sidebar",
    name: "Modern Accent Sidebar",
    description: "A contemporary layout with a strong side accent, tinted party cards, and a total pill.",
    accent: "#0f766e",
    accentText: "#ffffff",
    layout: "modern-accent-sidebar",
  },
  {
    id: "royal-bank-ledger",
    name: "Royal Bank Ledger",
    description: "A formal bank ledger with a full-grid table and an authorized-signatory footer.",
    accent: "#1e3a8a",
    accentText: "#ffffff",
    layout: "royal-bank-ledger",
  },
  {
    id: "clean-modern-boxed",
    name: "Clean Modern Boxed",
    description: "A clean modern statement with horizontal row dividers and a rounded totals card.",
    accent: "#0f766e",
    accentText: "#ffffff",
    layout: "clean-modern-boxed",
  },
] as const;

export type QuotationTemplateId = (typeof quotationTemplates)[number]["id"];
export type QuotationTemplate = (typeof quotationTemplates)[number];

export function isQuotationTemplateId(value: unknown): value is QuotationTemplateId {
  return quotationTemplates.some((template) => template.id === value);
}

export function getQuotationTemplate(value: unknown): QuotationTemplate {
  return quotationTemplates.find((template) => template.id === value) ?? quotationTemplates[0];
}
