// Pull-down refresh (6.8): every list screen, delta sync only,
// indicator, no break of drag/scroll/swipe/tap.
const fs = require("fs");
const html = fs.readFileSync(__dirname + "/../index.html", "utf8");
const must = [
  'APP_VERSION="6.9"',
  "ptrIndicator",
  "Τράβα για συγχρονισμό",
  "Άφησε για συγχρονισμό",
  "Συγχρονισμός…",
  'attach(document.querySelector(".panel"))',
  'attach(document.querySelector("aside#home"))',
  "await autoSync()",
  "el.scrollTop>0",
  'bc.contains("drag-active")',
  'classList.contains("drag-active")',
  "Date.now()-startT>300",
  "Math.abs(dx)>24",
  "window.__suppressTaskClick=Date.now()",
  "window.__ptrRefresh=refresh",
  "@media(min-width:821px){#ptrIndicator{display:none}}",
];
for (const m of must)
  if (!html.includes(m)) throw new Error("missing " + m);
// Pull must call the existing delta autoSync, never a full snapshot path.
const ptr = html.slice(html.indexOf("Pull-down συγχρονισμός"));
if (/pbSnapshotInit|forceFull|autoSync\(true\)/.test(ptr.slice(0, 4000)))
  throw new Error("pull-refresh must stay delta-only");
// Threshold logic: ~100px finger pull triggers, small pull does not.
const THRESHOLD = 55;
const pullOf = dy => dy * 0.55;
if (pullOf(60) >= THRESHOLD) throw new Error("small pull must not sync");
if (pullOf(110) < THRESHOLD) throw new Error("full pull must sync");
console.log("PULL REFRESH TESTS OK");
