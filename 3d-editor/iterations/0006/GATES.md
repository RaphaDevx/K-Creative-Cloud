# Backend startup repair

- [ ] G1: Health version comes from the same package metadata in source and frozen backend, with no hardcoded release version.
  CHECK: .venv/bin/python -m unittest discover -s studio/tests -p test_creative_version.py
  EXPECT: OK
- [ ] G2: Build gate starts the packaged backend in an isolated workspace, checks authenticated health/version and creative page, rejects missing auth/wrong versions, and cleans up.
  CHECK: node --test desktop/scripts/test-backend-smoke.cjs
  EXPECT: fail 0
- [ ] G3: Corrected Mac candidate passes actual packaged backend startup, native Metal tests and signing/notarization; public bytes match.
  MANUAL: K-Dev result and independent public verification. No local production build.
