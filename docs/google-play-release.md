# Google Play release (ROADMAP 157 step 3)

Written 2026-12-04, updated 2026-12-06 after switching from a TWA/PWA wrapper
to a **native Capacitor Android app** (user decision: real mic/audio control and
native OS integration instead of a browser shell). Steps marked **(you)** need
your PC (Android Studio) or your Play Console account; code steps can be done
in-repo first.

## 1. Capacitor native setup (code, before first build)

Capacitor packages Parlour's existing HTML/CSS/JS + `content/` into a standard
Android Gradle project and swaps browser-limited features for native Android
APIs behind `Capacitor.isNativePlatform()` so the web app stays untouched.

- **Web bundle (`dist/`):** add a small build script (e.g.
  `scripts/build-mobile.js`) that copies only runtime files (`index.html`,
  `engine/`, `styles/`, `assets/`, `content/`) into `dist/` (excluding
  `scripts/`, `tests/`, `docs/`, `imports/`, `.git/`). `content/` is ~194 MB
  uncompressed; verify the compressed `.aab` stays well under Play's 200 MB
  base-module limit.
- **Native mic & speech (`engine/speech-input.js`):** declare `RECORD_AUDIO` in
  `AndroidManifest.xml` and wire native Android speech recognition (e.g.
  `@capacitor-community/speech-recognition`) and/or native audio capture for
  `parlour-stt.gergkar.workers.dev/transcribe`, with proper Android AudioFocus
  so TTS playback and mic recording do not collide.
- **Google Sign-In (`engine/sync.js`):** Google blocks web OAuth inside Android
  WebViews (`disallowed_useragent`). Switch native builds to native Android
  Google Sign-In (Credential Manager plugin) backed by an **Android OAuth
  Client ID** in Google Cloud Console tied to the app's signing fingerprint.
- **Cloudflare Workers & Turnstile:** Capacitor serves local assets from
  `https://localhost`. Allow `https://localhost` in Worker CORS headers
  (`sync`, `stt`, `tts`, `bugreport`, `gloss-ai`) and handle Turnstile for
  native builds.
- **Optional native polish:** Android Back button (`@capacitor/app`), system bar
  style (`Capacitor.Plugins.SystemBars.setStyle` in `engine/theme.js`, with
  `"SystemBars": { "insetsHandling": "disable" }` in `capacitor.config.json` so
  Capacitor 9's `DecorView` listener does not strip native padding on WebView ≥
  140 when `viewport-fit=cover` is set — `MainActivity.java` pads
  `android.R.id.content` directly), haptics (`@capacitor/haptics`), local
  review reminders (`@capacitor/local-notifications`).

## 2. Build and sign the `.aab` (you)

1. Install **Android Studio** on Windows (includes the Android SDK, Gradle, and
   an emulator; or use a real Android phone over USB Debugging).
2. Run the mobile bundle script and `npx cap sync android`, then open `android/`
   in Android Studio and test speaking drills, TTS, Bluetooth/speaker routing,
   offline airplane mode, Google Sign-In, magic links, EPUB import, and Back.
3. In Android Studio: **Build → Generate Signed App Bundle / APK → Android App
   Bundle (`.aab`)**. Keep the keystore file (`.jks`) and its passwords in a
   password manager; losing the upload key means a support request to Google to
   reset it.

Settings to choose once — they cannot change after the first upload:

- **Package name:** `uk.me.parlour.app`.
- **Play App Signing:** accept it (the default). Google then holds the key that
  signs what users install; your local keystore becomes the *upload key*.

## 3. Android App Links for magic-link sign-in (you, then a commit)

Without App Links, tapping a sign-in link in email opens Chrome instead of the
Parlour app. `.well-known/assetlinks.json` is in the repo as `[]`; GitHub Pages
serves it (`.nojekyll` is there). Add the matching `android:autoVerify="true"`
intent filter for `https://parlour.me.uk` in `AndroidManifest.xml`, then:

1. Create the app in Play Console and upload the first `.aab` to a Closed
   testing track.
