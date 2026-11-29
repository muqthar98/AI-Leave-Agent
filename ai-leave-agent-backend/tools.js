import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Data files (employees.json, balances.json, holidays.json, policy.md) sit
// directly next to this file in ai-leave-agent-backend/, not in a data/ subfolder.
const DATA_DIR = __dirname;

const employeesPath = path.join(DATA_DIR, "employees.json");
const balancesPath = path.join(DATA_DIR, "balances.json");
const holidaysPath = path.join(DATA_DIR, "holidays.json");
const policyPath = path.join(DATA_DIR, "policy.md");

function readJSON(p) {
  return JSON.parse(fs.readFileSync(p, "utf8"));
}
function writeJSON(p, data) {
  fs.writeFileSync(p, JSON.stringify(data, null, 2));
}

function getEmployee(employeeId) {
  const employees = readJSON(employeesPath);
  const emp = employees[employeeId];
  if (!emp) throw new Error(`Unknown employee id: ${employeeId}`);
  return { id: employeeId, ...emp };
}

/** Count working days (Mon-Fri, excluding that employee's location holidays) between two ISO dates, inclusive. */
function countWorkingDays(startDate, endDate, holidaysForLocation) {
  const holidaySet = new Set(holidaysForLocation.map((h) => h.date));
  const start = new Date(startDate + "T00:00:00Z");
  const end = new Date(endDate + "T00:00:00Z");
  if (end < start) throw new Error("endDate must not be before startDate");

  let count = 0;
  const cursor = new Date(start);
  while (cursor <= end) {
    const day = cursor.getUTCDay(); // 0 = Sun, 6 = Sat
    const iso = cursor.toISOString().slice(0, 10);
    if (day !== 0 && day !== 6 && !holidaySet.has(iso)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

// ---- Tool implementations ----

export function getLeaveBalance({ employeeId }) {
  const emp = getEmployee(employeeId);
  const balances = readJSON(balancesPath);
  const bal = balances[employeeId];
  if (!bal) throw new Error(`No balance record for ${employeeId}`);
  return { employeeId, name: emp.name, balances: bal };
}

export function getHolidays({ location, year, month }) {
  const holidays = readJSON(holidaysPath);
  const list = holidays[location];
  if (!list) throw new Error(`No holiday calendar for location: ${location}`);
  return list.filter((h) => {
    if (year && !h.date.startsWith(String(year))) return false;
    if (month && h.date.slice(5, 7) !== String(month).padStart(2, "0")) return false;
    return true;
  });
}

export function getLeavePolicy({ topic }) {
  const full = fs.readFileSync(policyPath, "utf8");
  if (!topic) return full;
  const lines = full.split("\n");
  const hits = lines.filter((l) => l.toLowerCase().includes(topic.toLowerCase()));
  return hits.length ? hits.join("\n") : full;
}

/**
 * Computes what a leave request would cost, without applying it.
 * Used by the agent to show the employee a preview before confirming.
 */
export function previewLeave({ employeeId, leaveType, startDate, endDate }) {
  const emp = getEmployee(employeeId);
  const balances = readJSON(balancesPath);
  const holidays = readJSON(holidaysPath)[emp.location] || [];
  const bal = balances[employeeId];
  if (!bal) throw new Error(`No balance record for ${employeeId}`);
  if (!(leaveType in bal)) throw new Error(`Unknown leave type: ${leaveType}`);

  const days = countWorkingDays(startDate, endDate, holidays);
  const remainingAfter = bal[leaveType] - days;

  return {
    employeeId,
    name: emp.name,
    leaveType,
    startDate,
    endDate,
    workingDaysCharged: days,
    currentBalance: bal[leaveType],
    remainingAfter,
    sufficientBalance: remainingAfter >= 0,
  };
}

/**
 * Actually deducts the balance and records the leave.
 * This function performs a real state change and must only be invoked
 * by the agent runtime AFTER the human employee has explicitly confirmed.
 */
export function applyLeave({ employeeId, leaveType, startDate, endDate, reason }) {
  const preview = previewLeave({ employeeId, leaveType, startDate, endDate });
  if (!preview.sufficientBalance) {
    throw new Error(
      `Cannot apply: insufficient ${leaveType} balance. ` +
        `Requested ${preview.workingDaysCharged} day(s), but only ${preview.currentBalance} available.`
    );
  }

  const balances = readJSON(balancesPath);
  balances[employeeId][leaveType] = preview.remainingAfter;
  writeJSON(balancesPath, balances);

  const record = {
    employeeId,
    leaveType,
    startDate,
    endDate,
    workingDaysCharged: preview.workingDaysCharged,
    reason: reason || null,
    appliedAt: new Date().toISOString(),
    remainingBalance: preview.remainingAfter,
  };

  const ledgerPath = path.join(DATA_DIR, "leave_ledger.json");
  const ledger = fs.existsSync(ledgerPath) ? readJSON(ledgerPath) : [];
  ledger.push(record);
  writeJSON(ledgerPath, ledger);

  return record;
}
