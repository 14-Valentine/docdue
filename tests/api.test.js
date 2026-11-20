import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBootstrap, saveDocument, closeDocument, renewDocument, getDocumentHistory, saveRecipient, sendLineTest } from '../src/api.js';

function bridge(response, fail = false) {
  const state = { success: null, failure: null };
  return { withSuccessHandler(handler) { state.success = handler; return this; }, withFailureHandler(handler) { state.failure = handler; return this; }, getBootstrap() { queueMicrotask(() => fail ? state.failure(new Error('private backend exception')) : state.success(response)); } };
}
test('demo remains usable and reset creates fresh records', async () => {
  const first = await loadBootstrap({ mode: 'demo' });
  first.records[0].name = 'changed';
  assert.equal((await loadBootstrap({ mode: 'demo' })).records[0].name, 'พ.ร.บ.');
});
test('live never falls back to demo when bridge, auth or service fails', async () => {
  await assert.rejects(loadBootstrap({ mode: 'live', run: null }));
  await assert.rejects(loadBootstrap({ mode: 'live', run: bridge({ ok: false, error: { code: 'ACCESS_DENIED', message: 'private configuration' } }) }), /ไม่มีสิทธิ์/);
  await assert.rejects(loadBootstrap({ mode: 'live', run: bridge(null, true) }), /ติดต่อ Apps Script/);
});
test('an empty real database is accepted without replacing it with sample rows', async () => {
  const data = { mode: 'live', today: '2026-11-16', user: { email: 'owner@example.com' }, branches: ['นวนคร','สุวรรณภูมิ','ชลบุรี'], recipients: [], records: [], readOnly: true };
  const result = await loadBootstrap({ mode: 'live', run: bridge({ ok: true, data }) });
  assert.equal(result.records.length, 0);
  assert.equal(result.today, '2026-11-16');
});
test('malformed data and timeout are visible errors', async () => {
  await assert.rejects(loadBootstrap({ mode: 'live', run: bridge({ ok: true, data: { records: [] } }) }), /ไม่ครบถ้วน/);
  const stalled = { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, getBootstrap() {} };
  await assert.rejects(loadBootstrap({ mode: 'live', run: stalled, timeoutMs: 5 }), /ใช้เวลานาน/);
});

function writeBridge(method, response, fail = false) {
  const state = { success: null, failure: null, payload: null };
  return { state, run: { withSuccessHandler(handler) { state.success = handler; return this; }, withFailureHandler(handler) { state.failure = handler; return this; }, [method](payload) { state.payload = payload; queueMicrotask(() => fail ? state.failure(new Error('private backend exception')) : state.success(response)); } } };
}

