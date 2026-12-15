# pl-verify

`pl-verify instance` checks that an installed Platforma instance works (MILAB-7534). It is built
on the client of the Desktop App, so it connects exactly like the Desktop App. It talks to the backend
and the storage; with `--kubeconfig` it also reads the cluster of the backend through `kubectl`.

Spec: `specs/operations/2026-11-23-instance-verification/` in the product repo.

```
pl-verify instance --url https://platforma.example.com
pl-verify instance --url ... --json
pl-verify instance --url ... --user ann                # sign in a real LDAP or htpasswd user too
pl-verify instance --url ... --sso-user                # sign in a real SSO user in the browser
pl-verify instance --url ... --kubeconfig ~/.kube/config [--namespace platforma]
pl-verify instance --url ... --snapshot before.json   # the updater, before an update
pl-verify instance --url ... --before before.json     # the updater, after an update
```

The result is PASS, PASS with warnings, or FAIL; exit code 0 or 1. `--json` gives `ok`, `failed`,
`warnings` and `skipped`.

verify signs in as the verification account `platforma-verification` (D13), with no key and no
password. The backend lets it in only for two hours after the backend starts (an update restarts the
backend); restart the backend to verify later. Each sign-in resets the account, and the backend deletes
it when the two hours end. verify reads the health readings of the backend (free space of the volumes,
unclean stops) and the instance statistics from the instance statistics context.

The Desktop App uses the library: `verifyInstance({ url, userNetwork: true, logger })`.

The compute checks render the templates of the verification workflow (D15), from
`@platforma-sdk/pl-verify-workflow` (`tools/pl-verify-workflow`): one job on each queue of the runner
(the heavy queue only at install, not with `--before`), an asset, a wasm call, a file written and read
back, a live job log, a job that is cancelled, and a command that fails on purpose. The software comes
from `software-small-binaries` and `software-test-utils`.

Each check has a stable ID (`INS-*`). A check that is not built yet says SKIPPED with that reason, never
PASS.
A check whose reading this backend does not write says SKIPPED too. `pendingInstanceChecks()` lists
the checks not built.
