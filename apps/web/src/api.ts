import { ApiError, Item, ItemList, type NewItem } from "@starter/schema";

export class ApiFailure extends Error {
  constructor(
    request: string,
    readonly status: number,
    readonly body: ApiError | null,
  ) {
    super(`${request} ${status}${body ? ` ${body.error}` : ""}`);
  }
}

async function failure(request: string, res: Response): Promise<ApiFailure> {
  try {
    return new ApiFailure(request, res.status, ApiError.parse(await res.json()));
  } catch {
    // A proxy or a crash in front of the api can answer with something that is not ApiError.
    return new ApiFailure(request, res.status, null);
  }
}

export async function listItems(): Promise<ItemList> {
  const res = await fetch("/api/items");
  if (!res.ok) throw await failure("GET /api/items", res);
  return ItemList.parse(await res.json());
}

export async function createItem(input: NewItem): Promise<Item> {
  const res = await fetch("/api/items", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await failure("POST /api/items", res);
  return Item.parse(await res.json());
}
