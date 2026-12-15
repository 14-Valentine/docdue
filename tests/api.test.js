import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBootstrap, saveDocument, closeDocument, renewDocument, getDocumentHistory, listArchivedDocuments, saveRecipient, sendEmailTest, openDocumentAttachment, encodeAttachment, decodeBase64, getSystemHealth, isAllowedAttachment, safeAppUrl, sanitizeAttachmentName } from '../src/api.js';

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
  const data = { mode: 'live', today: '2026-11-16', user: { email: 'owner@example.com' }, isOwner: true, branches: ['นวนคร','สุวรรณภูมิ','ชลบุรี'], recipients: [], records: [], readOnly: true };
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

const writeBootstrap = { mode: 'live', today: '2026-11-16', user: { email: 'owner@example.com' }, isOwner: true, branches: ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'], recipients: [], records: [{ id: 'doc-1', revision: 2 }], readOnly: false };

test('duplicate document number is reported as a fixable form error', async () => {
  const { run } = writeBridge('saveDocument', { ok: false, error: { code: 'DUPLICATE_DOCUMENT_NUMBER' } });
  await assert.rejects(saveDocument({ requestId: 'request-1', record: {} }, { run }), error =>
    error.code === 'DUPLICATE_DOCUMENT_NUMBER' && !error.uncertain && /เลขที่เอกสารนี้ถูกใช้แล้ว/.test(error.message));
});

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
  await closeDocument({ requestId: 'close-1', id: 'doc-1', revision: 2, closeNote: 'สิ้นสุดสัญญา' }, { run: success.run });
  assert.deepEqual(success.state.payload, { requestId: 'close-1', id: 'doc-1', revision: 2, closeNote: 'สิ้นสุดสัญญา' });
  const conflict = writeBridge('closeDocument', { ok: false, error: { code: 'CONFLICT', message: 'private detail' } });
  await assert.rejects(closeDocument({ requestId: 'close-2', id: 'doc-1', revision: 1 }, { run: conflict.run }), error => error.code === 'CONFLICT' && /เปลี่ยนไปแล้ว/.test(error.message) && !error.message.includes('private detail'));
});

test('renewDocument sends predecessor, revision and new term, returning refreshed bootstrap', async () => {
  const { run, state } = writeBridge('renewDocument', { ok: true, data: writeBootstrap });
  const payload = { requestId: 'renew-1', id: 'doc-1', revision: 2, record: { companyName: 'Renewed Co.', documentNumber: 'DOC-200', name: 'license', detail: 'renewed', branch: 'นวนคร', startDate: '2027-01-01', endDate: '2027-12-31', notify: false, reminderDays: [], recipientIds: [] } };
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
  const request = { requestId: 'recipient-request', id: 'recipient-1', name: 'ผู้รับ A', active: false, emailAction: 'keep' };
  const result = await saveRecipient(request, { run });
  assert.deepEqual(state.payload, request);
  assert.equal(result.readOnly, false);
  const malformed = writeBridge('saveRecipient', { ok: true, data: { ...writeBootstrap, records: undefined } });
  await assert.rejects(saveRecipient(request, { run: malformed.run }), error => error.code === 'MALFORMED_RESPONSE' && error.uncertain === true);
});

