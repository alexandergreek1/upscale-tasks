/* Δοκιμές delta sync (5.0): τρέχουν τον πραγματικό κώδικα backend
   (apps-script/Code.gs με stub Apps Script) και τις πραγματικές
   συναρτήσεις client από το index.html. Καμία επαφή με πραγματικά
   δεδομένα. Τρέξιμο: node scripts/test-delta-sync.js */
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const root = path.join(__dirname, "..");

/* ---------- Backend: stub Apps Script, φύλλο στη μνήμη ---------- */
function makeSheet() {
  return {
    rows: [],
    appendRow(r) { this.rows.push(r.slice()); },
    clearContents() { this.rows = []; },
    getDataRange() { const rows = this.rows; return { getValues: () => rows.map(r => r.slice()) }; },
    getRange(row, col, numRows, numCols) {
      const sheet = this;
      return {
        setValues(vals) {
          vals.forEach((v, i) => { sheet.rows[row - 1 + i] = v.slice(0, numCols); });
        },
        setValue(v) { sheet.rows[row - 1][col - 1] = v; }
      };
    },
    getLastRow() { return this.rows.length; }
  };
}
const sheets = { "App Tasks": makeSheet(), "Audit Log": makeSheet(), "Devices": makeSheet() };
sheets["App Tasks"].appendRow(["id","title","due","list","category","sos","done","notes",
  "steps","repeat","reminder","my_day","archived","deleted","sort_order","updated_at"]);
global.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
global.PropertiesService = { getScriptProperties: () => ({ getProperty: () => "test-key" }) };
global.SpreadsheetApp = { getActiveSpreadsheet: () => ({
  getSheetByName: n => sheets[n] || null,
  insertSheet: n => (sheets[n] = makeSheet())
})};
global.ContentService = {
  createTextOutput: text => ({ text, setMimeType() { return this; } }),
  MimeType: { JSON: "JSON" }
};
global.Utilities = { formatDate: () => "" };
global.GmailApp = { search: () => [] };
eval(fs.readFileSync(path.join(root, "apps-script/Code.gs"), "utf8"));

function post(body) {
  const out = doPost({ postData: { contents: JSON.stringify(body) } });
  return JSON.parse(out.text);
}
function task(id, title, updatedAt, extra) {
  return Object.assign({ id, title, due: "", list: "Εργασίες", category: "Άλλο",
    sos: false, done: false, notes: "", steps: [], repeat: "", reminder: "",
    myDay: false, myDayDate: "", archived: false, deleted: false,
    order: 0, updatedAt }, extra || {});
}

/* 1.000 εργασίες στη βάση μέσω πλήρους συγχρονισμού (παλιά δράση). */
const thousand = [];
for (let i = 0; i < 1000; i++) thousand.push(task("id-" + i, "Δουλειά " + i, 1000 + i));
let r = post({ key: "test-key", tasks: thousand, actor: "test" });
assert.strictEqual(r.ok, true);
assert.strictEqual(r.tasks.length, 1000, "full sync backward compatible");

/* Μία αλλαγή: delta στέλνει 1, επιστρέφει μόνο αυτήν + ack + serverTime. */
const changed = task("id-42", "Άλλαξε", 5000);
r = post({ key: "test-key", action: "deltaSync", changes: [changed],
           since: 1999, opIds: ["op-1"], actor: "test" });
assert.strictEqual(r.ok, true);
assert.strictEqual(r.delta, true);
assert.strictEqual(r.tasks.length, 1, "μόνο η αλλαγμένη επιστρέφει");
assert.strictEqual(r.tasks[0].title, "Άλλαξε");
assert.deepStrictEqual(r.ackOpIds, ["op-1"]);
assert.strictEqual(r.serverTime, 5000);

/* Offline retry: ίδιο αίτημα ξανά, καμία διπλή, ίδιο αποτέλεσμα. */
r = post({ key: "test-key", action: "deltaSync", changes: [changed],
           since: 1999, opIds: ["op-1"], actor: "test" });
assert.strictEqual(r.tasks.length, 1);
r = post({ key: "test-key", tasks: [], actor: "test" });
assert.strictEqual(r.tasks.length, 1000, "retry δεν διπλασίασε τίποτα");

