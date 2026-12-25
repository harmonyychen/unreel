'use strict';

const { maxMinutes, minute, dailyMs } = UnreelTimers;
const waitMs = 10_000;
const timers = document.querySelector('#timers');
const settings = document.querySelector('#settings');
const start = document.querySelector('#start');
const save = document.querySelector('#save');
const saved = document.querySelector('#saved');
const error = document.querySelector('#error');
const notice = document.querySelector('#notice');
const cards = Object.keys(Breaks.sites).map(makeCard);
let readyAt = 0, pending;
let countdown, saving = false;

function makeCard(site) {
  const section = Breaks.card(site, '#controls', '#timers .cards');
  const pref = Breaks.card(site, '#defaults', '#settings .cards', 'default-' + site);
  const controls = (element) => ({
    minutes: element.querySelector('input[type=number]'),
    selected: element.querySelector('input[type=checkbox]'),
  });
  const { minutes, selected } = controls(section);
  const defaults = controls(pref);
  const choose = section.querySelector('[data-action=choose]');
  const cancel = section.querySelector('[data-action=cancel]');
  const partial = section.querySelector('.partial');
  partial.id = site + '-hint';
  const track = section.querySelector('progress');
  const output = section.querySelector('output');
  const name = Breaks.sites[site];
  selected.setAttribute('aria-label', 'Include ' + name);
  minutes.setAttribute('aria-label', name + ' duration in minutes');
  minutes.setAttribute('aria-describedby', partial.id);
  defaults.minutes.setAttribute('aria-label', name + ' default duration in minutes');
  defaults.selected.setAttribute('aria-label', 'Select ' + name + ' by default');
  choose.setAttribute('aria-label', 'Start break for ' + name);
  cancel.setAttribute('aria-label', 'Cancel break request for ' + name);

  const card = { site, section, minutes, selected, defaults, choose, cancel, partial };
  for (const field of [minutes, defaults.minutes]) {
    field.title = 'Choose 1–5 minutes. Zero keeps this site blocked.';
    field.addEventListener('focus', () => field.select());
  }
  minutes.addEventListener('input', () => {
    if (minutes.valueAsNumber > 0) selected.checked = true;
    beginWait();
  });
  selected.addEventListener('change', beginWait);
  choose.addEventListener('click', () => {
    card.editing = true;
    refreshLayout();
    if (selected.checked && minutes.valueAsNumber > 0) beginWait();
    minutes.focus();
  });
  cancel.addEventListener('click', () => {
    resetCard(card);
    refreshLayout();
    choose.focus();
  });
  section.addEventListener('keydown', event => {
    if (event.key === 'Escape' && card.editing) cancel.click();
  });

  card.render = ({ active, remaining, cooldownUntil }, record, now) => {
    const mode = active ? 'running' : cooldownUntil || !remaining ? 'locked' : 'ready';
    const limit = mode === 'ready' ? Math.min(maxMinutes * minute, remaining) : 0;
    // A focus refresh or countdown tick must not erase a pending edit.
    if (card.mode !== mode || card.limit !== limit) {
      card.mode = mode;
      card.limit = limit;
      minutes.max = Math.ceil(limit / minute);
      resetCard(card);
      refreshLayout();
    }
    if (active) {
      output.value = Breaks.clock(record.end - now, true);
      track.max = record.end - record.start;
      track.value = now - record.start;
    }
  };
  return card;
}

function resetCard(card) {
  card.editing = false;
  card.minutes.value = Math.min(card.preset.minutes, Number(card.minutes.max));
  card.selected.checked = card.preset.selected;
}

// Opening the dashboard never selects a break, even with saved durations.
function refreshLayout() {
  for (const card of cards) {
    const { section, mode, selected, minutes, choose, cancel } = card;
    const edit = mode === 'ready' && card.editing;
    selected.hidden = selected.disabled = minutes.disabled = !edit;
    section.querySelector('.duration').hidden = !edit;
    section.querySelector('.state').hidden = edit;
    section.querySelector('.countdown').hidden = mode !== 'running';
    choose.hidden = mode !== 'ready' || edit;
    cancel.hidden = !edit;
    const status = mode === 'running' ? 'On break' : mode === 'ready' ? 'No active break' : 'Blocked';
    Breaks.showStatus(section, status);
  }
  updateStart();
}

