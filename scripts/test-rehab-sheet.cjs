// Run with node --test scripts/test-rehab-sheet.cjs. No database or credentials needed.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (mod, fileName) => {
  const code = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
    fileName, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  mod._compile(code.outputText, fileName);
};
const { parseTab, resolve, applySheets, pickCourse, carryName, sheetStarts, opdCard, sameSheetSlot } = require("../lib/rehabSheet");
const { trackRows, scheduleLeft, recordSlot, sheetSessionLabel } = require("../lib/physio");
const { calendarAxis, calendarGroups } = require("../lib/physioLayout");
const date = "2027-01-01";
const values = [["", "01/01/2570"], ["", "IPD"], ["", "T"], ["", "9.00 - 18.00"]];
const cells = [
  "307 Test A", "PMS 10/10 (1)", "307 Test A", "PT 21/30", "(1)", "",
  "202/1 Test B", "pms 5/20 (1)", "202/1 Test B", "PT 5/30", "(1)", "",
];
cells.forEach((value, i) => values.push([(9 + Math.floor(i / 4)) + ":" + String(i % 4 * 15).padStart(2, "0"), value]));
const { days } = parseTab({ gid: "1", name: "", values, bg: values.map(() => ["", "#abcdef"]) });
const course = (id, resident_name, name, total, used = 0) => ({
  id, resident_id: resident_name.slice(-1), resident_name, name, total, used, branch_name: "test",
});
const pt = course("pt", "Test A", "PT", 30, 1);
const pms = course("pms", "Test A", "PMS 10 ครั้ง", 10, 9);
const names = { staff: {}, resident: {}, course: { "A|10": "pt", "A|30|IPD": "pt" },
  split: { "A|30": { IPD: "IPD", OT: "OT" }, "B|30": { IPD: "IPD", PTA: "PTA" } } };
const board = (cases, log = []) => applySheets([{ days, branch: "test", since: date, names }], cases, log, date);

test("service labels and sessions survive import, including an OPD card", () => {
  assert.deepEqual(days[0].appts.map(a => [a.s, a.e, a.service, a.no, a.total]), [
    [540, 570, "PMS", "10", 10], [570, 630, "PT", "21", 30],
    [630, 660, "PMS", "5", 20], [660, 720, "PT", "5", 30],
  ]);
  assert.equal(opdCard("คุณ ทดสอบ ระบบ\nPMS 5/20").service, "PMS");
});

test("no PMS course: ignore a legacy pin to PT and the sole PT fallback", () => {
  const cases = [pt, course("other", "Test A", "PT", 5), course("b", "Test B", "PT", 30)];
  const { placed } = resolve(days, names, cases, undefined, true);
  assert.deepEqual(placed.map(p => [p.course, p.no]), [[null, "10"], ["pt", "21"], [null, "5"], [null, "5"]]);
  assert.equal(placed[3].why, "ยังไม่ได้เลือกคอร์ส");
  const out = board(cases);
  assert.deepEqual(out.blocks.map(b => b.ap.service), ["PMS", "PMS", "PT"]);
  const [row] = trackRows({ ...out, date }, date, date);
  assert.deepEqual([row.time, row.service, row.no, row.n, scheduleLeft(row, 30)], ["09:30", "PT", "21", 2, 9]);
});

test("same-day PMS and PT produce independent appointments and counters", () => {
  const out = board([pt, pms]);
  const rows = trackRows({ ...out, date }, date, date);
  assert.deepEqual(rows.map(x => [x.caseId, x.time, x.service, x.no]), [
    ["pms", "09:00", "PMS", "10"], ["pt", "09:30", "PT", "21"],
  ]);
  const starts = sheetStarts(days, names, [{ ...pt, used: 0 }, { ...pms, used: 0 }], undefined, date);
  assert.equal(starts.get("pt").used, 20);
  assert.equal(starts.get("pms").used, 9);
  assert.equal(carryName("IPD", 20, "PMS"), "PMS 20 ครั้ง");
});

test("equal totals, stale pins, ambiguous courses and unlabelled legacy cards", () => {
  const a = days[0].appts[0], same = { ...pt, total: 10 };
  const pick = (list, service, map = names) => pickCourse(list, map, "A", { ...a, service });
  assert.equal(pick([pms, same], "PMS").course.id, "pms");
  assert.equal(pick([pms, same], "PT").course.id, "pt");
  assert.equal(pick([pms], undefined).course, null);
  assert.equal(pick([{ ...pms, total: 20 }], "PMS").course, null);
  const list = [pms, same, { ...pms, id: "second" }];
  const pending = pick(list, "PMS");
  assert.equal(pending.course, null);
  assert.deepEqual(pending.options.map(c => c.id), ["pms", "second"]);
  assert.equal(pick(list, "PMS", { ...names, course: { [pending.key]: "second" } }).course.id, "second");
});

