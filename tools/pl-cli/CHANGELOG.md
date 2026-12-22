# @platforma-sdk/pl-cli

## 0.15.3

### Patch Changes

- Updated dependencies [2ac5e45]
  - @milaboratories/pl-middle-layer@2.16.0

## 0.15.2

### Patch Changes

- Updated dependencies [469b532]
- Updated dependencies [91c209e]
- Updated dependencies [5b20b58]
- Updated dependencies [6f19e97]
  - @milaboratories/pl-middle-layer@2.15.5
  - @milaboratories/pl-client@3.29.1

## 0.15.1

### Patch Changes

- @milaboratories/pl-middle-layer@2.15.4

## 0.15.0

### Minor Changes

- 8235be7: `pl-cli admin snapshot create [--description <text>] [--watch]` starts a snapshot create on a Backend with `snapshotCreate:v1` and prints the snapshot ID. `pl-cli admin snapshot watch <snapshot-id>` prints the progress of a create until it ends, and exits with code 1 if it fails. `pl-client` gains `PlClient.createSnapshot` and `PlClient.watchSnapshotCreate`.

### Patch Changes

- Updated dependencies [8235be7]
  - @milaboratories/pl-client@3.29.0
  - @milaboratories/pl-middle-layer@2.15.3

## 0.14.23

### Patch Changes

- @milaboratories/pl-middle-layer@2.15.2

## 0.14.22

### Patch Changes

- @milaboratories/pl-middle-layer@2.15.1

## 0.14.21

### Patch Changes

- Updated dependencies [6f45dc7]
- Updated dependencies [013e07d]
- Updated dependencies [4e5e5c1]
  - @milaboratories/pl-middle-layer@2.15.0
  - @milaboratories/pl-client@3.28.9

## 0.14.20

### Patch Changes

- @milaboratories/pl-middle-layer@2.14.8

## 0.14.19

### Patch Changes

- @milaboratories/pl-middle-layer@2.14.7

## 0.14.18

### Patch Changes

- Updated dependencies [5a0d26a]
  - @milaboratories/pl-middle-layer@2.14.6
  - @milaboratories/pl-client@3.28.8

## 0.14.17

### Patch Changes

- @milaboratories/pl-middle-layer@2.14.5
- @milaboratories/pl-client@3.28.7

## 0.14.16

### Patch Changes

- Updated dependencies [2fa2d1f]
  - @milaboratories/pl-client@3.28.6
  - @milaboratories/pl-middle-layer@2.14.4

## 0.14.15

### Patch Changes

- @milaboratories/pl-middle-layer@2.14.3
- @milaboratories/pl-client@3.28.5

## 0.14.14

### Patch Changes

- @milaboratories/pl-middle-layer@2.14.2

## 0.14.13

### Patch Changes

- @milaboratories/pl-middle-layer@2.14.1

## 0.14.12

### Patch Changes

- Updated dependencies [bf22672]
  - @milaboratories/pl-middle-layer@2.14.0
  - @milaboratories/pl-client@3.28.5

## 0.14.11

### Patch Changes

- @milaboratories/pl-middle-layer@2.13.2

## 0.14.10

### Patch Changes

- @milaboratories/pl-middle-layer@2.13.1

## 0.14.9

### Patch Changes

- Updated dependencies [fa8c091]
  - @milaboratories/pl-middle-layer@2.13.0

## 0.14.8

### Patch Changes

- Updated dependencies [6ed24dc]
  - @milaboratories/pl-middle-layer@2.12.0
  - @milaboratories/pl-client@3.28.4

## 0.14.7

### Patch Changes

- Updated dependencies [64a1de9]
- Updated dependencies [1dc83a7]
- Updated dependencies [634dcbf]
- Updated dependencies [573d788]
- Updated dependencies [38f3f9c]
- Updated dependencies [6a06842]
- Updated dependencies [f7f60e5]
- Updated dependencies [7e5ac29]
- Updated dependencies [337792c]
  - @milaboratories/pl-middle-layer@2.11.0
  - @milaboratories/pl-client@3.28.3

## 0.14.6

### Patch Changes

- Updated dependencies [f8700df]
  - @milaboratories/pl-middle-layer@2.10.1

## 0.14.5

### Patch Changes

- Updated dependencies [f2c3ab5]
  - @milaboratories/pl-middle-layer@2.10.0

## 0.14.4

### Patch Changes

- @milaboratories/pl-middle-layer@2.9.1

## 0.14.3

### Patch Changes

- Updated dependencies [d71bf58]
  - @milaboratories/pl-middle-layer@2.9.0

## 0.14.2

### Patch Changes

- @milaboratories/pl-client@3.28.2
- @milaboratories/pl-middle-layer@2.8.10

## 0.14.1

### Patch Changes

- @milaboratories/pl-client@3.28.1
- @milaboratories/pl-middle-layer@2.8.9

## 0.14.0

### Minor Changes

- 2bcfded: pl-cli: add `login`, `logout` and `session list|select|remove`. `login` needs `--method <id>` (SSO with the same PKCE flow as the Desktop App, or a password/token method); `login --list-methods` shows the login methods of the Backend. Commands use the stored session of the Backend instance when no credentials are given; sessions are keyed by the instance ID from the ping answer. Without `--address`, commands use the default session (set by `login` and `session select`): its stored address, only if the Backend there has the same instance ID. `pl-cli login` and stored sessions need Backend v3.6.0 or newer; on older Backends give `--user/--password` per command. Library API: `createPlConnection` now uses stored sessions by default; give `sessionStore: null` for the old behaviour (explicit credentials only). pl-client: add `UnauthenticatedPlClient.refreshToken(token)` to renew a stored token without new credentials.

