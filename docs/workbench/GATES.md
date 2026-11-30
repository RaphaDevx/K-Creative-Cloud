# Workbench outcomes

- [ ] G1: Start screen and persistent app switcher preserve open editor state, with keyboard navigation and useful empty/loading states.
  MANUAL: isolated real browser, desktop and phone widths.
- [ ] G2: Fullscreen and separate editor/assistant windows use scoped IPC, correct display bounds and no arbitrary URL/window launch.
  MANUAL: Electron window-controller tests and actual desktop runtime when available.
- [ ] G3: Actual scene3d geometry is visible from the base workspace, with a clear native edit action; no second editable document authority.
  MANUAL: known saved scene fixture, browser preview and native launch contract.
- [ ] G4: Cross-project search/folders/tags/rename and audio/MIDI previews work with confined paths, conflict checks and persisted metadata.
  MANUAL: backend regression tests and browser workflow.
- [ ] G5: Local model discovery/download/tool calls route only validated tools, with explicit capabilities and no fictitious downloaded model or inference result.
  MANUAL: protocol negative controls plus actual local model if available.
- [ ] G6: K-DAW can use actual native plug-ins through an installed host adapter, with a separate full-window surface; unsupported features stay explicit.
  MANUAL: plug-in host/render evidence and DAW browser workflow.
- [ ] G7: Native SwiftUI iPhone/iPad foundation offers local library, file import, previews and explicit authenticated server connection.
  MANUAL: source/core verification and actual Apple SDK compilation if available; no TestFlight claim without receipt.
