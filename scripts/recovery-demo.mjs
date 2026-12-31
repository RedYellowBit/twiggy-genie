// Render a sanitized, time-expanded replay of a verified PostgreSQL test trace.
import assert from "node:assert/strict";
import { readFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
const data = JSON.parse(readFileSync("tmp/recovery.json", "utf8"));
const { trace, orders, attempts, sameReceipt } = data;
assert.deepEqual(
  trace.map((e) => [e.state, e.decision]),
  [
    ["claimed", "execute"],
    ["completed", "return"],
    ["unknown", "retry_same_id"],
    ["completed", "replay"],
  ],
);
assert(
  trace.every(
    (e) => e.operation === trace[0].operation && e.tool === "place_order",
  ),
);
assert.match(trace[0].operation, /^[a-f0-9]{16}$/);
assert(orders === 1 && attempts === 2 && sameReceipt);
const labels = [
  "Checkout confirmed",
  "Order committed",
  "Response lost",
  "Receipt recovered",
];
const detail = [
  "The customer approved one simulated order.",
  "PostgreSQL saved the order and receipt together.",
  "The caller times out and retries with the same ID.",
  "The retry returns the original receipt. No second order.",
];
const captions = [
  "Claim operation",
  "Save order + receipt",
  "Inject timeout",
  "Replay receipt",
];
mkdirSync("docs", { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  for (const [i, event] of trace.entries()) {
    const color = i === 2 ? "#ba4313" : "#116454";
    await page.setContent(`<!doctype html><meta charset="utf-8">
 <style>
 *{box-sizing:border-box}body{margin:0;padding:36px 50px;background:#fbf7ed;color:#1b312c;font:22px "Segoe UI",sans-serif}
 header,footer,section{display:flex;align-items:center;justify-content:space-between}
 header,footer{font:700 17px Consolas,monospace;letter-spacing:1px}
 header{padding-bottom:20px;border-bottom:2px solid}
 strong{font:700 25px Georgia,serif;letter-spacing:0}
 h1{margin:32px 0 10px;letter-spacing:-1.8px;font:700 55px Georgia,serif;color:${color}}
 p{margin:0 0 36px}section{align-items:start;gap:8px}
 article{flex:1;font-weight:600;font-size:18px;border-top:4px solid;padding:14px 0 24px}
 b{font:700 18px Consolas,monospace;display:block;margin-bottom:8px}
 aside{display:flex;justify-content:space-between;background:#183a32;color:#fff7e1;padding:22px 26px}
 aside div{font:700 24px Consolas,monospace}
 small{display:block;font:15px Consolas,monospace;color:#c0d7bd;margin-bottom:6px}
 footer{margin-top:23px;font-size:15px;color:#43574e}
 </style>
 <header><strong>Twiggy Genie</strong><span>CHECKOUT &nbsp; / &nbsp; FAILURE INJECTION</span></header>
 <h1>${labels[i]}</h1><p>${detail[i]}</p>
 <section>${captions.map((c, j) => `<article style="color:${j > i ? "#878981" : j === 2 ? "#ba4313" : "#116454"}"><b>0${j + 1} &nbsp;${j === i ? "◀" : ""}</b>${c}</article>`).join("")}</section>
 <aside><div><small>OPERATION · TRACE</small>${event.operation.slice(0, 10)}</div><div><small>DECISION</small>${event.decision}</div><div><small>ATTEMPTS</small>${i === 3 ? attempts : 1}</div><div><small>ORDERS</small>${i ? orders : 0}</div></aside>
 <footer><span>POSTGRESQL 18 &nbsp; / &nbsp; SIMULATED FOOD ORDER</span><span>TRACE REPLAY &nbsp; 0${i + 1} / 04</span></footer>`);
    assert(await page.evaluate(() => document.body.scrollHeight <= 540));
    await page.screenshot({ path: "tmp/frame" + i + ".png" });
  }
} finally {
  await browser.close();
}
execFileSync(process.env.FFMPEG || "ffmpeg", [
  "-loglevel",
  "error",
  "-y",
  "-framerate",
  "1/3",
  "-i",
  "tmp/frame%d.png",
  "-filter_complex",
  "split[a][b];[a]palettegen[p];[b][p]paletteuse=dither=none",
  "-loop",
  "0",
  "docs/recovery.gif",
]);
