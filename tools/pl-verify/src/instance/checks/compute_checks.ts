import { Pl } from "@milaboratories/pl-client";
import { randomUUID } from "node:crypto";
import type { InstanceCheck } from "../instance_check";
import { failed, passed } from "../check_result";
import {
  awaitTemplateOutput,
  outputText,
  renderVerifyTemplate,
  templateErrorText,
  withTemplateOutputs,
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
  async run(ctx, signal) {
    const client = await ctx.client();
    const names = Array.from({ length: parallelJobCount }, () => `verify-${randomUUID()}`);

    const results = await Promise.allSettled(
      names.map(
        async (name) =>
          await withTemplateOutputs(
            client,
            renderVerifyTemplate(
              client,
              "check_network.run_hello_world_py",
              (tx) => ({ name: tx.createValue(Pl.JsonObject, JSON.stringify(name)) }),
              ["greeting"],
            ),
            async (outputs) => {
              const greeting = outputText(
                await awaitTemplateOutput(client, outputs.greeting, signal),
              );
              if (greeting !== `Hello, ${name}!\n`) {
                throw new Error(`job for ${name} printed ${JSON.stringify(greeting)}`);
              }
            },
          ),
      ),
    );

    const errors = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
    if (errors.length === 0) {
      return passed(`${parallelJobCount} jobs ran at once and all finished`);
    }
    return failed(
      `${errors.length} of ${parallelJobCount} jobs at once did not finish: ${templateErrorText(errors[0])}`,
      "check that the runner of the backend can start jobs and fetch the software package",
    );
  },
};
