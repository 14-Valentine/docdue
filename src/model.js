export const DEMO_TODAY = '2027-05-06';
export const MAX_BUDGET = 999999999999.99;
export const RECORDS_PAGE_SIZE = 50;
export const BRANCHES = ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'];
export const RECIPIENTS = [{ id: 'a', name: 'ผู้ดูแล A' }, { id: 'b', name: 'ผู้ดูแล B' }];
export const STATUS = {
  normal: { label: 'ยังไม่ถึงช่วงเตือน', short: 'ปกติ', tone: 'green' },
  soon: { label: 'ใกล้หมดอายุ', short: 'ใกล้หมดอายุ', tone: 'amber' },
  expired: { label: 'หมดอายุ', short: 'หมดอายุ', tone: 'red' },
  undated: { label: 'ไม่มีวันหมดอายุ', short: 'ไม่มีวันหมดอายุ', tone: 'slate' },
};

export function formatDate(value) {
  if (!value) return '—';
  return `${value.slice(-2)}/${value.slice(-5, -3)}/${value.slice(0, -6)}`;
}

export function formatDocumentTitle(record) {
  const company = typeof record?.companyName === 'string' ? record.companyName.trim() : '';
  const name = typeof record?.name === 'string' ? record.name.trim() : '';
  if (company && name) return `${company} — ${name}`;
  return name || company;
}

const THAI_DATE_TIME_FORMAT = new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: 'Asia/Bangkok', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function formatThaiDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : THAI_DATE_TIME_FORMAT.format(date);
}

const BUDGET_FORMAT_0 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const BUDGET_FORMAT_2 = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DAY_MS_CACHE = new Map();
const DAY_MS_CACHE_LIMIT = 512;

function budgetFormatter(decimals) {
  return decimals === 0 ? BUDGET_FORMAT_0 : BUDGET_FORMAT_2;
}

function parsedDayMs(value) {
  const key = String(value);
  if (DAY_MS_CACHE.has(key)) return DAY_MS_CACHE.get(key);
  const parsed = Date.parse(`${key}T00:00:00Z`);
  if (DAY_MS_CACHE.size >= DAY_MS_CACHE_LIMIT) DAY_MS_CACHE.clear();
  DAY_MS_CACHE.set(key, parsed);
  return parsed;
}

export function formatBudget(value) {
  if (value === '' || value === undefined || value === null || (typeof value === 'string' && !value.trim())) return '';
  const num = Number(value);
  if (!Number.isFinite(num)) return '';
  return budgetFormatter(Number.isInteger(num) ? 0 : 2).format(num);
}

function budgetToSatang(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parts = String(value).trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!parts) return null;
  return BigInt(parts[1]) * 100n + BigInt((parts[2] || '').padEnd(2, '0'));
}

export function formatBudgetSatang(satang) {
  const fraction = satang % 100n;
  const decimals = fraction === 0n ? 0 : 2;
  return budgetFormatter(decimals).formatToParts(satang / 100n).map(part =>
    part.type === 'fraction' ? String(fraction).padStart(2, '0') : part.value
  ).join('');
}

export function daysLeft(endDate, today = DEMO_TODAY) {
  return Math.round((parsedDayMs(endDate) - parsedDayMs(today)) / 86400000);
}

export function getStatus(record, today = DEMO_TODAY) {
  if (record.expiryMode === 'undated') return 'undated';
  const remaining = daysLeft(record.endDate, today);
  if (remaining < 0) return 'expired';
  const threshold = record.notify ? Math.max(...record.reminderDays, 0) : 30;
  return remaining <= threshold ? 'soon' : 'normal';
}

export function isNotStarted(record, today = DEMO_TODAY) {
  if (!record || record.expiryMode === 'undated' || (record.lifecycle && record.lifecycle !== 'active')) return false;
  if (typeof record.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.startDate)) return false;
  return typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today) && record.startDate > today;
}

