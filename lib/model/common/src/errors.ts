/**
 * Just for convenience, usually it is an Error with name 'AbortError'
 */
export class AbortError extends Error {
  name = "AbortError";
}

/**
 * Throw this to show a message without stack trace in UI
 */
export class UiError extends Error {
  name = "UiError";
}

export function isAbortError(error: unknown): error is Error & { name: "AbortError" } {
  return error instanceof Error && error.name === "AbortError";
}

export function hasAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.name === "AbortError" || hasAbortError(error.cause);
}

export function isAggregateError(error: unknown): error is AggregateError {
  return error instanceof Error && error.name === "AggregateError";
}

export class ServiceError extends Error {
  name = "ServiceError";
}

export function isServiceError(error: unknown): error is ServiceError {
  return (
    error instanceof Error &&
    (error.name === "ServiceError" || error.name.startsWith("ServiceError."))
  );
}

export class ServiceInvalidIdError extends ServiceError {
  name = "ServiceError.InvalidId";
}

export function isServiceInvalidIdError(error: unknown): error is ServiceInvalidIdError {
  return error instanceof Error && error.name === "ServiceError.InvalidId";
}

export class ServiceAlreadyRegisteredError extends ServiceError {
  name = "ServiceError.AlreadyRegistered";
}

export function isServiceAlreadyRegisteredError(
  error: unknown,
): error is ServiceAlreadyRegisteredError {
  return error instanceof Error && error.name === "ServiceError.AlreadyRegistered";
}

export class ServiceInjectionError extends ServiceError {
  name = "ServiceError.Injection";
}

export function isServiceInjectionError(error: unknown): error is ServiceInjectionError {
  return error instanceof Error && error.name === "ServiceError.Injection";
}

export class ServiceNotRegisteredError extends ServiceError {
  name = "ServiceError.NotRegistered";
}

export function isServiceNotRegisteredError(error: unknown): error is ServiceNotRegisteredError {
  return error instanceof Error && error.name === "ServiceError.NotRegistered";
}

export class ServiceMethodNotFoundError extends ServiceError {
  name = "ServiceError.MethodNotFound";
}

export function isServiceMethodNotFoundError(error: unknown): error is ServiceMethodNotFoundError {
  return error instanceof Error && error.name === "ServiceError.MethodNotFound";
}

export class PFrameError extends Error {
  name = "PFrameError";
}

export function isPFrameError(error: unknown): error is PFrameError {
  return error instanceof Error && error.name === "PFrameError";
}

export class PFrameDriverError extends PFrameError {
  name = "PFrameError.Driver";
}

export function isPFrameDriverError(error: unknown): error is PFrameDriverError {
  return error instanceof Error && error.name === "PFrameError.Driver";
}

/** The `code` of a {@link PFrameUnknownHandleError}. */
const PFRAME_UNKNOWN_HANDLE = "UnknownHandle";

/**
 * The PFrame driver's error for a PFrame or PTable handle it does not know: one it never made, or
 * one it has released. It is a {@link PFrameDriverError}, with the same `name`; its `code` tells it
 * apart ({@link isPFrameUnknownHandleError}).
 */
export class PFrameUnknownHandleError extends PFrameDriverError {
  readonly code = PFRAME_UNKNOWN_HANDLE;

  constructor(kind: "PFrame" | "PTable") {
    super(`Invalid ${kind} handle`);
  }
}

export function isPFrameUnknownHandleError(error: unknown): error is PFrameUnknownHandleError {
  return isPFrameDriverError(error) && "code" in error && error.code === PFRAME_UNKNOWN_HANDLE;
}

export class PFrameSpecDriverError extends PFrameError {
  name = "PFrameError.SpecDriver";
}

export function isPFrameSpecDriverError(error: unknown): error is PFrameSpecDriverError {
  return error instanceof Error && error.name === "PFrameError.SpecDriver";
}

function stringifyValue(value: unknown): string {
  if (typeof value === "string") {
    return `String value was thrown: ${value}`;
  }

  if (value && typeof value === "object") {
    try {
      return `Plain object was thrown: ${JSON.stringify(value)}`;
    } catch (jsonError) {
      const errorMessage = jsonError instanceof Error ? jsonError.message : String(jsonError);
      return `Non-serializable object was thrown (JSON.stringify failed: ${errorMessage}): ${String(value)}`;
    }
  }

  return String(`Non-Error value (${typeof value}) was thrown: ${value}`);
}

export function ensureError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }

  return new Error(stringifyValue(value));
}

// Error serialization for IPC/network transmission (Error objects can't be JSON serialized)

export type SerializedError = {
  name: string;
  message: string;
  stack: string | undefined;
  /** The error's `code`, when it has a string one (it tells some errors apart, e.g. {@link isPFrameUnknownHandleError}). */
  code?: string;
  cause?: SerializedError;
};

export function deserializeError(obj: SerializedError): Error {
  const cause = obj.cause ? deserializeError(obj.cause) : undefined;

  // The class does not survive the trip: the error is a plain Error, recognised by its `name` and `code`.
  const error: Error & { code?: string } = new Error(
    obj.message,
    cause !== undefined ? { cause } : undefined,
  );
  error.name = obj.name || "Error";
  error.stack = obj.stack;
  if (obj.code !== undefined) error.code = obj.code;

  return error;
}

export function serializeError(e: unknown): SerializedError {
  const error = ensureError(e);
  const cause = error.cause ? serializeError(error.cause) : undefined;

  return {
    name: error.name,
    message: error.message,
    stack: error.stack,
    ...("code" in error && typeof error.code === "string" && { code: error.code }),
    ...(error.cause !== undefined && { cause }),
  };
}

export type ResultOrError<S, F = Error> =
  | {
      value: S;
      error?: undefined;
    }
  | {
      error: F;
    };

export function unwrapResult<T>(result: ResultOrError<T, Error | SerializedError>): T {
  if (result.error) {
    throw result.error instanceof Error ? result.error : deserializeError(result.error);
  }
  return result.value;
}

export function serializeResult<T>(result: ResultOrError<T>): ResultOrError<T, SerializedError> {
  if (result.error) {
    return { error: serializeError(result.error) };
  }
  return { value: result.value };
}

export function deserializeResult<T>(result: ResultOrError<T, SerializedError>): ResultOrError<T> {
  if (result.error) {
    return { error: deserializeError(result.error) };
  }
  return { value: result.value };
}

export function wrapCallback<T>(callback: () => T): ResultOrError<T> {
  try {
    const value = callback();
    return { value };
  } catch (error) {
    return { error: ensureError(error) };
  }
}

export async function wrapAsyncCallback<T>(callback: () => Promise<T>): Promise<ResultOrError<T>> {
  try {
    const value = await callback();
    return { value };
  } catch (error) {
    return { error: ensureError(error) };
  }
}

export function wrapAndSerialize<T>(callback: () => T): ResultOrError<T, SerializedError> {
  const result = wrapCallback(callback);
  return serializeResult(result);
}

export async function wrapAndSerializeAsync<T>(
  callback: () => Promise<T>,
): Promise<ResultOrError<T, SerializedError>> {
  const result = await wrapAsyncCallback(callback);
  return serializeResult(result);
}
