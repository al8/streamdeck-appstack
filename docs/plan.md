# App Stack plan

The whole plan for the plugin. It is updated as stages finish and decisions change. Details of the helper program are in [helper-plan.md](helper-plan.md).

Last updated: 2026-12-30

## Where we are

| Stage | What | Status |
|---|---|---|
| a | Swift helper on its own | Done |
| b | One key that shows the previous app and switches to it | Done |
| c | Several slots with true stack ordering | Done |
| d | Settings, ignored apps, saved history | Done |
| e | README and packaged plugin | In progress |

**Next:** try the packaged plugin on another Mac, then settle which helper to ship.

## Goal

A Stream Deck plugin for macOS that shows the most recently used apps on keys, with their real icons, updating live like a stack of cards. It starts with 4 keys on the Stream Deck Neo and 5 on the 15-key Stream Deck.

- Name: App Stack
- Plugin ID: `io.github.al8.appstack`. It must not change after release.
- Needs macOS 14 and Stream Deck 7.1 or later.

## Behavior

One action, "Recent App", goes on any number of keys, in any position. Each device can have a different number.

- Switching to an app moves it to the top of the list, without duplicates.
- Pressing a key brings its app forward, or relaunches it if it has quit. If that fails, the key shows an alert.
- Running apps that haven't been used yet fill the keys after the ones that have.
- An empty slot shows a faint outline of an app. Each one after the first is fainter, as if the stack runs out.
- Background apps, menu bar only apps and Stream Deck itself never show.
- Icons shift on every switch, like a stack of cards.
- While an ignored app is active, slot 1 is the last real app used.

### Settings for all keys

| Setting | Default | Other choice |
|---|---|---|
| Active app | **Show:** slot 1 is the app you're in and slot 2 goes back | **Hide:** slot 1 goes back to the previous app |
| Quit apps | **Keep as launchers:** gray, in the place they had | **Remove** |
| Show app names | **Off** | On |
| Ignored apps | None | Any app, picked from the recent ones |

With "Keep as launchers":
- An app that quits keeps its place, so the active app ends up just below the app that becomes active. It moves down as other apps are used.
- Its key says "Hold to hide" in small gray text above the icon, so that people know they can. Large text over the icon was tried and made the icons hard to tell apart.
- Tapping its key relaunches it. Its icon turns to full color right away, and back to gray with an alert if it can't open.
- Holding its key brightens the text to white. At 2 seconds it becomes a large green "Let go to hide" over the icon, near the top where a finger covers it least, and letting go then sends the app to the bottom of the stack. Letting go earlier relaunches it.

The timing is `STEPS_MS` in `src/actions.ts`. It could become a setting.

### Settings for each key

- Slot number. A new key takes the lowest unused number on its device.

Try all of this in the [simulator](mockups/simulator.html), which runs the real list logic.

## How it is built

```
Stream Deck app <-> plugin.js <-> helper <-> macOS
             WebSocket      pipes
```

| Part | File | Job |
|---|---|---|
| List logic | `src/app-list.ts` | Order, slots and all the rules above. No Stream Deck code |
| Helper runner | `src/helper.ts` | Starts the helper, restarts it if it stops, switches to the backup if it can't run, exchanges messages |
| Keys | `src/actions.ts` | Draws keys and handles presses |
| Helper | `helper/main.swift` | Reports app switches, exports icons, opens apps |
| History | `src/history.ts` | Loads and saves the history file |
| Settings page | `io.github.al8.appstack.sdPlugin/ui/` | Settings for one key and for all keys |
| Backup helper | `helper/osascript.js` | The same job as a script. Takes over if the Swift helper can't run |

**Saved history** goes in `~/Library/Application Support/io.github.al8.appstack/history.json`: app IDs and names in recent order. It is separate from Stream Deck's settings so that the settings page can't overwrite it with an old copy. It is replaced in one step, so a crash can't leave half a file.

## Stages

### a) Helper: done

- [x] Reports launches, switches and quits; opens apps; exports icons
- [x] 20 of 20 switches worked without Accessibility access
- [x] `osascript` version saved, and it passes the same checks

