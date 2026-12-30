// The settings page for a key. Stream Deck calls connectElgatoStreamDeckSocket when it opens.
const $ = (id) => document.getElementById(id);
// The same defaults as `defaults` in src/app-list.ts, which a test checks.
const DEFAULTS = { activeApp: "show", quitApps: "remove", names: false, excluded: [] };
const SLOTS = 32;

$("slot").append(...Array.from({ length: SLOTS }, (_, i) => new Option(i + 1)));

window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	const { action, payload } = JSON.parse(actionInfo);
	let key = payload.settings;
	/** Undefined until Stream Deck answers, so that a quick click can't replace saved settings with defaults. */
	let shared;
	let apps = [];
	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	const send = (message) => socket.send(JSON.stringify(message));

	socket.onopen = () => {
		send({ event: registerEvent, uuid });
		send({ event: "getGlobalSettings", context: uuid });
		send({ event: "sendToPlugin", action, context: uuid, payload: { event: "getApps" } });
	};

	socket.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		if (message.event === "didReceiveSettings") key = message.payload.settings;
		else if (message.event === "didReceiveGlobalSettings") shared = { ...DEFAULTS, ...message.payload.settings };
		else if (message.event === "sendToPropertyInspector" && message.payload.event === "apps") apps = message.payload.apps;
		else return;
		show();
	};

	const saveKey = (change) => {
		key = { ...key, ...change };
		send({ event: "setSettings", action, context: uuid, payload: key });
		show();
	};
	const saveShared = (change) => {
		shared = { ...shared, ...change };
		send({ event: "setGlobalSettings", context: uuid, payload: shared });
		show();
	};

	$("slot").onchange = (e) => saveKey({ slot: Number(e.target.value) });
	$("names").onchange = (e) => saveShared({ names: e.target.checked });
	for (const input of document.querySelectorAll("input[type=radio]")) input.onchange = () => saveShared({ [input.name]: input.value });
	$("ignore").onchange = (e) => e.target.value && saveShared({ excluded: [...shared.excluded, e.target.value] });

	function show() {
		$("slot").value = key.slot ?? "";
		for (const input of document.querySelectorAll("input[type=radio]")) {
			input.disabled = !shared;
			input.checked = shared?.[input.name] === input.value;
		}
		$("ignore").disabled = $("names").disabled = !shared;
		if (!shared) return;

		$("names").checked = shared.names;
		$("note-activeApp").textContent = shared.activeApp === "show" ? "Slot 1 is the app you're in. Slot 2 goes back." : "Slot 1 goes back to the previous app.";

		$("note-quitApps").textContent = shared.quitApps === "keep" ? "Gray, in their usual place. Tap to reopen, or hold for 2 seconds to hide at the bottom." : "";

		const offered = apps.filter((a) => !shared.excluded.includes(a.id));
		$("ignore").replaceChildren(new Option("Choose a recent app", ""), ...offered.map((a) => new Option(a.name, a.id)));
		$("ignored").replaceChildren(
			...shared.excluded.map((id) => {
				const item = document.createElement("li");
				const name = document.createElement("span");
				name.textContent = apps.find((a) => a.id === id)?.name ?? id;
				const button = document.createElement("button");
				button.textContent = "Stop ignoring";
				button.ariaLabel = `Stop ignoring ${name.textContent}`;
				button.onclick = () => saveShared({ excluded: shared.excluded.filter((x) => x !== id) });
				item.append(name, button);
				return item;
			}),
		);
	}
	show();
};
