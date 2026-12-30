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
	if (icon) send({ event: "icon", id: icon, ok: true, png: icon, dimmed: "dim-" + icon });
	if (open === "Notes") return send({ event: "opened", id: open, ok: false, method: "open" });
	if (open) send({ event: "activated", ...app(open) });
	if (open) send({ event: "opened", id: open, ok: true, method: "workspace" });
	if (open === "Mail") {
		send({ event: "activated", ...app("Notes") });
		send({ event: "activated", ...app("com.elgato.StreamDeck") });
	}
}).on("close", () => process.exit());
`;

test("the built plugin shows the previous app, switches to it, and restarts its helper", { skip: !existsSync(bundle) && "run npm run build first", timeout: 20_000 }, async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "appstack-"));
	const helper = join(dir, "helper.cjs");
	const pidFile = join(dir, "pid");
	writeFileSync(helper, fakeHelper(pidFile), { mode: 0o755 });

	const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	const received: any[] = [];
	let socket: any;
	let wake = () => {};
	/** Waits for a message, and drops the ones before it. */
	const next = async (match: (m: any) => boolean): Promise<any> => {
		for (;;) {
			const i = received.findIndex(match);
			if (i >= 0) return received.splice(0, i + 1).at(-1);
			await new Promise<void>((r) => (wake = r));
		}
	};
	server.on("connection", (s: any) => {
		socket = s;
		s.on("message", (raw: Buffer) => {
			received.push(JSON.parse(raw.toString()));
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
		devices: [{ id: "deck", name: "Deck", size: { columns: 5, rows: 3 }, type: 0 }],
	};
	const plugin = spawn(
		process.execPath,
		[bundle, "-port", String((server.address() as AddressInfo).port), "-pluginUUID", uuid, "-registerEvent", "registerPlugin", "-info", JSON.stringify(info)],
		{ cwd: join(bundle, "../.."), env: { ...process.env, APPSTACK_HELPER: helper, APPSTACK_TEST_NODE: process.execPath }, signal: t.signal, stdio: ["ignore", "inherit", "inherit"] },
	);
	plugin.on("error", () => {}); // The signal stops it if the test times out.
	const send = (event: string) =>
		socket.send(
			JSON.stringify({
				event,
				action: `${uuid}.recent-app`,
				context: "A",
				device: "deck",
				payload: { controller: "Keypad", coordinates: { column: 0, row: 0 }, isInMultiAction: false, resources: {}, settings: {} },
			}),
		);
	const shows = (app: string) => next((m) => m.event === "setImage" && m.context === "A" && m.payload.image === `data:image/png;base64,${app}`);

	try {
		await next((m) => m.event === "registerPlugin" && m.uuid === uuid);
		send("willAppear");
		await shows("Mail");

		// Mail comes forward, then Notes, then Stream Deck itself, which is ignored: the last real app is Notes.
		send("keyDown");
		await shows("Notes");

		// This one can't come forward.
		send("keyDown");
		await next((m) => m.event === "showAlert" && m.context === "A");

		// A new helper starts with Safari in front, so the previous app is Mail.
		const pid = readFileSync(pidFile, "utf8");
		process.kill(Number(pid), "SIGKILL");
		await shows("Mail");
		assert.notEqual(readFileSync(pidFile, "utf8"), pid);
	} finally {
		plugin.kill();
		server.close();
		socket?.terminate();
		rmSync(dir, { recursive: true });
	}
});
