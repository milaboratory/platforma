---
"@platforma-sdk/pl-cli": minor
"@milaboratories/pl-client": minor
---

pl-cli: add `login`, `logout` and `session list|select|remove`. `login` needs `--method <id>` (SSO with the same PKCE flow as the Desktop App, or a password/token method); `login --list-methods` shows the login methods of the Backend. Commands use the stored session of the Backend instance when no credentials are given; sessions are keyed by the instance ID from the ping answer. Without `--address`, commands use the default session (set by `login` and `session select`): its stored address, only if the Backend there has the same instance ID. `pl-cli login` and stored sessions need Backend v3.6.0 or newer; on older Backends give `--user/--password` per command. Library API: `createPlConnection` now uses stored sessions by default; give `sessionStore: null` for the old behaviour (explicit credentials only). pl-client: add `UnauthenticatedPlClient.refreshToken(token)` to renew a stored token without new credentials.
