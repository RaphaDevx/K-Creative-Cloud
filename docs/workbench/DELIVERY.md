# Workbench 0.5.0 delivery

Published through K-Dev on 30 November 2026, candidate job `b86ed9d89f4271c5`. Release is macOS Apple Silicon, macOS 13 or newer. Native editor is 0.3.0.

- [Installer DMG](https://pub-f8a055810aee4622b6883b39e71485fe.r2.dev/k-creative/K-Creative-Studio-0.5.0-arm64.dmg) — 329,408,359 bytes; SHA-256 `dfc2ee01d3ea63f5708198166575cd93c6fcd936eb47cc9f2ed9c55070a600a7`.
- [Updater ZIP](https://pub-f8a055810aee4622b6883b39e71485fe.r2.dev/k-creative/K-Creative-Studio-0.5.0-arm64-mac.zip) — 328,874,419 bytes; SHA-256 `da2271694dfa274fad735997be93e3c0db5e6955bff22be61998cabc668def10`.
- [Update feed](https://pub-f8a055810aee4622b6883b39e71485fe.r2.dev/k-creative/latest-mac.yml) contains both ZIP and DMG at 0.5.0.

K-Dev reports a passed build, successful Apple notarization, staple validation and `spctl` acceptance as Notarized Developer ID. Independent public downloads match the manifest SHA-512 and worker SHA-256/byte counts. The downloaded archive contains desktop/backend 0.5.0, the final workbench touch and project-toolbar rules, the native arm64 editor executable, library/plugin/local-AI modules and native launch/window controller code. Full structured receipt: [PUBLIC-VERIFICATION.json](PUBLIC-VERIFICATION.json).

The same worker compiled the SwiftUI companion and passed three iPhone simulator tests. The native editor painted eight Metal frames with its local bridge. Actual local Qwen inference/tool use and actual VST3 processing were established separately on Linux; this does not establish every Mac plug-in or Apple on-device inference.

Source was signed/pushed only through scoped K-Dev handovers, including `ba827d4938dee7d0763c3cb17e9a17f9b90a88ff`, `0ba90086be357e2329ef0a6270211887cb5c1fd7`, `691a2166dc5db4c96f787de6182bef4faa034bf1`, `47932b9409ec3c8976193bc208facf75c31399b7` and final editor-toolbar change `4e763519a02b4f2e2e4fa898defea113e2a5cddc`. Foreign staging was restored on every handover. K-Dev's configured source bundle is a workspace snapshot made at worker claim time, not an immutable Git tree.

Superseded candidates were not published: first candidate `397a94785edb5bc6` failed the BSD oversized-request bridge test after Swift passed; the bridge was fixed. `e1184e371cd703c8` and `d66329abd7683fcf` were deliberately cancelled for final touch/editor usability corrections. The published candidate passed all build gates.

The repository download catalogue points K-Creative arm64 to 0.5.0. This is not a claim of a Kaufmann Advisory website deployment. Intel remains the older 0.2.9; new Windows/Linux installers and native iOS distribution are not part of this published release. See [REMAINING.md](REMAINING.md) for product work still open and [USAGE.md](USAGE.md) for the implemented flows.
