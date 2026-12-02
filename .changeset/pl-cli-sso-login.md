---
"@platforma-sdk/pl-cli": minor
"@milaboratories/pl-client": minor
---

pl-cli: add `login` (SSO with the same PKCE flow as the Desktop App, or login and password), `logout` and `session list|select|remove`. Commands use the stored session of the Backend instance when no credentials are given; sessions are keyed by the instance ID from the ping answer. pl-client: add `UnauthenticatedPlClient.refreshToken(token)` to renew a stored token without new credentials.
