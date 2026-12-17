import { type ApiError, type Item, ItemList, NewItem } from "@starter/schema";
import { desc } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import type { Db } from "./db/client";
import { items } from "./db/tables";
import { readBody } from "./http";

const toItem = (row: typeof items.$inferSelect): Item => ({
  id: row.id,
  title: row.title,
  createdAt: row.createdAt.toISOString(),
});

export function createApp(db: Db) {
  return new Hono()
    .onError((err, c) => {
      console.error(err);
      return c.json({ error: "internal" } satisfies ApiError, 500);
    })
    .notFound((c) => c.json({ error: "not_found" } satisfies ApiError, 404))
    .use(secureHeaders())
    .use(
      "/api/*",
      bodyLimit({ maxSize: 100 * 1024, onError: (c) => c.json({ error: "too_large" } satisfies ApiError, 413) }),
    )
    .get("/api/health", (c) => c.json({ ok: true }))
    .get("/api/items", async (c) => {
      const rows = await db.select().from(items).orderBy(desc(items.id));
      return c.json(ItemList.parse(rows.map(toItem)));
    })
    .post("/api/items", async (c) => {
      const body = await readBody(c, NewItem);
      if (!body.ok) return body.error;
      const [row] = await db.insert(items).values(body.data).returning();
      if (!row) throw new Error("insert returned no row");
      return c.json(toItem(row), 201);
    });
}
