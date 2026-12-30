export type App = { id: string; name: string };
export type Settings = {
	ordering: "stack" | "fixed";
	quitApps: "keep" | "remove";
	openApp: "hide" | "show";
	excluded: string[];
};
export const defaults: Settings = { ordering: "stack", quitApps: "remove", openApp: "hide", excluded: [] };
export type State = {
	/** Most recent first, no duplicates. Includes excluded and quit apps; they are filtered on display. */
	recent: App[];
	running: string[];
	/** Apps that have quit, most recently quit first. */
	closed: string[];
	front: string | null;
};
/** App ID per slot; index 0 is slot 1. */
export type Slots = (string | null)[];

export function activate(state: State, app: App): State {
	return {
		recent: [app, ...state.recent.filter((a) => a.id !== app.id)],
		running: [...new Set([...state.running, app.id])],
		closed: state.closed.filter((id) => id !== app.id),
		front: app.id,
	};
}

/** An app that started, perhaps in the background. One that starts in front is reported as active first. */
export function launch(state: State, id: string): State {
	return {
		...state,
		running: [...new Set([...state.running, id])],
		closed: state.closed.filter((c) => c !== id),
	};
}

/** Catches up with what is running now, after the plugin or its helper starts. */
export function sync(state: State, running: App[], front: string | null): State {
	const ids = running.map((a) => a.id);
	const synced = { ...state, running: ids, closed: state.closed.filter((c) => !ids.includes(c)), front };
	const app = running.find((a) => a.id === front);
	return app ? activate(synced, app) : synced;
}

/** Call only when the last running copy of the app has closed. */
export function quit(state: State, id: string): State {
	return {
		...state,
		running: state.running.filter((r) => r !== id),
		closed: [id, ...state.closed.filter((c) => c !== id)],
		front: state.front === id ? null : state.front,
	};
}

/** Works out one device's slots. `previous` is what that device shows now; only fixed ordering uses it. */
export function arrange(previous: Slots, state: State, settings: Settings, size: number): Slots {
	const fixed = settings.ordering === "fixed";
	const isRunning = (id: string) => state.running.includes(id);
	// Running first, then most recently quit; apps that quit while the plugin was off go last.
	const rank = (id: string) => {
		if (isRunning(id)) return -1;
		const i = state.closed.indexOf(id);
		return i < 0 ? state.closed.length : i;
	};
	const shown = state.recent
		.map((a) => a.id)
		.filter((id) => !settings.excluded.includes(id))
		.filter((id) => settings.quitApps === "keep" || isRunning(id))
		// When hiding the open app, fixed icons still stay put, but a new app joins only once you leave it.
		.filter((id) => settings.openApp === "show" || id !== state.front || (fixed && previous.includes(id)))
		// Fixed ordering leaves quit apps in place. The sort is stable.
		.sort((a, b) => (fixed ? 0 : rank(a) - rank(b)))
		.slice(0, size);

	const kept = Array.from({ length: size }, (_, i) => {
		const id = fixed ? previous[i] : null;
		return id && shown.includes(id) ? id : null;
	});
	const incoming = shown.filter((id) => !kept.includes(id));
	return kept.map((id) => id ?? incoming.shift() ?? null);
}
