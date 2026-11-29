TipTube — Chrome MV3 extension (v3.5.0)
==========================================

YouTube creator suite modeled on TubeBuddy's toolset and information architecture.
Local-first: scoring, drafts, tests, schedules, and estimates stay in chrome.storage.local.
Live data works immediately with the built-in YouTube Data API key and OAuth client
ID from the account. Paste your own key in Studio → Settings to use your own quota;
"Use built-in key" restores the bundled one. On-device scoring works without either.

Load unpacked
1. Open chrome://extensions
2. Enable Developer mode
3. Click Load unpacked
4. Select this folder (extension/)
5. Reload the YouTube tab after installing or updating

Fastest workflow
1. Open a video in YouTube Studio.
2. Click TipTube → "Optimize this video" in the popup, or "Optimize & apply" in the overlay.
3. Review the three shown fixes, or click one to apply it alone.
4. Use "Undo last optimization" to restore the original metadata.
All-in-one tools work too: Studio → Start Here → Auto SEO or Copy From Video.

Tools (50 modules, grouped in Studio)
- Workspace: Dashboard, Onboarding, Help Center
- SEO: SEO Optimization, SEO Studio, Keyword Explorer, Opportunity Finder,
  Rank Tracker, Search Explorer, Trending Explorer, Tag Management, Insta-Suggest,
  Video Inspector, Copy From Video, Auto SEO
- Thumbnails & CTR: Thumbnail Generator, Thumbnail Analyzer, Thumbnail Preview,
  Click Magnet, Title Generator, A/B Testing
- Content: Next Video Ideas, Topical Analysis, Niche Insights, Suggested Shorts,
  AI Assist, Chapter Editor, End Screen Editor, Related Video Manager,
  Upload Profiles, Scheduling, Playlist Insights
- Analytics: Channel Insights, My Channel, Competitor Analysis, Channelytics,
  Private Analytics (OAuth), Health Report, Retention Analyzer, Best Time to Post,
  Monetization, Alerts
- Bulk tools: Bulk Upload & Auto-SEO, Bulk Find & Replace, Bulk Card Editor, Bulk End Screen, Comment Management, Upload Video
- Account: Settings, Account & Data

Live data
A built-in YouTube Data API key and OAuth client ID are included, so API tools and
Google sign-in work right after loading the extension.
1. Open Studio → Settings and click "Test connection" to confirm the built-in key.
2. To use your own quota, create a key at console.cloud.google.com, restrict it to
   YouTube Data API v3 and your extension ID, and paste it in Settings.
3. "Use built-in key" switches back at any time; the source and today's quota are
   shown in Settings and on the Dashboard.
4. Connect your channel in My Channel or Onboarding (the client ID is pre-filled).

A custom key is stored only in chrome.storage.local. The OAuth client secret is never
bundled — Chrome extensions cannot keep secrets. For public distribution, restrict or
rotate the bundled key in Google Cloud.

Quota: 10,000 units/day. Search costs 100 units per call; most other endpoints cost 1.
Responses are cached in chrome.storage.local; clear the cache from Settings.

Private analytics (optional OAuth)
1. In Google Cloud, enable YouTube Analytics API for the same project
2. Create an OAuth client ID of type "Web application"
3. Open Studio → Private Analytics and copy the redirect URI shown
4. Add that redirect URI to the OAuth client, then paste the client ID in the tool
5. Connect Google and load real watch time, retention, and subscriber gains
6. Best Time to Post can then load real day × hour audience activity for the last 90 days

OAuth tokens stay in chrome.storage.local and are only sent to Google APIs.

Privacy
- The overlay never posts to YouTube.
- Scoring, keyword estimates, thumbnail analysis, and metadata generation run on-device.
- Only explicit YouTube API and autocomplete requests leave the browser.
- Watch time, CTR, and retention use the optional YouTube Analytics OAuth flow in Private Analytics.

Applying metadata
"Apply to YouTube Studio" fills the open Studio video details fields (title,
description, tags) and then clicks YouTube Studio's own Save button automatically.
Turn this off in Studio → Settings → "Auto-save after applying to Studio" if you want
to review the fields before saving.

SEO engine v3
Checks are measured from the title, description and tags you can see. Checks that need
live data (rank, CTR, keyword volume, thumbnail image) are labelled and never counted
as a guessed pass. Fixes never invent links, followers, statistics or clickbait.
Auto SEO and Optimize & apply store an undo snapshot before changing metadata.

Copy From Video
Paste any YouTube video URL or ID. TipTube fetches the source video's public
title, description, tags, category, duration, chapters, hashtags and thumbnail
using your API key. Copy individual fields, copy everything, fill and save in the open
Studio editor, use "Fetch + fill + save" for the whole job in one click, or send the
details to SEO Studio as a draft. It copies metadata only —
it does not copy the video, audio, thumbnail image, or any rights.

Keyword Explorer
Use or Live + use now add the chosen phrase to the open YouTube Studio video: the
keyword is placed in the title lead, the description opening line, and the tag list
without replacing your metadata. Live checks real YouTube results and labels the
competition as live; volume and opportunity stay labelled as estimates. The active
keyword is shared with SEO Optimization, SEO Studio and Auto SEO.

Use actions in Title Generator, Next Video Ideas, Trending Explorer and A/B winner
also apply to the open Studio video, so suggested titles no longer stop at a saved
A/B draft.

Quiz Builder (new)
Studio → Start Here → Quiz Builder reads the open video's title, description,
duration and chapter timestamps automatically, then creates up to 10 quizzes with
four answers and one marked correct. You can edit every question, answer, correct
choice, timestamp and explanation. "Fill in Studio" opens YouTube's Quiz editor,
walks its shadow DOM, and writes the fields. YouTube's own Save button is left to
you because saved quizzes cannot be edited. If YouTube changes that editor, the
tool reports exactly which fields were filled and offers the quiz as copyable text.
YouTube limits: 10 quizzes per video, 4 answers per quiz, one correct answer.
The Quiz option is not available on every channel.

Files
- manifest.json     MV3 manifest (v3.5.0)
- config.js         built-in YouTube API key, OAuth client ID, quota limit
- background.js     service worker: API proxy, quota, cache, tab routing
- content.js        overlay on youtube.com / studio.youtube.com
- core.js           shared core: storage, messaging, formatting, keyword model
- score.js          SEO engine v3: measured checks, one-click fixes, safe optimize, thumbnail scoring
- quiz.js           Quiz generator: chapter timestamps, four answers, validation
- features.js       all 50 creator feature modules
- content.css       overlay styles
- features.css      legacy overlay feature styles
- popup.html/js/css toolbar popup (score snapshot, quick tools, overlay toggle)
- options.html/js   studio URL + overlay toggle
- studio/           bundled TipTube Studio portal (index.html, app.js, style.css)
- test/validate.js  static validation suite
- test/render-check.js  renders all features against a DOM stub
- icons/            16, 32, 48, 128 PNG

Validation
  npm test
Runs validate.js (manifest wiring, versions, core/score/feature exports, studio
routing, CSS scoping, no mock randomness, syntax) then render-check.js, which
renders all 48 features against a minimal DOM stub.