test("a completed PMS session cannot hide a pending PT or vice versa", () => {
  const log = { resident_id: "A", date, course_id: null };
  for (const service of ["PT", "PMS"]) {
    const out = board([course("inactive", "Test A", "PMS", 15)], [{ ...log, service }]);
    const visible = out.blocks.filter(b => b.ap.room === "307");
    assert.deepEqual(visible.map(b => b.ap.service), [service === "PT" ? "PMS" : "PT"]);
  }
});

test("the form shows the clicked sheet count even if the course has only used two sessions", () => {
  const out = board([{ ...pt, used: 2 }]);
  const c = out.cases[0];
  assert.equal(c.used, 2);
  assert.equal(sheetSessionLabel(recordSlot(c, date)), "PT 21/30");
  const legacySecond = { cell: "C11", no: "21", total: 30, nth: 2 };
  const other = { sheet_slot: { [date]: { cell: "C9", no: "19", total: 30 } } };
  assert.equal(sheetSessionLabel(recordSlot(other, date, legacySecond)), "21/30");
  assert.equal(sheetSessionLabel(out.blocks.find(b => b.ap.room === "307").ap), "PMS 10/10");
});

test("stale count, service and total cannot be submitted against a changed cell", () => {
  const a = days[0].appts[1];
  assert.ok(sameSheetSlot(a, a));
  for (const change of [{ no: "19" }, { total: 60 }, { service: "PMS" }]) {
    assert.equal(sameSheetSlot(a, { ...a, ...change }), false);
  }
  assert.equal(pickCourse([pt], names, "A", { total: 10, unit: "IPD" }).course, null);
});

test("legacy records without cell ids do not remove PMS or move a completed PT off its sheet column", () => {
  const log = [2, 3, 4].map(n => ({ id: String(n), course_id: "pt", by_id: "recorder", author: "Staff",
    resident_id: "A", date, at: "17:1" + n, title: "ครั้งที่ " + n + "/30" }));
  const out = board([{ ...pt, used: 4 }], log);
  const d = { ...out, date, log, therapists: [] };
  assert.ok(out.blocks.some(b => b.ap.service === "PMS" && b.s === 540));
  const row = trackRows(d, date, date, true).find(r => r.time === "09:30");
  assert.deepEqual([row.status, row.therapistId, row.service, row.no], ["done", "nick:T", "PT", "21"]);
  assert.equal(trackRows(d, date, date)[0].therapistId, "recorder");
});

test("stacks stretch only busy minutes and keep click targets aligned", () => {
  const range = { s: 990, e: 1079, height: 310 };
  const axis = calendarAxis(480, 1200, 96, [range, { ...range, height: 180 }]);
  assert.equal(axis.top(990), 816);
  assert.ok(Math.abs(axis.height(990, 89) - 310) < 0.001);
  assert.equal(Math.round(axis.height(1080, 60)), 96);
  for (let m = 480; m < 1200; m += 15) assert.equal(axis.slotAt(axis.top(m)), m);
  assert.equal(axis.slotAt(-1), 480);
  assert.equal(axis.slotAt(axis.total), 1185);
  assert.equal(calendarAxis(480, 1200, 96, []).total, 1152);
});

test("overlapping sheet and recorded visits share one group, adjacent visits remain separate", () => {
  const groups = calendarGroups([
    { id: "sheet", s: 980, e: 1000 },
    { id: "a", s: 960, e: 1020 },
    { id: "b", s: 975, e: 1010 },
    { id: "c", s: 1010, e: 1050 },
    { id: "next", s: 1050, e: 1110 },
    { id: "no time", s: NaN, e: NaN },
  ]);
  assert.deepEqual(groups.map(g => [g.s, g.e, g.items.map(x => x.id)]), [
    [960, 1050, ["a", "b", "sheet", "c"]], [1050, 1110, ["next"]],
  ]);
  const dense = calendarGroups(Array.from({ length: 30 }, (_, i) => ({ s: 960 + i, e: 1000 + i })));
  assert.equal(dense.length, 1);
  assert.equal(dense[0].items.length, 30);
});

test("standalone logs keep the recorded time and session without inventing an appointment", () => {
  const log = [{ id: "entry", course_id: "pt", by_id: "staff", date, at: "16:41", title: "PT ครั้งที่ 12/30" }];
  const [row] = trackRows({ cases: [], date, log }, date, date, true);
  assert.deepEqual([row.recordedOnly, row.time, row.no, row.sheetTotal], [true, "16:41", "12", 30]);
});
