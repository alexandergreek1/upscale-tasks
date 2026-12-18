/**
 * Backend για την εφαρμογή «Οι Δουλειές μου» — Google Sheet ως βάση.
 * Ξεχωριστό φύλλο "App Tasks": ο Αλέξανδρος δεν το πειράζει με το χέρι,
 * η Μουσίτσα το διαβάζει από το ίδιο Sheet για λήξεις και SOS.
 *
 * Ασφάλεια δεδομένων:
 * - Κλείδωμα (LockService): κινητό και υπολογιστής δεν γράφουν ταυτόχρονα.
 * - Συγχώνευση ανά δουλειά με updatedAt: κρατάμε πάντα τη νεότερη εκδοχή,
 *   ποτέ τυφλή αντικατάσταση όλης της λίστας.
 * - Διαγραφή = σημαία deleted, όχι εξαφάνιση γραμμής.
 *
 * Ρύθμιση: Extensions > Apps Script, επικόλλησε αυτό το αρχείο.
 * Project Settings > Script Properties: SYNC_KEY = δικό σου κλειδί.
 * Deploy > Web app, Execute as: Me, Who has access: Anyone.
 */
var HEADERS = ["id","title","due","list","category","sos","done","notes",
               "steps","repeat","reminder","my_day","archived","deleted",
               "sort_order","updated_at"];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var body = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty("SYNC_KEY");
    if (!key || body.key !== key) return json_({ ok: false, error: "unauthorized" });
    if (body.action === "flaggedMail") return json_({ ok: true, mail: flaggedMail_() });
    if (body.action === "deltaSync") return json_(deltaSync_(body));
    var sheet = getSheet_();
    var stored = readTasks_(sheet);
    var merged = merge_(stored, Array.isArray(body.tasks) ? body.tasks : []);
    logChanges_(stored, merged, body.actor || "app");
    writeTasks_(sheet, merged);
    if (body.fcmToken) saveDeviceToken_(body.fcmToken, body.actor || "app");
    return json_({ ok: true, tasks: merged });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Delta sync (5.0): ανεβαίνουν ΜΟΝΟ οι αλλαγμένες εργασίες, όχι όλη
 * η βάση. Συγχώνευση ανά UUID + updatedAt + tombstone, όπως στον
 * πλήρη συγχρονισμό. Επιστρέφονται μόνο εργασίες με
 * updated_at > since (cursor του client), επιβεβαίωση (ack) των
 * opIds που ελήφθησαν και serverTime = μεγαλύτερο updated_at στη
 * βάση, για τον επόμενο cursor. Η επανάληψη του ίδιου αιτήματος
 * είναι ασφαλής (idempotent): ίδια UUID/updatedAt δεν διπλασιάζουν
 * τίποτα. Ο παλιός πλήρης συγχρονισμός (tasks) μένει αμετάβλητος.
 */
function deltaSync_(body) {
  var sheet = getSheet_();
  var stored = readTasks_(sheet);
  var changes = Array.isArray(body.changes) ? body.changes.filter(function (t) {
    return t && t.id;
  }) : [];
  var merged = merge_(stored, changes);
  logChanges_(stored, merged, body.actor || "app");
  writeTasks_(sheet, merged);
  if (body.fcmToken) saveDeviceToken_(body.fcmToken, body.actor || "app");
  var since = Number(body.since || 0);
  var serverTime = since;
  merged.forEach(function (t) {
    if ((t.updatedAt || 0) > serverTime) serverTime = t.updatedAt || 0;
  });
  var changedIds = {};
  changes.forEach(function (t) { changedIds[t.id] = true; });
  return {
    ok: true,
    delta: true,
    /* Και οι εκδοχές των αλλαγών που μόλις έστειλε ο client, ώστε
       σε σύγκρουση να μάθει αμέσως ποια εκδοχή κέρδισε. */
    tasks: merged.filter(function (t) {
      return (t.updatedAt || 0) > since || changedIds[t.id];
    }),
    ackOpIds: Array.isArray(body.opIds) ? body.opIds.map(String) : [],
    serverTime: serverTime
  };
}

function merge_(stored, incoming) {
  var byId = {};
  stored.forEach(function (t) { byId[t.id] = t; });
  incoming.forEach(function (t) {
    var old = byId[t.id];
    if (!old) { byId[t.id] = t; return; }
    /* Tombstone precedence: διαγραμμένη εργασία δεν ανασταίνεται από
       παλιό/ίσο αντίγραφο άλλης συσκευής. Μόνο αυστηρά νεότερη
       εκδοχή μπορεί να την αλλάξει. */
    if (old.deleted && !t.deleted && (t.updatedAt || 0) <= (old.updatedAt || 0)) return;
    if ((t.updatedAt || 0) > (old.updatedAt || 0)) byId[t.id] = t;
    else if ((t.updatedAt || 0) === (old.updatedAt || 0) && t.deleted && !old.deleted) byId[t.id] = t;
  });
  return Object.keys(byId).map(function (id) { return byId[id]; });
}

