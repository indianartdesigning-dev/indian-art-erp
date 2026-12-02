import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { readRecords, writeRecords } from "@/lib/accounting-store";
import { isSameOriginRequest, readInstallationUsers } from "@/lib/installation-auth";
import { requireWorkManagementSession, userCanAccessTask } from "@/lib/work-management-auth";
import {
  TASK_CATEGORIES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type TaskActivity,
  type TaskAssigneeOption,
  type TaskClientOption,
  type TaskDashboardData,
  type TaskNotification,
  type TaskProjectOption,
  type WorkTask,
} from "@/lib/types/work-management";
import type { InstallationSession, InstallationUser } from "@/lib/types/installation-user";
import type { FinalWorkRecord } from "@/lib/accounting-types";

type ClientRecord = { id: number; name?: string; companyName?: string; active?: boolean };
type TaskInput = Record<string, unknown>;

const editableFields = [
  "title", "description", "category", "clientId", "projectId", "assignedToId",
  "department", "priority", "status", "startDate", "deadline", "progress", "remarks",
] as const;

function isObject(value: unknown): value is TaskInput {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function taskMetrics(tasks: WorkTask[]) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
  return {
    total: tasks.length,
    notStarted: tasks.filter((task) => task.status === "Not Started").length,
    inProgress: tasks.filter((task) => task.status === "In Progress").length,
    completed: tasks.filter((task) => task.status === "Completed").length,
    overdue: tasks.filter((task) => task.status !== "Completed" && task.status !== "Cancelled" && task.deadline < today).length,
    pendingApproval: tasks.filter((task) => task.status === "Pending Approval").length,
  };
}

function validateInput(
  input: TaskInput,
  users: InstallationUser[],
  clients: ClientRecord[],
  projects: FinalWorkRecord[],
  existing?: WorkTask,
) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const department = typeof input.department === "string" ? input.department.trim() : "";
  const remarks = typeof input.remarks === "string" ? input.remarks.trim() : "";
  if (!title || title.length > 180) return "Enter a task title up to 180 characters.";
  if (!description || description.length > 5000) return "Enter a task description up to 5,000 characters.";
  if (!department || department.length > 120) return "Enter a department up to 120 characters.";
  if (remarks.length > 3000) return "Remarks must be 3,000 characters or fewer.";
  if (typeof input.category !== "string" || !TASK_CATEGORIES.includes(input.category as (typeof TASK_CATEGORIES)[number])) return "Choose a valid task category.";
  if (typeof input.priority !== "string" || !TASK_PRIORITIES.includes(input.priority as (typeof TASK_PRIORITIES)[number])) return "Choose a valid task priority.";
  if (typeof input.status !== "string" || !TASK_STATUSES.includes(input.status as (typeof TASK_STATUSES)[number])) return "Choose a valid task status.";
  if (!isDate(input.startDate) || !isDate(input.deadline) || input.deadline < input.startDate) return "Enter valid dates and ensure the deadline is not before the start date.";
  const progress = Number(input.progress);
  if (!Number.isInteger(progress) || progress < 0 || progress > 100) return "Progress must be a whole number from 0 to 100.";

  const assignedToId = typeof input.assignedToId === "string" ? input.assignedToId : "";
  const assignee = users.find((user) => user.id === assignedToId && user.role === "worker"
    && (user.active || user.id === existing?.assignedToId));
  if (!assignee) return "Select an active employee account.";

  const clientId = input.clientId === null || input.clientId === "" || input.clientId === undefined ? null : Number(input.clientId);
  if (clientId !== null && (!Number.isInteger(clientId) || !clients.some((client) => client.id === clientId
    && (client.active !== false || client.id === existing?.clientId)))) {
    return "Select a valid active client.";
  }
  const projectId = input.projectId === null || input.projectId === "" || input.projectId === undefined ? null : Number(input.projectId);
  const project = projectId === null ? undefined : projects.find((record) => record.id === projectId
    && (!record.archived || record.id === existing?.projectId));
  if (projectId !== null && (!Number.isInteger(projectId) || !project)) return "Select a valid active project.";
  const client = clientId === null ? undefined : clients.find((record) => record.id === clientId);
  if (project?.clientId !== null && project?.clientId !== undefined && project.clientId !== clientId) {
    return "The selected project belongs to a different client.";
  }

  return {
    title,
    description,
    category: input.category as WorkTask["category"],
    clientId,
    clientName: client ? String(client.name ?? client.companyName ?? "") : "",
    projectId,
    projectName: project ? `${project.recordNumber} · ${project.workName}` : "",
    assignedToId: assignee.id,
    assignedToName: assignee.name,
    department,
    priority: input.priority as WorkTask["priority"],
    status: input.status as WorkTask["status"],
    startDate: input.startDate,
    deadline: input.deadline,
    progress: input.status === "Completed" ? 100 : progress,
    remarks,
  };
}

