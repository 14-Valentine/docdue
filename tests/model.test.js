import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_RECORDS, MAX_BUDGET, daysLeft, formatDate, formatDocumentTitle, formatBudget, formatBudgetSatang, formatExpiryMonth, getStatus, isNotStarted, summarize, getAlertRisks, summarizeRisks, summarizeBudgets, buildExpiryTimeline, filterRecords, validateRecord, startYear, buildRecordIndex, documentTypeKey, clampRecordsPageState, MAX_REMINDER_ROUNDS, toggleReminderDay, snapshotRecordDraft, isRecordDraftDirty, documentTypesFromRecords, mergeDocumentRecords } from '../src/model.js';

test('search, inclusive date bounds, branch/status filters, and both sort directions compose', () => {
  const rows = [
    { id: 'middle', companyName: 'บริษัทกลาง', documentNumber: 'DOC-002', name: 'Permit', detail: 'ตรวจ รถยนต์', branch: 'ชลบุรี', startDate: '2027-06-05', endDate: '2027-06-07', notify: false },
    { id: 'later', companyName: 'บริษัทปลายทาง', documentNumber: 'DOC-003', name: 'PERMIT', detail: 'รถยนต์', branch: 'ชลบุรี', startDate: '2027-06-06', endDate: '2027-06-08', notify: false },
    { id: 'earlier', companyName: 'บริษัทต้นทาง', documentNumber: 'DOC-001', name: 'permit', detail: 'รถยนต์', branch: 'นวนคร', startDate: '2027-06-04', endDate: '2027-06-06', notify: false },
  ];
  assert.deepEqual(filterRecords(rows,{search:' PERMIT ',sort:'asc'}).map(r=>r.id),['earlier','middle','later']);
  assert.deepEqual(filterRecords(rows,{search:'DOC-002'}).map(r=>r.id),['middle']);
  assert.deepEqual(filterRecords(rows,{search:'รถยนต์',sort:'desc'}).map(r=>r.id),['later','middle','earlier']);
  assert.deepEqual(filterRecords(rows,{branch:'ชลบุรี',from:'2027-06-07',to:'2027-06-07',status:'soon',today:'2027-06-05'}).map(r=>r.id),['middle']);
  assert.deepEqual(filterRecords(rows,{branch:'ชลบุรี',from:'2027-06-05',to:'2027-06-05',dateField:'startDate',status:'soon',today:'2027-06-05'}).map(r=>r.id),['middle']);
  assert.equal(filterRecords(rows,{search:'ไม่ตรง'}).length,0);
  assert.equal(filterRecords(rows,{from:'2027-06-08',to:'2027-06-06'}).length,0);
});

test('example covers the 30-day boundary, last valid day, and next day', () => {
  const record = DEMO_RECORDS[0];
  assert.equal(daysLeft(record.endDate, '2027-05-06'), 30);
  assert.equal(getStatus(record, '2027-05-05'), 'normal');
  assert.equal(getStatus(record, '2027-05-06'), 'soon');
  assert.equal(getStatus(record, '2027-06-05'), 'soon');
  assert.equal(getStatus(record, '2027-06-06'), 'expired');
});
test('mock Dashboard totals and branch filters agree', () => {
  assert.deepEqual(summarize(DEMO_RECORDS), { total: 12, normal: 6, soon: 4, expired: 2, undated: 0 });
  const records = filterRecords(DEMO_RECORDS, { branch: 'ชลบุรี' });
  assert.deepEqual(summarize(records), { total: 4, normal: 2, soon: 2, expired: 0, undated: 0 });
  assert.equal(filterRecords(DEMO_RECORDS, { search: 'พ.ร.บ.' }).length, 1);
  assert.equal(filterRecords(DEMO_RECORDS, { status: 'expired' }).length, 2);
  assert.equal(filterRecords(DEMO_RECORDS, { from: '2027-05-04', to: '2027-05-04' }).map(r => r.documentNumber).join(','), 'DOC-002');
  assert.equal(filterRecords(DEMO_RECORDS, { from: '2026-05-10', to: '2026-05-25', dateField: 'startDate' }).length, 2);
  assert.equal(filterRecords(DEMO_RECORDS, { sort: 'desc' })[0].endDate, '2027-11-01');
});
test('disabled email notification still has a 30-day visual warning', () => {
  assert.equal(getStatus({ ...DEMO_RECORDS[0], notify: false, reminderDays: [7] }), 'soon');
});
test('form rejects invalid dates, reversed dates, and missing alert settings', () => {
  const record = DEMO_RECORDS[0];
  assert.equal(validateRecord(record), '');
  assert.equal(validateRecord({ ...record, detail: undefined }), '');
  for (const patch of [{ name: ' ' }, { endDate: '2026-01-01' }, { endDate: '2027-02-31' }, { reminderDays: [] }, { reminderDays: [-1] }, { recipientIds: [] }]) {
    assert.notEqual(validateRecord({ ...record, ...patch }), '');
  }
  assert.equal(validateRecord({ ...record, notify: false, reminderDays: [], recipientIds: [] }), '');
});

