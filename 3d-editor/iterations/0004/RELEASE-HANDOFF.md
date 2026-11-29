# K-Creative 0.4.2 / native editor 0.2.0 — released

The user authorized completion and R2 publication. All required source, Mac and public-artifact gates passed.

## Published result

Candidate **0553691034cc9c8b**, source **076531f65aac1860d0c4d7a4721e6d3ddf2073e6**, passed 75 Rust tests on macOS, actual Metal rendering (8 viewport paints) and live bridge startup. Application and DMG signatures, Apple notarization, staple validation and Gatekeeper passed. The package targets Apple Silicon and macOS 13.0+.

After the user's Core restart (PID 20774), POST `/api/worker-jobs/0553691034cc9c8b/publish` succeeded at **2026-11-29T22:34:14.718Z**. DMG, ZIP and latest-mac.yml are public. Both packages were downloaded independently; SHA-256, SHA-512 and exact byte counts match the worker artifacts/public feed. Public ZIP inspection confirms the native executable and actual Studio launcher. Evidence: PUBLIC-RELEASE.json, MAC-CANDIDATE.json and DELIVERY.json.

Download: https://pub-f8a055810aee4622b6883b39e71485fe.r2.dev/k-creative/K-Creative-Studio-0.4.2-arm64.dmg

Open **Studio → 3D-Editor · Live-KI**. The local Codex runner uses the user's installed/logged-in Codex CLI. Applied commands and object changes are visible; pause/resume/stop and user editing operate on the same document. Selective reversal preserves independent later object edits.

## Corrections and scope

Two failed candidate attempts identified missing FFmpeg discovery and BSD accepted-socket mode inheritance. Both were corrected and the final Mac candidate passed. The old R2 REST gateway rejected large packages with HTTP 413; signed Dashboard fix **2dd2affa3dbb709c4a4188ab5fccbb1839ba2fed** streams SigV4 S3 PUTs using existing protected service credentials. Twelve uploader/publisher tests passed. No rebuild was needed after its activation.

Source routing was signed as **5c12cca05ede08af6852d5d4d5530b5cb1c5ca6a**. All signing, pushes, production builds and publication used K-Dev APIs. Unrelated staging and working changes were preserved. The download metadata records current arm64 0.4.2 and explicitly older Intel 0.2.9. The separate download website was not deployed.
