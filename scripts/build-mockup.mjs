// Inlines the real list logic into the mockup page.
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const logic = stripTypeScriptTypes(read("../src/app-list.ts"));
writeFileSync(new URL("../docs/mockups/simulator.html", import.meta.url), read("../docs/mockups/simulator.template.html").replace("/* APP_LIST */", () => logic));