test('form reminder days are safe nonnegative integers even when notifications are off', () => {
  const record = DEMO_RECORDS[0];
  assert.equal(validateRecord({ ...record, reminderDays: [0, 30, 3650000, Number.MAX_SAFE_INTEGER] }), '');
  for (const day of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '30']) {
    assert.notEqual(validateRecord({ ...record, notify: false, reminderDays: [day] }), '');
    assert.notEqual(validateRecord({ ...record, reminderDays: [day] }), '');
  }
});

test('date display preserves signed years and their leading zeroes', () => {
  assert.equal(formatDate('2027-06-05'), '05/06/2027');
  assert.equal(formatDate('-007966-01-24'), '24/01/-007966');
  assert.equal(formatDate('-24660873950870-12-05'), '05/12/-24660873950870');
  assert.equal(formatDate('+010000-02-29'), '29/02/+010000');
});

test('an undated contract remains searchable but stays out of date ranges in either sort direction', () => {
  const record = { ...DEMO_RECORDS[0], name: 'Purchase contract', expiryMode: 'undated', startDate: '', endDate: '', notify: false, reminderDays: [], recipientIds: [] };
  const dated = DEMO_RECORDS[1];
  assert.equal(validateRecord(record), '');
  assert.notEqual(validateRecord({ ...record, startDate: '2026-02-30' }), '');
  assert.equal(getStatus(record), 'undated');
  assert.deepEqual(summarize([record]), { total: 1, normal: 0, soon: 0, expired: 0, undated: 1 });
  assert.deepEqual(filterRecords([record, dated], { status: 'undated', search: 'purchase' }), [record]);
  assert.deepEqual(filterRecords([record, dated], { to: dated.endDate }), [dated]);
  assert.deepEqual(filterRecords([record, dated], { from: dated.endDate }), [dated]);
  const datedStart = { ...record, startDate: '2026-06-05', documentType: 'Permit' };
  assert.deepEqual(filterRecords([record, dated, datedStart], { from: '2026-06-05', to: '2026-06-05' }), []);
  assert.deepEqual(filterRecords([record, dated, datedStart], { from: '2026-06-05', to: '2026-06-05', dateField: 'startDate', year: '2569', documentType: 'permit' }), [datedStart]);
  assert.deepEqual(filterRecords([datedStart], { year: '2570', documentType: 'permit' }), []);
  for (const sort of ['asc', 'desc']) assert.deepEqual(filterRecords([record, dated], { sort }), [dated, record]);
});

