import { describe, expect, it } from "vitest";
import { matches } from "../src/shared/search";

describe("search", () => {
  it("finds every typed word anywhere in the fields, in any case and any digits", () => {
    expect(matches("", "anything")).toBe(true);
    expect(matches("લાઈટ", "લાઈટ બિલ", "Electricity")).toBe(true);
    expect(matches("ELECTRIC", "લાઈટ બિલ", "Electricity")).toBe(true);
    expect(matches("bill light", "Light bill")).toBe(true);
    expect(matches("bill water", "Light bill")).toBe(false);
    expect(matches("૯૦૦૦", "9000000001")).toBe(true);
    expect(matches("  રમેશ   ", null, undefined, "રમેશ પટેલ")).toBe(true);
    expect(matches("12", 1250)).toBe(true);
  });
});
