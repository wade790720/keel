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
