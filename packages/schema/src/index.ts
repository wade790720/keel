import { z } from "zod";

export const NewItem = z.object({
  title: z.string().trim().min(1).max(200),
});
export type NewItem = z.infer<typeof NewItem>;

export const Item = NewItem.extend({
  id: z.number().int().positive(),
  createdAt: z.iso.datetime(),
});
export type Item = z.infer<typeof Item>;

export const ItemList = z.array(Item);
export type ItemList = z.infer<typeof ItemList>;

// Every non-2xx API response has this body. Add a code here before the api returns it.
export const ApiError = z.object({
  error: z.enum(["invalid_body", "too_large", "not_found", "internal"]),
  issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});
export type ApiError = z.infer<typeof ApiError>;
