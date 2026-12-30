import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import type { App, State } from "./app-list.ts";

export const DEFAULT_PATH = join(homedir(), "Library/Application Support/io.github.al8.appstack/history.json");

/** What is remembered between runs. */
export type Saved = Pick<State, "recent">;

const isApp = (value: any): value is App => typeof value?.id === "string" && typeof value.name === "string";

/** Keeps the history in a file, apart from Stream Deck's settings, which the settings page rewrites. */
export class History {
	readonly #path: string;
	#written = "";

	constructor(path: string) {
		this.#path = path;
	}

	/** A missing file is an empty history. Throws if the file can't be read or understood. */
	load(): Saved {
		let text: string;
		try {
			text = readFileSync(this.#path, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return { recent: [] };
			throw error;
		}
		const data = JSON.parse(text);
		if (data?.version !== 1 || !Array.isArray(data.recent)) throw new Error("not a version 1 history");
		return { recent: data.recent.filter(isApp) };
	}

	/** Replaces the file in one step, so that a crash can't leave half of it. */
	save({ recent }: Saved): void {
		const text = `${JSON.stringify({ version: 1, recent }, null, 2)}\n`;
		if (text === this.#written) return;
		mkdirSync(dirname(this.#path), { recursive: true });
		writeFileSync(`${this.#path}.tmp`, text);
		renameSync(`${this.#path}.tmp`, this.#path);
		this.#written = text;
	}
}
