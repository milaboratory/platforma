import { test, expect } from "vitest";
import { Computable, ComputableError } from "./computable";
import { WatchableValue } from "../watchable_value";

test("raw computable simple test", async () => {
  let users = 0;
  const c1 = Computable.make((_ctx) => {
    users++;
    _ctx.addOnDestroy(() => users--);
    return 12;
  });

  expect(await c1.getValue()).toEqual(12);
  expect(users).toEqual(1);
  c1.resetState();
  expect(users).toEqual(0);
});

test("computable with post-process", async () => {
  const c1 = Computable.make(
    () => {
      return 12;
    },
    {
      postprocessValue: (value) => String(value),
    },
  );

  expect(await c1.getValue()).toEqual("12");
});

test("computable with null value", async () => {
  const c1 = Computable.make(() => {
    return null;
  });

  expect(await c1.getValue()).toBeNull();
});

test("nested computable with post-process", async () => {
  const c1 = Computable.make(
    () => {
      return Computable.make(() => 12);
    },
    {
      postprocessValue: (value) => String(value),
    },
  );

  expect(await c1.getValue()).toEqual("12");
});

test("computable with recover", async () => {
  const c1 = Computable.make(
    (): number => {
      throw new Error();
    },
    {
      recover: () => undefined,
    },
  );

  expect(await c1.getValue()).toBeUndefined();
});

test("computable with post-process and recover, error in kernel callback", async () => {
  const c1 = Computable.make(
    () => {
      throw new Error();
    },
    {
      postprocessValue: (value) => String(value),
      recover: () => undefined,
    },
  );

  expect(await c1.getValue()).toBeUndefined();
});

test("computable with post-process and recover, error in postprocess", async () => {
  const c1 = Computable.make(
    () => {
      return 12;
    },
    {
      postprocessValue: () => {
        throw new Error();
      },
      recover: () => undefined,
    },
  );

  expect(await c1.getValue()).toBeUndefined();
});

test("wrap errors not ok", async () => {
  const c1 = Computable.wrapError(
    Computable.make(
      () => {
        return 12;
      },
      {
        postprocessValue: () => {
          throw new Error();
        },
      },
    ),
  );

  expect((await c1.getValue()).ok).toEqual(false);
});

test("wrap errors ok", async () => {
  const c1 = Computable.wrapError(
    Computable.make(
      () => {
        return 12;
      },
      {
        postprocessValue: (value) => {
          return String(value);
        },
      },
    ),
  );

  const v = await c1.getValue();
  expect(v.ok).toEqual(true);
  if (v.ok) expect(v.value).toEqual("12");
});

test("nested computable with post-process and recover", async () => {
  const c1 = Computable.make(
    () => {
      return Computable.make(() => {
        throw new Error();
      });
    },
    {
      postprocessValue: (value) => String(value),
      recover: () => undefined,
    },
  );

  expect(await c1.getValue()).toBeUndefined();
});

test("raw computable nested test", async () => {
  let users = 0;
  const c1 = Computable.make((_ctx) => {
    users++;
    _ctx.addOnDestroy(() => users--);
    return 12;
  });

  const c2 = Computable.make(() => {
    return c1;
  });

  expect(await c1.getValue()).toEqual(12);
  expect(users).toEqual(1);

  expect(await c2.getValue()).toEqual(12);
  expect(users).toEqual(2);

  c1.resetState();

  expect(users).toEqual(1);

  c2.resetState();

  expect(users).toEqual(0);
});

test("nested unstable state", async () => {
  const c1 = Computable.make((_ctx) => {
    _ctx.markUnstable("unstable_marker");
    return 12;
  });

  const _c2 = Computable.make(() => {
    return c1;
  });

  const fullValue = await c1.getFullValue();
  expect(fullValue.stable).toEqual(false);
  expect(fullValue.unstableMarker).toEqual("unstable_marker");
});

test("testing wider range of types in computables", async () => {
  const dateComputable = Computable.make(() => new Date());
  expect(await dateComputable.getValue()).toBeInstanceOf(Date);
  expect(await Computable.make(() => Computable.make(() => new Date())).getValue()).toBeInstanceOf(
    Date,
  );
  expect(await Computable.make(() => new Uint32Array(12)).getValue()).toBeInstanceOf(Uint32Array);
  expect(
    await Computable.make(() => Computable.make(() => new Uint32Array(12))).getValue(),
  ).toBeInstanceOf(Uint32Array);
});