test('form rejects Buddhist Era years (>= 2400), malformed undated records, and enforces custom branches', () => {
  const record = DEMO_RECORDS[0];
  assert.match(validateRecord({ ...record, endDate: '2570-06-05' }), /ปี ค\.ศ\./);
  assert.match(validateRecord({ ...record, startDate: '2569-01-01', endDate: '2570-01-01' }), /ปี ค\.ศ\./);
  assert.match(validateRecord({ ...record, expiryMode: 'undated', startDate: '2569-05-01', endDate: '', notify: false, reminderDays: [], recipientIds: [] }), /ปี ค\.ศ\./);
  assert.notEqual(validateRecord({ ...record, expiryMode: 'undated', startDate: '', endDate: '2027-06-05', notify: false, reminderDays: [], recipientIds: [] }), '');
  assert.notEqual(validateRecord({ ...record, expiryMode: 'undated', startDate: '', endDate: '', notify: true, reminderDays: [7], recipientIds: ['a'] }), '');
  assert.equal(validateRecord({ ...record, branch: 'ระยอง' }, ['ระยอง']), '');
  assert.notEqual(validateRecord({ ...record, name: 'x'.repeat(151) }), '');
});

test('formatDocumentTitle joins companyName and name with an em-dash and omits separator when either is blank', () => {
  assert.equal(formatDocumentTitle({ companyName: 'บริษัท ABC จำกัด', name: 'ใบเสนอราคา' }), 'บริษัท ABC จำกัด — ใบเสนอราคา');
  assert.equal(formatDocumentTitle({ companyName: '  บริษัท ABC จำกัด  ', name: '  ใบเสนอราคา  ' }), 'บริษัท ABC จำกัด — ใบเสนอราคา');
  assert.equal(formatDocumentTitle({ companyName: '', name: 'ใบเสนอราคา' }), 'ใบเสนอราคา');
  assert.equal(formatDocumentTitle({ companyName: '   ', name: 'ใบเสนอราคา' }), 'ใบเสนอราคา');
  assert.equal(formatDocumentTitle({ name: 'ใบเสนอราคา' }), 'ใบเสนอราคา');
  assert.equal(formatDocumentTitle({ companyName: 'บริษัท ABC จำกัด', name: '' }), 'บริษัท ABC จำกัด');
  assert.equal(formatDocumentTitle(null), '');
});

test('startYear converts valid start dates to Buddhist Era and validateRecord checks report fields', () => {
  assert.equal(startYear('2026-12-12'), 2569);
  assert.equal(startYear(''), '');
  assert.equal(startYear('2569-01-01'), '');
  assert.equal(startYear('invalid'), '');
  const record = DEMO_RECORDS[0];
  assert.equal(validateRecord({ ...record, budget: ' 1200.50 ', documentType: 'สัญญา', location: 'อาคาร A' }), '');
  assert.equal(validateRecord({ ...record, budget: 0 }), '');
  assert.notEqual(validateRecord({ ...record, budget: '-10' }), '');
  assert.notEqual(validateRecord({ ...record, budget: '10.123' }), '');
  assert.notEqual(validateRecord({ ...record, documentType: 'x'.repeat(101) }), '');
  assert.notEqual(validateRecord({ ...record, location: 'x'.repeat(251) }), '');
  assert.equal(validateRecord({ ...record, budget: null }), '');
  assert.equal(validateRecord({ ...record, budget: MAX_BUDGET }), '');
  assert.equal(validateRecord({ ...record, budget: '999999999999.99' }), '');
  assert.notEqual(validateRecord({ ...record, budget: '1000000000000' }), '');
  assert.notEqual(validateRecord({ ...record, budget: '999999999999999999999' }), '');
  assert.equal(formatBudget(15000), '15,000');
  assert.equal(formatBudget(1234.5), '1,234.50');
  assert.equal(formatBudget(25000.5), '25,000.50');
  assert.equal(formatBudget(645.21), '645.21');
  assert.equal(formatBudget(''), '');
  assert.equal(formatBudget(null), '');
  assert.doesNotMatch(validateRecord({ ...record, reminderDays: [-1] }), /9007199254740991/);
});

