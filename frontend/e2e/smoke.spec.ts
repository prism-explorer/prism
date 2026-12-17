import { expect, test } from "@playwright/test";
import { StrKey } from "@stellar/stellar-sdk";

test("search routes a transaction hash to its transaction page", async ({
  page,
}) => {
  const hash = "a".repeat(64);
  await page.goto(`/search?q=${hash}`);
  await expect(page).toHaveURL(new RegExp(`/tx/${hash}$`));
});

test("XDR decoder decodes a valid ScVal", async ({ page }) => {
  await page.goto("/xdr");
  await page.locator("textarea").fill("AAAAAQ==");
  await page.getByRole("button", { name: "Decode" }).click();
  await expect(page.getByText("ScVal type")).toBeVisible();
  await expect(page.getByText("scvVoid")).toBeVisible();
});

test("contract page renders its overview and data panels", async ({ page }) => {
  const contractId = StrKey.encodeContract(Buffer.alloc(32, 1));
  await page.goto(`/contract/${contractId}`);
  await expect(
    page.getByRole("heading", { name: "Contract", exact: true })
  ).toBeVisible();
  await expect(page.getByText("Couldn't load this contract")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Storage" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Recent Invocations" })
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Events" })).toBeVisible();
});

test("account page renders its main card with account details", async ({
  page,
}) => {
  const accountId = "GBRPYHIL2CI3WHZDTOOQFC6EB4RRJC3D5NZ6GNLUYQESY5FU5EDHNAH";
  await page.goto(`/account/${accountId}`);
  await expect(
    page.getByRole("heading", { name: "Account", exact: true })
  ).toBeVisible();
  await expect(page.getByText("Sequence")).toBeVisible();
  await expect(page.getByText("123456789")).toBeVisible();
  await expect(page.getByText("Subentries")).toBeVisible();
  await expect(page.getByText("Signers")).toBeVisible();
});

test("account page shows not-found for malformed account ID", async ({
  page,
}) => {
  await page.goto("/account/invalid-account-id");
  await expect(page.getByText("Not Found")).toBeVisible();
});

test("ledger page renders its main card with ledger details", async ({
  page,
}) => {
  await page.goto("/ledger/1000");
  await expect(
    page.getByRole("heading", { name: "Ledger", exact: true })
  ).toBeVisible();
  await expect(page.getByText("#1000")).toBeVisible();
});

test("ledger page shows not-found for malformed ledger sequence", async ({
  page,
}) => {
  await page.goto("/ledger/invalid-sequence");
  await expect(page.getByText("Not Found")).toBeVisible();
});

test("invoke tool is present on contract page", async ({ page }) => {
  const contractId = StrKey.encodeContract(Buffer.alloc(32, 1));
  await page.goto(`/contract/${contractId}`);
  await expect(
    page.getByRole("heading", { name: "Invoke (simulate)" })
  ).toBeVisible();
});

test("storage lookup form is present on contract page", async ({ page }) => {
  const contractId = StrKey.encodeContract(Buffer.alloc(32, 1));
  await page.goto(`/contract/${contractId}`);
  await expect(page.getByRole("heading", { name: "Storage" })).toBeVisible();
});