### Patch Changes

- Updated dependencies [2bcfded]
  - @milaboratories/pl-client@3.28.0
  - @milaboratories/pl-middle-layer@2.8.8

## 0.13.6

### Patch Changes

- Updated dependencies [8e66bd2]
  - @milaboratories/pl-middle-layer@2.8.7

## 0.13.5

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.6
- @milaboratories/pl-client@3.27.2

## 0.13.4

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.5

## 0.13.3

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.4
- @milaboratories/pl-client@3.27.1

## 0.13.2

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.3

## 0.13.1

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.2

## 0.13.0

### Minor Changes

- 31e5ef7: The `pl-cli maintenance controller` commands are removed, because newer backends keep the resources fixup progress in a different place and `rerun-fixups` no longer had any effect.

## 0.12.17

### Patch Changes

- @milaboratories/pl-middle-layer@2.8.1

## 0.12.16

### Patch Changes

- Updated dependencies [26adc15]
  - @milaboratories/pl-middle-layer@2.8.0

## 0.12.15

### Patch Changes

- @milaboratories/pl-middle-layer@2.7.12

## 0.12.14

### Patch Changes

- @milaboratories/pl-middle-layer@2.7.11

## 0.12.13

### Patch Changes

- Updated dependencies [392eabe]
  - @milaboratories/pl-middle-layer@2.7.10

## 0.12.12

### Patch Changes

- Updated dependencies [07a5ecd]
  - @milaboratories/pl-middle-layer@2.7.9

## 0.12.11

### Patch Changes

- @milaboratories/pl-middle-layer@2.7.8

## 0.12.10

### Patch Changes

- @milaboratories/pl-middle-layer@2.7.7

## 0.12.9

### Patch Changes

- Updated dependencies [70671c3]
  - @milaboratories/pl-middle-layer@2.7.6

## 0.12.8

### Patch Changes

- @milaboratories/pl-middle-layer@2.7.5

## 0.12.7

### Patch Changes

- Updated dependencies [30071dc]
  - @milaboratories/pl-client@3.27.0
  - @milaboratories/pl-middle-layer@2.7.4

## 0.12.6

### Patch Changes

- @milaboratories/pl-middle-layer@2.7.3

## 0.12.5

### Patch Changes

- @milaboratories/pl-middle-layer@2.7.2

## 0.12.4

### Patch Changes

- Updated dependencies [c1869c8]
- Updated dependencies [c1869c8]
  - @milaboratories/pl-client@3.26.1
  - @milaboratories/pl-middle-layer@2.7.1

## 0.12.3

### Patch Changes

- 8cc6580: Support user listing that the server controls per client role (`userListing:v2`).

  - pl-client: `PlClient.canListUsers` tells if the authenticated user can list users. On a `userListing:v2` backend it reads `GetSessionInfo.can_list_users`; on a `userListing:v1` backend it is true. `GetSessionInfo` responses carry `canListUsers`.
  - pl-client: the protocol definitions are synced with the backend. `MaintenanceAPI_Ping_Response.requiredCapabilities` is renamed to `requiredClientCapabilities`, as in the backend proto.
  - pl-middle-layer: `MiddleLayer.userListingAvailable` selects the recipient picker or paste-a-login UI.
  - pl-cli: `admin user-list` tells clearly when the server does not let the user list users.

- Updated dependencies [8cc6580]
  - @milaboratories/pl-client@3.26.0
  - @milaboratories/pl-middle-layer@2.7.0

## 0.12.2

### Patch Changes

- Updated dependencies [fda52f0]
  - @milaboratories/pl-client@3.25.0
  - @milaboratories/pl-middle-layer@2.6.4

## 0.12.1

### Patch Changes

- @milaboratories/pl-middle-layer@2.6.3

## 0.12.0

### Minor Changes

- 41cdddf: Add the `pl-cli maintenance controller` command group. `list` prints the registered controllers with their IDs and resources fixup levels. `rerun-fixups --controller-name <type> | --controller-id <id>` sets the resources fixup level of the selected controllers to 0, so each of them applies its one-time resources fixups again on the next backend start. Use it after a rollback to a backend version without resources fixups. `pl-client` gets `listRegisteredControllers`, and `PlTransaction` gets `setControllerKValue` and `getControllerKValueIfExists` for the controller key-value store (controller or admin credentials).

### Patch Changes

- Updated dependencies [41cdddf]
  - @milaboratories/pl-client@3.24.0
  - @milaboratories/pl-middle-layer@2.6.2

## 0.11.4

### Patch Changes

- @milaboratories/pl-middle-layer@2.6.1

## 0.11.3

### Patch Changes

- Updated dependencies [af78d3a]
  - @milaboratories/pl-client@3.23.0
  - @milaboratories/pl-middle-layer@2.6.0

## 0.11.2

### Patch Changes

- Updated dependencies [92cf16f]
  - @milaboratories/pl-middle-layer@2.5.0
  - @milaboratories/pl-client@3.22.2

## 0.11.1

### Patch Changes

- @milaboratories/pl-middle-layer@2.4.2

## 0.11.0

### Minor Changes

- 64402da: Add `pl-cli admin instance-stats`.

## 0.10.28

### Patch Changes

- @milaboratories/pl-middle-layer@2.4.1