test('summarizeRisks, summarizeBudgets, buildExpiryTimeline, and drill-down filters agree', () => {
  const ready = new Set(['a']);
  const rows = [
    { id: '1', name: 'Expired Off', detail: 'd', branch: 'นวนคร', startDate: '2026-05-01', endDate: '2027-05-04', notify: false, reminderDays: [30], recipientIds: ['a'], budget: 1000.25 },
    { id: '2', name: 'Soon Bad Recip', detail: 'd', branch: 'ชลบุรี', startDate: '2026-05-01', endDate: '2027-05-20', notify: true, reminderDays: [30], recipientIds: ['a', 'disabled'], budget: 2500.5 },
    { id: '3', name: 'Normal Ready', detail: 'd', branch: 'ชลบุรี', startDate: '2026-06-01', endDate: '2027-08-15', notify: true, reminderDays: [30], recipientIds: ['a'], budget: 4000 },
    { id: '4', name: 'Undated No Budget', detail: 'd', branch: 'สุวรรณภูมิ', expiryMode: 'undated', startDate: '', endDate: '', notify: false, reminderDays: [], recipientIds: [], budget: '' },
  ];
  assert.deepEqual(getAlertRisks(rows[0], ready), { notifyOff: true, recipientIssue: false });
  assert.deepEqual(getAlertRisks(rows[1], ready), { notifyOff: false, recipientIssue: true });
  assert.deepEqual(getAlertRisks(rows[2], ready), { notifyOff: false, recipientIssue: false });
  assert.deepEqual(getAlertRisks(rows[3], ready), { notifyOff: false, recipientIssue: false });
  assert.deepEqual(summarizeRisks(rows, ready), { notifyOff: 1, recipientIssue: 1, total: 2 });

  const budgets = summarizeBudgets(rows, '2027-05-06');
  assert.deepEqual(budgets, { totalBudgetSatang: 750075n, budgetedCount: 3, urgentBudgetSatang: 350075n, urgentBudgetedCount: 2, totalRecords: 4 });

  assert.deepEqual(filterRecords(rows, { status: 'urgent', today: '2027-05-06' }).map(r => r.id), ['1', '2']);
  assert.deepEqual(filterRecords(rows, { risk: 'notify_off', readyRecipientIds: ready, today: '2027-05-06' }).map(r => r.id), ['1']);
  assert.deepEqual(filterRecords(rows, { risk: 'recipient_issue', readyRecipientIds: ready, today: '2027-05-06' }).map(r => r.id), ['2']);
  assert.deepEqual(filterRecords(rows, { expiryMonth: '2027-05', today: '2027-05-06' }).map(r => r.id), ['1', '2']);
  assert.deepEqual(filterRecords(rows, { expiryMonth: '2027-08', today: '2027-05-06' }).map(r => r.id), ['3']);

  const timeline3 = buildExpiryTimeline(rows, '2027-05-06', 3);
  assert.equal(timeline3.length, 3);
  assert.deepEqual(timeline3.map(b => b.key), ['2027-05', '2027-06', '2027-07']);
  assert.equal(timeline3[0].count, 2);
  assert.equal(timeline3[0].budgetSatang, 350075n);
  assert.equal(timeline3[0].shortLabel, 'พ.ค. 70');
  assert.equal(formatExpiryMonth('2027-12', true), 'ธันวาคม 2570');

  const timeline6 = buildExpiryTimeline(rows, '2027-11-06', 6);
  assert.deepEqual(timeline6.map(b => b.key), ['2027-11', '2027-12', '2028-01', '2028-02', '2028-03', '2028-04']);
});

