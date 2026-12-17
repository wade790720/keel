import { Item, ItemList, type NewItem } from "@starter/schema";

export async function listItems(): Promise<ItemList> {
  const res = await fetch("/api/items");
  if (!res.ok) throw new Error(`GET /api/items ${res.status}`);
  return ItemList.parse(await res.json());
}

export async function createItem(input: NewItem): Promise<Item> {
  const res = await fetch("/api/items", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new Error(`POST /api/items ${res.status}`);
  return Item.parse(await res.json());
}
