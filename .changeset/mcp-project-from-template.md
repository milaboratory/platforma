---
"@milaboratories/pl-mcp-server": minor
"@milaboratories/pl-middle-layer": minor
---

New tools `create_project_from_template` and `list_templates`; a project from a template file in the middle layer.

- `create_project_from_template` creates a project from a template file (`templatePath`, the `template-v1` YAML `export_project_template` writes) or from a template of the application's list (`templateId`), through the middle-layer calls the application's own Create Project from Template makes: `createProjectFromTemplateDocument` for a file, `createProjectFromTemplate` for a stored template. All or nothing: when any block cannot be created no project is left and the error names every entry (id, kind, reason). The result gives `projectId`, `label`, the blocks (`blockId`, `entryId`, `kind`, `label`, `blockPack`, `readiness`) and the import file handles of the params that do not resolve on this computer (a local file of another computer, a storage this connection lacks). Once the project is created the result always has its `projectId`: a step after the create that fails comes back as `blocksError`, `unresolvedFileHandlesError` or `announceError` with a `note`, not as an error.
- `list_templates` lists the stored templates with their `templateId`, paged and narrowed by label.
- New optional callback `templateBlockPackProvider`: where the blocks of a template come from, the application's registries. Without it, `create_project_from_template` creates nothing and says it is not available.
- `MiddleLayer.createProjectFromTemplateDocument(document, label, provider, options)`: creates a project from a parsed template document, all or nothing. Every entry is resolved and prepared before the project exists; when the apply reports a problem or throws, the project it created is deleted again. `createProjectFromTemplate` (a stored template) now goes through it, so an apply that throws no longer leaves an empty project either.
- `get_project_overview` gives each block's `readiness`, the same as `get_block_state` gives (it runs the model of each block on the page, a few milliseconds a block). When the page with whole readiness is over the result size limit, readiness messages are cut at 300 characters and `readinessClipped` is true.
