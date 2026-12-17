/** Registers {@link ./spec-names} with the sandbox, where `:v2.spec-function` calls it. */
import { register } from "@milaboratories/sandbox-js-1-guest";
import { resolved, stored } from "./spec-names";

register("resolved", resolved);
register("stored", stored);