## 0.10.27

### Patch Changes

- Updated dependencies [1bea6a2]
  - @milaboratories/pl-middle-layer@2.4.0

## 0.10.26

### Patch Changes

- Updated dependencies [9aea514]
  - @milaboratories/pl-client@3.22.1
  - @milaboratories/pl-middle-layer@2.3.0

## 0.10.25

### Patch Changes

- Updated dependencies [82dd041]
  - @milaboratories/pl-middle-layer@2.2.0

## 0.10.24

### Patch Changes

- @milaboratories/pl-middle-layer@2.1.2

## 0.10.23

### Patch Changes

- @milaboratories/pl-middle-layer@2.1.1

## 0.10.22

### Patch Changes

- Updated dependencies [d3a7b19]
  - @milaboratories/pl-middle-layer@2.1.0

## 0.10.21

### Patch Changes

- Updated dependencies [e40ccc1]
  - @milaboratories/pl-middle-layer@2.0.0

## 0.10.20

### Patch Changes

- b278e85: Build on windows, iter 1. Technical release
- Updated dependencies [efac5cc]
- Updated dependencies [b278e85]
  - @milaboratories/pl-client@3.22.0
  - @milaboratories/pl-middle-layer@1.77.0

## 0.10.19

### Patch Changes

- Updated dependencies [5adb3c8]
- Updated dependencies [f08961f]
- Updated dependencies [0692c00]
  - @milaboratories/pl-client@3.21.1
  - @milaboratories/pl-middle-layer@1.76.5

## 0.10.18

### Patch Changes

- @milaboratories/pl-middle-layer@1.76.4

## 0.10.17

### Patch Changes

- @milaboratories/pl-middle-layer@1.76.3

## 0.10.16

### Patch Changes

- Updated dependencies [f7d4c98]
  - @milaboratories/pl-client@3.21.0
  - @milaboratories/pl-middle-layer@1.76.2

## 0.10.15

### Patch Changes

- @milaboratories/pl-middle-layer@1.76.1

## 0.10.14

### Patch Changes

- Updated dependencies [f7a9989]
- Updated dependencies [9089e12]
  - @milaboratories/pl-middle-layer@1.76.0
  - @milaboratories/pl-client@3.20.0

## 0.10.13

### Patch Changes

- Updated dependencies [9901322]
- Updated dependencies [8d28bcd]
  - @milaboratories/pl-middle-layer@1.75.0
  - @milaboratories/pl-client@3.19.4

## 0.10.12

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.19

## 0.10.11

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.18

## 0.10.10

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.17

## 0.10.9

### Patch Changes

- Updated dependencies [c8a246e]
  - @milaboratories/pl-middle-layer@1.74.16

## 0.10.8

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.15

## 0.10.7

### Patch Changes

- Updated dependencies [9cff344]
  - @milaboratories/pl-middle-layer@1.74.14
  - @milaboratories/pl-client@3.19.3

## 0.10.6

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.13

## 0.10.5

### Patch Changes

- Updated dependencies [91af6ad]
- Updated dependencies [4cc1e4e]
- Updated dependencies [79f8dbc]
- Updated dependencies [615bd8c]
  - @milaboratories/pl-client@3.19.2
  - @milaboratories/pl-middle-layer@1.74.12

## 0.10.4

### Patch Changes

- Updated dependencies [1472a5b]
  - @milaboratories/pl-middle-layer@1.74.11

## 0.10.3

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.10

## 0.10.2

### Patch Changes

- @milaboratories/pl-client@3.19.1
- @milaboratories/pl-middle-layer@1.74.9

## 0.10.1

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.8

## 0.10.0

### Minor Changes

- 7d9925e: pl-client: add `PlTransaction.listResourcesByType` (admin and controller roles only).

  pl-cli: add the `maintenance` command group to repair server state after storage loss:

  - `maintenance list-resources --type <name:version> [--limit <n>] [--after <resource-id>] [--load-fields] [--load-kv]` lists resources of one type as JSON lines, in ascending order of resource ID.
  - `maintenance set-resource-error <resource-id...>` puts an error on one or more resources in a single transaction. Resources that already have an error are skipped. With `--skip-missing`, resources that do not exist are skipped too.

### Patch Changes

- Updated dependencies [7d9925e]
  - @milaboratories/pl-client@3.19.0
  - @milaboratories/pl-middle-layer@1.74.7

## 0.9.42

### Patch Changes

- Updated dependencies [5d27046]
  - @milaboratories/pl-middle-layer@1.74.6

## 0.9.41

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.5

## 0.9.40

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.4

## 0.9.39

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.3

## 0.9.38

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.2

## 0.9.37

### Patch Changes

- @milaboratories/pl-middle-layer@1.74.1

## 0.9.36

### Patch Changes

- Updated dependencies [de59755]
  - @milaboratories/pl-middle-layer@1.74.0
  - @milaboratories/pl-client@3.18.2

## 0.9.35

### Patch Changes

- @milaboratories/pl-middle-layer@1.73.10

## 0.9.34

### Patch Changes

- Updated dependencies [41f0c56]
  - @milaboratories/pl-client@3.18.1
  - @milaboratories/pl-middle-layer@1.73.9

## 0.9.33

### Patch Changes

- @milaboratories/pl-middle-layer@1.73.8

## 0.9.32

### Patch Changes

- @milaboratories/pl-middle-layer@1.73.7

## 0.9.31

### Patch Changes

