# Unreel

Unreel is a lightweight Chrome extension that hides Instagram Reels and lets you watch the ones friends send in DMs. It runs automatically with no popup or settings.

## Install

1. [Download the repository](https://github.com/harmonyychen/unreel/archive/refs/heads/main.zip) and unzip it somewhere you'll keep it.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the [`extension`](extension) folder inside the unzipped repository.
4. Refresh any open Instagram tabs.

To update, replace the files in the folder you loaded, click **Reload** on Unreel in `chrome://extensions`, then refresh Instagram.

## What to expect

- The Reels tab and detected Reel previews disappear from Home, Explore, and profiles. Opening a Reels URL directly takes you back to Home.
- Click a shared Reel in the Messages inbox or a floating chat to watch it. The exception applies to that item. Opening a different Reel from the feed remains blocked.
- Instagram sometimes changes its layout. If a shared Reel gets blocked when opened in another tab, try clicking the preview inside the conversation.

## How it works

The [content script](extension/unreel.js) checks Instagram URLs and page elements as you navigate. It pauses hidden videos and uses [CSS](extension/unreel.css) to hide Reel controls. The extension runs locally on Instagram with no analytics, network requests of its own, persistent storage, or background worker.

## Run the tests

The extension needs no build step. To run the tests, use Node.js 20 or newer from the repository root.

```sh
npm ci
npx playwright install chromium
npm test
```

Playwright loads the extension in a temporary browser profile and serves simulated Instagram pages locally. The tests cover navigation, video playback, dynamic posts, and shared Reels in both chat layouts. They require no Instagram account.
