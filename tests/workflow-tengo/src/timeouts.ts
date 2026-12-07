import { parseDurationMs } from "@milaboratories/helpers";

/** The default budget of one test. A slow test sets a multiple of it. */
export const TEST_TIMEOUT = parseDurationMs(process.env.PL_TEST_TIMEOUT, 15_000);
