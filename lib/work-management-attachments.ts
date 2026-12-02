import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import type { InstallationSession } from "@/lib/types/installation-user";
import type { TaskAttachment } from "@/lib/types/work-management";

const attachmentDirectory = process.env.TRUST_CORE_PRIVATE_DOCUMENT_DIR
  ? path.join(path.resolve(process.env.TRUST_CORE_PRIVATE_DOCUMENT_DIR), "work-management")
  : path.join(
    process.env.TRUST_CORE_DATA_DIR ? path.resolve(process.env.TRUST_CORE_DATA_DIR) : path.join(process.cwd(), "data"),
    "work-management-attachments",
  );
const storageKeyPattern = /^[\da-f-]{36}\.(pdf|jpg|png|webp)$/i;
const maxAttachmentSize = 10 * 1024 * 1024;
const allowedTypes = new Map([
  ["application/pdf", { extension: "pdf", minimumSize: 5 }],
  ["image/jpeg", { extension: "jpg", minimumSize: 3 }],
  ["image/png", { extension: "png", minimumSize: 8 }],
  ["image/webp", { extension: "webp", minimumSize: 12 }],
]);

export class TaskAttachmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TaskAttachmentValidationError";
  }
}

export function taskAttachmentValidationError(file: File): string | null {
  if (file.size <= 0 || file.size > maxAttachmentSize) return "Attachments must be between 1 byte and 10 MB.";
  if (!allowedTypes.has(file.type)) return "Only PDF, JPG, PNG and WEBP files are allowed.";
  return null;
}

function hasExpectedSignature(type: string, contents: Uint8Array): boolean {
  if (type === "application/pdf") return [0x25, 0x50, 0x44, 0x46, 0x2d].every((byte, index) => contents[index] === byte);
  if (type === "image/jpeg") return [0xff, 0xd8, 0xff].every((byte, index) => contents[index] === byte);
  if (type === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => contents[index] === byte);
  if (type === "image/webp") {
    return String.fromCharCode(...contents.slice(0, 4)) === "RIFF"
      && String.fromCharCode(...contents.slice(8, 12)) === "WEBP";
  }
  return false;
}

function safeFileName(value: string): string {
  const basename = value.replaceAll("\\", "/").split("/").pop() ?? "attachment";
  return basename.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 240) || "attachment";
}

export async function storeTaskAttachment(
  file: File,
  taskId: string,
  session: InstallationSession,
): Promise<TaskAttachment> {
  const validationError = taskAttachmentValidationError(file);
  if (validationError) throw new TaskAttachmentValidationError(validationError);
  const typeInfo = allowedTypes.get(file.type);
  if (!typeInfo || file.size < typeInfo.minimumSize) {
    throw new TaskAttachmentValidationError("The attachment content does not match an allowed file type.");
  }
  const contents = new Uint8Array(await file.arrayBuffer());
  if (!hasExpectedSignature(file.type, contents)) {
    throw new TaskAttachmentValidationError("The attachment content does not match its declared file type.");
  }
  const storageKey = `${randomUUID()}.${typeInfo.extension}`;
  await fs.mkdir(attachmentDirectory, { recursive: true });
  await fs.writeFile(path.join(attachmentDirectory, storageKey), contents, { flag: "wx" });
  return {
    id: randomUUID(),
    taskId,
    fileName: safeFileName(file.name),
    mediaType: file.type,
    size: file.size,
    storageKey,
    uploadedById: session.userId,
    uploadedByName: session.name,
    uploadedAt: new Date().toISOString(),
  };
}

export async function readTaskAttachment(storageKey: string) {
  if (!storageKeyPattern.test(storageKey)) return null;
  try {
    return await fs.readFile(path.join(attachmentDirectory, storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function removeTaskAttachment(storageKey: string) {
  if (!storageKeyPattern.test(storageKey)) return;
  await fs.rm(path.join(attachmentDirectory, storageKey), { force: true });
}
