'use strict';

// The toolbar can end a break, but only Options can start one.
const template = document.querySelector('#status');
for (const section of document.querySelectorAll('section')) {
  section.append(template.content.cloneNode(true));
  const output = section.querySelector('output');
  Breaks.watch(section, (state, record, now) => {
    output.hidden = !state.active;
    if (state.active) output.value = Breaks.clock(record.end - now) + ' left';
  });
}
