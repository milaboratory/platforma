import { field, isNullSignedResourceId, Pl } from "@milaboratories/pl-client";
import type { PlClient, ResourceType, SignedResourceId } from "@milaboratories/pl-client";
import { createLogsClient } from "@milaboratories/pl-drivers";
import type { MiLogger } from "@milaboratories/ts-helpers";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { InstanceCheck } from "../instance_check";
import { readStatsReadings } from "../instance_readings";
import type { VerifyContext } from "../verify_context";
import { errorText, failed, passed } from "../check_result";
import {
  awaitTemplateOutput,
  outputText,
  releaseTemplateOutputs,
  renderWorkflowTemplate,
  TemplateOutputError,
} from "./template_runner";

/** defaultQueueNames are the queues of a runner that does not report its queues. */
export const defaultQueueNames = ["ui-tasks", "light", "medium", "heavy"];

/** heavyQueueName is the queue that the workflow uses only at install (D15): a cold large node is
 * slow and costs money on each update. */
export const heavyQueueName = "heavy";

/** smallAssetFileContent is the content of file2.txt of the small asset of software-test-utils. */
export const smallAssetFileContent = "file2.txt content\n";

/** logLineCount is how many lines the job of the live log prints, one each half second. */
const logLineCount = 20;

/** statsWaitMs is how long the cancel check waits for the instance statistics to show a change.
 * The runner writes them every 10 s. */
const statsWaitMs = 3 * 60_000;

/** statsPollMs is how often the cancel check reads the instance statistics. */
const statsPollMs = 2_000;

/** cancelledJobSeconds is how long the job of the cancel check would run if it were not cancelled. */
const cancelledJobSeconds = 600;

/**
 * workflowQueues returns the queues the workflow runs a job on: the queues the runner reports, or
 * defaultQueueNames. The heavy queue only at install, not after an update.
 */
export async function workflowQueues(ctx: VerifyContext): Promise<string[]> {
  const reported = (await ctx.readings()).runner?.queues.map((queue) => queue.name) ?? [];
  const queues = reported.length > 0 ? reported : defaultQueueNames;
  return ctx.options.before === undefined
    ? queues
    : queues.filter((queue) => queue !== heavyQueueName);
}

/** WorkflowStep is one step of the verification workflow: its name, and a run that throws when the
 * step fails. */
interface WorkflowStep {
  name: string;
  run(client: PlClient, signal: AbortSignal, logger: MiLogger): Promise<string | undefined>;
}

/**
 * verificationWorkflowCheck (INS-CMP-02): the verification workflow. One job on each queue (the
 * heavy queue only at install), an asset import, a wasm call, a file written and read back, and a
 * live job log. The steps run at once; the check names each step that fails.
 */
export const verificationWorkflowCheck: InstanceCheck = {
  id: "INS-CMP-02",
  needs: "session",
  retryOnFail: true,
  async run(ctx, signal) {
    const client = await ctx.client();
    const queues = await workflowQueues(ctx);
    const steps: WorkflowStep[] = [
      ...queues.map((queue) => queueJobStep(queue)),
      fileStep,
      assetStep,
      wasmStep,
      liveLogStep,
    ];

    const results = await Promise.allSettled(
      steps.map((step) => step.run(client, signal, ctx.logger)),
    );
    const failures = results.flatMap((result, i) =>
      result.status === "rejected" ? [`${steps[i].name}: ${stepErrorText(result.reason)}`] : [],
    );
    if (failures.length > 0) {
      return failed(
        `${failures.length} of ${steps.length} steps of the verification workflow failed: ${failures.join("; ")}`,
        "check the runner of the backend: its queues, the software registry and the docker registry",
      );
    }

    const notes = results.flatMap((result) =>
      result.status === "fulfilled" && result.value !== undefined ? [result.value] : [],
    );
    return passed(
      `the verification workflow ran: jobs on ${queues.join(", ")}, an asset, a wasm call, a file and a live log` +
        (notes.length > 0 ? ` (${[...new Set(notes)].join("; ")})` : ""),
    );
  },
};

