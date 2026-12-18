/**
 * What may be attached to a record: phone photos and PDF papers (bills, bank receipts, land papers).
 * The phone makes a photo small before it goes up, so 5 MB is plenty; a PDF goes as it is, so it gets more room.
 */
export const FILE_KINDS = {
  "image/jpeg": { ext: "jpg", maxBytes: 5 * 1024 * 1024 },
  "image/png": { ext: "png", maxBytes: 5 * 1024 * 1024 },
  "image/webp": { ext: "webp", maxBytes: 5 * 1024 * 1024 },
  "application/pdf": { ext: "pdf", maxBytes: 10 * 1024 * 1024 },
} as const;

export type FileType = keyof typeof FILE_KINDS;

export const isFileType = (type: string): type is FileType => Object.hasOwn(FILE_KINDS, type);

const startsWith = (bytes: Uint8Array, at: number, sign: number[] | string) => {
  const want = typeof sign === "string" ? [...sign].map((ch) => ch.charCodeAt(0)) : sign;
  return bytes.length >= at + want.length && want.every((b, i) => bytes[at + i] === b);
};

/** Whether the first bytes of a file are what its stated type says, so a renamed file is not kept as a bill. */
export function looksLike(type: FileType, bytes: Uint8Array): boolean {
  switch (type) {
    case "image/jpeg":
      return startsWith(bytes, 0, [0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/webp":
      return startsWith(bytes, 0, "RIFF") && startsWith(bytes, 8, "WEBP");
    case "application/pdf":
      // Some programs write a few stray bytes before the header; PDF readers allow it within the first 1 KB.
      return indexOf(bytes.subarray(0, 1024), "%PDF-") >= 0;
  }
}

function indexOf(bytes: Uint8Array, text: string) {
  const want = [...text].map((ch) => ch.charCodeAt(0));
  for (let i = 0; i + want.length <= bytes.length; i++) if (want.every((b, j) => bytes[i + j] === b)) return i;
  return -1;
}

export type UploadCheck = { ok: true; ext: string } | { ok: false; error: "file_type" | "file_too_big" | "file_broken" };

/** Decides whether an upload is kept: a known type, not empty or too big, and really that kind of file. */
export function checkUpload(contentType: string, bytes: Uint8Array): UploadCheck {
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  if (!isFileType(type)) return { ok: false, error: "file_type" };
  const { ext, maxBytes } = FILE_KINDS[type];
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) return { ok: false, error: "file_too_big" };
  if (!looksLike(type, bytes)) return { ok: false, error: "file_broken" };
  return { ok: true, ext };
}
