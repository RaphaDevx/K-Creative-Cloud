# Iteration 0004 verification — 29 November 2026

**Completed:** Studio 0.4.2 with native editor 0.2.0 is signed, notarized and published on R2. Public DMG/ZIP bytes and packaged launcher independently verified. See PUBLIC-RELEASE.json. Earlier boundary/activation paragraphs below describe historical states.

## Native source and integration

- `scripts/check-native.sh`: formatting, locked headless tests, desktop Clippy with warnings denied, and locked desktop tests passed. **74 distinct Rust tests**, run with and without desktop support, not counted twice. Fourteen new live/MCP/reversal tests include real TCP transport, wrong credentials, malformed/oversized requests, expired queued requests, session revocation, revision/scene conflicts, attribution, selective reversal and actual stdio MCP subprocess framing.
- Independent `jsonschema` validation of the advertised MCP schema passed, with valid operation controls and rejected missing-action, invalid primitive, missing-ID and arbitrary-shell inputs.
- Four Node launcher/build-guard tests passed. Six existing scoped-handover helper tests passed.
- Desktop preflight and scoped whitespace checks passed. The release executable is intentionally absent locally: production compilation belongs to K-Dev.

## Real GUI evidence (Linux/Xvfb/software GPU)

- Live collaboration: `artifacts/gui-collaboration/run-96a9ebe8bf/result.json`. Real pointer/keyboard input plus authenticated bridge commands establish live scene updates, history browsing without pausing, automatic pause on an edited inspector draft, applied user edits, stale-command rejection, fresh resumed AI work, selective reversal preserving the user's other object edit, stopped-session rejection and compact layout. Revision 5 persisted the reversal and correct AI actor metadata.
- **Actual local Codex provider**: `artifacts/gui-codex/run-d734850449/result.json`. Prompt entered and started through the GUI using the existing Codex login; inspect + apply produced exactly one sphere in the same scene. A real save independently confirms revision 2, actor `ai:codex`, and command `{"action":"add","primitive":"sphere"}`. No mock model is used in this check.
- Existing GUI smoke: `artifacts/gui-smoke/run-810dc959b8/result.json`, revision 5, transformed/renamed/extruded mesh, Undo/Redo, unsaved modal, persistence, compact layout and branding.
- Modeling: `artifacts/gui-modeling/run-b357a6bd16/result.json`, point/edge edits, inset, subdivision and Undo/Redo preserved; 40 subdivided faces.
- Translation: isolated final `artifacts/gui-translation/run-171ec60e8c/result.json`, real preview/drag, Escape cancellation, one revision per released drag and Undo/Redo to revision 8; shared 3 m spacing retained. An earlier concurrent software-GPU run observed the saved revision before mouse-release processing completed. The isolated run passed; no extra commit/Undo assertions were removed.
- Opt-in packaged GUI smoke executed locally and reports Vulkan, 8 actual viewport paint callbacks, one scene object, and active live bridge. **This is not Mac/Metal evidence.** The prepared Mac hook requires Metal explicitly.

## Defects found and corrected

The egui RGB widget normalized floating-point values even when idle, causing a false edited-draft pause after an AI color change. It now writes the draft only on an actual widget change. MCP initially advertised command items too loosely; full discriminated schemas now require the action and operation-specific fields. Invalid requests are also surfaced in the visible agent log. The provider check passed after these corrections. Public model messages are shown; private reasoning/raw provider events are not dumped.

## Release boundary

Native scene functionality is verified locally. Mac compilation/Metal, packaging, Apple signing/notarization and public R2 verification remain required and **unmet**. Current K-Dev worker source inclusion is desktop/studio only and its config is captured at Core startup. The explicit source/prebuild change and concrete builder/publication steps are in KDEV-WORKER-CONFIG.json and RELEASE-HANDOFF.md. This project session does not start/restart Dashboard, perform SSH/local production builds, or upload arbitrary binaries around that workflow.

The prepared package is Studio 0.4.2 with native editor 0.2.0; it has not been advertised as publicly available. Existing unrelated brand staging and pending work outside the handover scope must be preserved. The desktop wrapper already had pending release/security/dependency work at the start; required current wrapper configuration and portable backend preparation are included in the reviewed handover scope, without claiming their Mac release has passed.

## Executed source handover

