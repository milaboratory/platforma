/** Raw block storage of a BlockModelV3 block, in the format the SDK writes. */
export function storage(data: unknown, plugins: Record<string, unknown> = {}) {
  return {
    __pl_a7f3e2b9__: "v1",
    __dataVersion: "v1",
    __data: data,
    __pluginRegistry: Object.fromEntries(Object.keys(plugins).map((h) => [h, `${h}Plugin`])),
    __plugins: Object.fromEntries(
      Object.entries(plugins).map(([h, d]) => [h, { __dataVersion: "v1", __data: d }]),
    ),
  };
}
