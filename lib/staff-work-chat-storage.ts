import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import type { StaffWorkChatAttachment } from "@/lib/types/staff-work-chat";

const attachmentDirectory = process.env.TRUST_CORE_PRIVATE_DOCUMENT_DIR
  ? path.join(path.resolve(process.env.TRUST_CORE_PRIVATE_DOCUMENT_DIR), "staff-work-chat")
  : path.join(
    process.env.TRUST_CORE_DATA_DIR ? path.resolve(process.env.TRUST_CORE_DATA_DIR) : path.join(process.cwd(), "data"),
    "staff-work-chat-attachments",
  );
const storageKeyPattern = /^[\da-f-]{36}\.(pdf|jpg|png|webp|webm|m4a)$/i;
const maxAttachmentSize = 10 * 1024 * 1024;
const allowedTypes = new Map([
  ["application/pdf", { extension: "pdf", minimumSize: 5 }],
  ["image/jpeg", { extension: "jpg", minimumSize: 3 }],
  ["image/png", { extension: "png", minimumSize: 8 }],
  ["image/webp", { extension: "webp", minimumSize: 12 }],
  ["audio/webm", { extension: "webm", minimumSize: 4 }],
  ["audio/mp4", { extension: "m4a", minimumSize: 12 }],
]);

export class StaffWorkChatAttachmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaffWorkChatAttachmentError";
  }
}

function safeFileName(value: string): string {
  const basename = value.replaceAll("\\", "/").split("/").pop() ?? "attachment";
  return basename.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 240) || "attachment";
}

function hasExpectedSignature(type: string, contents: Uint8Array): boolean {
  if (type === "application/pdf") return [0x25, 0x50, 0x44, 0x46, 0x2d].every((byte, index) => contents[index] === byte);
  if (type === "image/jpeg") return [0xff, 0xd8, 0xff].every((byte, index) => contents[index] === byte);
  if (type === "image/png") return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => contents[index] === byte);
  if (type === "image/webp") {
    return String.fromCharCode(...contents.slice(0, 4)) === "RIFF"
      && String.fromCharCode(...contents.slice(8, 12)) === "WEBP";
  }
  if (type === "audio/webm") return [0x1a, 0x45, 0xdf, 0xa3].every((byte, index) => contents[index] === byte);
  if (type === "audio/mp4") return String.fromCharCode(...contents.slice(4, 8)) === "ftyp";
  return false;
}

export async function storeStaffWorkChatAttachment(file: File): Promise<StaffWorkChatAttachment> {
  if (file.size <= 0 || file.size > maxAttachmentSize) {
    throw new StaffWorkChatAttachmentError("Attachments must be between 1 byte and 10 MB.");
  }
  const mediaType = file.type.split(";")[0].trim().toLocaleLowerCase();
  const typeInfo = allowedTypes.get(mediaType);
  if (!typeInfo || file.size < typeInfo.minimumSize) {
    throw new StaffWorkChatAttachmentError("Only valid PDF, JPG, PNG, WEBP, WEBM and MP4 files are allowed.");
  }
  const contents = new Uint8Array(await file.arrayBuffer());
  if (!hasExpectedSignature(mediaType, contents)) {
    throw new StaffWorkChatAttachmentError("The attachment content does not match its declared file type.");
  }

  const storageKey = `${randomUUID()}.${typeInfo.extension}`;
  await fs.mkdir(attachmentDirectory, { recursive: true });
  await fs.writeFile(path.join(/*turbopackIgnore: true*/ attachmentDirectory, storageKey), contents, { flag: "wx" });
  return {
    fileName: safeFileName(file.name),
    mediaType,
    size: file.size,
    storageKey,
  };
}

export async function readStaffWorkChatAttachment(storageKey: string) {
  if (!storageKeyPattern.test(storageKey)) return null;
  try {
    return await fs.readFile(path.join(/*turbopackIgnore: true*/ attachmentDirectory, storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function removeStaffWorkChatAttachment(storageKey: string) {
  if (!storageKeyPattern.test(storageKey)) return;
  await fs.rm(path.join(/*turbopackIgnore: true*/ attachmentDirectory, storageKey), { force: true });
}
