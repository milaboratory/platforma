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
import { Templates as SdkTemplates } from "@platforma-sdk/workflow-tengo";

/** VerifyTemplateName names a template of the SDK that the checks of `verify instance` render. */
export type VerifyTemplateName =
  | "check_network.upload_blob"
  | "check_network.download_blob"
  | "check_network.run_hello_world"
  | "check_network.run_hello_world_py"
  | "check_network.upload_template";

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
  const spec = SdkTemplates[name] as TemplateSpecAny;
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

/** awaitTemplateOutput waits for the value of an output; an error in the field throws. */
export async function awaitTemplateOutput(
  client: PlClient,
  fieldId: FieldId,
): Promise<ResourceData> {
  return await poll(client, async (tx) => {
    const outputField = await tx.tx.getField(fieldId);
    if (isNotNullSignedResourceId(outputField.error)) {
      const errorResource = await tx.tx.getResourceData(outputField.error, true);
      throw new TemplateOutputError(fieldId.fieldName, errorResource.data?.toString() ?? "");
    }
    if (isNullSignedResourceId(outputField.value)) throw new ContinuePolling();
    return await tx.tx.getResourceData(outputField.value, true);
  });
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
