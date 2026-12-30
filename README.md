# JIWA Local V3 — Hinglish voice assistant for Windows

JIWA is an early-stage Windows accessibility and productivity project for users who prefer English, Hindi or Roman Hinglish. V3 is a local web app with push-to-talk, editable transcription, Hinglish AI replies, local speech, local-first command routing, and one-time approvals for supported desktop actions.

**This is runnable source, not a standalone EXE.** No credentials or personal data are bundled. The browser and Python process run on your Windows PC.

## Project status

This is an early-stage prototype. Public adoption, download statistics, dependent repositories and external contributor counts have not been established. Real Windows hardware and live AI-provider validation are still outstanding. See the test report for the precise scope of automated checks.

## Start in Windows 10/11

1. Extract the whole ZIP into a **new folder**. Stop V2's console/server first.
2. Install Python 3.10+ if needed (https://www.python.org/downloads/windows/). V2 was reported to work with Python 3.15.3; V3 was automatically tested on Python 3.12.16, not 3.15.3. No pip dependencies, administrator permissions, or Node.js are needed to run the app.
3. Double-click **START-JIWA.bat**. Keep its console open. Prefer Chrome or Edge. If the browser doesn't open, go to http://127.0.0.1:8765.
4. Click **Start session**. Try typing `What's the time?` in Smart mode. This uses your PC's local clock, without an API key.
5. To use voice transcription or AI, configure your own OpenAI API key (see below).
6. At the end, click **Stop session**, then Ctrl+C or close the server console to stop hosting.

If needed, from Command Prompt in the extracted folder run `py -3 server.py` or `python server.py`. If port 8765 is busy, close the older server or run `py -3 server.py --port 8766`, then use http://127.0.0.1:8766.

## Voice workflow — boliye, review kariye, phir bhejiye

1. Click **Start recording** once to grant microphone permission in the browser. Click Stop when finished. For later messages, press and hold **Hold to talk**, speak, and release. Keyboard: focus the button and hold Space/Enter; release to stop. The red status means recording. Tap Start/Stop is an accessibility and first-permission alternative.
2. A completed clip is local. Listen to it, then **Review & transcribe clip**. The program opens a consent dialog. Cancel means no upload; **Send to OpenAI** sends only that audio to the transcription endpoint. A valid API key and internet are required.
3. The editable message box receives the transcript. Review spellings, numbers and commands. It **never sends automatically**, never starts AI automatically, and never executes a desktop action from transcription alone.
4. In default **Smart · local first**, the server classifies the edited message locally. A known local command runs locally or shows an approval; other text requires explicit AI consent. If you attach a screenshot, Smart uses AI mode (and requires consent). Select **Local commands** to stay offline or **AI conversation** to explicitly use the provider.
5. If AI is needed, another separate consent dialog describes the current message, up to four recent text exchanges, and whether a screenshot is included. Cancel retains the edited draft.
6. JIWA displays its reply and reads it using a browser voice marked localService when available (prefers Indian English/Hindi according to script). Replay reply and Stop voice are available; if the browser has no local voice, text remains usable. No provider TTS call.
7. If a request is an app launch, search or window action, the exact action appears in the **Confirm desktop action** card. Approve once or Cancel. A transcript, text command, AI suggestion, audio consent and AI consent are **not** desktop approval.

### First-permission trouble / hung permission

If the browser permission prompt hangs, click **Stop / cancel permission**, Stop session, hide the tab, or close it. Then resolve/deny the browser's own permission prompt and check Chrome/Edge site permissions for 127.0.0.1. Restart only when ready.

V3 assigns each recording attempt a separate generation. Releasing the hold button before the permission returns, stopping the session, hiding the tab, pointer cancellation, or restarting invalidates the old request. If getUserMedia later resolves, all tracks of that stale stream are stopped immediately; no recorder is created and the current attempt is not changed. Late recorder events are also ignored. The application cannot force-dismiss the browser's pending permission UI or cancel the browser's underlying permission promise; the guard stops any late returned stream. A true hardware permission test on Windows is still required.

Start recording is helpful on first use, because releasing Hold to talk while the permission prompt is pending intentionally cancels that attempt. No always-listening wake word. Recordings cap at 60 seconds or 7 MB. Switching away from JIWA stops mic and screen, deletes pending audio/still drafts, closes any consent dialog, and best-effort cancels pending requests and action proposals; it does not undo actions already approved and executed or data already sent to the provider.

## Supported English/Hinglish commands

| Speak or type | Behaviour |
|---|---|
| What's the time? / What time is it? / Please tell me the current time. | Actual local Windows clock (no provider and no action approval) |
| Abhi time kya hai? / Kitne baje hain? / समय बताओ | Local clock, Hinglish reply |
| Chrome kholo. / Google Chrome open karo / Chrome ko khol do / क्रोम खोलो | One approved Chrome launch |
| Google par Delhi weather search karo. / Google pe search karo Delhi weather | Exact query preview, one approved Google search in Windows' default browser |
| Delhi weather Google par search karo / Google search Delhi weather | Same exact Google query preview |
| open calculator / Excel kholo / Downloads kholo | Review and approve fixed app/folder launch |
| focus selected window / maximize selected window / minimize selected window / restore selected window | Select a visible window, then review and approve |
| move selected window left / right (write the full command) | Approved move to selected monitor's work area |

Command grammar deliberately recognizes whole, supported phrases; no arbitrary keyboard/mouse control, PowerShell, CMD, processkill, file deletion, messaging or purchases. Complex multi-step commands, portable/custom app paths, other time zones and alarms are not implemented. The smart classifier is a deterministic allowlist, not general natural-language desktop control. For an unrecognized phrase, edit it or ask AI with consent. Google searches use the **default browser**, not necessarily Chrome; to open Chrome, separately request it. Google receives the query only once its search action is approved. Chrome is resolved through its specific Windows App Paths entry or exact conventional installation locations; no filesystem crawl. Actual app-launch behavior on Windows has not been verified in V3.

## Provider settings (optional)

Each recipient uses their own OpenAI API key from https://platform.openai.com/api-keys. API access and billing are separate from ChatGPT Plus. Enter it in the masked field, click Apply settings, and keep it private. No provider request occurs merely by applying settings.

The V2 API adapter is retained: configurable chat/vision and transcription model IDs (defaults: gpt-5.4-mini and gpt-transcribe). AI prompt defaults to short natural Roman Hinglish, honoring a user's explicit language preference. Transcription relies on the provider's language recognition; accuracy and spelling are not guaranteed. Type/edit any command if recognition is poor. Live provider access, model availability, billing and compatibility are unverified for V3.

Optional environment variables: OPENAI_API_KEY, JIWA_CHAT_MODEL, JIWA_TRANSCRIBE_MODEL. Forget key clears the session key; an environment key can reload on next start. No keys are embedded or saved by application code. Stop session clears local key/history/drafts; the provider can still retain/process data per its policies even if chat requests include store=false. API call may already finish after Stop; the local result is invalidated, not remotely "unsent."

## V2 screen and desktop features retained

Share screen opens the browser's picker; only a user-selected window/tab/display is previewed, with no screen audio. Capture still creates one JPEG (up to 1600px long side). Stop sharing can keep the still for preview. Send an AI question with it only after a specific consent dialog. Stop/hide clears the media. Screen content is treated as untrusted; AI may misunderstand and cannot automatically click on it.

Refresh windows lists visible titles locally, and the selected window is checked again for title/handle/process before approval execution. A one-use token expires after 60 seconds. All actions use a narrow fixed allowlist. A provider may suggest **one** command only if "Allow one AI action suggestion" is checked for an AI turn; the suggestion must pass the local allowlist and receive another explicit user approval. Windows can deny focus or resizing; the app reports an attempted operation or error. It cannot undo an already executed action.

## Privacy and hosting limits

- Loopback only (127.0.0.1), same-origin, random per-process token, static allowlist and JSON-only API. No public hosting or LAN access. Not protection against other malicious programs/extensions already running as your Windows user.
- No background recording, listening, global hotkey, scanning files, scheduled actions, or provider calls without consent. Console simply hosts localhost until closed. No persistent audio/image storage, browser localStorage key storage or content logs by app code.
- A browser permission prompt is distinct from transcription consent and AI consent. A request approved and transmitted to the provider cannot be recalled. Server cancellation invalidates late local results and pending actions.
- Windows approval applies only to the exact preview. No auto retry or fallback to shell commands.

## Test results and source

See TEST-RESULTS.txt, WINDOWS-TEST-CHECKLIST.md, and tests/. Run **RUN-TESTS.bat** for Python tests; **RUN-JS-TESTS.bat** for JavaScript tests if Node.js 18+ is installed (Node is test-only). The optional Playwright browser smoke test requires a developer's Node/Playwright and Chromium, and uses simulated audio. Set CHROMIUM_PATH and JIWA_TEST_URL when needed.

Automated verification in our Linux build environment:
- 27 Python tests (local commands including English time, Hinglish Chrome/Google, pure smart routing, localhost HTTP, approval replay/expiry/cancellation, provider consent, stale session and late result).
- 19 JavaScript tests (10 voice controller and 9 actual app-script wiring tests using simulated DOM/media/HTTP/voice, including hung getUserMedia, stop/hide/restart, release, denied consent, editing, separate approvals).
- Syntax checks for Python and browser JS, static element IDs and ZIP integrity.
- Real browser smoke test cannot be run here: installed Chromium wrapper has no browser binary. V3's real Windows Chrome/Edge permissions, actual hardware audio, microphone prompt behavior, Windows API launches, real screen capture, local voice availability, and provider requests have **not** been tested. The verification does not establish Skydive parity, realtime responsiveness, or full Windows automation.

Files: server.py (loopback host/session/consent/approval), desktop.py (local command and Win32 action allowlist), provider.py (optional OpenAI adapter), web/voice.js (recording lifecycle), web/app.js (user workflow), web/index.html and style.css, launchers, tests and guides.

Official API reference for the retained adapter:
- https://developers.openai.com/api/docs/guides/images-vision
- https://developers.openai.com/api/docs/guides/speech-to-text
- https://developers.openai.com/api/docs/models/gpt-5.4-mini
- https://developers.openai.com/api/docs/models/gpt-transcribe

## License

JIWA is licensed under the [MIT License](LICENSE).
