import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { ItemList } from "@starter/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { closeDb, type Db, openDb } from "./client";

let server: PGLiteSocketServer;
let engine: PGlite;
let db: Db;

beforeAll(async () => {
  engine = await PGlite.create();
  server = new PGLiteSocketServer({ db: engine, port: 0, host: "127.0.0.1" });
  await server.start();
  db = await openDb(`postgres://postgres@${server.getServerConn()}/postgres`);
});

afterAll(async () => {
  await closeDb(db);
  await server.stop();
  await engine.close();
});

describe("a postgres:// database", () => {
  it("runs the migrations and serves the items API", async () => {
    const app = createApp(db);
    const created = await app.request("/api/items", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "over the wire" }),
    });
    expect(created.status).toBe(201);
    const list = ItemList.parse(await (await app.request("/api/items")).json());
    expect(list.map((i) => i.title)).toEqual(["over the wire"]);
  });
});
