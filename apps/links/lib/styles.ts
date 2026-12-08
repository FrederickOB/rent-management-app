import * as tokens from '@rent/tokens';

/**
 * The colour variables of one mode, as `packages/tokens` writes them (ADR-017), less the brand
 * pair: the links API sends no company colours, and the platform's own colours are not the
 * landlord's. `tokens-parity.test.ts` holds the stylesheet to these.
 */
export function linksColourVariables(
  mode: tokens.Mode,
): readonly (readonly [name: string, value: string])[] {
  const brand = new Set(tokens.BRAND_TOKENS.map(tokens.cssName));
  return tokens.cssColourVariables(mode).filter(([name]) => !brand.has(name));
}

/** A size from the tokens' pixel scale, in rem, so the phone's own text size still applies. */
const rem = (px: number) => `${px / 16}rem`;
const { type, weight, font, shadow } = tokens;
const target = rem(tokens.MIN_TOUCH_TARGET);

/**
 * The whole stylesheet (M13 plan 4.6). The root layout inlines it with the request's nonce, which
 * saves the round trip a linked file would cost on 3G. System fonts only and no images, so nothing
 * else downloads. The colours follow the phone's light or dark setting, as they always have.
 *
 * Every text colour sits on the fill it is paired with in `packages/tokens` (TEXT_PAIRS, held to
 * 4.5 to 1 there): nothing uses opacity or a tint of its own. Body text stays at 17 px, Apple's
 * body size, which the page-weight spec checks; the other sizes come from the tokens' scale.
 *
 * M14 (ADR-018): the figure a page is about stands on a hero, the one place here with depth; its
 * shadow is the tokens' value written into the rule, not a variable. The one action a page exists
 * for, paying, is gold. Drawings are inline SVG with attributes only: the CSP allows no inline
 * style, and nothing here asks for an image.
 */
