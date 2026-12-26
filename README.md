# YouTube Companion

A Manifest V3 Chrome extension that makes YouTube easier to live with: a native-looking player toolbar, an auto mini player, one-click transcript download, a Watch Later manager for cleaning up huge lists, feed tidying, and four optional Gemini AI features (Summary, Chapters, Flashcards, Clickbait check). Plain JavaScript, no build step. Everything stays in your browser except the optional AI features, which send the video's transcript to the Gemini API with your own key.

[![Watch the demo](https://img.youtube.com/vi/jeI-_-0J2tU/maxresdefault.jpg)](https://youtu.be/jeI-_-0J2tU)

*Click the preview to watch the 2.5 minute demo of the core extension.*

**AI features demo (v0.12.4):** https://youtu.be/35owo0cYfYY

## Agent mode (EAG V4, Session 3)

The **Agent** tab in the **✦ AI** card answers questions that a language model cannot answer on its own: it has never seen your video, and it is unreliable at counting and arithmetic. The model is called in a loop, and every call carries the whole history (query, model reply, tool call, tool result, and so on) until it returns a final answer. Each step is shown in the card, and **Download log** saves every prompt, reply and tool result.

| Tool | Arguments | What it does |
|---|---|---|
| `get_video_info` | none | Title, channel, duration, word count, speaking speed |
| `search_transcript` | `query` | Exact mention count and timestamps for a word or phrase |
| `get_transcript_segment` | `start`, `end` | What is said between two times (up to 10 minutes) |
| `calculate` | `expression` | Exact arithmetic, including `m:ss` times; a hand-written parser, no `eval` |

Bad input returns an error that says what to do next, so the model can correct itself. The loop stops after 8 LLM calls.

**Logged example** (real run, `gemini-3.5-flash-lite`, on [a 29:45 TechLinked video](https://youtu.be/TQv-VaBpuqk)). Full log: [`logs/example-1-playback-time.md`](logs/example-1-playback-time.md)

| Query | Tools used | Answer |
|---|---|---|
| How long will this video take me at 1.75x speed, and how many minutes do I save? | `get_video_info`, then `calculate` (4 calls, the first rejected) | 17:00, saving 12 min 45 s |

The run shows both kinds of recovery across 7 LLM calls:

- **Tool error:** the model sent a list `[a, b]` to `calculate`. The error message told it to send plain arithmetic, and it split the sum into separate calls.
- **Bad reply:** on call 5 the model made up a tool result inside its reply. The loop rejected the reply, asked for one JSON object, and the made-up result was never used.

**Other questions to try:** "Find where the main topic of the title is first explained, and tell me what is said there." and "How many times is the most important word of the title said, and how often is that per minute?"

Code: [`agent/`](agent/) (`loop.js`, `tools.js`, `calc.js`). Offline tests: `node tests/test_agent.mjs`. Command line run that writes `logs/agent-run.md`: `GEMINI_API_KEY=... node agent/run.mjs`.

## Why
Built as an assignment for the EAG V4 course (The School of AI), motivated by a Watch Later backlog of 1,200+ videos that YouTube gives no good way to search, sort or clean up.

## Highlights
| | |
|---|---|
| **Player toolbar** | Speed, loop, A-B repeat, screenshot, volume boost to 300%, picture-in-picture |
| **Transcripts** | One-click panel, plus download as TXT or SRT |
| **Auto mini player** | Keep watching while you read the comments |
| **Watch Later manager** | Search, sort, filter and bulk-remove your whole list |
| **AI tools (optional)** | Summary with timestamps, chapters, flashcards (Anki CSV export), clickbait check; streamed, schema-validated, one retry |
| **Feed tidying** | Hide Shorts, watched videos, Mixes, comments, promoted slots |

## Screenshots

### Player toolbar
Speed, loop, A-B repeat, screenshot, volume boost and picture-in-picture sit on a slim rail inside the player. Hover any button for its name and shortcut (Alt+L / A / S / B / T). The style is configurable: in the player bar, hover rail, Tools menu or floating strip.

![Player toolbar](docs/screenshots/player-toolbar.png)

### Transcript
One click opens YouTube's transcript panel, with every line time-stamped.

![Transcript panel](docs/screenshots/transcript.png)

### Transcript download
A Download button appears inside the panel: transcript with timestamps, transcript only, or subtitles (SRT).

![Transcript download menu](docs/screenshots/transcript-download.png)

### Auto mini player
Scroll down to the comments and the real player docks into a corner, still playing. Drag it, change corner and size, or click to go back to the video.

![Mini player](docs/screenshots/mini-player.png)

### Saved pill
Videos already in your Watch Later get a "Saved" pill in the feed, search and up-next list.

![Saved pill](docs/screenshots/saved-pill.png)

### Remove without leaving the page
"Remove from Watch Later" is added to the three-dot menu of any saved video, with an Undo message.

![Remove from Watch Later](docs/screenshots/remove-from-watch-later.png)

### Watch Later manager
Your whole list on one page: search, sort, quick filters, position numbers and a time budget.

![Watch Later manager](docs/screenshots/watch-later-manager.png)

### Bulk cleanup
Tick several videos and remove them together, with a confirmation and Undo. "Fill my time" builds a watch plan for the minutes you have.

![Bulk cleanup](docs/screenshots/watch-later-bulk-cleanup.png)

### AI tools (Gemini)
Click **✦ AI** in the player controls (or press Alt+I). A card opens at the top of the right sidebar with four tabs. Add your own free Gemini API key in the popup's **AI** tab; it is stored in `chrome.storage.local` and never leaves your browser except in calls to Google's API. Demo: https://youtu.be/35owo0cYfYY

**Summary** streams in as it is written, with key points, clickable timestamps and topic chips.

![AI summary](docs/screenshots/ai-summary.png)

**Chapters** give any video a table of contents; click a line to seek.

![AI chapters](docs/screenshots/ai-chapters.png)

**Flashcards** turn a lecture into a deck (question, answer, timestamp, difficulty) with CSV export for Anki.

![AI flashcards](docs/screenshots/ai-flashcards.png)

**Clickbait check** scores the title against the content from 0 to 100 and suggests an honest title.

![Clickbait check](docs/screenshots/ai-clickbait.png)

**Never trust the JSON, validate it.** Every reply must match a JSON schema and our feature rules; a failed reply is retried once with the error message in the prompt, and if that fails too you are told instead of shown a guess.

![Validate and retry](docs/screenshots/ai-validate-retry.png)

**Two models, same task set** (full table in [RESULTS.md](RESULTS.md)): 3.1 Flash-Lite completed 12/12 (9/12 valid on the first try, 2.0 s per reply, about $0.009 at paid list prices); 3.8 Flash completed 8/8 plus 4 Google 503 service errors (14-41 s, about $0.018).

![Model comparison](docs/screenshots/ai-model-comparison.png)

### Settings popup
Everything is toggleable from the tabbed popup.

| Watch Later | Player | Feed |
|---|---|---|
| ![Watch Later tab](docs/screenshots/popup-watch-later.png) | ![Player tab](docs/screenshots/popup-player.png) | ![Feed tab](docs/screenshots/popup-feed.png) |

## Install

Pre-built packages are on the [Releases page](https://github.com/sin2akshay/youtube-companion/releases): `youtube-companion-<version>-chrome.zip` and `-firefox.zip` (plus a signed `.xpi` for Firefox when the release was signed).

**Chrome / Edge / Brave**: unzip the Chrome package, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the unzipped folder.

**Firefox 140 or newer**:
- Signed `.xpi`: open it in Firefox (or drag it onto a Firefox window) and confirm.
- Unsigned zip: Firefox release builds only accept signed add-ons, so use `about:debugging#/runtime/this-firefox` > **Load Temporary Add-on** and pick the zip (removed at restart), or use Developer Edition / Nightly with `xpinstall.signatures.required` set to `false`.
- Firefox treats site access as opt-in for Manifest V3 add-ons: open `about:addons` > YouTube Companion > **Permissions** and switch on access to youtube.com (and generativelanguage.googleapis.com for the AI features).

**Build from source** (Node 22, no dependencies): `node scripts/build.mjs` writes both zips to `dist/`. To publish a release, bump `version` in `manifest.json`, then push a tag such as `v0.13.0`; the Release workflow tests, builds and attaches both packages. Add the repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` (from addons.mozilla.org developer API keys) to also get a signed Firefox `.xpi`.

**Load the source folder directly** (Chrome only): open `chrome://extensions`, enable Developer mode, **Load unpacked**, pick the folder that contains `manifest.json`.

## Feature details (all toggleable in the popup)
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
More LLM features are planned (ask-the-video chat, Watch Later triage, comment digest); the `llm/` layer is modular so they reuse the same validate-and-retry loop.

## Privacy
No analytics and no servers of ours. Settings and the cached list live in `chrome.storage.local`. AI features are off until you add your own Gemini key; then the transcript of the video you click **✦ AI** on is sent to Google's Gemini API. The key is never committed or logged. Permissions: `storage`, access to `youtube.com`, and `generativelanguage.googleapis.com` for the AI calls.

## License
MIT (see `LICENSE`).

## LLM layer
`llm/validate.js` (schema checker + JSON extraction), `llm/gemini.js` (streaming client), `llm/pipeline.js` (ask, validate, retry once) and `llm/tasks.js` (the four features: schema, prompt, extra rules) are plain ES modules shared by the extension's `background.js` and the Node benchmark. New LLM features add a schema and a prompt and reuse the same loop.
