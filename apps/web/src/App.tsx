import { NewItem } from "@starter/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { createItem, listItems } from "./api";

export function App() {
  const queryClient = useQueryClient();
  const items = useQuery({ queryKey: ["items"], queryFn: listItems });
  const [title, setTitle] = useState("");
  const create = useMutation({
    mutationFn: createItem,
    onSuccess: () => {
      setTitle("");
      return queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });
  const valid = NewItem.safeParse({ title }).success;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) create.mutate({ title });
  };

  return (
    <main>
      <h1>項目</h1>
      <form onSubmit={submit}>
        <label htmlFor="title">新項目</label>
        <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit" disabled={!valid || create.isPending}>
          加入
        </button>
      </form>
      {create.isError && <p role="alert">沒有存成功，請再試一次。</p>}

      {items.isPending && <p>載入中…</p>}
      {items.isError && <p role="alert">讀不到項目。</p>}
      {items.data?.length === 0 && <p>還沒有項目。</p>}
      {items.data && items.data.length > 0 && (
        <ul aria-label="項目清單">
          {items.data.map((item) => (
            <li key={item.id}>{item.title}</li>
          ))}
        </ul>
      )}
    </main>
  );
}