function makeActivity(
  taskId: string,
  actor: InstallationSession,
  type: TaskActivity["type"],
  message: string,
): TaskActivity {
  return { id: randomUUID(), taskId, actorId: actor.userId, actorName: actor.name, type, message, createdAt: new Date().toISOString() };
}

function makeNotification(task: WorkTask, userId: string, message: string): TaskNotification {
  return { id: randomUUID(), userId, taskId: task.id, taskNumber: task.taskNumber, message, createdAt: new Date().toISOString(), readAt: null };
}

function saveWithActivities(tasks: WorkTask[], activities: TaskActivity[], notifications?: TaskNotification[]) {
  const previousTasks = readRecords<WorkTask>("work-management-tasks.json");
  const previousActivities = readRecords<TaskActivity>("work-management-activities.json");
  const previousNotifications = notifications ? readRecords<TaskNotification>("work-management-notifications.json") : undefined;
  try {
    writeRecords("work-management-tasks.json", tasks);
    writeRecords("work-management-activities.json", activities);
    if (notifications) writeRecords("work-management-notifications.json", notifications);
  } catch (error) {
    writeRecords("work-management-tasks.json", previousTasks);
    writeRecords("work-management-activities.json", previousActivities);
    if (previousNotifications) writeRecords("work-management-notifications.json", previousNotifications);
    throw error;
  }
}

