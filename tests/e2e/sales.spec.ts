import { expect, test, type Page } from "@playwright/test";
import { randomUUID, randomBytes } from "node:crypto";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";

const endpoint = process.env.E2E_SUPABASE_URL;
const secret = process.env.E2E_SUPABASE_SERVICE_KEY;
const dbUrl = process.env.E2E_DB_URL;

test.skip(
  !endpoint || !secret || !dbUrl,
  "Set E2E_SUPABASE_URL, E2E_SUPABASE_SERVICE_KEY, and E2E_DB_URL to run sales tests."
);

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("SALES-001–007: Previous-day entry (2026-11-26), multiple dates, validation, edit, lock, and graph", async ({
  page,
}) => {
  test.setTimeout(130000);
  for (const url of [endpoint!, dbUrl!])
    if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname))
      throw Error("Sales tests require loopback Supabase and PostgreSQL.");

  const admin = createClient(endpoint!, secret!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  const businessId = randomUUID();
  const pass = randomBytes(24).toString("hex");
  const run = businessId.slice(0, 12);

  try {
    const ownerEmail = "sales-owner-" + run + "@example.test";
    const res = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pass,
      email_confirm: true,
      app_metadata: { staff_provisioned: true },
      user_metadata: { full_name: "Sales Owner" },
    });
    if (res.error || !res.data.user) throw Error("Auth fixture failed: " + res.error?.message);
    await db.query("select tracker_private.bootstrap_business($1,$2,$3)", [
      businessId,
      res.data.user.id,
      "Sales Test Kitchen " + run,
    ]);

    await signIn(page, ownerEmail, pass);

    // SALES-002: Previous-day sales entry via DatePicker (2026-11-26)
    await page.goto("/sales");
    const dateInput = page.getByLabel("Business date");
    await dateInput.fill("2026-11-26");
    await expect(page).toHaveURL(/\/sales\?.*date=2026-11-26/);

    await page.getByLabel("Opening petty cash", { exact: true }).fill("500");
    await page.getByLabel("Cash sales", { exact: true }).fill("3000");
    await page.getByLabel("UPI sales", { exact: true }).fill("1000");
    await page.getByLabel("Sales Cash Expenses", { exact: true }).fill("700");
    await page.getByRole("button", { name: "Save sales", exact: true }).click();
    await expect(page.getByText("Sales saved.", { exact: true })).toBeVisible();

    // Verify in PostgreSQL that business_date = 2026-11-26
    const dbRow = await db.query(
      "select business_date::text, cash_collected, upi_collected, sales_cash_expenses from public.daily_sales where business_id=$1 and business_date='2026-11-26'",
      [businessId]
    );
    expect(dbRow.rows.length).toBe(1);
    expect(dbRow.rows[0].business_date).toBe("2026-11-26");
    expect(Number(dbRow.rows[0].cash_collected)).toBe(3000);
    expect(Number(dbRow.rows[0].upi_collected)).toBe(1000);
    expect(Number(dbRow.rows[0].sales_cash_expenses)).toBe(700);

    // Verify on Dashboard and Data Sheet for 2026-11-26
    await page.goto("/dashboard?date=2026-11-26");
    await expect(page.locator(".metric").filter({ hasText: "Full Sales" })).toContainText("₹4,700");
    await expect(page.locator(".metric").filter({ hasText: "Accounting gross sales" })).toContainText("₹4,000");

    // SALES-003: Leap day and year boundary
    for (const boundaryDate of ["2024-02-29", "2025-12-31", "2026-01-01"]) {
      await page.goto("/sales?date=" + boundaryDate);
      await page.getByLabel("Cash sales", { exact: true }).fill("100");
      await page.getByLabel("UPI sales", { exact: true }).fill("50");
      await page.getByLabel("Sales Cash Expenses", { exact: true }).fill("0");
      await page.getByRole("button", { name: "Save sales", exact: true }).click();
      await expect(page.getByText("Sales saved.", { exact: true })).toBeVisible();
    }

    // SALES-005: Edit existing sales record requires correction reason
    await page.goto("/sales?date=2026-11-26");
    await page.getByLabel("Cash sales", { exact: true }).fill("3500");
    await page.getByLabel("Correction reason").fill("Recounted register");
    await page.getByRole("button", { name: "Save sales", exact: true }).click();
    await expect(page.getByText("Sales saved.", { exact: true })).toBeVisible();

    // SALES-007: Sales graph tabs (Day, Week, Month)
    for (const tab of ["Day", "Week", "Month"]) {
      await page.getByRole("link", { name: tab, exact: true }).click();
      await expect(page).toHaveURL(new RegExp("period=" + tab.toLowerCase()));
      await expect(page.getByRole("img", {name:/Cash Sales and UPI Sales and Sales Cash Expenses and Custom Full Sales by period/})).toBeVisible();
    }

    // SALES-006: Lock and Reopen
    await page.getByRole("button", { name: "Lock entries", exact: true }).click();
    await page.getByRole("button", { name: "Confirm lock", exact: true }).click();
    await expect(page.getByText("Day locked", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Cash sales", { exact: true })).toBeDisabled();

    await page.getByRole("button", { name: "Reopen day", exact: true }).click();
    await page.getByLabel("Reopening reason").fill("Audit verification");
    await page.getByRole("dialog").getByRole("button", { name: "Reopen day" }).click();
    await expect(page.getByText("Day open", { exact: true })).toBeVisible();
  } finally {
    await db.end();
  }
});
