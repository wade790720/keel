import { Item, ItemList } from "@starter/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { openDb } from "./db/client";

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
    expect((await post(body)).status).toBe(400);
    expect(await (await app.request("/api/items")).json()).toEqual([]);
  });
});
