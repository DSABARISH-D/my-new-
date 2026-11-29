import { expect, test } from "@playwright/test";

const viewports = [
  { name: "Small Android", width: 320, height: 720 },
  { name: "Standard Android", width: 375, height: 812 },
  { name: "Modern Android", width: 390, height: 844 },
  { name: "Large mobile", width: 430, height: 932 },
  { name: "Tablet", width: 768, height: 1024 },
  { name: "Laptop", width: 1024, height: 768 },
  { name: "Desktop", width: 1440, height: 900 },
  { name: "Large desktop", width: 1920, height: 1080 },
];

test.describe("Responsive & Security Public Checks", () => {
  for (const vp of viewports) {
    test(`RESP: /login has zero horizontal overflow at ${vp.name} (${vp.width}px)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/login");
      await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      );
      expect(noOverflow).toBe(true);
    });
  }

  test("SEC-API: Unauthenticated API export and receipt endpoints return 401", async ({
    request,
  }) => {
    const exportRes = await request.get(
      "/api/export?from=2026-11-01&to=2026-11-29&kind=sales&format=csv"
    );
    expect(exportRes.status()).toBe(401);

    const receiptRes = await request.get(
      "/api/receipts/00000000-0000-0000-0000-000000000000"
    );
    expect([401, 403, 404]).toContain(receiptRes.status());
  });
});