test("change source marker", async () => {
  const watchable = new WatchableValue(1);
  const wc = watchable;
  const c1 = Computable.make(
    (_ctx) => _ctx.accessor(wc).getValue() + (_ctx.changeSourceMarker ?? "undefined"),
  );

  expect(await c1.getValue()).toBe("1undefined");

  watchable.setValue(2, "test");

  expect(await c1.getValue()).toBe("2test");
});

test("nested computable test 1", async () => {
  const watchable = new WatchableValue(1);
  const wc = watchable.asComputable();
  const c1 = Computable.make(() => wc);

  expect(await c1.getValue()).toBe(1);

  watchable.setValue(2);

  expect(await c1.getValue()).toBe(2);
});

test("nested computable test 2", async () => {
  const watchable = new WatchableValue(1);
  const wc = watchable.asComputable();
  const c1 = Computable.make(() => ({ a: wc, b: wc }));

  expect(await c1.getValue()).toEqual({ a: 1, b: 1 });

  watchable.setValue(2);

  expect(await c1.getValue()).toEqual({ a: 2, b: 2 });
});

test("nested computable test 3", async () => {
  const watchable = new WatchableValue(1);
  const wc = watchable.asComputable();
  const c1 = Computable.make(() => ({ a: wc, b: wc }), {
    postprocessValue: ({ a, b }) => a + b,
  });

  expect(await c1.getValue()).toEqual(2);

  watchable.setValue(2);

  expect(await c1.getValue()).toEqual(4);
});

test("nested computable test 4", async () => {
  const watchable = new WatchableValue(1);
  const wc = watchable.asComputable();
  const c1 = Computable.make(() =>
    Computable.make(() => ({ a: wc, b: wc }), {
      postprocessValue: ({ a, b }) => a + b,
      key: "a",
    }),
  );

  expect(await c1.getValue()).toEqual(2);

  watchable.setValue(2);

  expect(await c1.getValue()).toEqual(4);
});

test("nested computable with post-process and recover 2", async () => {
  const watchable = new WatchableValue(1);

  const wc = watchable.asComputable();

  const c = Computable.make(
    () => {
      return wc;
    },
    {
      postprocessValue: (value) => String(value),
    },
  )
    .wrap({
      postprocessValue: (value) => {
        if (value === "3") {
          throw new Error("Test error");
        }

        return Number(value);
      },
      recover: () => {
        return 100;
      },
    })
    .wrap({
      postprocessValue: (value): number | boolean => {
        if (value === 2) {
          throw new Error("Test error");
        }

        return Number(value);
      },
      recover: (): boolean => {
        return false;
      },
    });

  expect(await c.getValue()).toEqual(1);

  watchable.setValue(2);

  expect(await c.getValue()).toEqual(false);

  watchable.setValue(3);

  expect(await c.getValue()).toEqual(100);
});

test("error thrown as a string keeps its text in the message", async () => {
  const thrown: unknown = "some of axes sets are disjoint";
  const c1 = Computable.make((): number => {
    throw thrown;
  });

  const err = await c1.getValue().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ComputableError);
  expect((err as ComputableError).message).toEqual(
    "Computable error: some of axes sets are disjoint",
  );
  expect((err as ComputableError).cause).toEqual("some of axes sets are disjoint");
});

test("error thrown as an Error keeps its message", async () => {
  const c1 = Computable.make((): number => {
    throw new Error("Test error");
  });

  const err = await c1.getValue().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ComputableError);
  expect((err as ComputableError).message).toEqual("Computable error: Test error");
  expect((err as ComputableError).cause).toBeInstanceOf(Error);
});

test("other thrown values get a string form in the message", () => {
  expect(new ComputableError({ code: 42 }).message).toEqual('Computable error: {"code":42}');
  expect(new ComputableError(undefined).message).toEqual("Computable error: undefined");
  const circular: Record<string, unknown> = {};
  circular.self = circular;
  expect(new ComputableError(circular).message).toEqual("Computable error: [object Object]");
});
