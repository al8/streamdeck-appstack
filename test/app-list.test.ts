import assert from "node:assert/strict";
import { test } from "node:test";
import { activate, arrange, launch, quit, sync, type Settings, type Slots, type State } from "../src/app-list.ts";

const stack: Settings = { ordering: "stack", quitApps: "keep", openApp: "hide", excluded: [] };
const fixed: Settings = { ...stack, ordering: "fixed" };
const use = (ids: string, from: State = { recent: [], running: [], closed: [], front: null }) =>
	[...ids].reduce((s, id) => activate(s, { id, name: id }), from);
const show = (slots: Slots) => slots.map((s) => s ?? "-").join("");

test("stack: most recent first, frontmost hidden, empty slots blank", () => {
	assert.equal(show(arrange([], use("ABC"), stack, 4)), "BA--");
});

test("stack: returning to an app moves it without duplicating it", () => {
	const s = use("ABCB");
	assert.equal(show(arrange([], s, stack, 4)), "CA--");
	assert.deepEqual(s.recent.map((a) => a.id), ["B", "C", "A"]);
});

test("stack: pressing slot 1 repeatedly toggles two apps", () => {
	assert.equal(arrange([], use("ABC"), stack, 4)[0], "B");
	assert.equal(arrange([], use("ABCB"), stack, 4)[0], "C");
});

test("excluded apps never show, and slot 1 is the last real app while one is in front", () => {
	const settings = { ...stack, excluded: ["X"] };
	assert.equal(show(arrange([], use("ABX"), settings, 4)), "BA--");
	assert.equal(show(arrange([], use("AXB"), settings, 4)), "A---");
});

test("stack: quit apps move to the end as launchers, or leave the list", () => {
	const s = quit(use("ABCD"), "B");
	assert.equal(show(arrange([], s, stack, 4)), "CAB-");
	assert.equal(show(arrange([], quit(s, "C"), stack, 4)), "ACB-");
	assert.equal(show(arrange([], use("BC", s), stack, 4)), "BDA-");
	assert.equal(show(arrange([], s, { ...stack, quitApps: "remove" }, 4)), "CA--");
});

test("fixed: switching between shown apps moves nothing", () => {
	const before = arrange([], use("ABCDE"), fixed, 4);
	assert.equal(show(before), "DCBA");
	assert.equal(show(arrange(before, use("ABCDEB"), fixed, 4)), "DCBE");
	const settled = arrange(before, use("ABCDEB"), fixed, 4);
	assert.equal(show(arrange(settled, use("ABCDEBCD"), fixed, 4)), "DCBE");
});

test("fixed: a new app joins when you leave it, replacing the least recently used", () => {
	const before: Slots = ["D", "C", "B", "A"];
	const opened = use("ABCDN");
	assert.equal(show(arrange(before, opened, fixed, 4)), "DCBA");
	assert.equal(show(arrange(before, use("C", opened), fixed, 4)), "DCBN");
});

test("fixed: turning it on keeps the current icons where they are", () => {
	const s = use("ABCDE");
	assert.equal(show(arrange(arrange([], s, stack, 4), s, fixed, 4)), "DCBA");
});

test("fixed: a removed app's slot is refilled without moving the others", () => {
	const s = quit(use("ABCDEF"), "D");
	assert.equal(show(arrange(["E", "D", "C", "B"], s, { ...fixed, quitApps: "remove" }, 4)), "EACB");
});

test("fixed: changing the slot count keeps the most recent apps", () => {
	const s = use("ABCDEF");
	assert.equal(show(arrange(["B", "C", "D", "E"], s, fixed, 2)), "ED");
	assert.equal(show(arrange(["E", "D"], s, fixed, 4)), "EDCB");
});

test("open app shown: it takes slot 1 and the previous app is slot 2", () => {
	const settings: Settings = { ...stack, openApp: "show", excluded: ["X"] };
	assert.equal(show(arrange([], use("ABC"), settings, 4)), "CBA-");
	assert.equal(show(arrange([], use("ABCX"), settings, 4)), "CBA-");
});

test("open app shown, fixed: a new app joins at once without moving the others", () => {
	const settings: Settings = { ...fixed, openApp: "show" };
	assert.equal(show(arrange(["D", "C", "B", "A"], use("ABCDN"), settings, 4)), "DCBN");
});

test("no keys on a device gives no slots", () => {
	assert.deepEqual(arrange(["A"], use("AB"), fixed, 0), []);
});

test("stack: a running app takes the key of a quit one when there is no room for both", () => {
	assert.equal(show(arrange([], quit(use("ABCD"), "C"), stack, 2)), "BA");
});

test("fixed: a quit app kept as a launcher stays in its slot", () => {
	const before: Slots = ["D", "C", "B", "A"];
	assert.equal(show(arrange(before, quit(use("ABCDE"), "C"), fixed, 4)), "DCBA");
});

test("stack: the app quit last goes ahead of apps quit earlier, whatever their last use", () => {
	const s = quit(quit(use("ABCDE"), "D"), "A");
	assert.equal(show(arrange([], s, stack, 4)), "CBAD");
	assert.equal(show(arrange([], quit(use("D", s), "D"), stack, 4)), "ECBD");
});

test("stack: apps that quit while the plugin was off go last", () => {
	const s = quit(use("ABCD"), "A");
	assert.equal(show(arrange([], { ...s, running: ["B", "D"] }, stack, 4)), "BAC-");
});

test("an app that starts in the background undims in place, without moving up", () => {
	const s = launch(quit(use("ABCD"), "A"), "A");
	assert.deepEqual([s.running.includes("A"), s.closed, s.front], [true, [], "D"]);
	assert.equal(show(arrange([], s, stack, 4)), "CBA-");
});

test("catching up keeps the history, and puts the app in front at the top", () => {
	const app = (id: string) => ({ id, name: id });
	const s = sync(quit(use("ABCD"), "B"), [app("B"), app("C"), app("E")], "E");
	assert.deepEqual(s.recent.map((a) => a.id), ["E", "D", "C", "B", "A"]);
	assert.equal(show(arrange([], s, stack, 4)), "CBDA");
	assert.equal(sync(s, [app("B")], null).front, null);
});
