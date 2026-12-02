/** Returns the Backend address without the user name and password of a URL
 * (`http://alice:secret@host:6345` gives `http://host:6345`). An address without a scheme
 * (`host:6345`) cannot hold credentials and is returned as it is. Use it for every address that
 * pl-cli stores or prints. */
export function redactAddress(address: string): string {
  if (address.indexOf("://") === -1) return address;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "(address that is not a valid URL)";
  }
  if (url.username === "" && url.password === "") return address;
  const path = url.pathname === "/" ? "" : url.pathname;
  return `${url.protocol}//${url.host}${path}${url.search}`;
}
