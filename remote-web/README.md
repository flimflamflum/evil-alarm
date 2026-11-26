# Evil Alarm remote trigger

Lets **one person you trust** open a web page (an iPhone works fine) and either send you a
**nudge** (a loud, buzzing notification) or set off a full **alarm** on your phone. The alarm is
Evil Alarm's normal ring: full volume on the alarm stream, over the lock screen, and only your
usual challenge turns it off. Their page then shows whether it got through and when you're awake.

Everything runs on free tiers: Firebase Cloud Messaging (Spark plan), Vercel (Hobby) and
Upstash Redis (free).

```
 sender's browser ──HTTPS──▶ Vercel functions ──FCM HTTP v1──▶ your phone (Evil Alarm)
   (passphrase)              │  checks passphrase, rate limits      │
                             └─ Upstash Redis ◀──── register / ack ─┘ (device secret)
```

- **Sender passphrase**: only your trusted person has it. The server stores only a scrypt hash
  (`SENDER_PASSPHRASE_HASH`).
- **Device secret**: only your phone has it, so only your phone can register or acknowledge. The
  server stores only its SHA-256 (`DEVICE_SECRET_SHA256`).
- **Firebase service-account key**: only the server has it, in a Vercel environment variable.
  It never reaches the browser.

Contents: [Setup](#setup) · [Permissions on the phone](#permissions-on-the-phone) ·
[Revoking access](#revoking-access) · [Limits and settings](#limits-and-settings) ·
[How it behaves](#how-it-behaves) · [Troubleshooting](#troubleshooting) · [Testing](TESTING.md)

---

## Setup

Takes about 20 minutes. You need Node.js 20+ on your computer, a Google account, a Vercel account
(sign in with GitHub) and this repo on GitHub.

### 1. Create the Firebase project (free Spark plan)

1. Go to <https://console.firebase.google.com> → **Create a project**. Any name works. You can
   turn Google Analytics off; it isn't used. New projects are on the free **Spark** plan. Don't
   upgrade: nothing here needs Blaze.
2. On the project overview, click the **Android** icon to add an app:
   - **Package name:** `com.evilalarm.app` (it must match exactly)
   - Nickname and SHA-1: leave blank.
3. **Download `google-services.json`** and put it at **`app/google-services.json`** in this repo
   (next to `app/build.gradle.kts`). It's git-ignored, so it won't be committed. Skip the
   console's "Add Firebase SDK" steps; the app already has them.
4. Check **Project settings → Cloud Messaging** shows **Firebase Cloud Messaging API (V1): Enabled**.
   It is by default. If it's disabled, use the ⋮ menu there to enable it.

### 2. Get the service-account key

1. **Project settings → Service accounts → Generate new private key → Generate key**. A JSON file
   downloads.
2. Treat this file like a password: anyone with it can send push messages as your project. You'll
   paste it into Vercel in step 5, then **delete the downloaded file**. Never commit it.

### 3. Generate the secrets

```powershell
cd remote-web
npm run secrets
```

It prints four values (nothing is sent anywhere):

| Value | Where it goes |
|---|---|
| **Device secret** | Typed into the app once (step 7). |
| `DEVICE_SECRET_SHA256` | Vercel env var. |
| **Sender passphrase** | Give it to your trusted person privately (in person, or a message app you trust). |
| `SENDER_PASSPHRASE_HASH` | Vercel env var. |

The passphrase is random, like `k7qfx-m9xtr-…`, and is easy to type on a phone. To choose your own
instead, run `npm run secrets -- --own` (at least 12 characters; longer is better).

### 4. Deploy to Vercel (free Hobby plan)

1. <https://vercel.com/new> → import this GitHub repo.
2. **Root Directory:** click *Edit* and choose **`remote-web`**. **Framework Preset:** *Other*.
   Leave the build settings empty.
3. **Deploy.** The first deploy works, but sending fails until you finish steps 5 and 6.

(CLI alternative: `cd remote-web` then `npx vercel`, and link it to a new project.)

### 5. Add Upstash Redis and the environment variables

**Redis:** in the Vercel project → **Storage → Create Database → Upstash for Redis** (from the
Marketplace) → free plan → connect it to this project. This adds `KV_REST_API_URL` and
`KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `_TOKEN`; either pair works).
If you'd rather create the database at <https://console.upstash.com>, add
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` yourself from its **REST API** section.

**Environment variables:** go to **Settings → Environment Variables**, environment **Production**,
and tick **Sensitive** for the secret ones:

| Name | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | The entire contents of the service-account JSON from step 2. Base64 of it also works. |
| `SENDER_PASSPHRASE_HASH` | From `npm run secrets`. Starts with `scrypt:`. |
| `DEVICE_SECRET_SHA256` | From `npm run secrets`. 64 hex characters. |
| `OWNER_NAME` | Your name as the sender page shows it, e.g. `Theo` → "Theo is awake ✅". |
| `ALARM_LIMIT`, `ALARM_WINDOW_MINUTES` | *Optional.* Default 3 alarms per 10 minutes. |
| `NUDGE_LIMIT`, `NUDGE_WINDOW_MINUTES` | *Optional.* Default 10 nudges per 10 minutes. |

### 6. Redeploy

Environment variables only apply to new deployments. Go to **Deployments → ⋯ on the latest →
Redeploy**. Your page is at the project's production URL, e.g. `https://your-project.vercel.app`.
Use the production URL: Vercel puts a login wall on preview URLs.

### 7. Build and install the app

With `app/google-services.json` in place, build the debug APK (from the repo root):

```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"; .\gradlew.bat :app:assembleDebug
```

This creates `app/build/outputs/apk/debug/app-debug.apk`. To install it, either:

- **USB:** turn on *Developer options → USB debugging*, plug in, then:

  ```powershell
  & "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r app\build\outputs\apk\debug\app-debug.apk
  ```

- **Sideload:** copy the APK to the phone, open it from Files, and allow *Install unknown apps* for
  Files when asked.
- **Or** press **Run ▶** in Android Studio.

Debug builds are signed with your computer's debug key. Updates install over the top as long as
you build on the same computer. If you'd like a release APK instead, use Android Studio's
**Build → Generate Signed App Bundle / APK** and keep that keystore safe. You can't install a
build signed with a different key over the old one without uninstalling it first, which wipes
your alarms.

### 8. Connect the phone

In Evil Alarm: **Settings → Remote trigger**.

1. Turn on **Remote trigger**.
2. **Server URL:** your production URL (`https://…vercel.app`).
3. **Device secret:** the one from step 3.
4. Tap **Register this phone**. You should see "Phone registered."
5. Tap **Send a test nudge through the server**. The phone should buzz within seconds. This proves
   Firebase, Vercel, Redis and the device secret all work.
6. Fix anything red under **Make sure it gets through** (next section).

### 9. Hand over the page

Send your trusted person the production URL and, separately, the passphrase. On iPhone they can
**Share → Add to Home Screen** to get an app-like icon. If they tick **Remember on this device**,
Safari keeps the passphrase in that phone's local storage. That's handy, but anyone with that
unlocked phone could use it. Leaving it unticked means typing it each time.

---

## Permissions on the phone

The **Remote trigger** screen shows these with a **Fix** button that opens the right settings page.

| What | Why | What you do |
|---|---|---|
| **Notifications** (Android 13+) | Nudges are notifications, and the alarm screen launches through one. | Allow when asked, or tap **Fix**. |
| **Full-screen alarms** (`USE_FULL_SCREEN_INTENT`, Android 14+) | Lets the alarm take over the lock screen instead of showing a banner. Sideloaded apps usually have it, but Android can revoke it. | If it's red, tap **Fix** → turn on *Allow full screen notifications*. Without it you still get a heads-up notification, and tapping it opens the alarm. |
| **Exact alarms** | Used for the fallback below, and for normal alarms. | Granted automatically on Android 13+. |
| **Unrestricted battery** | In the *Restricted* battery bucket, Android delays or drops push messages, and won't let them start the alarm. | Tap **Fix** → *Allow*. Samsung, Xiaomi and others have an extra list; the main setup screen gives phone-specific tips. |
| **Do Not Disturb** | Nothing to grant. Remote alarms play on the **alarm** stream, which DND lets through by default. Nudges are ordinary notifications, so DND silences them (on purpose). | Only if alarms don't ring under DND: *Settings → Do Not Disturb → Alarms* must be allowed. The app doesn't ask for DND access because it doesn't need it. |

**Starting the alarm from a push (Android 12+ / 14+):** apps normally can't start a foreground
service from the background. A **high-priority FCM data message** is an exception: it gives the
app a few seconds to start one, which is how the alarm starts even when the app is closed or the
phone is dozing. The ring service's type is `mediaPlayback`, which needs no runtime permission
(the manifest declares `FOREGROUND_SERVICE_MEDIA_PLAYBACK`). If Android still refuses, for
example because it demoted the message after the app was put in the Restricted bucket, the app
sets an alarm clock one second out. Alarm clocks are always allowed to start the ring.

**Force stop:** if you *Force stop* Evil Alarm in Settings, Android delivers no push messages to
it until you open it again. That's an Android rule. Swiping it out of Recents is fine.

---

## Revoking access

- **Instantly, from the phone:** switch **Remote trigger** off. Anything sent is ignored, and the
  sender's page says it's switched off.
- **For good, without touching the app:** make a new passphrase and swap the hash:
  ```powershell
  cd remote-web
  npm run secrets -- --sender
  ```
  Put the new `SENDER_PASSPHRASE_HASH` in Vercel → **Redeploy**. The old passphrase stops working
  as soon as the redeploy finishes. Give the new one to whoever should have it.
- **Phone secret leaked?** Run `npm run secrets`, update `DEVICE_SECRET_SHA256` in Vercel and
  redeploy, then enter the new device secret in the app and tap **Register this phone**.
- **Service-account key leaked?** In Google Cloud console → IAM → Service accounts, delete that
  key, generate a new one, and update `FIREBASE_SERVICE_ACCOUNT`.

## Limits and settings

- **Rate limits** (sliding window, shared across all senders): 3 alarms / 10 min and 10 nudges /
  10 min by default; change them with the env vars above. A send that fails doesn't count. When
  the limit is hit, the page says how long until the next one is allowed.
- **Wrong passphrase:** 10 wrong tries from one IP locks that IP out for 15 minutes (and each
  further try restarts the 15 minutes). With a random passphrase, guessing is hopeless anyway.
- **Input:** name 1–40 characters, message up to 200. Control characters and text-direction
  tricks are stripped. The server rejects anything else, and the app checks again.
- **Quiet hours** (in the app): remote alarms arrive as a nudge instead of ringing.
- **Free tiers:** each send uses a few Redis commands, and each status check while the page
  watches for "awake" (every 3 s, for up to 10 min) uses a few more. That's far below Upstash's
  free monthly allowance and Vercel's free invocations for a personal tool.

## How it behaves

- **Nudge:** heads-up notification titled "*Name* needs you" with a strong vibration pattern and
  a **Seen** button. Tapping Seen shows "Theo saw it 👍" on the sender's page.
- **Alarm:** exactly your normal alarm: your sound at maximum alarm volume, beat-synced vibration,
  over the lock screen, and your dismiss challenge (math, QR or shake, with the usual fallbacks).
  The sender's name and message are on the ring screen. Remote alarms have **no snooze**, **don't
  start the app block**, **don't schedule the wake-up check** and **don't count in your stats**.
  If a normal alarm is already ringing, the remote message is added to it.
- **Late or quiet:** an alarm that arrives more than 10 minutes late (phone was off or offline),
  or during quiet hours, shows as a nudge instead. FCM keeps trying for up to an hour.
- **What the sender sees:** Sent → *Ringing on Theo's phone* (or *quiet hours / late, shown as a
  notification*, *switched off*, *notifications are off*) → **Theo is awake ✅** once you solve
  the challenge.
- **What passes through whom:** the name and message go through Google's FCM to your phone, and
  sit in your Upstash database for 24 hours (for the acknowledgement), then expire.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| App says *Firebase isn't set up* | `app/google-services.json` was missing when you built. Add it and rebuild. |
| Register: *Wrong device secret* | The app's device secret doesn't match `DEVICE_SECRET_SHA256`, or you didn't redeploy after setting it. |
| Register: *Couldn't get a push token* | Phone offline, or Google Play services missing or outdated. |
| Page: *Server not configured: …* | That env var is missing or malformed. Fix it, then redeploy. |
| Page: *registration has expired* | The phone's push token changed (app data cleared, reinstalled). Tap **Register this phone** again. |
| Page: *Not delivered yet* | Phone off, offline, force-stopped, or battery Restricted. |
| Page: *different Firebase projects* | `google-services.json` and the service account come from different Firebase projects. |
| Rings, but no full-screen | Full-screen alarms permission is off. See the permissions table. |

Logs on the phone: `adb logcat -s RemoteFcmService RemoteClient AlarmService`.
Logs on Vercel: Project → **Logs**.

## Developing

```powershell
cd remote-web
npm test          # real handlers against in-memory fakes of Redis, Google OAuth and FCM
npm run preview   # the sender page at http://localhost:4173 with a pretend phone (passphrase: preview-passphrase)
```

No npm packages: Upstash is called over its REST API, and the Google OAuth JWT is signed with
`node:crypto`. Layout: `api/` routes, `lib/` shared code, `public/` the static page,
`scripts/make-secrets.mjs`, `test/`.
