import { expect, test, type Page } from "@playwright/test";
import { randomUUID, randomBytes } from "node:crypto";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";

const endpoint = process.env.E2E_SUPABASE_URL;
const secret = process.env.E2E_SUPABASE_SERVICE_KEY;
const dbUrl = process.env.E2E_DB_URL;

test.skip(
  !endpoint || !secret || !dbUrl,
  "Set E2E_SUPABASE_URL, E2E_SUPABASE_SERVICE_KEY, and E2E_DB_URL to run dashboard tests."
);

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("DASH-001–005: Dashboard financial cards, date navigation, and refresh", async ({
  page,
}) => {
  test.setTimeout(120000);
  for (const url of [endpoint!, dbUrl!])
    if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname))
      throw Error("Dashboard tests require loopback Supabase and PostgreSQL.");

  const admin = createClient(endpoint!, secret!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  const businessId = randomUUID();
  const pass = randomBytes(24).toString("hex");
  const run = businessId.slice(0, 12);

  try {
    // Create owner
    const ownerEmail = "dash-owner-" + run + "@example.test";
    const res = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pass,
      email_confirm: true,
      app_metadata: { staff_provisioned: true },
      user_metadata: { full_name: "Test Owner" },
    });
    if (res.error || !res.data.user)
      throw Error("Auth fixture failed: " + res.error?.message);
    const ownerId = res.data.user.id;

    // Bootstrap business with categories
    await db.query(
      "select tracker_private.bootstrap_business($1,$2,$3)",
      [businessId, ownerId, "Dashboard Test Kitchen " + run]
    );

    await signIn(page, ownerEmail, pass);

    // DASH-001: Dashboard page loads with six financial cards
    const day = "2026-04-15";
    await page.goto("/dashboard?date=" + day);

    // Verify all six card titles
    const cardTitles = ["Full Sales", "Recorded Expenses", "Sales Cash Expenses", "Cash Collection", "UPI Collection", "Petty Cash Balance"];
    for (const title of cardTitles) {
      await expect(
        page.locator(".metric").filter({ hasText: title })
      ).toBeVisible({ timeout: 10000 });
    }

    // With no data, all should show ₹0
    for (const title of cardTitles) {
      await expect(
        page.locator(".metric").filter({ hasText: title })
      ).toContainText("₹0");
    }

    // Custom Full Sales adds the independent Sales Cash Expenses field; gross sales remain Cash + UPI.
    // Add sales data for the test day
    await page.goto("/sales?date=" + day);
    await page.getByLabel("Opening petty cash", { exact: true }).fill("0");
    await page.getByLabel("Cash sales", { exact: true }).fill("4700");
    await page.getByLabel("UPI sales", { exact: true }).fill("1160");
    await page.getByLabel("Sales Cash Expenses", { exact: true }).fill("700");
    await page.getByRole("button", { name: "Save sales", exact: true }).click();
    await expect(page.getByText("Sales saved.", { exact: true })).toBeVisible();

    // Add a cash-paid expense
    await page.goto("/expenses?date=" + day);
    await page.getByLabel("Category", { exact: true }).first().selectOption({ index: 0 });
    await page.getByLabel("Amount", { exact: true }).fill("1200");
    // payment_method defaults to Cash, payment_status defaults to Paid
    await page.getByRole("button", { name: "Save expense", exact: true }).click();
    await expect(page.getByText("Expense saved.", { exact: true })).toBeVisible();

    // Count cash only after both outflow sources are recorded; do not overwrite either value.
    await page.goto("/sales?date=" + day);
    await page.getByLabel("Actual closing cash (optional)", { exact: true }).fill("2800");
    await page.getByLabel("Correction reason", { exact: true }).fill("Counted the drawer after cash expenses");
    await page.getByRole("button", { name: "Save sales", exact: true }).click();
    await expect(page.getByText("Sales saved.", { exact: true })).toBeVisible();
    const stored = await db.query(`select s.sales_cash_expenses::text, r.actual_amount::text,
      r.expected_amount::text, (select sum(e.amount)::text from public.expenses e
        where e.business_id=s.business_id and e.business_date=s.business_date and e.payment_status='paid'
          and e.payment_method='cash' and e.voided_at is null) recorded_cash_expenses
      from public.daily_sales s join public.cash_reconciliations r
        on r.business_id=s.business_id and r.business_date=s.business_date
      where s.business_id=$1 and s.business_date=$2`,[businessId,day]);
    expect(stored.rows).toEqual([{
      sales_cash_expenses:"700.00",actual_amount:"2800.00",expected_amount:"2800.00",recorded_cash_expenses:"1200.00",
    }]);

    // Go to dashboard and verify
    await page.goto("/dashboard?date=" + day);

    // Custom Full Sales = 4700 + 1160 + 700 = 6560. Accounting gross sales remain 5860.
    await expect(
      page.locator(".metric").filter({ hasText: "Full Sales" })
    ).toContainText("₹6,560");

    // Cash Collection = 4700
    await expect(
      page.locator(".metric").filter({ hasText: "Cash Collection" })
    ).toContainText("₹4,700");

    // UPI Collection = 1160
    await expect(
      page.locator(".metric").filter({ hasText: "UPI Collection" })
    ).toContainText("₹1,160");

    // Sales Cash Expenses stay separate from the recorded Chicken expense.
    await expect(
      page.locator(".metric").filter({ hasText: "Sales Cash Expenses" })
    ).toContainText("₹700");

    // Recorded Expenses include the Chicken expense, not the Sales Cash Expenses field.
    await expect(
      page.locator(".metric").filter({ hasText: "Recorded Expenses" })
    ).toContainText("₹1,200");
    await expect(page.locator(".chart-box[role=img]")).toHaveAttribute("aria-label",/Cash Sales, UPI Sales, Sales Cash Expenses, Custom Full Sales/);

    await page.goto("/sales?date=" + day);
    await expect(page.getByLabel("Actual closing cash (optional)", { exact: true })).toHaveValue("2800");
    await expect(page.getByText("Expected closing cash").locator("..")).toContainText("₹2,800");

    // DASH-003: Date navigation — navigate to a different date
    await page.goto("/dashboard?date=2026-04-14");
    // Different date should show zero for the independent field as well.
    await expect(
      page.locator(".metric").filter({ hasText: "Full Sales" })
    ).toContainText("₹0");
    await expect(page.locator(".metric").filter({hasText:"Sales Cash Expenses"})).toContainText("₹0");

    // Navigate back
    await page.goto("/dashboard?date=" + day);
    await expect(
      page.locator(".metric").filter({ hasText: "Full Sales" })
    ).toContainText("₹6,560");

    // DASH-005: Refresh preserves data
    await page.reload();
    await expect(
      page.locator(".metric").filter({ hasText: "Full Sales" })
    ).toContainText("₹6,560");
    await expect(
      page.locator(".metric").filter({ hasText: "Sales Cash Expenses" })
    ).toContainText("₹700");

    // Previous-day Sales Cash Expenses are persisted and filtered independently.
    await page.goto("/sales?date=2026-04-14");
    await page.getByLabel("Cash sales", { exact: true }).fill("0");
    await page.getByLabel("UPI sales", { exact: true }).fill("0");
    await page.getByLabel("Sales Cash Expenses", { exact: true }).fill("50");
    await page.getByRole("button", { name: "Save sales", exact: true }).click();
    await expect(page.getByText("Sales saved.", { exact: true })).toBeVisible();
    await page.goto("/dashboard?date=2026-04-14");
    await expect(page.locator(".metric").filter({hasText:"Sales Cash Expenses"})).toContainText("₹50");
    await expect(page.locator(".metric").filter({hasText:"Full Sales"})).toContainText("₹50");

    // DASH-004: Trends chart
    await expect(page.locator(".trend")).toBeVisible();
    // Segmented period controls render the same independent data series at each range.
    for (const period of ["Day", "Week", "Month"]) {
      await expect(
        page.locator(".segmented button", { hasText: period })
      ).toBeVisible();
      await page.locator(".segmented button", { hasText: period }).click();
      await expect(page.locator(".chart-box[role=img]")).toHaveAttribute("aria-label",/Sales Cash Expenses, Custom Full Sales/);
    }

    // Check no horizontal overflow
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBe(true);

    // Check expense breakdown panel
    await expect(page.getByText("Expense breakdown")).toBeVisible();
  } finally {
    await db.end();
  }
});
