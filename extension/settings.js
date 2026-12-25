const Settings = (() => {
  'use strict';

  const form = document.querySelector('#settings');
  const platforms = document.querySelector('#platforms');
  const websites = document.querySelector('#websites');
  const address = document.querySelector('#website');
  const daily = document.querySelector('#website-limit');
  const add = document.querySelector('#add');
  const save = document.querySelector('#save');
  const message = document.querySelector('#saved');
  let current, busy = false;

  function inform(text, state = '') {
    message.className = state;
    message.querySelector('span').textContent = text;
  }

  function clearMessage() {
    inform('');
    address.setCustomValidity('');
  }

  function row(site, minutes) {
    const item = document.querySelector('#limit-row').content.firstElementChild.cloneNode(true);
    const title = item.querySelector('.site-name');
    const toggle = item.querySelector('.toggle');
    const enable = toggle.querySelector('input');
    const field = item.querySelector('input[type=number]');
    const remove = item.querySelector('.remove');
    const builtin = Object.hasOwn(Breaks.sites, site);
    const name = builtin ? Breaks.sites[site] : site;
    item.dataset.site = site;
    title.append(name);
    field.id = title.htmlFor = 'limit-' + site;
    field.value = minutes ?? 30;
    field.setAttribute('aria-label', name + ' daily limit in minutes');
    field.title = 'Enter 0–30 whole minutes. Zero keeps breaks off.';
    if (builtin) {
      title.querySelector('img').src = 'icons/' + site + '.svg';
      remove.remove();
    } else {
      title.querySelector('.tile').remove();
      remove.setAttribute('aria-label', 'Remove ' + site);
      remove.addEventListener('click', () => {
        item.remove();
        clearMessage();
        address.focus();
      });
    }

    if (site === 'reddit' || site === 'x') {
      enable.id = title.htmlFor = 'enable-' + site;
      enable.setAttribute('aria-label', 'Block the ' + name + ' feed');
      enable.checked = minutes !== undefined;
      const update = () => {
        field.disabled = !enable.checked;
        toggle.querySelector('span').textContent = enable.checked ? 'On' : 'Off';
      };
      enable.addEventListener('change', update);
      update();
    } else toggle.remove();
    (builtin ? platforms : websites).append(item);
  }

  function load(limits) {
    current = limits;
    platforms.replaceChildren();
    websites.replaceChildren();
    for (const site of Object.keys(Breaks.sites)) row(site, limits[site]);
    for (const site of Object.keys(limits)) {
      if (!Object.hasOwn(Breaks.sites, site)) row(site, limits[site]);
    }
    if (!busy) save.disabled = false;
  }

  function stageWebsite() {
    clearMessage();
    try {
      const site = Websites.normalize(address.value);
      if (document.getElementById('limit-' + site)) throw new Error('This website is already listed.');
      if (daily.value === '') daily.value = 30;
      if (!daily.reportValidity()) return false;
      row(site, daily.valueAsNumber);
      address.value = '';
      daily.value = 30;
      inform('Select Save settings to block ' + site + '.');
      address.focus();
      return true;
    } catch (error) {
      address.setCustomValidity(error.message);
      address.reportValidity();
      return false;
    }
  }

  add.addEventListener('click', stageWebsite);
  address.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      stageWebsite();
    }
  });
  form.addEventListener('input', clearMessage);
  form.addEventListener('focusin', event => {
    if (event.target.type === 'number') event.target.select();
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || save.disabled || !form.reportValidity()) return;
    // Also accept a filled website row if the user goes straight to Save.
    if (address.value.trim() && !stageWebsite()) return;
    const limits = {};
    for (const item of form.querySelectorAll('.limit-row')) {
      const input = item.querySelector('input[type=number]');
      if (!input.disabled) limits[item.dataset.site] = input.valueAsNumber;
    }
    const selected = Breaks.optional(limits);
    const previous = current;
    const priorSites = Breaks.optional(previous);
    busy = save.disabled = true;
    form.querySelectorAll('section').forEach(section => { section.inert = true; });
    clearMessage();
    try {
      if (!await Websites.request(selected)) {
        inform('Site access was declined. No changes were saved.', 'warning');
        return;
      }
      await Breaks.lock(async () => {
        if (previous !== current) {
          await Websites.release(selected, Breaks.optional(current));
          inform('Settings changed in another tab. Review them and save again.', 'warning');
          return;
        }
        const store = () => Breaks.saveLimits(limits, previous);
        if (selected.length || priorSites.length) await Websites.sync(selected, priorSites, store);
        else await store();
        inform('Settings saved', 'success');
      });
    } catch {
      inform('Couldn’t save settings. Check site access in Chrome and try again.', 'warning');
    } finally {
      busy = save.disabled = false;
      form.querySelectorAll('section').forEach(section => { section.inert = false; });
    }
  });

  return { load, clearMessage };
})();
