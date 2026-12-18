import { describe, expect, it } from "vitest";
import { EVENT_PAGE, eventPageQuery, likeWord } from "../src/server/routes/events";

describe("a page of the events list", () => {
  it("brings 50 from the start when the page says nothing", () => {
    expect(eventPageQuery({})).toEqual({ limit: EVENT_PAGE.size, offset: 0, words: [] });
  });

  it("keeps the size between 1 and 200, and never starts before the first", () => {
    expect(eventPageQuery({ limit: "20", offset: "40" })).toMatchObject({ limit: 20, offset: 40 });
    expect(eventPageQuery({ limit: "5000" }).limit).toBe(EVENT_PAGE.max);
    for (const odd of ["0", "-3", "abc", "", "1e400"]) expect(eventPageQuery({ limit: odd }).limit).toBe(EVENT_PAGE.size);
    for (const odd of ["-10", "abc", "Infinity"]) expect(eventPageQuery({ offset: odd }).offset).toBe(0);
    expect(eventPageQuery({ limit: "12.7", offset: "3.9" })).toMatchObject({ limit: 12, offset: 3 });
  });

  it("splits a search into words, small letters and Gujarati digits as 0-9", () => {
    expect(eventPageQuery({ q: "  ધૂન   Paravadi ૨૦૨૬ " }).words).toEqual(["ધૂન", "paravadi", "2026"]);
    expect(eventPageQuery({ q: "   " }).words).toEqual([]);
  });

  it("looks at no more than six words, however much is pasted", () => {
    expect(eventPageQuery({ q: "a b c d e f g h i j" }).words).toHaveLength(6);
  });
});

describe("a word searched with LIKE", () => {
  it("is looked for anywhere in the text", () => {
    expect(likeWord("ધૂન")).toBe("%ધૂન%");
  });

  it("treats % and _ typed by a person as themselves, not as wildcards", () => {
    expect(likeWord("50%")).toBe("%50\\%%");
    expect(likeWord("a_b")).toBe("%a\\_b%");
    expect(likeWord("c\\d")).toBe("%c\\\\d%");
  });
});
