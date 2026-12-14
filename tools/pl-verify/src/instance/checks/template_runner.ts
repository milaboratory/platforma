import type {
  FieldId,
  FieldRef,
  PlClient,
  PlTransaction,
  ResourceData,
} from "@milaboratories/pl-client";
import {
  ContinuePolling,
  field,
  isNotNullSignedResourceId,
  isNullSignedResourceId,
  Pl,
  poll,
  toGlobalFieldId,
} from "@milaboratories/pl-client";
import type { TemplateSpecAny } from "@milaboratories/pl-middle-layer";
import {
  createRenderTemplate,
  loadTemplate,
  prepareTemplateSpec,
} from "@milaboratories/pl-middle-layer";
import type { RetryOptions } from "@milaboratories/ts-helpers";
import { errorText } from "../check_result";
import { Templates as WorkflowTemplates } from "@platforma-sdk/pl-verify-workflow";
import { Templates as SdkTemplates } from "@platforma-sdk/workflow-tengo";

/** VerifyTemplateName names a template of the SDK that the checks of `verify instance` render. */
export type VerifyTemplateName =
  | "check_network.upload_blob"
  | "check_network.download_blob"
  | "check_network.run_hello_world"
  | "check_network.run_hello_world_py"
  | "check_network.upload_template";

/**
 * WorkflowTemplateName names a template of the verification workflow (D15), from
 * `@platforma-sdk/pl-verify-workflow`.
 */
export type WorkflowTemplateName = keyof typeof WorkflowTemplates;

/** RenderedTemplate is one rendered template, its outputs held by fields of the client root. */
export interface RenderedTemplate {
  outputs: Record<string, FieldId>;
}

/**
 * renderVerifyTemplate renders an SDK template ephemerally and links each named output to a
 * dynamic field of the client root, which is the alternative root of the run.
 * The caller removes the fields with releaseTemplateOutputs.
 */
export async function renderVerifyTemplate(
  client: PlClient,
  name: VerifyTemplateName,
  inputs: (tx: PlTransaction) => Pl.PlRecord,
  outputNames: string[],
): Promise<RenderedTemplate> {
  return await renderTemplate(
    client,
    name,
    SdkTemplates[name] as TemplateSpecAny,
    inputs,
    outputNames,
  );
}

/** renderWorkflowTemplate renders a template of the verification workflow, as renderVerifyTemplate does. */
export async function renderWorkflowTemplate(
  client: PlClient,
  name: WorkflowTemplateName,
  inputs: (tx: PlTransaction) => Pl.PlRecord,
  outputNames: string[],
): Promise<RenderedTemplate> {
  return await renderTemplate(
    client,
    `workflow.${name}`,
    WorkflowTemplates[name] as TemplateSpecAny,
    inputs,
    outputNames,
  );
}

async function renderTemplate(
  client: PlClient,
  name: string,
  spec: TemplateSpecAny,
  inputs: (tx: PlTransaction) => Pl.PlRecord,
  outputNames: string[],
): Promise<RenderedTemplate> {
  const prepared = await prepareTemplateSpec(spec);
  return await client.withWriteTx(`verify-render-${name}`, async (tx) => {
    const tplResource = loadTemplate(tx, prepared);
    const outputFields: Record<string, FieldRef> = createRenderTemplate(
      tx,
      tplResource,
      true,
      inputs(tx),
      outputNames,
    );

    const outputs: Record<string, FieldId> = {};
    for (const output of outputNames) {
      // A unique name keeps parallel renders apart in the one client root.
      const fieldRef = field(
        client.clientRoot,
        `${name}-${output}-${crypto.randomUUID()}`,
      ) as FieldId;
      tx.createField(fieldRef, "Dynamic", outputFields[output]);
      outputs[output] = await toGlobalFieldId(fieldRef);
    }
    await tx.commit();
    return { outputs };
  });
}

/**
 * templateOutputPolling polls an output with no limit of attempts, once a second at most: a job can wait
 * for a cold node or an image pull much longer than the default polling allows. The signal of the check
 * ends it.
 */
const templateOutputPolling: RetryOptions = {
  type: "linearBackoff",
  maxAttempts: Number.POSITIVE_INFINITY,
  initialDelay: 10,
  backoffStep: 10,
  maxDelay: 1_000,
  jitter: 0,
};

/**
 * awaitTemplateOutput waits for the value of an output; an error in the field throws. An aborted
 * signal stops the wait.
 */
export async function awaitTemplateOutput(
  client: PlClient,
  fieldId: FieldId,
  signal: AbortSignal,
): Promise<ResourceData> {
  return await poll(
    client,
    async (tx) => {
      signal.throwIfAborted();
      const outputField = await tx.tx.getField(fieldId);
      if (isNotNullSignedResourceId(outputField.error)) {
        const errorResource = await tx.tx.getResourceData(outputField.error, true);
        throw new TemplateOutputError(fieldId.fieldName, errorResource.data?.toString() ?? "");
      }
      if (isNullSignedResourceId(outputField.value)) throw new ContinuePolling();
      return await tx.tx.getResourceData(outputField.value, true);
    },
    templateOutputPolling,
  );
}

/**
 * withTemplateOutputs runs use on the outputs of a template being rendered, then releases them, also when
 * use fails. A release that fails is not an error of the check: the run root is removed at the end.
 */
export async function withTemplateOutputs<T>(
  client: PlClient,
  render: Promise<RenderedTemplate>,
  use: (outputs: RenderedTemplate["outputs"]) => Promise<T>,
): Promise<T> {
  const rendered = await render;
  try {
    return await use(rendered.outputs);
  } finally {
    await releaseTemplateOutputs(client, rendered).catch(() => {});
  }
}

/** templateErrorText is the error of a failed step: the backend error of a failed output, else the text. */
export function templateErrorText(e: unknown): string {
  return e instanceof TemplateOutputError ? e.backendError.slice(0, 300) : errorText(e);
}

/** releaseTemplateOutputs resets the output fields, so the backend drops what they hold. */
export async function releaseTemplateOutputs(
  client: PlClient,
  rendered: RenderedTemplate,
): Promise<void> {
  await client.withWriteTx("verify-release-outputs", async (tx) => {
    for (const fieldId of Object.values(rendered.outputs)) tx.resetField(fieldId);
    await tx.commit();
  });
}

/** outputText returns the data of an output resource as text. */
export function outputText(data: ResourceData): string {
  return data.data === undefined ? "" : Buffer.from(data.data).toString();
}

/** TemplateOutputError tells that an output of a rendered template resolved to an error. */
export class TemplateOutputError extends Error {
  constructor(
    public readonly output: string,
    public readonly backendError: string,
  ) {
    super(`output "${output}" failed: ${backendError}`);
    this.name = "TemplateOutputError";
  }
}