- @milaboratories/pl-middle-layer@1.73.6

## 0.9.30

### Patch Changes

- Updated dependencies [f4567dd]
  - @milaboratories/pl-client@3.18.0
  - @milaboratories/pl-middle-layer@1.73.5

## 0.9.29

### Patch Changes

- Updated dependencies [90073ff]
  - @milaboratories/pl-client@3.17.7
  - @milaboratories/pl-middle-layer@1.73.4

## 0.9.28

### Patch Changes

- Updated dependencies [fd9f892]
  - @milaboratories/pl-client@3.17.6
  - @milaboratories/pl-middle-layer@1.73.3

## 0.9.27

### Patch Changes

- Updated dependencies [9c97fb0]
  - @milaboratories/pl-client@3.17.5
  - @milaboratories/pl-middle-layer@1.73.2

## 0.9.26

### Patch Changes

- Updated dependencies [7b19fcc]
  - @milaboratories/pl-client@3.17.4
  - @milaboratories/pl-middle-layer@1.73.1

## 0.9.25

### Patch Changes

- Updated dependencies [61aefa1]
  - @milaboratories/pl-middle-layer@1.73.0

## 0.9.24

### Patch Changes

- Updated dependencies [cadf144]
- Updated dependencies [cadf144]
- Updated dependencies [cadf144]
  - @milaboratories/pl-middle-layer@1.72.0
  - @milaboratories/pl-client@3.17.3

## 0.9.23

### Patch Changes

- @milaboratories/pl-client@3.17.2
- @milaboratories/pl-middle-layer@1.71.16

## 0.9.22

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.15

## 0.9.21

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.14

## 0.9.20

### Patch Changes

- Updated dependencies [a8e1308]
  - @milaboratories/pl-client@3.17.1
  - @milaboratories/pl-middle-layer@1.71.13

## 0.9.19

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.12

## 0.9.18

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.11

## 0.9.17

### Patch Changes

- Updated dependencies [4068d5c]
- Updated dependencies [13aff26]
- Updated dependencies [ddc7746]
  - @milaboratories/pl-middle-layer@1.71.10
  - @milaboratories/pl-client@3.17.0

## 0.9.16

### Patch Changes

- Updated dependencies [31a3f60]
  - @milaboratories/pl-middle-layer@1.71.9

## 0.9.15

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.8

## 0.9.14

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.7

## 0.9.13

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.6

## 0.9.12

### Patch Changes

- Updated dependencies [f2ed96c]
  - @milaboratories/pl-middle-layer@1.71.5
  - @milaboratories/pl-client@3.16.2

## 0.9.11

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.4

## 0.9.10

### Patch Changes

- Updated dependencies [0aa8615]
  - @milaboratories/pl-client@3.16.1
  - @milaboratories/pl-middle-layer@1.71.3

## 0.9.9

### Patch Changes

- Updated dependencies [f532ce7]
  - @milaboratories/pl-middle-layer@1.71.2

## 0.9.8

### Patch Changes

- @milaboratories/pl-middle-layer@1.71.1

## 0.9.7

### Patch Changes

- Updated dependencies [9a6d54d]
  - @milaboratories/pl-middle-layer@1.71.0

## 0.9.6

### Patch Changes

- Updated dependencies [d8b9666]
  - @milaboratories/pl-middle-layer@1.70.0

## 0.9.5

### Patch Changes

- @milaboratories/pl-middle-layer@1.69.2

## 0.9.4

### Patch Changes

- @milaboratories/pl-middle-layer@1.69.1

## 0.9.3

### Patch Changes

- Updated dependencies [4ea0a55]
  - @milaboratories/pl-middle-layer@1.69.0

## 0.9.2

### Patch Changes

- Updated dependencies [5c588be]
  - @milaboratories/pl-client@3.16.0
  - @milaboratories/pl-middle-layer@1.68.3

## 0.9.1

### Patch Changes

- @milaboratories/pl-middle-layer@1.68.2

## 0.9.0

### Minor Changes

- fd0ae2c: pl-cli: add `admin delete-user`, so a duplicate user account can be removed.

  Multi-provider auth can leave one person with two accounts — an identity that could not be matched by email across a cutover, or a duplicate minted before the backend started refusing two records for one identity. The spare account was not inert: it appeared in the sharing user picker, and the projects in its root kept taking part in deduplication. Nothing removed one.

  `admin delete-user <user>` now does, backed by the new `AuthAPI.DeleteUser` RPC. When the account still owns projects it requires an explicit decision rather than picking a default, since both defaults are wrong to assume:

  - `--move-projects-to <user>` re-attaches every project to another user's root and then deletes the account. It is a move, not a copy: the same project resources are re-homed, so nothing is duplicated and nothing needs re-verifying. A name the target already uses is suffixed rather than overwritten, and the target's project list is created if they never had one.
  - `--delete-projects` deletes the projects along with the account.

  Both prompt with the affected project list first; `--force` skips that for scripted runs. Deleting an account removes its record, its identity-index entries (login, email and any alternative of either), its grants and its root resource, and frees those values — the person's next sign-in lands on a clean account instead of reviving the deleted one. Requires admin/controller credentials, and refuses to target the account those credentials authenticate as.

  `pl-client` gains `PlClient.deleteUser(login)` (gRPC-only, like `listUsers`). `pl-middle-layer` now exports `ProjectsResourceType`, which a caller writing into another user's root needs.

### Patch Changes

