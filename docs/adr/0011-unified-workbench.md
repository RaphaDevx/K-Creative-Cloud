# ADR 0011 — Workbench, shared asset catalogue and native companion

Accepted implementation direction, 30 November 2026.

The suite opens a workbench rather than immediately dropping the user into a photo editor. A persistent app rail, independent working windows, project-wide asset search and a visible 3D scene preview connect the existing specialist editors. Each editor retains its authoritative document/undo model; changing tabs must not recreate or duplicate an editable document. A scene preview is read-only and explicitly opens the Rust editor for changes.

The asset catalogue owns filesystem discovery, names/tags and collections only. It does not copy creative-core or Rust scene state. Roots are explicit. Symlinks and path escapes are rejected; source files are retained, name changes check the observed file version, and no overwrite/delete tool is exposed to AI. MIDI audition is a local synthesized preview of actual notes, not a claim of a full instrument rack.

Local inference uses the same allowlisted tools as manual operations. Model discovery and download precede inference; an HTTP endpoint or a protocol fixture alone never proves a model was run. Apple Foundation Models can be an optional on-device Swift provider on supported devices; Ollama supplies a separate optional desktop/server engine. No proprietary fine-tuning is required to define tool schemas.

The SwiftUI companion starts with native navigation, local asset metadata/files, previews and explicit server pairing. Offline actions remain local. A server URL does not imply automatic two-way document merge, remote rendering or desktop plug-in execution on iOS. Server binding remains loopback by default; remote use requires explicit authenticated gateway/origin configuration.

Native audio plug-ins run in a separate host adapter. Discovery, installed compatibility, actual load/render, editor UI and realtime transport are separate capabilities. Existing piano-roll/LMMS support is retained; FL Studio parity is not inferred from a plug-in browser or an adapter.
