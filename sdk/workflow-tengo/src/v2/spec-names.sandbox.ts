/**
 * Registers the SDK's own helpers for spec functions, {@link ./spec-names} and {@link ./spec-data}, with the sandbox,
 * where `:v2.spec-function` calls them.
 */
import { register } from "@milaboratories/sandbox-js-1-guest";
import { dataText, prepareData } from "./spec-data";
import { resolved, stored } from "./spec-names";

register("resolved", resolved);
register("stored", stored);
register("prepareData", prepareData);
register("dataText", dataText);
