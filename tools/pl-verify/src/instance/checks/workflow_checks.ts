import { field, isNullSignedResourceId, Pl } from "@milaboratories/pl-client";
import type { PlClient, ResourceType, SignedResourceId } from "@milaboratories/pl-client";
import { createLogsClient } from "@milaboratories/pl-drivers";
import type { MiLogger } from "@milaboratories/ts-helpers";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { InstanceCheck } from "../instance_check";
import type { VerifyContext } from "../verify_context";
import { failed, passed } from "../check_result";
import {
  awaitTemplateOutput,
  outputText,
  releaseTemplateOutputs,
  renderWorkflowTemplate,
  templateErrorText,
  TemplateOutputError,
  withTemplateOutputs,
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
 * The runner writes them every 10 s. Its two waits fit the time limit of one check. */
const statsWaitMs = 2 * 60_000;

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
  /** run returns a note on how the step ran, or why the backend does not run it (skipped). */
  run(
    client: PlClient,
    signal: AbortSignal,
    logger: MiLogger,
  ): Promise<string | undefined | StepSkipped>;
}

/** StepSkipped tells that the backend is set not to run the step, and why. */
interface StepSkipped {
  skipped: string;
}

/**
 * verificationWorkflowCheck (INS-CMP-02): the verification workflow. One job on each queue (the
 * heavy queue only at install), one job that may run only as a software package and one that may
 * run only as an image, an asset import, a wasm call, a file written and read back, and a live job
 * log. The steps run at once; the check names each step that fails. A backend without docker runs no
 * image, and a runner set to images only runs no package: that is a note, not a failure (D20).
 */
export const verificationWorkflowCheck: InstanceCheck = {
  id: "INS-CMP-02",
  needs: "session",
  retryOnFail: true,
  async run(ctx, signal) {
    const client = await ctx.client();
    const queues = await workflowQueues(ctx);
    const steps: WorkflowStep[] = [
      ...queues.map((queue) => queueJobStep(queue, "any")),
      queueJobStep(queues[0], "package"),
      queueJobStep(queues[0], "image"),
      fileStep,
      assetStep,
      wasmStep,
      liveLogStep,
    ];

    const results = await Promise.allSettled(
      steps.map((step) => step.run(client, signal, ctx.logger)),
    );
    const failures = results.flatMap((result, i) =>
      result.status === "rejected" ? [`${steps[i].name}: ${templateErrorText(result.reason)}`] : [],
    );
    if (failures.length > 0) {
      return failed(
        `${failures.length} of ${steps.length} steps of the verification workflow failed: ${failures.join("; ")}`,
        "check the runner of the backend: its queues, the software registry and the docker registry",
      );
    }

    const ran: string[] = [];
    const notes: string[] = [];
    results.forEach((result, i) => {
      const value = result.status === "fulfilled" ? result.value : undefined;
      if (typeof value === "object") {
        notes.push(value.skipped);
        return;
      }
      ran.push(steps[i].name);
      if (value !== undefined) notes.push(value);
    });
    return passed(
      `the verification workflow ran: ${ran.join(", ")}` +
        (notes.length > 0 ? ` (${[...new Set(notes)].join("; ")})` : ""),
    );
  },
};

/**
 * JobRunAs is how a job of the verification workflow may run: "any" lets the backend choose,
 * "package" and "image" allow only that way.
 */
type JobRunAs = "any" | "package" | "image";

/** noDockerError starts the error of an image job on a backend without docker (job.tpl.tengo). */
const noDockerError = "verify: the backend runs no images";

/**
 * onlyImagesError is the error of the local runner for a package job when it runs only images
 * (--runner-enable-docker).
 */
const onlyImagesError = "attempt to run binary command: docker required";

