#!/usr/bin/env bash
# Build official LGPL FFmpeg in a user-owned prefix; no Homebrew or sudo.
set -euo pipefail
[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] || {
  echo 'This preparation script requires native Apple Silicon macOS.' >&2; exit 1;
}
FFMPEG_VERSION=9.0.2
SOURCE_SHA256=8c3850283eb25fa026482078a04051e0be17347b09ef81a0849bec15a96e002e
SIGNING_FINGERPRINT=FCF986EA15E6E293A5644F10B4322F04D67658D8
MEDIA_PREFIX="${K_CREATIVE_MEDIA_PREFIX:-$HOME/KCreativeTools/ffmpeg}"
MEDIA_CACHE="${K_CREATIVE_MEDIA_CACHE:-$HOME/KCreativeTools/cache}"
mkdir -p "$MEDIA_PREFIX" "$MEDIA_CACHE"
MEDIA_PREFIX="$(cd "$MEDIA_PREFIX" && pwd)"
MEDIA_CACHE="$(cd "$MEDIA_CACHE" && pwd)"
SOURCE_URL="https://ffmpeg.org/releases/ffmpeg-${FFMPEG_VERSION}.tar.xz"
SOURCE_ARCHIVE="$MEDIA_CACHE/ffmpeg-${FFMPEG_VERSION}.tar.xz"
if [[ ! -f "$SOURCE_ARCHIVE" ]] || ! printf '%s  %s\n' "$SOURCE_SHA256" "$SOURCE_ARCHIVE" | shasum -a 256 -c - >/dev/null 2>&1; then
  curl --fail --location --retry 3 --connect-timeout 20 "$SOURCE_URL" -o "$SOURCE_ARCHIVE.download"
  printf '%s  %s\n' "$SOURCE_SHA256" "$SOURCE_ARCHIVE.download" | shasum -a 256 -c -
  mv "$SOURCE_ARCHIVE.download" "$SOURCE_ARCHIVE"
fi
printf '%s  %s\n' "$SOURCE_SHA256" "$SOURCE_ARCHIVE" | shasum -a 256 -c -
# Pinned digest was independently verified against the upstream detached PGP
# signature and signing fingerprint above during script development. Repeat PGP
# verification where GnuPG is already installed; no package install required.
if command -v gpg >/dev/null 2>&1; then
  SIGNATURE_DIR="$(mktemp -d "$MEDIA_CACHE/ffmpeg-signature.XXXXXX")"
  trap 'rm -rf "$SIGNATURE_DIR"' EXIT
  chmod 700 "$SIGNATURE_DIR"
  curl --fail --location --retry 3 "$SOURCE_URL.asc" -o "$SIGNATURE_DIR/source.asc"
  curl --fail --location --retry 3 https://ffmpeg.org/ffmpeg-devel.asc -o "$SIGNATURE_DIR/key.asc"
  ACTUAL_FINGERPRINT="$(gpg --homedir "$SIGNATURE_DIR" --with-colons --show-keys "$SIGNATURE_DIR/key.asc" 2>/dev/null | awk -F: '$1=="fpr" {print $10; exit}')"
  [[ "$ACTUAL_FINGERPRINT" == "$SIGNING_FINGERPRINT" ]] || { echo 'Unexpected signing key' >&2; exit 1; }
  gpg --homedir "$SIGNATURE_DIR" --batch --import "$SIGNATURE_DIR/key.asc"
  gpg --homedir "$SIGNATURE_DIR" --batch --verify "$SIGNATURE_DIR/source.asc" "$SOURCE_ARCHIVE"
fi
SOURCE_DIR="$MEDIA_CACHE/ffmpeg-${FFMPEG_VERSION}"
[[ -d "$SOURCE_DIR" ]] || tar -xJf "$SOURCE_ARCHIVE" -C "$MEDIA_CACHE"
xcrun --find clang >/dev/null
MAC_SDK="$(xcrun --sdk macosx --show-sdk-path)"
export SDKROOT="$MAC_SDK"
JOBS="$(sysctl -n hw.ncpu)"
[[ "$JOBS" -le 8 ]] || JOBS=8
cd "$SOURCE_DIR"
./configure --prefix="$MEDIA_PREFIX" --cc="$(xcrun --find clang)" \
  --disable-autodetect --enable-videotoolbox --enable-zlib \
  --disable-doc --disable-debug --disable-shared --enable-static --disable-ffplay \
  --extra-cflags="-isysroot $MAC_SDK" --extra-ldflags="-isysroot $MAC_SDK"
make -j "$JOBS"
make install
mkdir -p "$MEDIA_PREFIX/share/creative-provenance"
cp COPYING.LGPLv2.1 COPYING.LGPLv3 LICENSE.md "$MEDIA_PREFIX/share/creative-provenance/"
printf 'Official source: %s\nSHA256: %s\nSigning fingerprint: %s\nSource cache: %s\n' \
  "$SOURCE_URL" "$SOURCE_SHA256" "$SIGNING_FINGERPRINT" "$SOURCE_DIR" \
  > "$MEDIA_PREFIX/share/creative-provenance/SOURCE.txt"
"$MEDIA_PREFIX/bin/ffmpeg" -version
"$MEDIA_PREFIX/bin/ffprobe" -version
"$MEDIA_PREFIX/bin/ffmpeg" -filters > "$MEDIA_PREFIX/share/creative-provenance/filters.txt"
"$MEDIA_PREFIX/bin/ffmpeg" -encoders > "$MEDIA_PREFIX/share/creative-provenance/encoders.txt"
for REQUIRED_FILTER in overlay trim setpts pad select showinfo; do
  grep -Eq "[[:space:]]${REQUIRED_FILTER}[[:space:]]" "$MEDIA_PREFIX/share/creative-provenance/filters.txt" || {
    echo "Missing required filter: $REQUIRED_FILTER" >&2; exit 1;
  }
done
grep -q 'h264_videotoolbox' "$MEDIA_PREFIX/share/creative-provenance/encoders.txt"
printf '\nMedia tools ready: %s/bin\n' "$MEDIA_PREFIX"
