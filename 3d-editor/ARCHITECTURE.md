# 3d-editor architecture

## Intent & Constraints

Independent Rust-authored 3D application. The user explicitly chooses a long-term native replacement over relying on Blender as its implementation. First milestone is an editable polygon scene, not modeling/animation/rendering parity. No Blender, Python or JavaScript process is required to open, edit or save a scene. OS window/GPU drivers remain platform dependencies.

## Dependency & Contract Matrix

| Component | Authority | Dependencies |
|---|---|---|
| scene / mesh | versioned objects, transforms, topology and materials | serde, glam, UUID |
| commands | validated grouped mutations, journal, undo/redo | scene |
| persistence / OBJ | atomic scene files, bounded interchange | scene |
| camera | orbit/pan/zoom, projection, ray picking | glam, scene |
| branding | application identity only, external JSON profile | serde |
| renderer | wgpu depth-tested viewport, flat lighting and grid | eframe/egui-wgpu |
| ui | startup, scene tree, inspector, commands and history | shared Rust model |

```mermaid
graph TD
  GUI[Native egui UI] --> Commands[Typed Rust command groups]
  CLI[Headless CLI] --> Commands
  Commands --> Document[Scene document + operation history]
  Document --> Files[Atomic scene3d / OBJ]
  Document --> GPU[wgpu viewport]
  Brand[Brand profile JSON] --> GUI
```

## Invariants

One authoritative scene model for headless and GUI. No UI-only mutation of geometry. Preview gestures produce one committed undo group. Failed batches leave scene/history/revision unchanged. Revisions increase across undo/redo. Persistent history records user-declared actor/task and observed object differences, not model reasoning or authenticated identity.

Iteration 0002: selection.rs handles pixel-space vertex/edge picks with transformed scene geometry and surface occlusion; renderer markers do not change document state. Inset is centroid-factor interpolation, subdivision is linear and reuses shared edge midpoints. Point/edge movement triangulates affected polygons in the same validated command to retain planar faces; the journal captures topology changes. Whole-mesh subdivision clears transient element selection because face/edge indices change. Stable element IDs, element multiselection and distributed selection remain future contracts.

Editor document is a new specialized native source, not a second mirror of creative-core's flat layer/note schema. Suite membership/references later wrap this native document via stable IDs and versioned artifacts. Do not automatically migrate or overwrite old .blend assets. No live Suite graph integration is claimed in v0.1.

Brand profile controls launch presentation, mark, application title, accent and workspace signature; it never changes object materials, saved geometry or imported art. Neutral default name is exactly `3d-editor`. No mandatory timed splash or artificial startup delay. Distinctive brand may later occupy the start hero and one persistent identity anchor while controls and content stay readable.

## Refactoring Guides

Changed commands require schema/file compatibility tests, headless and UI updates. New mesh operations need geometric validation and export fixtures. Renderer must draw from validated scene geometry; no separate render-only object state. Changing the scene file schema requires explicit version handling and migration. Plugin/mobile/distributed collaboration are future milestones, not implied by eframe portability.

Iteration 0003: `object_selection` holds ordered transient object IDs with the last retained ID active. Shift toggles visible objects; Ctrl/Cmd+A selects all visible objects. Entering an element mode collapses to the active object. `manipulation` implements analytic projected world-axis handles and immutable ray/axis drag snapshots. The viewport renders a validated preview clone during a drag; release commits one `TranslateObjects` command, Escape commits nothing, and a changed revision rejects the drag. Relative displacement snapping preserves inter-object spacing. Group translate/duplicate/remove commands validate all IDs and apply atomically, including the 256-object capacity. Rotation, scale and local gizmos remain future work.

Iteration 0004: `live` queues bounded, authenticated localhost operations onto the GUI thread; `agent` supplies MCP stdio and an optional isolated local Codex runner. GUI ownership of Document is unchanged. Session/scene/revision guards and a pause/busy barrier reject outdated writes. User edits pause the agent; reading history does not. Selective reversal restores only touched objects whose current state still matches the recorded AI result, preserving independent later edits. It is a new journal entry with ordinary Undo/Redo. See ADR 0010. Mac delivery passed the K-Dev candidate gate with the expanded native source registry. Studio 0.4.2 bundles editor 0.2.0 for arm64/macOS 13+, signed and notarized; independently verified public R2 artifacts are recorded in iterations/0004/PUBLIC-RELEASE.json.
