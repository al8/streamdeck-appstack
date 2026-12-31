import assert from "node:assert/strict";
import { test } from "node:test";
import { activate, defaults, launch, quit, type Settings, sink, type State, sync, visible } from "../src/app-list.ts";

const hide: Settings = { ...defaults, activeApp: "hide" };
const keep: Settings = { ...defaults, quitApps: "keep" };
const remove: Settings = { ...defaults, quitApps: "remove" };
const app = (id: string) => ({ id, name: id });
const empty: State = { recent: [], running: [], front: null };
const use = (ids: string, from = empty) => [...ids].reduce((s, id) => activate(s, app(id)), from);
const show = (state: State, settings: Settings) => visible(state, settings).join("");

test("most recent first, with the active app in slot 1 unless it's hidden", () => {
	assert.equal(show(use("ABC"), defaults), "CBA");
	assert.equal(show(use("ABC"), hide), "BA");
});

test("returning to an app moves it without duplicating it", () => {
	assert.equal(show(use("ABCB"), defaults), "BCA");
});

test("opening the previous app repeatedly toggles two apps", () => {
	assert.equal(show(use("ABC"), defaults)[1], "B");
	assert.equal(show(use("ABCB"), defaults)[1], "C");
	assert.equal(show(use("ABCB"), hide)[0], "C");
});

test("excluded apps never show, and slot 1 is the last real app while one is active", () => {
	const excluded = ["X"];
	for (const settings of [{ ...defaults, excluded }, { ...hide, excluded }]) assert.equal(show(use("ABX"), settings), "BA");
	assert.equal(show(use("AXB"), { ...hide, excluded }), "A");
});

test("quit apps leave the list, or keep their place in it", () => {
	const s = quit(use("ABCDE"), "C");
	assert.equal(show(s, remove), "EDBA");
	assert.equal(show(s, keep), "EDCBA");
	assert.equal(show(use("AB", s), keep), "BAEDC");
});

test("quitting the active app leaves it just below the app that becomes active", () => {
	assert.equal(show(use("B", quit(use("ABC"), "C")), keep), "BCA");
});

test("sinking an app moves it to the bottom, until it's used again", () => {
	const s = sink(quit(use("ABCD"), "C"), "C");
	assert.equal(show(s, keep), "DBAC");
	assert.equal(show(use("C", s), keep), "CDBA");
	assert.deepEqual(sink(s, "unknown"), s);
});

test("an app that starts in the background goes to the end, or keeps its place if used before", () => {
	assert.equal(show(launch(use("AB"), app("N")), defaults), "BAN");
	const s = launch(quit(use("ABCD"), "B"), app("B"));
	assert.deepEqual([show(s, defaults), s.front], ["DCBA", "D"]);
});

test("running apps fill the list before they're used, after the ones in the history", () => {
	assert.equal(show(sync(empty, [app("A"), app("B"), app("C")], "B"), defaults), "BAC");
	const s = sync(quit(use("ABCD"), "B"), [app("N"), app("B"), app("C"), app("E")], "E");
	assert.equal(show(s, remove), "ECBN");
	assert.equal(show(s, keep), "EDCBAN");
	assert.equal(sync(s, [app("B")], null).front, null);
});
