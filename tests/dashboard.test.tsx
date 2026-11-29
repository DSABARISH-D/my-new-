// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dashboard } from "@/components/dashboard/dashboard";
import DashboardLoading from "@/app/(dashboard)/dashboard/loading";
import { dashboardSnapshot, money } from "@/lib/analytics";
import type { Context, Expense, Ledger } from "@/lib/types";

vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.ComponentProps<"a"> & { href: string }) =>
    <a href={href} {...props}>{children}</a>,
}));

const day = "2026-11-25";
const timestamp = day + "T12:00:00.000Z";
const ctx: Context = {
  role: "owner",
  user: { id: "owner", email: "owner@example.test", full_name: "Test Owner" },
  business: { id: "business", name: "Test kitchen", address: null, phone: null, gstin: null, timezone: "Asia/Kolkata" },
  preferences: { reminders_enabled: true, notifications_enabled: true },
};

function expense(
  id: string,
  amount: number,
  payment_status: Expense["payment_status"],
  business_date = day,
  voided_at: string | null = null,
  payment_method: Expense["payment_method"] = "cash",
): Expense {
  return {
    id, business_date, recorded_by: ctx.user.id, created_at: timestamp, updated_at: timestamp, version: 1,
    category_id: "chicken", amount, payment_method, payment_status, vendor_name: null,
    quantity: null, unit: null, notes: null, receipt_path: null, voided_at,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Dashboard financial cards", () => {
  it("shows custom Full Sales without adding recorded expenses to accounting gross sales", () => {
    const data: Ledger = {
      sales: [
        {
          id: "sale", business_date: day, recorded_by: ctx.user.id, created_at: timestamp, updated_at: timestamp,
          version: 1, cash_collected: 4700, upi_collected: 1160, opening_float: 100, sales_cash_expenses: 700, notes: null,
        },
        {
          id: "previous-sale", business_date: "2026-11-24", recorded_by: ctx.user.id, created_at: timestamp,
          updated_at: timestamp, version: 1, cash_collected: 100, upi_collected: 100, opening_float: 0, sales_cash_expenses: 0, notes: null,
        },
      ],
      expenses: [
        expense("paid-cash", 500, "paid"),
        expense("pending-cash", 200, "pending"),
        expense("due-cash", 100, "due"),
        expense("paid-upi", 70, "paid", day, null, "upi"),
        expense("void-cash", 50, "paid", day, timestamp),
        expense("next-day-cash", 400, "paid", "2026-11-26"),
        expense("previous-day-cash", 50, "paid", "2026-11-24"),
      ],
      ledger: [], reconciliations: [], closings: [], people: [],
      categories: [{ id: "chicken", name: "Chicken", color: "#EF402B", active: true }],
    };

    render(<Dashboard ctx={ctx} snapshot={dashboardSnapshot(data, day)} day={day} greeting="Good morning" />);

    const cards = screen.getAllByRole("heading", { level: 3 }).map(heading => {
      const card = heading.closest(".metric");
      return { title: heading.textContent, value: card?.querySelector("strong")?.textContent };
    });

    expect(cards).toEqual([
      { title: "Full Sales", value: money(6560) },
      { title: "Recorded Expenses", value: money(870) },
      { title: "Sales Cash Expenses", value: money(700) },
      { title: "Cash Collection", value: money(4700) },
      { title: "UPI Collection", value: money(1160) },
      { title: "Petty Cash Balance", value: money(100) },
    ]);
    expect(screen.getByText(`${money(6360)} vs previous day · Accounting gross sales ${money(5860)}`)).toBeTruthy();
  });

  it("treats missing sales and cash expenses as zero", () => {
    const data: Ledger = {
      sales: [], expenses: [], ledger: [], reconciliations: [], closings: [], people: [], categories: [],
    };

    render(<Dashboard ctx={ctx} snapshot={dashboardSnapshot(data, day)} day={day} greeting="Good morning" />);

    const fullSales = screen.getByRole("heading", { name: "Full Sales" }).closest(".metric");
    expect(fullSales?.querySelector("strong")?.textContent).toBe(money(0));
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(6);
    const salesCashExpenses = screen.getByRole("heading", { name: "Sales Cash Expenses" }).closest(".metric");
    expect(salesCashExpenses?.querySelector("strong")?.textContent).toBe(money(0));
  });

  it("shows all six labeled cards while dashboard data is loading", () => {
    render(<DashboardLoading />);

    expect(screen.getByRole("status", { name: "Loading dashboard" }).getAttribute("aria-busy")).toBe("true");
    expect(screen.getAllByRole("heading", { level: 3 }).map(heading => heading.textContent)).toEqual([
      "Full Sales", "Recorded Expenses", "Sales Cash Expenses", "Cash Collection", "UPI Collection", "Petty Cash Balance",
    ]);
  });
});
