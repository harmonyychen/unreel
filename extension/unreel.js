(() => {
  'use strict';

  // Match Instagram paths only. A permalink may have a username or /share prefix.
  const prefix = '(?:(?!(?:stories|direct|p|tv|accounts)/)[\\w.]+/)?';
  const reel = new RegExp('^/' + prefix + 'reels?(?:/|$)', 'i');
  const post = new RegExp('^/' + prefix + 'p/([\\w-]+)', 'i');
  const item = new RegExp('^/' + prefix + '(?:reels?|p)/(?!audio/|audio$)([\\w-]+)/?$', 'i');
  const direct = /^\/direct(?:\/|$)/i;
  const host = /^(?:(?:www|m)\.)?instagram\.com$/i;
  const article = 'article, [role="article"]';
  // Floating chats on Home have individual message articles but no message log.
  // The focus group and labelled article also identify translated message roles.
  const message = '[role="article"][aria-roledescription="message" i], ' +
    '[role="group"][tabindex="-1"] [role="article"][aria-roledescription][aria-labelledby]';
  const dialog = 'dialog, [role="dialog"], [aria-modal="true"]';
  const control = 'a, button, [role="link"], [role="button"], [role="tab"]';
  const badge = '[aria-label="Reel" i], [aria-label="Reels" i], svg[aria-label="Clip" i]';
  const cue = 'a[href*="reel" i], ' + badge;
  const carousel = '[aria-roledescription="carousel" i], [aria-label="Carousel" i], ' +
    '[aria-label="Multiple posts" i], ul:has(> li ~ li):has(> li video)';
  const metadata = 'link[rel="canonical"], meta[property="og:url"]';
  const watch = cue + ', video, [data-unreel-hidden], ' + metadata;
  let blocking = false;
  let leaving = false;
  let stories = false;
  let inDirect = false;
  let pending = null;
  let shared = null;

  // A fresh document gets no state from the previous page. Accept a single
  // item only when the browser supplies a same-site Direct referrer.
  if (self === top && document.referrer) {
    const from = new URL(document.referrer);
    if (host.test(from.hostname) && direct.test(from.pathname)) {
      const id = location.pathname.match(item)?.[1];
      if (id) shared = { id };
    }
  }

  function conversation(el) {
    if (el.closest('nav, [role="navigation"], [role="tablist"]')) return false;
    if (inDirect || el.closest(message)) return true;
    return !!el.closest('[role="log"], [role="grid"][aria-label*="messages" i], [aria-label^="Messages in conversation" i]');
  }

  function attachment(button) {
    if (!conversation(button)) return false;
    if (kind(button)) return item.test(button.pathname);
    return !button.matches('[role="tab"]');
  }

  function sharedPlayer(el) {
    if (!shared) return false;
    const scope = el.closest(dialog) || el.closest('main, [role="main"]') || document;
    const first = scope.querySelector('video');
    return first && !shared.background?.has(first) && el.contains(first);
  }

  function kind(link) {
    if (!link?.hostname || !host.test(link.hostname) || !reel.test(link.pathname)) return '';
    return /^\/reels\/audio(?:\/|$)/i.test(link.pathname) ? 'audio' : 'reel';
  }

  function redirect() {
    if (leaving) return;
    leaving = true;
    document.documentElement?.setAttribute('data-unreel-redirect', '');
    document.querySelectorAll('video').forEach(video => video.pause());
    location.replace(self === top ? '/' : 'about:blank');
  }

  function route() {
    const path = location.pathname;
    const id = path.match(item)?.[1] || '';
    const previous = shared;
    if (shared?.id !== id) shared = null;
    if (id && pending && performance.now() < pending.until && (!pending.id || pending.id === id)) {
      shared = { id, background: pending.background };
      pending = null;
    }
    if (blocking && reel.test(path) && !shared) return redirect();
    if (leaving) {
      leaving = false;
      document.documentElement?.removeAttribute('data-unreel-redirect');
    }
    const next = /^\/stories\//i.test(path);
    const chat = direct.test(path);
    if (stories !== next || inDirect !== chat || previous !== shared) {
      stories = next;
      inDirect = chat;
      pending = null;
      if (blocking) update(document.querySelectorAll(watch));
    }
  }

  function hide(element, blocked) {
    element.toggleAttribute('data-unreel-hidden', blocked);
    if (blocked) element.querySelectorAll('video').forEach(video => video.pause());
  }

  function reelCard(card) {
    // A profile grid can itself be an article. Filter its tiles individually.
    if (stories || conversation(card) || sharedPlayer(card) ||
        card.querySelector('[role="grid"], article, [role="article"]')) return false;
    const video = card.querySelector('video');
    for (const marker of card.querySelectorAll(cue)) {
      const link = marker.closest('a');
      if (link?.querySelector('img') && !link.querySelector('time')) continue;
      if (marker.matches(badge)) return true;
      const type = kind(marker);
      if (type === 'reel') return true;
      // Photos and video carousels can have soundtracks too.
      if (type === 'audio' && video && !card.querySelector(carousel)) return true;
    }
    return false;
  }

  function viewerFor(el) {
    return el.closest(dialog) || (post.test(location.pathname) && el.closest('main, [role="main"]'));
  }

  function checkVideo(video) {
    if (leaving) return video.pause();
    if (conversation(video) || sharedPlayer(video)) {
      video.removeAttribute('data-unreel-hidden');
      return;
    }
    const viewer = viewerFor(video);
    const card = video.closest(article);
    const standalone = post.test(location.pathname);
    const blocked = viewer && reelCard(card || viewer);
    if (blocked && standalone && !shared && viewer.querySelector('video') === video) return redirect();
    // Don't leave a marker on a child video when the parent alone is hidden.
    const hidden = video.parentElement?.closest('[data-unreel-hidden]');
    video.toggleAttribute('data-unreel-hidden', !!blocked && !hidden);
    if (hidden || blocked) video.pause();
  }

  function checkCanonical(el) {
    const id = location.pathname.match(post)?.[1];
    if (!id || shared?.id === id) return;
    try {
      const url = new URL(el.href || el.content, location.href);
      if (kind(url) === 'reel' && url.pathname.split('/').includes(id)) redirect();
    } catch { /* Ignore incomplete metadata. */ }
  }

  // Batch related edits so inserting a post triggers one check of its card.
  function update(nodes) {
    const controls = new Set(), cards = new Set(), viewers = new Set(), videos = new Set();
    for (const el of nodes) {
      if (!el.isConnected) continue;
      if (el.matches(metadata)) {
        checkCanonical(el);
        continue;
      }
      const button = el.closest(control);
      const card = el.closest(article);
      if (button) controls.add(button);
      if (card) cards.add(card);
      if (el.localName === 'video') videos.add(el);
      if (el.matches(cue) || el.hasAttribute('data-unreel-hidden')) {
        const viewer = viewerFor(el);
        if (viewer) viewers.add(viewer);
      }
    }
    for (const button of controls) {
      const candidate = kind(button) || (!stories && (button.matches(badge) || button.querySelector(badge)));
      hide(button, !!candidate && !attachment(button) && !sharedPlayer(button));
    }
    for (const card of cards) hide(card, reelCard(card));
    for (const viewer of viewers) viewer.querySelectorAll('video').forEach(v => videos.add(v));
    for (const video of videos) checkVideo(video);
  }

  navigation.addEventListener('currententrychange', route);
  addEventListener('pageshow', route);
  const playback = event => {
    if (blocking && event.target instanceof HTMLVideoElement) checkVideo(event.target);
  };
  addEventListener('play', playback, true);
  addEventListener('loadedmetadata', playback, true);
  addEventListener('click', event => {
    pending = null;
    const link = event.target.closest?.('a, [data-unreel-hidden]');
    const target = link || event.target.closest?.(control + ', img, video');
    if (target && attachment(target)) {
      // Allow the post opened by this chat click, including linkless previews.
      // Never grant this exception to the Reels feed or a later, different ID.
      const id = target.pathname?.match(item)?.[1];
      if (event.isTrusted && (id || (!link && target.matches('img, video, button, [role="button"], [role="link"]')))) {
        // A floating chat opens over an existing feed. Its videos must stay blocked.
        const background = inDirect ? null : new WeakSet(document.querySelectorAll('video'));
        pending = { id, background, until: performance.now() + 4000 };
      }
      return;
    }
    if (blocking && (kind(link) || link?.hasAttribute('data-unreel-hidden'))) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  const observer = new MutationObserver(records => {
    const nodes = new Set();
    for (const record of records) {
      if (record.type === 'attributes') {
        // Instagram can label a message after mounting its preview. Recheck the
        // nested button as well as the article when its chat context changes.
        if (record.attributeName === 'aria-roledescription' ||
            ((record.attributeName === 'role' || record.attributeName === 'aria-labelledby') &&
             record.target.hasAttribute('aria-roledescription'))) {
          record.target.querySelectorAll(watch).forEach(el => nodes.add(el));
        }
        if (record.target.matches(watch) || record.target.closest('[data-unreel-hidden]')) nodes.add(record.target);
        continue;
      }
      for (const added of record.addedNodes) {
        if (added.nodeType !== 1) continue;
        if (added.matches(watch)) nodes.add(added);
        if (added.childElementCount) added.querySelectorAll(watch).forEach(el => nodes.add(el));
      }
      if (record.removedNodes.length && record.target.nodeType === 1) {
        const old = record.target.closest('[data-unreel-hidden]');
        if (old) nodes.add(old);
        else record.target.closest(dialog)?.querySelectorAll('video[data-unreel-hidden]').forEach(v => nodes.add(v));
      }
    }
    if (nodes.size) update(nodes);
  });

  // Conceal direct Reels while checking storage. Redirect only once we know
  // that a break isn't running, even in a newly opened tab.
  if (reel.test(location.pathname) && !shared) {
    document.documentElement?.setAttribute('data-unreel-redirect', '');
  }
  UnreelTimers.watch('instagram', until => {
    blocking = !until;
    document.documentElement?.toggleAttribute('data-unreel-break', !blocking);
    document.documentElement?.removeAttribute('data-unreel-redirect');
    if (!blocking) {
      observer.disconnect();
      document.querySelectorAll('[data-unreel-hidden]').forEach(el => el.removeAttribute('data-unreel-hidden'));
    }
    route();
    if (!blocking || leaving) return;
    observer.observe(document, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['href', 'aria-label', 'content', 'role', 'aria-roledescription', 'aria-labelledby'] });
    update(document.querySelectorAll(watch));
  });
})();
