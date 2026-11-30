# Workbench verification — 30 November 2026

Implementation: signed K-Dev commits `ba827d4938dee7d0763c3cb17e9a17f9b90a88ff` and `0ba90086be357e2329ef0a6270211887cb5c1fd7`. All 122 unrelated staged paths were restored by the scoped handover helper. Desktop 0.5.0, native editor 0.3.0. Release receipt is recorded separately in DELIVERY.md after publication. K-Dev bundles the configured workspace paths at worker claim time; its archive SHA-256 is a separate provenance record, not a claim that the complete bundle equals a Git tree. Unrelated staging and working changes were preserved.

## Desktop and library

- Real Chromium, 1440 × 1100 desktop and 375 × 812 touch viewport: navigation, saved scene geometry, library name/tag/collection edits, physical rename and diacritics-insensitive search. No horizontal overflow. Closed mobile navigation is inert. Final mobile filter/search controls measure 44 px minimum height. Same audio iframe survives photo → audio switching; one audio instance remains.
- Embedded editor workflow: real project creation, note addition, BPM change to 128, photo/audio switching, project selection/export and Inspector availability. Tool panels can be hidden and restored without recreating the editor.
- Independent assistant route `/creative?assistant=1`: terminal and assistant visible, central editing surface hidden, no desktop horizontal overflow.
- Actual Electron 44.6.0 under isolated Xvfb: independent editor/AI windows, actual native fullscreen and window reuse. One physical/virtual display was available. Placement on a second display is covered by controller tests with real negative-coordinate bounds, not an actual two-monitor session.
- 13 Node tests passed: packaged backend startup/authentication, native editor launch and privileged window contracts.
- 18 Python tests passed: library names/tags/search, observed-revision checks, no-overwrite rename, symlink escape, live native-editor lease, real MIDI notes/controller events, remote authentication/origin confinement, inference validation and client-local tools with remote inference.
- Full `3d-editor/scripts/check-native.sh` passed with the supported Rust toolchain, including formatting, library/desktop checks, Clippy and tests. The system Cargo is too old for this lockfile; used `/home/raphael/.cargo/bin/cargo` with its matching toolchain.
- Real GUI collaboration regression passed: live changes, history without stopping AI, draft auto-pause, stale edit rejection, selective revert preserving manual edits and stopped-session revocation. Evidence: `3d-editor/artifacts/gui-collaboration/run-f19941a88e/result.json`.

Browser fixtures are disposable files under `/tmp/kcreative-workbench-check/projects`, not shipped demonstration projects. Screenshots and detailed test output are in `/tmp/kcreative-workbench-check/` (`desktop-final.png`, `mobile-final.png`, `assistant-final.png`, `electron-windows.json`, `node-final.log`, `python-final.log`, `rust-final.log`). These are local diagnostic artifacts and are not durable release downloads.

## Actual AI and plug-ins

- `LOCAL-AI-VERIFICATION.json`: downloaded Qwen 2.5 3B Q4_K_M, real CPU inference via Ollama 0.6.2, actual `search_library` result. This is not a protocol mock or a trained custom model.
- `NATIVE-LOCAL-AI-VERIFICATION.json`: real local model inspects and adds one sphere to the authoritative native scene as `ai:ollama`; persisted revision advances and existing geometry is preserved. Small models required simplified semantic tool schemas; arbitrary shell and model-provided document paths are unavailable.
- Server selection routes model discovery/start/download/inference to an explicitly paired HTTPS origin; tools continue to operate on the client library. The routing and failure boundaries have regression tests. A separate user's server has not been provisioned or tested end to end here.
- `PLUGIN-VERIFICATION.json`: real LSP Compressor Stereo VST3 through Pedalboard 0.9.26 in a disposable child process. Output samples differ from input, source hash is unchanged, two-second release tail is present. Tested Linux VST3 effect, not every vendor or platform, not a real MIDI instrument fixture.
- Plug-in support in this release is native offline audio/MIDI processing with parameters and preview. It is not a realtime multitrack insert engine, vendor editor window or FL Studio equivalent. The standalone historical K-DAW.app is not rebuilt by this Suite release.

## Native Apple companion

- Real Xcode build and three XCTest cases passed on the K-Dev Apple worker with an isolated iPhone 17 Pro simulator. Source is `desktop/apple-companion/`; universal iPhone/iPad SwiftUI target.
- Native local library/import/search/tags/collections and media/SceneKit previews; explicit authenticated server connection and model workflow. Foundation Models is conditionally compiled and runtime availability checked. No silent cloud fallback.
- This is a native app foundation, not a shipped TestFlight/App Store app or a desktop-equivalent 3D editor/DAW. On-device Apple Intelligence inference and actual iPad interaction were not established by simulator tests.
- The first candidate passed Swift but failed a native bridge oversized-request test due to a BSD TCP reset. Final source finishes the response and drains only a bounded remainder. Fourteen bridge tests pass locally; final Mac results belong to DELIVERY.md.
