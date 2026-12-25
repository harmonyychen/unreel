// Direct messages can open one shared Reel via navigation or a client-side dialog.
module.exports = async ({ p, ctx, base, go, set, check, visible, route, delay, home }) => {
  const chat = base + '/direct/t/123/',
    reel = base + '/reel/ABC/';
  const tile =
    '<a id="dmTile" href="/p/ID/"><svg width="12" height="12" aria-label="Reel"></svg>Preview</a>';
  const conversation =
    '<nav><a id="dmNav" href="/reels/">Reels</a></nav><main>' +
    '<a id="dmLink" href="/reel/ABC/">Attachment</a>' +
    tile +
    '<a id="dmAudio" href="/reels/audio/55/">Song</a></main>';
  await p.route(chat, (r) => r.fulfill({ contentType: 'text/html', body: conversation }));
  try {
    await go(chat);
    await p.waitForLoadState();
    await visible('dmNav', false);
    await visible('dmLink', true);
    await visible('dmTile', true);
    await visible('dmAudio', false);
    await p.locator('#dmLink').click();
    await delay(80);
    check(
      p.url() === reel &&
        (await p.locator('#normal').isVisible()) &&
        (await p.evaluate(() => document.referrer)) === chat,
      'DM click loads a fresh Reel document',
      p.url()
    );

    const other = await ctx.newPage();
    try {
      await other.goto(reel, { waitUntil: 'commit' }).catch((e) => {
        if (!/ERR_ABORTED|interrupted/.test(e.message)) throw e;
      });
      await other.waitForURL(base + '/', { timeout: 950 }).catch(() => {});
      check(other.url() === base + '/', 'same URL pasted in another tab stays blocked', other.url());
    } finally {
      await other.close();
    }
    await p.goBack({ waitUntil: 'load' });
    await home('Back returns to conversation', chat);
    await visible('dmLink', true);
    await p.evaluate(
      () =>
        (document.querySelector('#dmTile').onclick = (event) => {
          event.preventDefault();
          history.pushState({}, '', '/p/ID/');
          document.body.insertAdjacentHTML(
            'beforeend',
            '<div role="dialog"><video muted></video><a href="/reels/audio/55/">Song</a></div>'
          );
          const v = document.querySelector('video');
          const canvas = document.createElement('canvas');
          v.srcObject = canvas.captureStream();
          v.play().catch(() => {});
          canvas.getContext('2d').fillRect(0, 0, 10, 10);
        })
    );
    await p.locator('#dmTile').click();
    // Wait for the canvas stream's first frame before checking that playback
    // survived the navigation and the blocker's scan of the dialog.
    await p
      .waitForFunction(() => document.querySelector('video')?.readyState >= 2, null, {
        timeout: 2000,
      })
      .catch(() => {});
    const playback = await p.evaluate(() => {
      const v = document.querySelector('video');
      return { visible: v?.checkVisibility(), paused: v?.paused, readyState: v?.readyState };
    });
    check(
      p.url() === base + '/p/ID/' && playback.visible && !playback.paused && playback.readyState >= 2,
      'SPA DM Reel opens and plays',
      { url: p.url(), ...playback }
    );
    await route('/');
    await set('<main><article>' + tile + '</article></main>');
    await visible('dmTile', false);
  } finally {
    await p.unroute(chat);
  }
};
