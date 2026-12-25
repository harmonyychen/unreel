'use strict';

// The toolbar can end a break, but only Options can start one.
const error = document.querySelector('#error');
const template = document.querySelector('#status');

for (const section of document.querySelectorAll('section')) {
  section.append(template.content.cloneNode(true));
  const state = section.querySelector('.state span');
  const output = section.querySelector('output');
  const stop = section.querySelector('button');
  stop.setAttribute('aria-label', 'Block ' + section.querySelector('h2').textContent + ' now');
  let ticker;

  stop.addEventListener('click', async () => {
    error.hidden = true;
    try {
      await UnreelTimers.stop(section.id);
    } catch {
      error.hidden = false;
    }
  });

  UnreelTimers.watch(section.id, until => {
    clearInterval(ticker);
    section.classList.toggle('running', !!until);
    output.hidden = stop.hidden = !until;
    state.textContent = until ? 'On break' : 'Blocked';
    if (until) {
      const tick = () => { output.value = UnreelTimers.clock(until) + ' left'; };
      tick();
      ticker = setInterval(tick, 1000);
    }
  });
}
