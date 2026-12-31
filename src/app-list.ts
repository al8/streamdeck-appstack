export type App = { id: string; name: string };
export type Settings = {
	/** The app you're in: in slot 1, or left off so that slot 1 is the previous app. */
	activeApp: "show" | "hide";
	quitApps: "remove" | "keep";
	names: boolean;
	excluded: string[];
};
export const defaults: Settings = { activeApp: "show", quitApps: "keep", names: false, excluded: [] };

/** Settings as Stream Deck saved them. Anything missing or unknown becomes the default. */
export function readSettings(saved: unknown): Settings {
	const s = (typeof saved === "object" && saved !== null ? saved : {}) as Record<string, unknown>;
	return {
		activeApp: s.activeApp === "hide" ? "hide" : defaults.activeApp,
		quitApps: s.quitApps === "remove" ? "remove" : defaults.quitApps,
		names: typeof s.names === "boolean" ? s.names : defaults.names,
		excluded: Array.isArray(s.excluded) ? s.excluded.filter((id) => typeof id === "string") : defaults.excluded,
	};
}

export type State = {
	/**
	 * Most recent first, no duplicates, with running apps that haven't been used yet at the end.
	 * Includes excluded and quit apps; `visible` filters them.
	 */
	recent: App[];
	running: string[];
	front: string | null;
};

export function activate(state: State, app: App): State {
	return {
		recent: [app, ...state.recent.filter((a) => a.id !== app.id)],
		running: [...new Set([...state.running, app.id])],
		front: app.id,
	};
}

/** An app that started, perhaps in the background. One that starts in front is reported as active first. */
export function launch(state: State, app: App): State {
	return {
		...state,
		recent: state.recent.some((a) => a.id === app.id) ? state.recent : [...state.recent, app],
		running: [...new Set([...state.running, app.id])],
	};
}

/** Catches up with what is running now, after the plugin or its helper starts. */
export function sync(state: State, running: App[], front: string | null): State {
	const synced = running.reduce(launch, { ...state, running: [], front });
	const app = running.find((a) => a.id === front);
	return app ? activate(synced, app) : synced;
}

/** Call only when the last running copy of the app has closed. It keeps its place in the list. */
export function quit(state: State, id: string): State {
	return {
		...state,
		running: state.running.filter((r) => r !== id),
		front: state.front === id ? null : state.front,
	};
}

/** Moves an app to the bottom of the stack. */
export function sink(state: State, id: string): State {
	const isIt = (a: App) => a.id === id;
	return { ...state, recent: [...state.recent.filter((a) => !isIt(a)), ...state.recent.filter(isIt)] };
}

/** The IDs of the apps to show, in slot order. */
export function visible(state: State, settings: Settings): string[] {
	return state.recent
		.map((a) => a.id)
		.filter((id) => !settings.excluded.includes(id))
		.filter((id) => settings.quitApps === "keep" || state.running.includes(id))
		.filter((id) => settings.activeApp === "show" || id !== state.front);
}
