'use strict';

const { maxMinutes, minute, dailyMs } = UnreelTimers;
const waitMs = 10_000;
const timers = document.querySelector('#timers');
const settings = document.querySelector('#settings');
const save = document.querySelector('#save');
const saved = document.querySelector('#saved');
const error = document.querySelector('#error');
const cards = Object.keys(Breaks.sites).map(makeCard);

// Keep each request local to its card. Only confirmed breaks go into storage.
function makeCard(site) {
  const section = Breaks.card(site, '#controls', '#timers .cards');
  const pref = Breaks.card(site, '#defaults', '#settings .cards', 'default-' + site);
  const defaults = {
    minutes: pref.querySelector('input[type=number]'),
    selected: pref.querySelector('input[type=checkbox]'),
  };
  const actions = section.querySelector('.actions');
  const minutes = actions.querySelector('input');
  const start = actions.querySelector('button');
  const partial = section.querySelector('.partial');
  const notice = section.querySelector('.notice');
  const countdown = section.querySelector('.countdown');
  const track = section.querySelector('progress');
  const output = section.querySelector('output');
  const name = Breaks.sites[site];
  partial.id = site + '-hint';
  minutes.setAttribute('aria-label', name + ' duration in minutes');
  minutes.setAttribute('aria-describedby', partial.id);
  defaults.minutes.setAttribute('aria-label', name + ' default duration in minutes');
  defaults.selected.setAttribute('aria-label', 'Prefill the duration for ' + name);
  for (const field of [minutes, defaults.minutes]) {
    field.title = 'Choose 1–5 minutes. Zero keeps this site blocked.';
    field.addEventListener('focus', () => field.select());
  }

  let mode, limit = 0, preset = 0, pending = 0, readyAt = 0, timeout, saving = false;
  function duration() {
    if (mode !== 'ready' || !minutes.validity.valid || !minutes.valueAsNumber) return 0;
    return Math.min(minutes.valueAsNumber * minute, limit);
  }

  function showRequest() {
    clearTimeout(timeout);
    const ms = duration();
    const invalid = mode === 'ready' && !minutes.validity.valid;
    minutes.setAttribute('aria-invalid', String(invalid));
    partial.textContent = invalid ? 'Enter 0–' + minutes.max + ' whole minutes' :
      ms % minute ? 'Limited to ' + Breaks.clock(ms, true) + ' left today' : '';
    partial.hidden = !partial.textContent;
    const left = Math.max(0, readyAt - performance.now());
    start.disabled = saving || !ms || left > 0;
    start.textContent = left ? 'Ready in ' + Math.ceil(left / 1000) + 's' : pending ? 'Start now' : 'Start break';
    start.setAttribute('aria-label', start.textContent + ' for ' + name);
    notice.textContent = pending && !left ? name + ' break ready. Click Start now to confirm.' : '';
    if (left) timeout = setTimeout(showRequest, Math.min(1000, Math.ceil(left)));
  }

  function reset() {
    pending = readyAt = 0;
    minutes.value = Math.min(preset, Math.ceil(limit / minute));
    showRequest();
  }

  function beginWait() {
    pending = duration();
    readyAt = pending ? performance.now() + waitMs : 0;
    showRequest();
  }

  minutes.addEventListener('input', beginWait);
  actions.addEventListener('keydown', event => {
    if (event.key === 'Escape') reset();
  });
  start.addEventListener('click', async () => {
    const ms = duration();
    if (saving || timers.hidden || !ms) return;
    // Opening the page with a saved duration never starts the wait.
    if (pending !== ms) return beginWait();
    if (performance.now() < readyAt) return;
    saving = start.disabled = minutes.disabled = true;
    const ok = await Breaks.update(site, (_, state, now) => {
      if (state.active || state.cooldownUntil || ms > state.remaining ||
          !Number.isSafeInteger(ms) || ms <= 0 || ms > maxMinutes * minute) return;
      return { site, start: now, end: now + ms, spent: dailyMs - state.remaining };
    });
    if (!ok) await refresh();
    saving = false;
    minutes.disabled = mode !== 'ready';
    showRequest();
  });

  function render({ active, remaining, cooldownUntil }, record, now) {
    const next = active ? 'running' : cooldownUntil || !remaining ? 'locked' : 'ready';
    const available = next === 'ready' ? Math.min(maxMinutes * minute, remaining) : 0;
    // Focus events and unrelated clock ticks must not reset a pending wait.
    if (mode !== next || limit !== available) {
      mode = next;
      limit = available;
      minutes.max = Math.ceil(limit / minute);
      actions.hidden = minutes.disabled = mode !== 'ready';
      countdown.hidden = !active;
      section.querySelector('.state').hidden = false;
      Breaks.showStatus(section, active ? 'On break' : limit ? 'No active break' : 'Blocked');
      reset();
    }
    if (active) {
      output.value = Breaks.clock(record.end - now, true);
      track.max = record.end - record.start;
      track.value = now - record.start;
    }
  }

  let refresh;
  return {
    site, defaults, reset,
    watch() { refresh = Breaks.watch(section, render); },
    load(value) {
      const valid = Number.isInteger(value?.minutes) && value.minutes >= 0 && value.minutes <= maxMinutes;
      defaults.minutes.value = valid ? value.minutes : maxMinutes;
      defaults.selected.checked = value?.selected !== false;
      preset = defaults.selected.checked ? defaults.minutes.valueAsNumber : 0;
      reset();
    },
  };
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
  saved.textContent = '';
  if (switching) for (const card of cards) card.reset();
}

function loadDefaults(values) {
  for (const card of cards) card.load(values?.[card.site]);
}

settings.addEventListener('input', () => { saved.textContent = ''; });
settings.addEventListener('submit', async event => {
  event.preventDefault();
  if (save.disabled || !settings.reportValidity()) return;
  const breakDefaults = {};
  for (const { site, defaults } of cards) {
    breakDefaults[site] = { minutes: defaults.minutes.valueAsNumber, selected: defaults.selected.checked };
  }
  save.disabled = true;
  error.hidden = true;
  try {
    await chrome.storage.local.set({ breakDefaults });
    loadDefaults(breakDefaults);
    saved.textContent = 'Settings saved';
  } catch {
    error.hidden = false;
  } finally {
    save.disabled = false;
  }
});

window.addEventListener('hashchange', navigate);
navigate();
async function init() {
  try {
    loadDefaults((await chrome.storage.local.get('breakDefaults')).breakDefaults);
  } catch {
    loadDefaults();
  }
  save.disabled = false;
  for (const card of cards) card.watch();
}
init();
