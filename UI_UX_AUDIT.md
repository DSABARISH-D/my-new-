# UI/UX & Accessibility Audit — Sabarish Fast Food

**Date:** 2026-11-29  
**Standard:** WCAG 2.2 AA & Responsive Viewport Matrix (320px–1920px)

## 1. Responsive & Layout Findings

| Viewport | Page Tested | Result | Details |
|---|---|---|---|
| 320×720 (Small Android) | `/login` | **FIXED → PASS** | Initially had 14px horizontal overflow (`scrollWidth: 334px`). Root cause: `.auth-form-column` and `.login-form` lacked `grid-template-columns: minmax(0, 1fr)` / `min-width: 0`. Fixed in `src/app/globals.css` and verified `scrollWidth === 320px`. |
| 375×812 (Standard Android) | `/login` | **PASS** | Zero horizontal overflow; form inputs and CTA cleanly aligned. |
| 390×844 (Modern Android) | `/login` | **PASS** | Zero horizontal overflow. |
| 430×932 (Large Mobile) | `/login` | **PASS** | Zero horizontal overflow. |
| 768×1024 (Tablet) | `/login` | **PASS** | Split 2-column grid renders cleanly. |
| 1024×768 (Laptop) | `/login` | **PASS** | Zero overflow. |
| 1440×900 (Desktop) | `/login` | **PASS** | Hero image (`/images/wok.webp`, 705×882) and form balanced. |
| 1920×1080 (Large Desktop) | `/login` | **PASS** | Centered within `max-width: 1680px`. |

## 2. UX & Usability Improvements Made

1. **Previous-Day Date Selection on Sales & Expenses (`src/components/modules/shared.tsx`)**:
   - **Issue:** `DatePicker` required users to click a small `Apply` button after changing `<input type="date">`. Users who changed the date to a previous day (e.g., `2026-11-26`) and immediately clicked `Save sales` or `Save expense` without clicking `Apply` would save under today's date instead.
   - **Fix:** Added `onChange` handler to `DatePicker` to automatically call `e.currentTarget.form?.requestSubmit()` when a valid `YYYY-MM-DD` date is entered, matching Dashboard's immediate date-navigation behavior while keeping `Apply` as a fallback.

## 3. Accessibility Review (WCAG 2.2 AA)

- **Labels & Semantics:** Email and Password inputs on `/login` have explicit labels (`<label>` wrapping and `htmlFor="login-password"`). Password visibility button has dynamic `aria-label` (`Show password` / `Hide password`).
- **Focus Indicators:** Global `:focus-visible` outline (`3px solid #453cca`, `outline-offset: 3px`) is defined in `src/app/globals.css`.
- **Touch Targets:** Mobile media query (`@media (max-width: 850px)`) enforces `min-height: 44px; min-width: 44px` on `.mobile-menu`, `.mobile-close`, `.icon-button`, `.bell`, `.reveal`, `.user-link`, `.mod-btn`, `.mod-icon`, `.mod-field input`, and `.mod-field select`.
- **Reduced Motion:** `@media (prefers-reduced-motion: reduce)` disables animations and transitions.
- **Note on Authenticated Pages:** Dashboard, Sales, Expenses, Data Sheet, Reports, Staff, and Settings UIs were reviewed in source (`src/components/modules/*.tsx`, `src/styles/modules.css`), but live authenticated visual inspection is **BLOCKED** pending an isolated Supabase test environment.
