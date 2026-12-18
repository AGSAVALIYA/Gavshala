import { expect, type Page, test } from "@playwright/test";
import { type Api, apiAs, login, watchErrors } from "./helpers";

// The boundary of a piece of land, drawn on the map: tapped corner by corner, or walked with the
// phone's GPS; then shown, coloured, on the land page and the land's own page.
// The test makes its own place (with a pin) and its own pieces of land, and switches them off at the end.

test.describe.configure({ mode: "serial" });

/** The Gujarati words the screens show (from src/client/i18n/gu.ts; the test project cannot import client files). */
const gu = {
  save: "સાચવો",
  vigha: "વીઘા",
  gpsOff: "ફોનની જગ્યા (Location) મળી નથી.",
  shape: {
    title: "નકશા પર જમીનની હદ",
    none: "આ જમીનની હદ હજી નકશા પર દોરાઈ નથી.",
    draw: "નકશા પર હદ દોરો",
    change: "હદ સુધારો",
    drawn: "નકશા પરથી માપ",
    papers: "કાગળ પ્રમાણે માપ",
    bigger: "નકશા પર દોરેલી જમીન કાગળ કરતાં",
    byUse: "મુખ્ય ઉપયોગ",
    noUse: "ઉપયોગ લખાયો નથી",
    owned: "ટ્રસ્ટની માલિકી",
    leased: "ભાડે લીધેલી",
    open: "આ જમીન ખોલો",
    tap: "નકશા પર અડીને",
    walk: "ખેતરમાં ફરીને",
    addCorner: "આ ખૂણો ઉમેરો",
    sameCorner: "આ ખૂણો ઉમેરાઈ ગયો છે.",
    // Gujarati says "0 ખૂણો" and "1 ખૂણો", like one.
    corners: (n: number) => `${n} ${n <= 1 ? "ખૂણો" : "ખૂણા"}`,
    crosses: "હદની લીટીઓ એકબીજીને કાપે છે.",
    undo: "પાછું લો",
    clear: "બધું ભૂંસો",
    willRemove: "એક પણ ખૂણો નથી.",
  },
};

const tag = Date.now().toString(36).slice(-5);
// A spot near Gariyadhar for this test's place: far enough from the demo places to have its own view.
const PIN = { lat: 21.55, lng: 71.6 };
let admin: Api;
let manager: Api;
let placeId = "";
let tapped = ""; // land whose boundary is tapped on the map
let walked = ""; // land whose boundary is walked with GPS
const placeName = `હદ ગામ ${tag}`;

test.beforeAll(async () => {
  admin = await apiAs("admin");
  manager = await apiAs("manager");
  const place = await admin.post("/places", { nameGu: placeName, nameEn: `Boundary place ${tag}`, ...PIN });
  expect(place.status).toBe(201);
  placeId = place.body.id;
  const land = async (name: string, extra: object) => {
    const r = await manager.post("/land", { placeId, name, areaValue: 1000, areaUnit: "vigha", surveyNo: `77/${tag}`, ...extra });
    expect(r.status).toBe(201);
    return r.body.id as string;
  };
  tapped = await land(`અડીને દોરેલું ખેતર ${tag}`, { ownership: "owned" });
  walked = await land(`ચાલીને માપેલું ગોચર ${tag}`, { ownership: "leased", fromWhom: "E2E" });
});

const corners = (page: Page) => page.getByTestId("corner-count");

test("rules: only those who keep the land may draw it, and only a real shape inside India", async () => {
  const volunteer = await apiAs("volunteer");
  const square = [
    [21.55, 71.6],
    [21.55, 71.601],
    [21.551, 71.601],
    [21.551, 71.6],
  ];
  expect((await volunteer.patch(`/land/${tapped}`, { boundary: square })).status).toBe(403);
  const refused = async (boundary: unknown) => (await manager.patch(`/land/${tapped}`, { boundary })).body.error;
  expect(await refused(square.slice(0, 2))).toBe("boundary_too_few");
  expect(await refused([square[0], square[2], square[1], square[3]])).toBe("boundary_crosses");
  expect(await refused(square.map(([lat, lng]) => [lat! + 30, lng]))).toBe("boundary_outside");
  expect(await refused(Array.from({ length: 101 }, (_, i) => [21.55 + 0.001 * Math.sin(i / 16), 71.6 + 0.001 * Math.cos(i / 16)]))).toBe(
    "boundary_too_many",
  );
  // Nothing was saved by the refusals.
  expect((await manager.get("/land")).body.find((p: any) => p.id === tapped).boundary).toBeNull();
});

