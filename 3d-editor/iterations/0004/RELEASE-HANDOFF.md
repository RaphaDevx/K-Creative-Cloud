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