const writeBootstrap = { mode: 'live', today: '2026-11-16', user: { email: 'owner@example.com' }, branches: ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'], recipients: [], records: [{ id: 'doc-1', revision: 2 }], readOnly: false };

test('saveDocument forwards stable request and record, returns refreshed bootstrap', async () => {
  const { run, state } = writeBridge('saveDocument', { ok: true, data: writeBootstrap });
  const payload = { requestId: 'request-1', record: { companyName: 'บริษัททดสอบ', documentNumber: 'DOC-100', name: 'ใบอนุญาต', notify: false, recipientIds: [] } };
  const result = await saveDocument(payload, { run });
  assert.deepEqual(state.payload, payload);
  assert.equal(result.records[0].revision, 2);
  assert.equal(result.readOnly, false);
});

test('closeDocument sends id and revision and exposes safe conflict code', async () => {
  const success = writeBridge('closeDocument', { ok: true, data: writeBootstrap });
  await closeDocument({ requestId: 'close-1', id: 'doc-1', revision: 2 }, { run: success.run });
  assert.deepEqual(success.state.payload, { requestId: 'close-1', id: 'doc-1', revision: 2 });
  const conflict = writeBridge('closeDocument', { ok: false, error: { code: 'CONFLICT', message: 'private detail' } });
  await assert.rejects(closeDocument({ requestId: 'close-2', id: 'doc-1', revision: 1 }, { run: conflict.run }), error => error.code === 'CONFLICT' && /เปลี่ยนไปแล้ว/.test(error.message) && !error.message.includes('private detail'));
});

test('renewDocument sends predecessor, revision and new term, returning refreshed bootstrap', async () => {
  const { run, state } = writeBridge('renewDocument', { ok: true, data: writeBootstrap });
  const payload = { requestId: 'renew-1', id: 'doc-1', revision: 2, record: { companyName: 'Renewed Co.', documentNumber: 'DOC-200', name: 'license', detail: 'renewed', branch: 'à¸™à¸§à¸™à¸„à¸£', startDate: '2027-01-01', endDate: '2027-12-31', notify: false, reminderDays: [], recipientIds: [] } };
  const result = await renewDocument(payload, { run });
  assert.deepEqual(state.payload, payload);
  assert.equal(result.readOnly, false);
});

test('getDocumentHistory returns structured read-only history and safe errors', async () => {
  const history = { records: [{ id: 'doc-1', lifecycle: 'renewed' }, { id: 'doc-2', lifecycle: 'active' }], audit: [{ action: 'renew', at: '2026-11-16T10:00:00+07:00', actor: 'owner@example.com' }] };
  const success = writeBridge('getDocumentHistory', { ok: true, data: history });
  assert.deepEqual(await getDocumentHistory({ id: 'doc-2' }, { run: success.run }), history);
  assert.deepEqual(success.state.payload, { id: 'doc-2' });
  const denied = writeBridge('getDocumentHistory', { ok: false, error: { code: 'ACCESS_DENIED', message: 'private detail' } });
  await assert.rejects(getDocumentHistory({ id: 'doc-2' }, { run: denied.run }), error => error.code === 'ACCESS_DENIED' && !error.message.includes('private detail'));
  const malformed = writeBridge('getDocumentHistory', { ok: true, data: { records: [] } });
  await assert.rejects(getDocumentHistory({ id: 'doc-2' }, { run: malformed.run }), error => error.message.includes('ครบถ้วน'));
  const stalled = { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, getDocumentHistory() {} };
  await assert.rejects(getDocumentHistory({ id: 'doc-2' }, { run: stalled, timeoutMs: 5 }), error => error.code === undefined && error.message.includes('อ่านประวัติ') && !error.message.includes('บันทึก'));
});

test('saveRecipient forwards only the requested recipient mutation and validates the refreshed bootstrap', async () => {
  const { run, state } = writeBridge('saveRecipient', { ok: true, data: writeBootstrap });
  const request = { requestId: 'recipient-request', id: 'recipient-1', name: 'ผู้รับ A', active: false, lineUserIdAction: 'keep' };
  const result = await saveRecipient(request, { run });
  assert.deepEqual(state.payload, request);
  assert.equal(result.readOnly, false);
  const malformed = writeBridge('saveRecipient', { ok: true, data: { ...writeBootstrap, records: undefined } });
  await assert.rejects(saveRecipient(request, { run: malformed.run }), error => error.code === 'MALFORMED_RESPONSE' && error.uncertain === true);
});

test('sendLineTest targets one selected recipient and sanitizes definitive and uncertain failures', async () => {
  const request = { requestId: 'line-test-request', recipientId: 'recipient-1', recipientVersion: 'a'.repeat(64) };
  const success = writeBridge('sendLineTest', { ok: true, data: { accepted: true } });
  assert.deepEqual(await sendLineTest(request, { run: success.run }), { accepted: true });
  assert.deepEqual(success.state.payload, request);
  const rejected = writeBridge('sendLineTest', { ok: false, error: { code: 'LINE_AUTH_FAILED', message: 'private token detail' } });
  await assert.rejects(sendLineTest(request, { run: rejected.run }), error => error.code === 'LINE_AUTH_FAILED' && !error.message.includes('private token detail') && !error.uncertain);
  const unknown = writeBridge('sendLineTest', { ok: false, error: { code: 'LINE_RESULT_UNKNOWN', message: 'private response body' } });
  await assert.rejects(sendLineTest(request, { run: unknown.run }), error => error.code === 'LINE_RESULT_UNKNOWN' && error.uncertain === true && !error.message.includes('private response body'));
  const pendingId = '20000000-0000-4000-8000-000000000123';
  const pending = writeBridge('sendLineTest', { ok: false, error: { code: 'LINE_RESULT_UNKNOWN', message: 'private response body', pendingRequestId: pendingId } });
  await assert.rejects(sendLineTest(request, { run: pending.run }), error => error.pendingRequestId === pendingId && error.uncertain === true);
  const acknowledgedRequest = { ...request, requestId: 'line-test-retry', recipientId: 'recipient-1', acknowledgeUncertainRequestId: pendingId };
  const acknowledged = writeBridge('sendLineTest', { ok: true, data: { accepted: true } });
  await sendLineTest(acknowledgedRequest, { run: acknowledged.run });
  assert.deepEqual(acknowledged.state.payload, acknowledgedRequest);
});

test('write timeout is marked uncertain so the caller can retry the same request', async () => {
  const stalled = { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, saveDocument() {} };
  await assert.rejects(saveDocument({ requestId: 'stable', record: {} }, { run: stalled, timeoutMs: 5 }), error => error.uncertain === true && /คำขอเดิมอีกครั้ง/.test(error.message));
});

test('write failures never switch to demo data', async () => {
  const { run } = writeBridge('saveDocument', null, true);
  await assert.rejects(saveDocument({ requestId: 'x', record: {} }, { run }), error => error.uncertain === true);
});

test('malformed success and unrecognized write errors are uncertain', async () => {
  const malformed = writeBridge('saveDocument', { ok: true, data: { ...writeBootstrap, user: undefined } });
  await assert.rejects(saveDocument({ requestId: 'same', record: {} }, { run: malformed.run }), error => error.code === 'MALFORMED_RESPONSE' && error.uncertain === true);
  const unexpected = writeBridge('saveDocument', { ok: false, error: { code: 'DATA_INVALID', message: 'private detail' } });
  await assert.rejects(saveDocument({ requestId: 'same', record: {} }, { run: unexpected.run }), error => error.code === 'DATA_INVALID' && error.uncertain === true && !error.message.includes('private detail'));
});
