# ADR-018: A bolder visual language on the same tokens

- **Status:** Accepted, 2026-12-08 (founder, with the M14 plan and every recommendation in it). Amends ADR-017 point 4 and the token values M13 set; ADR-017's structure stands.

## Context

ADR-017 gave the three front ends one set of tokens and a deliberately quiet look: ink primary actions, the company's colour on the top bar, borders with no shadows, two weights, six type sizes, corners of 6 and 10 px, and a tenant tab bar of labels only.

The founder used the result and rejected it: "very basic and boring" (2026-12-08). A mock-up in a bolder direction was approved the same day. The complaint is fair on the evidence: every card carries the same weight, so no screen has a lead; figures are sentences; the tenant app has nothing that says "this is what you owe" at a glance.

What ADR-017 got right is untouched by that: one token package, each app reading it in its own technology, parity and contrast tested, shadcn in the web app only. The new look is a change of values and of four rules, not of structure.

## Decision

1. **The structure of ADR-017 stays.** `packages/tokens` remains the one source. Web, links and tenant read it as before, and the parity tests hold them to it.
2. **Primary actions are evergreen, not ink,** the same in every company. Gold marks the single action on a hero. This replaces the first half of ADR-017 point 4.
3. **A company's colour marks identity in two places:** the company block at the top of the sidebar (the top bar on a phone), filled with that colour and with its text colour computed; and the current menu entry's marker. Heroes, buttons and charts never take a company's colour. This replaces the second half of ADR-017 point 4. AD-01 is met as before: logo, name, sender name and colour on every page.
4. **Depth is allowed in three places:** the content sheet, a hero, and the current menu entry. Cards inside the sheet keep a hairline border and no shadow. This replaces M13's "borders, not shadows, except on overlays".
5. **New and changed tokens:** a tinted page background; `hero` and `highlight` colours with their text colours; a four-step ageing ramp; four avatar tints; corners of 10, 16 and 20 px; two more type steps (36 and 48 px) for hero figures; two shadows. Weights stay at 400 and 600. Every colour has a light and a dark value.
6. **Codes are set in monospace:** unit codes, receipt and invoice numbers, payment references. Geist Mono, self-hosted, in the web app; the device's own monospace in the tenant app and on the no-login pages.
7. **The tenant app may draw icons,** from paths with `react-native-svg`, with no icon font, while its web build stays under 1 MB. This replaces "labels only", which was decided by that same budget.
8. **Contrast is still tested, not assumed** (ADR-017 point 5). Every new pair joins the tested list at 4.5 to 1; a mock-up value that fails is changed.
9. **Light mode still ships first** in `web` and `tenant`; `links` still follows the phone (ADR-017 point 6, unchanged).

## Consequences

- Every web page changes its look when the tokens and primitives change, before any page is edited. That is the point of the seam, and it is also the risk: the M14 plan opens every page afterwards.
- Three assertions in `packages/tokens/src/tokens.test.ts` pin the old corner and type values. They change with this decision, with the founder's approval, and check the same things.
- `apps/tenant` gains one dependency, `react-native-svg`. `apps/web` gains a second self-hosted font file. `apps/links` gains nothing.
- A figure shown large invites figures that look good and are not in the API. The rule in `CLAUDE.md` section 4 holds: a figure a person sees comes from the ledger through the API. A panel that needs a new figure waits for the API to supply it (M14 plan, section 4.6).
- Green now means both "primary action" and, in its soft form, "paid". They are kept apart by fill (solid against soft) and always carry words.

## Alternatives considered

- **Keep ink and add colour only in heroes.** Smaller change, but the founder's complaint was the monochrome itself, and an ink button on an evergreen hero reads as disabled.
- **Let the company's colour drive heroes and buttons.** Stronger branding, but a yellow or lime company would get unreadable heroes, and the same action would look different in every company. ADR-017 rejected this for buttons and the reasoning still holds.
- **Drop the brand-coloured surface altogether and keep only a logo tile.** Closest to the mock-up as drawn. It weakens AD-01 and would need a change to a passed test (`branding.spec.ts`) for no gain.
- **An icon font or `@expo/vector-icons` in the tenant app.** One import, but a font file of several hundred kilobytes on 3G for a dozen icons.
- **A chart library for the new bars.** Not needed: the bars are flex boxes, as `bars.tsx` already is.
