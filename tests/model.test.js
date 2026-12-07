import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_RECORDS, daysLeft, formatDate, formatDocumentTitle, getStatus, summarize, filterRecords, validateRecord } from '../src/model.js';

test('search, inclusive date bounds, branch/status filters, and both sort directions compose', () => {
  const rows = [
    { id: 'middle', companyName: 'บริษัทกลาง', documentNumber: 'DOC-002', name: 'Permit', detail: 'ตรวจ รถยนต์', branch: 'ชลบุรี', endDate: '2027-06-05', notify: false },
    { id: 'later', companyName: 'บริษัทปลายทาง', documentNumber: 'DOC-003', name: 'PERMIT', detail: 'รถยนต์', branch: 'ชลบุรี', endDate: '2027-06-06', notify: false },
    { id: 'earlier', companyName: 'บริษัทต้นทาง', documentNumber: 'DOC-001', name: 'permit', detail: 'รถยนต์', branch: 'นวนคร', endDate: '2027-06-04', notify: false },
  ];
  assert.deepEqual(filterRecords(rows,{search:' PERMIT ',sort:'asc'}).map(r=>r.id),['earlier','middle','later']);
  assert.deepEqual(filterRecords(rows,{search:'DOC-002'}).map(r=>r.id),['middle']);
  assert.deepEqual(filterRecords(rows,{search:'รถยนต์',sort:'desc'}).map(r=>r.id),['later','middle','earlier']);
  assert.deepEqual(filterRecords(rows,{branch:'ชลบุรี',from:'2027-06-05',to:'2027-06-05',status:'soon',today:'2027-06-05'}).map(r=>r.id),['middle']);
  assert.equal(filterRecords(rows,{search:'ไม่ตรง'}).length,0);
  assert.equal(filterRecords(rows,{from:'2027-06-06',to:'2027-06-04'}).length,0);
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
  assert.equal(filterRecords(DEMO_RECORDS, { from: '2027-05-10', to: '2027-05-25' }).length, 3);
  assert.equal(filterRecords(DEMO_RECORDS, { sort: 'desc' })[0].endDate, '2027-11-01');
});
test('disabled email notification still has a 30-day visual warning', () => {
  assert.equal(getStatus({ ...DEMO_RECORDS[0], notify: false, reminderDays: [7] }), 'soon');
});
test('form rejects invalid dates, reversed dates, and missing alert settings', () => {
  const record = DEMO_RECORDS[0];
  assert.equal(validateRecord(record), '');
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
