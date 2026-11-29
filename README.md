# TipTube

TipTube is a Chrome MV3 browser extension for YouTube creators. It combines on-device SEO scoring with optional YouTube Data API and Analytics data, and applies suggested metadata directly in YouTube Studio.

## Load unpacked

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this folder.
4. Reload any open YouTube or YouTube Studio tab.

## What it does

- **SEO engine v3** — measured checks for title, description, chapters, tags, hashtags, and thumbnail pairing; fixable issues; safe one-click optimization.
- **Popup audit** — instant score, top three fixes, one-click optimize, and undo.
- **Keyword Explorer** — autocomplete ideas, live competition validation, and `Use` / `Live + use` actions that merge the keyword into the open Studio video.
- **Studio toolbox** — SEO, title, thumbnail, A/B, keyword, rank, and scheduling tools on watch pages and Studio video editors.
- **Copy From Video** — fetch public metadata from a YouTube URL and fill/save it in Studio.
- **Auto SEO** — generate a clean title, direct-answer description, chapters, tags, and hashtags from a topic.
- **Quiz Builder** — reads chapter timestamps from the open Studio video, creates up to 10 four-answer quizzes with marked correct answers, and fills YouTube's Quiz editor field by field. Save is left to you because saved quizzes cannot be edited.
- **51 tools** across SEO, thumbnails/CTR, content, engagement, analytics, bulk editing, and workspace.

Keyword Explorer, Title Generator, Next Video Ideas, Trending Explorer, and A/B winner actions apply to the open YouTube Studio video. TipTube merges metadata instead of replacing your work and stores an undo snapshot before applying.

## Measured vs estimated

Checks derived from your title, description, and tags are shown as measured. Keyword volume, opportunity, estimated CTR, and modelled analytics are labelled as estimates. Live competition and private analytics require API access and are labelled separately. TipTube never invents links, statistics, followers, or clickbait.

## API and privacy

A built-in YouTube Data API key and OAuth client ID are included so live tools work immediately. You can paste your own key in **Studio → Settings** to use your own quota. The OAuth client secret is never bundled.

Scoring, drafts, tests, schedules, and estimates stay in `chrome.storage.local`. Only explicit YouTube API and autocomplete requests leave the browser. Because this is a public repository, restrict or rotate the bundled key in Google Cloud before distributing the extension.

## Tests

```bash
npm test
```

The suite validates files, version consistency, scoring rules, the 50-feature registry, and renders every feature against a DOM stub.

## Repository layout

- `manifest.json` — Chrome MV3 manifest
- `background.js` — service worker, API proxy, quota, cache, OAuth, messaging
- `content.js` — YouTube/Studio overlay and metadata bridge
- `core.js` — storage, messaging, formatting, keyword model
- `score.js` — SEO engine v3
- `quiz.js` — quiz generation, timestamps and validation
- `features.js` — 50 feature modules
- `studio/` — bundled creator portal
- `test/` — validation and render checks

See `README.txt` for the full in-extension manual.