test('record index precomputes status, remaining days, search keys, year, and type without changing results', () => {
  const today = '2027-05-06';
  const index = buildRecordIndex(DEMO_RECORDS, today);
  const first = DEMO_RECORDS[0];
  assert.deepEqual(index.get(first.id), {
    status: 'soon',
    days: 30,
    searchKey: `${first.companyName} ${first.documentNumber} ${first.name} ${first.detail}`.toLocaleLowerCase('th'),
    year: '2569',
    typeKey: documentTypeKey(first.documentType),
  });
  const undated = { id: 'undated', name: 'U', detail: '', branch: 'นวนคร', expiryMode: 'undated', startDate: '', endDate: '', notify: false, reminderDays: [], recipientIds: [] };
  assert.equal(buildRecordIndex([undated], today).get('undated').days, null);

  const filters = { search: 'พ.ร.บ.', status: 'soon', year: '2569', documentType: 'ประกันภัย', sort: 'desc', today };
  assert.deepEqual(filterRecords(DEMO_RECORDS, { ...filters, index }).map(record => record.id), filterRecords(DEMO_RECORDS, filters).map(record => record.id));
  assert.deepEqual(summarize(DEMO_RECORDS, today, index), summarize(DEMO_RECORDS, today));
  assert.deepEqual(summarizeBudgets(DEMO_RECORDS, today, index), summarizeBudgets(DEMO_RECORDS, today));
  assert.deepEqual(buildExpiryTimeline(DEMO_RECORDS, today, 6, index), buildExpiryTimeline(DEMO_RECORDS, today, 6));

  const reversed = [...DEMO_RECORDS].reverse();
  assert.deepEqual(filterRecords(reversed, { skipSort: true }).map(record => record.id), reversed.map(record => record.id));
});

test('validateRecord guards non-array recipientIds and budget helpers ignore whitespace strings', () => {
  assert.notEqual(validateRecord({ ...DEMO_RECORDS[0], notify: true, recipientIds: undefined }), '');
  assert.notEqual(validateRecord({ ...DEMO_RECORDS[0], notify: true, recipientIds: null }), '');
  assert.equal(formatBudget('   '), '');
  const summary = summarizeBudgets([{ ...DEMO_RECORDS[0], budget: '   ' }], '2027-05-06');
  assert.deepEqual(summary, { totalBudgetSatang: 0n, budgetedCount: 0, urgentBudgetSatang: 0n, urgentBudgetedCount: 0, totalRecords: 1 });
  const buckets = buildExpiryTimeline([{ ...DEMO_RECORDS[0], budget: '   ' }], '2027-05-06', 2);
  assert.equal(buckets[1].budgetSatang, 0n);
});

test('budget summaries keep exact satang across months and beyond safe Number integers', () => {
  const today = '2027-05-06';
  const record = { ...DEMO_RECORDS[0], endDate: '2027-05-10' };
  const small = summarizeBudgets([0.1, '0.20', 0, ''].map(budget => ({ ...record, budget })), today);
  assert.equal(small.totalBudgetSatang, 30n);
  assert.equal(small.budgetedCount, 3);
  assert.equal(formatBudgetSatang(small.totalBudgetSatang), '0.30');

  const records = Array.from({ length: 100 }, () => ({ ...record, budget: MAX_BUDGET }));
  const expected = 9999999999999900n;
  assert.equal(summarizeBudgets(records, today).urgentBudgetSatang, expected);
  assert.equal(formatBudgetSatang(expected), '99,999,999,999,999');
  records.push({ ...record, endDate: '2027-06-10', budget: 0.01 });
  const { totalBudgetSatang } = summarizeBudgets(records, today);
  const buckets = buildExpiryTimeline(records, today, 3);
  assert.equal(totalBudgetSatang, expected + 1n);
  assert.equal(buckets[0].budgetSatang, expected);
  assert.equal(buckets[1].budgetSatang, 1n);
  assert.equal(formatBudgetSatang(totalBudgetSatang), '99,999,999,999,999.01');
});

test('future-start badge helper flags only active dated records starting after today', () => {
  const today = '2027-05-06';
  const base = { ...DEMO_RECORDS[0], lifecycle: 'active' };
  assert.equal(isNotStarted({ ...base, startDate: '2027-05-07' }, today), true);
  assert.equal(isNotStarted({ ...base, startDate: today }, today), false);
  assert.equal(isNotStarted({ ...base, startDate: '2027-05-05' }, today), false);
  assert.equal(isNotStarted({ ...base, expiryMode: 'undated', startDate: '2027-05-07', endDate: '' }, today), false);
  assert.equal(isNotStarted({ ...base, lifecycle: 'archived', startDate: '2027-05-07' }, today), false);
  assert.equal(getStatus({ ...base, startDate: '2027-05-07' }, today), 'soon');
});

