export const TASK_CATEGORIES = [
  "Design",
  "Printing",
  "Installation",
  "Fabrication",
  "Purchase",
  "Accounts",
  "Maintenance",
  "Client Follow-up",
  "Other",
] as const;

export const TASK_PRIORITIES = ["Critical", "High", "Medium", "Low"] as const;

export const TASK_STATUSES = [
  "Not Started",
  "Assigned",
  "In Progress",
  "On Hold",
  "Pending Approval",
  "Completed",
  "Cancelled",
] as const;

export type TaskCategory = (typeof TASK_CATEGORIES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type WorkTask = {
  id: string;
  taskNumber: string;
  title: string;
  description: string;
  category: TaskCategory;
  clientId: number | null;
  clientName: string;
  projectId: number | null;
  projectName: string;
  assignedToId: string;
  assignedToName: string;
  department: string;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string;
  deadline: string;
  progress: number;
  remarks: string;
  createdById: string;
  createdByName: string;
  attachmentIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type TaskActivity = {
  id: string;
  taskId: string;
  actorId: string;
  actorName: string;
  type:
    | "created"
    | "status_changed"
    | "reassigned"
    | "deadline_changed"
    | "progress_updated"
    | "remarks_updated"
    | "details_updated"
    | "attachment_added";
  message: string;
  createdAt: string;
};

export type TaskAttachment = {
  id: string;
  taskId: string;
  fileName: string;
  mediaType: string;
  size: number;
  storageKey: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string;
};

export type TaskNotification = {
  id: string;
  userId: string;
  taskId: string;
  taskNumber: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};

export type TaskMetrics = {
  total: number;
  notStarted: number;
  inProgress: number;
  completed: number;
  overdue: number;
  pendingApproval: number;
};

export type TaskDashboardData = {
  tasks: WorkTask[];
  metrics: TaskMetrics;
  unreadNotifications: number;
  currentUser: { id: string; name: string; role: "admin" | "worker" };
  clients: TaskClientOption[];
  projects: TaskProjectOption[];
  assignees: TaskAssigneeOption[];
  notifications: TaskNotification[];
};

export type TaskDetailData = {
  task: WorkTask;
  activities: TaskActivity[];
  attachments: TaskAttachmentView[];
};

export type TaskAttachmentView = TaskAttachment & { url: string };

export type TaskClientOption = {
  id: number;
  name: string;
  active: boolean;
};

export type TaskProjectOption = {
  id: number;
  name: string;
  clientId: number | null;
  clientName: string;
  archived: boolean;
};

export type TaskAssigneeOption = {
  id: string;
  name: string;
  username?: string;
  active: boolean;
};
