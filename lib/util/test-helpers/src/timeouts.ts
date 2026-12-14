import { parseDurationMs } from "@milaboratories/helpers";

/** The base test budget, the same value `createVitestConfig` sets as the default. A slow test sets a multiple of it. */
export const TEST_TIMEOUT = parseDurationMs(process.env.PL_TEST_TIMEOUT, 5_000);

export function getLongTestTimeout(fallback = 60_000): number {
  return parseDurationMs(process.env.LONG_TEST_TIMEOUT, fallback);
}

export const LONG_TEST_TIMEOUT = getLongTestTimeout();
