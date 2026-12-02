---
"@milaboratories/pl-model-common": minor
"@platforma-sdk/model": minor
"@platforma-sdk/workflow-tengo": minor
---

Experiment designs as result-pool objects

A block can publish an experiment design as its own object, and an analysis block can pick
one the way it picks a dataset. The design carries the tensors derived from its graph
(trajectories, partitions, panels, recurrence) and the names meant for a reader; it carries
no edges, so nothing downstream has to learn the graph vocabulary.

- `pl-model-common`: the spec and data types; `DesignTensorLocalKey`, a tensor inside one
  design, which every reader of the data takes (`designTensorKeys`, `designTensor`,
  `designTensorLabel`, `designSamples`, `designTensorSamples`); `designAnalyses`, which groups
  the tensors an analysis block runs in one pass, with `designFactors` for the columns that tell
  one group's members apart; and `DesignTensorId` (a design's pool address plus a local key)
  with its create, parse and guard functions, for a choice that leaves the design.
- `@platforma-sdk/model`: `ExperimentDesign` with the `ref` a block stores and the `id` a
  `DesignTensorId` carries, `experimentDesign(ref)`, `listExperimentDesigns()` and
  `deriveExperimentDesignOptions()` for a block model.
- `workflow-tengo`: `experiment-design.publish({ label, sampleAxis, data })`, and
  `ID_DOMAIN` for the publisher's own design id.