### b) One key: done

- [x] Plugin with one "Recent App" action
- [x] Restarts its helper after a crash
- [x] Tested against a stand-in for Stream Deck, on Stream Deck's own Node 24
- [x] Linked to the real Stream Deck app
- [x] Loaded by Stream Deck (8.0.1). It did not notice the new link until it was restarted
- [x] Real key presses switch back and forth between two apps
- [x] No macOS permission prompt appears

### c) Several slots: done

- [x] Slot numbers, with new keys taking the lowest unused one on show on that device
- [x] 4 keys on the Neo and 5 on the 15-key Stream Deck, updating together
- [x] Icons look right on real keys

### d) Settings and history: done

- [x] Settings page, ignored apps, quit apps kept as launchers
- [x] Saved history, restored after a restart
- [x] Changing pages and profiles

Changed after trying it:

- [x] "Active app" replaces "Open app", and shows by default
- [x] App names are one setting for all keys
- [x] Running apps fill the keys before they're used
- [x] Quit apps are darker
- [x] Narrower slot menu
- [x] Empty keys show a fading outline, chosen from [six ideas](mockups/empty-keys.html)
- [x] Quit apps keep their place, "Hold to hide" sends them to the bottom, and a tap shows them in color at once

A key added before names existed never shows them. Deleting it and adding it again fixes that. This only affects keys made with early builds.

### e) Release

- [x] README
- [x] Packaged `.streamDeckPlugin` file: `npm run pack` puts it in `dist/`
- [x] The helper can still run after packing. Elgato's tool drops its permission to run, so the plugin restores it at every start
- [x] The packed file installs and works on this Mac, with no warning (2026-12-30)
- [x] MIT license
- [x] A picture of the keys in the README
- [x] Automatic fallback to `osascript`
- [x] Public GitHub repo, with a release
- [x] A copy with the "downloaded" mark installs and runs on this Mac
- [ ] Downloaded from the internet and installed on a Mac that has never run it
- [ ] Decide how to ship the helper (below)

## Decide later

**Which helper to ship.** Decide in stage e, once we know whether macOS blocks the Swift helper on other Macs.

Known so far, from 2026-12-30: Stream Deck 8.0.1 doesn't pass macOS's "downloaded" mark on to the files it installs. A copy with the mark installed and ran with no warning, and its helper had no mark, although macOS's own check (`spctl`) rejects the helper as unsigned. So shipping Swift without the $99 account looks possible. What remains is one try on a Mac that has never run it. A later Stream Deck or macOS could change this.

- Not blocked: ship Swift.
- Blocked, and worth paying for: sign and notarize Swift with an Apple Developer account ($99 a year in the US).
- Blocked, and sharing for free: ship `osascript` only.

**Automatic fallback** is built: if a helper stops before it says it's ready, or takes over 10 seconds, the plugin starts the other one. The choice isn't saved, so Swift gets another chance at each start. If macOS shows a warning before the plugin can switch over, shipping only `osascript` is still better.

## Decided against

- **Fixed positions**, where icons stay put instead of shifting. Built, tried, then removed on 2026-12-30: not wanted, and one more thing to explain.
- **"Hold to hide" only while pressing**, at once or fading in. Tried and replaced on 2026-12-30: nobody would know to hold.
- **Quit apps after all running ones.** Built, tried, then replaced on 2026-12-30: they now keep their place.

## Still unproven

- Whether Elgato has signing rules for plugins that include a program (ask before submitting)
- The Swift helper's own fallback to `open -b`. The command works, but that path has never been needed
- Intel Macs. We have none to test on

## Working rules

- To load a new build: `npm run build`, then `npx streamdeck restart io.github.al8.appstack`. Stream Deck ignores the restart unless developer mode is on (`npx streamdeck dev`, and `--disable` to turn it off).
- To install the packed file, first run `npx streamdeck unlink io.github.al8.appstack`. Otherwise Stream Deck might replace files in this repo through the link.
- Commit, push and link the plugin only when asked.
- Mockups stay in the repo. Ask before hosting anything.
- Change the mockup before changing the interface.
- Stop after each stage so it can be tested.
