# ADR-021: A public marketing site, with one live 3D scene

- **Status:** Accepted, 2026-12-15, by the founder (the hybrid approach: a live scene on capable devices, rendered stills everywhere else). Written with the M17 plan (`docs/plans/M17.md`, decisions 1 and 3). Adds `apps/marketing` to the layout in ADR-001 and `CLAUDE.md` section 3. Does not change ADR-020 for `apps/web` or `apps/links`. Amended 2026-12-16 by the founder: one JavaScript text animation (decision 5).

## Context

The founder asked for "the best, most professional marketing website for this product, with 3d illustrations and page and component animations" (2026-12-15).

ADR-020 rejected a 3D engine for the web app: a working tool opened forty times a day, full of figures, where a few hundred kilobytes of WebGL buy nothing. A marketing site differs on each of those points. It is seen once or twice, its job is to be remembered, and it shows no ledger figures.

It shares one constraint with the rest of the product, and that one decides the design: its readers are mostly Ghanaian landlords on phones and mobile data (PRD section 4: "key screens load in under 3 seconds on a 3G connection"). A site that is beautiful on a MacBook and blank for ten seconds on a Tecno phone has failed.

## Decision

1. **A new app, `apps/marketing`:** Next.js, statically exported, no server, no cookies, no API calls, no personal data. It reads `packages/tokens` like the other front ends.
2. **One live 3D scene, the home page hero,** in three.js through React Three Fiber, in a chunk loaded after first paint, and only when the device passes a gate: WebGL 2, no Save-Data, not a 2G or 3G connection, at least 4 GB memory where reported, and not "reduce motion". A scene that errors or misses its frame budget replaces itself with its still.
3. **Every other 3D illustration is a still,** rendered from the same scene code at build time into AVIF and WebP and committed. Every visitor sees 3D; only capable devices see it move.
4. **Scenes are built from geometry in code,** not downloaded models, unless a model is needed; then glTF with Draco, under 300 KB.
5. **Page and component motion is CSS:** scroll-driven fades, view transitions and a press that sinks. Nothing tilts or moves under the pointer, in the page or in the 3D scene (the design review of 2026-12-15 removed both). No animation library. Durations and curves from `packages/tokens`.
   - *Amended 2026-12-16, by the founder:* one exception. The home page's hero title gathers once from particles, word by word on canvases, then cross-fades into ordinary text, and the canvases are removed. The component is React Bits' ParticleText, copied into `apps/marketing/components` (no package, no dependency) and run through `components/particle-words.tsx`. That wrapper keeps the rule's intent: it plays once in the motion limit from `packages/tokens` (800 ms), nothing moves under the pointer, it never loops, the words keep their place so nothing shifts, and the server HTML and reduced motion get plain text with no canvas (decision 6). Any further JavaScript motion needs its own amendment.
6. **`prefers-reduced-motion: reduce` turns all motion off** and keeps the stills. The canvas is hidden from assistive technology; the still carries the description.
7. **Budgets are enforced in CI** (M17 plan, section 5.5), with Lighthouse on mobile.

## Consequences

- Three new dependencies (`three`, `@react-three/fiber`, `@react-three/drei`), used by one app and one chunk.
- The particle words (amended decision 5) are vendored code, 5.4 KB gzipped, in a chunk loaded after first paint and only without reduced motion. Re-running `shadcn add` for it would overwrite the fixes it needed for this repo's strict TypeScript and lint rules (M17 plan, section 14).
- Stills must be re-rendered when a scene changes; a script does it, and the e2e test checks every illustration has one.
- The site is a new public surface. It holds nothing, so its risk is reputational (what it claims), not data. The claims rules in the M17 plan, section 4, and a test enforce that.

## Alternatives considered

- **Live WebGL in every section.** The most striking; several megabytes and a hot phone for the audience that matters most.
- **CSS-only depth, as in ADR-020.** The lightest; it does not give the 3D illustration the founder asked for.
- **Spline or a hosted 3D embed.** Quick to design; a third-party runtime and origin, weight outside our control, and a dependency on another account.
- **A site builder (Framer, Webflow).** Copy edits without a developer; the brand drifts from the product's tokens, and claims escape review.
