import { defaultHttpDispatcher } from "@milaboratories/pl-http";
import { expect, test } from "vitest";
import { V2RegistryProvider } from "./registry-v2-provider";

const url = (i: number) => `https://registry-${i}.invalid/`;

test("a registry's reader is reused, and the least recently used of over 16 is dropped", () => {
  const provider = new V2RegistryProvider(defaultHttpDispatcher());
  const configured = provider.getRegistry(url(0));
  const first = provider.getRegistry(url(1));

  for (let i = 2; i <= 16; i++) {
    provider.getRegistry(url(i));
    // A registry in use stays, however many others are asked for.
    expect(provider.getRegistry(url(0))).toBe(configured);
  }

  // 17 registries asked for: the least recently used one was dropped and is made anew.
  const again = provider.getRegistry(url(1));
  expect(again).not.toBe(first);
  expect(again).toBe(provider.getRegistry(url(1)));
  expect(provider.getRegistry(url(0))).toBe(configured);
});
