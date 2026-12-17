import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiFailure, createItem, listItems } from "./api";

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

  it("turns an error status into an error carrying the api's code", async () => {
    respond(400, { error: "invalid_body", issues: [{ path: "title", message: "too short" }] });
    const err = await createItem({ title: "" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiFailure);
    expect(err).toMatchObject({ status: 400, body: { error: "invalid_body" } });
    expect(String(err)).toContain("POST /api/items 400 invalid_body");
  });

  it("still fails cleanly when the error body is not ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502 })),
    );
    await expect(listItems()).rejects.toMatchObject({ status: 502, body: null });
  });
});
