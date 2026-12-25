'use strict';

// No editor or shortcuts to start a break in the toolbar.
Breaks.bind((site, signal) => {
  const section = Breaks.card(site, '#status', 'main');
  const output = section.querySelector('output');
  const refresh = Breaks.watch(section, (state, record, now) => {
    Breaks.showStatus(section, state.active ? 'On break' : 'Blocked');
    output.hidden = !state.active;
    if (state.active) output.value = Breaks.clock(record.end - now, true) + ' left';
  }, signal);
  return { section, refresh };
});