/** queueJobStep runs one job on one queue. Its note tells whether the job ran as an image. */
function queueJobStep(queue: string): WorkflowStep {
  return {
    name: `job on queue ${queue}`,
    async run(client, signal) {
      const name = `verify-${randomUUID()}`;
      return await withRendered(
        client,
        "job",
        (tx) => ({
          name: tx.createValue(Pl.JsonObject, JSON.stringify(name)),
          queue: tx.createValue(Pl.JsonObject, JSON.stringify(queue)),
        }),
        ["greeting", "inContainer"],
        async (outputs) => {
          const greeting = outputText(await awaitTemplateOutput(client, outputs.greeting, signal));
          if (greeting !== `Hello, ${name}!\n`) {
            throw new Error(`the job printed ${JSON.stringify(greeting)}`);
          }
          const inContainer = outputText(
            await awaitTemplateOutput(client, outputs.inContainer, signal),
          );
          return inContainer === "true"
            ? "the software ran as an image"
            : "the software ran as a package";
        },
      );
    },
  };
}

/** fileStep writes a file into a job, the job copies it, and the copy is read back. */
const fileStep: WorkflowStep = {
  name: "file written and read back",
  async run(client, signal) {
    const text = `verify ${randomUUID()}\n`;
    return await withRendered(
      client,
      "file",
      (tx) => ({ text: tx.createValue(Pl.JsonObject, JSON.stringify(text)) }),
      ["copy"],
      async (outputs) => {
        const copy = outputText(await awaitTemplateOutput(client, outputs.copy, signal));
        if (copy !== text) throw new Error(`the copy holds ${JSON.stringify(copy)}`);
        return undefined;
      },
    );
  },
};

/** assetStep imports an asset into a job, and the job prints one of its files. */
const assetStep: WorkflowStep = {
  name: "asset import",
  async run(client, signal) {
    return await withRendered(
      client,
      "asset",
      () => ({}),
      ["content"],
      async (outputs) => {
        const content = outputText(await awaitTemplateOutput(client, outputs.content, signal));
        if (content !== smallAssetFileContent) {
          throw new Error(`the asset file holds ${JSON.stringify(content)}`);
        }
        return undefined;
      },
    );
  },
};

/** wasmStep calls a WebAssembly component in the workflow controller. */
const wasmStep: WorkflowStep = {
  name: "wasm call",
  async run(client, signal) {
    return await withRendered(
      client,
      "wasm",
      () => ({}),
      ["result"],
      async (outputs) => {
        await awaitTemplateOutput(client, outputs.result, signal);
        return undefined;
      },
    );
  },
};

/**
 * liveLogStep runs a job that prints a line each half second, and reads its log while it runs:
 * a line must show in the log before the job ends.
 */
const liveLogStep: WorkflowStep = {
  name: "live job log",
  async run(client, signal, logger) {
    const lines = Array.from({ length: logLineCount }, (_, i) => `verify line ${i + 1}`);
    return await withRendered(
      client,
      "log",
      (tx) => ({ text: tx.createValue(Pl.JsonObject, JSON.stringify(lines.join("\n") + "\n")) }),
      ["log", "output"],
      async (outputs) => {
        let ended = false;
        const output = awaitTemplateOutput(client, outputs.output, signal).finally(() => {
          ended = true;
        });
        output.catch(() => {});

        const manager = await awaitTemplateOutput(client, outputs.log, signal);
        const logs = createLogsClient(client, logger);
        let seenLive = false;
        while (!ended && !seenLive) {
          signal.throwIfAborted();
          const stream = await liveStreamOf(client, manager.id);
          if (stream !== undefined) {
            const response = await logs.lastLines(stream, 5);
            seenLive = Buffer.from(response.data).toString().includes("verify line");
          }
          if (!seenLive) await sleep(250, undefined, { signal });
        }

        const printed = outputText(await output);
        if (!printed.includes(lines[lines.length - 1])) {
          throw new Error(`the job printed ${JSON.stringify(printed.slice(0, 200))}`);
        }
        if (!seenLive) throw new Error("the log showed no line while the job ran");
        return undefined;
      },
    );
  },
};

/**
 * cancelledJobCheck (INS-CMP-04): a cancelled job is gone and frees its quota, as the backend sees
 * it. The check starts a long job, waits until the instance statistics count it, cancels it, and
 * waits until they no longer count it. Jobs of users that start or end at the same time can blur
 * the count, so a failure is tried once more.
 */
