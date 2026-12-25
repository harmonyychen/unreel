// Verify where a message attachment is allowed and when that exception expires.
module.exports = async ({ p, base, go, set, check, visible, route, delay, home }) => {
  const thread = '/direct/t/84567/';
  const link = '<a id="linked" href="/kim/reel/One_1/"><img id="pic" alt="Reel">Preview</a>';
  const bare = '<div role="button" id="preview"><svg aria-label="Reel"></svg>attachment</div>';
  const media =
    '<article id="sharedCard"><video id="approved" muted></video><a href="/reels/audio/123/">Audio</a></article>';
  const next =
    '<article id="extraCard"><video id="unrelated" muted></video><a href="/reels/audio/999/">Audio</a></article>';
  const stage = '<div role="dialog">' + media + next + '</div>';
  const open = async (selector, dest, view = stage) => {
    await p.locator(selector).evaluate(
      (el, { dest, view }) => {
        el.onclick = (e) => {
          e.preventDefault();
          history.pushState({}, '', dest);
          document.querySelector('main').innerHTML = view;
        };
      },
      { dest, view }
    );
    await p.locator(selector).click();
    await delay(80);
  };
  await go(base + '/');
  await p.waitForLoadState();
  await set('<main><section>' + link + '</section></main>');
  await visible('linked', false);
  await route(thread);
  await visible('linked', true);
  await p.evaluate(
    (html) => document.querySelector('main').insertAdjacentHTML('beforeend', html),
    '<div role="article" id="message">' +
      bare +
      '</div><a href="/someone/reels/" id="profileFeed">Feed</a><a href="/reels/" id="siteFeed">Feed</a><div role="dialog" id="inline"><video id="inlinePlayer" muted></video><a href="/reels/audio/1/">Audio</a></div>'
  );
  await visible('siteFeed', false);
  await visible('profileFeed', false);
  await visible('message', true);
  await visible('preview', true);
  await visible('inlinePlayer', true);
  await open('#linked', '/kim/reel/One_1/');
  check(p.url() === base + '/kim/reel/One_1/', 'username-prefixed chat Reel opens', p.url());
  await visible('sharedCard', true);
  await visible('approved', true);
  await visible('unrelated', false);
  await route('/reel/Two_2/');
  await home('second Reel blocked after DM');
  await route(thread);
  await set('<main>' + bare + '</main>');
  await open('#preview', '/p/One_1/');
  check(p.url() === base + '/p/One_1/', 'linkless attachment opens', p.url());
  await visible('approved', true);
  await visible('extraCard', false);
  await route('/reels/');
  await home('feed blocked after DM');
  await set(
    '<main><div role="log">' + link + '</div><a id="outside" href="/kim/reel/One_1/">Elsewhere</a></main>'
  );
  await visible('linked', true);
  await visible('outside', false);
  await open('#linked', '/p/One_1/');
  check(p.url() === base + '/p/One_1/', 'floating chat click permits the matching post', p.url());
  await visible('approved', true);
  await route('/');
  await route('/reel/One_1/');
  await home('DM permission ends on exit');
  await route(thread);
  await set('<main>' + link + '</main>');
  await open('#linked', '/reel/Unrelated/', '');
  await home('single-item exception cannot be used with a different shortcode');
  await route(thread);
  await set('<main>' + link + '</main>');
  await open('#linked', '/p/One_1/', '<link rel="canonical" href="/reel/One_1/">' + media);
  check(
    p.url() === base + '/p/One_1/',
    'canonical metadata does not close a permitted chat attachment',
    p.url()
  );
  await visible('approved', true);
  await route(thread);
  await set('<main>' + link + '</main>');
  await visible('linked', true);
  await route('/');
  await visible('linked', false);
};