function selection() {
  const entries = [];
  for (const { site, selected, minutes, limit } of cards) {
    if (minutes.disabled || !selected.checked) continue;
    if (!minutes.validity.valid) return [];
    if (!minutes.valueAsNumber) continue;
    const duration = Math.min(minutes.valueAsNumber * minute, limit);
    entries.push({ site, duration });
  }
  return entries;
}

function cancelWait() {
  readyAt = 0;
  pending = undefined;
  notice.textContent = '';
  clearTimeout(countdown);
}

function beginWait() {
  cancelWait();
  const requests = selection();
  if (requests.length) {
    pending = JSON.stringify(requests);
    readyAt = performance.now() + waitMs;
  }
  updateStart();
}

function updateStart() {
  clearTimeout(countdown);
  for (const { minutes, selected, limit, partial } of cards) {
    const value = minutes.valueAsNumber * minute;
    const invalid = !minutes.disabled && selected.checked && !minutes.validity.valid;
    minutes.setAttribute('aria-invalid', String(invalid));
    partial.textContent = invalid ? 'Enter 0–' + minutes.max + ' whole minutes' :
      selected.checked && value > limit ? 'Limited to ' + Breaks.clock(limit, true) : '';
  }
  // An unrelated timer can expire during the wait. Only a changed selection
  // needs a new wait, even when the two break cards change layout.
  const requests = selection();
  if (readyAt && pending !== JSON.stringify(requests)) cancelWait();
  const left = Math.max(0, readyAt - performance.now());
  start.hidden = cards.every(card => card.minutes.disabled);
  start.disabled = saving || !requests.length || left > 0;
  start.textContent = left ? 'Ready in ' + Math.ceil(left / 1000) + 's' :
    !readyAt && !start.disabled ? 'Begin 10s wait' : 'Start now';
  if (left) countdown = setTimeout(updateStart, Math.min(1000, Math.ceil(left)));
  else if (readyAt) notice.textContent = 'Ready. Choose Start now to begin your break.';
}

start.addEventListener('click', async () => {
  const requests = selection();
  if (saving || timers.hidden || !requests.length) return;
  // Prefilled durations still need an explicit ten-second wait.
  if (!readyAt || pending !== JSON.stringify(requests)) return beginWait();
  if (performance.now() < readyAt) return;
  saving = start.disabled = true;
  cancelWait();
  for (const card of cards) {
    if (!requests.some(entry => entry.site === card.site)) resetCard(card);
  }
  refreshLayout();
  await Promise.all(requests.map(({ site, duration }) => Breaks.update(site, (_, state, now) => {
    if (state.active || state.cooldownUntil || duration > state.remaining ||
        !Number.isSafeInteger(duration) || duration <= 0 || duration > maxMinutes * minute) return;
    return { site, start: now, end: now + duration, spent: dailyMs - state.remaining };
  })));
  await Promise.all(cards.map(card => card.refresh()));
  saving = false;
  updateStart();
});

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
  if (switching) {
    cancelWait();
    for (const card of cards) if (card.editing) resetCard(card);
    refreshLayout();
  }
}

function loadDefaults(values) {
  for (const card of cards) {
    const value = values?.[card.site];
    const valid = Number.isInteger(value?.minutes) && value.minutes >= 0 && value.minutes <= maxMinutes;
    card.preset = { minutes: valid ? value.minutes : 0, selected: value?.selected !== false };
    card.defaults.minutes.value = card.preset.minutes;
    card.defaults.selected.checked = card.preset.selected;
    resetCard(card);
  }
  cancelWait();
  refreshLayout();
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
  for (const card of cards) card.refresh = Breaks.watch(card.section, card.render);
}
init();
