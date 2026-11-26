# Evil Alarm

An Android alarm that is very hard to ignore. It rings at full volume, makes you prove you're awake,
and locks your distracting apps for the first half hour of your day.

## What it can do

### Alarms
- Create, edit, enable and delete alarms, each with a time, optional label and repeat days (or one-off).
- Rings at maximum volume with a full-screen ring screen, even over the lock screen.
- Alarms are rescheduled after a reboot.
- Snooze for 3, 5 or 10 minutes.
- Choose the alarm sound, with preview. Includes the EVIL ALARM track with beat-synced vibration.
  Any `.mp3`, `.ogg`, `.m4a` or `.wav` you add to `app/src/main/assets/sounds/` appears in the list automatically.

### Turning the alarm off
- **Math:** solve 2 problems. Difficulty is Easy, Medium or Hard.
- **QR code / barcode:** scan a code you registered (put it somewhere you have to walk to).
  If the scan fails, you fall back to 5 math problems.
- **Shake:** shake the phone 20 / 40 / 70 times on Easy / Medium / Hard.

### App blocker
- Blocks the apps you pick (Instagram and TikTok by default) using an Accessibility Service.
- The first alarm of the day starts the block after a grace period (15 minutes by default; 0, 10, 15
  or 20), so you can scroll yourself awake but not stay in bed. The clock runs from when the alarm
  rings, whether or not you've turned it off. Snoozes and later alarms that day don't start another.
- Block length is configurable. A full-screen block screen shows a countdown.
- End a block early, or call it off during the grace period, by either:
  - **Math:** solve 5 problems (Hard by default; Easy, Medium or Hard).
  - **QR code / barcode:** scan a second code, separate from your alarm code (the app won't let you
    reuse it). If the scan fails, you fall back to 10 Hard math problems.
- How a block ends is locked while one is running or counting down to its start.
- Start a block manually, or use the 10-second test alarm to try the whole flow without using up the day.

### Staying awake
- **Wake-up check:** 5 minutes after you turn the alarm off, tap a notification within 2 minutes
  or the alarm rings again. Can be switched off in Settings.
- **Bedtime reminder:** a nudge 7, 8, 9 or 10 hours before the day's first alarm (or off).

### Remote trigger
- One person you trust can send you a **nudge** (loud buzzing notification) or set off a full
  **alarm** from a web page that works on any phone, iPhone included. They need a passphrase only
  they have.
- A remote alarm is your normal alarm with their message on the ring screen. It has no snooze,
  doesn't start the app block or the wake-up check, and can be held back during quiet hours.
  Their page shows when it rang and when you're awake.
- Free to run: Firebase Cloud Messaging, a small Vercel project and Upstash Redis. Setup, security
  and revoking access: [remote-web/README.md](remote-web/README.md). Test checklist:
  [remote-web/TESTING.md](remote-web/TESTING.md).

### Stats
- Streak of mornings where the block wasn't ended early.
- Last 7 days, blocked-app attempts, time to get up, and times you fell back asleep.

### Setup
- Step-by-step setup on first launch (re-runnable from Settings) that walks through the required permissions.
- Battery-optimisation tips for Samsung, Xiaomi, OnePlus/Oppo/Realme, Huawei/Honor and Vivo.

## Run it on your phone

1. Install [Android Studio](https://developer.android.com/studio) and open this folder.
   Let it sync. It may offer to install Android SDK 36; accept.
2. On your phone: **Settings → About phone** → tap **Build number** 7 times, then enable
   **Developer options → USB debugging**. Plug the phone in and allow the computer.
3. Pick your phone in the device dropdown and press **Run ▶**.
4. In the app, fix anything listed under **Finish setup**, then use
   **Settings → Test alarm in 10 seconds** and lock the phone.
5. Optional: for the remote trigger, put your `google-services.json` in `app/` before building
   (see [remote-web/README.md](remote-web/README.md)). Without it, the app builds and works
   normally, minus the remote trigger.
