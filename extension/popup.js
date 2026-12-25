'use strict';

// No editor or shortcuts to start a break in the toolbar.
for (const site of Object.keys(Breaks.sites)) {
  const section = Breaks.card(site, '#status', 'main');
  const output = section.querySelector('output');
  Breaks.watch(section, (state, record, now) => {
    if (!state.pending) Breaks.showStatus(section, state.active ? 'On break' : 'Blocked');
    output.hidden = !state.active && !state.pending;
    if (state.pending) output.value = Breaks.clock(record.end - record.start, true) + ' break';
    if (state.active) output.value = Breaks.clock(record.end - now, true) + ' left';
  });
}
