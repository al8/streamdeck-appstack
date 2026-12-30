import commonjs from "@rollup/plugin-commonjs";
import nodeResolve from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import { readFileSync } from "node:fs";
import path from "node:path";
import url from "node:url";

const watching = !!process.env.ROLLUP_WATCH;
const sdPlugin = "io.github.al8.appstack.sdPlugin";

/** @type {import('rollup').RollupOptions} */
export default {
	input: "src/plugin.ts",
	output: {
		file: `${sdPlugin}/bin/plugin.js`,
		sourcemap: watching,
		sourcemapPathTransform: (source, map) => url.pathToFileURL(path.resolve(path.dirname(map), source)).href,
	},
	plugins: [
		{
			name: "watch-externals",
			buildStart() {
				this.addWatchFile(`${sdPlugin}/manifest.json`);
			},
		},
		typescript({ mapRoot: watching ? "./" : undefined }),
		nodeResolve({ browser: false, exportConditions: ["node"], preferBuiltins: true }),
		commonjs(),
		!watching && terser(),
		{
			name: "emit-backup-helper",
			buildStart() {
				this.addWatchFile("helper/osascript.js");
			},
			generateBundle() {
				this.emitFile({ fileName: "osascript.js", source: readFileSync("helper/osascript.js"), type: "asset" });
			},
		},
		{
			// Stream Deck runs bin/plugin.js on its own, so it needs to be told it's an ES module.
			name: "emit-module-package-file",
			generateBundle() {
				this.emitFile({ fileName: "package.json", source: `{ "type": "module" }`, type: "asset" });
			},
		},
	],
};