export function summarize(records, today = DEMO_TODAY, index = null) {
  return records.reduce((totals, record) => {
    totals.total += 1;
    totals[index?.get(record.id)?.status ?? getStatus(record, today)] += 1;
    return totals;
  }, { total: 0, normal: 0, soon: 0, expired: 0, undated: 0 });
}

export function startYear(date) {
  if (typeof date !== 'string' || !/^[+-]?\d{4,}-\d{2}-\d{2}$/.test(date)) return '';
  const year = Number(date.slice(0, -6));
  return Number.isSafeInteger(year) && year < 2400 ? year + 543 : '';
}

export function documentTypeKey(value) {
  return (value || '').trim().toLocaleLowerCase('th');
}

export function buildRecordIndex(records, today = DEMO_TODAY) {
  const index = new Map();
  for (const record of records) {
    const status = getStatus(record, today);
    index.set(record.id, {
      status,
      days: record.expiryMode === 'undated' ? null : daysLeft(record.endDate, today),
      searchKey: `${record.companyName || ''} ${record.documentNumber || ''} ${record.name} ${record.detail}`.toLocaleLowerCase('th'),
      year: String(startYear(record.startDate)),
      typeKey: documentTypeKey(record.documentType),
    });
  }
  return index;
}

export function buildRecipientMap(people) {
  const map = new Map();
  for (const person of Array.isArray(people) ? people : []) {
    if (person && person.id !== undefined && person.id !== null) map.set(person.id, person.name);
  }
  return map;
}

export function paginateRecords(records, requestedPage = 1, pageSize = RECORDS_PAGE_SIZE) {
  const list = Array.isArray(records) ? records : [];
  const size = Math.max(1, Math.trunc(Number(pageSize)) || RECORDS_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(Math.max(1, Math.trunc(Number(requestedPage)) || 1), pageCount);
  const start = (page - 1) * size;
  return { page, pageCount, total: list.length, records: list.slice(start, start + size) };
}

export function syncRecordsPage(state, filterKey) {
  return state && state.filterKey === filterKey ? state : { filterKey, page: 1 };
}

export function resolveRecordsPage(state, filterKey, pageCount = 1) {
  const requested = syncRecordsPage(state, filterKey).page;
  return Math.min(Math.max(1, Math.trunc(Number(requested)) || 1), Math.max(1, Math.trunc(Number(pageCount)) || 1));
}

export function clampRecordsPageState(state, filterKey, pageCount = 1) {
  const synced = syncRecordsPage(state, filterKey);
  const page = resolveRecordsPage(synced, filterKey, pageCount);
  return synced.page === page ? synced : { ...synced, page };
}

export const MAX_REMINDER_ROUNDS = 100;

export function toggleReminderDay(days, day) {
  const list = Array.isArray(days) ? days : [];
  if (list.includes(day)) return { days: list.filter(item => item !== day), error: '' };
  if (list.length >= MAX_REMINDER_ROUNDS) return { days: list, error: 'เลือกรอบแจ้งเตือนได้สูงสุด 100 รอบ' };
  return { days: [...list, day], error: '' };
}

const DRAFT_FIELDS = ['companyName', 'documentNumber', 'documentType', 'location', 'budget', 'name', 'detail', 'branch', 'startDate', 'endDate', 'notify', 'reminderDays', 'recipientIds'];

function normalizedDraftArray(field, value) {
  if (!Array.isArray(value)) return [];
  const unique = Array.from(new Set(value));
  return field === 'reminderDays' ? unique.sort((a, b) => a - b) : unique.sort();
}

export function snapshotRecordDraft(draft) {
  const snapshot = {};
  for (const field of DRAFT_FIELDS) {
    const value = draft?.[field];
    if (field === 'reminderDays' || field === 'recipientIds') snapshot[field] = normalizedDraftArray(field, value);
    else if (field === 'budget') snapshot[field] = value === undefined || value === null ? '' : String(value);
    else if (field === 'notify') snapshot[field] = Boolean(value);
    else snapshot[field] = value === undefined || value === null ? '' : value;
  }
  snapshot.expiryMode = draft?.expiryMode === 'undated' ? 'undated' : 'dated';
  return snapshot;
}

export function isRecordDraftDirty(draft, initialSnapshot, extraDay = '', attachmentChange = null) {
  if (extraDay !== '' || attachmentChange !== null) return true;
  if (!initialSnapshot) return false;
  const current = snapshotRecordDraft(draft);
  for (const field of DRAFT_FIELDS) {
    const left = current[field];
    const right = initialSnapshot[field];
    if (Array.isArray(left) || Array.isArray(right)) {
      if (!Array.isArray(left) || !Array.isArray(right)) return true;
      const leftNormalized = normalizedDraftArray(field, left);
      const rightNormalized = normalizedDraftArray(field, right);
      if (leftNormalized.length !== rightNormalized.length) return true;
      for (let index = 0; index < leftNormalized.length; index += 1) {
        if (leftNormalized[index] !== rightNormalized[index]) return true;
      }
    } else if (left !== right) return true;
  }
  return current.expiryMode !== initialSnapshot.expiryMode;
}

export function documentTypesFromRecords(records) {
  const values = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const type = typeof record?.documentType === 'string' ? record.documentType.trim() : '';
    const key = documentTypeKey(type);
    if (key && !values.has(key)) values.set(key, type);
  }
  return [...values.values()].sort((a, b) => a.localeCompare(b, 'th'));
}

