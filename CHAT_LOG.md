# TipTube session log

Project: `/home/oem/Documents/tip extension /tiptube-3.1.3`
Current version: 3.3.0 (manifest, package, options page, README, tests updated)

## Conversation record

1. **User:** Create a full foolproof upgrade plan for all TipTube features, guided by
   TubeBuddy and the local example project; many new skills were loaded.
   **Assistant:** Compared `tiptube-3.1.3` (newest, v3.2.1) with `tiptube-3.2.0`
   (older snapshot), `extension workspace/extension` and the backup zips (early
   prototypes). Researched TubeBuddy's 7 categories. Delivered a 6-phase plan:
   baseline, P0 safety, architecture, SEO/data engine, TubeBuddy-aligned features,
   design/UX, verification/release.

2. **User:** `implement`
   **Assistant:** Bumped version to 3.3.0; removed the bundled API key and OAuth
   token from local storage; removed implicit-OAuth weaknesses and added `state`;
   removed duplicates and validated unique feature IDs; removed auto-save from
   `content.js`; hardened import validation and studio URL whitelist; updated
   README/options and tests.

3. **User:** Add a feature that accepts a YouTube video link and copies all details
   to our video from the source video.
   **Assistant:** Added `F.copyfrom` ("Copy From Video"): fetches public title,
   description, tags, category, duration, stats, chapters, hashtags and thumbnail;
   per-field copy, copy-all, fill Studio, send to SEO Studio. Registered it in
   `studio/app.js`, documented it, added it to `ALL_FEATURES` in `test/validate.js`.
   Tests: 50 features render.

4. **User:** Where is it on PC?
   **Assistant:** `/home/oem/Documents/tip extension /tiptube-3.1.3`

5. **User:** Improve automation like the example program and add the API we already
   had in chat.
   **Assistant:** Restored the built-in API key
   (`AIzaSyDxhdS7SprJOO8Wmuqv2yxvIBLtnf1Q6PU`) and OAuth client ID
   (`92221349520-ak27nc27ot6po725q6ae2thont7smgmk.apps.googleusercontent.com`) from
   `google outh for tiptube`. The OAuth client secret was not bundled. Restored
   example-style auto-save after applying metadata (opt-out via Studio → Settings),
   added a one-click `Fetch + fill + save` action to Copy From Video, and updated
   all status messages, Settings UI, options page, README and tests.

6. **User:** Provided `https://studio.youtube.com/video/Dnp2ejKBobQ/edit` and asked
   to check the Chrome tab.
   **Assistant:** No browser-control tool is available, so the tab could not be
   inspected. Verified video ID `Dnp2ejKBobQ` through the YouTube Data API with the
   restored key: request succeeded (title "Surah Jinn…", channel AL ASAR JADEED).

7. **User:** `save chat`
   **Assistant:** Wrote this log.

## Skills installed (earlier in session)

20 skills in `.agents/skills/`: `apify-trend-analysis`, `apify-ultimate-scraper`,
`baoyu-youtube-transcript`, `keyword-research`, `muapi-youtube-thumbnail`,
`tech-podcast-youtube-channel`, `youtube-automation`, `youtube-full`,
`youtube-seo`, `yt-audit`, `yt-chapters`, `yt-comment`, `yt-edit`, `yt-package`,
`yt-plan`, `yt-retention`, `yt-script`, `yt-seo`, `yt-shorts`, `yt-viral`.
Risky skills removed: `higgsfield-youtube-thumbnail`, `youtube-clipper`.
`AGENTS.md` routes design and YouTube SEO/data tasks to these skills automatically.

## Final implementation notes

- `config.js` and `background.js` keep the built-in key and client ID in sync;
  `core.js` falls back to the built-in key for direct API calls and key status.
- `content.js` applies Studio fields then clicks Studio's Save button after 800 ms
  when `autoSave !== false`; Settings stores `autoSave`.
- `features.js` has 50 unique features (no duplicate IDs); `applyMessage()` reports
  applied vs applied-and-saved.
- `test/validate.js` checks config/background key parity, forbids bundling the OAuth
  secret, enforces unique feature definitions, and requires the auto-save path.
- `npm test` passes: "All tests passed. Extension files valid." and
  "All 50 features rendered without throwing."

## To use

Load `/home/oem/Documents/tip extension /tiptube-3.1.3` via
`chrome://extensions` → Developer mode → Load unpacked, then reload open YouTube tabs.
