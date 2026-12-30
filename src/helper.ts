import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { chmodSync } from "node:fs";
import { basename } from "node:path";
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
const READY_MS = 10_000;

/**
 * Runs a helper program, and starts it again if it stops. It exits by itself when this process does.
 * If one never gets ready, as when macOS blocks it, the next in `paths` takes over.
 */
export class Helper {
	readonly #paths: string[];
	readonly #onEvent: (event: HelperEvent) => void;
	readonly #warn: (text: string) => void;
	readonly #readyMs: number;
	#child: ChildProcessWithoutNullStreams | undefined;
	#ready = false;
	#restartMs = FIRST_RESTART_MS;
	#opening: { id: string; done: (ok: boolean) => void }[] = [];

	constructor(paths: string[], onEvent: (event: HelperEvent) => void, warn: (text: string) => void, readyMs = READY_MS) {
		this.#paths = [...paths];
		this.#readyMs = readyMs;
		this.#onEvent = onEvent;
		this.#warn = warn;
	}

	start(): void {
		const path = this.#paths[0]!;
		this.#ready = false;
		try {
			chmodSync(path, 0o755); // "streamdeck pack" drops the permission to run it.
		} catch {} // If that matters, starting it fails too, and that is reported.
		const child = spawn(path);
		const startedAt = Date.now();
		this.#child = child;
		let stopped = false;
		const tooLate = setTimeout(() => this.#ready || child.kill("SIGKILL"), this.#readyMs);
		const onStop = (why: string) => {
			if (stopped) return;
			stopped = true;
			clearTimeout(tooLate);
			if (!this.#ready) this.#paths.push(this.#paths.shift()!);
			this.#child = undefined;
			for (const { done } of this.#opening.splice(0)) done(false);
			if (Date.now() - startedAt > LAST_RESTART_MS) this.#restartMs = FIRST_RESTART_MS;
			this.#warn(`${basename(path)} stopped (${why}). Starting ${basename(this.#paths[0]!)} in ${this.#restartMs / 1000}s.`);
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
		if (message.event === "ready") this.#ready = true;
		if (message.event !== "opened") return this.#onEvent(message);
		const { id, ok, method } = message;
		const i = this.#opening.findIndex((o) => o.id === id);
		if (i >= 0) this.#opening.splice(i, 1)[0]!.done(ok || method === "superseded");
	}
}
