'use strict';

const waitMs = 10_000;
const { maxMinutes, minute, dailyMs } = UnreelTimers;
const template = document.querySelector('#controls');

for (const section of document.querySelectorAll('section')) {
  section.append(template.content.cloneNode(true));
  const site = section.id;
  const name = section.querySelector('h2').textContent.trim();
  const range = section.querySelector('input');
  const start = section.querySelector('[data-action="start"]');
  const stop = section.querySelector('[data-action="stop"]');
  const output = section.querySelector('output');
  const unit = section.querySelector('.unit');
  const notice = section.querySelector('.notice');
  const track = section.querySelector('.track');
  const ticks = section.querySelector('.ticks');
  let available, mode, selected = 0, readyAt = 0, countdown;

  range.setAttribute('aria-label', name + ' break length');

  // If a previous break ended early, the last tick may be a partial minute.
  function duration(value) {
    return Math.min(value * minute, available);
  }

  function display(ms) {
    return ms % minute ? Breaks.clock(ms) : String(ms / minute);
  }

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
    selected = range.disabled ? 0 : duration(range.valueAsNumber);
    readyAt = selected ? performance.now() + waitMs : 0;
    range.style.setProperty('--fill', (100 * range.valueAsNumber / range.max) + '%');
    const value = display(selected);
    range.setAttribute('aria-valuetext', selected % minute ? value : value + (selected === minute ? ' minute' : ' minutes'));
    output.value = value;
    unit.textContent = selected % minute ? '' : 'min';
    showWait();
  }

  function render(state, record, now) {
    const { active, cooldownUntil, remaining } = state;
    const next = active ? 'running' : cooldownUntil || !remaining ? 'locked' : 'ready';
    const limit = next === 'ready' ? Math.min(maxMinutes * minute, remaining) : maxMinutes * minute;
    // Refresh countdowns without cancelling an unchanged selection on focus.
    if (mode !== next || available !== limit) {
      mode = next;
      available = limit;
      const moveFocus = section.contains(document.activeElement);
      section.classList.toggle('locked', mode === 'locked');
      range.disabled = mode !== 'ready';
      start.hidden = mode !== 'ready';
      range.hidden = active;
      track.hidden = !active;
      range.max = Math.ceil(available / minute);
      range.value = 0;
      ticks.replaceChildren();
      for (let i = 0; i <= range.max; i++) {
        const tick = document.createElement('span');
        tick.dataset.value = i;
        tick.textContent = display(duration(i));
        ticks.append(tick);
      }
      select();
      if (moveFocus) (active ? stop : range).focus();
    }
    if (active) {
      output.value = Breaks.clock(record.end - now);
      unit.textContent = 'left';
      track.firstElementChild.style.transform = 'scaleX(' + (record.end - now) / (maxMinutes * minute) + ')';
    }
  }

  range.addEventListener('input', select);
  ticks.addEventListener('click', event => {
    if (range.disabled || !event.target.matches('span')) return;
    if (range.value !== event.target.dataset.value) {
      range.value = event.target.dataset.value;
      select();
    }
    range.focus();
  });

  start.addEventListener('click', async () => {
    if (range.disabled || !readyAt || performance.now() < readyAt || selected !== duration(range.valueAsNumber)) return;
    start.disabled = range.disabled = true;
    const saved = await Breaks.update(site, (record, state, now) => {
      if (state.active || state.cooldownUntil || !selected || selected > state.remaining ||
          !Number.isSafeInteger(selected) || selected > maxMinutes * minute) return;
      return { site, start: now, end: now + selected, spent: dailyMs - state.remaining };
    });
    if (!saved) {
      await refresh();
      if (mode === 'ready') {
        range.disabled = false;
        showWait();
      }
    }
  });

  const refresh = Breaks.watch(section, render);
}
