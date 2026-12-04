# Google Play release (ROADMAP 157 step 3)

Written 2026-12-04 from the code as it is on `master`. The steps marked
**(you)** need your computer or your Play Console account; nothing here can be
done from a cloud session.

## 1. Build and sign the app (you)

The app is a Trusted Web Activity (TWA): a thin Android shell that opens
`https://parlour.me.uk` full screen in Chrome. The PWA side is ready:
`manifest.webmanifest` (name, `start_url`, standalone, icons 192/512 and a
maskable 512), the service worker, Android Back navigation, account deletion.

Two ways to build it; pick one.

- **PWABuilder (no tools to install):** go to pwabuilder.com, enter
  `https://parlour.me.uk`, choose Android → Google Play. It generates the
  project, a signing key and an `.aab`. Keep the key file and its passwords
  safe (a password manager); losing the upload key means a support request
  to Google to reset it.
- **Bubblewrap (command line, needs Node and a JDK):**
  `npx @bubblewrap/cli init --manifest https://parlour.me.uk/manifest.webmanifest`,
  then `npx @bubblewrap/cli build`. Same advice about the key.

Settings to choose once, they can't change after the first upload:

- **Package name:** suggestion `uk.me.parlour.app`.
- **Play App Signing:** accept it (the default). Google then holds the key
  that signs what users install; your key becomes the *upload key*.

## 2. Digital Asset Links (you, then a commit)

Without this file Chrome shows the app with a browser address bar (a Custom
Tab) instead of full screen. `.well-known/assetlinks.json` is in the repo as
`[]`; GitHub Pages serves it (`.nojekyll` is there).

1. Create the app in Play Console and upload the first `.aab` to a testing
   track.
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
   must list the package. Install from the testing track: no address bar
   means it worked.

## 3. Closed test (you)

Personal developer accounts created after 13 November 2023 need a closed
test with **at least 12 testers opted in continuously for the 14 days**
before applying for production access (Play Console Help, answer 14151465).
Third-party reports say Google also rejects tests with too little real use,
so ask testers to actually open it a few times. Plan for ~15 testers.

## 4. Store listing forms (you, with these answers)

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

**Judgement calls (decide before submitting):**

- **IP address:** the TTS worker keeps a salted one-way hash of the IP and
  date for two days to enforce the per-connection audio budget. Play has no
  "IP address" type; the closest is *Device or other IDs* with the purpose
  *Fraud prevention, security, and compliance*. Declaring it is the safer
  reading.
- **Third-party code that collects on its own:** Cloudflare Turnstile (on
  sign-in and bug reports) and the YouTube player (Workshop songs and
  videos, now from `youtube-nocookie.com`). Play asks you to include data
  collected by third-party code in the app. Turnstile's signals (IP, browser
  details) go under *Device or other IDs* → Fraud prevention; YouTube's
  playback data is Google's own processing under its policy. If in doubt,
  declare.
- **Not collected:** location, contacts, photos, files beyond the books the
  user uploads, health, financial info, web history, installed apps. No
  analytics or ads SDKs.

If any feature that sends data changes, update this table and `privacy.html`
together.
