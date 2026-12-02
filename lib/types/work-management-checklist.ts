export type WorkChecklistStatus = "pending" | "done";

export type WorkChecklistItem = {
  id: string;
  staffId: string;
  staffName: string;
  title: string;
  assignedDate: string;
  status: WorkChecklistStatus;
  completedAt: string | null;
};

export type WorkChecklistResponse = {
  items: WorkChecklistItem[];
  pendingCount: number;
  today: string;
  staffPhones: Record<string, string>;
};
