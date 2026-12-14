/**
 * The catalog of the checks of `verify instance`.
 * The IDs, groups and names come from the spec of MILAB-7048
 * (product repo, specs/operations/2026-11-23-instance-verification/README.md).
 * IDs are stable: never renumber or reuse one.
 */

/** CheckGroup is the part of the system a check covers; it is the first word of a result line. */
export type CheckGroup =
  | "backend"
  | "sign-in"
  | "licence"
  | "storage"
  | "data"
  | "compute"
  | "user-network"
  | "safety";

/** CheckId is the stable ID of one check of `verify instance`. */
export type CheckId =
  | "INS-BE-01"
  | "INS-BE-02"
  | "INS-BE-03"
  | "INS-AUTH-01"
  | "INS-AUTH-02"
  | "INS-AUTH-03"
  | "INS-AUTH-04"
  | "INS-AUTH-05"
  | "INS-LIC-01"
  | "INS-STO-01"
  | "INS-STO-02"
  | "INS-STO-03"
  | "INS-STO-04"
  | "INS-DATA-01"
  | "INS-DATA-02"
  | "INS-DATA-03"
  | "INS-DATA-04"
  | "INS-CMP-01"
  | "INS-CMP-02"
  | "INS-CMP-03"
  | "INS-CMP-04"
  | "INS-CMP-05"
  | "INS-CMP-06"
  | "INS-CMP-07"
  | "INS-USR-01"
  | "INS-USR-02"
  | "INS-USR-03"
  | "INS-USR-04"
  | "INS-USR-05"
  | "INS-USR-06"
  | "INS-USR-07"
  | "INS-USR-08"
  | "INS-USR-09"
  | "INS-USR-10"
  | "INS-USR-11"
  | "INS-SAFE-01"
  | "INS-SAFE-02"
  | "INS-SAFE-03";

/** CheckDefinition describes one check: what it proves, not how. */
export interface CheckDefinition {
  id: CheckId;
  group: CheckGroup;
  /** Short name, used in the result and in the JSON. */
  name: string;
  /** The check compares with the snapshot taken before an update (`--before`). */
  afterUpdate: boolean;
  /** The check runs only from the network of the users (the Desktop App, `--user-network`). */
  userNetworkOnly: boolean;
  /** A failure of the check is reported as a warning only. */
  warningOnly: boolean;
}

function check(
  id: CheckId,
  group: CheckGroup,
  name: string,
  flags: Partial<Pick<CheckDefinition, "afterUpdate" | "userNetworkOnly" | "warningOnly">> = {},
): CheckDefinition {
  return {
    id,
    group,
    name,
    afterUpdate: flags.afterUpdate ?? false,
    userNetworkOnly: flags.userNetworkOnly ?? group === "user-network",
    warningOnly: flags.warningOnly ?? false,
  };
}

/** instanceCheckCatalog returns every check of `verify instance` in the order they run. */
export function instanceCheckCatalog(): CheckDefinition[] {
  return [
    check("INS-BE-01", "backend", "The backend and its services are healthy"),
    check("INS-BE-02", "backend", "No restart, panic or out of memory since the start"),
    check("INS-BE-03", "backend", "Capabilities did not shrink, and this client fits the backend", {
      afterUpdate: true,
    }),

    check("INS-AUTH-01", "sign-in", "Sign-in with the verification account"),
    check("INS-AUTH-02", "sign-in", "The sign-in provider answers"),
    check("INS-AUTH-03", "sign-in", "At least one admin exists"),
    check("INS-AUTH-04", "sign-in", "A token from before the update still works", {
      afterUpdate: true,
    }),
    check("INS-AUTH-05", "sign-in", "User count after the update", { afterUpdate: true }),

    check("INS-LIC-01", "licence", "The licence is valid"),

    check("INS-STO-01", "storage", "The volumes have free space"),
    check("INS-STO-02", "storage", "Every data library is usable"),
    check("INS-STO-03", "storage", "Upload in parts, signed download and range read"),
    check("INS-STO-04", "storage", "Deleted data leaves the bucket"),

    check("INS-DATA-01", "data", "The newest database backup is recent", { warningOnly: true }),
    check("INS-DATA-02", "data", "Create, save, open and delete a project"),
    check("INS-DATA-03", "data", "The database migration ran", { afterUpdate: true }),
    check("INS-DATA-04", "data", "The context tree of the blocks has no items with errors"),

    check("INS-CMP-01", "compute", "The settings of the backend agree with its runner"),
    check("INS-CMP-02", "compute", "The verification workflow runs"),
    check("INS-CMP-03", "compute", "Three small jobs at once all finish"),
    check("INS-CMP-04", "compute", "A cancelled job is gone and frees its quota"),
    check("INS-CMP-05", "compute", "A failing command returns a clear error"),
    check("INS-CMP-06", "compute", "No job waits more than twice the cold start wait"),
    check("INS-CMP-07", "compute", "Runs from before the update finish or fail clearly", {
      afterUpdate: true,
    }),

    check("INS-USR-01", "user-network", "Fetch one block from the block registry"),
    check("INS-USR-02", "user-network", "The address is right"),
    check("INS-USR-03", "user-network", "Complete certificate chain and HTTP/2 through the proxy"),
    check("INS-USR-04", "user-network", "Backend, storage and block registry take the same route"),
    check("INS-USR-05", "user-network", "On Windows, the address resolves like gRPC resolves it"),
    check("INS-USR-06", "user-network", "A large listing stays under the 4 MiB message limit"),
    check("INS-USR-07", "user-network", "Calls stay within the time limits of the Desktop App"),
    check("INS-USR-08", "user-network", "SSO callback ports are registered, the provider answers"),
    check("INS-USR-09", "user-network", "One backend behind the address"),
    check("INS-USR-10", "user-network", "Licensing, support chat and updates answer", {
      warningOnly: true,
    }),
    check("INS-USR-11", "user-network", "SSO sign-in with the credentials of an SSO user"),

    check("INS-SAFE-01", "safety", "The verification account cannot see the data of others"),
    check("INS-SAFE-02", "safety", "verify leaves nothing behind"),
    check("INS-SAFE-03", "safety", "The verification account ends within two hours"),
  ];
}
