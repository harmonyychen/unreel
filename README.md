# Unreel

Unreel is a lightweight Chrome extension that blocks Instagram Reels and LinkedIn Home posts by default. You can still publish a LinkedIn post or watch a Reel someone sends you in a DM.

## Take a timed break

Each enabled site gets **30 minutes per day** by default. Each break lasts up to **5 minutes**. When it ends, that site stays blocked for **30 minutes** before you can request another break.

1. Right-click Unreel in the Chrome toolbar and choose **Options**. If the icon is unpinned, open **Extensions**, then use the three-dot menu next to Unreel.
2. Enter 1–5 minutes on a timer card or keep the prefilled duration. Click **Start break** once to begin a 10-second countdown. Editing the number alone leaves the feed blocked.
3. The break starts automatically when the countdown ends, even if you close Options. The countdown does not use your daily allowance. Click **Cancel** before it ends to keep the feed blocked and skip the cooldown. Each site has its own timer.

Click the toolbar icon to see your daily balances, timers and cooldowns. You can also cancel a countdown from the toolbar. **End break** blocks that site immediately, saves unused time and starts its full cooldown. The toolbar has no controls for starting or extending breaks.

Breaks and cooldowns apply across tabs in the same Chrome profile. Time keeps passing even if you leave the site or close Chrome. At local midnight the daily allowance resets. A cooldown continues across midnight, and a break spanning midnight charges each day only for its portion.

## Settings

Right-click Unreel, choose **Options**, then open **Settings**. Set the **Daily break limits** to 0–30 whole minutes per site. Zero keeps breaks off every day. A limit below 5 minutes also shortens the longest available break.

- **Instagram Reels** and **LinkedIn Posts** filter just the feeds by default.
- Under **Custom websites**, enter a domain or paste a URL, choose a daily maximum and click **+ Add website**. After saving, Unreel covers the entire page in opaque black. Start a break from Unreel’s Options to uncover the page. The cover returns when the break ends.
- You can add `instagram.com` or `linkedin.com` to cover the entire site, including messages. Those entries have separate timers. The original Reels and Posts filters still apply during a website break.
- Existing `reddit.com` and `x.com` entries now cover every page on those sites, including discussions, messages and profiles. Their saved limits and cooldowns are retained.

A domain entry covers HTTP and HTTPS, including the `www.` alias. Add other subdomains individually, except for Reddit and X where the existing entry covers all subdomains. You can also enter `localhost` or a dotted IPv4 address. A URL applies to the entire hostname across paths and ports. Chrome restricts extensions on internal pages and the Chrome Web Store.

Click **Save settings** to apply your changes. Chrome can ask for access to the sites you selected. If you decline, your previous settings stay in effect. To stop blocking an optional site, click **Remove**, then save again. Unreel releases that site's optional access.

A lower limit shortens any pending or active break that no longer fits. Increasing a limit keeps the time you already used and any cooldown. Removing and adding the same site again also preserves its usage and cooldown.

## Install

1. [Download the repository](https://github.com/harmonyychen/unreel/archive/refs/heads/main.zip) and unzip it somewhere you'll keep it.
2. Open `chrome://extensions` in Chrome and turn on **Developer mode**.
3. Click **Load unpacked** and select the [`extension`](extension) folder inside the unzipped repository.
4. Refresh any open LinkedIn and Instagram tabs.

To update, replace the files in the folder you loaded and click **Reload** on Unreel in `chrome://extensions`. Reopen Options and refresh any sites you use with Unreel.

## LinkedIn

Unreel hides the scrolling posts on both Home tabs, **For you** and **Network**. It keeps **Start a post** where LinkedIn offers it. You can still use Jobs, My Network, search, messaging, profiles, and notifications. Direct links to individual posts stay open.

## Instagram

- The Reels tab and detected Reel previews disappear from Home, Explore, and profiles. Opening a Reels URL directly takes you back to Home.
- Click a shared Reel in the Messages inbox or a floating chat to watch it. The exception applies to that item. Opening a different Reel from the feed remains blocked.
- Instagram sometimes changes its layout. If a shared Reel gets blocked when opened in another tab, try clicking the preview inside the conversation.

## How it works

The [LinkedIn script](extension/linkedin.js) switches [feed styles](extension/linkedin.css) on and off as you navigate. The [Instagram script](extension/unreel.js) checks URLs and page elements to recognize Reels. Both scripts pause hidden videos.

Unreel uses Chrome's storage permission to save [break times and daily usage](extension/timers.js), limits and your website list in the local browser profile. It keeps the last timer record for each site, including removed sites. Presets from earlier versions still prefill the timer fields.

The scripting permission lets Unreel [register a blocker](extension/websites.js) for the additional sites you choose and update open tabs. Its optional host permission covers web addresses so you can add your own sites. Unreel requests access only for selected hosts, including subdomains of Reddit and X when enabled. The [black overlay](extension/optional.js) blocks interaction and pauses standard media in the main document. Pages can still load and embedded players can continue to produce audio. A small [startup worker](extension/startup.js) restores existing site rules when Chrome starts or the extension updates. It runs no timer and requests no new permissions. Unreel makes no network requests of its own and has no analytics.

Inter is bundled locally under the [SIL Open Font License](extension/fonts/OFL.txt).

## Run the tests

The extension needs no build step. To run the tests, use Node.js 20 or newer from the repository root.

```sh
npm ci
npx playwright install chromium
npm test
```

Playwright loads the extension in a temporary browser profile and serves simulated pages locally. Tests cover editable limits, the 10-second countdown, cancellation, automatic starts with Options closed, cross-tab timers, expiry, cooldowns, daily limits, navigation, playback, dynamic posts, LinkedIn's post composer, and shared Reels in both Instagram chat layouts. A simulated clock tests a full day of breaks and the midnight reset. A separate disposable profile pre-grants the fixture hosts and simulates permission denial and removal. Pixel checks verify that the entire viewport is black over pop-ups, embedded frames and changing page content. The tests exercise Chrome’s dynamic scripts and open tabs without any signed-in accounts.