test('sendEmailTest targets one selected recipient and sanitizes definitive and uncertain failures', async () => {
  const request = { requestId: 'email-test-request', recipientId: 'recipient-1', recipientVersion: 'a'.repeat(64) };
  const success = writeBridge('sendEmailTest', { ok: true, data: { accepted: true } });
  assert.deepEqual(await sendEmailTest(request, { run: success.run }), { accepted: true });
  assert.deepEqual(success.state.payload, request);
  const rejected = writeBridge('sendEmailTest', { ok: false, error: { code: 'MAIL_QUOTA_EXCEEDED', message: 'private quota detail' } });
  await assert.rejects(sendEmailTest(request, { run: rejected.run }), error => error.code === 'MAIL_QUOTA_EXCEEDED' && !error.message.includes('private quota detail') && !error.uncertain);
  const unknown = writeBridge('sendEmailTest', { ok: false, error: { code: 'MAIL_RESULT_UNKNOWN', message: 'private response body' } });
  await assert.rejects(sendEmailTest(request, { run: unknown.run }), error => error.code === 'MAIL_RESULT_UNKNOWN' && error.uncertain === true && !error.message.includes('private response body'));
  const pendingId = '20000000-0000-4000-8000-000000000123';
  const pending = writeBridge('sendEmailTest', { ok: false, error: { code: 'MAIL_RESULT_UNKNOWN', message: 'private response body', pendingRequestId: pendingId } });
  await assert.rejects(sendEmailTest(request, { run: pending.run }), error => error.pendingRequestId === pendingId && error.uncertain === true);
  const acknowledgedRequest = { ...request, requestId: 'email-test-retry', recipientId: 'recipient-1', acknowledgeUncertainRequestId: pendingId };
  const acknowledged = writeBridge('sendEmailTest', { ok: true, data: { accepted: true } });
  await sendEmailTest(acknowledgedRequest, { run: acknowledged.run });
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

test('renewal capacity errors identify only a known sheet', async () => {
  for (const table of ['Documents', 'AuditLog', 'private-value']) {
    const { run } = writeBridge('renewDocument', { ok: false, error: { code: 'DATA_LIMIT', table } });
    await assert.rejects(renewDocument({}, { run }), error => {
      assert.equal(error.code, 'DATA_LIMIT');
      assert.equal(Boolean(error.uncertain), false);
      assert.equal(error.message.includes(table), table !== 'private-value');
      return true;
    });
  }
});

test('a deferred create is shown as still pending with its original request', async () => {
  const { run } = writeBridge('saveDocument', { ok: false, error: { code: 'DATA_LIMIT', table: 'Documents', pending: true } });
  await assert.rejects(saveDocument({}, { run }), error => error.code === 'DATA_LIMIT' && error.uncertain === true);
});

test('the archive adapter forwards search and offset and rejects malformed pages', async () => {
  const payload = { search: 'archive', offset: 50 };
  const data = { records: [{ id: 'doc', name: 'Archive', detail: 'Note', branch: 'ชลบุรี', endDate: '2026-11-20' }], nextOffset: null };
  const { run, state } = writeBridge('listArchivedDocuments', { ok: true, data });
  assert.deepEqual(await listArchivedDocuments(payload, { run }), data);
  assert.deepEqual(state.payload, payload);
  const noDetails = { ...data, records: [{ ...data.records[0], detail: '' }] };
  const noDetailsBridge = writeBridge('listArchivedDocuments', { ok: true, data: noDetails });
  assert.deepEqual(await listArchivedDocuments(payload, { run: noDetailsBridge.run }), noDetails);
  const malformed = writeBridge('listArchivedDocuments', { ok: true, data: { ...data, nextOffset: 50 } });
  await assert.rejects(listArchivedDocuments(payload, { run: malformed.run }), /โหลดรายการที่ปิดแล้วไม่สำเร็จ/);
  const badNote = writeBridge('listArchivedDocuments', { ok: true, data: { records: [{ ...data.records[0], closeNote: 123 }], nextOffset: null } });
  await assert.rejects(listArchivedDocuments(payload, { run: badNote.run }), /โหลดรายการที่ปิดแล้วไม่สำเร็จ/);
});

test('openDocumentAttachment decodes valid PDF, rejects malformed base64 cleanly, and reports access denied', async () => {
  const pdfBase64 = Buffer.from('%PDF-1.4\nhello').toString('base64');
  const ok = writeBridge('openDocumentAttachment', { ok: true, data: { name: 'contract.pdf', mimeType: 'application/pdf', base64: pdfBase64 } });
  const opened = await openDocumentAttachment('doc-1', { run: ok.run });
  assert.equal(opened.name, 'contract.pdf');
  assert.equal(opened.blob.type, 'application/pdf');
  assert.equal(await opened.blob.text(), '%PDF-1.4\nhello');

  const badBase64 = writeBridge('openDocumentAttachment', { ok: true, data: { name: 'contract.pdf', mimeType: 'application/pdf', base64: 'not*valid*base64' } });
  await assert.rejects(openDocumentAttachment('doc-1', { run: badBase64.run }), /เปิดไฟล์แนบไม่สำเร็จ/);

  const denied = writeBridge('openDocumentAttachment', { ok: false, error: { code: 'ACCESS_DENIED' } });
  await assert.rejects(openDocumentAttachment('doc-1', { run: denied.run }), /ไม่มีสิทธิ์เปิดไฟล์แนบ/);

  const missing = writeBridge('openDocumentAttachment', { ok: false, error: { code: 'NOT_FOUND' } });
  await assert.rejects(openDocumentAttachment('doc-1', { run: missing.run }), /ไม่พบไฟล์แนบนี้หรือรายการถูกนำออกแล้ว/);
});

test('saveDocument forwards attachment remove and replace payloads using FileReader', async () => {
  const originalReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsDataURL(file) {
      this.result = `data:application/pdf;base64,${Buffer.from(file.content).toString('base64')}`;
      queueMicrotask(() => this.onload());
    }
  };
  try {
    const replaceBridge = writeBridge('saveDocument', { ok: true, data: writeBootstrap });
    await saveDocument({ requestId: 'att-1', record: {}, attachment: { action: 'replace', file: { name: 'a.pdf', content: '%PDF-1.4' } } }, { run: replaceBridge.run });
    assert.deepEqual(replaceBridge.state.payload.attachment, { action: 'replace', name: 'a.pdf', base64: Buffer.from('%PDF-1.4').toString('base64') });

    const removeBridge = writeBridge('saveDocument', { ok: true, data: writeBootstrap });
    await saveDocument({ requestId: 'att-2', record: {}, attachment: { action: 'remove' } }, { run: removeBridge.run });
    assert.deepEqual(removeBridge.state.payload.attachment, { action: 'remove' });
  } finally {
    globalThis.FileReader = originalReader;
  }
});

test('definite non-commit codes are never marked uncertain and statusOnly timeout uses read copy', async () => {
  for (const code of ['BUSY', 'RECIPIENT_WRITE_DISCARDED', 'DUPLICATE_RECIPIENT_EMAIL', 'SCHEMA_INVALID', 'TIMEZONE_INVALID']) {
    const { run } = writeBridge('saveRecipient', { ok: false, error: { code } });
    await assert.rejects(saveRecipient({ requestId: 'r-1' }, { run }), error => error.code === code && !error.uncertain);
  }
  for (const code of ['BUSY', 'DATA_LIMIT', 'REQUEST_REUSED', 'SCHEMA_INVALID', 'TIMEZONE_INVALID']) {
    const { run } = writeBridge('sendEmailTest', { ok: false, error: { code } });
    await assert.rejects(sendEmailTest({ requestId: 't-1', recipientId: 'p-1', recipientVersion: 'a'.repeat(64) }, { run }), error => error.code === code && !error.uncertain);
  }
  const stalled = { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, sendEmailTest() {} };
  await assert.rejects(sendEmailTest({ requestId: 't-2', recipientId: 'p-1', recipientVersion: 'a'.repeat(64), statusOnly: true }, { run: stalled, timeoutMs: 5 }), error =>
    error.uncertain === true && error.message.includes('ตรวจสถานะ') && !error.message.includes('บันทึกข้อมูล'));
});

test('renewDocument forwards attachment replace payload and listArchivedDocuments validates total and closedAt', async () => {
  const originalReader = globalThis.FileReader;
  globalThis.FileReader = class {
    readAsDataURL(file) {
      this.result = `data:application/pdf;base64,${Buffer.from(file.content).toString('base64')}`;
      queueMicrotask(() => this.onload());
    }
  };
  try {
    const renewBridge = writeBridge('renewDocument', { ok: true, data: writeBootstrap });
    await renewDocument({ requestId: 'ren-att-1', id: 'doc-1', revision: 1, record: {}, attachment: { action: 'replace', file: { name: 'renewed.pdf', content: '%PDF-1.4' } } }, { run: renewBridge.run });
    assert.deepEqual(renewBridge.state.payload.attachment, { action: 'replace', name: 'renewed.pdf', base64: Buffer.from('%PDF-1.4').toString('base64') });
  } finally {
    globalThis.FileReader = originalReader;
  }
  const okArchive = writeBridge('listArchivedDocuments', {
    ok: true,
    data: { records: [{ id: 'doc', name: 'Archive', detail: 'Note', branch: 'ชลบุรี', endDate: '2026-11-20', closeNote: 'สิ้นสุด', closedAt: '2026-12-01T00:00:00.000Z' }], nextOffset: null, total: 1 },
  });
  const listed = await listArchivedDocuments({ search: 'สิ้นสุด', offset: 0 }, { run: okArchive.run });
  assert.equal(listed.total, 1);
  assert.equal(listed.records[0].closedAt, '2026-12-01T00:00:00.000Z');
  const badTotal = writeBridge('listArchivedDocuments', { ok: true, data: { records: [], nextOffset: null, total: -1 } });
  await assert.rejects(listArchivedDocuments({ search: '', offset: 0 }, { run: badTotal.run }), /โหลดรายการที่ปิดแล้วไม่สำเร็จ/);
  const badClosedAt = writeBridge('listArchivedDocuments', { ok: true, data: { records: [{ id: 'doc', name: 'A', detail: 'B', branch: 'ชลบุรี', endDate: '2026-11-20', closedAt: 123 }], nextOffset: null } });
  await assert.rejects(listArchivedDocuments({ search: '', offset: 0 }, { run: badClosedAt.run }), /โหลดรายการที่ปิดแล้วไม่สำเร็จ/);
});

test('attachment names are sanitized and only PDF/DOCX MIME types are accepted', () => {
  assert.equal(sanitizeAttachmentName('..\\folder/contract\u0000\u001f.pdf'), '..foldercontract.pdf');
  assert.equal(sanitizeAttachmentName(null), '');
  assert.equal(isAllowedAttachment('contract.pdf', 'application/pdf'), true);
  assert.equal(isAllowedAttachment('contract.PDF', ''), true);
  assert.equal(isAllowedAttachment('contract.pdf', undefined), true);
  assert.equal(isAllowedAttachment('contract.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), true);
  assert.equal(isAllowedAttachment('contract.pdf', 'text/plain'), false);
  assert.equal(isAllowedAttachment('contract.exe', 'application/pdf'), false);
  assert.equal(isAllowedAttachment('contract.pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), false);
  assert.equal(isAllowedAttachment('', 'application/pdf'), false);
  assert.equal(isAllowedAttachment('x'.repeat(197) + '.pdf', 'application/pdf'), false);
});

test('encodeAttachment sanitizes filenames, allows an omitted browser MIME, and rejects disallowed types before reading', async () => {
  const originalReader = globalThis.FileReader;
  let reads = 0;
  globalThis.FileReader = class {
    readAsDataURL(file) {
      reads += 1;
      this.result = `data:${file.type || 'application/pdf'};base64,${Buffer.from(file.content).toString('base64')}`;
      queueMicrotask(() => this.onload());
    }
  };
  try {
    const encoded = await encodeAttachment({ action: 'replace', file: { name: '..\\folder/contract\u0000.pdf', type: 'application/pdf', content: '%PDF-1.4' } });
    assert.equal(encoded.name, '..foldercontract.pdf');
    assert.equal(encoded.base64, Buffer.from('%PDF-1.4').toString('base64'));
    const omitted = await encodeAttachment({ action: 'replace', file: { name: 'contract.docx', type: '', content: 'PK' } });
    assert.equal(omitted.name, 'contract.docx');
    reads = 0;
    await assert.rejects(encodeAttachment({ action: 'replace', file: { name: 'contract.pdf', type: 'text/html', content: 'x' } }), error => error.code === 'ATTACHMENT_INVALID');
    await assert.rejects(encodeAttachment({ action: 'replace', file: { name: 'contract.exe', type: 'application/pdf', content: 'x' } }), /PDF หรือ DOCX/);
    assert.equal(reads, 0);
    const cached = await encodeAttachment({ action: 'replace', name: 'folder/cached.pdf', base64: 'JVBERi0xLjQ=' });
    assert.deepEqual(cached, { action: 'replace', name: 'foldercached.pdf', base64: 'JVBERi0xLjQ=' });
    await assert.rejects(encodeAttachment({ action: 'replace', name: 'cached.txt', base64: 'JVBERi0xLjQ=' }), error => error.code === 'ATTACHMENT_INVALID');
  } finally {
    globalThis.FileReader = originalReader;
  }
});

test('DOCDUE_APP_URL is accepted only as an https URL', () => {
  assert.equal(safeAppUrl('https://example.com/app?x=1'), 'https://example.com/app?x=1');
  assert.equal(safeAppUrl('https://example.com'), 'https://example.com/');
  for (const value of ['http://example.com', 'javascript:alert(1)', '//example.com', 'not a url', '', null, undefined, 42]) {
    assert.equal(safeAppUrl(value), '');
  }
});

test('pending Recipients capacity error is marked uncertain, encodeAttachment reuses base64, and history ACCESS_DENIED uses read wording', async () => {
  const { run: recipientCapRun } = writeBridge('saveRecipient', { ok: false, error: { code: 'DATA_LIMIT', table: 'Recipients', pending: true } });
  await assert.rejects(saveRecipient({ requestId: 'r-cap', name: 'A', active: true }, { run: recipientCapRun }), error =>
    error.code === 'DATA_LIMIT' && error.uncertain === true && error.message.includes('ชีต Recipients เต็ม'));

  const preEncoded = await encodeAttachment({ action: 'replace', name: 'cached.pdf', base64: 'JVBERi0xLjQ=' });
  assert.deepEqual(preEncoded, { action: 'replace', name: 'cached.pdf', base64: 'JVBERi0xLjQ=' });

  const { run: histDeniedRun } = writeBridge('getDocumentHistory', { ok: false, error: { code: 'ACCESS_DENIED' } });
  await assert.rejects(getDocumentHistory({ id: 'doc-1' }, { run: histDeniedRun }), /ไม่มีสิทธิ์อ่านประวัติเอกสาร/);

  const { run: dataInvalidRun } = writeBridge('saveDocument', { ok: false, error: { code: 'DATA_INVALID' } });
  await assert.rejects(saveDocument({ requestId: 'd-inv', record: {} }, { run: dataInvalidRun }), /พบข้อมูลที่ไม่ถูกต้องในตาราง/);
});

test('write adapters accept compact delta responses and reject malformed deltas', async () => {
  const record = { id: 'doc-1', revision: 2 };
  const common = { mode: 'live', serverTime: 1780000000000, today: '2026-12-15' };

  const saveDelta = { ...common, operation: 'create', record, records: [record], revision: 1 };
  const saveBridge = writeBridge('saveDocument', { ok: true, data: saveDelta });
  assert.deepEqual(await saveDocument({ requestId: 'delta-save', record: {} }, { run: saveBridge.run }), saveDelta);

  const updateDelta = { ...common, operation: 'update', record: { id: 'doc-1', revision: 3 }, records: [{ id: 'doc-1', revision: 3 }], revision: 3 };
  const updateBridge = writeBridge('saveDocument', { ok: true, data: updateDelta });
  assert.deepEqual(await saveDocument({ requestId: 'delta-update', record: { id: 'doc-1' } }, { run: updateBridge.run }), updateDelta);

  const renewDelta = { ...common, operation: 'renew', previousId: 'doc-1', record: { id: 'doc-2', revision: 1 }, records: [{ id: 'doc-2', revision: 1 }], revision: 1 };
  const renewBridge = writeBridge('renewDocument', { ok: true, data: renewDelta });
  assert.deepEqual(await renewDocument({ requestId: 'delta-renew', id: 'doc-1', revision: 2, record: {} }, { run: renewBridge.run }), renewDelta);

  const closeDelta = { ...common, operation: 'close', record: null, records: [], removedId: 'doc-2', revision: 3 };
  const closeBridge = writeBridge('closeDocument', { ok: true, data: closeDelta });
  assert.deepEqual(await closeDocument({ requestId: 'delta-close', id: 'doc-2', revision: 2 }, { run: closeBridge.run }), closeDelta);

  const recipientDelta = { ...common, operation: 'recipient-update', recipient: { id: 'person-1', name: 'ผู้รับ', active: true, emailConfigured: true, version: 'a'.repeat(64) } };
  const recipientBridge = writeBridge('saveRecipient', { ok: true, data: recipientDelta });
  assert.deepEqual(await saveRecipient({ requestId: 'delta-recipient' }, { run: recipientBridge.run }), recipientDelta);

  const malformedCases = [
    ['saveDocument', { ...saveDelta, operation: 'unknown' }],
    ['saveDocument', { ...saveDelta, record: { revision: 1 }, records: [] }],
    ['saveDocument', { ...saveDelta, serverTime: 'now' }],
    ['renewDocument', { ...renewDelta, previousId: '' }],
    ['renewDocument', { ...renewDelta, record: null, records: [] }],
    ['closeDocument', { ...closeDelta, record }],
    ['closeDocument', { ...closeDelta, records: [record] }],
    ['closeDocument', { ...closeDelta, removedId: '' }],
    ['saveRecipient', { ...recipientDelta, recipient: { ...recipientDelta.recipient, version: 'not-a-sha' } }],
  ];
  for (const [method, data] of malformedCases) {
    const { run } = writeBridge(method, { ok: true, data });
    const invoke = method === 'saveDocument' ? saveDocument : method === 'renewDocument' ? renewDocument : method === 'closeDocument' ? closeDocument : saveRecipient;
    await assert.rejects(invoke({ requestId: 'malformed' }, { run }), error => error.code === 'MALFORMED_RESPONSE' && error.uncertain === true);
  }
});

test('getSystemHealth supports demo mode, validates live health, and maps failures cleanly', async () => {
  const demo = await getSystemHealth({ mode: 'demo' });
  assert.equal(demo.mode, 'demo');
  assert.equal(demo.notificationHealth.available, true);
  assert.equal(demo.storageHealth.available, true);

  const health = {
    ok: true,
    data: {
      mode: 'live', serverTime: 1780000000000, today: '2026-12-15',
      notificationHealth: { available: true, today: '2026-12-15', runState: 'finished', triggerConfigured: true, sentToday: 2, needsReview: 0, needsFix: 0, pending: 1 },
      storageHealth: { available: true, limit: 10000, warnPercent: 75, alertPercent: 90, maxPercent: 10, maxTable: 'Documents', tables: {}, autoArchive: {} },
    },
  };
  const { run } = writeBridge('getSystemHealth', health);
  assert.deepEqual(await getSystemHealth({ run }), health.data);

  const denied = writeBridge('getSystemHealth', { ok: false, error: { code: 'ACCESS_DENIED' } });
  await assert.rejects(getSystemHealth({ run: denied.run }), error => error.code === 'ACCESS_DENIED' && /ไม่มีสิทธิ์/.test(error.message));

  const malformed = writeBridge('getSystemHealth', { ok: true, data: { ...health.data, storageHealth: null } });
  await assert.rejects(getSystemHealth({ run: malformed.run }), /ไม่ครบถ้วน/);

  const stalled = { withSuccessHandler() { return this; }, withFailureHandler() { return this; }, getSystemHealth() {} };
  await assert.rejects(getSystemHealth({ run: stalled, timeoutMs: 5 }), /ใช้เวลานาน/);
});

test('decodeBase64 returns the original bytes inside the browser or Node fallback path', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = undefined;
    const bytes = await decodeBase64(Buffer.from('%PDF-1.4\nfallback').toString('base64'));
    assert.equal(Buffer.from(bytes).toString('utf8'), '%PDF-1.4\nfallback');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
