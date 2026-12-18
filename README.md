# YouTube Companion

A Manifest V3 Chrome extension that makes YouTube easier to live with: a native-looking player toolbar, an auto mini player, transcript download, a Watch Later manager for cleaning up huge lists, and feed tidying. Plain JavaScript, no build step. Everything stays in your browser except the optional AI summary, which sends the video's transcript to the Gemini API with your own key.

**Demo video:** https://youtu.be/jeI-_-0J2tU

## Why
Built as an assignment for the EAG V4 course (The School of AI), motivated by a Watch Later backlog of 1,200+ videos that YouTube gives no good way to search, sort or clean up.

## Install (load unpacked)
1. Clone or download this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that directly contains `manifest.json`.
4. Open youtube.com while signed in. Click the extension icon for settings.

## Features (all toggleable in the popup)
**Watch Later tab**
- **Watch Later manager** (button at the top of the tab): a full page with your whole list.
  - Search by title or channel; sort by list position, length, channel, upload date or title.
  - Every video shows its position, for example "#1,050 of 1,213". #1 is the video you saved first; the highest number was saved most recently.
  - Quick filters with counts: watched (80%+), unavailable or private, over 1 hour, uploaded over a year ago, first 100 saved, and (once enough history exists) in your list for over a year.
  - Bulk cleanup: tick videos or "Select all shown", then Remove. A confirmation shows the count and total time, and Undo is offered afterwards (undone videos return as the most recently saved).
  - Time budget: total videos and hours, plus "Fill my time": pick 15, 30, 60, 120 or your own minutes and it builds a watch plan from the current order of the list.
  - The list is cached whenever you browse YouTube, so the page opens instantly and then refreshes in the background, showing rows page by page (YouTube only hands out 100 at a time, so a full refresh takes about 20 seconds). It reads YouTube through an open youtube.com tab (it opens one in the background if needed).
- Saved icon: videos already in Watch Later get a small clock marker in the feed (info only).
- "Remove from Watch Later" is added to video three-dot menus, with an Undo message every time.
- Refresh button re-reads the list (also refreshed automatically every 10 minutes).

**Player tab**
- Control toolbar: speed (click faster, right-click slower), loop, A–B repeat, screenshot (PNG), volume boost up to 300%, picture-in-picture. YouTube-style tooltips, and Alt+L / Alt+A / Alt+S / Alt+B / Alt+T shortcuts. The transcript button opens (or closes) YouTube's transcript panel in one click and dims when the video has no transcript. Choose the style: in the player bar, hover rail, Tools menu or floating strip.
- Mini player: the real player is pinned to a corner when you scroll away or reach the comments. Drag it, change corner and size, close it, or click back to the video.
- Transcript download: a Download button (with a format menu: transcript with timestamps, transcript only, subtitles) appears inside YouTube's own transcript panel whenever the video has one.
- Default playback speed and stop autoplay of the next video.

**AI tab (Session 2 assignment): four Gemini features with validated structured output**
- Add a free Gemini API key (https://aistudio.google.com/apikey) and pick a model in the popup's AI tab (default `gemini-3.1-flash-lite`; `gemini-3.8-flash` is the stronger free-tier option). The key is stored in `chrome.storage.local` and only the background worker uses it.
- On any video with captions, click **✦ AI** in the player controls (or press Alt+I). The extension reads the transcript for you, and a card opens at the top of the right sidebar with four tabs. A tab calls the model only when clicked, so free-tier quota is spent on purpose, and results are cached per video + feature + model (re-opening is free).
  - **Summary:** title, summary, key points with clickable timestamps, topics.
  - **Chapters:** YouTube-style chapters; click to jump.
  - **Flashcards:** question, answer, timestamp and difficulty; click a card to flip it; **Export for Anki (.csv)**.
  - **Clickbait:** 0-100 score, verdict, reasons and a suggested honest title.
- Replies **stream** into the card while they arrive. Each must match a JSON schema (`llm/tasks.js`) and is checked by our own validator (`llm/validate.js`) plus feature rules (timestamps inside the video, chapters ascending from 0, clickbait verdict consistent with its score, ...). A failed reply is retried **once** with the validation errors in the prompt; if that fails too, the user is told instead of shown a guess. HTTP 429 (free-tier limit) shows a friendly message.
- Results for two models: [RESULTS.md](RESULTS.md). Reproduce with `GEMINI_API_KEY=... node bench/run.mjs` (paced to the free-tier limits: 3.8 Flash 5 requests/min and 20/day, 3.1 Flash-Lite 15/min and 500/day; it caps Flash at 12 calls and stops cleanly on a daily 429). Offline tests (mocked Gemini): `node tests/test_llm.mjs`.

**Feed tab**
- Hide Shorts, hide watched videos (threshold selectable), hide Mixes, hide comments, hide promoted slots (not video ads).

## How it works
- `bridge.js` runs in the page's own JS world. It reads YouTube's config and calls YouTube's internal endpoints the same way the web app does (`browse` for the Watch Later list, `browse/edit_playlist` to remove or re-add, the player's caption tracks for transcripts).
- `content.js` (isolated world) holds settings, the toolbar, mini player, feed scanning and menu entry. It builds the page with DOM calls rather than `innerHTML`, because YouTube enforces Trusted Types.
- `content.css` uses `:has()` selectors for hiding. `popup.*` is the tabbed settings popup. `manager.html` + `manager/` is the Watch Later manager: `model.js` (pure sort, filter and budget logic, unit-testable), `api.js` (talks to a YouTube tab), `ui.js` (DOM building), `main.js` (state and wiring). New filters or sorts, such as AI-based ones, are added as entries in `model.js`. Settings are stored in `chrome.storage.local`; nothing leaves your browser.

## Known limits
- This uses YouTube's unofficial internal endpoints and page structure. YouTube changes these without notice, so selectors may need updating.
- Transcripts are read from YouTube's transcript panel, so the language is whatever the panel shows.
- The manager shows YouTube's own list order; YouTube does not expose the date each video was saved, so age is shown as list position.
- Videos without captions have no transcript.
- Not tested against live YouTube yet: please try it signed in and report what breaks.

## Roadmap
LLM features (video summaries with timestamps, ask-the-video chat, smart chapters, Watch Later triage) are planned; the code is modular so an LLM layer can slot in.

## Privacy
No analytics, no remote servers, no API keys. Settings and the cached list live in `chrome.storage.local`. The only permission requested is `storage` plus access to `youtube.com`.

## License
MIT (see `LICENSE`).

## LLM layer
`llm/validate.js` (schema checker + JSON extraction), `llm/gemini.js` (streaming client), `llm/pipeline.js` (ask, validate, retry once) and `llm/tasks.js` (the four features: schema, prompt, extra rules) are plain ES modules shared by the extension's `background.js` and the Node benchmark. New LLM features add a schema and a prompt and reuse the same loop.
