import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
// @ts-ignore: no types needed for a test
import { WebSocketServer } from "ws";

const bundle = fileURLToPath(new URL("../io.github.al8.appstack.sdPlugin/bin/plugin.js", import.meta.url));

/** Stands in for the helper, so that the test switches no real apps. Its icons are just the app's ID.
 * It starts as a shell script because Stream Deck's own Node has a space in its path, which "#!" can't take. */
const fakeHelper = (pidFile: string) => `#!/bin/sh
":" //; exec "\${APPSTACK_TEST_NODE}" "$0"
require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
const send = (m) => console.log(JSON.stringify(m));
const app = (id) => ({ id, name: id });
send({ event: "ready", running: ["Mail", "Safari", "Notes"].map(app), front: "Mail" });
send({ event: "activated", ...app("Safari") });
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
	const { open, icon } = JSON.parse(line);
	if (icon) send({ event: "icon", id: icon, ok: true, png: icon, closed: ["dim-", "hold1-", "hold2-", "hold3-", "green-"].map((look) => look + icon) });
	if (open) require("node:fs").appendFileSync(${JSON.stringify(`${pidFile}.opened`)}, open + " ");
	if (open === "Broken") return setTimeout(send, 100, { event: "opened", id: open, ok: false, method: "open" });
	if (open === "Notes") return send({ event: "opened", id: open, ok: false, method: "open" });
	if (open) send({ event: "activated", ...app(open) });
	if (open) send({ event: "opened", id: open, ok: true, method: "workspace" });
	if (open === "Mail") {
		send({ event: "activated", ...app("Notes") });
		send({ event: "activated", ...app("com.elgato.StreamDeck") });
	}
}).on("close", () => process.exit());
`;