2. Play Console → your app → **Setup → App integrity → App signing**: copy
   the **SHA-256** of the *App signing key certificate* and of the *Upload key
   certificate*. (The fingerprint `keytool` prints for your local key is only
   the upload key; on its own it doesn't match what users install.)
3. Put both in `.well-known/assetlinks.json`:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "uk.me.parlour.app",
    "sha256_cert_fingerprints": [
      "AA:BB:…  app signing key",
      "CC:DD:…  upload key"
    ]
  }
}]
```

4. After it deploys, `https://parlour.me.uk/.well-known/assetlinks.json` must
   show it, and Google's Statement List tester
   (`https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://parlour.me.uk&relation=delegate_permission/common.handle_all_urls`)
   must list the package. Install from the testing track and tap a magic link
   in email: opening straight inside the Parlour app means it worked.

## 4. Closed test (you)

Personal developer accounts created after 13 November 2023 need a closed
test with **at least 12 testers opted in continuously for the 14 days**
before applying for production access (Play Console Help, answer 14151465).
Third-party reports say Google also rejects tests with too little real use,
so ask testers to actually open it a few times. Plan for ~15 testers.

## 5. Store listing, graphics & forms (you, with these answers)

- **Graphics:** 512×512 icon (`assets/icons/icon-512.png`), 1024×500 feature
  graphic (to create), and 2–8 phone screenshots.

- **Privacy policy URL:** `https://parlour.me.uk/privacy.html`
- **Account deletion URL:** `https://parlour.me.uk/privacy.html#delete-account`
  (in-app deletion: Journey → Account and appearance → Delete account).
- **Target audience:** 16 and over (accounts and the Friends board are 16+;
  the app is made for adults). Not designed for children.
- **Ads:** none. **In-app purchases:** none. **Content rating:** the
  questionnaire; there is no violence, gambling or user-to-user chat (the
  Friends board shows display names and study counts only).

### Data safety form

Based on the code, `privacy.html` and the workers in `cloudflare-worker/`.
Everything is **optional** (the app works with no account and no network
features) and **encrypted in transit** (HTTPS everywhere). Users **can ask
for deletion** (in-app and by email).

**Data shared with third parties: none.** The processors (Cloudflare,
Google Cloud TTS, Resend) act on Parlour's behalf, which Play does not count
as sharing; a bug report published on GitHub is a transfer the user starts
and expects, which Play also exempts.

**Data collected:**

| Play category → type | What it is | Purposes | Notes |
|---|---|---|---|
| Personal info → Email address | account sign-in (email link or Google) | Account management, App functionality | optional |
| Personal info → Name | Friends board display name (chosen by the user); the Google first name passes through the sync worker and is kept only on the device | App functionality | optional |
| App activity → App interactions | synced progress: lessons done, reviews, XP, level tests | App functionality | optional (only when signed in) |
| App activity → Other user-generated content | My Texts books (synced); written answers sent for AI feedback (not stored); a bug report's note (published on GitHub) | App functionality | grading text is processed ephemerally |
| Audio → Voice or sound recordings | mobile speaking attempts sent for transcription | App functionality | processed ephemerally, optional |
| App info and performance → Diagnostics | bug report context: page, lesson, step | App functionality | user-initiated |

**Data safety decisions (confirmed by user 2026-12-07 — declare both):**

- **IP address (declare):** the TTS worker keeps a salted one-way hash of the IP and
  date for two days to enforce the per-connection audio budget. Declare under
  *Device or other IDs* with the purpose *Fraud prevention, security, and compliance*.
- **Third-party code that collects on its own (declare):** Cloudflare Turnstile (on
  sign-in and bug reports) and the YouTube player (Workshop songs and
  videos, from `youtube-nocookie.com`). Declare Turnstile's signals (IP, browser
  details) under *Device or other IDs* → *Fraud prevention, security, and compliance*
  and include YouTube playback data as third-party collection.
- **Not collected:** location, contacts, photos, files beyond the books the
  user uploads, health, financial info, web history, installed apps. No
  analytics or ads SDKs.

If any feature that sends data changes, update this table and `privacy.html`
together.
