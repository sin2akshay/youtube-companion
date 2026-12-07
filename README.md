# YouTube Companion

A Manifest V3 Chrome extension that makes YouTube easier to live with: a native-looking player toolbar, an auto mini player, one-click transcript download, a Watch Later manager for cleaning up huge lists, and feed tidying. Plain JavaScript, no build step, no external services, nothing leaves your browser.

[![Watch the demo](https://img.youtube.com/vi/jeI-_-0J2tU/maxresdefault.jpg)](https://youtu.be/jeI-_-0J2tU)

*Click the preview to watch the 2.5 minute demo.*

## Why
Built as an assignment for the EAG V4 course (The School of AI), motivated by a Watch Later backlog of 1,200+ videos that YouTube gives no good way to search, sort or clean up.

## Highlights
| | |
|---|---|
| **Player toolbar** | Speed, loop, A-B repeat, screenshot, volume boost to 300%, picture-in-picture |
| **Transcripts** | One-click panel, plus download as TXT or SRT |
| **Auto mini player** | Keep watching while you read the comments |
| **Watch Later manager** | Search, sort, filter and bulk-remove your whole list |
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

### Settings popup
Everything is toggleable from the tabbed popup.

| Watch Later | Player | Feed |
|---|---|---|
| ![Watch Later tab](docs/screenshots/popup-watch-later.png) | ![Player tab](docs/screenshots/popup-player.png) | ![Feed tab](docs/screenshots/popup-feed.png) |

## Install (load unpacked)
1. Clone or download this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder that directly contains `manifest.json`.
4. Open youtube.com while signed in. Click the extension icon for settings.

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
