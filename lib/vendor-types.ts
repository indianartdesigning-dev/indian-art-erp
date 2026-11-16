export const DEFAULT_VENDOR_CATEGORIES = [
  "Civil Contractor",
  "Electrical",
  "Fabrication",
  "Installation",
  "Painting",
  "Plumbing",
  "Printing",
  "Transport",
] as const;

export type Vendor = {
  id: number;
  name: string;
  managerName: string;
  phone: string;
  email: string;
  address: string;
  state: string;
  city: string;
  category: string;
  creditDays: number;
  creditLimitAmount: number;
  rating: number;
  remarks: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};