- Updated dependencies [fd0ae2c]
  - @milaboratories/pl-client@3.15.0
  - @milaboratories/pl-middle-layer@1.68.1

## 0.8.29

### Patch Changes

- Updated dependencies [68f19fa]
  - @milaboratories/pl-middle-layer@1.68.0

## 0.8.28

### Patch Changes

- Updated dependencies [cbe94c7]
  - @milaboratories/pl-middle-layer@1.67.6
  - @milaboratories/pl-client@3.14.7

## 0.8.27

### Patch Changes

- @milaboratories/pl-middle-layer@1.67.5

## 0.8.26

### Patch Changes

- @milaboratories/pl-middle-layer@1.67.4

## 0.8.25

### Patch Changes

- @milaboratories/pl-middle-layer@1.67.3

## 0.8.24

### Patch Changes

- @milaboratories/pl-middle-layer@1.67.2

## 0.8.23

### Patch Changes

- @milaboratories/pl-middle-layer@1.67.1

## 0.8.22

### Patch Changes

- Updated dependencies [80a9963]
  - @milaboratories/pl-middle-layer@1.67.0
  - @milaboratories/pl-client@3.14.7

## 0.8.21

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.19

## 0.8.20

### Patch Changes

- Updated dependencies [a666e0d]
- Updated dependencies [1a17259]
- Updated dependencies [00a46f7]
- Updated dependencies [fa18a18]
  - @milaboratories/pl-client@3.14.6
  - @milaboratories/pl-middle-layer@1.66.18

## 0.8.19

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.17

## 0.8.18

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.16

## 0.8.17

### Patch Changes

- Updated dependencies [da11734]
  - @milaboratories/pl-middle-layer@1.66.15
  - @milaboratories/pl-client@3.14.5

## 0.8.16

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.14

## 0.8.15

### Patch Changes

- Updated dependencies [8f77fbc]
- Updated dependencies [497ad12]
  - @milaboratories/pl-client@3.14.5
  - @milaboratories/pl-middle-layer@1.66.13

## 0.8.14

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.12

## 0.8.13

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.11

## 0.8.12

### Patch Changes

- Updated dependencies [0cfd159]
  - @milaboratories/pl-middle-layer@1.66.10

## 0.8.11

### Patch Changes

- @milaboratories/pl-client@3.14.4
- @milaboratories/pl-middle-layer@1.66.9

## 0.8.10

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.8

## 0.8.9

### Patch Changes

- 27600c3: Escape including label columns for non primary columns
- Updated dependencies [27600c3]
  - @milaboratories/pl-middle-layer@1.66.7
  - @milaboratories/pl-client@3.14.3

## 0.8.8

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.6

## 0.8.7

### Patch Changes

- Updated dependencies [7c5c7c2]
  - @milaboratories/pl-middle-layer@1.66.5

## 0.8.6

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.4

## 0.8.5

### Patch Changes

- Updated dependencies [6b8c259]
  - @milaboratories/pl-middle-layer@1.66.3

## 0.8.4

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.2
- @milaboratories/pl-client@3.14.2

## 0.8.3

### Patch Changes

- @milaboratories/pl-middle-layer@1.66.1

## 0.8.2

### Patch Changes

- Updated dependencies [881d6ba]
  - @milaboratories/pl-middle-layer@1.66.0
  - @milaboratories/pl-client@3.14.1

## 0.8.1

### Patch Changes

- @milaboratories/pl-middle-layer@1.65.9

## 0.8.0

### Minor Changes

- dbe7fdb: Add `pl-cli admin user-list`: lists all known users' logins from a live server (admin-authenticated), CSV by default (`--format text|json` also supported). Adds `PlClient.listUsers()`.

### Patch Changes

- Updated dependencies [dbe7fdb]
  - @milaboratories/pl-client@3.14.0
  - @milaboratories/pl-middle-layer@1.65.8

## 0.7.84

### Patch Changes

- @milaboratories/pl-middle-layer@1.65.7

## 0.7.83

### Patch Changes

- @milaboratories/pl-middle-layer@1.65.6

## 0.7.82

### Patch Changes

- @milaboratories/pl-middle-layer@1.65.5

## 0.7.81

### Patch Changes

- @milaboratories/pl-middle-layer@1.65.4

## 0.7.80

### Patch Changes

- Updated dependencies [d1c4453]
  - @milaboratories/pl-middle-layer@1.65.3

## 0.7.79

### Patch Changes

- @milaboratories/pl-middle-layer@1.65.2
- @milaboratories/pl-client@3.13.2

## 0.7.78

### Patch Changes

- Updated dependencies [effca5f]
  - @milaboratories/pl-client@3.13.1
  - @milaboratories/pl-middle-layer@1.65.1

## 0.7.77

### Patch Changes

- Updated dependencies [ffa04e7]
  - @milaboratories/pl-client@3.13.0
  - @milaboratories/pl-middle-layer@1.65.0

## 0.7.76

### Patch Changes

- Updated dependencies [d3c82d9]
- Updated dependencies [3df748f]
  - @milaboratories/pl-middle-layer@1.64.42
  - @milaboratories/pl-client@3.12.1

## 0.7.75

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.41

## 0.7.74

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.40

## 0.7.73

### Patch Changes

- Updated dependencies [528f66d]
  - @milaboratories/pl-client@3.12.0
  - @milaboratories/pl-middle-layer@1.64.39

## 0.7.72

### Patch Changes

- Updated dependencies [534a237]
  - @milaboratories/pl-middle-layer@1.64.38
  - @milaboratories/pl-client@3.11.5

