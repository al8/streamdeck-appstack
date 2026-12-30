import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { chmodSync } from "node:fs";
import { createInterface } from "node:readline";

import type { App } from "./app-list.ts";

export type HelperEvent =
	| { event: "ready"; running: App[]; front: string | null }
	| ({ event: "launched" | "activated" } & App)
	| { event: "quit"; id: string }
	| { event: "icon"; id: string; ok: true; png: string; closed: string[] }
	| { event: "icon"; id: string; ok: false };
type Opened = { event: "opened"; id: string; ok: boolean; method: string };

const FIRST_RESTART_MS = 1_000;
const LAST_RESTART_MS = 60_000;

/** Runs the helper program, and starts it again if it stops. It exits by itself when this process does. */
export class Helper {
	readonly #path: string;
	readonly #onEvent: (event: HelperEvent) => void;
	readonly #warn: (text: string) => void;
	#child: ChildProcessWithoutNullStreams | undefined;
	#restartMs = FIRST_RESTART_MS;
	#opening: { id: string; done: (ok: boolean) => void }[] = [];

	constructor(path: string, onEvent: (event: HelperEvent) => void, warn: (text: string) => void) {
		this.#path = path;
		this.#onEvent = onEvent;
		this.#warn = warn;
	}

	start(): void {
		try {
			chmodSync(this.#path, 0o755); // "streamdeck pack" drops the permission to run it.
		} catch {} // If that matters, starting it fails too, and that is reported.
		const child = spawn(this.#path);
		const startedAt = Date.now();
		this.#child = child;
		let stopped = false;
		const onStop = (why: string) => {
			if (stopped) return;
			stopped = true;
			this.#child = undefined;
			for (const { done } of this.#opening.splice(0)) done(false);
			if (Date.now() - startedAt > LAST_RESTART_MS) this.#restartMs = FIRST_RESTART_MS;
			this.#warn(`Helper stopped (${why}). Starting it again in ${this.#restartMs / 1000}s.`);
			setTimeout(() => this.start(), this.#restartMs);
			this.#restartMs = Math.min(this.#restartMs * 2, LAST_RESTART_MS);
		};
		child.on("error", (error) => onStop(error.message));
		child.on("exit", (code, signal) => onStop(signal ?? `exit code ${code}`));
		child.stdin.on("error", () => {}); // It stopped mid-request, which "exit" reports.
		createInterface({ input: child.stderr }).on("line", this.#warn);
		createInterface({ input: child.stdout }).on("line", (line) => this.#receive(line));
	}

	/** Resolves to whether the app came forward, or a newer request replaced this one. */
	open(id: string): Promise<boolean> {
		return new Promise((done) => {
			if (!this.#child) return done(false);
			this.#opening.push({ id, done });
			this.#send({ open: id });
		});
	}

	/** The answer comes as an "icon" event. */
	requestIcon(id: string): void {
		this.#send({ icon: id });
	}

	#send(request: { open: string } | { icon: string }): void {
		this.#child?.stdin.write(`${JSON.stringify(request)}\n`);
	}

	#receive(line: string): void {
		let message: HelperEvent | Opened;
		try {
			message = JSON.parse(line);
		} catch {
			return this.#warn(`Helper sent something unreadable: ${line.slice(0, 200)}`);
		}
		if (message.event !== "opened") return this.#onEvent(message);
		const { id, ok, method } = message;
		const i = this.#opening.findIndex((o) => o.id === id);
		if (i >= 0) this.#opening.splice(i, 1)[0]!.done(ok || method === "superseded");
	}
}
