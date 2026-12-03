import { plAddressToConfig } from "@milaboratories/pl-client";
import { probeInstance, requireInstanceId } from "./connection";

/** Returns the instance ID of the Backend at `address`, from its ping answer. */
export async function instanceIdOf(address: string): Promise<string> {
  const { unauth, instanceId } = await probeInstance(plAddressToConfig(address));
  await unauth.ll.close();
  return requireInstanceId(instanceId);
}

/** Returns `instance` when given, else the instance ID of the Backend at `address`. */
export async function resolveInstance(flags: {
  instance?: string;
  address?: string;
}): Promise<string> {
  if (flags.instance !== undefined) return flags.instance;
  if (flags.address !== undefined) return await instanceIdOf(flags.address);
  throw new Error("Give --instance <id>, or --address (or PL_ADDRESS) of a running Backend.");
}
