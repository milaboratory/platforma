/** The functions of the spec function that the workflow `v2.clustering` calls. */
import { specFunctionRegistry } from "@milaboratory/spec-function-core";
import { spec } from "./spec";

export const { refs, specs, data } = specFunctionRegistry(spec);