function getSheet_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName("App Tasks");
  if (!sheet) {
    sheet = book.insertSheet("App Tasks");
    sheet.appendRow(HEADERS);
  }
  return sheet;
}

function readTasks_(sheet) {
  var values = sheet.getDataRange().getValues();
  return values.slice(1).filter(function (row) { return row[0]; }).map(function (row) {
    return {
      id: String(row[0]), title: String(row[1] || ""),
      due: row[2] instanceof Date
        ? Utilities.formatDate(row[2], "Europe/Athens", "yyyy-MM-dd")
        : String(row[2] || ""),
      list: String(row[3] || ""), category: String(row[4] || ""),
      sos: truthy_(row[5]), done: truthy_(row[6]), notes: String(row[7] || ""),
      steps: parseSteps_(row[8]), repeat: String(row[9] || ""),
      reminder: String(row[10] || ""),
      myDay: truthy_(row[11]) || /^\d{4}-\d{2}-\d{2}$/.test(String(row[11] || "")),
      myDayDate: /^\d{4}-\d{2}-\d{2}$/.test(String(row[11] || "")) ? String(row[11]) : "",
      archived: truthy_(row[12]), deleted: truthy_(row[13]),
      order: Number(row[14] || 0), updatedAt: Number(row[15] || 0)
    };
  });
}

function writeTasks_(sheet, tasks) {
  var rows = tasks.map(function (t) {
    return [t.id, t.title, t.due || "", t.list || "", t.category || "",
            t.sos ? "TRUE" : "FALSE", t.done ? "TRUE" : "FALSE", t.notes || "",
            JSON.stringify(t.steps || []), t.repeat || "", t.reminder || "",
            (/^(\d{4}-\d{2}-\d{2})$/.test(t.myDayDate || "") ? t.myDayDate : (t.myDay ? "TRUE" : "FALSE")),
            t.archived ? "TRUE" : "FALSE",
            t.deleted ? "TRUE" : "FALSE", t.order || 0, t.updatedAt || 0];
  });
  sheet.clearContents();
  sheet.appendRow(HEADERS);
  if (rows.length) sheet.getRange(2, 1, rows.length, HEADERS.length).setValues(rows);
}

function truthy_(v) { return v === true || v === "TRUE"; }
function parseSteps_(v) {
  try { var s = JSON.parse(v || "[]"); return Array.isArray(s) ? s : []; }
  catch (e) { return []; }
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function logChanges_(before, after, actor) {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var log = book.getSheetByName("Audit Log");
  if (!log) {
    log = book.insertSheet("Audit Log");
    log.appendRow(["when", "task_id", "title", "action", "actor"]);
  }
  var oldById = {};
  before.forEach(function (t) { oldById[t.id] = t; });
  var rows = [];
  after.forEach(function (t) {
    var old = oldById[t.id];
    if (!old) rows.push([new Date(), t.id, t.title, "created", actor]);
    else if ((t.updatedAt || 0) > (old.updatedAt || 0)) {
      var action = t.deleted && !old.deleted ? "deleted"
        : t.done && !old.done ? "completed"
        : t.archived && !old.archived ? "archived" : "updated";
      rows.push([new Date(), t.id, t.title, action, actor]);
    }
  });
  if (rows.length) log.getRange(log.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
}

function saveDeviceToken_(token, actor) {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = book.getSheetByName("Devices");
  if (!sheet) {
    sheet = book.insertSheet("Devices");
    sheet.appendRow(["fcm_token", "actor", "updated_at"]);
  }
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (values[i][0] === token) {
      sheet.getRange(i + 1, 3).setValue(new Date());
      return;
    }
  }
  sheet.appendRow([token, actor, new Date()]);
}


/**
 * Ηλεκτρονικό ταχυδρομείο με σημαία: ΜΟΝΟ κύρια/σημαντικά και
 * σημαδεμένα (starred) μηνύματα από το Gmail του κατόχου.
 * Μόνο ανάγνωση. Ποτέ διαγραφή, κάδος ή αρχειοθέτηση email από εδώ.
 * Το κλικ στην εφαρμογή σημαίνει απλώς «το είδα», τοπικά στη συσκευή.
 */
function flaggedMail_() {
  var threads = GmailApp.search("is:important OR is:starred", 0, 50);
  var out = [];
  threads.forEach(function (thread) {
    thread.getMessages().forEach(function (msg) {
      out.push({
        id: msg.getId(),
        subject: msg.getSubject() || "(χωρίς θέμα)",
        sender: msg.getFrom() || "",
        date: msg.getDate().toISOString(),
        snippet: (msg.getPlainBody() || "").replace(/\s+/g, " ").slice(0, 160),
        threadId: thread.getId(),
        important: msg.isImportant ? msg.isImportant() : false,
        starred: msg.isStarred ? msg.isStarred() : false
      });
    });
  });
  out.sort(function (a, b) { return b.date.localeCompare(a.date); });
  return out.slice(0, 50);
}
