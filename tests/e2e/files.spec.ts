import { readFileSync } from "node:fs";
import { type Page, expect, test } from "@playwright/test";
import { type Api, apiAs, login, today, watchErrors } from "./helpers";

// Bills as photos or PDFs: what the server keeps, and seeing them full screen inside the app on a phone.
// Every expense made here carries `tag` in its vendor, so the tests find their own rows on a shared database.
test.describe.configure({ mode: "serial" });

const tag = `e2e-files-${Date.now().toString(36)}`;
const photo = readFileSync("scripts/demo-bill.jpg");
const upiShot = readFileSync("scripts/demo-upi.jpg");
const pdf = readFileSync("scripts/demo-bill-fodder.pdf");
const MB = 1024 * 1024;
/** A file that starts like a PDF, padded to a size. */
const pdfOfSize = (size: number) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(size - 9)]);

let volunteer: Api;
let treasurer: Api;
test.beforeAll(async () => {
  [volunteer, treasurer] = await Promise.all([apiAs("volunteer"), apiAs("treasurer")]);
});
test.afterAll(async () => {
  for (const api of [volunteer, treasurer]) await api.dispose();
});

const viewer = (page: Page) => page.getByTestId("file-viewer");
/** The rows of a list answer, whether it comes as a plain list or as one page of a longer list. */
const rows = <T>(body: unknown): T[] => (Array.isArray(body) ? body : ((body as { items?: T[]; rows?: T[] }).items ?? (body as { rows?: T[] }).rows ?? []));

test("a PDF bill is kept; a file that only pretends to be a PDF or photo is refused", async () => {
  const kept = await volunteer.upload(pdf, "application/pdf");
  expect(kept.status).toBe(201);
  // Comes back as a PDF, to its uploader only until it is tied to a record.
  const res = await volunteer.get(`/files/${kept.body.id}`);
  expect(res.status).toBe(200);
  expect((await treasurer.get(`/files/${kept.body.id}`)).status).toBe(403);

  // A PDF may be bigger than a photo: up to 10 MB.
  expect((await volunteer.upload(pdfOfSize(8 * MB), "application/pdf")).status).toBe(201);
  expect((await volunteer.upload(pdfOfSize(10 * MB + 1), "application/pdf")).body.error).toBe("file_too_big");
  expect((await volunteer.upload(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(6 * MB)]))).body.error).toBe("file_too_big");

  // The name or type alone does not make a file a PDF or a photo.
  const fake = await volunteer.upload(Buffer.from("<html><script>alert(1)</script></html>"), "application/pdf");
  expect(fake).toMatchObject({ status: 400, body: { error: "file_broken" } });
  expect((await volunteer.upload(pdf, "image/jpeg")).body.error).toBe("file_broken");
  expect((await volunteer.upload(photo, "application/pdf")).body.error).toBe("file_broken");
  expect((await volunteer.upload(pdf, "text/html")).body.error).toBe("file_type");

  // A PDF is tied to an expense like a photo, as its bill or as the payment proof.
  const proof = await volunteer.upload(pdf, "application/pdf");
  const made = await volunteer.post("/expenses", {
    date: today(),
    amountPaise: 420_00,
    categoryId: "expense_category:fodder",
    paidFrom: "upi",
    vendor: `${tag}-api`,
    attachmentIds: [kept.body.id],
    payPhotoIds: [proof.body.id],
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  const saved = (await volunteer.get(`/expenses/${made.body.id}`)).body;
  expect(saved).toMatchObject({ attachmentIds: [kept.body.id], payPhotoIds: [proof.body.id] });
  // Now those who may see the expense may see its PDF too.
  expect((await treasurer.get(`/files/${kept.body.id}`)).status).toBe(200);
});

