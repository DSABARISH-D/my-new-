// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Expenses } from "@/components/modules/expenses";
import { Sales } from "@/components/modules/sales";
import type { Context, Expense, Ledger } from "@/lib/types";

const calls = vi.hoisted(() => ({ mutate: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
vi.mock("@/app/actions/business", () => ({ mutate: calls.mutate, uploadReceipt: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => calls }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
const date = "2026-11-20";
const categoryId = "457c0f55-f97c-4543-bc70-76028cdee81b";
const ctx: Context = {
  role: "staff", user: { id: "staff", email: "staff@example.test", full_name: "Staff fixture" },
  business: { id: "business", name: "Test kitchen", address: null, phone: null, gstin: null, timezone: "Asia/Kolkata" },
  preferences: { reminders_enabled: true, notifications_enabled: true },
};
const ledger: Ledger = {
  sales: [], expenses: [], ledger: [], reconciliations: [], closings: [], people: [],
  categories: [{ id: categoryId, name: "Market", color: "#64748B", active: true }],
};
const expense: Expense = {
  id: "657cb534-2b92-47c0-b2fc-440f6ab3eb96", business_date: date, recorded_by: ctx.user.id,
  created_at: date, updated_at: date, version: 1, category_id: categoryId, amount: 12.50,
  payment_method: "cash", payment_status: "pending", vendor_name: null, quantity: null, unit: null,
  notes: null, receipt_path: null, voided_at: null,
};

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Financial entry forms", () => {
  it("preserves the expense and request ID when a save needs retrying", async () => {
    calls.mutate.mockResolvedValueOnce({ ok: false, error: "Reconnect and retry." }).mockResolvedValueOnce({ ok: true });
    render(<Expenses ctx={ctx} data={ledger} date={date} editId=""/>);
    const amount = screen.getByLabelText("Amount") as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "23.45" } });
    const submit = screen.getByRole("button", { name: "Save expense" });
    fireEvent.click(submit);
    expect((await screen.findByRole("alert")).textContent).toContain("Reconnect and retry.");
    expect(amount.value).toBe("23.45");
    fireEvent.click(submit);
    expect((await screen.findByRole("status")).textContent).toBe("Expense saved.");
    const [first, retry] = calls.mutate.mock.calls;
    expect(first).toEqual(["expense", expect.objectContaining({
      amount: "23.45", business_date: date, category_id: categoryId, payment_method: "cash", payment_status: "paid",
    }), expect.any(String)]);
    expect(first).toEqual(retry);
    expect(amount.value).toBe("");
    expect(calls.refresh).toHaveBeenCalledTimes(1);
  });

  it("explains that an active category is required before an expense can be saved", () => {
    render(<Expenses ctx={ctx} data={{ ...ledger, categories: [] }} date={date} editId=""/>);

    expect((screen.getByRole("button", { name: "Save expense" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("link", { name: "add one in Settings" }).getAttribute("href")).toBe("/settings");
  });

  it("keeps a stale edit link from creating a new expense", () => {
    render(<Expenses ctx={ctx} data={ledger} date={date} editId={expense.id}/>);
    expect(screen.queryByRole("button", { name: /save expense|save changes/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to expenses" })).toBeTruthy();
  });

  it("only offers staff edit controls for expenses they recorded", () => {
    const other = { ...expense, recorded_by: "manager" };
    const data = { ...ledger, expenses: [other] };
    const { rerender } = render(<Expenses ctx={ctx} data={data} date={date} editId={expense.id}/>);
    expect(screen.queryByRole("link", { name: "Edit Market" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    rerender(<Expenses ctx={{ ...ctx, role: "manager" }} data={data} date={date} editId={expense.id}/>);
    expect(screen.getByRole("button", { name: "Save changes" })).toBeTruthy();
  });

  it("preserves the revision a sales correction was based on across a refresh", async () => {
    calls.mutate.mockResolvedValue({ ok: false, error: "Reload the changed entry." });
    const sale = { ...expense, cash_collected: 100, upi_collected: 20, opening_float: 30, sales_cash_expenses: 0 };
    const { rerender } = render(<Sales ctx={ctx} date={date} period="day" data={{ ...ledger, sales: [sale] }}/>);
    fireEvent.change(screen.getByLabelText("Cash sales"), { target: { value: "120.37" } });
    fireEvent.change(screen.getByLabelText("Sales Cash Expenses"), { target: { value: "75" } });
    rerender(<Sales ctx={ctx} date={date} period="day" data={{ ...ledger, sales: [{ ...sale, version: 2 }] }}/>);
    fireEvent.change(screen.getByLabelText("Correction reason"), { target: { value: "Counted cash again" } });
    fireEvent.click(screen.getByRole("button", { name: "Save sales" }));
    await waitFor(() => expect(calls.mutate).toHaveBeenCalledWith("sales",
      expect.objectContaining({ cash_collected: "120.37", sales_cash_expenses: "75", version: 1 }), expect.any(String)));
    expect((await screen.findByRole("alert")).textContent).toContain("Reload the changed entry.");
  });

  it("corrects the date of the existing expense and opens its updated date", async () => {
    calls.mutate.mockResolvedValue({ ok: true });
    render(<Expenses ctx={ctx} data={{ ...ledger, expenses: [expense] }} date={date} editId={expense.id}/>);
    const nextDate = "2026-11-21";
    fireEvent.change(screen.getByLabelText("Expense date"), { target: { value: nextDate } });
    fireEvent.change(screen.getByLabelText("Correction reason"), { target: { value: "Checked invoice date" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.replace).toHaveBeenCalledWith("/expenses?date="+nextDate+"&edit="+expense.id));
    expect(calls.mutate).toHaveBeenCalledWith("expense", expect.objectContaining({
      id: expense.id, version: 1, business_date: nextDate, reason: "Checked invoice date",
    }), expect.any(String));
  });

  it("uses the committed sales revision for a second save before the page refresh arrives", async () => {
    calls.mutate.mockResolvedValue({ ok: true });
    render(<Sales ctx={ctx} date={date} period="day" data={ledger}/>);
    fireEvent.change(screen.getByLabelText("Cash sales"), { target: { value: "100" } });
    fireEvent.change(screen.getByLabelText("UPI sales"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Sales Cash Expenses"), { target: { value: "15.25" } });
    fireEvent.click(screen.getByRole("button", { name: "Save sales" }));
    const reason = await screen.findByLabelText("Correction reason");
    fireEvent.change(screen.getByLabelText("Cash sales"), { target: { value: "110" } });
    fireEvent.change(reason, { target: { value: "Included final cash sale" } });
    fireEvent.click(screen.getByRole("button", { name: "Save sales" }));
    await waitFor(() => expect(calls.mutate).toHaveBeenCalledTimes(2));
    expect(calls.mutate.mock.calls[0][1]).toMatchObject({ version: 0, sales_cash_expenses: "15.25" });
    expect(calls.mutate.mock.calls[1][1]).toMatchObject({ version: 1, cash_collected: "110", sales_cash_expenses: "15.25" });
    expect(calls.refresh).toHaveBeenCalledTimes(2);
  });
});
