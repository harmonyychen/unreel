# Unreel

Unreel is a lightweight Chrome extension that blocks Instagram Reels and LinkedIn Home posts by default. You can still publish a LinkedIn post or watch a Reel someone sends you in a DM.

## Take a timed break

1. Right-click Unreel in the Chrome toolbar and choose **Options**. If the icon is unpinned, open **Extensions**, then use the three-dot menu next to Unreel.
2. Under **Instagram Reels** or **LinkedIn posts**, choose 1–30 minutes. Drag the slider, use the arrow keys, or click a number on the scale. Zero keeps the feed blocked.
3. Wait 10 seconds, then click **Start break**. The feed stays blocked until you click. Changing the duration restarts the wait. Selecting zero or closing the tab cancels a pending choice.

Click the toolbar icon to check the time left or choose **Block now** to end a break early. You can't extend a running timer. A new break requires another wait.

Each timer applies to that site across open and new tabs in the same Chrome profile. The timers run independently and keep counting down when you close Options. When a timer expires, blocking resumes automatically and its slider returns to zero.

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

The [LinkedIn script](extension/linkedin.js) switches [feed styles](extension/linkedin.css) on and off as you navigate. The [Instagram script](extension/unreel.js) checks URLs and page elements to recognize Reels. Both scripts pause hidden videos.

Unreel uses Chrome's storage permission to keep just the [timer end times](extension/timers.js) in the local browser profile. It makes no network requests of its own and has no analytics or background worker.

## Run the tests

The extension needs no build step. To run the tests, use Node.js 20 or newer from the repository root.

```sh
npm ci
npx playwright install chromium
npm test
```

Playwright loads the extension in a temporary browser profile and serves simulated Instagram and LinkedIn pages locally. The tests cover the toolbar, the 10-second wait in Options, cross-tab timers, expiry, navigation, playback, dynamic posts, LinkedIn's post composer, and shared Reels in both Instagram chat layouts. They require no account.
