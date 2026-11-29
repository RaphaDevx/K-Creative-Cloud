# K-Dev release handoff — K-Creative 0.4.2 / native 3d-editor 0.2.0

User explicitly authorizes finishing live AI editing and publishing the resulting Mac app on R2.

## Prepared in the project

- Native GUI: real shared document, MCP tools, Codex prompt runner, attributed commands and object changes, pause/resume/stop, automatic pause on user edits, safe selective reversal.
- Studio: native-editor menu/dashboard launcher and packaged resource; stable bundle identity/updater retained.
- `desktop/scripts/prepare-native.cjs`: `beforePack`, runs the correct portable-backend preparation, native Rust tests, release compile, CLI scene/OBJ roundtrip and actual GUI startup with Metal + >=8 viewport paints. Fails if native source is missing; never silently publishes an old Studio-only package.
- Source inclusion candidate: `KDEV-WORKER-CONFIG.json` in this directory. Merge **only projects.kcreative** into the existing Dashboard/config/worker.json. Preserve all unrelated K-Dev config changes. It expands the current project; no new project/signing identity is required.
- Hook depends on the already pending portable backend build fixes in `desktop/scripts/build-backend.sh`, associated media preparation script and current studio spec/requirements. Existing unrelated brand staging remains untouched.

## Required builder work

1. Apply the reviewed existing-project source-inclusion/prebuild change from KDEV-WORKER-CONFIG.json in the K-Dev session, following Dashboard AGENTS.md. The current running Core captures worker config at startup; a file edit alone does not update the live registry. Coordinate its activation in the K-Dev session. Do not interrupt existing worker jobs.
2. Build through POST /api/handover with project kcreative, build.platform mac, build.profile production. This API creates a candidate (publish defaults false). Project checks must stay green.
3. Require the native check token NATIVE_EDITOR_MAC_CHECK_PASSED in the worker log, then signing/notarization and normal candidate gates. The native smoke is initial Metal/viewport/bridge evidence; it does not certify Mac accessibility or all native dialogs.
4. Publish the passed candidate through POST /api/worker-jobs/<id>/publish. User publication authorization is already present in this conversation. Do not issue an old candidate or change safety gates to get a pass.
5. Independently download new R2 metadata and package, verify actual hashes/sizes, then update download-page/releases.json to the published version/architecture. Do not advertise the source version before the public artifact exists. Keep older Intel download explicitly older unless a current Intel package is actually built and verified.

No direct SSH/local production builds, git commit/push or ad-hoc R2 uploads are authorized by the repository workflow. Public release remains an unmet gate until its actual worker result and R2 bytes are verified.

## Activation attempt — 29 November 2026

The user explicitly approved completing the K-Dev-side activation and R2 publication in this session. The existing worker project's source/prebuild change is installed, parser-validated and independently signed/pushed through K-Dev as `5c12cca05ede08af6852d5d4d5530b5cb1c5ca6a`. Only the kcreative hunk was staged via an isolated-index patch; pre-existing Omni Notes working changes and all other project settings remain untouched.

No active worker jobs were present; the Mac worker was online, on AC and in a GUI session. Source-route checks passed. A broader pre-existing desktop-project test fails on an unchanged Omnisphere include expectation (`desktop-updates`); that unrelated fixture was not changed to hide the failure.

The documented `kdev restart` command cannot execute as chad: sudo requires a password and the permitted sudo command list does not authorize running as raphael. Direct user-systemd access also returns Permission denied. Do not work around that account boundary or request a password in chat. A host operator must run **`kdev restart` as raphael** once. Existing agent sessions are separate and should not be restarted.

After activation, add the actual restart/build-request evidence to DELIVERY.json and deliver it with `scripts/scoped_handover.py --manifest iterations/0004/SCOPE.json --build-platform mac --build-profile production ... --execute --exclusive-git-window` using paths appropriate to the working directory. This invokes the mandatory handover API with the build specification and creates a candidate. The helper now supports a reviewed `--index-patch` for isolated configuration hunks and restores staging even when a structured signed commit receipt reports a later build failure. Eight helper tests pass. Then follow the candidate validation/publication and R2 checksum steps above. No build was enqueued under the obsolete running registry and no old artifact was uploaded.
