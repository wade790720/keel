import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import pg from "pg";

export type Db = PgDatabase<PgQueryResultHKT>;

function apiRoot(): string {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "migrations"))) return dir;
    if (dirname(dir) === dir) throw new Error("migrations/ not found above the api code");
  }
}

const root = apiRoot();
const migrationsFolder = join(root, "migrations");

type DbTarget = { kind: "postgres"; url: string } | { kind: "pglite"; dataDir: string | undefined };

function dbTarget(url: string): DbTarget {
  if (url.startsWith("postgres")) return { kind: "postgres", url };
  if (!url) return { kind: "pglite", dataDir: undefined };
  return { kind: "pglite", dataDir: url.includes("://") || isAbsolute(url) ? url : resolve(root, url) };
}

export async function openDb(url = ""): Promise<Db> {
  const target = dbTarget(url);
  if (target.kind === "postgres") {
    const pool = new pg.Pool({ connectionString: target.url });
    const db = drizzlePg(pool);
    closers.set(db, () => pool.end());
    await migratePg(db, { migrationsFolder });
    return db;
  }
  const client = new PGlite(target.dataDir);
  const db = drizzlePglite(client);
  closers.set(db, () => client.close());
  await migratePglite(db, { migrationsFolder });
  return db;
}

const closers = new WeakMap<Db, () => Promise<void>>();

export async function closeDb(db: Db): Promise<void> {
  await closers.get(db)?.();
}
