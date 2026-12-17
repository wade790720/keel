import type { ApiError } from "@starter/schema";
import type { Context } from "hono";
import type { z } from "zod";

export type Body<T> = { ok: true; data: T } | { ok: false; error: Response };

export async function readBody<S extends z.ZodType>(c: Context, schema: S): Promise<Body<z.infer<S>>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (parsed.success) return { ok: true, data: parsed.data };
  const issues = parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message }));
  return { ok: false, error: c.json({ error: "invalid_body", issues } satisfies ApiError, 400) };
}
