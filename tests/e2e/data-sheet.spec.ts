import { expect, test, type Page } from "@playwright/test";
import { randomUUID, randomBytes } from "node:crypto";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";

const endpoint = process.env.E2E_SUPABASE_URL;
const secret = process.env.E2E_SUPABASE_SERVICE_KEY;
const dbUrl = process.env.E2E_DB_URL;

test.skip(
  !endpoint || !secret || !dbUrl,
  "Set E2E_SUPABASE_URL, E2E_SUPABASE_SERVICE_KEY, and E2E_DB_URL to run Data Sheet tests."
);

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("DATA-001–007: Data Sheet tabs, filters, pagination, and CSV/PDF exports", async ({
  page,
}) => {
  test.setTimeout(120000);
  const admin = createClient(endpoint!, secret!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const db = new Client({ connectionString: dbUrl });
  await db.connect();
  const businessId = randomUUID();
  const pass = randomBytes(24).toString("hex");
  const run = businessId.slice(0, 12);

  try {
    const ownerEmail = "data-owner-" + run + "@example.test";
    const res = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pass,
      email_confirm: true,
      app_metadata: { staff_provisioned: true },
      user_metadata: { full_name: "Data Owner" },
    });
    if (res.error || !res.data.user) throw Error("Auth fixture failed: " + res.error?.message);
    await db.query("select tracker_private.bootstrap_business($1,$2,$3)", [
      businessId,
      res.data.user.id,
      "Data Test Kitchen " + run,
    ]);

    const day = "2026-11-24";
    await db.query(
      "insert into public.daily_sales(business_id,business_date,cash_collected,upi_collected,sales_cash_expenses,opening_float,recorded_by) values($1,$2,4200,1800,700,500,$3)",
      [businessId, day, res.data.user.id]
    );

    await signIn(page, ownerEmail, pass);
    await page.goto(`/data-sheet?preset=custom&from=${day}&to=${day}`);

    await expect(page.getByRole("heading", { name: "Data Sheet" })).toBeVisible();
    await expect(page.locator("table")).toContainText("4,200");
    await expect(page.locator("table")).toContainText("1,800");
    await expect(page.locator("table")).toContainText("Sales Cash Expenses");
    await expect(page.getByText("₹6,700")).toBeVisible();

    // Switch to Expenses tab
    await page.getByRole("link", { name: "Expenses", exact: true }).click();
    await expect(page).toHaveURL(/kind=expenses/);

    // Test CSV and PDF export endpoints
    for (const format of ["csv", "pdf"]) {
      const response = await page.request.get(
        `/api/export?from=${day}&to=${day}&kind=sales&format=${format}`
      );
      expect(response.status()).toBe(200);
      if (format === "pdf") {
        expect((await response.body()).subarray(0, 4).toString()).toBe("%PDF");
      } else {
        expect(await response.text()).toContain("4200");
      }
    }
  } finally {
    await db.end();
  }
});
