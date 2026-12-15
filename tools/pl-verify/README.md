# pl-verify

`pl-verify instance` checks that an installed Platforma instance works (MILAB-7534). It is built
on the client of the Desktop App, so it connects exactly like the Desktop App. It talks only to the
backend and the storage, never to Kubernetes or the cloud: the cluster is checked by `verify infra`.

Spec: `specs/operations/2026-11-23-instance-verification/` in the product repo.

```
pl-verify instance --url https://platforma.example.com    # as platforma-verification
pl-verify instance --url ... --user ann --auth-provider ldap --json
pl-verify instance --url ... --auth-provider sso        # sign in as an SSO user in the browser
pl-verify instance --url ... --user ... --snapshot before.json   # the updater, before an update
pl-verify instance --url ... --user ... --before before.json     # the updater, after an update
```

The result is PASS, PASS with warnings, or FAIL; exit code 0 or 1. `--json` gives `ok`, `failed`,
`warnings` and `skipped`.

verify signs in as an ordinary user of the instance (D13): `--user <name>`, by default
`platforma-verification`, with the password from `PL_VERIFY_PASSWORD` or the prompt. `--auth-provider`
picks the sign-in method: the id the backend advertises, or `sso` (in the browser), `ldap` or
`htpasswd`; by default the default method of the backend. The installer makes `platforma-verification`
like the admin and keeps its password in the secret store of the cloud. The Desktop App passes
its own session. verify reads the health readings of the backend (free space of the volumes,
unclean stops) and the instance statistics from the instance statistics context.

The Desktop App uses the library: `verifyInstance({ url, userNetwork: true, signIn: { kind: "session", authInformation }, logger })`.

The compute checks render the templates of the verification workflow (D15), from
`@platforma-sdk/pl-verify-workflow` (`tools/pl-verify-workflow`): one job on each queue of the runner
(the heavy queue only at install, not with `--before`), an asset, a wasm call, a file written and read
back, a live job log, a job that is cancelled, and a command that fails on purpose. The software comes
from `software-small-binaries` and `software-test-utils`.

Each check has a stable ID (`INS-*`). A check that is not built yet says SKIPPED with that reason, never
PASS.
A check whose reading this backend does not write says SKIPPED too. `pendingInstanceChecks()` lists
the checks not built.
