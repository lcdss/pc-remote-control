import { windowSize } from "nsh";

const COMPACT_BELOW = 680;

/** Shorter screens get smaller art and tighter forms, so the main button stays visible. */
export const isCompact = () => windowSize().height < COMPACT_BELOW;
