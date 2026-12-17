import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { openDb } from "./db/client";

const port = Number(process.env.API_PORT ?? 3310);
const db = await openDb(process.env.DATABASE_URL || ".data/pglite");

serve({ fetch: createApp(db).fetch, port }, (info) => {
  console.log(`api listening on http://localhost:${info.port}`);
});
