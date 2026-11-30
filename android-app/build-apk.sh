#!/usr/bin/env bash
set -euo pipefail

# Harley Companion Android APK Builder
# Builds app/build/outputs/apk/debug/harley-companion-debug.apk

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "============================================================"
echo "  Harley Companion — Android APK Builder (com.harley.companion)"
echo "============================================================"

# 1. Verify JDK 17+
if ! command -v java >/dev/null 2>&1; then
  echo "[ERROR] Java (JDK 17+) not found in PATH."
  echo ""
  echo "Install JDK 17:"
  echo "  macOS (Homebrew):  brew install openjdk@17"
  echo "                     export JAVA_HOME=\$(/usr/libexec/java_home -v 17)"
  echo "  Ubuntu/Debian:     sudo apt-get install -y openjdk-17-jdk"
  echo "  Or use the Mobile Companion PWA immediately at http://<host>:4789/mobile"
  exit 1
fi

JAVA_VER="$(java -version 2>&1 | head -n 1)"
echo "[OK] Java detected: $JAVA_VER"

# 2. Verify Android SDK
SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [[ -z "$SDK_ROOT" ]]; then
  for candidate in "$HOME/Library/Android/sdk" "$HOME/Android/Sdk" "/opt/android-sdk"; do
    if [[ -d "$candidate" ]]; then
      SDK_ROOT="$candidate"
      break
    fi
  done
fi

if [[ -z "$SDK_ROOT" || ! -d "$SDK_ROOT" ]]; then
  echo "[ERROR] Android SDK not found (ANDROID_HOME / ANDROID_SDK_ROOT unset)."
  echo ""
  echo "Install Android SDK Platform 35 & Build Tools 35.0.0 via Android Studio or cmdline-tools:"
  echo "  1. Install Android Studio or commandlinetools (https://developer.android.com/studio)"
  echo "  2. export ANDROID_HOME=\"\$HOME/Library/Android/sdk\""
  echo "  3. sdkmanager \"platforms;android-35\" \"build-tools;35.0.0\" \"platform-tools\""
  echo ""
  echo "Tip: You can also build downloadable APKs automatically via GitHub Actions"
  echo "     using android-app/ci/build-android-apk.yml (copy to .github/workflows/)."
  exit 1
fi

export ANDROID_HOME="$SDK_ROOT"
export ANDROID_SDK_ROOT="$SDK_ROOT"
echo "[OK] Android SDK detected: $ANDROID_HOME"

# Ensure local.properties points to SDK
printf "sdk.dir=%s\n" "$ANDROID_HOME" > local.properties

# 3. Locate Gradle wrapper or system Gradle
GRADLE_BIN=""
if [[ -x "./gradlew" ]]; then
  GRADLE_BIN="./gradlew"
elif command -v gradle >/dev/null 2>&1; then
  GRADLE_BIN="gradle"
else
  echo "[ERROR] Neither ./gradlew nor system 'gradle' was found."
  echo "Install Gradle 8.10+ (e.g. 'brew install gradle') or open android-app/ in Android Studio."
  exit 1
fi

echo "[BUILD] Running $GRADLE_BIN assembleDebug ..."
"$GRADLE_BIN" --no-daemon assembleDebug

APK_PATH="$SCRIPT_DIR/app/build/outputs/apk/debug/harley-companion-debug.apk"
if [[ -f "$APK_PATH" ]]; then
  echo ""
  echo "[SUCCESS] APK built at:"
  echo "  $APK_PATH"
  echo ""
  echo "Sideload onto your Android device over USB/ADB:"
  echo "  adb install -r \"$APK_PATH\""
else
  echo "[WARN] Build completed; locate your APK under app/build/outputs/apk/debug/"
  ls -la "$SCRIPT_DIR/app/build/outputs/apk/debug/" || true
fi
