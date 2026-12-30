// Checks a helper on this Mac: the built one, or the one whose path is given. It switches between Finder and Safari, then goes back to where you were.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const helper = spawn(process.argv[2] ?? fileURLToPath(new URL("../io.github.al8.appstack.sdPlugin/bin/appstack-helper", import.meta.url)), {
	stdio: ["pipe", "pipe", "inherit"],
});
const seen = [];
const waiting = new Set();
createInterface({ input: helper.stdout }).on("line", (line) => {
	seen.push(JSON.parse(line));
	for (const check of waiting) check();
});
function next(from, match) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`No answer. Last: ${JSON.stringify(seen.at(-1)).slice(0, 200)}`)), 10_000);
		const check = () => {
			const found = seen.slice(from).find(match);
			if (!found) return;
			clearTimeout(timer);
			waiting.delete(check);
			resolve(found);
		};
		waiting.add(check);
		check();
	});
}
const ask = (request, match) => {
	const from = seen.length;
	helper.stdin.write(`${JSON.stringify(request)}\n`);
	return next(from, match);
};
const open = (id) => ask({ open: id }, (m) => m.event === "opened" && m.id === id);

const ready = await next(0, (m) => m.event === "ready");
console.log(`ready: ${ready.running.length} apps, ${ready.front} in front`);

const counts = {};
const times = [];
for (let i = 0; i < 20; i++) {
	const id = i % 2 ? "com.apple.finder" : "com.apple.Safari";
	const from = seen.length;
	const start = performance.now();
	const { ok, method } = await open(id);
	times.push(performance.now() - start);
	const key = `${ok ? "ok" : "FAILED"} by ${method}`;
	counts[key] = (counts[key] ?? 0) + 1;
	if (ok) await next(from, (m) => m.event === "activated" && m.id === id);
	await new Promise((r) => setTimeout(r, 250));
}
times.sort((a, b) => a - b);
console.log("20 switches:", counts, `median ${times[10].toFixed(0)} ms, slowest ${times[19].toFixed(0)} ms`);

assert.deepEqual(await open("com.example.missing"), { event: "opened", id: "com.example.missing", ok: false, method: "not_found" });
helper.stdin.write("nonsense\n");
const icon = await ask({ icon: "com.apple.Safari" }, (m) => m.event === "icon");
const images = [icon.png, ...icon.closed];
assert.equal(new Set(images).size, 6);
for (const image of images) {
	const png = Buffer.from(image, "base64");
	assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [144, 144]);
}
if (ready.front) await open(ready.front);

helper.stdin.end();
const [code] = await once(helper, "exit");
assert.equal(code, 0);
assert.ok(!Object.keys(counts).some((k) => k.startsWith("FAILED")), "some switches failed");
console.log("passed: unknown app, bad input, icons, exit when input closes");
