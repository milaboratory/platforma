---
"@milaboratories/columns-collection-driver": patch
"@milaboratories/pl-model-common": patch
"@platforma-sdk/model": patch
---

A final columns collection reads its column specs and builds its spec frame once per host bindings object, and every later query through the same object reuses them. The middle layer passes one such object per render. The frame is released with the collection handle, or when a query comes through another bindings object. Before, each query rebuilt both, so a table that matches many rules on thousands of columns spent most of its rule time on that setup. `ColumnsCollectionDriverHost` states the rule: one bindings object resolves each id to one spec.
