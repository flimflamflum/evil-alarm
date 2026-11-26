'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const els = {
    who: $('who'),
    passphrase: $('passphrase'),
    togglePass: $('toggle-pass'),
    remember: $('remember'),
    connection: $('connection'),
    from: $('from'),
    message: $('message'),
    count: $('count'),
    nudge: $('nudge'),
    alarm: $('alarm'),
    confirm: $('confirm'),
    confirmText: $('confirm-text'),
    confirmYes: $('confirm-yes'),
    confirmNo: $('confirm-no'),
    result: $('result'),
    tracker: $('tracker'),
    trackerTitle: $('tracker-title'),
    stepDelivered: $('step-delivered'),
    stepDone: $('step-done'),
    limits: $('limits'),
  };

  const POLL_MS = 3000;
  const POLL_FOR_MS = 10 * 60 * 1000;
  const NOT_DELIVERED_HINT_MS = 30 * 1000;
  let owner = 'They';
  let busy = false;
  let poll = null; // { id, type, startedAt, timer }

  // ---- Remembered values (this device only). Storage can be unavailable, e.g. private browsing.
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* ignore */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } },
  };
  const KEY_PASS = 'remote-alarm.passphrase';
  const KEY_FROM = 'remote-alarm.from';

  els.passphrase.value = store.get(KEY_PASS) || '';
  els.remember.checked = Boolean(store.get(KEY_PASS));
  els.from.value = store.get(KEY_FROM) || '';

  function rememberNow() {
    if (els.remember.checked && els.passphrase.value.trim()) store.set(KEY_PASS, els.passphrase.value.trim());
    else store.remove(KEY_PASS);
  }

  // ---- Small UI helpers. Everything from the server goes in with textContent, never as HTML.
  function show(el, text, kind) {
    el.textContent = text || '';
    el.classList.toggle('error', kind === 'error');
    el.classList.toggle('ok', kind === 'ok');
  }

  function setBusy(value) {
    busy = value;
    els.nudge.disabled = value;
    els.alarm.disabled = value;
    els.confirmYes.disabled = value;
  }

  function wait(seconds) {
    if (seconds < 60) return `${seconds} s`;
    return `${Math.ceil(seconds / 60)} min`;
  }

  function showLimits(limits) {
    if (!limits) return;
    const parts = [];
    for (const kind of ['alarm', 'nudge']) {
      const l = limits[kind];
      if (!l) continue;
      let text = `${kind === 'alarm' ? 'Alarms' : 'Nudges'}: ${l.remaining} of ${l.limit} left`;
      if (l.remaining < l.limit && l.resetInSeconds > 0) text += ` (next back in ${wait(l.resetInSeconds)})`;
      parts.push(text);
    }
    if (parts.length) els.limits.textContent = parts.join(' · ');
  }

  async function api(path, body) {
    const passphrase = els.passphrase.value.trim();
    if (!passphrase) throw new Error('Enter the passphrase first.');
    let response;
    try {
      response = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${passphrase}` },
        body: JSON.stringify(body || {}),
        cache: 'no-store',
      });
    } catch {
      throw new Error("Couldn't reach the server. Check your connection.");
    }
    const json = await response.json().catch(() => ({}));
    if (!response.ok || !json.ok) {
      const err = new Error(json.error || `Server error (HTTP ${response.status}).`);
      err.status = response.status;
      err.body = json;
      throw err;
    }
    return json;
  }

  // ---- Passphrase check / status
  async function checkConnection() {
    if (!els.passphrase.value.trim()) {
      show(els.connection, '');
      return;
    }
    show(els.connection, 'Checking…');
    try {
      const status = await api('/api/status');
      owner = status.owner || 'They';
      els.who.textContent = `Send ${owner} a nudge, or set off an alarm.`;
      els.confirmText.textContent = `Ring ${owner}'s phone at full volume until they solve the challenge?`;
      show(
        els.connection,
        status.phoneRegistered ? `Passphrase OK. ${owner}'s phone is connected.` : `Passphrase OK, but ${owner}'s phone hasn't registered yet.`,
        status.phoneRegistered ? 'ok' : 'error',
      );
      showLimits(status.limits);
      rememberNow();
    } catch (err) {
      show(els.connection, err.message, 'error');
      if (err.status === 401) store.remove(KEY_PASS);
    }
  }

  // ---- Sending
  async function send(type) {
    if (busy) return;
    const from = els.from.value.trim();
    if (!from) {
      show(els.result, 'Add your name so they know who it is.', 'error');
      els.from.focus();
      return;
    }
    store.set(KEY_FROM, from);
    setBusy(true);
    show(els.result, type === 'alarm' ? 'Setting off the alarm…' : 'Sending the nudge…');
    try {
      const sent = await api('/api/trigger', { type, from, message: els.message.value });
      rememberNow();
      show(els.result, sent.message, 'ok');
      showLimits(sent.limits);
      startTracking(sent.id, type);
    } catch (err) {
      show(els.result, err.message, 'error');
      if (err.body && err.body.limits) showLimits(err.body.limits);
    } finally {
      setBusy(false);
    }
  }

  function startTracking(id, type) {
    stopTracking();
    els.tracker.hidden = false;
    els.trackerTitle.textContent = type === 'alarm' ? 'Alarm sent' : 'Nudge sent';
    setStep(els.stepDelivered, `Waiting for ${owner}'s phone…`, '');
    setStep(els.stepDone, '', '');
    poll = { id, type, startedAt: Date.now(), timer: null };
    schedulePoll(1500);
  }

  function stopTracking() {
    if (poll && poll.timer) clearTimeout(poll.timer);
    poll = null;
  }

  function schedulePoll(delay) {
    if (!poll) return;
    poll.timer = setTimeout(pollOnce, delay);
  }

  function setStep(el, text, state) {
    el.textContent = text;
    el.className = state;
  }

  async function pollOnce() {
    if (!poll) return;
    const current = poll;
    if (document.hidden) return schedulePoll(POLL_MS); // don't poll while the tab is in the background
    try {
      const status = await api('/api/status', { id: current.id });
      if (poll !== current) return;
      showLimits(status.limits);
      if (render(current, status.trigger)) return stopTracking();
    } catch (err) {
      if (err.status === 401) {
        show(els.result, err.message, 'error');
        return stopTracking();
      }
    }
    if (Date.now() - current.startedAt > POLL_FOR_MS) {
      setStep(els.stepDone, 'Stopped checking after 10 minutes.', 'warn');
      return stopTracking();
    }
    schedulePoll(POLL_MS);
  }

  /** Shows what the phone has reported. Returns true when there's nothing more to wait for. */
  function render(current, trigger) {
    const isAlarm = current.type === 'alarm';
    const ack = trigger && trigger.ack;
    if (!ack) {
      if (Date.now() - current.startedAt > NOT_DELIVERED_HINT_MS) {
        setStep(
          els.stepDelivered,
          `Not delivered yet. ${owner}'s phone may be off or offline. It gets it when it's back` +
            (isAlarm ? ' (an alarm that arrives over 10 minutes late shows as a notification instead of ringing).' : '.'),
          'warn',
        );
      }
      return false;
    }
    switch (ack.state) {
      case 'received':
        setStep(els.stepDelivered, isAlarm ? `Ringing on ${owner}'s phone` : `Buzzing on ${owner}'s phone`, 'done');
        setStep(els.stepDone, isAlarm ? 'Waiting for them to solve the challenge…' : 'Waiting for them to tap Seen…', '');
        return false;
      case 'downgraded':
        setStep(els.stepDelivered, `Reached ${owner}'s phone, but it's in quiet hours (or it arrived late), so it showed as a notification instead of ringing.`, 'warn');
        setStep(els.stepDone, 'Waiting for them to tap Seen…', '');
        return false;
      case 'off':
        setStep(els.stepDelivered, `${owner} has the remote trigger switched off right now.`, 'warn');
        return true;
      case 'blocked':
        setStep(els.stepDelivered, `Reached ${owner}'s phone, but its notifications are off, so nothing showed.`, 'warn');
        return true;
      case 'seen':
        markDelivered();
        setStep(els.stepDone, `${owner} saw it 👍`, 'done big');
        return true;
      case 'awake':
        markDelivered();
        setStep(els.stepDone, `${owner} is awake ✅`, 'done big');
        return true;
      default:
        return false;
    }
  }

  function markDelivered() {
    if (!els.stepDelivered.classList.contains('done') && !els.stepDelivered.classList.contains('warn')) {
      setStep(els.stepDelivered, `Reached ${owner}'s phone`, 'done');
    }
  }

  // ---- Wiring
  els.togglePass.addEventListener('click', () => {
    const hidden = els.passphrase.type === 'password';
    els.passphrase.type = hidden ? 'text' : 'password';
    els.togglePass.textContent = hidden ? 'Hide' : 'Show';
  });
  els.passphrase.addEventListener('change', checkConnection);
  els.remember.addEventListener('change', rememberNow);
  els.message.addEventListener('input', () => {
    els.count.textContent = `${Array.from(els.message.value).length}/200`;
  });
  els.nudge.addEventListener('click', () => {
    els.confirm.hidden = true;
    send('nudge');
  });
  els.alarm.addEventListener('click', () => {
    if (busy) return;
    els.confirm.hidden = false;
    els.confirmYes.focus();
  });
  els.confirmYes.addEventListener('click', () => {
    els.confirm.hidden = true;
    send('alarm');
  });
  els.confirmNo.addEventListener('click', () => {
    els.confirm.hidden = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && poll) {
      clearTimeout(poll.timer);
      pollOnce();
    }
  });

  if (els.passphrase.value) checkConnection();
})();