test("screen: tapping the corners on the map, undo and clear, and saving the boundary", async ({ page }) => {
  const errors = watchErrors(page);
  // No internet for map pictures: drawing must still work on the blank map.
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await login(page, "manager");
  await page.goto(`/land/${tapped}`);
  await expect(page.locator("main")).toContainText(gu.shape.none);
  await page.getByRole("link", { name: gu.shape.draw }).click();
  await expect(page).toHaveURL(new RegExp(`/land/${tapped}/boundary$`));
  await expect(page.getByRole("radio", { name: gu.shape.tap })).toHaveAttribute("aria-checked", "true");

  const map = page.getByTestId("boundary-map");
  await expect(map).toBeVisible();
  const save = page.getByRole("button", { name: gu.save, exact: true });
  // Corners tapped in a criss-cross order make lines that cross: the screen says so and will not save.
  for (const [x, y] of [[60, 60], [300, 300], [300, 60], [60, 300]] as const) await map.click({ position: { x, y } });
  await expect(corners(page)).toContainText(gu.shape.corners(4));
  await expect(page.locator("main")).toContainText(gu.shape.crosses);
  await expect(save).toBeDisabled();
  // Clear all, then undo brings the corners back; clear again to start afresh.
  await page.getByRole("button", { name: gu.shape.clear }).click();
  await expect(corners(page)).toContainText(gu.shape.corners(0));
  await page.getByRole("button", { name: gu.shape.undo }).click();
  await expect(corners(page)).toContainText(gu.shape.corners(4));
  await page.getByRole("button", { name: gu.shape.clear }).click();

  // A square, and one corner too many that undo takes back.
  for (const [x, y] of [[60, 60], [300, 60], [300, 300], [60, 300], [180, 180]] as const) await map.click({ position: { x, y } });
  await expect(corners(page)).toContainText(gu.shape.corners(5));
  await page.getByRole("button", { name: gu.shape.undo }).click();
  await expect(corners(page)).toContainText(gu.shape.corners(4));
  await expect(page.locator("main")).not.toContainText(gu.shape.crosses);
  await expect(page.locator(".leaflet-marker-draggable")).toHaveCount(4);
  // The drawn square is far bigger than the 10 vigha on the papers, and the screen points that out.
  await expect(page.locator("main")).toContainText(gu.shape.bigger);

  // Drag the third corner a little further out: the size from the map grows.
  const sizeBefore = await corners(page).textContent();
  const before = await page.locator(".leaflet-marker-draggable").nth(2).boundingBox();
  await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height / 2);
  await page.mouse.down();
  await page.mouse.move(before!.x + before!.width / 2 + 20, before!.y + before!.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect(corners(page)).not.toHaveText(sizeBefore!);
  await expect(corners(page)).toContainText(gu.shape.corners(4));

  await save.click();
  await expect(page).toHaveURL(new RegExp(`/land/${tapped}$`));
  const saved = (await manager.get("/land")).body.find((p: any) => p.id === tapped).boundary as [number, number][];
  expect(saved).toHaveLength(4);
  // Every corner is near the place's pin, where the map opened.
  for (const [lat, lng] of saved) {
    expect(Math.abs(lat - PIN.lat)).toBeLessThan(0.01);
    expect(Math.abs(lng - PIN.lng)).toBeLessThan(0.01);
  }
  // The first and second corners were tapped on one line across the screen, so they share a latitude.
  expect(saved[0]![0]).toBeCloseTo(saved[1]![0], 5);

  // The land's page now draws the shape, with the size from the map beside the size on the papers.
  await expect(page.locator(`.land-shape-${tapped}`)).toBeVisible();
  await expect(page.getByTestId("drawn-area")).toContainText(gu.shape.drawn);
  await expect(page.getByTestId("drawn-area")).toContainText(`10 ${gu.vigha}`);
  await expect(page.getByTestId("drawn-area")).toContainText(gu.shape.bigger);
  await expect(page.getByRole("link", { name: gu.shape.change })).toBeVisible();

  // The change is in the history, with the corners kept.
  const history = (await admin.get(`/audit?entity=land&entityId=${tapped}`)).body;
  const rows = (Array.isArray(history) ? history : history.items) as any[];
  expect(rows.some((r) => r.action === "update" && Array.isArray(r.after?.boundary) && r.after.boundary.length === 4)).toBe(true);
  expect(errors).toEqual([]);
});

