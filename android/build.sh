#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MODE="${1:-debug}"
OUT_DIR="${ROOT_DIR}/../downloads"

if [[ "${MODE}" != "debug" && "${MODE}" != "release" ]]; then
  echo "Usage: $0 [debug|release]" >&2
  exit 1
fi

if [[ -z "${JAVA_HOME:-}" ]]; then
  if command -v java >/dev/null 2>&1; then
    JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"
    export JAVA_HOME
  else
    echo "JAVA_HOME is not set and java was not found." >&2
    exit 1
  fi
fi

if [[ -z "${ANDROID_HOME:-}" && -z "${ANDROID_SDK_ROOT:-}" ]]; then
  if [[ -d "${HOME}/android-sdk" ]]; then
    export ANDROID_HOME="${HOME}/android-sdk"
  elif [[ -d /opt/android-sdk ]]; then
    export ANDROID_HOME="/opt/android-sdk"
  else
    echo "Set ANDROID_HOME to your Android SDK path." >&2
    exit 1
  fi
fi

export ANDROID_HOME="${ANDROID_HOME:-$ANDROID_SDK_ROOT}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"

if [[ ! -x "${ROOT_DIR}/gradlew" ]]; then
  echo "Gradle wrapper is missing: ${ROOT_DIR}/gradlew" >&2
  exit 1
fi

printf 'sdk.dir=%s\n' "${ANDROID_HOME}" > "${ROOT_DIR}/local.properties"

cd "${ROOT_DIR}"

if [[ "${MODE}" == "release" ]]; then
  : "${ANDROID_KEYSTORE_PATH:?Set ANDROID_KEYSTORE_PATH to the release keystore file}"
  : "${ANDROID_KEYSTORE_PASSWORD:?Set ANDROID_KEYSTORE_PASSWORD}"
  : "${ANDROID_KEY_ALIAS:?Set ANDROID_KEY_ALIAS}"
  : "${ANDROID_KEY_PASSWORD:?Set ANDROID_KEY_PASSWORD}"

  if [[ ! -f "${ANDROID_KEYSTORE_PATH}" ]]; then
    echo "Keystore not found: ${ANDROID_KEYSTORE_PATH}" >&2
    exit 1
  fi

  ./gradlew --no-daemon assembleRelease
  APK_SOURCE="${ROOT_DIR}/app/build/outputs/apk/release/app-release.apk"
else
  ./gradlew --no-daemon assembleDebug
  APK_SOURCE="${ROOT_DIR}/app/build/outputs/apk/debug/app-debug.apk"
fi

if [[ ! -f "${APK_SOURCE}" ]]; then
  echo "Expected APK was not produced: ${APK_SOURCE}" >&2
  exit 1
fi

mkdir -p "${OUT_DIR}"
cp "${APK_SOURCE}" "${OUT_DIR}/soulgraph.apk"

VERSION_NAME="$(python3 - <<'PY'
from pathlib import Path
text = Path("app/build.gradle").read_text()
for line in text.splitlines():
    if "versionName" in line:
        print(line.split('"')[1])
        break
PY
)"
if [[ -z "${VERSION_NAME}" ]]; then
  VERSION_NAME="1.0.0"
fi
printf '{"version":"%s"}\n' "${VERSION_NAME}" > "${OUT_DIR}/soulgraph.apk.json"

echo "Built ${MODE} APK:"
echo "  ${APK_SOURCE}"
echo "Copied for the website download route:"
echo "  ${OUT_DIR}/soulgraph.apk"
