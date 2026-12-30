# Helper plan

Part of the [whole plan](plan.md).

Status: stage a built and tested on 2026-12-30 (macOS 27.3, Apple silicon). Not yet run from Stream Deck.

## What it is

A small Swift command line program, `appstack-helper`, that ships inside the plugin. It tells the plugin what is happening on the Mac and opens apps when asked.

It has no window, menu bar icon, Dock icon or preferences. You never start it yourself. All settings live in the Stream Deck app.

It is needed because the plugin runs on Node.js, which cannot listen for macOS app switches or read app icons directly.

## Who does what

| Helper (Swift) | Plugin (TypeScript) |
|---|---|
| Reports app switches, launches and quits | Keeps the recent list and quit order |
| Skips background and menu bar only apps | Applies ordering, ignored apps and other settings |
| Exports icons, normal and dimmed | Caches icons in memory and draws the keys |
| Opens an app and checks that it came forward | Handles key presses |
| Stores nothing | Saves `history.json` |

The helper has no list logic. That stays in `src/app-list.ts`, where it is unit tested.

## Lifecycle

1. The plugin starts the helper as a child process.
2. The helper sends one `ready` message with the running apps and the frontmost app.
3. It then sends a message for each change.
4. If the helper crashes, the plugin restarts it, waiting longer after each repeated failure. The new `ready` message brings the plugin back in sync.
5. When the plugin exits or crashes, the helper's input closes and the helper exits. No helper should be left running.

## Messages

One JSON object per line. Events and replies go to stdout, requests come in on stdin, and diagnostics go to stderr.

Helper to plugin:

```json
{"event":"ready","running":[{"id":"com.apple.Safari","name":"Safari"}],"front":"com.apple.Safari"}
{"event":"launched","id":"com.apple.mail","name":"Mail"}
{"event":"activated","id":"com.apple.mail","name":"Mail"}
{"event":"quit","id":"com.apple.mail"}
{"event":"icon","id":"com.apple.mail","ok":true,"png":"<base64>","closed":["<base64>","…"]}
{"event":"opened","id":"com.apple.mail","ok":true,"method":"workspace"}
```

Plugin to helper:

```json
{"open":"com.apple.mail"}
{"icon":"com.apple.mail"}
```

`launched` is an addition to the original design. Without it, an app that starts in the background would stay dimmed, or missing, until you switched to it. The list logic needs a small matching function.

## Behavior

**Which apps count.** Only apps that normally appear in the Dock (`activationPolicy == .regular`) and have a bundle ID. This is checked at each event because an app can change its type while running. The plugin, not the helper, ignores Stream Deck and the user's ignored apps.

**Quit.** `quit` is sent only when the last running copy of an app closes. This matters in practice: Bambu Studio had two copies running when we checked.

**Opening an app.**

1. Find the app: the running copy if there is one, otherwise the installed app for that bundle ID.
2. Ask macOS to open it with `NSWorkspace.openApplication`. This one call covers switching and relaunching.
3. Check that the app is now in front.
4. If it is not, try `open -b <bundle id>` once and check again.
5. Reply with `opened`, saying whether it worked and which method did it. If the app is no longer installed, reply with `ok: false`.

**Icons.** 144 x 144 PNG, the size Elgato recommends for images set by a plugin. The helper also makes five gray versions for an app that has quit ("Hold to hide" at rest and getting brighter while held, then "Let go to hide" in green), so the plugin needs no image library.

**Privacy.** The helper reads app names, bundle IDs and icons. It does not read window titles, contents or keystrokes, and it makes no network connections.

## Build

- One source file, `helper/main.swift`, compiled with `swiftc`. The command line tools already installed are enough; Xcode is not needed.
- Output goes to `io.github.al8.appstack.sdPlugin/bin/appstack-helper`.
- Targets macOS 14 or later, the same as AiMeter.
- Built for Apple silicon and Intel. A test build for both worked, with a linker warning on Intel. We have no Intel Mac to test on.

## Stage a results

Run `npm run build:helper`, then `npm run test:helper`. The second one switches between Finder and Safari for a few seconds.

| Check | Result |
|---|---|
| 20 switches in a row, run from VS Code | 20 of 20, never needed the fallback |
| The same as a `launchd` job without Accessibility access | 20 of 20, never needed the fallback |
| Open a quit, hidden or minimized app | Works; hidden and minimized windows come back |
| Two copies of one app | `quit` is sent only when the second closes |
| Unknown app, or input that isn't a request | `ok: false`, or a warning; no crash |
| Input closes, or the parent is killed | Helper exits |
| Icons | 144 x 144, normal and dimmed |

macOS sends `activated` before `launched` when an app starts in front, so a `launched` message must not change the order of the list.

## What we don't know yet

| Question | How we find out |
|---|---|
| Does it work the same when Stream Deck starts it? | Real key presses in stage b |
| Does the `open -b` fallback work when it's needed? | It never ran in these tests, so it is unproven |
| Are the icons sharp and the dimming right on real keys? | Look at both devices in stage c |
| Does the Intel half work? | We have no Intel Mac |

## Sharing it later

On your own Mac, the automatic ad hoc signature from the compiler should be enough. To share the plugin, plan on:

1. A paid Apple Developer account and a Developer ID certificate. None is installed now.
2. Signing the helper with the hardened runtime, then notarizing it with Apple.
3. Testing the packaged plugin on a Mac that has never run it.

Not confirmed: whether Elgato has its own signing rules, since the documentation pages we read do not mention any, and whether macOS blocks an unsigned helper installed through Stream Deck. A notarization ticket cannot be attached to a bare program, so the first run on another Mac may need an internet connection.
