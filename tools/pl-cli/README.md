# @platforma-sdk/pl-cli

Command-line client for a Platforma Backend: projects, admin operations and maintenance.

```sh
npx @platforma-sdk/pl-cli --help
pl-cli <command> --help
```

Give the Backend address with `-a, --address` or `PL_ADDRESS`. After `pl-cli login`, commands
without an address use the address of the default session (see [Sessions](#sessions)).

## Sign In

Sign in one time with `pl-cli login`. pl-cli stores the session. Later commands to the same Backend
use the stored session and do not ask for credentials.

`pl-cli login` and stored sessions need **Backend v3.6.0 or newer**. On an older Backend,
`pl-cli login` stops with a message before it asks for credentials, and commands without
credentials stop with the same message. Give `--user` and `--password` with each command: this
works with older Backends too. `pl-cli login --list-methods` works with all Backends.

You always select the login method (identity provider, password or token method) by its ID.
pl-cli never selects one for you. First show the methods of the Backend:

```sh
pl-cli login -a https://platforma.example.com --list-methods
```

```
ID           KIND   TITLE          ISSUER
-----------  -----  -------------  ------------------------
corp-sso     sso    Corporate SSO  https://corp.example.com
ldap         basic  LDAP
```

Then sign in with one of them:

```sh
pl-cli login -a https://platforma.example.com --method corp-sso   # SSO in the browser
pl-cli login -a localhost:6345 --method ldap -u alice             # pl-cli asks for the password
pl-cli project list                                               # uses the default session
```

### SSO

`pl-cli login` uses the same flow as the Desktop App:

1. pl-cli gets the SSO settings and a one-time nonce from the Backend.
2. pl-cli listens on `127.0.0.1`, on the first free redirect port that the Backend advertises.
3. pl-cli opens the sign-in page of the identity provider in the browser and prints its URL.
   With `--no-browser`, pl-cli only prints the URL.
4. The identity provider sends the browser back to `http://127.0.0.1:<port>/callback` with a code.
5. pl-cli exchanges the code for tokens (PKCE, S256). It sends the client secret only when the
   Backend gives one (confidential clients, for example Google).
6. pl-cli sends the token response to the Backend and gets a Platforma token.

The browser must reach the redirect port on the computer where pl-cli runs. When you work on a
remote host over SSH, forward that port (for example `ssh -L 8085:127.0.0.1:8085 host`), or run
`pl-cli login` on your own computer through an SSH tunnel to the Backend.

`pl-cli login` waits 300 seconds for the sign-in. Change this with `--timeout <seconds>`.

### Login Options

| Option                      | Result                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `--method <id>`             | Required. The login method with this ID. Without it, pl-cli shows the methods and stops     |
| `--list-methods`            | Shows ID, kind, title and SSO issuer of each method (`-f json` for JSON), then stops        |
| `-u, --user <login>`        | Login for a password method (static user list, LDAP). pl-cli asks for it if it is not given |
| `-p, --password <password>` | Password, or the token of a token method. pl-cli asks for it (hidden input) if not given    |
| `--no-browser`              | SSO: only print the sign-in URL                                                             |
| `--timeout <seconds>`       | SSO: how long to wait for the sign-in (default 300)                                         |

`--user` and `--password` do not select the method; they only give the credentials for the
selected password or token method.

If the Backend needs no authentication, `pl-cli login` says so and stores nothing.

Credentials in the address URL (`-a http://alice:password@host:6345`) count as `--user` and
`--password` for the selected method. pl-cli never stores or prints them: the session file, the
messages and `pl-cli session list` show the address without them.

## Credential Precedence

For each command, pl-cli selects credentials in this order:

1. The Backend requires no authentication: anonymous access.
2. `--admin-user` with `--admin-password` (admin commands), or `--user` with `--password`
   (`PL_ADMIN_USER`/`PL_ADMIN_PASSWORD`, `PL_USER`/`PL_PASSWORD`): pl-cli signs in with them.
   It does not read or change stored sessions.
3. `--admin-user` or `--user` without a password: the stored session of that login.
4. No credentials: the current stored session of the Backend instance.

Without `--address`, the address comes from the default session, and rules 3 and 4 use its
instance (rule 4: the default session). Admin credentials with a password need `--address`.

If no rule applies, the command stops and tells you to run `pl-cli login` or
`pl-cli session select`.

Credentials in the address URL (`http://alice:password@host:6345`) count as `--user` and
`--password`. Environment variables count as the flags. Thus a `PL_USER` or `PL_ADMIN_USER` in
your shell selects the stored session of that login, and `PL_USER` with `PL_PASSWORD` bypasses the
stored sessions. When pl-cli takes credentials from the environment, it prints a one-line note to
stderr.

Admin commands accept the stored session of an admin user. The Backend checks the role.

## Sessions

pl-cli keys a session by the **instance ID** that the Backend returns in its ping answer, not by the
address. Several Backends can answer on the same local address, for example through SSH tunnels.
Before each command, pl-cli pings the address, reads the instance ID and selects the session of that
instance.

One instance can have sessions of several logins. pl-cli marks two kinds of session:

- The **current** session of an instance: commands with `--address` and without credentials use
  the current session of the instance at that address.
- The **default** session (one for all instances): commands **without** `--address` use it. pl-cli
  pings the address stored in the default session and uses the session only if the Backend there
  has the same instance ID. If not (for example, an SSH tunnel now points to another Backend),
  the command stops and sends no token.

A new `pl-cli login` and `pl-cli session select` make the session both the current session of its
instance and the default session. When you remove a session, it stops being current and default;
pl-cli does not switch to another login without your command.

The default session stores the address as `scheme://host:port` only. If you need address options
(for example `?http-proxy=…`), give `--address` with each command.

| Command                                          | Result                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `pl-cli session list [-f json]`                  | Shows default, current, instance ID, login, address, login method, expiry. No tokens |
| `pl-cli session select <login> -a <address>`     | Makes the session of `<login>` current on that Backend and the default session       |
| `pl-cli session remove <login> -a <address>`     | Removes the session of `<login>`                                                     |
| `pl-cli logout [-a <address>] [--login <login>]` | Removes the default session, or the current session (or `<login>`) of that Backend   |

pl-cli does not send a stored token to an instance other than the one that issued it (the `iss`
claim of the token). `pl-cli login` stores nothing if the token is not for the instance of the
ping answer. If the full connection reports another instance ID than the ping, the command stops.

The instance ID is not a proof of identity: any server can return any ID. Only TLS (`https://`
addresses) authenticates the server. Use `https://` when the connection leaves your computer,
or use an SSH tunnel.

`session select` and `session remove` also accept `--instance <id>` instead of an address. Use it
when the Backend is not reachable.

`logout` removes the session from the file only. The Backend has no call to close a session, so
the token stays valid on the Backend until it expires.

### What pl-cli Stores

pl-cli stores only the Platforma token that the Backend issues. It never stores a password or the
tokens of the identity provider. For SSO sessions, the Backend keeps the refresh token of the
identity provider and uses it when it renews the Platforma token.

### Session File

The file is `~/.platforma/pl-cli.sessions` (JSON). Set `PL_CLI_SESSIONS_FILE` to use another path.

- On Linux and macOS, the file has mode `0600`. If pl-cli creates the directory, the directory has
  mode `0700`. If the file has a wider mode, pl-cli changes it to `0600` and shows a warning.
- If the directory exists and other users can write to it, pl-cli shows a warning: they could
  replace the file.
- On Windows, Node.js cannot set these modes. The file is in your user profile, where by default
  only you and administrators can read it.
- Each change takes the lock file `pl-cli.sessions.lock`, so that two pl-cli processes do not lose a
  change. A lock older than 30 seconds is removed as stale.

Format (version 1):

```json
{
  "version": 1,
  "default": { "instanceId": "<instance ID>", "login": "alice" },
  "instances": {
    "<instance ID>": {
      "current": "alice",
      "sessions": {
        "alice": {
          "login": "alice",
          "address": "https://platforma.example.com",
          "token": "<Platforma JWT>",
          "loginMethod": { "id": "sso", "kind": "sso" },
          "createdAt": "2026-12-02T10:00:00.000Z",
          "updatedAt": "2026-12-02T10:00:00.000Z"
        }
      }
    }
  }
}
```

### Expiry and Renewal

- When the token is past half of its lifetime, pl-cli renews it before the command, as the Desktop
  App does, and saves the new token.
- When the token has expired, pl-cli does not send it. It tells you to run `pl-cli login`.
- When the Backend refuses the token (for example, the SSO session ended at the identity provider),
  pl-cli tells you to run `pl-cli login`.

## Snapshots

An admin starts a snapshot create with `pl-cli admin snapshot create`. The command prints the
snapshot ID and exits; the create runs on the Backend. With `--watch`, the command prints the
progress until the create ends:

```sh
pl-cli admin snapshot create --description "before the upgrade" --watch
```

```
S0A1B2C3
2026-12-15 10:00:00Z  Running           the create runs
2026-12-15 10:00:00Z  WaitingForInputs  waits for the deletion guardrails
2026-12-15 10:00:02Z  Running           dumps the DB
2026-12-15 10:00:09Z  Completed         dumps the DB
2026-12-15 10:00:09Z  Running           backs up the work files
DB dump size: 1048576 bytes
2026-12-15 10:03:41Z  Completed         backs up the work files
2026-12-15 10:03:41Z  Completed         the create runs
Snapshot S0A1B2C3 is ready.
```

`pl-cli admin snapshot watch <snapshot-id>` follows a create that another command started. If you
stop a watch, the create goes on. Both commands exit with code 1 when the create fails.

With `-f json`, each line is one JSON object: first `{"snapshotId": …}` (`create` only), then one
object for each state of the create.

One create runs at a time: a second one fails with `a snapshot create already runs`. The Backend
must advertise the `snapshotCreate:v1` capability.

## Library Use

`createPlConnection` (exported by the package) uses the same precedence and the same session file.
Give `sessionStore: null` to use only explicit credentials, without reading or writing the file.
Give `sessionStore: new SessionStore(path)` to use another file.
