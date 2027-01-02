// Run with node --test scripts/test-opd-sheet.cjs. Google Sheet is simulated. No database, network or credentials needed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
require.extensions[".ts"] = (mod, fileName) => mod._compile(ts.transpileModule(fs.readFileSync(fileName, "utf8"), { fileName, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, fileName);
const { readAdd, planAdd, publicDay } = require("../lib/opdSheet");
const { parseTab } = require("../lib/rehabSheet");

const KEY = "k".repeat(40), NOW = "2027-01-02 12:00";
/** แท็บจำลอง 2 วัน: A = เวลา · วันที่ 4: B Nan (OPD) C Boy (IPD) · วันที่ 5: D Nan หยุด E Nan2 */
function grid() {
  const v = [["", "จันทร์ 4/1/2570", "", "อังคาร 5/1/2570", ""], ["", "OPD", "IPD", "OPD", "OPD"], ["", "Nan", "Boy", "Nan", "May"], ["", "9.00 - 18.00", "9.00 - 18.00", "OFF", "9.00 - 18.00"]];
  for (let m = 480; m < 1200; m += 15) v.push([`${Math.floor(m / 60)}.${String(m % 60).padStart(2, "0")}`, "", "", "", ""]);
  const put = (c, m, ...t) => t.forEach((x, i) => { v[4 + (m - 480) / 15 + i][c] = x; });
  put(1, 600, "คุณ เดิม อยู่แล้ว\nPT 2/10\nOPD");
  put(1, 720, "ประชุมทีม");
  put(2, 600, "307 สมชาย ใจดี", "PT 3/30");
  return v;
}
/** Google Sheet จำลองเท่าที่สคริปต์ใช้ */
function gas(values, merges = []) {
  const props = { KIN_SHEET: "S", KIN_WRITE_KEY: KEY }, writes = [];
  const col = (c) => String.fromCharCode(64 + c);
  const sheet = {
    getSheetId: () => 7, getName: () => "4 ม.ค. 70 - 5 ม.ค. 70", isSheetHidden: () => false, getMaxRows: () => values.length, getMaxColumns: () => values[0].length,
    getRange(r, c, h = 1, w = 1) {
      const map = (f) => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => f(r + i - 1, c + j - 1)));
      return {
        getDisplayValues: () => map((i, j) => values[i][j]), getDisplayValue: () => values[r - 1][c - 1], getValues: () => map((i, j) => values[i][j]), getValue: () => values[r - 1][c - 1],
        getFormulas: () => map(() => ""), getBackgrounds: () => map(() => "#ffffff"), getCell: () => sheet.getRange(r, c), getA1Notation: () => col(c) + r,
        setValue: (x) => { writes.push([r, c, x]); values[r - 1][c - 1] = x; }, merge: () => merges.push([r - 1, c - 1, h, w]),
        getMergedRanges: () => merges.filter((m) => m[0] < r - 1 + h && m[0] + m[2] > r - 1 && m[1] < c - 1 + w && m[1] + m[3] > c - 1).map((m) => ({ getRow: () => m[0] + 1, getColumn: () => m[1] + 1, getNumRows: () => m[2], getNumColumns: () => m[3] })),
      };
    },
  };
  const ss = { getSheets: () => [sheet], getId: () => "S", getUrl: () => "u", getName: () => "n" };
  const ctx = { console, SpreadsheetApp: { openById: () => ss, flush() {} }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, x) => { props[k] = x; }, deleteProperty: (k) => { delete props[k]; }, getProperties: () => ({ ...props }) }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ setMimeType: () => t }) } };
  vm.runInNewContext(fs.readFileSync(__dirname + "/kin-opd-sheet-writer.gs", "utf8"), ctx);
  return { ctx, writes, props, values, merges, post: (b) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ key: KEY, ...b }) } })) };
}
const body = (x = {}) => ({ requestId: "req-0000000000001", date: "2027-01-04", start: "13:00", minutes: 60, therapist: "Nan", patient: "มานี มีสุข", service: "PT", no: 1, total: 10, note: "", ...x });
const add = (x) => { const a = readAdd(body(x), NOW); assert.ok(!a.error, a.error); return a; };
const tabOf = (g, date = "2027-01-04") => g.post({ op: "read", date, requestId: "read-000000000001" }).tab;