K-Dev returned HTTP 200 for signed commit `3f32b34f184a7cec3bc7f90cbdeaafe1a04220fe`, 35 intended files pushed to `kdev`. Independent post-handover checks confirmed the signature header, exact committed path set, remote `main` matching the source commit, and identical staged blob IDs/modes for all 122 unrelated staged paths. Public receipt: DELIVERY.json. Source delivery does not satisfy the Mac/R2 release gate.

## Builder activation preparation

The native source route is now signed in the K-Dev repository as `5c12cca05ede08af6852d5d4d5530b5cb1c5ca6a`. Config parser and source-path/resource/exclusion checks passed; all unrelated project settings and pending Omni Notes hunks were independently preserved. The scoped helper gained reviewed index-patch staging and Mac build-spec forwarding, with **8 passing helper tests**. Host activation remains blocked by actual OS sudo permissions, independently of the user's granted approval. See RELEASE-HANDOFF.md. No Mac build or R2 release is claimed.

## First Mac candidate findings

Candidate `86379d0f1b3df521` stopped on missing FFmpeg in the worker PATH; the build hook now discovers the user-owned native media prefix and runs the existing pinned preparation script if needed. The official FFmpeg source archive was independently downloaded and its SHA-256 matched the existing pinned digest. Launcher/build guard tests still pass.

Candidate `9e32441092c449f0` built the portable backend but detected two TCP transport fixture failures on macOS. Accepted sockets may inherit nonblocking mode on BSD, unlike Linux. The connection worker now explicitly selects blocking I/O before installing bounded timeouts, and client frames are written as a single bounded buffer. A new regression forces a nonblocking accepted socket and delivers a fragmented JSON line: it failed with the same EOF before the fix and passes after it. Stop-test draining now waits for the queued response rather than assuming an 80 ms network delivery. Reference: https://man7.org/linux/man-pages/man2/accept.2.html . Format, Clippy, **75 distinct Rust tests** in both feature configurations, and independent MCP schema checks pass locally. No Mac result is inferred from those local checks.

The corrected transport also passed the real GUI collaboration smoke again (`run-455d440561`): live updates, own inspector edit, pause/resume, stale rejection, selective reversal and stopped-session guard all passed with the expected persisted revision 5. The GUI fixture now waits for the observed model revision and saved-file revision instead of assuming an input has already been processed after a fixed delay; it still sends each action once and retains all state assertions.

## macOS candidate passed; R2 transport correction

Candidate 0553691034cc9c8b passed **75 Rust tests on macOS**, actual native Metal rendering (8 paints), live bridge startup, application and DMG signature checks, Apple notarization (Accepted), staple validation and Gatekeeper. An independently downloaded ZIP matched its worker SHA-256 and verified arm64 executable mode/header, stable bundle ID/version, and the actual native launcher code inside app.asar. See MAC-CANDIDATE.json. Minimum macOS in the packaged Info.plist is 13.0.

The attempted R2 publication failed with HTTP 413 in the legacy Cloudflare REST upload path. The feed was withheld and no artifacts were uploaded. Platform fix 2dd2affa3dbb709c4a4188ab5fccbb1839ba2fed changes uploads to a streaming, payload-hashed SigV4 S3 PUT, using existing service credentials. Twelve tests pass, including independent curl signature equivalence, streaming over the REST gateway-size threshold, unverified-token rejection, and failed-upload/feed safety. A synthetic test identifier initially triggered gitleaks; the test now explicitly derives its fake identifier from public fixture text. The unchanged secret gate then passed. Activation needs the host operator's Core restart; public R2 verification remains open.

## Public release completed

After the user restarted Core (PID 20774), the signed streaming uploader published candidate 0553691034cc9c8b through the mandatory K-Dev publication API. Receipt: done, all three objects uploaded at 2026-11-29T22:34:14.718Z. Canonical public latest-mac.yml reports 0.4.2. Both public packages were downloaded in full; byte counts, SHA-512 against the public feed and SHA-256 against worker metadata match. Public ZIP inspection reconfirmed executable arm64 native binary, bundle identity/version, macOS 13.0 minimum and actual launcher/preload/main in app.asar. PUBLIC-RELEASE.json records the results. Download metadata changes only k-creative; Intel remains explicitly 0.2.9. No website deployment is claimed. All five release gates are met.
