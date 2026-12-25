# Unreel

Unreel is a lightweight Chrome extension that blocks Instagram Reels and LinkedIn Home posts by default. You can still publish a LinkedIn post or watch a Reel someone sends you in a DM.

## Take a timed break

Instagram and LinkedIn each get **30 minutes per day**. Each break lasts up to **5 minutes**. When it ends, that site stays blocked for **30 minutes** before you can request another break.

1. Right-click Unreel in the Chrome toolbar and choose **Options**. If the icon is unpinned, open **Extensions**, then use the three-dot menu next to Unreel.
2. Under **Instagram Reels** or **LinkedIn posts**, choose 1–5 minutes. Drag the slider, use the arrow keys, or click a number. Zero keeps the feed blocked. If you have less than five minutes left today, the slider stops at your remaining time.
3. Wait 10 seconds, then click **Start break**. The feed stays blocked until you click. Changing the duration restarts the wait. Selecting zero or closing the tab cancels a pending choice.

Click the toolbar icon to see each site's daily balance and any active timer or cooldown. **Block now** ends a break early, saves the unused time and starts the full cooldown immediately. You can't extend a running break.

Breaks and cooldowns apply across tabs in the same Chrome profile. Time keeps passing even if you leave the site or close Chrome. At local midnight the daily allowance resets. A cooldown continues across midnight, and a break spanning midnight charges each day only for its portion.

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

Unreel uses Chrome's storage permission to save [the last break and prior daily usage](extension/timers.js) for each site in the local browser profile. It makes no network requests of its own and has no analytics or background worker.

## Run the tests

The extension needs no build step. To run the tests, use Node.js 20 or newer from the repository root.

```sh
npm ci
npx playwright install chromium
npm test
```

Playwright loads the extension in a temporary browser profile and serves simulated Instagram and LinkedIn pages locally. Tests cover the 10-second wait, cross-tab timers, expiry, cooldowns, daily limits, navigation, playback, dynamic posts, LinkedIn's post composer, and shared Reels in both Instagram chat layouts. A simulated clock tests a full day of breaks and the midnight reset. No account is needed.
