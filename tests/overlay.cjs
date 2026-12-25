// Exercise the actual compositor, including native top-layer elements.
module.exports = async ({ ctx, check }) => {
  const page = await ctx.newPage();
  const overlay = page.locator('#unreel-blocked');
  const pixels = async (label, blocked = true) => {
    if (blocked) await overlay.waitFor({ state: 'attached' });
    check((await overlay.count()) === Number(blocked), label + ' has the expected overlay count');
    const png = await page.screenshot({ type: 'png', scale: 'css' });
    const mismatch = await page.evaluate(
      async ({ data, blocked }) => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        if (image.width !== innerWidth || image.height !== innerHeight) return 'wrong viewport size';
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const rgba = ctx.getImageData(0, 0, image.width, image.height).data;
        const expected = blocked ? [0, 0, 0, 255] : [255, 0, 255, 255];
        const i = rgba.findIndex((value, index) => value !== expected[index % 4]);
        if (i === -1) return null;
        const pixel = Math.floor(i / 4);
        return {
          x: pixel % image.width,
          y: Math.floor(pixel / image.width),
          rgba: Array.from(rgba.slice(pixel * 4, pixel * 4 + 4)),
        };
      },
      { data: png.toString('base64'), blocked },
    );
    check(mismatch === null, label + (blocked ? ' is entirely black' : ' stays magenta'), mismatch);
  };

  try {
    await page.route(/^https?:/, (route) => {
      const frames = new URL(route.request().url()).pathname === '/frames';
      return route.fulfill({
        contentType: 'text/html',
        body:
          `<!doctype html><style>
          html, body { margin: 0; background: yellow; }
          main, dialog, [popover], iframe {
            position: fixed; inset: 0; z-index: 2147483647; margin: 0;
            padding: 0; border: 0; background: magenta;
          }
          dialog, [popover] { width: 80vw; height: 80vh; background: cyan; }
          iframe { width: 50vw; height: 100vh; }
          iframe + iframe { left: 50vw; }
        </style><body>` +
          (frames
            ? '<iframe src="/inside"></iframe><iframe src="https://other.test/inside"></iframe>'
            : '<main></main>'),
      });
    });
    await page.goto('https://other.test/');
    await pixels('Unrelated host', false);
    await page.goto('https://example.org/');
    await pixels('Maximum z-index content');
    await page.keyboard.press('Escape');
    await pixels('Escape during a block');
    await overlay.evaluate((el) => el.remove());
    await pixels('Replacement of the overlay element');
    await page.evaluate(() => {
      history.pushState({}, '', '/next');
      const body = document.createElement('body');
      body.append(document.createElement('main'));
      document.body.replaceWith(body);
    });
    await pixels('SPA body replacement');
    await page.evaluate(() => {
      const dialog = document.createElement('dialog');
      dialog.id = 'late-modal';
      document.body.append(dialog);
      dialog.showModal();
    });
    await pixels('Late modal dialog');
    await page.evaluate(() => {
      document.querySelector('#late-modal')?.close();
      const panel = document.createElement('div');
      panel.popover = 'manual';
      document.body.append(panel);
      panel.showPopover();
    });
    await pixels('Late native popover');
    await page.setViewportSize({ width: 240, height: 160 });
    await pixels('Resized viewport');
    await page.goto('https://www.example.org/frames');
    check(page.frames().length === 3, 'Both fixture frames loaded');
    await pixels('Small www page with same-origin and cross-origin frames');
  } finally {
    await page.close();
  }
};
