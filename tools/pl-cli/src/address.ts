/** Returns the Backend address as `scheme://host:port` only. Drops the user name and password,
 * and the query string and fragment, which can hold proxy credentials
 * (`?http-proxy=http://user:password@proxy:3128`). An address without a scheme (`host:6345`)
 * cannot hold credentials and is returned as it is. Use it for every address that pl-cli stores
 * or prints. */
export function redactAddress(address: string): string {
  if (address.indexOf("://") === -1) return address;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "(address that is not a valid URL)";
  }
  return `${url.protocol}//${url.host}`;
}
