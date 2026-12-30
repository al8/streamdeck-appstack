#!/usr/bin/osascript -l JavaScript
// The same helper as main.swift, as a script that needs no signing. The plugin switches to it if the Swift one can't run.
// It opens apps with `open -b`, because osascript crashes on the callback of NSWorkspace.openApplication.
ObjC.import("AppKit");
ObjC.import("stdlib");

const workspace = $.NSWorkspace.sharedWorkspace;
const input = $.NSFileHandle.fileHandleWithStandardInput;
const UTF8 = 4;
const PNG = 4;
const REGULAR = 0;
const SOURCE_OVER = 2;

const write = (handle, text) => handle.writeData($(text + "\n").dataUsingEncoding(UTF8));
const send = (event, fields) => write($.NSFileHandle.fileHandleWithStandardOutput, JSON.stringify({ event, ...fields }));
const warn = (text) => write($.NSFileHandle.fileHandleWithStandardError, `osascript helper: ${text}`);
const unwrap = (value) => (value.isNil() ? null : ObjC.unwrap(value));

/** Apps already reported, so that background apps quitting stay unreported. */
const reported = new Set();
/** Open requests whose app isn't in front yet. */
let waiting = [];
let timer = null;
let partial = "";

const isRegular = (app) => Number(app.activationPolicy) === REGULAR;
function describe(app) {
	if (app.isNil() || !isRegular(app)) return null;
	const id = unwrap(app.bundleIdentifier);
	return id && { id, name: unwrap(app.localizedName) ?? id };
}
function runningApps() {
	const list = workspace.runningApplications;
	return Array.from({ length: Number(list.count) }, (_, i) => list.objectAtIndex(i));
}
function locate(id) {
	const app = runningApps().find((a) => unwrap(a.bundleIdentifier) === id && isRegular(a));
	return app ? app.bundleURL : workspace.URLForApplicationWithBundleIdentifier(id);
}

function open(id) {
	if (locate(id).isNil()) return send("opened", { id, ok: false, method: "not_found" });
	const command = $.NSTask.alloc.init;
	command.launchPath = "/usr/bin/open";
	command.arguments = $(["-b", id]);
	command.launch;
	waiting.push({ id, until: Date.now() + 3500 });
	timer ??= $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(0.025, observer, "checkFront:", $(), true);
}

function sendIcon(id) {
	const url = locate(id);
	if (url.isNil()) return send("icon", { id, ok: false });
	const encode = (bitmap) => unwrap(bitmap.representationUsingTypeProperties(PNG, $({})).base64EncodedStringWithOptions(0));
	const newBitmap = () =>
		$.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(
			null, 144, 144, 8, 4, true, false, $.NSDeviceRGBColorSpace, 0, 0);
	const all = $.NSMakeRect(0, 0, 144, 144);
	const drawn = (draw) => {
		const bitmap = newBitmap();
		$.NSGraphicsContext.saveGraphicsState;
		$.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(bitmap));
		draw();
		$.NSGraphicsContext.restoreGraphicsState;
		return bitmap;
	};
	const normal = drawn(() => workspace.iconForFile(url.path).drawInRect(all));
	const gray = $.NSImage.alloc.initWithSize($.NSMakeSize(144, 144));
	gray.addRepresentation(normal.bitmapImageRepByConvertingToColorSpaceRenderingIntent($.NSColorSpace.genericGamma22GrayColorSpace, 0));
	// Text at the top, where a finger on the key covers it least.
	const hint = (lines, color, size, strength) =>
		encode(drawn(() => {
			// See-through rather than dark, which looks the same on a black key.
			gray.drawInRectFromRectOperationFraction(all, all, SOURCE_OVER, strength);
			const attributes = $.NSMutableDictionary.alloc.init;
			attributes.setObjectForKey($.NSFont.boldSystemFontOfSize(size), $.NSFontAttributeName);
			attributes.setObjectForKey(color, $.NSForegroundColorAttributeName);
			// Centered by hand, because the number for centered text differs between Apple silicon and Intel.
			let y = 144;
			for (const text of lines) {
				const { width, height } = $(text).sizeWithAttributes(attributes);
				y -= height;
				$(text).drawAtPointWithAttributes($.NSMakePoint((144 - width) / 2, y), attributes);
			}
		}));
	const fade = [0.42, 0.6, 0.8, 1].map((white) => hint(["Hold to hide"], $.NSColor.colorWithWhiteAlpha(white, 1), 18, 0.3));
	send("icon", {
		id,
		ok: true,
		png: encode(normal),
		closed: [...fade, hint(["Let go", "to hide"], $.NSColor.colorWithSRGBRedGreenBlueAlpha(0.2, 0.9, 0.35, 1), 32, 0.21)],
	});
}

