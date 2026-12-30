import streamDeck from "@elgato/streamdeck";

import { keys, RecentAppKey } from "./actions.ts";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new RecentAppKey());
streamDeck.settings.onDidReceiveGlobalSettings((ev) => keys.setSettings(ev.settings));
keys.start();

await streamDeck.connect();
keys.setSettings(await streamDeck.settings.getGlobalSettings());
