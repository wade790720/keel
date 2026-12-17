import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { openDb } from "./db/client";
import { readEnv } from "./env";

const env = readEnv(process.env);
const db = await openDb(env.DATABASE_URL);

serve({ fetch: createApp(db).fetch, port: env.API_PORT }, (info) => {
  console.log(`api listening on http://localhost:${info.port}`);
});
