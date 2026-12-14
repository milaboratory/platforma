import { Pl } from "@milaboratories/pl-client";
import { randomUUID } from "node:crypto";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed } from "../check_result";
import {
  awaitTemplateOutput,
  outputText,
  releaseTemplateOutputs,
  renderVerifyTemplate,
  TemplateOutputError,
} from "./template_runner";

/** parallelJobCount is how many jobs INS-CMP-03 starts at once. */
export const parallelJobCount = 3;

/**
 * parallelJobsCheck (INS-CMP-03): three small jobs at once all finish.
 * Each job gets another input, so the backend cannot merge them into one.
 */
export const parallelJobsCheck: InstanceCheck = {
  id: "INS-CMP-03",
  needs: "session",
  retryOnFail: true,
  async run(ctx) {
    const client = await ctx.client();
    const names = Array.from({ length: parallelJobCount }, () => `verify-${randomUUID()}`);

    const results = await Promise.allSettled(
      names.map(async (name) => {
        const rendered = await renderVerifyTemplate(
          client,
          "check_network.run_hello_world_py",
          (tx) => ({ name: tx.createValue(Pl.JsonObject, JSON.stringify(name)) }),
          ["greeting"],
        );
        try {
          const greeting = outputText(await awaitTemplateOutput(client, rendered.outputs.greeting));
          if (greeting !== `Hello, ${name}!\n`) {
            throw new Error(`job for ${name} printed ${JSON.stringify(greeting)}`);
          }
        } finally {
          await releaseTemplateOutputs(client, rendered);
        }
      }),
    );

    const errors = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    if (errors.length === 0) {
      return passed(`${parallelJobCount} jobs ran at once and all finished`);
    }
    const first = errors[0];
    const detail = first instanceof TemplateOutputError ? first.backendError : errorText(first);
    return failed(
      `${errors.length} of ${parallelJobCount} jobs at once did not finish: ${detail}`,
      "check that the runner of the backend can start jobs and fetch the software package",
    );
  },
};