function upsertDocuments(records, incoming) {
  let next = records;
  for (const record of incoming) {
    const index = next.findIndex(item => item.id === record.id);
    next = index === -1 ? [...next, record] : next.map((item, itemIndex) => itemIndex === index ? record : item);
  }
  return next;
}

export function mergeDocumentRecords(currentRecords, delta, fallbackId = '') {
  const list = Array.isArray(currentRecords) ? currentRecords : [];
  const incoming = [];
  const seen = new Set();
  for (const record of [delta?.record, ...(Array.isArray(delta?.records) ? delta.records : [])]) {
    if (record && typeof record.id === 'string' && record.id && !seen.has(record.id)) {
      seen.add(record.id);
      incoming.push(record);
    }
  }
  if (delta?.operation === 'close') {
    const removedId = typeof delta.removedId === 'string' && delta.removedId ? delta.removedId : fallbackId;
    return removedId ? list.filter(record => record.id !== removedId) : list;
  }
  if (delta?.operation === 'renew') {
    const previousId = typeof delta.previousId === 'string' && delta.previousId ? delta.previousId : '';
    const base = previousId ? list.filter(record => record.id !== previousId) : list;
    return upsertDocuments(base, incoming);
  }
  if (incoming.length) return upsertDocuments(list, incoming);
  if (delta?.operation === 'update' && fallbackId) return list.filter(record => record.id !== fallbackId);
  return list;
}

export function lazyDraftSnapshot(draft, snapshot) {
  return snapshot === undefined ? JSON.stringify(draft) : snapshot;
}

export function isDraftDirty(draftSnapshot, initialSnapshot, extraDay = '', attachmentChange = null) {
  return draftSnapshot !== initialSnapshot || extraDay !== '' || attachmentChange !== null;
}

const openModalNodes = new Set();
const modalHostListeners = new Set();

export function currentModalHost() {
  let host = null;
  for (const node of openModalNodes) {
    if (!node) continue;
    if (node.isConnected === false) {
      openModalNodes.delete(node);
      continue;
    }
    if (node.open) host = node;
  }
  return host;
}

export function subscribeModalHost(listener) {
  modalHostListeners.add(listener);
  listener(currentModalHost());
  return () => modalHostListeners.delete(listener);
}

export function setModalOpen(node, open) {
  if (!node) return;
  if (open) {
    openModalNodes.delete(node);
    openModalNodes.add(node);
  } else {
    openModalNodes.delete(node);
  }
  const host = currentModalHost();
  for (const listener of modalHostListeners) listener(host);
}

