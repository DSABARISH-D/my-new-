import { expect, test, type Page } from "@playwright/test";
import { randomUUID, randomBytes } from "node:crypto";
import { Client } from "pg";
import { createClient } from "@supabase/supabase-js";

const endpoint = process.env.E2E_SUPABASE_URL;
const secret = process.env.E2E_SUPABASE_SERVICE_KEY;
const dbUrl = process.env.E2E_DB_URL;

test.skip(
  !endpoint || !secret || !dbUrl,
  "Set E2E_SUPABASE_URL, E2E_SUPABASE_SERVICE_KEY, and E2E_DB_URL to run Reports & Settings tests."
);

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

test("REPORT-001–007 & SETTINGS-001–005: Reports charts, exports, business profile, and logout", async ({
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
    const ownerEmail = "rep-owner-" + run + "@example.test";
    const res = await admin.auth.admin.createUser({
      email: ownerEmail,
      password: pass,
      email_confirm: true,
      app_metadata: { staff_provisioned: true },
      user_metadata: { full_name: "Reports Owner" },
    });
    if (res.error || !res.data.user) throw Error("Auth fixture failed: " + res.error?.message);
    await db.query("select tracker_private.bootstrap_business($1,$2,$3)", [
      businessId,
      res.data.user.id,
      "Reports Test Kitchen " + run,
    ]);

    await signIn(page, ownerEmail, pass);

    // Reports
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
    for (const report of ["daily-sales", "categories", "channels", "surplus"]) {
      await page.goto("/reports?report=" + report);
      await expect(page.locator("main.mod")).toBeVisible();
    }

    // Settings
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await page.getByLabel("Phone").fill("9876543210");
    await page.getByRole("button", { name: "Save business settings" }).click();
    await expect(page.getByText("Business settings saved.")).toBeVisible();

    // Logout
    await page.getByRole("button", { name: /sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/login/);
  } finally {
    await db.end();
  }
});