function handle(line) {
	let request;
	try {
		request = JSON.parse(line);
	} catch {}
	if (typeof request?.open === "string") open(request.open);
	else if (typeof request?.icon === "string") sendIcon(request.icon);
	else warn(`not a request: ${line}`);
}

const appIn = (note) => note.userInfo.objectForKey("NSWorkspaceApplicationKey");
function report(event, note) {
	const app = describe(appIn(note));
	if (!app) return;
	reported.add(app.id);
	send(event, app);
}

// An error that escapes a method here would end the whole process.
const method = (run) => ({
	types: ["void", ["id"]],
	implementation: (argument) => {
		try {
			run(argument);
		} catch (error) {
			warn(String(error));
		}
	},
});
ObjC.registerSubclass({
	name: "AppStackObserver",
	superclass: "NSObject",
	methods: {
		"activated:": method((note) => report("activated", note)),
		"launched:": method((note) => report("launched", note)),
		"quit:": method((note) => {
			const app = appIn(note);
			const id = unwrap(app.bundleIdentifier);
			if (!reported.has(id)) return;
			const pid = Number(app.processIdentifier);
			if (runningApps().some((a) => unwrap(a.bundleIdentifier) === id && isRegular(a) && !a.terminated && Number(a.processIdentifier) !== pid)) return;
			reported.delete(id);
			send("quit", { id });
		}),
		"input:": method((note) => {
			const data = note.userInfo.objectForKey("NSFileHandleNotificationDataItem");
			// Input closes when the plugin exits, however it exits, and that ends the helper too.
			if (Number(data.length) === 0) $.exit(0);
			const lines = (partial + unwrap($.NSString.alloc.initWithDataEncoding(data, UTF8))).split("\n");
			partial = lines.pop();
			input.readInBackgroundAndNotify;
			lines.forEach(handle);
		}),
		"checkFront:": method(() => {
			const front = unwrap(workspace.frontmostApplication.bundleIdentifier);
			const isDone = (w) => w.id === front || Date.now() > w.until;
			const done = waiting.filter(isDone);
			waiting = waiting.filter((w) => !isDone(w));
			for (const { id } of done) send("opened", { id, ok: id === front, method: "open" });
			if (waiting.length === 0) {
				timer.invalidate;
				timer = null;
			}
		}),
	},
});
const observer = $.AppStackObserver.alloc.init;
for (const [selector, name] of [["activated:", "DidActivate"], ["launched:", "DidLaunch"], ["quit:", "DidTerminate"]]) {
	workspace.notificationCenter.addObserverSelectorNameObject(observer, selector, `NSWorkspace${name}ApplicationNotification`, $());
}
$.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(observer, "input:", "NSFileHandleReadCompletionNotification", input);

const running = [];
for (const app of runningApps().map(describe)) {
	if (!app || reported.has(app.id)) continue;
	reported.add(app.id);
	running.push(app);
}
send("ready", { running, front: describe(workspace.frontmostApplication)?.id ?? null });
input.readInBackgroundAndNotify;
$.NSRunLoop.mainRunLoop.run;
