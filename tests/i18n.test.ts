import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSIONS } from "../src/shared/permissions";
import { LISTS } from "../src/shared/schemas";

// Every word on screen lives in gu.ts and en.ts. A key missing from either shows up as a raw key
// such as "errors.phone_taken" on someone's phone, so these tests read the code and check them all.

type Tree = { [key: string]: string | Tree };

// Loaded by a built path: the screens' files belong to the browser build, not to the tests' type check.
const i18nDir = "../src/client/i18n/";
const { gu } = (await import(`${i18nDir}gu`)) as { gu: Tree };
const { en } = (await import(`${i18nDir}en`)) as { en: Tree };

function flatten(tree: Tree, prefix = ""): string[] {
  return Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? [`${prefix}${k}`] : flatten(v, `${prefix}${k}.`)));
}

const guKeys = new Set(flatten(gu));
const enKeys = new Set(flatten(en));

/** A key as i18next looks it up: plain, or as the _one/_other pair of a plural. */
const exists = (keys: Set<string>, key: string) => keys.has(key) || (keys.has(`${key}_one`) && keys.has(`${key}_other`));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(name) && !path.includes("i18n") ? [path] : [];
  });
}

const sources = files(join(__dirname, "../src/client")).map((path) => ({ path, text: readFileSync(path, "utf8") }));

/** Literal keys used with t("…"), t(`…`) without ${}, or t(["…", "…"]). */
function usedKeys(): { key: string; where: string }[] {
  const out: { key: string; where: string }[] = [];
  const single = /\bt\(\s*(["'`])([a-zA-Z0-9_.]+)\1/g;
  const list = /\bt\(\s*\[([^\]]*)\]/g;
  for (const { path, text } of sources) {
    const where = path.slice(path.indexOf("src/"));
    for (const m of text.matchAll(single)) out.push({ key: m[2]!, where });
    for (const m of text.matchAll(list)) {
      for (const k of m[1]!.matchAll(/(["'])([a-zA-Z0-9_.]+)\1/g)) out.push({ key: k[2]!, where });
    }
  }
  return out;
}

describe("translations", () => {
  it("Gujarati and English have exactly the same keys", () => {
    expect([...guKeys].filter((k) => !enKeys.has(k))).toEqual([]);
    expect([...enKeys].filter((k) => !guKeys.has(k))).toEqual([]);
  });

  it("every plural has both its _one and _other form", () => {
    for (const keys of [guKeys, enKeys]) {
      const broken = [...keys]
        .filter((k) => /_(one|other)$/.test(k))
        .map((k) => k.replace(/_(one|other)$/, ""))
        .filter((base) => !(keys.has(`${base}_one`) && keys.has(`${base}_other`)));
      expect(broken).toEqual([]);
    }
  });

  it("no text is empty", () => {
    const empty = (tree: Tree, prefix = ""): string[] =>
      Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? (v.trim() ? [] : [`${prefix}${k}`]) : empty(v, `${prefix}${k}.`)));
    expect(empty(gu)).toEqual([]);
    expect(empty(en)).toEqual([]);
  });

  it("every literal key the screens use exists", () => {
    const used = usedKeys();
    expect(used.length).toBeGreaterThan(300);
    const missing = used.filter(({ key }) => !exists(guKeys, key) || !exists(enKeys, key)).map(({ key, where }) => `${key} (${where})`);
    expect([...new Set(missing)]).toEqual([]);
  });

  it("keys built from names have a text for every name", () => {
    const wanted = [
      ...PERMISSIONS.map((p) => `permissions.${p}`),
      ...LISTS.map((l) => `lists.${l}`),
      ...["trustee", "volunteer", "staff", "doctor", "other"].map((k) => `kinds.${k}`),
    ];
    // The home screen tiles and the left menu.
    const modules = readFileSync(join(__dirname, "../src/client/lib/modules.tsx"), "utf8");
    for (const m of modules.matchAll(/key: "([a-z]+)"/g)) wanted.push(`tiles.${m[1]}`);
    expect(wanted.filter((k) => !exists(guKeys, k) || !exists(enKeys, k))).toEqual([]);
  });

  it("every error code the server sends has a text", () => {
    const server = files(join(__dirname, "../src/server")).concat(join(__dirname, "../src/shared/schemas.ts"));
    const codes = new Set<string>();
    for (const path of server) {
      const text = readFileSync(path, "utf8");
      for (const m of text.matchAll(/new ApiError\(\s*\d+,\s*(?:[^"]*\?\s*)?"([a-z_]+)"(?:\s*:\s*"([a-z_]+)")?/g)) {
        codes.add(m[1]!);
        if (m[2]) codes.add(m[2]);
      }
      // Zod messages ("name_required") and refine messages become error codes too.
      for (const m of text.matchAll(/message: "([a-z_]+)"/g)) codes.add(m[1]!);
      if (path.endsWith("schemas.ts")) {
        for (const m of text.matchAll(/\.(?:min|max|refine|regex)\([^)]*?"([a-z_]+)"\)/g)) codes.add(m[1]!);
      }
    }
    expect(codes.size).toBeGreaterThan(20);
    expect([...codes].filter((c) => !exists(guKeys, `errors.${c}`) || !exists(enKeys, `errors.${c}`))).toEqual([]);
  });

  it("every action and kind of record in the history has a name", () => {
    const actions = new Set<string>();
    const entities = new Set<string>();
    for (const path of files(join(__dirname, "../src/server"))) {
      const text = readFileSync(path, "utf8");
      for (const m of text.matchAll(/action: (?:[a-z]+ \? )?"([a-z_]+)"(?: : "([a-z_]+)")?/g)) {
        actions.add(m[1]!);
        if (m[2]) actions.add(m[2]);
      }
      for (const m of text.matchAll(/entity: "([a-z_]+)"/g)) if (m[1] !== "removed") entities.add(m[1]!);
    }
    // Steps sent as the action itself (slip books: return, archive, reopen).
    for (const step of ["return", "archive", "reopen"]) actions.add(step);
    expect([...actions].filter((a) => !guKeys.has(`history.actions.${a}`) || !enKeys.has(`history.actions.${a}`))).toEqual([]);
    expect([...entities].filter((e) => !guKeys.has(`history.entities.${e}`) || !enKeys.has(`history.entities.${e}`))).toEqual([]);
  });
});
