---
"@milaboratories/pl-mcp-server": minor
---

New tools `create_project_from_template` and `list_templates`.

- `create_project_from_template` creates a project from a template file (`templatePath`, the `template-v1` YAML `export_project_template` writes) or from a template of the application's list (`templateId`), through the middle-layer calls the application's own Create Project from Template makes: `createProject` + `applyTemplateToProject` for a file (the project is deleted again when the template places nothing), `createProjectFromTemplate` for a stored template. All or nothing: when any block cannot be created no project is left and the error names every entry (id, kind, reason). The result gives `projectId`, `label`, the blocks (`blockId`, `entryId`, `kind`, `label`, `blockPack`, `readiness`) and the import file handles of the params that do not resolve on this computer (a local file of another computer, a storage this connection lacks).
- `list_templates` lists the stored templates with their `templateId`, paged and narrowed by label.
- New optional callback `templateBlockPackProvider`: where the blocks of a template come from, the application's registries. Without it, kinds are resolved in the central block registry.