## 0.7.71

### Patch Changes

- 663af8d: Migrate the pl-cli (`pl-cli`) CLI framework from oclif to commander. CLI-only,
  internal change — the full command surface (`project list|info|duplicate|rename|delete`,
  `admin copy-project`), all flags (`-a/--address`, `-f/--format`, `-u/--user`,
  `-p/--password`, `--admin-user`, `--admin-password`, `--target-user`,
  `-n/--name`, `--auto-rename`/`--no-auto-rename`, `--force`, `--source-user`,
  `--source-project`), their env-var bindings, required/choice constraints, and the
  `project` ID positional argument are preserved. The oclif base-command class
  becomes plain `connect()`/`connectClient()` helpers; the library exports
  (`src/lib.ts`) are unchanged. Drops `@oclif/core`, `@milaboratories/oclif-index`,
  and the generated command index.
  - @milaboratories/pl-middle-layer@1.64.37

## 0.7.70

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.36

## 0.7.69

### Patch Changes

- Updated dependencies [c73159f]
- Updated dependencies [3a4036d]
  - @milaboratories/pl-middle-layer@1.64.35

## 0.7.68

### Patch Changes

- Updated dependencies [f54a040]
  - @milaboratories/pl-middle-layer@1.64.34

## 0.7.67

### Patch Changes

- @milaboratories/pl-client@3.11.5
- @milaboratories/pl-middle-layer@1.64.33

## 0.7.66

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.32

## 0.7.65

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.31

## 0.7.64

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.30

## 0.7.63

### Patch Changes

- Updated dependencies [ae79571]
- Updated dependencies [2019cf9]
  - @milaboratories/pl-middle-layer@1.64.29

## 0.7.62

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.28

## 0.7.61

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.27

## 0.7.60

### Patch Changes

- @milaboratories/pl-client@3.11.4
- @milaboratories/pl-middle-layer@1.64.26

## 0.7.59

### Patch Changes

- @milaboratories/pl-client@3.11.4
- @milaboratories/pl-middle-layer@1.64.25

## 0.7.58

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.24

## 0.7.57

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.23

## 0.7.56

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.22

## 0.7.55

### Patch Changes

- Updated dependencies [48f8210]
  - @milaboratories/pl-middle-layer@1.64.21

## 0.7.54

### Patch Changes

- @milaboratories/pl-client@3.11.4
- @milaboratories/pl-middle-layer@1.64.20

## 0.7.53

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.19

## 0.7.52

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.18

## 0.7.51

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.17

## 0.7.50

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.16

## 0.7.49

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.15

## 0.7.48

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.14

## 0.7.47

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.13

## 0.7.46

### Patch Changes

- @milaboratories/pl-client@3.11.3
- @milaboratories/pl-middle-layer@1.64.12

## 0.7.45

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.11

## 0.7.44

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.10

## 0.7.43

### Patch Changes

- @milaboratories/pl-client@3.11.2
- @milaboratories/pl-middle-layer@1.64.9

## 0.7.42

### Patch Changes

- Updated dependencies [c9dccff]
  - @milaboratories/pl-middle-layer@1.64.8

## 0.7.41

### Patch Changes

- Updated dependencies [eb52193]
  - @milaboratories/pl-middle-layer@1.64.7

## 0.7.40

### Patch Changes

- @milaboratories/pl-client@3.11.1
- @milaboratories/pl-middle-layer@1.64.6

## 0.7.39

### Patch Changes

- Updated dependencies [e61785b]
  - @milaboratories/pl-client@3.11.0
  - @milaboratories/pl-middle-layer@1.64.5

## 0.7.38

### Patch Changes

- @milaboratories/pl-client@3.10.2
- @milaboratories/pl-middle-layer@1.64.4

## 0.7.37

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.3

## 0.7.36

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.2

## 0.7.35

### Patch Changes

- @milaboratories/pl-middle-layer@1.64.1

## 0.7.34

### Patch Changes

- Updated dependencies [e4c4c21]
  - @milaboratories/pl-middle-layer@1.64.0

## 0.7.33

### Patch Changes

- @milaboratories/pl-middle-layer@1.63.2

## 0.7.32

### Patch Changes

- @milaboratories/pl-middle-layer@1.63.1

## 0.7.31

### Patch Changes

- Updated dependencies [98092a6]
  - @milaboratories/pl-middle-layer@1.63.0
  - @milaboratories/pl-client@3.10.1

## 0.7.30

### Patch Changes

- Updated dependencies [0a3af02]
  - @milaboratories/pl-client@3.10.0
  - @milaboratories/pl-middle-layer@1.62.0

## 0.7.29

### Patch Changes

- @milaboratories/pl-middle-layer@1.61.12

## 0.7.28

### Patch Changes

- @milaboratories/pl-middle-layer@1.61.11

## 0.7.27

### Patch Changes

- @milaboratories/pl-middle-layer@1.61.10

## 0.7.26

### Patch Changes

- Updated dependencies [0c317f5]
  - @milaboratories/pl-client@3.9.2
  - @milaboratories/pl-middle-layer@1.61.9

## 0.7.25

### Patch Changes

- Updated dependencies [a0a909c]
  - @milaboratories/pl-client@3.9.1
  - @milaboratories/pl-middle-layer@1.61.8

## 0.7.24

### Patch Changes

- @milaboratories/pl-middle-layer@1.61.7

## 0.7.23

### Patch Changes

