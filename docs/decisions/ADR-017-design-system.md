# ADR-017: One design system: shared tokens, shadcn in the web app

- **Status:** Accepted, 2026-12-01 (founder, with the M13 plan and every recommendation in it). Amends ADR-001's repository layout with one package.

## Context

The product has three front ends on three styling technologies:

- `apps/web` (Next.js, Tailwind 4): 100 pages built from six hand-written primitives, each with its own colour choices.
- `apps/links` (Next.js, no Tailwind): one small stylesheet inlined with the request's nonce, under a strict CSP and a 1 MB budget on 3G.
- `apps/tenant` (Expo, React Native): its own primitives with a hard-coded palette.

Nothing ties their colours, type or spacing together, so the same status is three different greens. The founder asked for a redesign of the whole product on shadcn, borrowing from Uber's Base, Shopify's Polaris and Apple's Human Interface Guidelines (M13).

shadcn fits only one of the three. Its components are React DOM on Tailwind, with Radix primitives underneath. They do not run on React Native. On the no-login pages they would add JavaScript the budget has no room for, and Radix sets inline styles, which that CSP blocks.

## Decision

1. **One set of design tokens, in a new package, `packages/tokens`.** Plain data and pure functions: colours in a light and a dark mode, the type scale, spacing, corners and the least touch target. No dependencies. The token names follow shadcn's convention (`background`, `primary`, `muted-foreground`, …), with this product's status colours and brand pair added.
2. **Each app reads the tokens in its own technology:**
    - `apps/web`: CSS custom properties in its stylesheet, which Tailwind and shadcn's components read.
    - `apps/links`: the same custom properties in its inlined stylesheet. Plain CSS, no component library.
    - `apps/tenant`: the TypeScript values, through its own primitives in React Native's `StyleSheet`. No NativeWind and no shadcn port.

    A test in each app fails when its values differ from the package's.
3. **shadcn in `apps/web` only,** on Radix. Its components are copied into `apps/web/components/ui`, so the repository owns them. Form controls stay native elements with shadcn's styling; Radix is used for overlays and composite widgets (dialog, menu, popover, tooltip, sheet, tabs, command palette, sidebar).
4. **Ink for primary actions; the company's brand colour for identity** (AD-01): the top bar, the logo tile and the current menu item. The brand pair stays a run-time value set from the company profile, with its text colour computed.
5. **Contrast is tested, not assumed.** Every text and fill pair in both modes meets WCAG 2.2 AA (4.5 to 1), and a field's edge and the focus ring meet 3 to 1. The tests live with the tokens.
6. **Light mode ships first** in `web` and `tenant`. The tokens carry dark values from the start, so dark mode is a later switch. `links` keeps following the phone's setting.

## Consequences

- A colour, size or spacing value is changed in one place and reaches all three apps. The parity tests stop a local override from creeping back.
- `apps/web` gains dependencies (`radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `cmdk`, `tw-animate-css`; M13 plan section 7). `links` and `tenant` gain none.
- The tenant app and the no-login pages match the web app through tokens and layout rules, not through shared components. A component that exists in all three is written three times. That is the cost of keeping the tenant bundle and the links pages inside their budgets.
- The field edge is darker than shadcn's default, because the default does not reach 3 to 1 on a white card.
- Documents and PDFs (leases, notices, receipts, statements) are not part of the design system. They are legal records with their own templates (ADR-006).

## Alternatives considered

- **A shared component package for all three apps.** Not possible across React DOM and React Native without a cross-platform toolkit, which would replace Tailwind in the web app and add build tooling to Expo.
- **NativeWind with a shadcn port in the tenant app.** One look from one set of class names, but a new compiler step in the Expo and Jest set-up and a risk to the 1 MB web budget, for a 12-screen app.
- **shadcn on the no-login pages.** Rejected for the budget and the CSP, above.
- **Three copies of the values, kept in step by review.** No new package, and the drift this ADR exists to end.
