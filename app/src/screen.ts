import { windowSize } from "nsh";

const COMPACT_BELOW = 680;

/** Shorter screens get smaller art and tighter forms, so the main button stays visible. */
export const isCompact = () => windowSize().height < COMPACT_BELOW;

const SHORT_BELOW = 700;

/** A window this short tightens its sheets. */
export const isShort = () => windowSize().height <= SHORT_BELOW;

const NARROW_BELOW = 720;
const WIDE_FROM = 1024;

/** Sizes of the PC's window. */
export const isNarrow = () => windowSize().width < NARROW_BELOW;
export const isWide = () => windowSize().width >= WIDE_FROM;
