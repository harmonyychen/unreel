'use strict';

const { maxMinutes, minute, waitMs } = UnreelTimers;
const timers = document.querySelector('#timers');
const settings = document.querySelector('#settings');
const cards = Breaks.bind(makeCard, Settings.load);

// Editing stays local. A click schedules both boundaries for all open tabs.
function makeCard(site, signal, pref) {
  const section = Breaks.card(site, '#controls', '#timers .cards');
  const actions = section.querySelector('.actions');
  const minutes = actions.querySelector('input');
  const start = actions.querySelector('[data-action=start]');
  const cancel = actions.querySelector('[data-action=cancel]');
  const partial = section.querySelector('.partial');
  const countdown = section.querySelector('.countdown');
  const track = section.querySelector('progress');
  const output = section.querySelector('output');
  const name = Breaks.sites[site] || site;
  partial.id = section.id + '-hint';
  minutes.setAttribute('aria-label', name + ' duration in minutes');
  minutes.setAttribute('aria-describedby', partial.id);
  minutes.title = 'Choose 1–5 minutes. Zero keeps this site blocked.';
  minutes.addEventListener('focus', () => minutes.select());

  // Retain any preset saved before the daily limit editor was introduced.
  const valid = Number.isInteger(pref?.minutes) && pref.minutes >= 0 && pref.minutes <= maxMinutes;
  const preset = pref?.selected === false ? 0 : valid ? pref.minutes : maxMinutes;
  let mode, limit = 0, saving = false;

  function duration() {
    if (mode !== 'ready' || !minutes.validity.valid || !minutes.valueAsNumber) return 0;
    return Math.min(minutes.valueAsNumber * minute, limit);
  }

  function showRequest() {
    const ms = mode === 'waiting' ? limit : duration();
    const invalid = mode === 'ready' && !minutes.validity.valid;
    minutes.setAttribute('aria-invalid', String(invalid));
    partial.textContent = invalid ? 'Enter 0–' + minutes.max + ' whole minutes' :
      ms % minute ? 'Limited to ' + Breaks.clock(ms, true) + ' left today' : '';
    partial.hidden = !partial.textContent;
    minutes.disabled = saving || mode !== 'ready';
    start.disabled = minutes.disabled || !ms;
  }

  function reset() {
    const maximum = Math.ceil(limit / minute);
    minutes.value = mode === 'waiting' ? maximum : Math.min(preset, maximum);
    showRequest();
  }

  minutes.addEventListener('input', showRequest);
  start.setAttribute('aria-label', 'Start break for ' + name);
  actions.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (mode === 'waiting') cancel.click();
    else reset();
  });

  start.addEventListener('click', async () => {
    const ms = duration();
    if (saving || timers.hidden || !ms) return;
    saving = true;
    showRequest();
    const ok = await Breaks.update(site, (_, state, now) => {
      if (state.pending || state.active || state.cooldownUntil || ms > state.remaining ||
          !Number.isSafeInteger(ms) || ms <= 0 || ms > maxMinutes * minute) return;
      const start = now + waitMs;
      return { site, requestedAt: now, start, end: start + ms, spent: state.used };
    });
    await refresh();
    saving = false;
    showRequest();
    if (ok && mode === 'waiting' && !timers.hidden) cancel.focus({ preventScroll: true });
  });

  function render({ pending, active, remaining, cooldownUntil }, record, now) {
    const next = pending ? 'waiting' : active ? 'running' : cooldownUntil || !remaining ? 'locked' : 'ready';
    const available = pending ? record.end - record.start :
      next === 'ready' ? Math.min(maxMinutes * minute, remaining) : 0;
    // Focus events and countdown ticks must not erase edits on an idle card.
    if (mode !== next || limit !== available) {
      mode = next;
      limit = available;
      minutes.max = Math.ceil(limit / minute);
      actions.hidden = !pending && mode !== 'ready';
      start.hidden = mode !== 'ready';
      countdown.hidden = !active;
      section.querySelector('.state').hidden = false;
      if (!pending) Breaks.showStatus(section, active ? 'On break' : limit ? 'No active break' : 'Blocked');
      reset();
    }
    if (active) {
      output.value = Breaks.clock(record.end - now, true);
      track.max = record.end - record.start;
      track.value = now - record.start;
    }
  }

  const refresh = Breaks.watch(section, render, signal);
  return { section, refresh, reset };
}

function navigate() {
  const editing = location.hash === '#settings';
  const switching = timers.hidden !== editing;
  timers.hidden = editing;
  settings.hidden = !editing;
  document.title = (editing ? 'Settings' : 'Break timers') + ' · Unreel';
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === (editing ? '#settings' : '#timers')) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  Settings.clearMessage();
  if (switching) for (const card of cards.values()) card.reset();
}

window.addEventListener('hashchange', navigate);
navigate();
