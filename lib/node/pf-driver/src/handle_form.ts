/** The form of a PFrame or PTable handle of this driver: a SHA-256, in lowercase hex. */
const HANDLE_FORM = /^[a-f0-9]{64}$/;

/**
 * Whether `value` has the form of the PFrame and PTable handles this driver makes: the hash of
 * what a handle stands for (`hashJson`, a SHA-256 in lowercase hex). A value of that form need not
 * be a handle the driver knows; the driver answers one it does not know with a
 * `PFrameUnknownHandleError`.
 */
export function hasPFrameHandleForm(value: string): boolean {
  return HANDLE_FORM.test(value);
}
