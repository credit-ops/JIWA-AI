# JIWA V3 — Windows acceptance checklist (manual, pending)

Use Windows 10/11, Python 3.10+, Chrome or Edge, a non-sensitive screen, and a test API key only if testing AI. Record actual pass/fail, browser/version, Python version, and error text. Nothing here represents a completed Windows test.

| # | Test | Expected outcome |
|--:|---|---|
| 1 | Stop V2, extract V3, double-click START-JIWA.bat | Browser opens on localhost; Start session; mic off. |
| 2 | Type “What's the time?” with Smart selected | Accurate PC local time, no provider consent; compare Windows clock. |
| 3 | Type “What time is it?” and “Abhi time kya hai?” | Both return PC time offline. |
| 4 | Type “Chrome kholo”; Cancel | Exact Open: chrome approval preview; no launch. |
| 5 | Repeat and Approve | Chrome launch attempted only after approval. Confirm visible Chrome; installed path required. |
| 6 | “Google par Delhi weather search karo”; Cancel | Preview query exactly Delhi weather; no search sent. |
| 7 | Repeat and Approve | Google search for Delhi weather opens in default browser. |
| 8 | “Open powershell” | No approval/no launch. |
| 9 | Request Chrome; wait over 60s, then attempt approve | Expired; no action. |
| 10 | Use Start recording; grant permission | Visible Recording red status; no network transfer to provider. |
| 11 | Stop recording | Mic off/Clip ready; preview works; no upload. |
| 12 | Hold to talk after permission; speak and release | One bounded clip. No background recording. |
| 13 | Focus hold button; hold Space/Enter, release | Same hold/release behavior. |
| 14 | Deny microphone permission | Error, mic Off. Typed input still works. |
| 15 | Leave permission prompt open, click Stop/cancel permission (if browser permits) | Mic status Off; granting old prompt later must not start recording. |
| 16 | Reproduce V2: permission pending, stop session, restart; resolve old prompt | Old stream stopped; no recording automatically. Deliberate new Start or hold required. |
| 17 | Begin a new recording, then old permission resolves | Old stream stopped; current recording unaffected. Browser may serialize permission prompts; record actual behavior. |
| 18 | Hold/release before permission granted | Cancelled; late returned tracks stopped. |
| 19 | Hide tab during permission prompt, return, then grant old prompt | No recording starts from stale permission. |
| 20 | Hide tab during recording or finalizing | Mic stops; no clip retained. |
| 21 | Click Transcribe, then Cancel | No upload; preview stays. |
| 22 | Transcribe with test key and consent | Editable transcript; nothing executed. |
| 23 | Say “Chrome kholo”, edit transcript before send | Edited text only is routed; desktop approval separately required. |
| 24 | Say “Google par Delhi weather search karo” | After transcription approval and edit, exact query preview; search needs separate approval. |
| 25 | In Smart, ask a conversational question; cancel AI consent | No AI request, draft retained. |
| 26 | Repeat, explicitly consent | Hinglish text reply; local voice if available. |
| 27 | Replay then Stop voice | Only local playback, stops on request. |
| 28 | Start recording while voice speaking | Previous speech stops; no automatic listening afterwards. |
| 29 | Hide tab while AI or audio consent dialog open | Dialog cancelled; no transfer unless already submitted. |
| 30 | Stop session while provider already processing; restart | Old answer/transcript not inserted into new session; sent provider request may still finish. |
| 31 | Screen share harmless test window, capture and stop sharing | Still preview remains until discarded/sent. |
| 32 | AI question + screenshot, cancel then consent | No upload on cancel; one approved snapshot on consent. |
| 33 | Refresh windows; select Notepad; maximize/restore/move/minimize | Each operation requires approval. Check actual effect; Windows may refuse. |
| 34 | Enable one AI action suggestion and request Chrome | Permitted recommendation may generate a preview only; cancel; no launch. |
| 35 | Stop session during media/capture and close console | UI inactive; local server stops responding. |

Use non-sensitive test media. Never paste your API key into a transcript. Google search approval may send the approved query through your browser; opening Chrome alone opens the installed app without a JIWA provider call.

### Automated verification

RUN-TESTS.bat runs Python tests (safe mocks, no real desktop actions or provider charges; non-Windows guard is skipped on Windows). RUN-JS-TESTS.bat runs JavaScript tests if Node is installed. These simulate media and UI wiring; they do not replace the manual tests above.
