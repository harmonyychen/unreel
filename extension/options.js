'use strict';

const waitMs = 10_000;
const template = document.querySelector('#controls');
const error = document.querySelector('#error');

for (const section of document.querySelectorAll('section')) {
  section.append(template.content.cloneNode(true));
  const site = section.id;
  const name = section.querySelector('h2').textContent.trim();
  const range = section.querySelector('input');
  const start = section.querySelector('[data-action="start"]');
  const stop = section.querySelector('[data-action="stop"]');
  const output = section.querySelector('output');
  const unit = section.querySelector('.unit');
  const state = section.querySelector('.state span');
  const notice = section.querySelector('.notice');
  const track = section.querySelector('.track');
  let selected = 0;
  let readyAt = 0;
  let countdown, ticker;

  range.disabled = true;
  range.max = UnreelTimers.maxMinutes;
  range.setAttribute('aria-label', name + ' break length');
  stop.setAttribute('aria-label', 'Block ' + name + ' now');

  // Only this Options tab remembers a pending choice. Reaching zero on the
  // countdown enables the button without granting access or writing to storage.
  function showWait() {
    const remaining = Math.max(0, readyAt - performance.now());
    start.disabled = !selected || remaining > 0;
    start.textContent = remaining ? 'Ready in ' + Math.ceil(remaining / 1000) + 's' : 'Start break';
    notice.textContent = start.disabled ? '' : name + ' break ready to start.';
    start.style.setProperty('--wait', remaining ? (100 * (1 - remaining / waitMs)) + '%' : '0%');
    if (remaining) countdown = setTimeout(showWait, Math.min(1000, Math.ceil(remaining)));
  }

  function select() {
    clearTimeout(countdown);
    selected = range.valueAsNumber;
    readyAt = selected ? performance.now() + waitMs : 0;
    range.style.setProperty('--fill', (100 * selected / UnreelTimers.maxMinutes) + '%');
    range.setAttribute('aria-valuetext', selected + (selected === 1 ? ' minute' : ' minutes'));
    output.value = selected;
    showWait();
  }

  function render(until) {
    const running = until > Date.now();
    const moveFocus = section.contains(document.activeElement);
    clearInterval(ticker);
    clearTimeout(countdown);
    section.classList.toggle('running', running);
    range.hidden = range.disabled = start.hidden = running;
    track.hidden = stop.hidden = !running;
    unit.textContent = running ? 'left' : 'min';
    if (running) {
      selected = readyAt = 0;
      start.disabled = true;
      notice.textContent = '';
      const end = new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      state.textContent = 'Ends at ' + end;
      const tick = () => {
        output.value = UnreelTimers.clock(until);
        const fraction = Math.max(0, until - Date.now()) / (60_000 * UnreelTimers.maxMinutes);
        track.firstElementChild.style.transform = 'scaleX(' + fraction + ')';
      };
      tick();
      ticker = setInterval(tick, 1000);
    } else {
      state.textContent = 'Blocked';
      range.value = 0;
      select();
    }
    if (moveFocus) (running ? stop : range).focus();
  }

  range.addEventListener('input', select);
  section.querySelector('.ticks').addEventListener('click', event => {
    if (range.disabled || !event.target.matches('span')) return;
    if (range.value !== event.target.textContent) {
      range.value = event.target.textContent;
      select();
    }
    range.focus();
  });

  start.addEventListener('click', async () => {
    if (!readyAt || performance.now() < readyAt || selected !== range.valueAsNumber || range.disabled) return;
    error.hidden = true;
    start.disabled = range.disabled = true;
    try {
      // Two Options tabs can finish their waits at once. Never overwrite a live break.
      const key = site + 'Until';
      await navigator.locks.request(key, async () => {
        const current = (await chrome.storage.local.get(key))[key];
        const now = Date.now();
        if (UnreelTimers.isActive(current, now)) return;
        if (Number.isInteger(selected) && selected > 0 && selected <= UnreelTimers.maxMinutes) {
          await chrome.storage.local.set({ [key]: now + selected * 60_000 });
        }
      });
    } catch {
      error.hidden = false;
      if (!range.hidden) range.disabled = start.disabled = false;
    }
  });

  stop.addEventListener('click', async () => {
    error.hidden = true;
    try {
      await UnreelTimers.stop(site);
    } catch {
      error.hidden = false;
    }
  });

  UnreelTimers.watch(site, render);
}
