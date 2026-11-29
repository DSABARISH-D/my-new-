import { expect, test, type Page } from "@playwright/test";
import { randomUUID, randomBytes } from "node:crypto";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";

const endpoint = process.env.E2E_SUPABASE_URL;
const secret = process.env.E2E_SUPABASE_SERVICE_KEY;
const dbUrl = process.env.E2E_DB_URL;

test.skip(
  !endpoint || !secret || !dbUrl,
  "Set E2E_SUPABASE_URL, E2E_SUPABASE_SERVICE_KEY, and E2E_DB_URL to run expense tests."
);

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("EXP-001–010: Expense load, cash-paid, pending->paid, historical date, and category deactivation", async ({
  page,
}) => {
  test.setTimeout(130000);
  for (const url of [endpoint!, dbUrl!])
    if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname))
      throw Error("Expense tests require loopback Supabase and PostgreSQL.");

  const admin = createClient(endpoint!, secret!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  const businessId = randomUUID();
  const pass = randomBytes(24).toString("hex");
  const run = businessId.slice(0, 12);

  try {
    const ownerEmail = "exp-owner-" + run + "@example.test";
    const res = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pass,
      email_confirm: true,
      app_metadata: { staff_provisioned: true },
      user_metadata: { full_name: "Expense Owner" },
    });
    if (res.error || !res.data.user) throw Error("Auth fixture failed: " + res.error?.message);
    await db.query("select tracker_private.bootstrap_business($1,$2,$3)", [
      businessId,
      res.data.user.id,
      "Expense Test Kitchen " + run,
    ]);

    await signIn(page, ownerEmail, pass);

    // EXP-002: Create a uniquely named category in Settings
    const catName = "QA Spice " + run.slice(0, 6);
    await page.goto("/settings");
    await page.getByRole("button", { name: "Add category" }).click();
    await page.getByLabel("Category name").fill(catName);
    await page.getByRole("button", { name: "Save category" }).click();
    await expect(page.getByText("Expense category saved.")).toBeVisible();

    // EXP-001 & EXP-006: Open Expenses page and add ₹500 Cash Paid expense
    const day = "2026-11-25";
    const t0 = Date.now();
    await page.goto("/expenses?date=" + day);
    await expect(page.getByRole("button", { name: "Save expense", exact: true })).toBeEnabled();
    const loadMs = Date.now() - t0;
    expect(loadMs).toBeLessThan(10000);

    await page.getByLabel("Category", { exact: true }).first().selectOption({ label: catName });
    await page.getByLabel("Amount", { exact: true }).fill("500");
    await page.getByLabel("Payment method").selectOption("cash");
    await page.getByLabel("Payment status").selectOption("paid");
    await page.getByRole("button", { name: "Save expense", exact: true }).click();
    await expect(page.getByText("Expense saved.", { exact: true })).toBeVisible();

    // EXP-007: Add ₹250 Pending expense (must NOT increase Cash-Paid Expenses)
    await page.getByLabel("Amount", { exact: true }).fill("250");
    await page.getByLabel("Payment method").selectOption("cash");
    await page.getByLabel("Payment status").selectOption("pending");
    await page.getByRole("button", { name: "Save expense", exact: true }).click();
    await expect(page.getByText("Expense saved.", { exact: true })).toBeVisible();

    // Recorded expenses remain separate from the independent Sales-page amount.
    await page.goto("/dashboard?date=" + day);
    await expect(page.locator(".metric").filter({ hasText: "Recorded Expenses" })).toContainText("₹750");
    await expect(page.locator(".metric").filter({ hasText: "Sales Cash Expenses" })).toContainText("₹0");
    await page.goto("/sales?date=" + day);
    await expect(page.getByText("Recorded cash-paid expenses").locator("..")).toContainText("₹500");

    // EXP-008: Update Pending expense to Paid
    await page.goto("/expenses?date=" + day);
    await page.getByRole("link", { name: "Edit " + catName }).first().click();
    await page.getByLabel("Payment status").selectOption("paid");
    await page.getByLabel("Correction reason").fill("Settled with vendor");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByText("Expense updated.", { exact: true })).toBeVisible();

    await page.goto("/dashboard?date=" + day);
    await expect(page.locator(".metric").filter({ hasText: "Sales Cash Expenses" })).toContainText("₹0");
    await page.goto("/sales?date=" + day);
    await expect(page.getByText("Recorded cash-paid expenses").locator("..")).toContainText("₹750");

    // EXP-010: Deactivate category without FK error; historical expenses remain
    await page.goto("/settings");
    await page.locator("tr", { hasText: catName }).getByRole("button", { name: "Edit" }).click();
    await page.getByLabel("Active").uncheck();
    await page.getByRole("button", { name: "Save category" }).click();
    await expect(page.getByText("Expense category saved.")).toBeVisible();

    await page.goto("/expenses?date=" + day);
    await expect(page.locator("table")).toContainText(catName);
  } finally {
    await db.end();
  }
});
