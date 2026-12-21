import { tryDo } from "./functions";
import { isObject } from "./objects";

export function isErrorLike(error: unknown): error is {
  message: string;
  name?: string;
  stack?: string;
  cause?: unknown;
} {
  if (error instanceof Error) return true;
  return isObject(error) && "message" in error && typeof error.message === "string";
}

/** Text of a thrown value: a string as is, the message of an error-like value, a safe string form of anything else. */
export function thrownMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (isErrorLike(value)) return value.message;
  return tryDo(
    () => JSON.stringify(value) ?? String(value),
    () => Object.prototype.toString.call(value),
  );
}

export function throwError(v: string | Error): never {
  if (typeof v === "string") {
    throw new Error(v);
  } else {
    throw v;
  }
}
