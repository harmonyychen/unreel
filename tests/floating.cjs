// A chat overlay on Home must leave the underlying feed blocked.
module.exports = async ({ p, base, go, set, check, visible, delay, home }) => {
  const message = (id, description) => `
    <div id="${id}Message" role="article" tabindex="0" aria-labelledby="x"
         ${description ? 'aria-roledescription="' + description + '"' : ''}>
      <div role="none"><div role="button" tabindex="0" id="${id}Attachment">
        <div><img width="200" height="356"><svg aria-label="Clip"></svg></div>
      </div></div>
    </div>`;
  const feedBlocked = async () => {
    for (const id of ['floatingNav', 'feedReel', 'feedClip']) await visible(id, false);
  };
  await go(base + '/');
  await p.waitForLoadState();
  await set(`<nav><a id="floatingNav" href="/reels/">Reels</a></nav>
    <main><article id="feedReel"><video muted></video><a href="/reel/Feed_2/">Feed Reel</a></article>
      <button id="feedClip"><svg aria-label="Clip"></svg></button></main>
    <div role="group" tabindex="-1">
      ${message('floating', 'message')}${message('late', '')}${message('translated', 'mensaje')}
    </div>`);
  await feedBlocked();
  await visible('floatingMessage', true);
  await visible('floatingAttachment', true);
  await visible('translatedAttachment', true);
  await p.locator('#lateMessage').evaluate((el) => el.setAttribute('aria-roledescription', 'message'));
  await delay(40);
  await visible('lateMessage', true);
  await visible('lateAttachment', true);

  const button = p.locator('#floatingAttachment');
  if (!(await button.isVisible())) return; // The visibility check already reported this failure.
  await button.evaluate((el) => {
    el.onclick = (e) => {
      if (!e.isTrusted) return;
      history.pushState({}, '', '/p/Float_1/');
      document.body.insertAdjacentHTML(
        'beforeend',
        '<div role="dialog"><button id="dismissFloat">Close</button><article><video id="floatVideo" muted></video><a href="/reels/audio/42/">Sound</a></article></div>'
      );
      document.querySelector('#dismissFloat').onclick = (event) => {
        event.target.closest('[role="dialog"]').remove();
        history.back();
      };
    };
  });
  await button.click();
  await delay(70);
  check(p.url() === base + '/p/Float_1/', 'floating chat opens a single shared post', p.url());
  if (p.url() !== base + '/p/Float_1/') return;
  await visible('floatVideo', true);
  await visible('floatingAttachment', true);
  await feedBlocked();
  const playback = await p.evaluate(async () => {
    const shared = document.querySelector('#floatVideo');
    const feed = document.querySelector('#feedReel video');
    for (const video of [shared, feed]) {
      const c = document.createElement('canvas');
      video.srcObject = c.captureStream();
      video.play().catch(() => {});
      c.getContext('2d').fillRect(0, 0, 10, 10);
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
    return [shared.readyState >= 2 && !shared.paused, feed.paused];
  });
  check(playback.every(Boolean), 'shared clip plays while background Reel stays paused', playback);
  await p.locator('#dismissFloat').click();
  await home('floating chat returns to Home');
  await visible('floatingMessage', true);
  await visible('floatingAttachment', true);
  await feedBlocked();
  await p.locator('#lateMessage').evaluate((el) => el.removeAttribute('aria-roledescription'));
  await visible('lateMessage', false);
  await visible('lateAttachment', false);
  await p
    .locator('#floatingMessage')
    .evaluate((el) =>
      el.insertAdjacentHTML('beforeend', '<a id="sharedURL" href="/reel/Shared/">Reel</a>')
    );
  await visible('sharedURL', true);
  await p.locator('#sharedURL').evaluate((link) => document.querySelector('main').append(link));
  await visible('sharedURL', false);
};
