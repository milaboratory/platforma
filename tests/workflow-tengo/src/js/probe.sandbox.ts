export const collect = (...args: unknown[]) => ({ args });
export const nothing = () => null;
export const absent = () => undefined;
export const nested = () => ({ values: [null, { ok: true }] });
export const samples = () => [Date.now(), Math.random(), Math.random()];

let count = 0;
export function add(a: number, b: number) {
  count += a + b;
  return count;
}

export const current = () => count;

export function fail() {
  throw new RangeError("outside the sample range");
}

export const pending = () => Promise.resolve(7);
export const notANumber = () => NaN;
export const constant = 7;

export function allocate(mib: number) {
  const bytes = new Uint8Array(mib * 1024 * 1024);
  bytes[bytes.length - 1] = 42;
  return bytes[bytes.length - 1];
}

export function longCall() {
  let sum = 0;
  for (let i = 0; i < 1e12; i++) sum += i;
  return sum;
}
