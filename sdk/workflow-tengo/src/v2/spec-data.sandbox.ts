/** Registers {@link ./spec-data} with the sandbox, where `:v2.spec-function` calls it. */
import { register } from "@milaboratories/sandbox-js-1-guest";
import { exported } from "./spec-data";

register("exported", exported);
