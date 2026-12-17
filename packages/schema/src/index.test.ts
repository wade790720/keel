import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NewItem } from "./index";

describe("NewItem", () => {
  // A fast-check property must return nothing or a boolean; assertions go in the body.
  it("accepts a title with visible text and keeps it trimmed", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 200 }), (raw) => {
        const result = NewItem.safeParse({ title: raw });
        const trimmed = raw.trim();
        expect(result.success).toBe(trimmed.length > 0);
        if (result.success) expect(result.data.title).toBe(trimmed);
      }),
    );
  });

  it.each([" ", "\t", "   ", "\n"])("refuses a title of only whitespace (%j)", (title) => {
    expect(NewItem.safeParse({ title }).success).toBe(false);
  });

  it("refuses a title longer than 200 characters", () => {
    expect(NewItem.safeParse({ title: "x".repeat(201) }).success).toBe(false);
  });
});
