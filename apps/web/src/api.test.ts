import { afterEach, describe, expect, it, vi } from "vitest";
import { createItem, listItems } from "./api";

const respond = (status: number, body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

afterEach(() => vi.unstubAllGlobals());

describe("api", () => {
  it("returns items the schema accepts", async () => {
    respond(200, [{ id: 1, title: "a", createdAt: "2026-01-01T00:00:00.000Z" }]);
    await expect(listItems()).resolves.toEqual([{ id: 1, title: "a", createdAt: "2026-01-01T00:00:00.000Z" }]);
  });

  it("refuses a response that drifted from the schema", async () => {
    respond(200, [{ id: "1", title: "a" }]);
    await expect(listItems()).rejects.toThrow();
  });

  it("turns an error status into an error", async () => {
    respond(400, { error: "invalid_body" });
    await expect(createItem({ title: "" })).rejects.toThrow("POST /api/items 400");
  });
});