/* Σύγκρουση: παλιότερη εκδοχή χάνει, server γυρίζει τη νεότερη. */
r = post({ key: "test-key", action: "deltaSync",
           changes: [task("id-42", "Παλιά εκδοχή", 4000)],
           since: 5000, opIds: ["op-2"], actor: "test" });
assert.strictEqual(r.tasks.length, 1, "η εκδοχή της αλλαγής επιστρέφει πάντα");
assert.strictEqual(r.tasks[0].title, "Άλλαξε", "νεότερη κερδίζει");

/* Tombstone: διαγραφή μένει, παλιό αντίγραφο δεν την ανασταίνει. */
r = post({ key: "test-key", action: "deltaSync",
           changes: [task("id-7", "Δουλειά 7", 6000, { deleted: true })],
           since: 5000, opIds: ["op-3"], actor: "test" });
assert.strictEqual(r.tasks[0].deleted, true);
r = post({ key: "test-key", action: "deltaSync",
           changes: [task("id-7", "Δουλειά 7", 6000, { deleted: false })],
           since: 6000, opIds: ["op-4"], actor: "test" });
assert.strictEqual(r.tasks[0].deleted, true, "ίση σφραγίδα: tombstone κερδίζει");

/* Pull χωρίς τοπικές αλλαγές: μόνο ό,τι άλλαξε μετά τον cursor. */
r = post({ key: "test-key", action: "deltaSync", changes: [],
           since: 5000, opIds: [], actor: "test" });
assert.strictEqual(r.tasks.length, 1, "μόνο η διαγραφή μετά τον cursor");
assert.strictEqual(r.serverTime, 6000);

/* Λάθος κλειδί: unauthorized και στο delta. */
r = post({ key: "wrong", action: "deltaSync", changes: [], since: 0, opIds: [] });
assert.strictEqual(r.ok, false);

/* ---------- Client: πραγματικές συναρτήσεις από index.html ---------- */
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
function extractFn(name) {
  const start = html.indexOf("function " + name + "(");
  assert(start >= 0, name + " υπάρχει");
  let depth = 0, i = html.indexOf("{", start);
  for (let j = i; j < html.length; j++) {
    if (html[j] === "{") depth++;
    else if (html[j] === "}" && --depth === 0) return html.slice(start, j + 1);
  }
  throw new Error("unbalanced " + name);
}
eval(extractFn("taskFingerprint"));
eval(extractFn("selectDeltaChanges"));
eval(extractFn("ackedIdsToClear"));
eval(extractFn("mergeTasks"));

/* 1.000 τοπικές, 1 στην ουρά: ανεβαίνει ακριβώς 1. */
const local = thousand.map(t => Object.assign({}, t));
const pending = new Set(["id-42"]);
const toSend = selectDeltaChanges(local, pending);
assert.strictEqual(toSend.length, 1, "1 αλλαγή από 1000 στέλνει 1");

/* Ack καθαρίζει μόνο επιβεβαιωμένες που δεν άλλαξαν ξανά ενδιάμεσα. */
const sent = [task("a", "A", 100), task("b", "B", 100), task("c", "C", 100)];
const opMap = new Map([["a", "op-a"], ["b", "op-b"], ["c", "op-c"]]);
const current = [task("a", "A", 100), task("b", "B2", 200), task("c", "C", 100)];
assert.deepStrictEqual(
  ackedIdsToClear(sent, current, ["op-a", "op-b"], opMap, []), ["a"],
  "b άλλαξε ξανά: μένει στην ουρά· c χωρίς ack: μένει");
/* Server κέρδισε σύγκρουση: καθαρίζει. */
assert.deepStrictEqual(
  ackedIdsToClear([task("a", "A", 100)], [task("a", "Server", 300)],
                  ["op-a"], opMap, [task("a", "Server", 300)]), ["a"]);

/* Merge client: νεότερη κερδίζει, tombstone σε ίση σφραγίδα. */
let merged = mergeTasks([task("x", "Τοπική", 200)], [task("x", "Server", 100)]);
assert.strictEqual(merged[0].title, "Τοπική");
merged = mergeTasks([task("x", "Ζωντανή", 200)],
                    [task("x", "Ζωντανή", 200, { deleted: true })]);
assert.strictEqual(merged[0].deleted, true);

console.log("DELTA SYNC TESTS OK: 1000 tasks/1 change, retry idempotent, " +
            "tombstone, conflict newer wins, ack/outbox, pull since cursor");