test("screen: walking round the field and adding each corner from the phone's GPS", async ({ page, context }) => {
  const errors = watchErrors(page);
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await context.grantPermissions(["geolocation"]);
  const start = { latitude: PIN.lat + 0.003, longitude: PIN.lng + 0.003, accuracy: 5 };
  await context.setGeolocation(start);
  await login(page, "manager");
  await page.goto(`/land/${walked}/boundary`);
  await page.getByRole("radio", { name: gu.shape.walk }).click();
  const add = page.getByRole("button", { name: gu.shape.addCorner });
  await expect(add).toBeEnabled({ timeout: 15_000 });
  await add.click();
  await expect(corners(page)).toContainText(gu.shape.corners(1));
  // Pressed again without walking: the same corner is not added twice.
  await add.click();
  await expect(page.locator("main")).toContainText(gu.shape.sameCorner);
  await expect(corners(page)).toContainText(gu.shape.corners(1));
  // Walk to the next corners (about 110 m apart) and add each one.
  const walkTo = async (dLat: number, dLng: number, n: number) => {
    await context.setGeolocation({ latitude: start.latitude + dLat, longitude: start.longitude + dLng, accuracy: 5 });
    await expect(async () => {
      await add.click();
      await expect(corners(page)).toContainText(gu.shape.corners(n), { timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  };
  await walkTo(0, 0.001, 2);
  await walkTo(0.001, 0.001, 3);
  await page.getByRole("button", { name: gu.save, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/land/${walked}$`));
  const saved = (await manager.get("/land")).body.find((p: any) => p.id === walked).boundary as [number, number][];
  expect(saved).toEqual([
    [start.latitude, start.longitude],
    [start.latitude, Number((start.longitude + 0.001).toFixed(6))],
    [Number((start.latitude + 0.001).toFixed(6)), Number((start.longitude + 0.001).toFixed(6))],
  ]);
  expect(errors).toEqual([]);
});

test("screen: the land page draws each piece of land in its colour; tapping one shows it and opens it", async ({ page }) => {
  const errors = watchErrors(page);
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await login(page, "volunteer");
  await page.goto("/land");
  // Choose this test's place: the map frames it and its land.
  await page.getByRole("radio", { name: placeName }).click();
  const shape = page.locator(`.land-shape-${tapped}`);
  await expect(shape).toBeVisible();
  await expect(page.locator(`.land-shape-${walked}`)).toBeVisible();
  // Coloured by whose land it is: owned and leased both in the legend.
  const legend = page.getByTestId("land-legend");
  await expect(legend).toContainText(gu.shape.owned);
  await expect(legend).toContainText(gu.shape.leased);
  // By main use: these pieces have no use written.
  await page.getByRole("radio", { name: gu.shape.byUse }).click();
  await expect(legend).toContainText(gu.shape.noUse);

  // Tap the land near its lower left corner: the place's pin stands in its middle.
  const box = (await shape.boundingBox())!;
  expect(box.width).toBeGreaterThan(40);
  await shape.click({ position: { x: box.width * 0.15, y: box.height * 0.85 } });
  const peek = page.getByTestId("parcel-peek");
  await expect(peek).toContainText(`અડીને દોરેલું ખેતર ${tag}`);
  await expect(peek).toContainText(`77/${tag}`);
  await expect(peek).toContainText(gu.shape.papers);
  await peek.getByRole("link", { name: gu.shape.open }).click();
  await expect(page).toHaveURL(new RegExp(`/land/${tapped}$`));
  // A volunteer sees the boundary but cannot change it.
  await expect(page.locator(`.land-shape-${tapped}`)).toBeVisible();
  await expect(page.getByRole("link", { name: gu.shape.change })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("screen: taking the boundary off again", async ({ page }) => {
  await page.route("https://tile.openstreetmap.org/**", (r) => r.abort());
  await login(page, "manager");
  await page.goto(`/land/${walked}/boundary`);
  await expect(corners(page)).toContainText(gu.shape.corners(3));
  await page.getByRole("button", { name: gu.shape.clear }).click();
  await expect(page.locator("main")).toContainText(gu.shape.willRemove);
  await page.getByRole("button", { name: gu.save, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/land/${walked}$`));
  await expect(page.locator("main")).toContainText(gu.shape.none);
  expect((await manager.get("/land")).body.find((p: any) => p.id === walked).boundary).toBeNull();
});

test("clean up: this test's land and place switched off", async () => {
  for (const id of [tapped, walked]) expect((await manager.patch(`/land/${id}`, { isActive: false })).status).toBe(200);
  expect((await admin.patch(`/places/${placeId}`, { isActive: false })).status).toBe(200);
});
