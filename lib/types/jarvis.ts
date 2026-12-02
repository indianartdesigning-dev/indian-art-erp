export type JarvisRole = "boss";

export type JarvisActionMethod = "POST" | "PUT" | "PATCH" | "DELETE";

export type JarvisActionPrerequisite = {
  entity: "client" | "product";
  summary: string;
  exactChanges: Record<string, unknown>;
  binding:
    | { target: "clientId" }
    | { target: "itemProductId"; itemIndex: number };
};

export type JarvisActionPreview = {
  id: string;
  module: string;
  operation: "create" | "update" | "delete" | "generate";
  method: JarvisActionMethod;
  route: string;
  summary: string;
  affected: Record<string, unknown>;
  exactChanges: Record<string, unknown>;
  preActions?: JarvisActionPrerequisite[];
  nextAction?: string;
  warning?: string;
  executionStatus?: "pending" | "executing";
  createdAt: string;
  expiresAt: string;
  userId: string;
};

export type JarvisChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  actionId?: string;
};

export type JarvisAuditEntry = {
  id: string;
  occurredAt: string;
  userId: string;
  userName: string;
  event: "chat" | "proposal" | "approve" | "reject" | "execute" | "execute_error" | "read";
  module?: string;
  actionId?: string;
  summary: string;
};