export function collectAddedDialogs(nodes) {
  const dialogs = [];
  const seen = new Set();
  const add = dialog => {
    if (!seen.has(dialog)) { seen.add(dialog); dialogs.push(dialog); }
  };
  for (const node of nodes || []) {
    if (!node || node.nodeType !== 1) continue;
    if (node.matches?.('dialog')) add(node);
    for (const dialog of node.querySelectorAll?.('dialog') || []) add(dialog);
  }
  return dialogs;
}

export function observeDialogs({ root, observer, document: doc, onDialogs }) {
  const observedDialogs = new WeakSet();
  const observeDialog = dialog => {
    if (observedDialogs.has(dialog)) return;
    observedDialogs.add(dialog);
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
  };
  const reportHost = () => onDialogs(Array.from(doc.querySelectorAll('dialog[open]')).at(-1) || null);
  const handleMutations = mutations => {
    for (const mutation of mutations) {
      if (mutation.type !== 'childList') continue;
      collectAddedDialogs(mutation.addedNodes).forEach(observeDialog);
    }
    doc.querySelectorAll('dialog').forEach(observeDialog);
    reportHost();
  };
  observer.observe(root, { childList: true, subtree: true });
  doc.querySelectorAll('dialog').forEach(observeDialog);
  reportHost();
  return handleMutations;
}

const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const THAI_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