test('reminder-day toggling enforces the 100-round cap while allowing deselection', () => {
  const full = Array.from({ length: MAX_REMINDER_ROUNDS }, (_, index) => index);
  const blocked = toggleReminderDay(full, 500);
  assert.equal(blocked.days, full);
  assert.match(blocked.error, /100/);
  const removed = toggleReminderDay(full, 30);
  assert.equal(removed.error, '');
  assert.equal(removed.days.length, 99);
  assert.equal(removed.days.includes(30), false);
  const added = toggleReminderDay(removed.days, 500);
  assert.equal(added.days.length, 100);
  assert.equal(added.days.includes(500), true);
});

test('fast draft dirty checks normalize absent expiry mode and track field or attachment changes', () => {
  const pristine = {
    companyName: '', documentNumber: '', documentType: '', location: '', budget: '', name: '', detail: '',
    branch: 'นวนคร', expiryMode: 'dated', startDate: '', endDate: '', notify: false, reminderDays: [30, 7], recipientIds: [],
  };
  const initial = snapshotRecordDraft(pristine);
  assert.equal(isRecordDraftDirty(pristine, initial), false);
  assert.equal(isRecordDraftDirty({ ...pristine, expiryMode: 'undated', reminderDays: [], recipientIds: [] }, initial), true);
  assert.equal(isRecordDraftDirty({ ...pristine, expiryMode: 'dated' }, initial), false);
  const legacyInitial = snapshotRecordDraft({ ...pristine, expiryMode: undefined });
  assert.equal(isRecordDraftDirty({ ...pristine, expiryMode: 'dated' }, legacyInitial), false);
  assert.equal(isRecordDraftDirty({ ...pristine, name: 'changed' }, initial), true);
  assert.equal(isRecordDraftDirty({ ...pristine, reminderDays: [30] }, initial), true);
  assert.equal(isRecordDraftDirty(pristine, initial, '7'), true);
  assert.equal(isRecordDraftDirty(pristine, initial, '', { action: 'remove' }), true);
});

test('records page state clamps to the current page count and delta helpers merge active records', () => {
  const state = { filterKey: 'same', page: 3 };
  assert.deepEqual(clampRecordsPageState(state, 'same', 2), { filterKey: 'same', page: 2 });
  assert.equal(clampRecordsPageState(state, 'same', 3), state);
  assert.deepEqual(clampRecordsPageState(state, 'changed', 2), { filterKey: 'changed', page: 1 });

  const first = DEMO_RECORDS[0];
  const second = DEMO_RECORDS[1];
  const created = mergeDocumentRecords([first], { operation: 'create', record: second, records: [second] });
  assert.deepEqual(created.map(record => record.id), [first.id, second.id]);
  const updated = mergeDocumentRecords(created, { operation: 'update', record: { ...second, name: 'Edited' }, records: [{ ...second, name: 'Edited' }] });
  assert.equal(updated.find(record => record.id === second.id).name, 'Edited');
  const renewed = mergeDocumentRecords(updated, { operation: 'renew', previousId: second.id, record: { ...second, id: 'new-id', name: 'Renewed' }, records: [{ ...second, id: 'new-id', name: 'Renewed' }] });
  assert.deepEqual(renewed.map(record => record.id), [first.id, 'new-id']);
  const closed = mergeDocumentRecords(renewed, { operation: 'close', record: null, records: [], removedId: 'new-id' });
  assert.deepEqual(closed.map(record => record.id), [first.id]);
  const removedUnavailable = mergeDocumentRecords(closed, { operation: 'update', record: null, records: [] }, first.id);
  assert.deepEqual(removedUnavailable, []);
  assert.deepEqual(documentTypesFromRecords([{ documentType: 'ประกันภัย' }, { documentType: 'สัญญา' }, { documentType: 'ประกันภัย' }, { documentType: '' }]), ['ประกันภัย', 'สัญญา']);
});
