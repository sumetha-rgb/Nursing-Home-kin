/**
 * สคริปต์ที่วางในโปรเจกต์แยกที่ script.google.com (ไม่วางในชีต คนที่ใช้ชีตไม่เห็นอะไรเพิ่ม) · ส่งเฉพาะแท็บที่เพิ่งแก้ หลังหยุดแก้ราว 1 นาที
 *  อ่านอย่างเดียว ไม่แก้อะไรในชีต · การอ่านและจับคู่ทำที่ KIN Care ทั้งหมด (แก้กติกาแล้วไม่ต้องมาวางสคริปต์ใหม่)
 */
/** รหัสไฟล์จากลิงก์ชีต */
export const sheetIdOf = (link: string) => /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{25,})/.exec(link.trim())?.[1] ?? null;

export const sheetScript = (origin: string, key: string, sheetId: string) => `/** ส่งตารางทีมฟื้นฟูไป KIN Care (อ่านชีตอย่างเดียว ไม่แก้ชีต) · อย่าส่งต่อโค้ดนี้ มีรหัสของชีตอยู่ข้างใน */
var KIN_URL = ${JSON.stringify(`${origin}/api/rehab-sheet`)};
var KIN_KEY = ${JSON.stringify(key)};
var KIN_SHEET = ${JSON.stringify(sheetId)};

/** กดเรียกใช้ฟังก์ชันนี้ครั้งเดียวตอนติดตั้ง */
function kinSetup() {
  var ss = SpreadsheetApp.openById(KIN_SHEET);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (/^kin/.test(t.getHandlerFunction())) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("kinEdit").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("kinChange").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("kinDaily").timeBased().everyDays(1).atHour(5).create();
  kinDaily();
}

function kinEdit(e) { kinMark(e.range.getSheet()); }
function kinChange(e) { if (e.changeType !== "EDIT") kinMark(e.source.getActiveSheet()); }

/** จำแท็บที่แก้ แล้วตั้งเวลาส่งอีก 1 นาที (แก้หลายช่องติดกัน = ส่งครั้งเดียว) */
function kinMark(sheet) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    var p = PropertiesService.getScriptProperties();
    p.setProperty("tab_" + sheet.getSheetId(), "1");
    if (Date.now() - Number(p.getProperty("wait") || 0) < 180000) return;
    p.setProperty("wait", String(Date.now()));
    ScriptApp.newTrigger("kinSend").timeBased().after(60000).create();
  } finally { lock.releaseLock(); }
}

function kinSend() {
  var p = PropertiesService.getScriptProperties(), lock = LockService.getScriptLock(), ids = [];
  lock.waitLock(30000);
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "kinSend") ScriptApp.deleteTrigger(t); });
    p.deleteProperty("wait");
    p.getKeys().forEach(function (k) { if (k.indexOf("tab_") === 0) { ids.push(k.slice(4)); p.deleteProperty(k); } });
  } finally { lock.releaseLock(); }
  SpreadsheetApp.openById(KIN_SHEET).getSheets().forEach(function (s) {
    // ส่งไม่สำเร็จ = จำไว้ ส่งใหม่พร้อมการแก้ครั้งถัดไป หรือรอบเช้า
    if (ids.indexOf(String(s.getSheetId())) >= 0 && !s.isSheetHidden() && !kinPost(s)) p.setProperty("tab_" + s.getSheetId(), "1");
  });
}

/** ทุกเช้า: ส่งทุกแท็บที่ไม่ได้ซ่อน 1 ครั้ง กันตกหล่น */
function kinDaily() {
  SpreadsheetApp.openById(KIN_SHEET).getSheets().forEach(function (s) { if (!s.isSheetHidden()) kinPost(s); });
}

function kinPost(sheet) {
  var ss = SpreadsheetApp.openById(KIN_SHEET), rows = Math.min(sheet.getLastRow(), 100), cols = Math.min(sheet.getLastColumn(), 300);
  if (rows < 6 || cols < 2) return true;
  var r = sheet.getRange(1, 1, rows, cols), colors = ["#ffffff"];
  var bg = r.getBackgrounds().map(function (row) {
    return row.map(function (c) { var i = colors.indexOf(c); return i < 0 ? colors.push(c) - 1 : i; });
  });
  var body = {
    key: KIN_KEY, gid: String(sheet.getSheetId()), name: sheet.getName(), url: ss.getUrl(),
    gids: ss.getSheets().map(function (s) { return String(s.getSheetId()); }),
    values: r.getDisplayValues(), bg: bg,
    merges: r.getMergedRanges().map(function (m) { return [m.getRow() - 1, m.getColumn() - 1, m.getNumRows(), m.getNumColumns()]; })
  };
  try {
    var res = UrlFetchApp.fetch(KIN_URL, { method: "post", contentType: "application/json", payload: JSON.stringify(body), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) { console.log("KIN Care: " + res.getContentText().slice(0, 200)); return false; }
    return true;
  } catch (err) { console.log("KIN Care: " + err); return false; }
}
`;