export function formatExpiryMonth(monthKey, full = false) {
  if (typeof monthKey !== 'string' || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || '';
  const year = Number(monthKey.slice(0, 4));
  const monthIndex = Number(monthKey.slice(5, 7)) - 1;
  if (monthIndex < 0 || monthIndex > 11) return monthKey;
  const beYear = year < 2400 ? year + 543 : year;
  if (full) return `${THAI_MONTHS_FULL[monthIndex]} ${beYear}`;
  return `${THAI_MONTHS_SHORT[monthIndex]} ${String(beYear).slice(-2)}`;
}

export function getAlertRisks(record, readyRecipientIds = null) {
  if (!record || record.expiryMode === 'undated') return { notifyOff: false, recipientIssue: false };
  if (!record.notify) return { notifyOff: true, recipientIssue: false };
  const ids = Array.isArray(record.recipientIds) ? record.recipientIds : [];
  const recipientIssue = !ids.length || (readyRecipientIds instanceof Set && ids.some(id => !readyRecipientIds.has(id)));
  return { notifyOff: false, recipientIssue };
}

export function summarizeRisks(records, readyRecipientIds = null) {
  return records.reduce((totals, record) => {
    const risk = getAlertRisks(record, readyRecipientIds);
    if (risk.notifyOff) totals.notifyOff += 1;
    if (risk.recipientIssue) totals.recipientIssue += 1;
    totals.total = totals.notifyOff + totals.recipientIssue;
    return totals;
  }, { notifyOff: 0, recipientIssue: 0, total: 0 });
}

export function summarizeBudgets(records, today = DEMO_TODAY, index = null) {
  let totalBudgetSatang = 0n;
  let budgetedCount = 0;
  let urgentBudgetSatang = 0n;
  let urgentBudgetedCount = 0;
  for (const record of records) {
    const satang = budgetToSatang(record.budget);
    if (satang === null) continue;
    totalBudgetSatang += satang;
    budgetedCount += 1;
    if (['expired', 'soon'].includes(index?.get(record.id)?.status ?? getStatus(record, today))) {
      urgentBudgetSatang += satang;
      urgentBudgetedCount += 1;
    }
  }
  return {
    totalBudgetSatang,
    budgetedCount,
    urgentBudgetSatang,
    urgentBudgetedCount,
    totalRecords: records.length,
  };
}

export function buildExpiryTimeline(records, today = DEMO_TODAY, months = 6, index = null) {
  const base = typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : DEMO_TODAY;
  const startYearNum = Number(base.slice(0, 4));
  const startMonthNum = Number(base.slice(5, 7)) - 1;
  const count = Math.max(1, Math.min(12, Math.trunc(months) || 6));
  const buckets = new Map();
  const ordered = [];
  for (let offset = 0; offset < count; offset += 1) {
    const date = new Date(Date.UTC(startYearNum, startMonthNum + offset, 1));
    const key = `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    const entry = { key, shortLabel: formatExpiryMonth(key, false), label: formatExpiryMonth(key, true), count: 0, budgetSatang: 0n, urgentCount: 0 };
    buckets.set(key, entry);
    ordered.push(entry);
  }
  for (const record of records) {
    if (record.expiryMode === 'undated' || typeof record.endDate !== 'string') continue;
    const bucket = buckets.get(record.endDate.slice(0, 7));
    if (!bucket) continue;
    bucket.count += 1;
    if (['expired', 'soon'].includes(index?.get(record.id)?.status ?? getStatus(record, base))) bucket.urgentCount += 1;
    bucket.budgetSatang += budgetToSatang(record.budget) ?? 0n;
  }
  return ordered;
}

export function filterRecords(records, { branch = '', year = '', documentType = '', status = '', risk = '', expiryMonth = '', readyRecipientIds = null, search = '', from = '', to = '', dateField = 'endDate', sort = 'asc', today = DEMO_TODAY, index = null, skipSort = false } = {}) {
  const query = search.trim().toLocaleLowerCase('th');
  const yearQuery = year ? String(year) : '';
  const typeQuery = documentType ? documentTypeKey(documentType) : '';
  const filtered = records.filter(record => {
    const cached = index?.get(record.id);
    const recordStatus = cached?.status ?? getStatus(record, today);
    const statusMatch = !status || (status === 'urgent' ? (recordStatus === 'expired' || recordStatus === 'soon') : recordStatus === status);
    const recordRisk = risk ? getAlertRisks(record, readyRecipientIds) : null;
    const riskMatch = !risk || (risk === 'notify_off' ? recordRisk.notifyOff : risk === 'recipient_issue' ? recordRisk.recipientIssue : true);
    const monthMatch = !expiryMonth || (record.expiryMode !== 'undated' && typeof record.endDate === 'string' && record.endDate.slice(0, 7) === expiryMonth);
    const dateValue = dateField === 'startDate' ? record.startDate : (record.expiryMode === 'undated' ? '' : record.endDate);
    const dateMatch = !(from || to) || (Boolean(dateValue) && (!from || dateValue >= from) && (!to || dateValue <= to));
    return (
      (!branch || record.branch === branch) &&
      statusMatch &&
      riskMatch &&
      monthMatch &&
      (!query || (cached?.searchKey ?? `${record.companyName || ''} ${record.documentNumber || ''} ${record.name} ${record.detail}`.toLocaleLowerCase('th')).includes(query)) &&
      (!yearQuery || (cached?.year ?? String(startYear(record.startDate))) === yearQuery) &&
      (!typeQuery || (cached?.typeKey ?? documentTypeKey(record.documentType)) === typeQuery) &&
      dateMatch
    );
  });
  if (skipSort) return filtered;
  return filtered.sort((a, b) => {
    if (a.expiryMode === 'undated') return b.expiryMode === 'undated' ? 0 : 1;
    if (b.expiryMode === 'undated') return -1;
    return (sort === 'asc' ? 1 : -1) * a.endDate.localeCompare(b.endDate);
  });
}

export function isReminderDay(day) {
  return Number.isSafeInteger(day) && day >= 0;
}

export function validateRecord(record, allowedBranches = BRANCHES) {
  const budget = typeof record.budget === 'string' ? record.budget.trim() : record.budget;
  if (budget !== '' && budget !== undefined && budget !== null && (!/^\d{1,12}(\.\d{1,2})?$/.test(String(budget)) || Number(budget) > MAX_BUDGET)) {
    return 'ค่าใช้จ่าย/งบประมาณต้องเป็นตัวเลขตั้งแต่ 0 ถึง 999,999,999,999.99 และมีทศนิยมไม่เกินสองตำแหน่ง';
  }
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const companyName = typeof record.companyName === 'string' ? record.companyName.trim() : '';
  const documentNumber = typeof record.documentNumber === 'string' ? record.documentNumber.trim() : '';
  const documentType = typeof record.documentType === 'string' ? record.documentType.trim() : '';
  const location = typeof record.location === 'string' ? record.location.trim() : '';
  if (!name || !allowedBranches.includes(record.branch)) return 'กรุณากรอกชื่อเอกสารและเลือกสาขา';
  if (name.length > 150 || companyName.length > 200 || documentNumber.length > 150 || documentType.length > 100 || location.length > 250) return 'ข้อความในบางช่องยาวเกินจำนวนตัวอักษรที่กำหนด';
  const undated = record.expiryMode === 'undated';
  for (const value of undated ? [record.startDate].filter(Boolean) : [record.startDate, record.endDate]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) return 'กรุณาระบุวันที่ให้ถูกต้อง';
    if (Number(value.slice(0, 4)) >= 2400) return 'กรุณาระบุปี ค.ศ. (เช่น 2026 ไม่ใช่ พ.ศ. 2569)';
  }
  if (undated) {
    if (record.endDate || record.notify) {
      return 'รายการที่ไม่มีวันหมดอายุต้องไม่ระบุวันสิ้นสุดหรือการแจ้งเตือน';
    }
    return '';
  }
  if (record.endDate < record.startDate) return 'วันสิ้นสุดต้องไม่น้อยกว่าวันเริ่มต้น';
  if (!Array.isArray(record.reminderDays) || record.reminderDays.length > 100 || record.reminderDays.some(day => !isReminderDay(day))) return 'รอบแจ้งเตือนต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป และเลือกได้สูงสุด 100 รอบ';
  if (record.notify && !record.reminderDays.length) return 'กรุณาเลือกรอบแจ้งเตือนอย่างน้อย 1 รอบ';
  if (record.notify && (!Array.isArray(record.recipientIds) || !record.recipientIds.length)) return 'กรุณาเลือกผู้รับแจ้งเตือนอย่างน้อย 1 คน';
  return '';
}

export const DEMO_RECORDS = [
  { id: 'demo-01', companyName: 'บริษัทตัวอย่าง จำกัด', documentNumber: 'DOC-001', documentType: 'ประกันภัย', location: 'ลานจอดรถชลบุรี', budget: 645.21, name: 'พ.ร.บ.', detail: 'ต่อ พ.ร.บ. รถยนต์', branch: 'ชลบุรี', startDate: '2026-12-12', endDate: '2027-06-05', notify: true, reminderDays: [30, 7], recipientIds: ['a'] },
  { id: 'demo-02', companyName: 'บริษัทกลาง จำกัด', documentNumber: 'DOC-002', documentType: 'ประกันภัย', location: 'สำนักงานนวนคร', budget: 18500, name: 'ประกันภัยรถยนต์', detail: 'ประกันภัยรถส่วนกลาง ชั้น 1', branch: 'นวนคร', startDate: '2026-05-05', endDate: '2027-05-04', notify: true, reminderDays: [30, 7], recipientIds: ['a', 'b'] },
  { id: 'demo-03', companyName: 'บริษัทสุวรรณภูมิ จำกัด', documentNumber: 'DOC-003', documentType: 'ใบอนุญาต', location: 'สำนักงานสุวรรณภูมิ', budget: 5000, name: 'ใบอนุญาตประกอบกิจการ', detail: 'ใบอนุญาตสำนักงานสาขาสุวรรณภูมิ', branch: 'สุวรรณภูมิ', startDate: '2026-05-06', endDate: '2027-05-05', notify: true, reminderDays: [30, 7], recipientIds: ['b'] },
  { id: 'demo-04', companyName: 'บริษัทชลบุรี จำกัด', documentNumber: 'DOC-004', documentType: 'สัญญา', location: 'อาคารสำนักงานชลบุรี', budget: 240000, name: 'สัญญาเช่าอาคาร', detail: 'สัญญาเช่าสำนักงานชลบุรี', branch: 'ชลบุรี', startDate: '2026-05-11', endDate: '2027-05-10', notify: true, reminderDays: [30, 15, 7], recipientIds: ['a'] },
  { id: 'demo-05', companyName: 'บริษัทความปลอดภัย จำกัด', documentNumber: 'DOC-005', documentType: 'ใบรับรอง', location: 'คลังสินค้าสุวรรณภูมิ', budget: 12000, name: 'ใบรับรองความปลอดภัย', detail: 'ตรวจสอบระบบป้องกันอัคคีภัย', branch: 'สุวรรณภูมิ', startDate: '2026-05-16', endDate: '2027-05-15', notify: true, reminderDays: [30, 7], recipientIds: ['b'] },
  { id: 'demo-06', companyName: 'บริษัทไอที จำกัด', documentNumber: 'DOC-006', documentType: 'สัญญา', location: 'สำนักงานนวนคร', budget: 36000, name: 'สัญญาบริการอินเทอร์เน็ต', detail: 'บริการอินเทอร์เน็ตสำนักงาน', branch: 'นวนคร', startDate: '2026-05-26', endDate: '2027-05-25', notify: true, reminderDays: [30, 7], recipientIds: ['a'] },
  { id: 'demo-07', companyName: 'บริษัททรัพย์สิน จำกัด', documentNumber: 'DOC-007', documentType: 'ประกันภัย', location: 'คลังสินค้าชลบุรี', budget: 45000, name: 'ประกันอัคคีภัย', detail: 'ประกันภัยอาคารและทรัพย์สิน', branch: 'ชลบุรี', startDate: '2026-06-21', endDate: '2027-06-20', notify: true, reminderDays: [30, 7], recipientIds: ['a', 'b'] },
  { id: 'demo-08', companyName: 'บริษัทบำรุงรักษา จำกัด', documentNumber: 'DOC-008', documentType: 'สัญญา', location: 'อาคารสำนักงานนวนคร', budget: 28000, name: 'สัญญาบำรุงรักษา', detail: 'บำรุงรักษาเครื่องปรับอากาศ', branch: 'นวนคร', startDate: '2026-07-02', endDate: '2027-07-01', notify: true, reminderDays: [30, 7], recipientIds: ['a'] },
  { id: 'demo-09', companyName: 'บริษัทป้าย จำกัด', documentNumber: 'DOC-009', documentType: 'ใบอนุญาต', location: 'หน้าสำนักงานสุวรรณภูมิ', budget: 3200, name: 'ใบอนุญาตป้าย', detail: 'ใบอนุญาตป้ายหน้าสำนักงาน', branch: 'สุวรรณภูมิ', startDate: '2026-07-16', endDate: '2027-07-15', notify: false, reminderDays: [30, 7], recipientIds: ['b'] },
  { id: 'demo-10', companyName: 'บริษัทบริการ จำกัด', documentNumber: 'DOC-010', documentType: 'สัญญา', location: 'สำนักงานสุวรรณภูมิ', budget: 180000, name: 'สัญญารักษาความปลอดภัย', detail: 'บริการรักษาความปลอดภัยอาคาร', branch: 'สุวรรณภูมิ', startDate: '2026-08-02', endDate: '2027-08-01', notify: true, reminderDays: [30, 7], recipientIds: ['b'] },
  { id: 'demo-11', companyName: 'บริษัทเครื่องมือ จำกัด', documentNumber: 'DOC-011', documentType: 'ใบรับรอง', location: 'ห้องปฏิบัติการชลบุรี', budget: 9500, name: 'ใบรับรองอุปกรณ์', detail: 'สอบเทียบเครื่องมือวัดประจำปี', branch: 'ชลบุรี', startDate: '2026-09-02', endDate: '2027-09-01', notify: true, reminderDays: [30, 7], recipientIds: ['a'] },
  { id: 'demo-12', companyName: 'บริษัทสะอาด จำกัด', documentNumber: 'DOC-012', documentType: 'สัญญา', location: 'สำนักงานนวนคร', budget: 96000, name: 'สัญญาบริการทำความสะอาด', detail: 'บริการทำความสะอาดสำนักงาน', branch: 'นวนคร', startDate: '2026-11-02', endDate: '2027-11-01', notify: true, reminderDays: [30, 7], recipientIds: ['a', 'b'] },
];
