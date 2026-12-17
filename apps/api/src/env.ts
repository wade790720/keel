import { z } from "zod";

// An empty variable (`API_PORT=` in .env) means "use the default", not "0" or "".
const blank = (v: unknown) => (v === "" ? undefined : v);

const Env = z.object({
  API_PORT: z.preprocess(blank, z.coerce.number().int().min(1).max(65535).default(3310)),
  DATABASE_URL: z.preprocess(blank, z.string().default(".data/pglite")),
});
export type Env = z.infer<typeof Env>;

export function readEnv(source: Record<string, string | undefined>): Env {
  const parsed = Env.safeParse(source);
  if (parsed.success) return parsed.data;
  const names = parsed.error.issues.map((i) => i.path.map(String).join(".")).join(", ");
  throw new Error(`invalid environment: ${names}. See .env.example.`);
}
