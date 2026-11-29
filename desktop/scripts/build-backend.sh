#!/usr/bin/env bash
# Builds a standalone backend and collects portable, platform-native runtimes.
set -euo pipefail
REPO_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
STUDIO_DIR="$REPO_DIR/studio"
VENV_DIR="${K_CREATIVE_BUILD_VENV:-$REPO_DIR/.venv}"
RESOURCE_DIR="$STUDIO_DIR/dist/resources"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ ! -x "$VENV_DIR/bin/python" ]]; then
  python3 -m venv "$VENV_DIR"
fi
PYTHON="$VENV_DIR/bin/python"
"$PYTHON" -m pip install --upgrade pip
"$PYTHON" -m pip install pyinstaller -r "$STUDIO_DIR/creative-requirements.txt"
cargo build --manifest-path "$REPO_DIR/creative-core/Cargo.toml" --release --locked
mkdir -p "$RESOURCE_DIR/bin" "$RESOURCE_DIR/models" "$RESOURCE_DIR/licenses"
cp "$REPO_DIR/creative-core/target/release/creative-core" "$RESOURCE_DIR/creative-core"
for tool in ffmpeg ffprobe; do
  tool_path="$(command -v "$tool" || true)"
  if [[ -z "$tool_path" ]]; then echo "Missing $tool; install native FFmpeg before packaging." >&2; exit 1; fi
  cp "$tool_path" "$RESOURCE_DIR/bin/$tool"
done
# Homebrew FFmpeg links to machine-specific libraries. Bundle its entire dylib
# closure and rewrite references before signing, rather than relying on brew.
if [[ "$(uname -s)" == Darwin ]]; then
  chmod u+w "$RESOURCE_DIR/bin/ffmpeg" "$RESOURCE_DIR/bin/ffprobe"
  "$PYTHON" - "$RESOURCE_DIR/bin" <<'PY'
import pathlib, shutil, subprocess, sys
root = pathlib.Path(sys.argv[1]); pending = list(root.iterdir()); processed = set(); sources = {}
while pending:
    binary = pending.pop()
    if binary in processed: continue
    processed.add(binary)
    listing = subprocess.check_output(['otool', '-L', str(binary)], text=True).splitlines()[1:]
    for line in listing:
        dependency = line.strip().split(' (', 1)[0]
        if not dependency.startswith('/') or dependency.startswith(('/usr/lib/', '/System/')): continue
        source = pathlib.Path(dependency)
        # otool reports a dylib's own install ID; do not copy it over itself.
        if source.name == binary.name:
            subprocess.run(['install_name_tool', '-id', '@loader_path/' + binary.name, str(binary)], check=True)
            continue
        target = root / source.name
        if source.name in sources and sources[source.name] != source:
            raise RuntimeError(f'Conflicting dylib names: {source.name}')
        sources[source.name] = source
        if not target.exists(): shutil.copy2(source, target); target.chmod(target.stat().st_mode | 0o200); pending.append(target)
        subprocess.run(['install_name_tool', '-change', dependency, '@loader_path/' + target.name, str(binary)], check=True)
for binary in root.iterdir():
    listing = subprocess.check_output(['otool', '-L', str(binary)], text=True)
    if '/opt/homebrew/' in listing or '/usr/local/' in listing:
        raise RuntimeError(f'Unbundled native dependency: {binary.name}')
PY
fi
# Model files remain outside the onefile executable to avoid extracting >100MB
# on each startup. Require real weights; never ship a fake TTS capability.
MODEL_SOURCE="${K_CREATIVE_BUILD_MODELS:-$REPO_DIR/kokoro-tts}"
for model in kokoro-v1.0.int8.onnx voices-v1.0.bin; do
  if [[ ! -f "$MODEL_SOURCE/$model" ]]; then echo "Missing Kokoro weights: $MODEL_SOURCE/$model" >&2; exit 1; fi
  cp "$MODEL_SOURCE/$model" "$RESOURCE_DIR/models/$model"
done
MEDIA_SHARE="$(dirname "$(dirname "$(command -v ffmpeg)")")/share/creative-provenance"
if [[ -d "$MEDIA_SHARE" ]]; then
  mkdir -p "$RESOURCE_DIR/licenses/ffmpeg"
  cp "$MEDIA_SHARE"/* "$RESOURCE_DIR/licenses/ffmpeg/"
fi
cd "$STUDIO_DIR"
"$PYTHON" -m PyInstaller server.spec --distpath "$STUDIO_DIR/dist" --workpath "$STUDIO_DIR/build" --noconfirm --clean
[[ -x "$STUDIO_DIR/dist/k-creative-server" ]]
echo "Standalone backend and portable runtime resources built."