export const cancelledJobCheck: InstanceCheck = {
  id: "INS-CMP-04",
  needs: "session",
  retryOnFail: true,
  async run(ctx, signal) {
    const client = await ctx.client();
    const baseline = await jobCount(client);
    if (baseline === undefined) {
      return failed(
        "the backend writes no job counts into its instance statistics",
        "update the backend: the runner writes the instance statistics since MILAB-7312",
      );
    }

    const rendered = await renderWorkflowTemplate(
      client,
      "sleep",
      (tx) => ({
        seconds: tx.createValue(Pl.JsonObject, JSON.stringify(cancelledJobSeconds)),
        queue: tx.createValue(Pl.JsonObject, JSON.stringify("light")),
      }),
      ["done"],
    );
    let released = false;
    try {
      const started = await waitForJobCount(client, (count) => count > baseline, signal);
      if (started === undefined) {
        return failed(
          `the backend did not count the job within ${statsWaitMs / 60_000} minutes`,
          "check that the runner of the backend starts jobs on the light queue",
        );
      }

      await releaseTemplateOutputs(client, rendered);
      released = true;

      const after = await waitForJobCount(client, (count) => count <= baseline, signal);
      if (after === undefined) {
        return failed(
          `the cancelled job still counts as running or queued after ${statsWaitMs / 60_000} minutes`,
          "check that the runner stops cancelled jobs and frees their quota",
        );
      }
      return passed(`the cancelled job is gone (jobs counted: ${baseline}, ${started}, ${after})`);
    } finally {
      if (!released) await releaseTemplateOutputs(client, rendered).catch(() => {});
    }
  },
};

/**
 * failingCommandCheck (INS-CMP-05): a command that fails on purpose returns a clear error, not a
 * hang. The check time limit turns a hang into a failure.
 */
export const failingCommandCheck: InstanceCheck = {
  id: "INS-CMP-05",
  needs: "session",
  retryOnFail: false,
  async run(ctx, signal) {
    const client = await ctx.client();
    const rendered = await renderWorkflowTemplate(client, "fail", () => ({}), ["done"]);
    try {
      await awaitTemplateOutput(client, rendered.outputs.done, signal);
      return failed(
        "a command that fails on purpose ended without an error",
        "check that the runner reports the exit code of a command",
      );
    } catch (e: unknown) {
      if (!(e instanceof TemplateOutputError)) throw e;
      if (!e.backendError.includes("Invalid number of seconds")) {
        return failed(
          `a command that fails on purpose returned an error without its message: ${e.backendError.slice(0, 300)}`,
          "check that the runner keeps the last lines of the output of a failed command",
        );
      }
      return passed("a command that fails on purpose returned its error");
    } finally {
      await releaseTemplateOutputs(client, rendered).catch(() => {});
    }
  },
};

/** withRendered renders a workflow template, runs use on its outputs, and releases them. */
async function withRendered<T>(
  client: PlClient,
  name: Parameters<typeof renderWorkflowTemplate>[1],
  inputs: Parameters<typeof renderWorkflowTemplate>[2],
  outputNames: string[],
  use: (outputs: Record<string, Parameters<typeof awaitTemplateOutput>[1]>) => Promise<T>,
): Promise<T> {
  const rendered = await renderWorkflowTemplate(client, name, inputs, outputNames);
  try {
    return await use(rendered.outputs);
  } finally {
    await releaseTemplateOutputs(client, rendered).catch(() => {});
  }
}

/** jobCount is the running and queued jobs of the instance statistics; undefined when not reported. */
async function jobCount(client: PlClient): Promise<number | undefined> {
  const jobs = (await readStatsReadings(client)).jobs;
  return jobs === undefined ? undefined : jobs.running + jobs.queued;
}

/** waitForJobCount reads the job count until done accepts it; undefined after statsWaitMs. */
async function waitForJobCount(
  client: PlClient,
  done: (count: number) => boolean,
  signal: AbortSignal,
): Promise<number | undefined> {
  const deadline = Date.now() + statsWaitMs;
  while (Date.now() < deadline) {
    const count = await jobCount(client);
    if (count !== undefined && done(count)) return count;
    await sleep(statsPollMs, undefined, { signal });
  }
  return undefined;
}

/**
 * liveStreamOf returns the live stream of a stream manager (its "stream" field), as the logs driver
 * reads it; undefined while the job has not started.
 */
async function liveStreamOf(
  client: PlClient,
  managerId: SignedResourceId,
): Promise<{ id: SignedResourceId; type: ResourceType } | undefined> {
  return await client.withReadTx("verifyLiveStream", async (tx) => {
    const streamField = await tx.getFieldIfExists(field(managerId, "stream"));
    if (streamField === undefined || isNullSignedResourceId(streamField.value)) return undefined;
    const stream = await tx.getResourceData(streamField.value, false);
    return { id: stream.id, type: stream.type };
  });
}

/** stepErrorText is the error of a failed step: the backend error of a failed output, else the text. */
function stepErrorText(e: unknown): string {
  return e instanceof TemplateOutputError ? e.backendError.slice(0, 300) : errorText(e);
}
