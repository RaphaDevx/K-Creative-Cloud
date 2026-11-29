# ADR 0010 — Session-scoped live AI editing in the native 3D editor

Accepted, 29 November 2026. Extends ADR 0007 without changing the scene format.

## Decision

The open egui application is the only document authority. A bounded localhost JSON-line bridge queues authenticated requests to the UI thread. The same native binary exposes MCP stdio (`mcp --connect FILE`) with precisely two tools: inspect and apply. Scene identity, per-task session identity and expected revision are mandatory for writes. Actor attribution comes from the active session, not the client's actor string. Wrong credentials, obsolete sessions/scenes/revisions, busy editing, pause, stop and expired requests cannot mutate the document.

The connection descriptor lives in a newly created private temporary directory (0700; file 0600 on Unix). The bridge accepts at most four clients and eight queued requests, bounds message sizes, and checks request expiry again on the GUI thread. GUI draining is bounded per frame. It never accepts arbitrary Python, shell commands, scripts or filesystem destinations.

The optional local Codex task uses the user's existing login, an isolated working directory, ignored user MCP/rules configuration, read-only filesystem policy and disabled shell tools. Only editor3d inspect/apply are enabled and explicitly authorized for the task started by the user. MCP tool policy reference: https://learn.chatgpt.com/docs/extend/mcp . No global Codex configuration or credentials are changed/copied. Provider reasoning and raw event dumps are not displayed; public progress and actual commands are.

A local document edit, an edited inspector draft or a modeling gesture pauses the session. History browsing, object selection and camera navigation remain available. On Unix the runner's process group is suspended/resumed as well; all platforms enforce the document write barrier. Stop revokes the session before stopping its process group. Opening/replacing a document revokes the session. There is no automatic stale-command rebase.

History retains exact applied commands and object changes. A user may reverse one AI edit at object granularity only while every touched object still equals that edit's recorded after-state. Independent later object edits remain intact. Changes to touched objects are a conflict, even if they affect a different property. The reversal is itself journaled and undoable. This is single-process collaboration, not a distributed CRDT.

## Delivery

The editor remains a standalone Rust executable. K-Creative Studio exposes a launcher in its menu/dashboard and bundles the executable as a signed resource. The Studio updater retains its existing stable application identity. Closing Studio does not kill a native document with unsaved work.

The K-Dev `beforePack` hook builds/tests the native executable on the Mac worker, runs actual CLI persistence/export and a GUI smoke requiring Metal and at least eight viewport paint callbacks. Signing/notarization and publication stay with K-Dev. The reviewed worker source-inclusion change is stored in `3d-editor/iterations/0004/KDEV-WORKER-CONFIG.json`; the old desktop/studio-only source route cannot deliver this native editor. Public publication must wait for that route and its native checks, rather than uploading an old Studio-only package.
