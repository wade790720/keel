import { ApiError, Item, ItemList } from "@starter/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { closeDb, openDb } from "./db/client";

vi.spyOn(console, "error").mockImplementation(() => {});

let app: ReturnType<typeof createApp>;
beforeEach(async () => {
  app = createApp(await openDb());
});

const post = (body: unknown) =>
  app.request("/api/items", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("items API", () => {
  it("stores an item and lists it newest first", async () => {
    expect((await post({ title: "first" })).status).toBe(201);
    const created = Item.parse(await (await post({ title: "  second  " })).json());
    expect(created.title).toBe("second");

    const list = ItemList.parse(await (await app.request("/api/items")).json());
    expect(list.map((i) => i.title)).toEqual(["second", "first"]);
  });

  it.each([[{ title: "" }], [{ title: "   " }], [{}], ["not json"]])("refuses %j and stores nothing", async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(ApiError.parse(await res.json()).error).toBe("invalid_body");
    expect(await (await app.request("/api/items")).json()).toEqual([]);
  });

  it("names the field that failed", async () => {
    const body = ApiError.parse(await (await post({ title: "" })).json());
    expect(body.issues?.map((i) => i.path)).toEqual(["title"]);
  });
});

describe("failures", () => {
  it("answers an unknown path with not_found", async () => {
    const res = await app.request("/api/nope");
    expect(res.status).toBe(404);
    expect(ApiError.parse(await res.json())).toEqual({ error: "not_found" });
  });

  it("answers a crash with internal and no details", async () => {
    const db = await openDb();
    const broken = createApp(db);
    await closeDb(db);
    const res = await broken.request("/api/items");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal" });
  });

  const big = JSON.stringify({ title: "x".repeat(101 * 1024) });
  // Clients that send content-length are refused up front; streamed bodies are cut off while read.
  it.each<[string, RequestInit]>([
    ["with a length header", { body: big, headers: { "content-length": String(big.length) } }],
    ["streamed", { body: new Blob([big]).stream(), duplex: "half" } as RequestInit],
  ])("refuses a body over 100 KB %s and stores nothing", async (_, init) => {
    const res = await app.request("/api/items", {
      ...init,
      method: "POST",
      headers: { "content-type": "application/json", ...init.headers },
    });
    expect(res.status).toBe(413);
    expect(ApiError.parse(await res.json()).error).toBe("too_large");
    expect(await (await app.request("/api/items")).json()).toEqual([]);
  });

  it("sends security headers", async () => {
    const res = await app.request("/api/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
