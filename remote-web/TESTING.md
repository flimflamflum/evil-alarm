# Remote trigger test checklist

Run through this once after setup, and again after changing anything on the phone or the server.
Use two devices: your Android phone, and the sender page on another device (ideally an iPhone in
Safari).

The `adb` commands need USB debugging and the phone plugged in. In PowerShell, set an alias
first:

```powershell
Set-Alias adb "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
```

Watching the phone's logs while you test helps:

```powershell
adb logcat -s RemoteFcmService RemoteClient AlarmService FirebaseMessaging
```

## Before you start

- [ ] `npm test` in `remote-web` passes.
- [ ] App: **Settings → Remote trigger** shows no *Firebase isn't set up* card, the switch is on,
      and it says *Registered …*.
- [ ] **Send a test nudge through the server** buzzes the phone.
- [ ] Everything under **Make sure it gets through** says **On**.
- [ ] Sender page: entering the passphrase shows *Passphrase OK. Theo's phone is connected.*

## Delivery

For each case, send a **Nudge**, then an **ALARM**. Expect:
- **Nudge:** a buzzing heads-up notification, then *Buzzing on …* on the page. Tapping **Seen**
  shows *… saw it 👍*.
- **Alarm:** the ring screen at full alarm volume showing the sender's name and message, with no
  snooze button. The page shows *Ringing on …*, then *… is awake ✅* once you solve the challenge.

Mind the rate limit (3 alarms per 10 minutes by default). Set `ALARM_LIMIT=20` on Vercel while
testing, then remove it.

| # | Case | How | Pass? |
|---|---|---|---|
| 1 | **App open** | Evil Alarm on screen. | [ ] |
| 2 | **App closed** | Swipe Evil Alarm out of Recents, then send. (Not *Force stop*: that blocks all push until you reopen the app; see 2b.) | [ ] |
| 2b | Force-stopped (expected to fail) | `adb shell am force-stop com.evilalarm.app` → send → nothing arrives and the page says *Not delivered yet*. Open the app: messages within their TTL then arrive. | [ ] |
| 3 | **Screen off / locked** | Lock the phone, wait 1 min, send. The alarm turns the screen on over the lock screen. | [ ] |
| 4 | **Phone dozing** | See [Doze](#doze) below. Both should arrive within seconds; high-priority FCM is exempt from Doze. | [ ] |
| 5 | **Do Not Disturb on** | Turn DND on (default settings). **Alarm rings**; **nudge is silent** but still shows in the shade. If the alarm is silent, check *DND → Alarms* is allowed. | [ ] |
| 6 | **Restricted battery (fallback)** | `adb shell am set-standby-bucket com.evilalarm.app restricted` → close the app → send an alarm. It should still ring (log: *using an alarm clock*), possibly delayed. Undo: `adb shell am set-standby-bucket com.evilalarm.app active`. | [ ] |
| 7 | **Full-screen permission off** | Turn off *full screen notifications* for Evil Alarm → lock → send an alarm. You get a heads-up notification while it rings; tapping it opens the ring screen. Turn it back on. | [ ] |
| 8 | **Quiet hours** | Set quiet hours to include now → send an alarm. It arrives as a nudge noted *Quiet hours*, and the page says it showed as a notification. | [ ] |
| 9 | **Remote trigger off** | Switch it off → send. Nothing on the phone; the page says it's switched off. | [ ] |
| 10 | **Offline, then late** | Airplane mode → send an alarm → wait 11 minutes → airplane mode off. It arrives as a nudge noted *arrived late*. | [ ] |
| 11 | **During a normal alarm** | Start **Settings → Test alarm in 10 seconds**, and while it rings send a remote alarm. The ring screen adds the sender's message; solving it acknowledges *awake*. | [ ] |

### Doze

```powershell
adb shell dumpsys battery unplug
adb shell input keyevent KEYCODE_SLEEP
adb shell dumpsys deviceidle force-idle
adb shell dumpsys deviceidle get deep        # should print IDLE
```

Send a nudge and an alarm from the page now. Afterwards, put the phone back to normal:

```powershell
adb shell dumpsys deviceidle unforce
adb shell dumpsys battery reset
```

## Security

| # | Case | How | Expected | Pass? |
|---|---|---|---|---|
| 12 | **Wrong passphrase** | Enter a wrong one on the page. | *Wrong passphrase.* Nothing reaches the phone. | [ ] |
| 13 | **Lockout** | 10 wrong passphrases in a row from one device. | The 11th try, even with the right passphrase, says *Too many wrong attempts* for 15 minutes. Other networks (e.g. mobile data vs Wi-Fi) are unaffected. | [ ] |
| 14 | **Wrong device secret** | In the app, change one character of the device secret → **Register this phone**. | *Wrong device secret.* Put it back and register again. | [ ] |
| 15 | **Rate limit hit** | Send 4 alarms in a row (default limit). | The 4th says *Rate limit hit: at most 3 alarms per 10 minutes. Try again in …* and the counter shows 0 left. Nudges still work. | [ ] |
| 16 | **Access revoked** | `npm run secrets -- --sender` → replace `SENDER_PASSPHRASE_HASH` in Vercel → **Redeploy**. | The old passphrase gets *Wrong passphrase*; the new one works. The app needed no change, and **Send a test nudge** still works. | [ ] |
| 17 | **No secrets in the page** | On the sender page, view source and the loaded `app.js`. | No passphrase, hash, service account or device secret anywhere. | [ ] |
| 18 | **Long or odd input** | Paste 250 characters into the message (the field stops at 200). Use emoji in your name. | The phone shows the text exactly; nothing renders as HTML. | [ ] |
| 19 | **Other sites can't send** | From another site's console: `fetch('https://YOUR.vercel.app/api/trigger',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})` | Blocked by CORS (no preflight response). | [ ] |

## Without a server

- **App only:** **Settings → Remote trigger → Try a remote alarm in 10 seconds**, then lock the
  phone. You should get the full ring screen with *From Test*, no snooze button, and no wake-up
  check afterwards.
- **Page only:** `npm run preview` in `remote-web`, then open <http://localhost:4173> with the
  passphrase `preview-passphrase`. A pretend phone acknowledges every send.
