import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_RECORDS, daysLeft, getStatus, summarize, filterRecords, validateRecord } from '../src/model.js';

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
  assert.deepEqual(summarize(DEMO_RECORDS), { total: 12, normal: 6, soon: 4, expired: 2 });
  const records = filterRecords(DEMO_RECORDS, { branch: 'ชลบุรี' });
  assert.deepEqual(summarize(records), { total: 4, normal: 2, soon: 2, expired: 0 });
  assert.equal(filterRecords(DEMO_RECORDS, { search: 'พ.ร.บ.' }).length, 1);
  assert.equal(filterRecords(DEMO_RECORDS, { status: 'expired' }).length, 2);
  assert.equal(filterRecords(DEMO_RECORDS, { from: '2027-05-10', to: '2027-05-25' }).length, 3);
  assert.equal(filterRecords(DEMO_RECORDS, { sort: 'desc' })[0].endDate, '2027-11-01');
});
test('disabled LINE still has a 30-day visual warning', () => {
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
