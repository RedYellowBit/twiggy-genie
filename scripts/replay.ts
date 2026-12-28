import { readFileSync } from "node:fs";
import { replay } from "../server/tools.js";

// One JSON array of trace payloads from a single turn.
console.log(JSON.stringify(replay(JSON.parse(readFileSync(process.argv[2], "utf8")))));
