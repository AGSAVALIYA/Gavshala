import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FILE_KINDS, checkUpload, looksLike } from "../src/shared/files";

const bytes = (path: string) => new Uint8Array(readFileSync(path));
const MB = 1024 * 1024;
/** A minimal file of a kind, padded to a size. */
const padded = (head: string | number[], size: number) => {
  const out = new Uint8Array(size);
  out.set(typeof head === "string" ? [...head].map((ch) => ch.charCodeAt(0)) : head);
  return out;
};

describe("what may be uploaded", () => {
  it("takes the demo bills: photos and PDFs", () => {
    expect(checkUpload("image/jpeg", bytes("scripts/demo-bill.jpg"))).toEqual({ ok: true, ext: "jpg" });
    expect(checkUpload("application/pdf", bytes("scripts/demo-bill-fodder.pdf"))).toEqual({ ok: true, ext: "pdf" });
    expect(checkUpload("application/pdf; charset=binary", bytes("scripts/demo-bank-receipt.pdf"))).toEqual({ ok: true, ext: "pdf" });
    expect(checkUpload("IMAGE/JPEG", bytes("scripts/demo-upi.jpg"))).toEqual({ ok: true, ext: "jpg" });
  });

  it("refuses a file that only says it is a PDF or a photo", () => {
    expect(checkUpload("application/pdf", new TextEncoder().encode("<html><script>alert(1)</script>"))).toEqual({ ok: false, error: "file_broken" });
    expect(checkUpload("application/pdf", bytes("scripts/demo-bill.jpg"))).toEqual({ ok: false, error: "file_broken" });
    expect(checkUpload("image/jpeg", bytes("scripts/demo-bill-medical.pdf"))).toEqual({ ok: false, error: "file_broken" });
    expect(checkUpload("image/png", padded([0x89, 0x50, 0x4e, 0x47], 100))).toEqual({ ok: false, error: "file_broken" });
    expect(checkUpload("image/webp", padded("RIFF....WEBX", 100))).toEqual({ ok: false, error: "file_broken" });
  });

  it("knows each kind by its first bytes", () => {
    expect(looksLike("image/png", padded([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 20))).toBe(true);
    expect(looksLike("image/webp", padded("RIFF\0\0\0\0WEBPVP8 ", 20))).toBe(true);
    // Some programs put a few bytes before the PDF header; readers accept it within the first kilobyte.
    expect(looksLike("application/pdf", padded("\n\n%PDF-1.7", 50))).toBe(true);
    const late = new Uint8Array(2000);
    late.set([..."%PDF-1.7"].map((ch) => ch.charCodeAt(0)), 1500);
    expect(looksLike("application/pdf", late)).toBe(false);
    expect(looksLike("application/pdf", new TextEncoder().encode("%PDF"))).toBe(false);
  });

  it("refuses other kinds of files", () => {
    for (const type of ["text/plain", "text/html", "image/svg+xml", "application/zip", "", "application/octet-stream"]) {
      expect(checkUpload(type, padded("%PDF-1.4", 100)), type).toEqual({ ok: false, error: "file_type" });
    }
  });

  it("gives a PDF more room than a photo, and refuses an empty file", () => {
    expect(FILE_KINDS["image/jpeg"].maxBytes).toBe(5 * MB);
    expect(FILE_KINDS["application/pdf"].maxBytes).toBe(10 * MB);
    expect(checkUpload("application/pdf", padded("%PDF-1.4", 8 * MB))).toEqual({ ok: true, ext: "pdf" });
    expect(checkUpload("application/pdf", padded("%PDF-1.4", 10 * MB))).toEqual({ ok: true, ext: "pdf" });
    expect(checkUpload("application/pdf", padded("%PDF-1.4", 10 * MB + 1))).toEqual({ ok: false, error: "file_too_big" });
    expect(checkUpload("image/jpeg", padded([0xff, 0xd8, 0xff], 5 * MB + 1))).toEqual({ ok: false, error: "file_too_big" });
    expect(checkUpload("image/jpeg", new Uint8Array(0))).toEqual({ ok: false, error: "file_too_big" });
    expect(checkUpload("application/pdf", new Uint8Array(0))).toEqual({ ok: false, error: "file_too_big" });
  });
});
