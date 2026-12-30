import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { Helper } from "../src/helper.ts";

// Each ends by itself soon after, so that nothing is left running.
const ready = `echo '{"event":"ready","running":[],"front":"backup"}'; sleep 1`;

for (const [why, script, readyMs] of [
	["is killed at once", "kill -9 $$", 10_000],
	["never gets ready", "exec sleep 5", 200],
	["is missing", null, 10_000],
] as const) {
	test(`the backup helper takes over when the first one ${why}`, { timeout: 8_000 }, async (t) => {
		const dir = mkdtempSync(join(tmpdir(), "appstack-"));
		t.after(() => rmSync(dir, { recursive: true }));
		const [first, backup] = [join(dir, "first"), join(dir, "backup")];
		if (script) writeFileSync(first, `#!/bin/sh\n${script}\n`);
		writeFileSync(backup, `#!/bin/sh\n${ready}\n`);
		const warnings: string[] = [];
		const front = await new Promise((done) => {
			new Helper([first, backup], (event) => event.event === "ready" && done(event.front), (text) => warnings.push(text), readyMs).start();
		});
		assert.equal(front, "backup");
		assert.match(warnings[0]!, /^first stopped .* Starting backup in 1s\.$/);
	});
}

test("a helper that was ready is started again, not replaced", { timeout: 8_000 }, async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "appstack-"));
	t.after(() => rmSync(dir, { recursive: true }));
	const first = join(dir, "first");
	writeFileSync(first, `#!/bin/sh\n${ready.replace("sleep 1", "sleep 0.1")}\n`);
	const warning = await new Promise<string>((done) => new Helper([first, "/nowhere/backup"], () => {}, done).start());
	assert.match(warning, /Starting first in 1s\.$/);
});
