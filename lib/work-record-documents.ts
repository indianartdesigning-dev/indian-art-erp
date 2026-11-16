import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import type { FinalWorkDocument } from "@/lib/accounting-types";

const documentDirectory = process.env.TRUST_CORE_PRIVATE_DOCUMENT_DIR
  ? path.resolve(process.env.TRUST_CORE_PRIVATE_DOCUMENT_DIR)
  : path.join(process.env.TRUST_CORE_DATA_DIR ? path.resolve(process.env.TRUST_CORE_DATA_DIR) : path.join(process.cwd(), "data"), "private-work-record-documents");
const fileNamePattern = /^[0-9a-f-]{36}\.(pdf|jpg|jpeg|png)$/i;
const maxDocumentSize = 10 * 1024 * 1024;
const allowedTypes = new Map([
  ["application/pdf", { extension: "pdf", signature: [0x25, 0x50, 0x44, 0x46, 0x2d] }],
  ["image/jpeg", { extension: "jpg", signature: [0xff, 0xd8, 0xff] }],
  ["image/png", { extension: "png", signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
]);

export type WorkDocumentKind = FinalWorkDocument["kind"];
export type WorkPhotoPhase = "before" | "after";

export function workDocumentValidationError(file: File, kind: WorkDocumentKind, photoPhase?: WorkPhotoPhase) {
  if (!["certificate", "seal-signature", "supporting", "work-photo"].includes(kind)) return "Choose a valid document type.";
  if (kind === "work-photo" && photoPhase !== "before" && photoPhase !== "after") return "Choose whether each work photo is before or after completion.";
  if (file.size <= 0 || file.size > maxDocumentSize) return "Files must be between 1 byte and 10 MB.";
  const typeInfo = allowedTypes.get(file.type);
  if (!typeInfo) return "Only PDF, JPG, JPEG and PNG documents are allowed.";
  if (kind === "work-photo" && file.type === "application/pdf") return "Work photos must be JPG, JPEG or PNG images.";
  return null;
}

export async function storeWorkDocument(file: File, kind: WorkDocumentKind, photoPhase?: WorkPhotoPhase): Promise<FinalWorkDocument> {
  const validationError = workDocumentValidationError(file, kind, photoPhase);
  if (validationError) throw new Error(validationError);
  const typeInfo = allowedTypes.get(file.type)!;
  const contents = new Uint8Array(await file.arrayBuffer());
  if (!typeInfo.signature.every((byte, index) => contents[index] === byte)) throw new Error("The file content does not match its declared type.");
  const storageKey = `${randomUUID()}.${typeInfo.extension}`;
  await saveWorkDocument(storageKey, contents);
  return {
    id: randomUUID(),
    kind,
    photoPhase,
    fileName: safeFileName(file.name),
    mediaType: file.type as FinalWorkDocument["mediaType"],
    size: file.size,
    uploadedAt: new Date().toISOString(),
    storageKey,
  };
}

function safeFileName(value: string) {
  const basename = value.replaceAll("\\", "/").split("/").pop() ?? "document";
  return basename.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 240) || "document";
}

export function publicWorkDocument(document: FinalWorkDocument) {
  return {
    id: document.id,
    kind: document.kind,
    photoPhase: document.photoPhase,
    fileName: document.fileName,
    mediaType: document.mediaType,
    size: document.size,
    uploadedAt: document.uploadedAt,
  };
}

export async function saveWorkDocument(storageKey: string, contents: Uint8Array) {
  if (!fileNamePattern.test(storageKey)) throw new Error("Invalid private document key.");
  await fs.mkdir(documentDirectory, { recursive: true });
  const fullPath = path.join(documentDirectory, storageKey);
  await fs.writeFile(fullPath, contents, { flag: "wx" });
  return fullPath;
}

export async function readWorkDocument(storageKey: string) {
  if (!fileNamePattern.test(storageKey)) return null;
  try {
    return await fs.readFile(path.join(documentDirectory, storageKey));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function removeWorkDocument(storageKey: string) {
  if (!fileNamePattern.test(storageKey)) return;
  await fs.rm(path.join(documentDirectory, storageKey), { force: true });
}