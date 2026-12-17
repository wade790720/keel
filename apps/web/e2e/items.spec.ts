import { expect, test } from "@playwright/test";

test("a person adds an item and sees it in the list", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("還沒有項目。")).toBeVisible();

  const add = page.getByRole("button", { name: "加入" });
  await expect(add).toBeDisabled();

  await page.getByLabel("新項目").fill("第一個項目");
  await add.click();

  await expect(page.getByRole("list", { name: "項目清單" }).getByText("第一個項目")).toBeVisible();
  await expect(page.getByLabel("新項目")).toHaveValue("");
});
