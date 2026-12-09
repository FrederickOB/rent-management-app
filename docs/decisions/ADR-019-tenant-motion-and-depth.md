# ADR-019: Motion and depth in the tenant app

- **Status:** Accepted, 2026-12-09 (founder, with the M15 plan and every recommendation in it: "Approve all"). Amended the same day: after seeing both tab bars, the founder chose the evergreen dock with the gold disc ("For the tab bar I like option B"), which changes points 5 and 7. Amends ADR-018 point 4 for the tenant app, M14 decision 2 (gold) for the tab bar, and M14 plan 4.7's "the only motion is the existing chevron and overlay transitions".

## Context

M14 gave the tenant app one strong thing, the evergreen rent card. The founder then asked for more: Home "much, much nicer with more style and visuals and colours", a bottom bar with "some style and flair", and "3d animations and things to boost the visual appeal" (2026-12-09). A mock-up was approved the same day.

Three recorded lines stood in the way. M14 allowed no motion beyond what the platform already does. ADR-018 point 4 allows depth in three places, and a raised tab bar is a fourth. The tenant theme says only a hero has depth.

Two things about this product limit how far to go. Its tenants are on phones of every age, often on 3G, and the web build has 1 MB for its first load. And it shows people what they owe: a figure that appears to change, even for a moment, is a figure that is wrong for that moment.

## Decision

1. **Motion is allowed in the tenant app,** for three things: arriving, answering a touch, and showing which tab is chosen. Transforms only, on the native thread: nothing fades, because the app's theme test has allowed no `opacity` in a style since M13 and that test stays as it is (the plan had said "transforms and opacity"; M15 report, deviation 2). Nothing loops, and nothing runs longer than 800 ms.
2. **Motion never carries meaning alone and never touches a figure.** Every state it shows is also shown at rest, in words or in fill. An amount, a date and a reference appear whole.
3. **"Reduce motion" turns all of it off:** the phone's setting on iOS and Android, `prefers-reduced-motion` on the web. Everything is then drawn in its final place at once.
4. **"3D" is depth by perspective:** things tilt, flip, lift and sink, and a picture may be drawn in three faces. No 3D engine, and no animation files to download.
5. **Depth has a fourth place in this app: the tab bar,** an evergreen dock on the screen's bottom edge, over the page. It has a hero's colour and the shadow the tokens already have. Cards other than a hero keep a hairline and no shadow.
6. **A hero may carry a gradient and a drawing,** both decoration, hidden from screen readers. The hero's flat colour stays underneath, and each of its text colours is tested against the gradient's lightest point (`heroGlow`). Gold text is not, and stays off a gradient.
7. **Gold has two places, and no third:** the one action on a hero, where ADR-018 put it, and the disc the chosen tab stands on (the founder's choice of 2026-12-09). On the dock, gold says "you are here"; on a hero it says "do this". The disc is decoration: the tab's selected state, its heavier drawing, its heavier and whiter name and its lift say the same thing without colour. The action's new lower edge is its own colour (`highlightEdge`).
8. **Durations and curves are tokens** (`packages/tokens`, `motion`), so the web app and the no-login pages can use the same ones later. Neither moves yet.
9. **React Native's own `Animated` runs it.** No animation library is added.

## Consequences

- One module in the tenant app decides whether anything may move (`src/motion.ts`). Screens ask it; none starts an animation itself. A test holds Reduce motion.
- The tokens gain `motion`, `heroGlow` and `highlightEdge`. The two colours are colour tokens like any other, so the web stylesheet declares them and the no-login stylesheet, which is built from the tokens, carries them too: four short lines each, used by neither yet.
- Two passed assertions change, with the founder's approval, both in one test of `m14-tabs.test.tsx`: it held the chosen tab's pill to mint, and now holds the gold disc to the chosen tab; it held the tabs' names to the page's dark and grey, and now holds them to a hero's white and mint.
- A screen can now show gold twice: the disc, always, and Pay when rent is due. `m14-look.test.tsx` still holds Home's own content to one gold thing, on a hero.
- A hero that scrolls under the dock is the dock's own colour; the dock's shadow and corner are what separate them.
- Page content now scrolls under the tab bar, so every tab screen pads its end by the bar's height.
- How smooth this is on an old Android phone cannot be shown on an emulator. It needs trying on one.

## Alternatives considered

- **`react-native-reanimated`.** Smoother for gestures, and the usual choice. Nothing here follows a finger; it is larger on the web and needs native rebuilds. Easy to add later.
- **A 3D engine (`expo-gl` with a scene library), or Lottie or Rive artwork.** Real 3D and richer pictures, at megabytes against a 1 MB budget, a download on 3G, and more than a low-end phone should be asked for by a rent app.
- **A count-up on the amount due.** The most common flourish in money apps. Rejected by point 2.
- **A white bar floating above the page's edge, with an evergreen pill that slides to the chosen tab** (the mock-up's option A). Recommended in the plan because it kept gold on heroes only, approved, built, and then set aside when the founder preferred the dock.
