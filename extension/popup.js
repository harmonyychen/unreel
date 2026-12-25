'use strict';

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
  const track = section.querySelector('.track');
  let ticker;
  let ready = false;

  range.max = UnreelTimers.maxMinutes;
  range.setAttribute('aria-label', name + ' break length');
  start.setAttribute('aria-label', 'Start ' + name + ' timer');
  stop.setAttribute('aria-label', 'Block ' + name + ' now');

  function preview() {
    const minutes = range.valueAsNumber;
    range.style.setProperty('--fill', (100 * minutes / UnreelTimers.maxMinutes) + '%');
    range.setAttribute('aria-valuetext', minutes + (minutes === 1 ? ' minute' : ' minutes'));
    output.value = minutes;
    start.disabled = !ready || minutes === 0;
  }

  function render(until) {
    const running = until > Date.now();
    const moveFocus = section.contains(document.activeElement);
    clearInterval(ticker);
    section.classList.toggle('running', running);
    range.hidden = start.hidden = running;
    track.hidden = stop.hidden = !running;
    unit.textContent = running ? 'left' : 'min';
    if (running) {
      ready = true;
      const end = new Date(until).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      state.textContent = 'Ends at ' + end;
      const tick = () => {
        const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
        const pad = n => String(n).padStart(2, '0');
        output.value = pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
        track.firstElementChild.style.transform = 'scaleX(' + seconds / (60 * UnreelTimers.maxMinutes) + ')';
      };
      tick();
      ticker = setInterval(tick, 1000);
    } else {
      state.textContent = 'Blocked';
      if (ready) range.value = 0;
      ready = true;
      preview();
    }
    if (moveFocus) (running ? stop : range).focus();
  }

  async function save(minutes) {
    error.hidden = true;
    try {
      await UnreelTimers.set(site, minutes);
    } catch {
      error.hidden = false;
    }
  }

  range.addEventListener('input', preview);
  // The printed values are also quick picks. The slider handles keyboard input.
  section.querySelector('.ticks').addEventListener('click', event => {
    if (range.hidden || !event.target.matches('span')) return;
    range.value = event.target.textContent;
    preview();
    range.focus();
  });
  start.addEventListener('click', () => save(range.valueAsNumber));
  stop.addEventListener('click', () => save(0));
  preview();
  UnreelTimers.watch(site, render);
}