export async function GET(request: Request) {
  const auth = requireWorkManagementSession(request);
  if (auth.error) return auth.error;
  try {
    const tasks = readRecords<WorkTask>("work-management-tasks.json")
      .filter((task) => userCanAccessTask(auth.session, task))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const userNotifications = readRecords<TaskNotification>("work-management-notifications.json")
      .filter((notification) => notification.userId === auth.session.userId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, 50);
    const assignedIds = new Set(tasks.map((task) => task.assignedToId));
    const assignees = readInstallationUsers()
      .filter((user) => user.role === "worker" && (user.active || assignedIds.has(user.id)))
      .map((user): TaskAssigneeOption => ({
        id: user.id,
        name: user.name,
        username: user.username,
        active: user.active,
      }));
    const linkedClientIds = new Set(tasks.map((task) => task.clientId).filter((id): id is number => id !== null));
    const clients = readRecords<ClientRecord>("clients.json")
      .filter((client) => client.active !== false || linkedClientIds.has(client.id))
      .map((client): TaskClientOption => ({
        id: client.id,
        name: String(client.name ?? client.companyName ?? ""),
        active: client.active !== false,
      }))
      .filter((client) => client.name);
    const linkedProjectIds = new Set(tasks.map((task) => task.projectId).filter((id): id is number => id !== null));
    const projects = readRecords<FinalWorkRecord>("final-work-records.json")
      .filter((project) => !project.archived || linkedProjectIds.has(project.id))
      .map((project): TaskProjectOption => ({
        id: project.id,
        name: `${project.recordNumber} · ${project.workName}`,
        clientId: project.clientId,
        clientName: project.clientName,
        archived: project.archived,
      }));
    const data: TaskDashboardData = {
      tasks,
      metrics: taskMetrics(tasks),
      unreadNotifications: userNotifications.filter((notification) => !notification.readAt).length,
      currentUser: {
        id: auth.session.userId,
        name: auth.session.name,
        role: auth.session.role === "admin" ? "admin" : "worker",
      },
      clients: auth.session.role === "admin" ? clients : [],
      projects: auth.session.role === "admin" ? projects : [],
      assignees: auth.session.role === "admin" ? assignees : [],
      notifications: userNotifications,
    };
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Work management GET error:", error);
    return NextResponse.json({ error: "Tasks could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = requireWorkManagementSession(request);
  if (auth.error) return auth.error;
  if (auth.session.role !== "admin") return NextResponse.json({ error: "Administrator access is required to create tasks." }, { status: 403 });
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Task changes must come from this application." }, { status: 403 });

  try {
    const body: unknown = await request.json();
    if (!isObject(body) || Object.keys(body).some((key) => !editableFields.includes(key as (typeof editableFields)[number]))) {
      return NextResponse.json({ error: "Enter valid task details." }, { status: 400 });
    }
    const validated = validateInput(
      body,
      readInstallationUsers(),
      readRecords<ClientRecord>("clients.json"),
      readRecords<FinalWorkRecord>("final-work-records.json"),
    );
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });

    const tasks = readRecords<WorkTask>("work-management-tasks.json");
    const currentYear = new Intl.DateTimeFormat("en", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date());
    const prefix = `PW-${currentYear}-`;
    const nextSerial = tasks.reduce((highest, task) => {
      const match = task.taskNumber.match(new RegExp(`^PW-${currentYear}-(\\d+)$`));
      return match ? Math.max(highest, Number(match[1])) : highest;
    }, 0) + 1;
    let taskNumber = `${prefix}${String(nextSerial).padStart(4, "0")}`;
    while (tasks.some((task) => task.taskNumber === taskNumber)) {
      const next = Number(taskNumber.slice(prefix.length)) + 1;
      taskNumber = `${prefix}${String(next).padStart(4, "0")}`;
    }
    const now = new Date().toISOString();
    const task: WorkTask = {
      id: randomUUID(),
      taskNumber,
      ...validated,
      createdById: auth.session.userId,
      createdByName: auth.session.name,
      attachmentIds: [],
      createdAt: now,
      updatedAt: now,
    };
    const activities = readRecords<TaskActivity>("work-management-activities.json");
    activities.unshift(makeActivity(task.id, auth.session, "created", `Task ${task.taskNumber} was created and assigned to ${task.assignedToName}.`));
    tasks.unshift(task);
    const notifications = readRecords<TaskNotification>("work-management-notifications.json");
    notifications.unshift(makeNotification(task, task.assignedToId, `You were assigned ${task.taskNumber}: ${task.title}.`));
    saveWithActivities(tasks, activities, notifications);
    return NextResponse.json(task, { status: 201 });
  } catch (error) {
    console.error("Work management POST error:", error);
    return NextResponse.json({ error: "The task could not be created." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const auth = requireWorkManagementSession(request);
  if (auth.error) return auth.error;
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: "Task changes must come from this application." }, { status: 403 });

  try {
    const body: unknown = await request.json();
    if (!isObject(body) || typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "A valid task ID is required." }, { status: 400 });
    }
    const fields = Object.keys(body).filter((key) => key !== "id");
    if (!fields.length || fields.some((key) => !editableFields.includes(key as (typeof editableFields)[number]))) {
      return NextResponse.json({ error: "The task update contains unsupported fields." }, { status: 400 });
    }
    if (auth.session.role === "worker" && fields.some((key) => !["status", "progress", "remarks"].includes(key))) {
      return NextResponse.json({ error: "Employees can update status, progress, and remarks on assigned tasks." }, { status: 403 });
    }

    const tasks = readRecords<WorkTask>("work-management-tasks.json");
    const index = tasks.findIndex((task) => task.id === body.id);
    if (index < 0) return NextResponse.json({ error: "Task was not found." }, { status: 404 });
    const previous = tasks[index];
    if (!userCanAccessTask(auth.session, previous)) return NextResponse.json({ error: "This task is not assigned to your account." }, { status: 403 });
    const merged = { ...previous, ...body };
    const validated = validateInput(
      merged,
      readInstallationUsers(),
      readRecords<ClientRecord>("clients.json"),
      readRecords<FinalWorkRecord>("final-work-records.json"),
      previous,
    );
    if (typeof validated === "string") return NextResponse.json({ error: validated }, { status: 400 });
    const next: WorkTask = { ...previous, ...validated, updatedAt: new Date().toISOString() };
    const activities = readRecords<TaskActivity>("work-management-activities.json");
    if (previous.status !== next.status) activities.unshift(makeActivity(next.id, auth.session, "status_changed", `Status changed from ${previous.status} to ${next.status}.`));
    if (previous.assignedToId !== next.assignedToId) activities.unshift(makeActivity(next.id, auth.session, "reassigned", `Task reassigned from ${previous.assignedToName} to ${next.assignedToName}.`));
    if (previous.deadline !== next.deadline) activities.unshift(makeActivity(next.id, auth.session, "deadline_changed", `Deadline changed from ${previous.deadline} to ${next.deadline}.`));
    if (previous.progress !== next.progress) activities.unshift(makeActivity(next.id, auth.session, "progress_updated", `Progress updated from ${previous.progress}% to ${next.progress}%.`));
    if (previous.remarks !== next.remarks) activities.unshift(makeActivity(next.id, auth.session, "remarks_updated", "Task remarks were updated."));
    const auditFields = ["title", "description", "category", "clientId", "projectId", "department", "priority", "startDate"] as const;
    if (auditFields.some((field) => previous[field] !== next[field])) activities.unshift(makeActivity(next.id, auth.session, "details_updated", "Task details were updated."));
    if (activities.length === readRecords<TaskActivity>("work-management-activities.json").length) {
      return NextResponse.json({ error: "No task changes were detected." }, { status: 400 });
    }

    tasks[index] = next;
    let notifications: TaskNotification[] | undefined;
    if (previous.assignedToId !== next.assignedToId) {
      notifications = readRecords<TaskNotification>("work-management-notifications.json");
      notifications.unshift(makeNotification(next, next.assignedToId, `You were assigned ${next.taskNumber}: ${next.title}.`));
    }
    saveWithActivities(tasks, activities, notifications);
    return NextResponse.json(next);
  } catch (error) {
    console.error("Work management PATCH error:", error);
    return NextResponse.json({ error: "The task could not be updated." }, { status: 500 });
  }
}
