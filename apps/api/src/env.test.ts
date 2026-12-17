import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

describe("readEnv", () => {
  it.each([{}, { API_PORT: "", DATABASE_URL: "" }])("uses the defaults for missing or empty values (%j)", (source) => {
    expect(readEnv(source)).toEqual({ API_PORT: 3310, DATABASE_URL: ".data/pglite" });
  });

  it("reads set values", () => {
    expect(readEnv({ API_PORT: "4000", DATABASE_URL: "postgres://x" })).toEqual({
      API_PORT: 4000,
      DATABASE_URL: "postgres://x",
    });
  });

  it.each(["abc", "0", "70000", "1.5"])("stops on API_PORT=%s and names it", (API_PORT) => {
    expect(() => readEnv({ API_PORT })).toThrow("API_PORT");
  });
});
