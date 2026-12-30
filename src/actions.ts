import streamDeck, {
	action,
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	type KeyUpEvent,
	type SendToPluginEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import { fileURLToPath } from "node:url";

import { activate, launch, quit, readSettings, type Settings, sink, type State, sync, visible } from "./app-list.ts";
import { Helper, type HelperEvent } from "./helper.ts";
import { DEFAULT_PATH, History } from "./history.ts";

const STREAM_DECK = "com.elgato.StreamDeck";
/**
 * When "Hold to hide" gets brighter on the held key of an app that has quit. A tap is over before the first.
 * At the last one it turns green, and letting go hides the app at the bottom instead of opening it.
 */
const STEPS_MS = [500, 1_000, 1_500, 2_000];
/** About what fits across a key. */
const TITLE_LENGTH = 11;

/** In color, and as it looks when the app has quit: at rest, then for each of `STEPS_MS`. */
type Icon = { png: string; closed: string[] };
/** What Stream Deck saves for one key. */
type KeySettings = { slot?: number };
type Target = { setImage(image: string): Promise<void>; setTitle(title: string): Promise<void> };
type Key = {
	device: string;
	slot: number;
	target: Target;
	/** The app on show, which is what a press opens. */
	app: string | null;
	drawnImage?: string;
	drawnTitle?: string;
};

/** The outline on an empty key. Each one after the first is fainter, as if the stack runs out. */
function emptyKey(nth: number): string {
	const gray = Math.max(16, Math.round(80 * 0.65 ** nth)).toString(16);
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#000000"/><rect x="17" y="17" width="110" height="110" rx="25" fill="none" stroke="#${gray.repeat(3)}" stroke-width="4"/></svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const readSlot = ({ slot }: KeySettings) => (Number.isInteger(slot) && slot! > 0 ? slot : undefined);
const shorten = (name: string) => (name.length > TITLE_LENGTH ? `${name.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : name);
const warn = (text: string) => (error: unknown) => streamDeck.logger.warn(text, error);

/** Every key on show. They share one list of recent apps, one history file and one helper. */
class Keys {
	readonly #keys = new Map<string, Key>();
	/** By app ID. An app without an icon has null, and one we're waiting for "asked". */
	readonly #icons = new Map<string, Icon | "asked" | null>();
	/** Keys being pressed whose app has quit. `step` is how many of `STEPS_MS` have passed. */
	readonly #pressed = new Map<string, { app: string; step: number; timer?: NodeJS.Timeout }>();
	/** Apps that have quit and were just tapped, which look as if they run already. */
	readonly #opening = new Set<string>();
	readonly #helper = new Helper(
		process.env.APPSTACK_HELPER
			? [process.env.APPSTACK_HELPER]
			: ["./appstack-helper", "./osascript.js"].map((file) => fileURLToPath(new URL(file, import.meta.url))),
		(event) => this.#receive(event),
		(text) => streamDeck.logger.warn(text),
	);
	readonly #history = new History(process.env.APPSTACK_HISTORY ?? DEFAULT_PATH);
	#state: State = { recent: [], running: [], front: null };
	/** Both are needed before the first draw, or the keys would flash the wrong apps. */
	#settings: Settings | undefined;
	#isSynced = false;

	start(): void {
		try {
			this.#state = { ...this.#state, ...this.#history.load() };
		} catch (error) {
			streamDeck.logger.warn("Starting with an empty history, because the saved one can't be read", error);
		}
		this.#helper.start();
	}

	setSettings(saved: unknown): void {
		const settings = readSettings(saved);
		this.#settings = { ...settings, excluded: [STREAM_DECK, ...settings.excluded] };
		this.#draw();
	}

	/** Returns the key's slot: the saved one, or the lowest that no other key on show on its device has. */
	add(id: string, device: string, settings: KeySettings, target: Target): number {
		this.#keys.delete(id);
		const used = [...this.#keys.values()].filter((k) => k.device === device).map((k) => k.slot);
		const saved = readSlot(settings);
		let slot = saved ?? 1;
		while (saved === undefined && used.includes(slot)) slot++;
		this.#keys.set(id, { device, slot, target, app: null });
		this.#draw();
		return slot;
	}

	update(id: string, settings: KeySettings): void {
		const key = this.#keys.get(id);
		if (!key) return;
		key.slot = readSlot(settings) ?? key.slot;
		this.#draw();
	}

	remove(id: string): void {
		this.#release(id);
		this.#keys.delete(id);
	}

	/** Resolves to false if the app couldn't be brought forward. An empty key does nothing. */
	async press(id: string): Promise<boolean> {
		const app = this.#keys.get(id)?.app;
		if (!app) return true;
		if (this.#state.running.includes(app)) return this.#helper.open(app);
		const reach = (step: number) => {
			const next = STEPS_MS[step];
			const timer = next === undefined ? undefined : setTimeout(reach, next - (STEPS_MS[step - 1] ?? 0), step + 1);
			this.#pressed.set(id, { app, step, timer });
			this.#draw();
		};
		reach(0);
		return true;
	}

	/** Ends a press on an app that has quit: a long one hides it, and a tap opens it. Resolves like `press`. */
	async lift(id: string): Promise<boolean> {
		const pressed = this.#release(id);
		if (!pressed) return true;
		const { app, step } = pressed;
		if (step === STEPS_MS.length) {
			this.#state = sink(this.#state, app);
			this.#draw();
			return true;
		}
		this.#opening.add(app);
		this.#draw();
		const isOpen = await this.#helper.open(app);
		this.#opening.delete(app);
		this.#draw();
		return isOpen;
	}

	#release(id: string) {
		const pressed = this.#pressed.get(id);
		clearTimeout(pressed?.timer);
		this.#pressed.delete(id);
		return pressed;
	}

	/** Tells the settings page, if one is open, which apps it can offer to ignore. */
	async sendApps(): Promise<void> {
		if (!streamDeck.ui.action) return;
		await streamDeck.ui.sendToPropertyInspector({ event: "apps", apps: this.#state.recent.filter((a) => a.id !== STREAM_DECK) });
	}

	#receive(event: HelperEvent): void {
		switch (event.event) {
			case "ready":
				this.#state = sync(this.#state, event.running, event.front);
				this.#isSynced = true;
				// A helper that stopped never answered these.
				for (const [id, icon] of this.#icons) if (icon === "asked") this.#icons.delete(id);
				break;
			case "activated":
				this.#state = activate(this.#state, { id: event.id, name: event.name });
				break;
			case "launched":
				this.#state = launch(this.#state, { id: event.id, name: event.name });
				break;
			case "quit":
				this.#state = quit(this.#state, event.id);
				break;
			case "icon":
				this.#icons.set(event.id, event.ok ? event : null);
				break;
		}
		this.#draw();
		if (event.event === "activated" || event.event === "launched") this.sendApps().catch(warn("Couldn't update the settings page"));
	}

	#draw(): void {
		if (!this.#settings || !this.#isSynced) return;
		const apps = visible(this.#state, this.#settings);
		for (const [id, key] of this.#keys) this.#drawKey(id, key, apps, this.#settings.names);
		try {
			this.#history.save(this.#state);
		} catch (error) {
			streamDeck.logger.warn("Couldn't save the history", error);
		}
	}

	#drawKey(id: string, key: Key, apps: string[], named: boolean): void {
		const app = apps[key.slot - 1] ?? null;
		key.app = app;
		const image = app === null ? emptyKey(key.slot - 1 - apps.length) : this.#image(app, id);
		if (image && image !== key.drawnImage) {
			key.drawnImage = image;
			key.target.setImage(image).catch(warn("Couldn't draw a key"));
		}
		const name = named && app ? this.#state.recent.find((a) => a.id === app)?.name : undefined;
		const title = shorten(name ?? "");
		if (title !== key.drawnTitle) {
			key.drawnTitle = title;
			key.target.setTitle(title).catch(warn("Couldn't name a key"));
		}
	}

	/** Undefined while the icon is on its way; its arrival draws the key. */
	#image(app: string, key: string): string | undefined {
		const icon = this.#icons.get(app);
		if (icon === undefined) {
			this.#icons.set(app, "asked");
			this.#helper.requestIcon(app);
		}
		if (icon === undefined || icon === "asked") return undefined;
		if (icon === null) return emptyKey(0);
		return `data:image/png;base64,${this.#look(icon, app, key)}`;
	}

	#look(icon: Icon, app: string, key: string): string {
		if (this.#state.running.includes(app) || this.#opening.has(app)) return icon.png;
		const pressed = this.#pressed.get(key);
		return icon.closed[pressed?.app === app ? pressed.step : 0]!;
	}
}

export const keys = new Keys();

@action({ UUID: "io.github.al8.appstack.recent-app" })
export class RecentAppKey extends SingletonAction<KeySettings> {
	override async onWillAppear({ action, payload }: WillAppearEvent<KeySettings>): Promise<void> {
		if (!action.isKey()) return;
		const slot = keys.add(action.id, action.device.id, payload.settings, action);
		if (slot !== payload.settings.slot) await action.setSettings({ ...payload.settings, slot });
	}

	override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
		keys.remove(ev.action.id);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<KeySettings>): void {
		keys.update(ev.action.id, ev.payload.settings);
	}

	override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		if (!(await keys.press(ev.action.id))) await ev.action.showAlert();
	}

	override async onKeyUp(ev: KeyUpEvent<KeySettings>): Promise<void> {
		if (!(await keys.lift(ev.action.id))) await ev.action.showAlert();
	}

	/** The settings page asks this when it opens. */
	override async onSendToPlugin(ev: SendToPluginEvent<{ event?: string }, KeySettings>): Promise<void> {
		if (ev.payload.event === "getApps") await keys.sendApps();
	}
}
