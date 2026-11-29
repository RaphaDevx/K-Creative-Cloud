# Cross-platform release: actual blockers and builder contract

Requested by user: the live-AI update for Mac Intel, Windows and Linux, plus Kaufmann Advisory publication. No extra release approval is needed. This is an incomplete delivery, not a completed cross-platform release.

## Measured environment (29 November 2026)

GET /api/workers returned one online, idle worker: builder-macbook, darwin, 1.14.0. No Windows/Linux worker is paired. GET /api/project-check/kcreative is green; that validates current Mac configuration, not other platforms.

K-Dev accepts electron-dmg/tauri-dmg and Apple/TestFlight jobs only (Dashboard/lib/jobs.js JOB_TYPES). The electron worker explicitly passes --arm64 (Dashboard/worker/kdev-worker.js runElectronDmg); worker-config only permits archs for tauri-dmg. Changing package.json to x64 alone cannot change that command. The project cannot use SSH/local production builds as a substitute: /storage/Public/K-Dev/AGENTS.md assigns platform-pipeline changes and production execution to the builder session.

## Mac Intel

K-Dev must support validated Electron architecture selection and artifact collection for both architectures, with explicit architecture/version/GUI evidence. Current collection takes the newest DMG/ZIP; simply building two architectures would lose one output. Resource builds must use matching x86_64 Python/PyInstaller, Rust editor, creative-core, FFmpeg/ffprobe and dependent dylibs. Cross-packaging an x64 Electron shell around current arm64 resources is not acceptable. The build hook currently compiles for the host and requires Metal. Require Intel GUI/live-bridge proof, signature checks, Apple notarization, stapling and Gatekeeper, then publish a correctly merged architecture update feed without dropping existing arm64 updates.

## Windows

A native Windows build/test worker and validated Windows job/publish route are needed. Project fixes required before the first candidate:

- desktop/scripts/prepare-native.cjs explicitly rejects every non-darwin platform.
- desktop/scripts/build-backend.sh assumes a Unix venv/bin/python, native executable names without .exe and a bash toolchain.
- desktop/package.json resource sources reference k-creative-server, creative-core and 3d-editor without Windows suffixes. main.js and native-editor.js already expect .exe on Windows, so packaging must match those paths.
- studio/server.py imports pty, termios and fcntl at module scope and invokes /bin/bash and os.killpg. It cannot start natively on Windows. Implement and test a native ConPTY terminal adapter, including input, resize, disconnect cleanup and agent execution; preserve Unix PTY behavior.
- Verify all PyInstaller native dependency wheels, FFmpeg dependencies and model resources on Windows. Verify installed local Codex executable discovery and MCP/live editing on Windows.

Require installed NSIS app launch, backend readiness, real GPU window, live commands/pause/local intervention/reversal, process cleanup and verified updater/installer bytes. Report Windows signing status accurately; do not reuse Apple signing claims.

## Linux

A Linux build/test worker and validated Linux job/publish route are needed. Reuse the real native Rust editor; change the hook's macOS-only guard and GPU evidence policy for a tested Vulkan/OpenGL backend. Build backend/editor on Linux and audit shared-library closure, FFmpeg/ffprobe, model resources, AppImage FUSE/launch compatibility and Debian runtime dependencies. Existing Linux source/GUI tests establish editor behavior, not a portable installed Studio/AppImage/deb release.

## Website

Wrangler 4.169.1 whoami reports unauthenticated. The documented sudo -n bw-secret lookup fails because a password is required; kvault list returns EACCES at /run/k-vault/client.sock. Protected Core credentials were not read or exposed. Asked the user to authenticate Wrangler as chad; no tokens/passwords should be sent in chat.

The public website still advertises 0.2.9. An isolated preview was prepared from fetched production files, with only k-creative metadata replaced by the signed/verified 0.4.2 arm64 release. apps.html now names live editing and labels Intel explicitly as older 0.2.9. A real isolated Chrome check verified both URLs and version labels. No cross-platform installer links are invented. A browser favicon request returned 404; the app catalogue and release fetch loaded successfully.

Unrelated local Omni-Cloud, legal and product changes must not be published by deploying the whole dirty download-page folder. Preview files and the production baseline inventory are under /tmp/kcreative-platform-release/. Before production deployment, authenticate and reconcile the previous deployment's full asset inventory/headers/redirects; then deploy the scoped reviewed tree with wrangler pages deploy <scoped-tree> --project-name kaufmannadvisory --branch main. Verify the deployment and custom-domain HTML/releases.json/download URLs afterwards. The current prepared preview is not evidence of a published website.

## Completion boundary

All four gates in GATES.md remain unmet. Existing Apple Silicon 0.4.2 stays available at the verified R2 URL in iteration 0004. No new production build, R2 publication or website deployment is claimed in this iteration. Source preparation must be signed/pushed through the scoped handover helper, preserving the 122 staged brand paths and unrelated website working changes.