test("a volunteer attaches a PDF bill on the phone and reads it inside the app", async ({ page }) => {
  const errors = watchErrors(page);
  await login(page, "volunteer");
  await page.goto("/expenses/new");
  await page.getByLabel("કેટલા રૂપિયા").fill("420");
  await page.getByRole("radio", { name: "ઘાસચારો" }).click();
  await page.getByRole("radio", { name: "વીરડી ગૌશાળા" }).click();
  await page.getByRole("radio", { name: "UPI" }).click();
  await page.getByLabel("કોને આપ્યા (દુકાન કે માણસ)").fill(`${tag}-ui`);

  // On a phone there is a button for the camera and one for a photo or PDF from the phone.
  await expect(page.getByRole("button", { name: "ફોટો પાડો" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "ફોટો કે PDF પસંદ કરો" }).first()).toBeVisible();
  await expect(page.locator("input[type=file][capture]").first()).toHaveAttribute("accept", "image/*");
  const bills = page.locator("input[type=file]").first();
  await expect(bills).toHaveAttribute("accept", "image/*,application/pdf");

  // A PDF and a photo as the bill; the PDF shows as a PDF tile, the photo as a picture.
  await bills.setInputFiles({ name: "bill.pdf", mimeType: "application/pdf", buffer: pdf });
  const thumbs = page.getByRole("link", { name: "બિલ", exact: true });
  await expect(thumbs).toHaveCount(1);
  await expect(thumbs.first()).toHaveAttribute("data-kind", "pdf");
  await expect(thumbs.first().getByText("PDF")).toBeVisible();
  await bills.setInputFiles({ name: "bill.jpg", mimeType: "image/jpeg", buffer: photo });
  await expect(thumbs).toHaveCount(2);
  await expect(thumbs.nth(1)).toHaveAttribute("data-kind", "image");
  // A fake PDF is refused in plain words, and nothing is added.
  await bills.setInputFiles({ name: "fake.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf at all") });
  await expect(page.getByText("આ ફાઈલ બરાબર નથી", { exact: false })).toBeVisible();
  await expect(thumbs).toHaveCount(2);

  // The PDF opens full screen inside the form, without leaving it.
  await thumbs.first().click();
  await expect(viewer(page)).toBeVisible();
  await expect(viewer(page).getByTestId("file-viewer-count")).toHaveText("1 / 2");
  await expectPdfDrawn(page, 2);
  await page.getByRole("button", { name: "બંધ કરો" }).click();
  await expect(viewer(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/expenses\/new$/);
  await expect(page.getByLabel("કેટલા રૂપિયા")).toHaveValue("420");

  // The payment screenshot has its own picker, after the bill's.
  await page.locator("input[type=file]").nth(2).setInputFiles({ name: "upi.jpg", mimeType: "image/jpeg", buffer: upiShot });
  await expect(page.getByRole("link", { name: "પેમેન્ટનો સ્ક્રીનશોટ" })).toHaveCount(1);
  await page.locator("button[type=submit]").click();
  await page.waitForURL(/\/expenses$/);

  const list = (await volunteer.get(`/expenses?month=${today().slice(0, 7)}`)).body as { id: string; vendor: string; attachmentIds: string[]; payPhotoIds: string[] }[];
  const saved = list.find((e) => e.vendor === `${tag}-ui`)!;
  expect(saved.attachmentIds).toHaveLength(2);
  expect(saved.payPhotoIds).toHaveLength(1);
  // The PDF went up as it was.
  const stored = await page.request.get(`/api/files/${saved.attachmentIds[0]}`);
  expect(stored.headers()["content-type"]).toBe("application/pdf");
  expect((await stored.body()).equals(pdf)).toBe(true);

  // On the expense's page: open the PDF, swipe to the photo, zoom it, and close it with the phone's back button.
  await page.goto(`/expenses/${saved.id}`);
  await thumbs.first().click();
  await expectPdfDrawn(page, 2);
  await page.getByRole("button", { name: "આગળનું" }).click();
  await expect(viewer(page).getByTestId("file-viewer-count")).toHaveText("2 / 2");
  const img = viewer(page).getByTestId("file-viewer-image");
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute("data-zoom", "1.00");
  await page.getByRole("button", { name: "મોટું કરો" }).click();
  await expect(img).toHaveAttribute("data-zoom", "1.50");
  // A double tap zooms back out.
  const box = (await img.boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(img).toHaveAttribute("data-zoom", "1.00");
  // A swipe to the right goes back to the PDF.
  await swipe(page, 1);
  await expect(viewer(page).getByTestId("file-viewer-count")).toHaveText("1 / 2");
  await page.goBack();
  await expect(viewer(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/expenses/${saved.id}$`));
  // A download is still offered, for those who want the file itself.
  await thumbs.nth(1).click();
  await expect(viewer(page).getByRole("link", { name: "ડાઉનલોડ" })).toHaveAttribute("href", `/api/files/${saved.attachmentIds[1]}`);
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("demo bills and slip photos open full screen for those who may see them", async ({ page }) => {
  const errors = watchErrors(page);
  // The demo data has bills as photos and as PDFs, and payment proofs.
  // Seeded over the last few weeks, so this month and the one before hold them all.
  const month = today().slice(0, 7);
  const before = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const seeded: { id: string; vendor: string | null; attachmentIds: string[] }[] = [];
  for (const m of [month, before]) seeded.push(...rows<(typeof seeded)[number]>((await treasurer.get(`/expenses?scope=all&month=${m}`)).body));
  const types = new Set<string>();
  for (const e of seeded.filter((x) => x.attachmentIds.length && !x.vendor?.startsWith("e2e-"))) {
    const res = await treasurer.get(`/files/${e.attachmentIds[0]}`);
    if (res.status === 200) types.add(typeof res.body === "string" && res.body.startsWith("%PDF") ? "pdf" : "image");
  }
  expect([...types].sort()).toEqual(["image", "pdf"]);

  // A seeded slip book whose slips carry photos of the paper slip.
  const books = rows<{ id: string; bookNo: string }>((await treasurer.get("/slips/books")).body);
  const seven = books.find((b) => b.bookNo === "7")!;
  const view = (await treasurer.get(`/slips/books/${seven.id}`)).body;
  const slips = rows<{ id: string; attachmentIds: string[]; payPhotoIds: string[] }>(view.slips);
  expect(slips.filter((s) => s.attachmentIds.length).length).toBeGreaterThanOrEqual(5);
  const withPhoto = slips.find((s) => s.attachmentIds.length)!;

  await login(page, "treasurer");
  await page.goto(`/slips/d/${withPhoto.id}`);
  const thumb = page.getByRole("link", { name: "પાવતીનો ફોટો" }).first();
  await expect(thumb).toHaveAttribute("data-kind", "image");
  await thumb.click();
  const img = viewer(page).getByTestId("file-viewer-image");
  await expect(img).toBeVisible();
  expect(await img.evaluate((el) => (el as unknown as { naturalWidth: number }).naturalWidth)).toBeGreaterThan(100);
  await page.getByRole("button", { name: "બંધ કરો" }).click();
  await expect(viewer(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Waits until the PDF's pages are drawn: each a canvas with something dark on it. */
async function expectPdfDrawn(page: Page, pages: number) {
  const canvases = viewer(page).locator("canvas");
  await expect(canvases).toHaveCount(pages, { timeout: 15_000 });
  await expect(canvases.first()).toHaveAttribute("data-drawn", "1", { timeout: 15_000 });
  await expect(canvases.first()).toBeVisible();
  const inked = await canvases.first().evaluate((c: any) => {
    const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    let dark = 0;
    for (let i = 0; i < data.length; i += 16) if (data[i]! < 100 && data[i + 3]! > 0) dark++;
    return dark;
  });
  expect(inked).toBeGreaterThan(100);
}

/** A one-finger swipe across the viewer; direction 1 is to the right (the file before). */
async function swipe(page: Page, direction: 1 | -1) {
  const box = (await viewer(page).getByTestId("file-viewer-image").boundingBox())!;
  const y = box.y + box.height / 2;
  const x = box.x + box.width / 2;
  await page.mouse.move(x - direction * 100, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(x - direction * 100 + direction * 25 * i, y);
  await page.mouse.up();
}