test("adds into empty cells only, and KIN Care reads the same appointment back", () => {
  const g = gas(grid()), was = JSON.stringify(g.values), a = add(), plan = planAdd(tabOf(g), a);
  assert.equal(plan.cell, "B25");
  const r = g.post({ op: "add", requestId: a.requestId, sig: "s", plan });
  assert.equal(r.ok, true);
  assert.deepEqual(g.writes, [[25, 2, "คุณ มานี มีสุข\nPT 1/10\nOPD"]]);
  const got = parseTab(r.tab).days[0].appts.find((x) => x.cell === "B25");
  assert.deepEqual([got.nick, got.s, got.e, got.name, got.service, got.no, got.total, got.opd], ["Nan", 780, 840, "คุณ มานี มีสุข", "PT", "1", 10, true]);
  g.values[24][1] = "";
  assert.equal(JSON.stringify(g.values), was);
});

test("skips a tab only when its name clearly covers other days", () => {
  const { kinOther } = gas(grid()).ctx, d = [2027, 1, 4];
  for (const [name, other] of [["3 ม.ค 70 - 9 ม.ค 70", false], ["4 ม.ค. 70 - 5 ม.ค. 70", false], ["10 ม.ค 70 - 16 ม.ค 70", true], ["27 ธ.ค 69 - 2 ม.ค 70", true], ["28 มี.ค 2570 - 3 เม.ย 2570", true], ["31 ม.ค 70", false], ["ตารางรวม", false], ["9 ม.ค 70 - 3 ม.ค 70", false]]) assert.equal(kinOther(name, d), other, name);
});

test("same requestId is never written twice", () => {
  const g = gas(grid()), a = add(), plan = planAdd(tabOf(g), a);
  g.post({ op: "add", requestId: a.requestId, sig: "s", plan });
  assert.deepEqual(g.post({ op: "read", date: a.date, requestId: a.requestId }).done, { cell: "B25", sig: "s" });
  assert.deepEqual(g.post({ op: "add", requestId: a.requestId, sig: "s", plan }).done, { cell: "B25", sig: "s" });
  assert.equal(g.writes.length, 1);
});

test("someone edits the sheet between reading and writing: nothing is written", () => {
  for (const [edit, code] of [[(g) => { g.values[26][1] = "307 คนใหม่"; }, "taken"], [(g) => g.merges.push([25, 1, 2, 1]), "taken"], [(g) => { g.values[2][1] = "Boy"; }, "changed"], [(g) => g.values.splice(10, 0, ["", "", "", "", ""]), "changed"]]) {
    const g = gas(grid()), a = add(), plan = planAdd(tabOf(g), a);
    edit(g);
    assert.equal(g.post({ op: "add", requestId: a.requestId, sig: "s", plan }).code, code);
    assert.equal(g.writes.length, 0);
  }
});

test("refuses busy, off, out of hours, unknown day or therapist, and unreadable cards", () => {
  const code = (x) => planAdd(tabOf(gas(grid())), add(x)).code;
  assert.equal(code({ start: "10:00" }), "taken");
  assert.equal(code({ start: "09:15" }), "taken");
  assert.equal(code({ start: "11:30" }), "taken");
  assert.equal(code({ start: "08:00" }), "off_hours");
  assert.equal(code({ start: "17:30" }), "off_hours");
  assert.equal(code({ date: "2027-01-05" }), "off");
  assert.equal(code({ date: "2027-01-06" }), "no_day");
  assert.equal(code({ therapist: "Nobody" }), "no_therapist");
  assert.equal(code({ patient: "John Smith" }), "unreadable");
  assert.equal(planAdd(tabOf(gas(grid())), add({ start: "11:00" })).cell, "B17");
});

test("every length and free slot reads back exactly", () => {
  for (let minutes = 15; minutes <= 120; minutes += 15) for (const no of [null, 2]) {
    const plan = planAdd(tabOf(gas(grid())), add({ minutes, no, total: no && 10, service: "PMS", note: "มาครั้งแรก" }));
    assert.equal(plan.rows, minutes / 15, plan.error);
  }
});

test("input checks", () => {
  for (const x of [{ requestId: "1" }, { date: "2027-02-30" }, { date: "2569-01-04" }, { date: "2027-01-02", start: "11:45" }, { start: "13:10" }, { minutes: 50 }, { minutes: 135 }, { service: "X" }, { no: 1, total: null }, { no: 11 }, { note: "โทร 081-234-5678" }, { note: "1/5" }, { patient: "" }])
    assert.equal(readAdd(body(x), NOW).code, "invalid", JSON.stringify(x));
});

test("wrong key does nothing, and memos or other work are not shared", () => {
  const g = gas(grid());
  assert.equal(g.post({ key: "x", op: "read", date: "2027-01-04", requestId: "read-000000000001" }).code, "unauthorized");
  const out = JSON.stringify(publicDay(parseTab(tabOf(g)).days[0]));
  assert.ok(!out.includes("ประชุม") && !out.includes("memo"));
});
