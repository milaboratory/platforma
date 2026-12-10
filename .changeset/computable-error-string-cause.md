---
"@milaboratories/computable": patch
"@milaboratories/helpers": minor
---

Computable errors now carry the text of a thrown string (or any other non-Error value) in their message instead of "undefined". The text of a thrown value is now available as `thrownMessage` in `@milaboratories/helpers`, which computable uses.
