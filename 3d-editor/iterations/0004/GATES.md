# Live AI editing and public desktop delivery

- [x] G1: The open GUI owns all live writes; authenticated local requests are bounded and reject stale revision, scene, session, pause and expired requests without mutation.
  CHECK: scripts/check-native.sh
  EXPECT: all Rust tests and static checks pass
- [x] G2: A user can start a Codex task, watch applied commands and objects, pause/resume/stop, edit locally, and revert one AI change while preserving independent later edits.
  CHECK: GUI collaboration smoke with actual input and local bridge requests
  EXPECT: persisted scene and screenshots establish live updates, pause, conflict rejection, local input and selective revert
- [x] G3: Existing modeling and translation GUI regression checks pass.
  CHECK: existing GUI smoke, modeling and translation scripts
  EXPECT: all result.json assertions pass
- [x] G4: Source handover is signed and preserves unrelated staging.
  CHECK: scoped handover and independent commit/index checks
  EXPECT: intended files only and foreign entries byte-identical
- [x] G5: macOS package is tested, signed, notarized and publicly available on R2 with matching checksums and correct download metadata.
  CHECK: K-Dev Mac worker result and public artifact/manifest verification
  EXPECT: passed native Mac checks and verified public release; a source handover alone does not satisfy this gate

All gates verified. Public artifact, package and checksum evidence: PUBLIC-RELEASE.json; notarization: DELIVERY.json; detailed source/GUI evidence: VERIFICATION.md.
