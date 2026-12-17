import { ApiError, api } from "./api";

/** What the server keeps; anything else is refused there. */
const STORED = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
/** A photo that has not gone up in this long is stuck on a bad network; the person can try again. */
const UPLOAD_WAIT_MS = 120_000;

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
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.8));
    // A small screenshot can come out bigger as a JPEG; then the original is the better one to send.
    if (!blob || (STORED.includes(file.type) && file.size <= blob.size)) return file;
    return blob;
  } catch {
    // A picture the browser cannot read is sent as it is; the server decides.
    return file;
  }
}

/** Uploads a bill photo or PDF and returns the id it was stored under. */
export async function uploadFile(file: File): Promise<string> {
  const small = await shrink(file);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stuck = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new ApiError(0, "no_network", { error: "no_network" })), UPLOAD_WAIT_MS);
  });
  try {
    const { id } = await Promise.race([api.upload<{ id: string }>("/files", small), stuck]);
    return id;
  } finally {
    clearTimeout(timer);
  }
}
