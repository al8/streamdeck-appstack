# App Stack plan

The whole plan for the plugin. It is updated as stages finish and decisions change. Details of the helper program are in [helper-plan.md](helper-plan.md).

Last updated: 2026-12-30

## Where we are

| Stage | What | Status |
|---|---|---|
| a | Swift helper on its own | Done |
| b | One key that shows the previous app and switches to it | Done |
| c | Several slots with true stack ordering | Done |
| d | Settings, fixed positions, ignored apps, saved history | In progress |
| e | README and packaged plugin | Not started |

**Next:** finish stage d and try it on real keys.

## Goal

A Stream Deck plugin for macOS that shows the most recently used apps on keys, with their real icons, updating live like a stack of cards. It starts with 4 keys on the Stream Deck Neo and 5 on the 15-key Stream Deck.

- Name: App Stack
- Plugin ID: `io.github.al8.appstack`. It must not change after release.
- Needs macOS 14 and Stream Deck 7.1 or later.

## Behavior

One action, "Recent App", goes on any number of keys, in any position. Each device can have a different number.

- Switching to an app moves it to the top of the list, without duplicates.
- Pressing a key brings its app forward, or relaunches it if it has quit. If that fails, the key shows an alert.
- An empty slot shows a blank key.
- Background apps, menu bar only apps and Stream Deck itself never show.
- While an ignored app is in front, slot 1 is the last real app used (true stack).

### Settings for all keys

| Setting | Default | Other choice |
|---|---|---|
| Ordering | **True stack:** icons shift on every switch | **Fixed positions:** icons stay put, and a new app replaces the least recently used one |
| Open app | **Leave off:** slot 1 goes back to the previous app | **Show:** slot 1 is the open app and slot 2 goes back |
| Apps that have quit | **Remove** | **Keep as launchers:** dimmed and gray, after all running apps, most recently quit first |
| Ignored apps | None | Any app, picked from the recent ones |

With fixed positions:
- The open app's icon stays where it is, whatever the "Open app" setting.
- With "Leave off", a new app takes a key when you leave it. With "Show", it takes one at once.
- A quit app kept as a launcher dims in place.
- Each device keeps its own layout.

### Settings for each key

- Slot number. A new key takes the lowest unused number on its device.
- Show the app's name. Off by default.

Try all of this in the [simulator](mockups/simulator.html), which runs the real list logic.

## How it is built

```
Stream Deck app <-> plugin.js <-> helper <-> macOS
             WebSocket      pipes
```

| Part | File | Job |
|---|---|---|
| List logic | `src/app-list.ts` | Order, slots and all the rules above. No Stream Deck code |
| Helper runner | `src/helper.ts` | Starts the helper, restarts it if it stops, exchanges messages |
| Keys | `src/actions.ts` | Draws keys and handles presses |
| Helper | `helper/main.swift` | Reports app switches, exports icons, opens apps |
| Backup helper | `helper/osascript.js` | The same job as a script. Not used by the plugin yet |

**Saved history** goes in `~/Library/Application Support/io.github.al8.appstack/history.json`: app IDs and names in recent order, the order apps quit in, and each device's layout. It is separate from Stream Deck's settings so that the settings page can't overwrite it with an old copy. It is replaced in one step, so a crash can't leave half a file.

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

Until stage d, slot numbers can't be changed by hand, and a copied key keeps the slot of the original. History isn't saved yet, so keys start blank and fill up as you use apps.

### d) Settings and history

- [ ] Dimmed icons look right on real keys
- [ ] Changing pages and profiles works
- [ ] Settings page matching the mockup
- [ ] Fixed positions, open app, quit apps, ignored apps, app name
- [ ] Saved history, restored after a restart
- [ ] Fixed positions survive switching to a profile with a different number of keys

### e) Release

- [ ] README
- [ ] Packaged `.streamDeckPlugin` file
- [ ] The helper can still run after packing and installing
- [ ] Downloaded through a browser and installed, ideally on a Mac that has never run it
- [ ] Decide how to ship the helper (below)

## Decide later

**Which helper to ship.** Decide in stage e, once we know whether macOS blocks the Swift helper on other Macs.

- Not blocked: ship Swift.
- Blocked, and worth paying for: sign and notarize Swift with an Apple Developer account ($99 a year in the US).
- Blocked, and sharing for free: ship `osascript` only.

**Automatic fallback** from Swift to `osascript` is postponed. If macOS shows a warning before the plugin can switch over, shipping only `osascript` is better.

## Still unproven

- Whether Elgato has signing rules for plugins that include a program (ask before submitting)
- The Swift helper's own fallback to `open -b`. The command works, but that path has never been needed
- Intel Macs. We have none to test on

## Working rules

- To load a new build: `npm run build`, then `npx streamdeck restart io.github.al8.appstack`. Stream Deck ignores the restart unless developer mode is on (`npx streamdeck dev`, and `--disable` to turn it off).
- Commit, push and link the plugin only when asked.
- Mockups stay in the repo. Ask before hosting anything.
- Change the mockup before changing the interface.
- Stop after each stage so it can be tested.
