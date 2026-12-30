import streamDeck from "@elgato/streamdeck";

import { keys, RecentAppKey } from "./actions.ts";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new RecentAppKey());
keys.start();

streamDeck.connect();
