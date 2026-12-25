// LinkedIn Home is the only route where the post stream should disappear.
module.exports = async ({ p, go, set, check, visible, route, delay }) => {
  const origin = 'https://www.linkedin.com';
  const post = '/feed/update/urn:li:activity:123456789/';
  const classic = `
    <div class="scaffold-finite-scroll">
      <div class="scaffold-finite-scroll__content">
        <div class="occludable-update" id="liUpdate">
          <article class="feed-shared-update-v2" id="liPost">A post</article>
        </div>
      </div>
      <button class="scaffold-finite-scroll__load-button" id="liMore">Show more</button>
    </div>`;
  const semantic = '<section role="feed"><article id="liStory">Another post</article></section>';
  const page = (stream) => `
    <nav><a id="liJobs" href="/jobs/">Jobs</a></nav>
    <main>
      <div class="share-box-feed-entry"><button id="liCompose">Start a post</button></div>
      <div id="liStream">${stream}</div>
    </main>
    <aside><div class="scaffold-finite-scroll__content" id="liNews">News</div></aside>
    <div class="msg-overlay-list-bubble">
      <div role="feed"><div id="liMessage" class="feed-shared-update-v2">Shared in chat</div></div>
      <textarea id="liReply"></textarea>
    </div>`;
  const load = async (url, stream) => {
    await go(url);
    await p.waitForLoadState();
    await set(page(stream));
    check(p.url() === url, 'preserve URL ' + url, p.url());
  };
  const keepTools = async () => {
    for (const id of ['liJobs', 'liCompose', 'liNews', 'liMessage', 'liReply']) await visible(id, true);
  };

  // The current Home layout mounts both the composer and the post rows in
  // one virtual list. Its row wrappers use display:contents.
  const modern = `
    <section>
      <div id="liSort" componentkey="feed-tab-host_tab-bar">Sort</div>
      <div id="liList" data-testid="mainFeed" role="list" data-component-type="LazyColumn"
           componentkey="container-update-list_mainFeed-lazy-container"
           style="height:5000px;min-height:4000px;padding-bottom:2400px">
        <div data-lazy-mount-id="composer" style="display:contents">
          <div componentkey="shareboxProfilePictureComponentRef"></div>
          <button id="liStart" componentkey="draft-text-replaceable-component">Start a post</button>
        </div>
        <div data-lazy-mount-id="update" style="display:contents">
          <div id="liCard" componentkey="update-card-focusExample"><video muted id="liClip"></video></div>
        </div>
        <div><button id="liLoad">Load next posts</button></div>
      </div>
    </section>
    <aside><div class="scaffold-finite-scroll__content" id="liSidebar">News</div></aside>
    <div role="dialog"><div class="feed-shared-update-v2" id="liPreview">Draft preview</div></div>
    <div role="list"><video muted id="liElsewhere"></video></div>`;
  await load(origin + '/feed/?trk=home', modern);
  for (const id of ['liSort', 'liCard', 'liLoad']) await visible(id, false);
  for (const id of ['liStart', 'liSidebar', 'liPreview', 'liElsewhere']) await visible(id, true);
  check(await p.locator('#liList').evaluate((el) => el.scrollHeight < 200), 'no empty feed scroll space');
  await p.locator('#liList').evaluate((el) => {
    el.insertAdjacentHTML('beforeend', '<div><p id="liNewRow">New update</p></div>');
    el.removeAttribute('data-testid');
  });
  await visible('liNewRow', false);
  await visible('liStart', true);
  await p.locator('#liList').evaluate((el) => {
    el.dataset.testid = 'mainFeed';
    el.removeAttribute('componentkey');
    el.querySelector('[componentkey="shareboxProfilePictureComponentRef"]').remove();
  });
  await visible('liNewRow', false);
  await visible('liStart', true);

  // CSS alone cannot guarantee that a hidden video stops playing.
  await p.evaluate(() => {
    for (const video of document.querySelectorAll('video')) {
      const canvas = document.createElement('canvas');
      video.srcObject = canvas.captureStream();
      video.play().catch(() => {});
      canvas.getContext('2d').fillRect(0, 0, 8, 8);
    }
  });
  await delay(100);
  const paused = (id) => p.locator('#' + id).evaluate((el) => el.paused);
  check((await paused('liClip')) && !(await paused('liElsewhere')), 'only hidden LinkedIn playback stops');
  await route(post);
  await visible('liNewRow', true);
  await p.locator('#liClip').evaluate((v) => v.play());
  check(!(await paused('liClip')), 'a directly opened LinkedIn post can play');
  await route('/feed/');
  check(await paused('liClip'), 'returning Home pauses the feed video');
  await visible('liClip', false);
  await visible('liStart', true);
  await load('https://linkedin.com/', modern);
  await visible('liCard', false);
  await visible('liStart', true);
  await load(origin + '/jobs/', modern);
  await visible('liCard', true);
  await route('/feed/');
  await visible('liCard', false);

  await load(origin + '/feed/', classic);
  for (const id of ['liUpdate', 'liPost', 'liMore']) await visible(id, false);
  await keepTools();

  // The first page of posts may be replaced or extended after the initial render.
  await p
    .locator('.scaffold-finite-scroll__content')
    .first()
    .evaluate((el) => {
      el.insertAdjacentHTML(
        'beforeend',
        '<article class="feed-shared-update-v2" id="liLate">Late post</article>'
      );
    });
  await delay(40);
  await visible('liLate', false);
  await p.locator('#liStream').evaluate((el, html) => (el.innerHTML = html), semantic);
  await delay(40);
  await visible('liStory', false);
  await keepTools();

  // Keep the same DOM through history transitions so stale hiding rules are observable.
  await route(post);
  await delay(40);
  await visible('liStory', true);
  await p.goBack();
  await delay(40);
  check(p.url() === origin + '/feed/', 'LinkedIn Back restores Home', p.url());
  await visible('liStory', false);
  await p.goForward();
  await delay(40);
  check(p.url() === origin + post, 'LinkedIn Forward restores the direct post', p.url());
  await visible('liStory', true);

  await load(origin + '/feed?sortOrder=RECENT', semantic);
  await visible('liStory', false);
  await keepTools();
  await load(origin + post, classic);
  await visible('liPost', true);
  await visible('liMore', true);
  await route('/feed/', 'replaceState');
  await delay(40);
  await visible('liPost', false);
  await visible('liMore', false);

  for (const path of [
    '/jobs/',
    '/messaging/thread/123/',
    '/in/example/recent-activity/all/',
    '/search/results/content/?keywords=feed',
    '/posts/example_activity-123/',
    '/mynetwork/',
    '/notifications/',
  ]) {
    await route(path);
    await delay(40);
    check(
      p.url() === origin + path && (await p.locator('#liPost').isVisible()),
      'LinkedIn preserves content at ' + path,
      p.url()
    );
  }
  await route('/feed?trk=home');
  await delay(40);
  await visible('liPost', false);
  await keepTools();
  await load('https://www.linkedin.com.example.org/feed/', classic + semantic);
  await visible('liPost', true);
  await visible('liStory', true);
};
