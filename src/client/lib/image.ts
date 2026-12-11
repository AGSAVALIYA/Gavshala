import { api } from "./api";

/**
 * Makes a phone photo small enough to upload on a slow village network:
 * the long side is cut to 1600 px, which keeps a bill easy to read.
 */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
    return blob ?? file;
  } catch {
    // A picture the browser cannot read is sent as it is; the server decides.
    return file;
  }
}

/** Uploads a bill photo or PDF and returns the id it was stored under. */
export async function uploadFile(file: File): Promise<string> {
  const { id } = await api.upload<{ id: string }>("/files", await shrink(file));
  return id;
}
