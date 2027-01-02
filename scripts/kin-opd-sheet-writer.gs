/**
 * เพิ่มนัดจาก KIN OPD ลงช่องว่างในชีต · วางในโปรเจกต์ใหม่ที่ script.google.com (แยกจากสคริปต์ที่อ่านชีต ไม่ต้องแก้ของเดิม)
 *  ตั้งค่าใน Project Settings > Script Properties: KIN_SHEET = รหัสไฟล์ชีต · KIN_WRITE_KEY = รหัสลับ
 *  Deploy > Web app > Execute as: Me · Who has access: Anyone (คนที่ไม่มีรหัสลับเรียกแล้วไม่ได้อะไร)
 *  ไม่มีคำสั่งแก้หรือลบ: ทุกช่องต้องว่างจริงตอนเขียน ไม่งั้นไม่เขียนเลย
 */
function doPost(e) {
  var out;
  try { out = kinHandle(JSON.parse(e.postData.contents)); } catch (err) { console.error(err); out = { ok: false, code: "error" }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** กดเรียกใช้ 1 ครั้งตอนติดตั้ง เพื่ออนุญาตสิทธิ์ (ไม่เขียนอะไร) */
function kinSetup() {
  var p = PropertiesService.getScriptProperties();
  if (String(p.getProperty("KIN_WRITE_KEY") || "").length < 32) throw new Error("ยังไม่ได้ตั้ง KIN_WRITE_KEY");
  console.log("ชีตที่จะเขียน: " + SpreadsheetApp.openById(p.getProperty("KIN_SHEET")).getName());
}

function kinHandle(b) {
  var p = PropertiesService.getScriptProperties(), key = p.getProperty("KIN_WRITE_KEY") || "";
  if (key.length < 32 || b.key !== key) return { ok: false, code: "unauthorized" };
  if (!/^[\w-]{16,64}$/.test(b.requestId || "")) return { ok: false, code: "error" };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, code: "busy" };
  try {
    var done = p.getProperty("req_" + b.requestId);
    if (done) { done = JSON.parse(done); return { ok: true, done: { cell: done.cell, sig: done.sig } }; }
    var ss = SpreadsheetApp.openById(p.getProperty("KIN_SHEET"));
    if (b.op === "read") return kinRead(ss, String(b.date));
    if (b.op === "add") return kinAdd(ss, p, b);
    return { ok: false, code: "error" };
  } finally { lock.releaseLock(); }
}

/** แท็บที่มีวันนี้ในแถว 1 · เจอมากกว่า 1 แท็บ = ไม่เดา
 *  ชีตใหญ่ อ่านเซลล์แต่ละครั้งใช้ 2-3 วินาที จึงข้ามแท็บที่ชื่อบอกว่าเป็นช่วงวันอื่น (ไม่เจอเลยค่อยดูที่เหลือ) */
function kinRead(ss, date) {
  var d = date.split("-").map(Number), skipped = [], hit = [];
  var look = function (s) {
    var t = kinGrid(s);
    if ((t.values[0] || []).some(function (v) {
      var m = /(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{2,4})/.exec(v);
      return !!m && Number(m[1]) === d[2] && Number(m[2]) === d[1] && (Number(m[3]) % 100 === d[0] % 100 || Number(m[3]) % 100 === (d[0] + 543) % 100);
    })) hit.push([s, t]);
  };
  ss.getSheets().forEach(function (s) {
    if (s.isSheetHidden() || /^(สำเนา|copy of)/i.test(s.getName())) return;
    if (kinOther(s.getName(), d)) skipped.push(s); else look(s);
  });
  if (!hit.length) skipped.forEach(look);
  return hit.length === 1 ? { ok: true, tab: kinTab(hit[0][0], hit[0][1]) } : { ok: false, code: "no_day" };
}

/** ชื่อแท็บแบบ "3 ม.ค 70 - 9 ม.ค 70" ที่ไม่ครอบคลุมวันนี้ = true · อ่านชื่อไม่ออก = false (ต้องเปิดดู) */
function kinOther(name, d) {
  var mon = ["ม.ค", "ก.พ", "มี.ค", "เม.ย", "พ.ค", "มิ.ย", "ก.ค", "ส.ค", "ก.ย", "ต.ค", "พ.ย", "ธ.ค"], at = [], re = /(\d{1,2})\s*([ก-ฮ][ิี]?\.[กคพย]|เม\.ย)\.?\s*(\d{4}|\d{2})(?!\d)/g, m;
  while ((m = re.exec(name))) { if (mon.indexOf(m[2]) < 0) return false; at.push(Date.UTC(2000 + (Number(m[3]) + 57) % 100, mon.indexOf(m[2]), Number(m[1]))); }
  if (at.length !== 2 || at[1] < at[0] || at[1] - at[0] > 14 * 864e5) return false;
  var day = Date.UTC(d[0], d[1] - 1, d[2]);
  return day < at[0] || day > at[1];
}

function kinAdd(ss, p, b) {
  var x = b.plan, sheet = ss.getSheets().filter(function (s) { return String(s.getSheetId()) === String(x.gid); })[0];
  if (!sheet || !(x.row >= 5) || !(x.col >= 2) || !(x.rows >= 1 && x.rows <= 8)) return { ok: false, code: "changed" };
  var same = function (v) { return String(v).replace(/[\u200b-\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim(); };
  // หัววัน ชื่อเล่น และเวลา ต้องยังอยู่ที่เดิม (กันคนแทรกแถวหรือคอลัมน์ระหว่างนี้)
  var now = kinGrid(sheet).values;
  if (!x.check.length || !x.check.every(function (c) { return same((now[c.row - 1] || [])[c.col - 1] || "") === c.text; })) return { ok: false, code: "changed" };
  var r = sheet.getRange(x.row, x.col, x.rows, 1);
  var blank = r.getFormulas().every(function (v) { return v[0] === ""; }) && r.getValues().every(function (v) { return v[0] === ""; });
  if (!blank || r.getMergedRanges().length) return { ok: false, code: "taken" };
  // จำไว้ก่อนเขียน: ถ้าขาดตอนกลางคันแล้วส่งซ้ำ จะไม่เขียนซ้ำ · เขียนไม่สำเร็จ = ลบที่จำไว้
  var name = "req_" + b.requestId;
  kinForget(p);
  p.setProperty(name, JSON.stringify({ cell: r.getCell(1, 1).getA1Notation(), sig: b.sig, at: Date.now() }));
  try {
    r.getCell(1, 1).setValue(x.text);
    if (x.rows > 1) r.merge();
    SpreadsheetApp.flush();
  } catch (err) {
    console.error(err);
    if (r.getCell(1, 1).getValue() === "") p.deleteProperty(name);
    return { ok: false, code: "error" };
  }
  return { ok: true, sheetId: ss.getId(), url: ss.getUrl(), gids: ss.getSheets().map(function (s) { return String(s.getSheetId()); }), tab: kinTab(sheet, kinGrid(sheet)) };
}

/** ลบเลขคำขอที่เก่ากว่า 7 วัน (ที่เก็บมีจำกัด) */
function kinForget(p) {
  var all = p.getProperties(), old = Date.now() - 7 * 864e5;
  Object.keys(all).forEach(function (k) { if (k.indexOf("req_") === 0 && JSON.parse(all[k]).at < old) p.deleteProperty(k); });
}

/** ข้อความทั้งแท็บในการอ่านครั้งเดียว ตัดแถวและคอลัมน์ว่างท้ายตาราง (getLastRow/getLastColumn ช้ากับชีตนี้) */
function kinGrid(sheet) {
  var v = sheet.getRange(1, 1, Math.min(sheet.getMaxRows(), 100), Math.min(sheet.getMaxColumns(), 300)).getDisplayValues(), rows = 1, cols = 1;
  v.forEach(function (row, i) { row.forEach(function (x, j) { if (x !== "") { rows = i + 1; cols = Math.max(cols, j + 1); } }); });
  return { rows: rows, cols: cols, values: v.slice(0, rows).map(function (row) { return row.slice(0, cols); }) };
}

/** ข้อมูลแท็บ รูปแบบเดียวกับสคริปต์ที่อ่านชีต (lib/rehabSheetScript.ts) */
function kinTab(sheet, grid) {
  var r = sheet.getRange(1, 1, grid.rows, grid.cols), colors = ["#ffffff"];
  return {
    gid: String(sheet.getSheetId()), name: sheet.getName(), values: grid.values,
    bg: r.getBackgrounds().map(function (row) { return row.map(function (c) { var i = colors.indexOf(c); return i < 0 ? colors.push(c) - 1 : i; }); }),
    merges: r.getMergedRanges().map(function (m) { return [m.getRow() - 1, m.getColumn() - 1, m.getNumRows(), m.getNumColumns()]; })
  };
}
