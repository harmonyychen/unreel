# Unreel

Unreel is a lightweight Chrome extension that hides the LinkedIn Home feed and Instagram Reels. You can still publish a LinkedIn post or watch a Reel someone sends you in a DM. It runs automatically with no popup or settings.

## Install

1. [Download the repository](https://github.com/harmonyychen/unreel/archive/refs/heads/main.zip) and unzip it somewhere you'll keep it.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the [`extension`](extension) folder inside the unzipped repository.
4. Refresh any open LinkedIn and Instagram tabs.

To update, replace the files in the folder you loaded and click **Reload** on Unreel in `chrome://extensions`. If Chrome asks for access to LinkedIn, allow it to enable the feed blocker. Refresh both sites.

## LinkedIn

Unreel hides the scrolling posts on both Home tabs, **For you** and **Network**. It keeps **Start a post** where LinkedIn offers it. You can still use Jobs, My Network, search, messaging, profiles, and notifications. Direct links to individual posts stay open.

## Instagram

- The Reels tab and detected Reel previews disappear from Home, Explore, and profiles. Opening a Reels URL directly takes you back to Home.
- Click a shared Reel in the Messages inbox or a floating chat to watch it. The exception applies to that item. Opening a different Reel from the feed remains blocked.
- Instagram sometimes changes its layout. If a shared Reel gets blocked when opened in another tab, try clicking the preview inside the conversation.

## How it works

The [LinkedIn script](extension/linkedin.js) switches [feed styles](extension/linkedin.css) on and off as you navigate. LinkedIn can open Home from another page without reloading, so the script runs on LinkedIn pages and only hides the feed on Home. The [Instagram script](extension/unreel.js) checks URLs and page elements to recognize Reels. Both scripts pause hidden videos and run locally with no analytics, network requests of their own, persistent storage, or background worker.

## Run the tests

The extension needs no build step. To run the tests, use Node.js 20 or newer from the repository root.

```sh
npm ci
npx playwright install chromium
npm test
```

Playwright loads the extension in a temporary browser profile and serves simulated Instagram and LinkedIn pages locally. The tests cover navigation, playback, dynamic posts, LinkedIn's post composer, and shared Reels in both Instagram chat layouts. They require no account.
