---
"@milaboratories/pl-middle-layer": patch
---

Updating a block no longer runs out of memory when its storage is large, such as a table state saved with a few hundred samples. The model returned the storage inside an object that went through JSON, which made a second, escaped copy of the storage in the model's sandbox. The middle layer now reads each field of such a result on its own, so the storage is not copied.
