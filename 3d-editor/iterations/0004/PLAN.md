# Iteration 0004 — Live AI collaboration

Scope: in-window AI tasks, shared live scene, attributed command log, pause/resume/stop and safe user intervention, selective reversal, MCP bridge, reproducible checks, K-Dev delivery and public Mac release.

Solo integration. Existing 122 staged brand paths and all unrelated working changes must remain intact. No direct git commit/push, SSH build or local production build. The current K-Dev worker only includes desktop/studio and does not compile/package the native editor: an explicit reviewed native release route is required before public delivery.

One scene authority on the GUI thread. Every agent edit carries scene ID, session ID and revision. User edits pause the agent. Transient gestures/drafts and modal UI block remote writes. Stop invalidates the session, including already queued requests. Localhost JSON-line bridge has an unguessable session secret, bounded clients/requests and timeouts. CLI MCP exposes inspection and typed commands only. History is provenance, not chain-of-thought. Object-granularity selective reversal rejects intervening changes to touched objects.