export const baseStyles = `
:root {
color-scheme: light dark;
${tokens.cssDeclarations([...linksColourVariables('light'), ...tokens.cssRadiusVariables()], '')}
}
@media (prefers-color-scheme: dark) {
:root {
${tokens.cssDeclarations(linksColourVariables('dark'), '')}
}
}
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body { margin: 0; background: var(--background); color: var(--foreground); font: ${weight.regular} 1.0625rem/1.5 ${font.system}; }
main { max-width: 36rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; overflow-wrap: break-word; }
h1, h2, h3, strong, b, label, legend { font-weight: ${weight.semibold}; }
h1 { font-size: ${rem(type.title.size)}; line-height: ${rem(type.title.lineHeight)}; letter-spacing: -0.02em; margin: 0 0 1rem; }
h1[tabindex="-1"]:focus { outline: none; }
h2 { font-size: ${rem(type.heading.size)}; line-height: ${rem(type.heading.lineHeight)}; margin: 2rem 0 0.75rem; }
h3 { font-size: 1.0625rem; margin: 1.5rem 0 0.5rem; }
p { margin: 0 0 1rem; }
a { color: inherit; text-decoration: underline; text-underline-offset: 0.15em; }
a:hover { text-decoration-thickness: 2px; }
:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
.small, .muted { font-size: ${rem(type.body.size)}; line-height: ${rem(type.body.lineHeight)}; color: var(--muted-foreground); }
.hint { margin-top: -0.5rem; }
.instructions { white-space: pre-line; }
.mono { font-family: ${font.mono}; }
.hash { font-family: ${font.mono}; font-size: ${rem(type.caption.size)}; line-height: ${rem(type.caption.lineHeight)}; word-break: break-all; }
.amount, dd, td, .code, #amount { font-variant-numeric: tabular-nums; }
.panel { margin: 0 0 1.25rem; padding: 1rem; background: var(--card); color: var(--card-foreground); border: 1px solid var(--border); border-radius: var(--radius-card); }
.panel > :first-child { margin-top: 0; }
.panel > :last-child { margin-bottom: 0; }
.panel ul { margin: 0; padding-left: 1.25rem; }
.panel li + li { margin-top: 0.5rem; }
.notice { background: var(--info-soft); color: var(--info-soft-foreground); border-color: var(--info-soft); border-left: 4px solid var(--info); }
.problem { background: var(--destructive-soft); color: var(--destructive-soft-foreground); border-color: var(--destructive-soft); border-left: 4px solid var(--destructive); }
.done { background: var(--success-soft); color: var(--success-soft-foreground); border-color: var(--success-soft); border-left: 4px solid var(--success); }
.notice .small, .problem .small, .done .small { color: inherit; }
.contact { margin-top: 2rem; }
h2.label { font-size: ${rem(type.body.size)}; line-height: ${rem(type.body.lineHeight)}; color: var(--muted-foreground); margin: 0 0 0.25rem; }
.amount { font-size: ${rem(type.display.size)}; line-height: ${rem(type.display.lineHeight)}; font-weight: ${weight.semibold}; margin: 0 0 0.5rem; }
dl.facts { margin: 0 0 1.25rem; padding: 0 1rem; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-card); }
dl.facts div { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 0.75rem; padding: 0.75rem 0; }
dl.facts div + div { border-top: 1px solid var(--border); }
dl.facts dt { color: var(--muted-foreground); }
dl.facts dd { margin: 0 0 0 auto; text-align: right; font-weight: ${weight.semibold}; }
.panel dl.facts { margin: 1rem 0 0; padding: 0; background: none; border: 0; border-top: 1px solid var(--border); border-radius: 0; }
.hero { margin: 0 0 1.25rem; padding: 1.25rem; color: var(--hero-foreground); background: var(--hero); border-radius: var(--radius-sheet); box-shadow: ${shadow.raised.css}; }
.hero > :first-child { margin-top: 0; }
.hero > :last-child { margin-bottom: 0; }
.hero h2.label, .hero .small, .hero dl.facts dt { color: var(--hero-muted-foreground); }
.hero .amount { font-size: ${rem(type.figure.size)}; line-height: ${rem(type.figure.lineHeight)}; letter-spacing: -0.03em; }
@media (min-width: 24rem) {
.hero .amount { font-size: ${rem(type.hero.size)}; line-height: ${rem(type.hero.lineHeight)}; }
}
.hero dl.facts { margin: 1rem 0 0; padding: 0; background: none; border: 0; border-top: 1px solid var(--hero-track); border-radius: 0; }
.hero dl.facts div + div { border-top-color: var(--hero-track); }
.hero :focus-visible { outline-color: var(--hero-foreground); }
.document { margin: 0 0 1rem; padding: 1rem; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-card); }
.document h1 { font-size: ${rem(type.heading.size)}; line-height: ${rem(type.heading.lineHeight)}; }
.document table { width: 100%; border-collapse: collapse; margin: 0 0 1rem; }
.document th, .document td { text-align: left; vertical-align: top; padding: 0.375rem 0.25rem; border-bottom: 1px solid var(--border); }
.document th { width: 40%; }
ul.signers { list-style: none; margin: 0 0 1rem; padding: 0 1rem; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius-card); }
ul.signers li { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; padding: 0.75rem 0; }
ul.signers li + li { border-top: 1px solid var(--border); }
.status { flex: none; padding: 0.25rem 0.75rem; font-size: ${rem(type.body.size)}; line-height: ${rem(type.body.lineHeight)}; font-weight: ${weight.semibold}; white-space: nowrap; color: var(--neutral-soft-foreground); background: var(--neutral-soft); border-radius: var(--radius-pill); }
.status.signed { color: var(--success-soft-foreground); background: var(--success-soft); }
.status.declined { color: var(--destructive-soft-foreground); background: var(--destructive-soft); }
form { margin: 0 0 1rem; }
label { display: block; margin: 0 0 0.5rem; }
input[type="text"], input[type="tel"], textarea {
  display: block; width: 100%; min-height: ${target}; margin: 0 0 1rem; padding: 0.5rem 0.75rem;
  font: inherit; color: var(--foreground); background: var(--card); border: 1px solid var(--input); border-radius: var(--radius-control);
}
#amount { font-size: ${rem(type.heading.size)}; font-weight: ${weight.semibold}; }
input.code { font-size: ${rem(type.title.size)}; letter-spacing: 0.3em; max-width: 12rem; }
input[type="file"] { display: block; width: 100%; margin: 0 0 0.5rem; padding: 0.75rem; font: inherit; color: var(--foreground); background: var(--card); border: 1px dashed var(--input); border-radius: var(--radius-control); }
input[type="file"]::file-selector-button { min-height: ${target}; margin: 0 0.75rem 0 0; padding: 0.5rem 1rem; font: inherit; font-weight: ${weight.semibold}; color: var(--foreground); background: var(--card); border: 1px solid var(--input); border-radius: var(--radius-control); }
fieldset { min-width: 0; margin: 0 0 1rem; padding: 0; border: 0; }
legend { padding: 0; margin: 0 0 0.5rem; }
.check { display: flex; gap: 0.75rem; align-items: flex-start; font-weight: ${weight.regular}; margin: 0 0 1rem; }
.check input { flex: none; width: 1.5rem; height: 1.5rem; margin: 0; accent-color: var(--primary); }
fieldset .check { align-items: center; min-height: 3rem; margin: 0 0 0.5rem; padding: 0.75rem 1rem; background: var(--card); border: 1px solid var(--input); border-radius: var(--radius-control); cursor: pointer; }
fieldset .check:has(input:checked) { border-color: var(--primary); box-shadow: inset 0 0 0 1px var(--primary); }
.tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin: 0 0 0.5rem; }
fieldset .tiles .check { margin: 0; }
button, .button {
  display: inline-flex; align-items: center; justify-content: center; min-height: ${target}; margin: 0; padding: 0.5rem 1.25rem;
  font: inherit; font-weight: ${weight.semibold}; line-height: 1.5rem; text-align: center; text-decoration: none;
  color: var(--primary-foreground); background: var(--primary); border: 1px solid var(--primary); border-radius: var(--radius-control); cursor: pointer;
}
.wide { display: flex; width: 100%; }
button.pay { min-height: 3.25rem; color: var(--highlight-foreground); background: var(--highlight); border-color: var(--highlight); }
button svg, .button svg { flex: none; margin-right: 0.5rem; }
button.secondary, .button.secondary { color: var(--foreground); background: var(--card); border-color: var(--input); }
button.secondary:hover:not(:disabled), .button.secondary:hover { color: var(--accent-foreground); background: var(--accent); }
button:disabled { color: var(--muted-foreground); background: var(--muted); border-color: var(--border); cursor: not-allowed; }
.action { display: inline-flex; align-items: center; min-height: ${target}; }
.pad { margin: 0 0 1rem; }
.pad canvas { display: block; width: 100%; height: 10rem; background: #ffffff; border: 1px dashed var(--input); border-radius: var(--radius-control); touch-action: none; }
.pad .row { display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; margin-top: 0.5rem; }
`;
