/**
 * The design tokens shared by the web app, the no-login pages and the tenant app (ADR-017). Plain
 * data and pure functions: no dependencies, no I/O, nothing specific to one styling technology.
 */
export { colours, EDGE_PAIRS, TEXT_PAIRS, type ColourTokens, type Mode } from './colours';
export { AA_EDGE, AA_TEXT, contrast, luminance, parseHex, type Rgb } from './contrast';
export {
  BRAND_TOKENS,
  cssColourVariables,
  cssDeclarations,
  cssName,
  cssRadiusVariables,
  cssShadowVariables,
} from './css';
export {
  font,
  MIN_TOUCH_TARGET,
  motion,
  radius,
  shadow,
  space,
  SPACE_UNIT,
  type,
  weight,
  type MotionCurve,
  type MotionDuration,
  type ShadowStep,
  type TypeStep,
} from './scale';