/** queueJobStep runs one job on one queue. Its note tells how the job ran. */
function queueJobStep(queue: string, runAs: JobRunAs): WorkflowStep {
  return {
    name:
      runAs === "any"
        ? `job on queue ${queue}`
        : `job as ${runAs === "image" ? "an image" : "a package"}`,
    async run(client, signal) {
      const name = `verify-${randomUUID()}`;
      return await withTemplateOutputs(
        client,
        renderWorkflowTemplate(
          client,
          "job",
          (tx) => ({
            name: tx.createValue(Pl.JsonObject, JSON.stringify(name)),
            queue: tx.createValue(Pl.JsonObject, JSON.stringify(queue)),
            runAs: tx.createValue(Pl.JsonObject, JSON.stringify(runAs)),
          }),
          ["greeting", "inContainer"],
        ),
        async (outputs) => {
          let greetingData: Awaited<ReturnType<typeof awaitTemplateOutput>>;
          try {
            greetingData = await awaitTemplateOutput(client, outputs.greeting, signal);
          } catch (e: unknown) {
            if (e instanceof TemplateOutputError && e.backendError.includes(noDockerError)) {
              return {
                skipped: "the backend runs no images (no docker), so no job ran as an image",
              };
            }
            if (
              runAs === "package" &&
              e instanceof TemplateOutputError &&
              e.backendError.includes(onlyImagesError)
            ) {
              return {
                skipped:
                  "the runner runs only images (--runner-enable-docker), so no job ran as a package",
              };
            }
            throw e;
          }
          const greeting = outputText(greetingData);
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
    return await withTemplateOutputs(
      client,
      renderWorkflowTemplate(
        client,
        "file",
        (tx) => ({ text: tx.createValue(Pl.JsonObject, JSON.stringify(text)) }),
        ["copy"],
      ),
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
    return await withTemplateOutputs(
      client,
      renderWorkflowTemplate(client, "asset", () => ({}), ["content"]),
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
    return await withTemplateOutputs(
      client,
      renderWorkflowTemplate(client, "wasm", () => ({}), ["result"]),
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
    return await withTemplateOutputs(
      client,
      renderWorkflowTemplate(
        client,
        "log",
        (tx) => ({ text: tx.createValue(Pl.JsonObject, JSON.stringify(lines.join("\n") + "\n")) }),
        ["log", "output"],
      ),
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
    const baseline = await jobCount(ctx);
    if (baseline === undefined) {
      return failed(
        "the backend writes no job counts into its instance statistics",
        "update the backend: the runner writes the instance statistics since MILAB-7312",
      );
    }
    const queue = (await workflowQueues(ctx)).find((name) => name !== "ui-tasks") ?? "light";

    const rendered = await renderWorkflowTemplate(
      client,
      "sleep",
      (tx) => ({
        seconds: tx.createValue(Pl.JsonObject, JSON.stringify(cancelledJobSeconds)),
        queue: tx.createValue(Pl.JsonObject, JSON.stringify(queue)),
      }),
      ["done"],
    );
    let released = false;
    try {
      const started = await waitForJobCount(ctx, (count) => count > baseline, signal);
      if (started === undefined) {
        return failed(
          `the backend did not count the job within ${statsWaitMs / 60_000} minutes`,
          `check that the runner of the backend starts jobs on the ${queue} queue`,
        );
      }

      await releaseTemplateOutputs(client, rendered);
      released = true;

      const after = await waitForJobCount(ctx, (count) => count <= baseline, signal);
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
    return await withTemplateOutputs(
      client,
      renderWorkflowTemplate(client, "fail", () => ({}), ["done"]),
      async (outputs) => {
        try {
          await awaitTemplateOutput(client, outputs.done, signal);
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
        }
      },
    );
  },
};

/** jobCount is the running and queued jobs of the instance statistics; undefined when not reported. */
async function jobCount(ctx: VerifyContext): Promise<number | undefined> {
  const jobs = (await ctx.stats()).jobs;
  return jobs === undefined ? undefined : jobs.running + jobs.queued;
}

/** waitForJobCount reads the job count until done accepts it; undefined after statsWaitMs. */
async function waitForJobCount(
  ctx: VerifyContext,
  done: (count: number) => boolean,
  signal: AbortSignal,
): Promise<number | undefined> {
  const deadline = Date.now() + statsWaitMs;
  while (Date.now() < deadline) {
    const count = await jobCount(ctx);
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
