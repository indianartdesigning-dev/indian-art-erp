import type { WorkerModuleId, WorkerScopes } from "@/lib/types/worker-access";

export type InstallationRole = "admin" | "field_technician" | "gsb_worker" | "worker";

export interface InstallationUser {
  id: string;
  name: string;
  role: InstallationRole;
  phone?: string;
  assignedBranchIds?: string[];
  pinSalt: string;
  pinHash: string;
  username?: string;
  passwordSalt?: string;
  passwordHash?: string;
  permissions?: WorkerModuleId[];
  workerScopes?: WorkerScopes;
  fullAccess?: boolean;
  archivedAt?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PublicInstallationUser = Pick<
  InstallationUser,
  | "id" | "name" | "role" | "active" | "createdAt" | "updatedAt"
  | "phone" | "assignedBranchIds" | "username" | "permissions" | "workerScopes" | "fullAccess" | "archivedAt"
>;

export interface InstallationSession {
  userId: string;
  name: string;
  role: InstallationRole;
  userUpdatedAt: string;
  expiresAt: number;
  superOwner?: boolean;
  superOwnerVersion?: string;
  phone?: string;
  assignedBranchIds?: string[];
  username?: string;
  permissions?: WorkerModuleId[];
  workerScopes?: WorkerScopes;
  fullAccess?: boolean;
}
