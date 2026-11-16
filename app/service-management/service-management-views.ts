export const SERVICE_VIEW_IDS = ["tickets", "renewals", "history", "warranty", "technicians", "portal"] as const;
export type ServiceView = typeof SERVICE_VIEW_IDS[number];
