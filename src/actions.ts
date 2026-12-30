import streamDeck, { action, type KeyDownEvent, SingletonAction, type WillAppearEvent, type WillDisappearEvent } from "@elgato/streamdeck";
import { fileURLToPath } from "node:url";

import { activate, arrange, defaults, launch, quit, type Settings, type State, sync } from "./app-list.ts";
import { Helper, type HelperEvent } from "./helper.ts";

const BLANK = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#000000"/></svg>')}`;

const settings: Settings = { ...defaults, excluded: ["com.elgato.StreamDeck"] };

type Icon = { png: string; dimmed: string };
type Key = { send: (image: string) => Promise<void>; drawn?: string };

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

	add(id: string, send: Key["send"]): void {
		this.#keys.set(id, { send });
		this.#draw();
	}

	remove(id: string): void {
		this.#keys.delete(id);
	}

	/** Resolves to false if the app couldn't be brought forward. An empty key does nothing. */
	async press(): Promise<boolean> {
		const app = this.#app();
		return app === null || this.#helper.open(app);
	}

	/** The previous app. Every key shows it for now; slots come with stage c. */
	#app(): string | null {
		return arrange([], this.#state, settings, 1)[0] ?? null;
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
		const image = this.#image(this.#app());
		if (!image) return;
		for (const key of this.#keys.values()) {
			if (image === key.drawn) continue;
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
export class RecentAppKey extends SingletonAction {
	override onWillAppear({ action }: WillAppearEvent): void {
		if (action.isKey()) keys.add(action.id, (image) => action.setImage(image));
	}

	override onWillDisappear(ev: WillDisappearEvent): void {
		keys.remove(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		if (!(await keys.press())) await ev.action.showAlert();
	}
}
