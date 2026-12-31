# App Stack

A Stream Deck plugin for macOS that puts your most recently used apps on keys,
with their real icons. The keys update as you switch apps, like a stack of
cards: the newest is on top, and the rest move down.

Press a key to bring its app forward.

![A 15-key Stream Deck with ten recent apps and their names in the top two rows. Google Chrome has quit, so its icon is gray, with a small "Hold to hide" above it. The bottom row has keys from other plugins](docs/images/keys.jpg)

App Stack is a personal project. It isn't affiliated with or endorsed by
Elgato or Apple.

## What you need

- macOS 14 or later. It has only been tried on Apple silicon; it is built for
  Intel too, but that is untested.
- Stream Deck 7.1 or later.

## Install

Download the `.streamDeckPlugin` file from the latest
[release](https://github.com/al8/streamdeck-appstack/releases/latest),
double-click it, and approve the install in Stream Deck. macOS shouldn't ask
for any permissions.

App Stack isn't signed with a paid Apple Developer account. It installed
without a warning on the Mac it was made on, but it hasn't been tried on others
yet. If macOS blocks it, please
[open an issue](https://github.com/al8/streamdeck-appstack/issues), or build it
yourself.

### Build it yourself

You need Node.js 22.18 or later, and Swift, which comes with Xcode or
`xcode-select --install`.

```sh
git clone https://github.com/al8/streamdeck-appstack.git
cd streamdeck-appstack
npm ci
npm run pack
open dist/io.github.al8.appstack.streamDeckPlugin
```

## Set up the keys

Drag **Recent App** from **App Stack** in Stream Deck's list of actions onto as
many keys as you like. Each new key takes the next slot: slot 1 is the most
recent app, slot 2 the one before it, and so on. You can change a key's slot in
its settings. Each Stream Deck can have a different number of keys.

Apps that are open but not used yet fill the keys after the ones you have
used. A key with nothing to show has a faint outline.

These settings apply to every key:

| Setting | What it does |
| --- | --- |
| Active app | **Show** puts the app you're in on slot 1. **Hide** leaves it out, so slot 1 goes back to the previous app |
| Quit apps | **Keep as launchers** leaves an app on its key in gray when it quits. **Remove** takes it off the keys |
| Show app names | Adds the name under each icon |
| Ignore | Apps that never show. Stream Deck itself and apps without a Dock icon never do |

With **Keep as launchers**, tap a gray key to reopen its app. To move the app
to the bottom of the stack instead, hold the key until it says "Let go to hide"
in green, about 2 seconds, and let go.

## If something is wrong

| Problem | Try |
| --- | --- |
| The keys show nothing | Quit Stream Deck and open it again |
| A key shows a yellow alert when pressed | macOS couldn't open that app. It may have been moved or deleted |

## Privacy

App Stack notices which apps open, quit and come forward. It doesn't see
windows, documents or what you type, and it sends nothing over the internet.

It saves the names and IDs of recent apps on your Mac, in
`~/Library/Application Support/io.github.al8.appstack/history.json`, so the
order survives a restart.

## Remove

Uninstall App Stack in Stream Deck's settings, then delete the
`io.github.al8.appstack` folder in `~/Library/Application Support`.

## Work on it

| Command | What it does |
| --- | --- |
| `npm run build:helper` | Builds the Swift helper, which talks to macOS. Do this first |
| `npm run check` | Checks types, builds the plugin and runs the tests |
| `npm run test:helper` | Tests the helper. It switches between Finder and Safari for a few seconds |
| `npm run link` | Makes Stream Deck run the plugin from this folder |
| `npm run mockup` | Rebuilds the [simulator](docs/mockups/simulator.html), which you can open in a browser |

Before installing a packed copy, undo the link with
`npx streamdeck unlink io.github.al8.appstack`.

[docs/plan.md](docs/plan.md) has the design and the decisions behind it.

## License

[MIT](LICENSE)
