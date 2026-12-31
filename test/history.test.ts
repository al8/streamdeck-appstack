import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { defaults, readSettings } from "../src/app-list.ts";
import { History, type Saved } from "../src/history.ts";

const inFolder = (run: (path: string) => void) => {
	const dir = mkdtempSync(join(tmpdir(), "appstack-"));
	try {
		run(join(dir, "new folder", "history.json"));
	} finally {
		rmSync(dir, { recursive: true });
	}
};
const saved: Saved = { recent: [{ id: "a", name: "A" }] };

test("history comes back as it was saved, with nothing else left behind", () =>
	inFolder((path) => {
		assert.deepEqual(new History(path).load(), { recent: [] });
		new History(path).save(saved);
		assert.deepEqual(new History(path).load(), saved);
		assert.deepEqual(readdirSync(join(path, "..")), ["history.json"]);
	}));

test("a damaged history is refused, and odd entries are dropped", () =>
	inFolder((path) => {
		new History(path).save(saved);
		const text = readFileSync(path, "utf8");
		for (const bad of [text.slice(0, 40), "null", text.replace('"version": 1', '"version": 2')]) {
			writeFileSync(path, bad);
			assert.throws(() => new History(path).load());
		}
		writeFileSync(path, JSON.stringify({ version: 1, recent: [{ id: "a", name: "A" }, { id: 4 }, null] }));
		assert.deepEqual(new History(path).load(), saved);
	}));

test("saved settings are read, and anything missing or unknown is the default", () => {
	const all = { activeApp: "hide", quitApps: "remove", names: true, excluded: ["a"] };
	assert.deepEqual(readSettings(all), all);
	for (const odd of [undefined, null, {}, { activeApp: "sideways", names: "yes", excluded: "a" }]) assert.deepEqual(readSettings(odd), defaults);
});

test("the settings page has the same defaults as the plugin", () => {
	const page = readFileSync(new URL("../io.github.al8.appstack.sdPlugin/ui/recent-app.js", import.meta.url), "utf8");
	const text = /^const DEFAULTS = (.*);$/m.exec(page)![1]!;
	assert.deepEqual(new Function(`return ${text}`)(), defaults);
});
