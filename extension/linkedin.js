(() => {
  'use strict';

  let onBreak = false;

  function pauseFeedMedia(media) {
    // Only the rows hidden by linkedin.css pass this property to their media.
    if (media instanceof HTMLMediaElement && getComputedStyle(media).getPropertyValue('--unreel-feed-hidden')) {
      media.pause();
    }
  }

  function sync() {
    // Home can switch to a tab URL after the initial /feed/ render.
    // Individual /feed/update/ links and /mynetwork/ are separate pages.
    const home = /^\/(?:feed(?:\/(?:foryou|network))?\/?)?$/i.test(location.pathname);
    const block = home && !onBreak;
    document.documentElement?.toggleAttribute('data-unreel-home', block);
    if (block) document.querySelectorAll('video, audio').forEach(pauseFeedMedia);
  }

  // LinkedIn changes routes without reloading the document.
  navigation.addEventListener('currententrychange', sync);
  addEventListener('pageshow', sync);
  addEventListener('play', event => pauseFeedMedia(event.target), true);
  sync();
  UnreelTimers.watch('linkedin', until => {
    onBreak = !!until;
    sync();
  });
})();
