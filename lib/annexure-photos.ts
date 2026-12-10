import type { QuotationAnnexurePhoto } from "@/lib/company-types";

async function compressAnnexurePhoto(file: File): Promise<string> {
  let objectUrl: string | null = null;
  try {
    const imageUrl = URL.createObjectURL(file);
    objectUrl = imageUrl;
    const image = new window.Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(`Could not read image ${file.name}.`));
      image.src = imageUrl;
    });
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error(`Image ${file.name} has invalid dimensions.`);
    }

    const scale = Math.min(1, 960 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image compression is unavailable in this browser.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result
        ? resolve(result)
        : reject(new Error(`Could not compress image ${file.name}.`)), "image/jpeg", 0.76);
    });
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error(`Could not encode image ${file.name}.`));
      reader.onerror = () => reject(reader.error ?? new Error(`Could not encode image ${file.name}.`));
      reader.readAsDataURL(blob);
    });
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export async function compressAnnexurePhotos(files: readonly File[]): Promise<QuotationAnnexurePhoto[]> {
  const photos = new Array<QuotationAnnexurePhoto>(files.length);
  let nextIndex = 0;
  const workerCount = Math.min(3, files.length);

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++;
      const file = files[index];
      if (!file) return;
      photos[index] = {
        id: `annexure-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`,
        imageUrl: await compressAnnexurePhoto(file),
        title: file.name.replace(/\.[^.]+$/, ""),
        sizeText: "",
        description: "",
      };
    }
  }));

  return photos;
}