test("the built plugin shows recent apps in slots, switches to them, follows its settings, and remembers them", { skip: !existsSync(bundle) && "run npm run build first", timeout: 30_000 }, async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "appstack-"));
	const helper = join(dir, "helper.cjs");
	const pidFile = join(dir, "pid");
	const history = join(dir, "history.json");
	let globalSettings: object = { activeApp: "hide" };
	writeFileSync(helper, fakeHelper(pidFile), { mode: 0o644 }); // As it is after installing a packed plugin.

	const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	const received: any[] = [];
	let socket: any;
	let wake = () => {};
	/** Waits for a message, and drops the ones before it. */
	const next = async (match: (m: any) => boolean): Promise<any> => {
		for (;;) {
			const i = received.findIndex(match);
			if (i >= 0) return received.splice(0, i + 1).at(-1);
			await new Promise<void>((r, reject) => {
				wake = r;
				t.signal.addEventListener("abort", () => reject(new Error(`timed out. Images: ${JSON.stringify([...images])}`)), { once: true });
			});
		}
	};
	server.on("connection", (s: any) => {
		socket = s;
		s.on("message", (raw: Buffer) => {
			const m = JSON.parse(raw.toString());
			if (m.event === "getGlobalSettings") s.send(JSON.stringify({ event: "didReceiveGlobalSettings", id: m.id, payload: { settings: globalSettings } }));
			received.push(m);
			wake();
		});
	});
	await new Promise((r) => server.once("listening", r));

	const uuid = "io.github.al8.appstack";
	const info = {
		application: { font: "Arial", language: "en", platform: "mac", platformVersion: "15", version: "8.0.0" },
		plugin: { uuid, version: "0.1.0.0" },
		devicePixelRatio: 2,
		colors: {},
		devices: [
			{ id: "neo", name: "Neo", size: { columns: 4, rows: 2 }, type: 9 },
			{ id: "deck", name: "Deck", size: { columns: 5, rows: 3 }, type: 0 },
		],
	};
	const start = () => spawn(
		process.execPath,
		[bundle, "-port", String((server.address() as AddressInfo).port), "-pluginUUID", uuid, "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)],
		{ cwd: join(bundle, "../.."), env: { ...process.env, APPSTACK_HELPER: helper, APPSTACK_HISTORY: history, APPSTACK_TEST_NODE: process.execPath }, signal: t.signal, stdio: ["ignore", "inherit", "inherit"] },
	);
	let plugin = start();
	plugin.on("error", () => {}); // The signal stops it if the test times out.
	const send = (event: string, context = "A", settings = {}, device = "neo") =>
		socket.send(
			JSON.stringify({
				event,
				action: `${uuid}.recent-app`,
				context,
				device,
				payload: { controller: "Keypad", coordinates: { column: 0, row: 0 }, isInMultiAction: false, resources: {}, settings },
			}),
		);
	/** The latest image and slot sent to each key. */
	const images = new Map<string, string>();
	const slots = new Map<string, number>();
	const titles = new Map<string, string>();
	const until = async (done: () => boolean) => {
		while (!done()) {
			const m = await next(() => true);
			if (m.event === "setImage") images.set(m.context, m.payload.image);
			if (m.event === "setTitle") titles.set(m.context, m.payload.title);
			if (m.event === "setSettings") slots.set(m.context, m.payload.slot);
		}
	};
	const shows = (apps: Record<string, string>) =>
		until(() => Object.entries(apps).every(([key, app]) => (app ? images.get(key) === `data:image/png;base64,${app}` : images.get(key)?.startsWith("data:image/svg+xml,"))));

	try {
		await next((m) => m.event === "registerPlugin" && m.uuid === uuid);
		send("willAppear", "A");
		send("willAppear", "B");
		send("willAppear", "C", { slot: 2 }, "deck");
		send("willAppear", "D", {}, "deck");
		await until(() => slots.size === 3);
		assert.deepEqual(Object.fromEntries(slots), { A: 1, B: 2, D: 1 });
		// Notes is running but hasn't been used yet, so it comes last.
		await shows({ A: "Mail", B: "Notes", C: "Notes", D: "Mail" });

		// A key added between others takes the free slot.
		send("willDisappear", "A");
		send("willAppear", "E");
		await until(() => slots.has("E"));
		assert.equal(slots.get("E"), 1);
		send("willDisappear", "E");
		send("willAppear", "A", { slot: 1 });

		// Mail comes forward, then Notes, then Stream Deck itself, which is ignored: the last real app is Notes.
		send("keyDown");
		await shows({ A: "Notes", B: "Mail", C: "Mail", D: "Notes" });

		// This one can't come forward.
		send("keyDown");
		await next((m) => m.event === "showAlert" && m.context === "A");

		// Slot 2 opens its own app.
		send("keyDown", "C", { slot: 2 }, "deck");
		const opened = () => readFileSync(`${pidFile}.opened`, "utf8");
		while (opened().trim().split(" ").length < 3) await new Promise((r) => setTimeout(r, 20));
		assert.equal(opened(), "Mail Notes Mail ");

		// A new helper starts with Safari in front, so the previous app is Mail.
		const pid = readFileSync(pidFile, "utf8");
		process.kill(Number(pid), "SIGKILL");
		await shows({ A: "Mail", B: "Notes", C: "Notes", D: "Mail" });
		assert.notEqual(readFileSync(pidFile, "utf8"), pid);

				// The settings page asks for apps, then ignores one. Its keys close up.
		send("propertyInspectorDidAppear", "A");
		socket.send(JSON.stringify({ event: "sendToPlugin", action: `${uuid}.recent-app`, context: "A", payload: { event: "getApps" } }));
		const { payload } = await next((m) => m.event === "sendToPropertyInspector");
		assert.deepEqual(payload.apps.map((a: any) => a.id), ["Safari", "Mail", "Notes"]);
		const choose = (settings: object) => {
			globalSettings = settings;
			socket.send(JSON.stringify({ event: "didReceiveGlobalSettings", payload: { settings } }));
		};
		choose({ activeApp: "hide", excluded: ["Mail"] });
		await shows({ A: "Notes", B: "" });
		choose({ names: true });
		await shows({ A: "Safari", B: "Mail" });
		await until(() => titles.get("A") === "Safari" && titles.get("B") === "Mail");
		send("didReceiveSettings", "B", { slot: 3 });
		await shows({ B: "Notes" });

		plugin.kill();
		await new Promise((r) => plugin.once("exit", r));
		received.length = 0;
		// Only the history knows about Music, which isn't running.
		const saved = JSON.parse(readFileSync(history, "utf8"));
		assert.deepEqual(saved.recent.map((a: any) => a.id), ["Safari", "Mail", "com.elgato.StreamDeck", "Notes"]);
		saved.recent.unshift({ id: "Music", name: "Music" }, { id: "Broken", name: "Broken" });
		writeFileSync(history, JSON.stringify(saved));
		globalSettings = { quitApps: "keep" };
		images.clear();
		plugin = start();
		plugin.on("error", () => {});
		await next((m) => m.event === "registerPlugin");
		send("willAppear", "A", { slot: 1 });
		send("willAppear", "B", { slot: 3 });
		send("willAppear", "C", { slot: 5 });
		send("willAppear", "D", { slot: 6 });
		await shows({ A: "Safari", B: "dim-Music", C: "Notes", D: "" });

		// One that won't open is in color while it tries, then gray again with an alert.
		send("willAppear", "E", { slot: 4 });
		await shows({ E: "dim-Broken" });
		send("keyDown", "E", { slot: 4 });
		send("keyUp", "E", { slot: 4 });
		await shows({ E: "Broken" });
		await shows({ E: "dim-Broken" });
		await next((m) => m.event === "showAlert" && m.context === "E");
		send("willDisappear", "E");

		// Holding it goes through each step, and letting go at the last sinks it without opening it.
		const count = opened();
		send("keyDown", "B", { slot: 3 });
		for (const look of ["hold1", "hold2", "hold3", "green"]) await shows({ B: `${look}-Music` });
		send("keyUp", "B", { slot: 3 });
		await shows({ B: "dim-Broken", C: "dim-Music" });
		await new Promise((r) => setTimeout(r, 100));
		assert.equal(opened(), count);

		// A tap opens it, with no step on the way.
		send("keyDown", "C", { slot: 5 });
		await new Promise((r) => setTimeout(r, 100));
		assert.match(images.get("C")!, /,dim-Music$/);
		send("keyUp", "C", { slot: 5 });
		await shows({ A: "Music", B: "Mail", C: "Notes" });
	} finally {
		plugin.kill();
		server.close();
		socket?.terminate();
		rmSync(dir, { recursive: true });
	}
});
