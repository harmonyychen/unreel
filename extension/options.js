'use strict';

const timers = document.querySelector('#timers');
const settings = document.querySelector('#settings');
const cards = Breaks.bind(Settings.load);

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