- @milaboratories/pl-middle-layer@1.61.6

## 0.7.22

### Patch Changes

- @milaboratories/pl-middle-layer@1.61.5

## 0.7.21

### Patch Changes

- Updated dependencies [0ce161f]
  - @milaboratories/pl-client@3.9.0
  - @milaboratories/pl-middle-layer@1.61.4

## 0.7.20

### Patch Changes

- Updated dependencies [af6f1c0]
  - @milaboratories/pl-client@3.8.1
  - @milaboratories/pl-middle-layer@1.61.3

## 0.7.19

### Patch Changes

- @milaboratories/pl-middle-layer@1.61.2

## 0.7.18

### Patch Changes

- Updated dependencies [c097727]
  - @milaboratories/pl-client@3.8.0
  - @milaboratories/pl-middle-layer@1.61.1

## 0.7.17

### Patch Changes

- Updated dependencies [030e8c2]
  - @milaboratories/pl-client@3.7.0
  - @milaboratories/pl-middle-layer@1.61.0

## 0.7.16

### Patch Changes

- Updated dependencies [2d719ea]
  - @milaboratories/pl-middle-layer@1.60.5

## 0.7.15

### Patch Changes

- Updated dependencies [6066082]
  - @milaboratories/pl-client@3.6.0
  - @milaboratories/pl-middle-layer@1.60.4

## 0.7.14

### Patch Changes

- @milaboratories/pl-middle-layer@1.60.3

## 0.7.13

### Patch Changes

- Updated dependencies [f302c2f]
  - @milaboratories/pl-middle-layer@1.60.2

## 0.7.12

### Patch Changes

- @milaboratories/pl-middle-layer@1.60.1

## 0.7.11

### Patch Changes

- Updated dependencies [b1ea44e]
  - @milaboratories/pl-middle-layer@1.60.0
  - @milaboratories/pl-client@3.5.0

## 0.7.10

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.15

## 0.7.9

### Patch Changes

- @milaboratories/pl-client@3.4.2
- @milaboratories/pl-middle-layer@1.59.14

## 0.7.8

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.13

## 0.7.7

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.12

## 0.7.6

### Patch Changes

- Updated dependencies [d93d296]
  - @milaboratories/pl-middle-layer@1.59.11

## 0.7.5

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.10

## 0.7.4

### Patch Changes

- Updated dependencies [bcf1107]
  - @milaboratories/pl-client@3.4.1
  - @milaboratories/pl-middle-layer@1.59.9

## 0.7.3

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.8

## 0.7.2

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.7

## 0.7.1

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.6

## 0.7.0

### Minor Changes

- e65c3b9: Support fresh contract of user root creation

### Patch Changes

- Updated dependencies [e65c3b9]
  - @milaboratories/pl-client@3.4.0
  - @milaboratories/pl-middle-layer@1.59.5

## 0.6.4

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.4

## 0.6.3

### Patch Changes

- @milaboratories/pl-client@3.3.3
- @milaboratories/pl-middle-layer@1.59.3

## 0.6.2

### Patch Changes

- @milaboratories/pl-middle-layer@1.59.2
- @milaboratories/pl-client@3.3.2

## 0.6.1

### Patch Changes

- @milaboratories/pl-client@3.3.1
- @milaboratories/pl-middle-layer@1.59.1

## 0.6.0

### Minor Changes

- 72a9e61: Support signatures tracking and strict security mode of backend

### Patch Changes

- Updated dependencies [72a9e61]
  - @milaboratories/pl-middle-layer@1.59.0
  - @milaboratories/pl-client@3.3.0

## 0.5.6

### Patch Changes

- @milaboratories/pl-middle-layer@1.58.4

## 0.5.5

### Patch Changes

- @milaboratories/pl-middle-layer@1.58.3

## 0.5.4

### Patch Changes

- Updated dependencies [16fb5a6]
  - @milaboratories/pl-middle-layer@1.58.2

## 0.5.3

### Patch Changes

- @milaboratories/pl-middle-layer@1.58.1

## 0.5.2

### Patch Changes

- Updated dependencies [731ab44]
  - @milaboratories/pl-middle-layer@1.58.0
  - @milaboratories/pl-client@3.2.5

## 0.5.1

### Patch Changes

- @milaboratories/pl-middle-layer@1.57.1

## 0.5.0

### Minor Changes

- 6369956: Show table with partial data

### Patch Changes

- Updated dependencies [6369956]
  - @milaboratories/pl-middle-layer@1.57.0
  - @milaboratories/pl-client@3.2.4

## 0.4.2

### Patch Changes

- Updated dependencies [a40505e]
  - @milaboratories/pl-middle-layer@1.56.2
  - @milaboratories/pl-client@3.2.3

## 0.4.1

### Patch Changes

- @milaboratories/pl-middle-layer@1.56.1

## 0.4.0

### Minor Changes

- d8f985a: Correct show label columns and simplify join for big projects

### Patch Changes

- Updated dependencies [d8f985a]
  - @milaboratories/pl-middle-layer@1.56.0

## 0.3.5

### Patch Changes

- f28bb32: rename run.js to mjs to fix bunch of warnings in dev mode
  - @milaboratories/pl-middle-layer@1.55.29
  - @milaboratories/pl-client@3.2.2

## 0.3.4

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.28

## 0.3.3

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.27

## 0.3.2

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.26

## 0.3.1

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.25
- @milaboratories/pl-client@3.2.1

## 0.3.0

### Minor Changes

