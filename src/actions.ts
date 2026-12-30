import streamDeck, { action, type KeyDownEvent, SingletonAction, type WillAppearEvent, type WillDisappearEvent } from "@elgato/streamdeck";
import { fileURLToPath } from "node:url";

import { activate, arrange, defaults, launch, quit, type Settings, type State, sync } from "./app-list.ts";
import { Helper, type HelperEvent } from "./helper.ts";

const BLANK = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#000000"/></svg>')}`;

const settings: Settings = { ...defaults, excluded: ["com.elgato.StreamDeck"] };

type Icon = { png: string; dimmed: string };
/** What Stream Deck saves for one key. */
type KeySettings = { slot?: number };
type Key = { device: string; slot: number; send: (image: string) => Promise<void>; drawn?: string };

/** Every key on show. They share one list of recent apps and one helper. */
class Keys {
	readonly #keys = new Map<string, Key>();
	/** By app ID. An app without an icon has null, and one we're waiting for "asked". */
	readonly #icons = new Map<string, Icon | "asked" | null>();
	readonly #helper = new Helper(
		process.env.APPSTACK_HELPER ?? fileURLToPath(new URL("./appstack-helper", import.meta.url)),
		(event) => this.#receive(event),
		(text) => streamDeck.logger.warn(text),
	);
	#state: State = { recent: [], running: [], closed: [], front: null };

	start(): void {
		this.#helper.start();
	}

	/** Returns the key's slot: the saved one, or the lowest that no other key on show on its device has. */
	add(id: string, device: string, saved: number | undefined, send: Key["send"]): number {
		this.#keys.delete(id);
		const used = this.#onDevice(device).map((k) => k.slot);
		let slot = saved ?? 1;
		while (saved === undefined && used.includes(slot)) slot++;
		this.#keys.set(id, { device, slot, send });
		this.#draw();
		return slot;
	}

	remove(id: string): void {
		this.#keys.delete(id);
	}

	/** Resolves to false if the app couldn't be brought forward. An empty key does nothing. */
	async press(id: string): Promise<boolean> {
		const key = this.#keys.get(id);
		const app = key && this.#app(key);
		return !app || this.#helper.open(app);
	}

	#onDevice(device: string): Key[] {
		return [...this.#keys.values()].filter((k) => k.device === device);
	}

	#app(key: Key): string | null {
		return arrange([], this.#state, settings, key.slot)[key.slot - 1] ?? null;
	}

	#receive(event: HelperEvent): void {
		switch (event.event) {
			case "ready":
				this.#state = sync(this.#state, event.running, event.front);
				// A helper that stopped never answered these.
				for (const [id, icon] of this.#icons) if (icon === "asked") this.#icons.delete(id);
				break;
			case "activated":
				this.#state = activate(this.#state, { id: event.id, name: event.name });
				break;
			case "launched":
				this.#state = launch(this.#state, event.id);
				break;
			case "quit":
				this.#state = quit(this.#state, event.id);
				break;
			case "icon":
				this.#icons.set(event.id, event.ok ? { png: event.png, dimmed: event.dimmed } : null);
				break;
		}
		this.#draw();
	}

	#draw(): void {
		for (const key of this.#keys.values()) {
			const image = this.#image(this.#app(key));
			if (!image || image === key.drawn) continue;
			key.drawn = image;
			key.send(image).catch((error) => streamDeck.logger.warn("Couldn't draw a key", error));
		}
	}

	/** Undefined while the icon is on its way; its arrival draws the key. */
	#image(app: string | null): string | undefined {
		if (app === null) return BLANK;
		const icon = this.#icons.get(app);
		if (icon === undefined) {
			this.#icons.set(app, "asked");
			this.#helper.requestIcon(app);
		}
		if (icon === undefined || icon === "asked") return undefined;
		if (icon === null) return BLANK;
		return `data:image/png;base64,${this.#state.running.includes(app) ? icon.png : icon.dimmed}`;
	}
}

export const keys = new Keys();

@action({ UUID: "io.github.al8.appstack.recent-app" })
export class RecentAppKey extends SingletonAction<KeySettings> {
	override async onWillAppear({ action, payload }: WillAppearEvent<KeySettings>): Promise<void> {
		if (!action.isKey()) return;
		const { slot: saved } = payload.settings;
		const slot = keys.add(action.id, action.device.id, saved, (image) => action.setImage(image));
		if (slot !== saved) await action.setSettings({ ...payload.settings, slot });
	}

	override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
		keys.remove(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		if (!(await keys.press(ev.action.id))) await ev.action.showAlert();
	}
}
