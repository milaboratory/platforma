import type {
  OptionalSignedResourceId,
  PlClient,
  SignedResourceId,
} from "@milaboratories/pl-middle-layer";
import {
  NullSignedResourceId,
  resourceIdToString,
  TestHelpers,
} from "@milaboratories/pl-middle-layer";
import type { SynchronizedTreeOps } from "@milaboratories/pl-tree";
import { SynchronizedTreeState } from "@milaboratories/pl-tree";
import { randomUUID } from "node:crypto";
import * as fsp from "node:fs/promises";
import path from "node:path";
import { test } from "vitest";

// oxlint-disable-next-line jest/expect-expect jest/no-disabled-tests
export const plTest = test.extend<{
  pl: PlClient;
  createTree: (res: SignedResourceId, ops?: SynchronizedTreeOps) => Promise<SynchronizedTreeState>;
  rootTree: SynchronizedTreeState;
  tmpFolder: string;
  testCancel: AbortSignal;
}>({
  // Vitest keeps one context.signal for all retries, so a retry would start with the signal of the timed-out attempt.
  testCancel: async ({ task }, use) => {
    await use(attemptSignal(task.timeout));
  },

  tmpFolder: async ({ onTestFinished }, use) => {
    const workFolder = path.resolve(`work/${randomUUID()}`);
    await fsp.mkdir(workFolder, { recursive: true });
    await use(workFolder);
    onTestFinished(async (context) => {
      if (context.task.result?.state === "pass") {
        await fsp.rm(workFolder, { recursive: true, maxRetries: 3, retryDelay: 100 });
      } else {
        console.log(`TEST FAILED TMP FOLDER IS PRESERVED: ${workFolder}`);
      }
    });
  },

  pl: async ({ onTestFinished }, use) => {
    const alternativeRoot = `test_${Date.now()}_${randomUUID()}`;
    let altRootId: OptionalSignedResourceId = NullSignedResourceId;
    const client = await TestHelpers.getTestClient(alternativeRoot);
    altRootId = client.clientRoot;
    try {
      await use(client);
    } finally {
      // Close the test client to avoid dangling gRPC channels
      // that can cause segfaults during process exit
      await client.close();
    }
    onTestFinished(async (context) => {
      if (context.task.result?.state === "pass") {
        const rawClient = await TestHelpers.getTestClient();
        try {
          await rawClient.deleteAlternativeRoot(alternativeRoot);
        } finally {
          // Close the cleanup client to avoid dangling gRPC channels
          // that can cause segfaults during process exit
          await rawClient.close();
        }
      } else {
        console.log(
          `TEST FAILED SO ALTERNATIVE ROOT IS PRESERVED IN PL: ${alternativeRoot} (${resourceIdToString(
            altRootId,
          )})`,
        );
      }
    });
  },

  createTree: async ({ pl }, use) => {
    const trees = new Map<SignedResourceId, Promise<SynchronizedTreeState>>();
    try {
      await use((res, ops) => {
        let treePromise = trees.get(res);
        if (treePromise === undefined) {
          treePromise = SynchronizedTreeState.init(
            pl,
            res,
            ops ?? {
              pollingInterval: 200,
              stopPollingDelay: 400,
            },
          );
          trees.set(res, treePromise);
        }
        return treePromise;
      });
    } finally {
      for (const [, treePromise] of trees) {
        await (await treePromise).terminate();
      }
    }
  },

  rootTree: async ({ pl, createTree: tree }, use) => {
    await use(await tree(pl.clientRoot));
  },
});

/** Aborts when the attempt runs out of its test budget; a budget of 0 means no limit in vitest. */
function attemptSignal(testTimeout: number): AbortSignal {
  if (testTimeout <= 0) return new AbortController().signal;
  return AbortSignal.timeout(testTimeout);
}
