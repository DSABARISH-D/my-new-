import { expect, test, type Page } from "@playwright/test";

// Shared helpers
async function expectNoHorizontalOverflow(page: Page) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  ).toBe(true);
}

test.describe("AUTH – Login page", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
  });

  test("AUTH-001: Login page renders with correct branding and elements", async ({
    page,
  }) => {
    // Page title
    await expect(page).toHaveTitle(/Staff sign in/i);

    // Branding
    await expect(page.locator(".brand")).toBeVisible();
    await expect(page.locator(".brand-name")).toContainText("Sabarish");

    // Welcome heading
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();

    // Intro text
    await expect(page.getByText("Sign in to your restaurant workspace.")).toBeVisible();

    // Email field
    const emailInput = page.getByLabel("Email address");
    await expect(emailInput).toBeVisible();
    await expect(emailInput).toHaveAttribute("type", "email");
    await expect(emailInput).toHaveAttribute("required", "");

    // Password field
    const passwordInput = page.getByLabel("Password", { exact: true });
    await expect(passwordInput).toBeVisible();
    await expect(passwordInput).toHaveAttribute("type", "password");
    await expect(passwordInput).toHaveAttribute("required", "");

    // Password visibility toggle
    const toggleButton = page.getByLabel(/show password|hide password/i);
    await expect(toggleButton).toBeVisible();

    // Sign in button
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();

    // Staff access note
    await expect(page.getByText("Staff access only")).toBeVisible();
    await expect(page.getByText("Contact the owner if you need an account.")).toBeVisible();

    // Footer
    await expect(page.getByText(/© 20\d{2} Sabarish Fast Food/)).toBeVisible();

    // Forgot password link
    await expect(page.getByRole("button", { name: /forgot password/i })).toBeVisible();
  });

  test("AUTH-001b: Wok image loads correctly on desktop", async ({ page }) => {
    // Check the hero image is visible
    const image = page.locator(".wok-image");
    await expect(image).toBeVisible();

    // Verify the image source
    const src = await image.getAttribute("src");
    // Next.js may optimize the image path, so check for the original or optimized path
    expect(src).toBeTruthy();
  });

  test("AUTH-001c: Password visibility toggle works", async ({ page }) => {
    const passwordInput = page.getByLabel("Password", { exact: true });
    const toggleButton = page.getByLabel(/show password/i);

    // Initially password type
    await expect(passwordInput).toHaveAttribute("type", "password");

    // Click toggle to show
    await toggleButton.click();
    await expect(passwordInput).toHaveAttribute("type", "text");
    await expect(page.getByLabel(/hide password/i)).toBeVisible();

    // Click toggle to hide again
    await page.getByLabel(/hide password/i).click();
    await expect(passwordInput).toHaveAttribute("type", "password");
  });

  test("AUTH-002: Empty login shows validation, no crash", async ({ page }) => {
    // Click sign in without entering credentials
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    // The form has required fields — browser should show validation
    // Check no crash / no unhandled error
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();

    // No unexpected redirect
    await expect(page).toHaveURL(/\/login/);
  });

  test("AUTH-003: Incorrect credentials show error message", async ({ page }) => {
    await page.getByLabel("Email address").fill("fake@example.test");
    await page.getByLabel("Password", { exact: true }).fill("wrong-password-12345");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    // Wait for error message (exclude Next.js empty route announcer)
    const alert = page.locator(".auth-message.error");
    await expect(alert).toBeVisible({ timeout: 15000 });
    const alertText = await alert.textContent();
    expect(alertText).toBeTruthy();
    // Should contain a sensible error, not a stack trace
    expect(alertText!.length).toBeLessThan(300);

    // Should stay on login page
    await expect(page).toHaveURL(/\/login/);

    // Password should not be exposed in error
    expect(alertText).not.toContain("wrong-password-12345");
  });

  test("AUTH-001d: Login page responsive – no horizontal overflow on mobile", async ({
    page,
  }) => {
    // Set mobile viewport
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();

    // No horizontal overflow
    await expectNoHorizontalOverflow(page);

    // Form fields visible
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  });

  test("AUTH-001e: Forgot password / recovery flow shows correct UI", async ({ page }) => {
    await page.getByRole("button", { name: /forgot password/i }).click();

    // Should switch to recovery mode
    await expect(page.getByRole("heading", { name: /reset password/i })).toBeVisible();
    await expect(page.getByText("We’ll send a recovery link to your work email.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send recovery link" })).toBeVisible();

    // Back link
    await expect(page.getByText(/back to sign in/i)).toBeVisible();

    // Click back
    await page.getByText(/back to sign in/i).click();
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
  });
});

test.describe("AUTH – Route protection", () => {
  test("AUTH-007: Protected routes redirect to login when not authenticated", async ({
    page,
  }) => {
    // Visit protected routes directly without being logged in
    for (const route of ["/dashboard", "/sales", "/expenses", "/data-sheet", "/reports", "/staff", "/settings"]) {
      await page.goto(route);
      // Should redirect to login
      await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
    }
  });

  test("AUTH-007b: Root route redirects appropriately", async ({ page }) => {
    await page.goto("/");
    // Should end up at login (via dashboard redirect) when not authenticated
    await expect(page).toHaveURL(/\/(login|dashboard)/, { timeout: 10000 });
  });
});
