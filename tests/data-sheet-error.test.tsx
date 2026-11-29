// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DataSheetUnavailable } from "@/components/modules/data-sheet";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.ComponentProps<"a"> & { href: string }) =>
    <a href={href} {...props}>{children}</a>,
}));
vi.mock("server-only", () => ({}));

afterEach(cleanup);

describe("Data Sheet setup error", () => {
  it("explains the missing database query and preserves the retry URL", () => {
    render(<DataSheetUnavailable retryHref="/data-sheet?preset=custom&from=2026-11-28"/>);

    expect(screen.getByRole("heading", { name: "Data Sheet unavailable" })).toBeTruthy();
    expect(screen.getByText(/20261124054356_transaction_page\.sql/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Retry Data Sheet" }).getAttribute("href"))
      .toBe("/data-sheet?preset=custom&from=2026-11-28");
  });
});
