# ADR-020: Motion and depth in the web app

- **Status:** Accepted, 2026-12-09, with the M16 plan (`docs/plans/M16.md`, decision 6). It amends ADR-018 point 4 for `apps/web`, and ADR-019 point 8's "Neither moves yet" for the web app only. `apps/links` stays still. It is built in M16 part c.

## Context

ADR-019 let the tenant app move and gave it a fourth place for depth. It put the durations and curves in `packages/tokens` "so the web app and the no-login pages can use the same ones later", and said neither moves yet.

The founder has now asked for the same on the landlord website: "3d animation and, website animation to make the system's UI and UX friendly and attractive" (2026-12-09).

The web app is a different place from the tenant app, in four ways that shape the answer.

1. **It is a working tool.** A manager opens Payments forty times a day. Motion that charms on a first visit is in the way by the fortieth. The tenant app's Home is opened a few times a month.
2. **It shows many figures at once.** Home alone carries about thirty amounts, rates and counts. `CLAUDE.md` section 4 and ADR-019 point 2 hold here with more force: a figure that appears to change is wrong for that moment.
3. **It is CSS, not React Native.** The browser already animates transforms and opacity off the main thread, honours `prefers-reduced-motion`, and (React 19.3 with Next.js 16.4, both already in the app) can carry an element from one page to the next with view transitions. Nothing needs a library.
4. **It has no weight budget of its own yet.** The 1 MB budgets and Lighthouse runs cover the no-login pages and the tenant web build. The PRD's "key screens load in under 3 seconds on a 3G connection" applies to the web app too, and a 3D library would be the largest thing in it.

The web app already moves a little: overlays open and close with `tw-animate-css`, the menu's chevrons turn, and hover colours ease. Those stay, and come under the same rules.

## Decision

1. **Motion is allowed in the web app, for four things:** arriving (a page's lead card, once), answering the pointer or a touch, showing where you are (the menu's marker, a step in set-up), and showing progress in set-up. Nothing else moves.
2. **Only `transform` and `opacity` animate.** Never a size, a position in the layout, a colour of text, or anything that makes the page reflow. So no animation can add to layout shift. (Opacity is allowed here, unlike the tenant app, whose theme test forbids it for its own reasons. Colour easing on hover, which the app already has, is not an arrival and stays.)
3. **Motion never touches a figure and never carries meaning alone** (ADR-019 point 2, unchanged). An amount, a rate, a count, a date, a code and a reference appear whole, in the first frame they are on the screen. No count-up. A bar may grow to its length; the number beside it does not move. Every state motion shows is also there at rest, in words or in fill.
4. **`prefers-reduced-motion: reduce` turns all of it off,** and everything is drawn in its final place at once. One rule in the stylesheet does this for every motion utility the app defines, and one hook (`lib/motion.ts`) answers the few places that ask in script. A test holds both.
5. **"3D" is depth by CSS perspective:** a card tilts into place, a tile leans under the pointer, a button sinks when pressed, and one building is drawn in three faces and gains a floor as set-up goes on. No WebGL, no 3D engine, no Lottie or Rive files, no animation library.
6. **Depth has two more places in the web app,** beside ADR-018's three (the content sheet, a hero, the current menu entry): a card that is itself a link, while the pointer is on it or it has focus; and the set-up panel's building. Every other card keeps its hairline and no shadow.
7. **Gold does not gain a place.** It stays the one action on a hero (ADR-018 point 2). The tenant dock's gold disc (ADR-019 point 7) has no counterpart here.
8. **Durations and curves come from the tokens** (`packages/tokens`, `motion`): 150, 300 and 500 ms, the `settle` and `overshoot` curves, an 80 ms stagger, and nothing longer than 800 ms. The web stylesheet declares them as custom properties, and the parity test holds them to the package.
9. **Nothing loops,** except a control that is waiting (a spinner on a busy button, a loading placeholder), which says so in words as well.
10. **An arrival plays once per sign-in,** not on every visit to the page: Home's lead card the first time Home shows in a browser session, a set-up step when it becomes the current step. Coming back to a page shows it at rest.
11. **Moving between pages uses the browser's view transitions,** through React's `<ViewTransition>`: the content cross-fades in 150 ms and the menu's marker travels to the new entry. A browser without view transitions changes page as it does today. This is the only motion that runs on every navigation, which is why it is the shortest.
12. **The no-login pages do not move.** Their budget, their strict CSP and their readers on 3G are the reasons ADR-017 gave them plain CSS. That is not revisited here.

## Consequences

- One stylesheet block and one small module decide whether anything may move. Pages use the utilities; none writes its own `@keyframes` or `transition` for an arrival. A unit test reads the web app's source and fails on an arrival or press animation that changes a property other than `transform` and `opacity`, and on `@keyframes` outside the shared block.
- `apps/web` gains no dependency. `packages/tokens` gains nothing: `motion` is M15's. The web stylesheet gains the motion custom properties.
- This ADR needs M15's tokens, so M16's branch starts from `m15-tenant-home-motion` (pull request #32) and merges after it.
- A link card that lifts under the pointer changes its shadow, which paints. It is small, it is one card at a time, and it is off under reduced motion. It is the one exception to "transforms and opacity only", so it is written here rather than found later.
- View transitions take a snapshot of the page. A very long table costs more to snapshot. The cross-fade is limited to the content sheet, and the plan measures the longest list before it is kept.
- The existing overlay animations (`tw-animate-css`) are kept and retimed to the tokens.
- How this feels in the browser of a five-year-old Android phone is not something a Mac can show. It needs trying on one.

## Alternatives considered

- **A 3D library (three.js, React Three Fiber, Spline).** Real 3D scenes. Several hundred kilobytes of script before a single scene, a canvas a screen reader cannot read, a battery cost on a phone, and nothing in a rent ledger that needs a scene. ADR-019 rejected the same for the tenant app.
- **An animation library (Motion, GSAP).** Easier springs and exit animations. CSS, `@starting-style` and view transitions now cover every case in the plan; a library is easy to add later if a gesture needs one.
- **Count-ups on the dashboard's figures.** The most common dashboard flourish. Rejected by point 3.
- **Animating every card on every page.** More "alive" on a first look. It is the fortieth visit that decides (context 1), so arrivals are for a page's lead card and once per sign-in.
- **A background that moves (gradients, particles, parallax).** Decoration that loops, costs battery and competes with figures. Point 9.
- **Leaving the web app still.** The cheapest and the safest for figures. The founder asked for the opposite, and the rules above are what make the request safe.
