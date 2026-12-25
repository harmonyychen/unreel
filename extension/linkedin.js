(() => {
  'use strict';

  function pauseFeedMedia(media) {
    // Only the rows hidden by linkedin.css pass this property to their media.
    if (media instanceof HTMLMediaElement && getComputedStyle(media).getPropertyValue('--unreel-feed-hidden')) {
      media.pause();
    }
  }

  function sync() {
    // Keep individual /feed/update/ links and other LinkedIn pages available.
    const home = /^\/(?:feed\/?)?$/i.test(location.pathname);
    document.documentElement?.toggleAttribute('data-unreel-home', home);
    if (home) document.querySelectorAll('video, audio').forEach(pauseFeedMedia);
  }

  // LinkedIn changes routes without reloading the document.
  navigation.addEventListener('currententrychange', sync);
  addEventListener('pageshow', sync);
  addEventListener('play', event => pauseFeedMedia(event.target), true);
  sync();
})();
