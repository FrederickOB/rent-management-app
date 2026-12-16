# ADR-021: A public marketing site, with live 3D illustrations

- **Status:** Accepted, 2026-12-15, by the founder (the hybrid approach: a live scene on capable devices, rendered stills everywhere else). Written with the M17 plan (`docs/plans/M17.md`, decisions 1 and 3). Adds `apps/marketing` to the layout in ADR-001 and `CLAUDE.md` section 3. Does not change ADR-020 for `apps/web` or `apps/links`. Amended 2026-12-16 by the founder: one JavaScript text animation (decision 5). Amended again 2026-12-16 by the founder: every illustration live, moving and answering the pointer, the scroll and touch, through one shared canvas (decisions 2, 3, 5 and 6; M17 plan section 15).

## Context

The founder asked for "the best, most professional marketing website for this product, with 3d illustrations and page and component animations" (2026-12-15).

ADR-020 rejected a 3D engine for the web app: a working tool opened forty times a day, full of figures, where a few hundred kilobytes of WebGL buy nothing. A marketing site differs on each of those points. It is seen once or twice, its job is to be remembered, and it shows no ledger figures.

It shares one constraint with the rest of the product, and that one decides the design: its readers are mostly Ghanaian landlords on phones and mobile data (PRD section 4: "key screens load in under 3 seconds on a 3G connection"). A site that is beautiful on a MacBook and blank for ten seconds on a Tecno phone has failed.

## Decision

1. **A new app, `apps/marketing`:** Next.js, statically exported, no server, no cookies, no API calls, no personal data. It reads `packages/tokens` like the other front ends.
2. **One live 3D scene, the home page hero,** in three.js through React Three Fiber, in a chunk loaded after first paint, and only when the device passes a gate: WebGL 2, no Save-Data, not a 2G or 3G connection, at least 4 GB memory where reported, and not "reduce motion". A scene that errors or misses its frame budget replaces itself with its still.
   - *Amended 2026-12-16, by the founder:* the gate and the fall-back to the still now apply to every illustration, all drawn through one shared canvas (point 3).
3. **Every other 3D illustration is a still,** rendered from the same scene code at build time into AVIF and WebP and committed. Every visitor sees 3D; only capable devices see it move.
   - *Amended 2026-12-16, by the founder (M17 plan section 15):* every illustration, not only the hero, comes alive on a device that passes the gate in point 2. The stills stay: they are still committed, painted first, read by screen readers, and shown to every device that fails the gate. The live scenes share **one canvas**, fixed over the page, which draws each scene into its illustration's box (drei's `View`): one WebGL context and one 3D chunk, whatever the number of scenes. To keep a phone cool, only scenes on or near the screen are drawn; with none, or with the tab hidden, nothing is drawn at all; phones and tablets draw at most 30 frames a second, at a lower pixel ratio, without antialiasing and with smaller shadow maps; floor shadows are drawn once. The frame-budget check of point 2 runs for the whole visit, not only the first two seconds: fewer than 24 frames a second over any two seconds on screen puts every still back for the rest of the visit.
4. **Scenes are built from geometry in code,** not downloaded models, unless a model is needed; then glTF with Draco, under 300 KB.
5. **Page and component motion is CSS:** scroll-driven fades, view transitions and a press that sinks. Nothing tilts or moves under the pointer, in the page or in the 3D scene (the design review of 2026-12-15 removed both). No animation library. Durations and curves from `packages/tokens`.
   - *Amended 2026-12-16, by the founder:* one exception. The home page's hero title gathers once from particles, word by word on canvases, then cross-fades into ordinary text, and the canvases are removed. The component is React Bits' ParticleText, copied into `apps/marketing/components` (no package, no dependency) and run through `components/particle-words.tsx`. That wrapper keeps the rule's intent: it plays once in the motion limit from `packages/tokens` (800 ms), nothing moves under the pointer, it never loops, the words keep their place so nothing shifts, and the server HTML and reduced motion get plain text with no canvas (decision 6). Any further JavaScript motion needs its own amendment.
   - *Amended again 2026-12-16, by the founder (M17 plan section 15), for the 3D scenes only:* a live scene moves on its own while it is on screen, in small loops that never end (rent arriving month after month in the hero, notes drifting, coins spinning and rolling, keys turning); it turns a few degrees toward the pointer, or toward a tap; a sideways drag, by mouse or finger, turns it up to about 50 degrees, and it springs back on release; and it swings slightly and draws closer as the page scrolls it past. The camera moves; the scene's composition does not. An upward or downward swipe on a scene still scrolls the page. The page itself is unchanged: cards and sections still do not tilt under the pointer.
6. **`prefers-reduced-motion: reduce` turns all motion off** and keeps the stills. The canvas is hidden from assistive technology; the still carries the description. *(2026-12-16)* Turning "reduce motion" on during a visit removes the canvas at once.
7. **Budgets are enforced in CI** (M17 plan, section 5.5), with Lighthouse on mobile.

## Consequences

- Three new dependencies (`three`, `@react-three/fiber`, `@react-three/drei`), used by one app and one chunk.
- *(Amended 2026-12-16.)* Every scene live costs a capable device more GPU time and battery than one hero. Measured (M17 plan section 15): the 3D chunk grows by 4.8 KB to 249.3 KB gzipped, within its 300 KB budget; first-load JavaScript grows by 4.3 KB, for the small client part each illustration needs. The cost on a real mid-range Android phone, its heat in particular, is still to be measured in the part c phone run. If it runs hot, the first lever is to draw fewer scenes at once on phones, before giving up any scene.
- The particle words (amended decision 5) are vendored code, 5.4 KB gzipped, in a chunk loaded after first paint and only without reduced motion. Re-running `shadcn add` for it would overwrite the fixes it needed for this repo's strict TypeScript and lint rules (M17 plan, section 14).
- Stills must be re-rendered when a scene changes; a script does it, and the e2e test checks every illustration has one.
- The site is a new public surface. It holds nothing, so its risk is reputational (what it claims), not data. The claims rules in the M17 plan, section 4, and a test enforce that.

## Alternatives considered

- **Live WebGL in every section.** The most striking; several megabytes and a hot phone for the audience that matters most.
- **CSS-only depth, as in ADR-020.** The lightest; it does not give the 3D illustration the founder asked for.
- **Spline or a hosted 3D embed.** Quick to design; a third-party runtime and origin, weight outside our control, and a dependency on another account.
- **A site builder (Framer, Webflow).** Copy edits without a developer; the brand drifts from the product's tokens, and claims escape review.