- 58a28bc: Use PlClient.getUserRoot() to get user's root on modern backends

### Patch Changes

- Updated dependencies [58a28bc]
  - @milaboratories/pl-client@3.2.0
  - @milaboratories/pl-middle-layer@1.55.24

## 0.2.41

### Patch Changes

- Updated dependencies [425b6b3]
  - @milaboratories/pl-middle-layer@1.55.23

## 0.2.40

### Patch Changes

- @milaboratories/pl-client@3.1.8
- @milaboratories/pl-middle-layer@1.55.22

## 0.2.39

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.21
- @milaboratories/pl-client@3.1.7

## 0.2.38

### Patch Changes

- @milaboratories/pl-client@3.1.6
- @milaboratories/pl-middle-layer@1.55.20

## 0.2.37

### Patch Changes

- @milaboratories/pl-client@3.1.5
- @milaboratories/pl-middle-layer@1.55.19

## 0.2.36

### Patch Changes

- Updated dependencies [1411dea]
  - @milaboratories/pl-middle-layer@1.55.18
  - @milaboratories/pl-client@3.1.4

## 0.2.35

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.17
- @milaboratories/pl-client@3.1.3

## 0.2.34

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.16

## 0.2.33

### Patch Changes

- @milaboratories/pl-client@3.1.2
- @milaboratories/pl-middle-layer@1.55.15

## 0.2.32

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.14

## 0.2.31

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.13

## 0.2.30

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.12

## 0.2.29

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.11

## 0.2.28

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.10

## 0.2.27

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.9

## 0.2.26

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.8

## 0.2.25

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.7

## 0.2.24

### Patch Changes

- @milaboratories/pl-client@3.1.1
- @milaboratories/pl-middle-layer@1.55.6

## 0.2.23

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.5

## 0.2.22

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.4

## 0.2.21

### Patch Changes

- Updated dependencies [96b0516]
  - @milaboratories/pl-client@3.1.0
  - @milaboratories/pl-middle-layer@1.55.3

## 0.2.20

### Patch Changes

- @milaboratories/pl-client@3.0.0
- @milaboratories/pl-middle-layer@1.55.2

## 0.2.19

### Patch Changes

- @milaboratories/pl-middle-layer@1.55.1

## 0.2.18

### Patch Changes

- Updated dependencies [904ebd9]
  - @milaboratories/pl-middle-layer@1.55.0

## 0.2.17

### Patch Changes

- @milaboratories/pl-middle-layer@1.54.7

## 0.2.16

### Patch Changes

- Updated dependencies [de415f7]
  - @milaboratories/pl-client@3.0.0
  - @milaboratories/pl-middle-layer@1.54.6

## 0.2.15

### Patch Changes

- Updated dependencies [f1089db]
  - @milaboratories/pl-middle-layer@1.54.5

## 0.2.14

### Patch Changes

- Updated dependencies [9f5e086]
  - @milaboratories/pl-middle-layer@1.54.4

## 0.2.13

### Patch Changes

- Updated dependencies [6dc9e0d]
  - @milaboratories/pl-middle-layer@1.54.3
  - @milaboratories/pl-client@2.18.5

## 0.2.12

### Patch Changes

- @milaboratories/pl-client@2.18.4
- @milaboratories/pl-middle-layer@1.54.2

## 0.2.11

### Patch Changes

- @milaboratories/pl-middle-layer@1.54.1

## 0.2.10

### Patch Changes

- Updated dependencies [74a2ffa]
  - @milaboratories/pl-middle-layer@1.54.0
  - @milaboratories/pl-client@2.18.3

## 0.2.9

### Patch Changes

- Updated dependencies [0da8bdc]
  - @milaboratories/pl-middle-layer@1.53.3

## 0.2.8

### Patch Changes

- @milaboratories/pl-middle-layer@1.53.2

## 0.2.7

### Patch Changes

- @milaboratories/pl-middle-layer@1.53.1

## 0.2.6

### Patch Changes

- Updated dependencies [cfee265]
  - @milaboratories/pl-middle-layer@1.53.0
  - @milaboratories/pl-client@2.18.2

## 0.2.5

### Patch Changes

- @milaboratories/pl-client@2.18.1
- @milaboratories/pl-middle-layer@1.52.1

## 0.2.4

### Patch Changes

- Updated dependencies [6078a1d]
- Updated dependencies [ccb1a70]
  - @milaboratories/pl-middle-layer@1.52.0

## 0.2.3

### Patch Changes

- Updated dependencies [d59f5fe]
  - @milaboratories/pl-middle-layer@1.51.0
  - @milaboratories/pl-client@2.18.0

## 0.2.2

### Patch Changes

- Updated dependencies [5b83cd7]
  - @milaboratories/pl-middle-layer@1.50.1

## 0.2.1

### Patch Changes

- Updated dependencies [220275d]
  - @milaboratories/pl-middle-layer@1.50.0

## 0.2.0

### Minor Changes

- 698fdbb: Add pl-cli: CLI tool for Platforma server state manipulation

  New CLI tool with the following commands:

  - `pl-cli project list` — list all projects
  - `pl-cli project info` — show project details
  - `pl-cli project duplicate` — duplicate a project with auto-rename
  - `pl-cli project rename` — rename a project
  - `pl-cli project delete` — delete a project
  - `pl-cli admin copy-project` — copy project between users (controller auth)
  - `pl-cli admin user-list` — list user roots on server

  All commands support `--format text` (default) and `--format json` output.
