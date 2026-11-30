# Harley Companion — Android APK (`com.harley.companion`)

Native **Kotlin + Jetpack Compose (Material 3)** Android companion app for **Harley**, styled in Harley's signature **Charcoal & Molten Amber** theme with dynamic fade animations.

## Key Capabilities

- **Voice Console (`VoiceConsoleScreen.kt`)**: Tap or hold the molten-amber mic orb with pulsing concentric fade rings and a live amplitude waveform visualizer (`VoiceRecorderManager.kt`, AAC/M4A 44.1kHz) to send voice notes directly to Harley Desktop Gateway (`POST /api/mobile/voice-note`), plus a quick text command bar.
- **Real-Time Android Push Notifications without Paid Cloud Keys (`HarleyPushService.kt`)**: Persistent Foreground Service (`dataSync`) holding an auto-reconnecting OkHttp WebSocket to `/ws/mobile` over LAN or Tailscale. Creates dedicated Android notification channels for **Task Updates**, **Completed Info**, and **Firewall Security Alerts**.
- **Inline Firewall Approve / Deny (`FirewallActionReceiver.kt` & `ApprovalsScreen.kt`)**: High-priority security notifications include one-tap **Approve** and **Deny** action buttons directly in the Android notification shade, synced with the in-app Firewall HITL queue (`POST /api/firewall/approvals/{id}/decision`).
- **Secure Desktop Pairing (`PairingScreen.kt` & `HarleyApiClient.kt`)**: Pair via 6-digit desktop code or `harley://pair?...` QR payload, with **Bearer token + HMAC-SHA256 request signing** and **AndroidX AES-256-GCM EncryptedSharedPreferences** storage.

---

## Building the APK Locally

### Prerequisites
- **JDK 17** (`java -version`)
- **Android SDK** with **Platform 35** (`compileSdk 35`, `targetSdk 35`, `minSdk 26`) and **Build Tools 35.0.0**
- **Gradle 8.10+** (or open `android-app/` directly in **Android Studio Ladybug+**)

### One-Command Build
```bash
cd android-app
./build-apk.sh
```
The compiled debug APK is emitted at:
```text
android-app/app/build/outputs/apk/debug/harley-companion-debug.apk
```

---

## Sideloading onto Android (`adb install`)

1. Enable **Developer Options** and **USB Debugging** on your Android phone.
2. Connect via USB (or wireless ADB) and verify device detection:
   ```bash
   adb devices
   ```
3. Install the APK:
   ```bash
   adb install -r android-app/app/build/outputs/apk/debug/harley-companion-debug.apk
   ```
4. Launch **Harley Companion**, grant **Microphone** and **Notifications** permissions, open the **Pairing** tab, enter your computer's LAN or Tailscale IP (port `4789`), and type the 6-digit pairing code shown in Harley Desktop.

---

## Building Downloadable APKs in GitHub Actions CI

Copy the included workflow file into your repository's `.github/workflows/` directory:
```bash
mkdir -p .github/workflows
cp android-app/ci/build-android-apk.yml .github/workflows/build-android-apk.yml
```
Every push to `android-app/**` (or manual `workflow_dispatch`) compiles and uploads `harley-companion-debug-apk` as a downloadable GitHub Actions artifact.

---

## Instant Zero-Install Alternative (Mobile PWA)

Don't have Android SDK installed yet? Open Chrome on your Android phone and visit:
```text
http://<your-desktop-ip>:4789/mobile
```
Then tap **Add to Home Screen** to install the **Harley Mobile Companion PWA** (`mobile-web/`), which offers voice recording, live WebSocket/SSE push alerts, and Firewall Approve/Deny immediately.
