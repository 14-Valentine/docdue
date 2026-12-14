import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { build as esbuild, stop as stopEsbuild } from 'esbuild';
import { sendEmailTest, safeAppUrl } from '../src/api.js';
import { DEMO_RECORDS, RECORDS_PAGE_SIZE, buildRecordIndex, buildRecipientMap, collectAddedDialogs, filterRecords, formatBudget, formatBudgetSatang, formatThaiDateTime, getStatus, daysLeft, documentTypeKey, startYear, isDraftDirty, lazyDraftSnapshot, observeDialogs, paginateRecords, resolveRecordsPage, syncRecordsPage } from '../src/model.js';

// Exercise the actual event handler without starting Chrome or sending email.
// This checks state transitions, not React rendering or browser accessibility.
const source = await readFile(new URL('../src/RecipientsDialog.jsx', import.meta.url), 'utf8');
const handler = source.slice(source.indexOf('  async function sendTest('), source.indexOf('  const uncertainEntries'));

function flow(initialResponse) {
  let response = initialResponse;
  const callbacks = {};
  const requests = [];
  let calls = 0;
  const run = {
    withSuccessHandler(fn) { callbacks.success = fn; return this; },
    withFailureHandler(fn) { callbacks.failure = fn; return this; },
    sendEmailTest(request) {
      calls += 1;
      requests.push(request);
      if (response) queueMicrotask(() => callbacks.success(response));
    },
  };
  const state = {
    crypto: { randomUUID },
    confirmTarget: { id: 'test-recipient', version: 'a'.repeat(64) }, sending: false, saving: false,
    get busy() { return this.saving || this.sending; },
    testRequest: { current: null }, sendPending: { current: false }, acknowledgedUncertain: { current: {} }, queuedRequests: {}, uncertainRequests: {},
    sendEmailTest: request => sendEmailTest(request, { run, timeoutMs: 5 }),
  };
  for (const name of ['Sending', 'TestNotice', 'ConfirmTarget']) {
    const key = name[0].toLowerCase() + name.slice(1);
    state[`set${name}`] = value => { state[key] = value; };
  }
  state.setQueuedRequests = update => { state.queuedRequests = update(state.queuedRequests); };
  state.setUncertainRequests = update => { state.uncertainRequests = update(state.uncertainRequests); };
  vm.createContext(state);
  vm.runInContext(`${handler}\nglobalThis.invoke = sendTest;`, state);
  return { state, callbacks, requests, calls: () => calls, setResponse: value => { response = value; } };
}

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await esbuild({
  stdin: {
    contents: `
      import React from 'react';
      import { renderToStaticMarkup } from 'react-dom/server.browser';
      import { DataContext, Records, validateAttachmentFile, attachmentViewerState } from './src/main.jsx';
      export function renderRecords(context, props) {
        return renderToStaticMarkup(<DataContext.Provider value={context}><Records {...props} /></DataContext.Provider>);
      }
      export { validateAttachmentFile, attachmentViewerState };
    `,
    resolveDir: projectRoot,
    loader: 'jsx',
    sourcefile: 'email-send-flow-entry.jsx',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  jsx: 'transform',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'silent',
});
await stopEsbuild();
class TestMessageChannel {
  constructor() {
    const makePort = () => ({ onmessage: null, close() {}, start() {}, unref() {}, postMessage() {} });
    this.port1 = makePort();
    this.port2 = makePort();
    this.port1.postMessage = () => setImmediate(() => this.port2.onmessage?.({ data: null }));
    this.port2.postMessage = () => setImmediate(() => this.port1.onmessage?.({ data: null }));
  }
}
globalThis.MessageChannel = TestMessageChannel;
const viewModule = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);

test('queued email displays waiting and checks the original request without sending again', async () => {
  const requestId = randomUUID();
  const { state, requests, setResponse } = flow({ ok: true, data: { queued: true, requestId } });
  const target = state.confirmTarget;
  await state.invoke();
  assert.equal(state.testNotice.waiting, true);
  assert.equal(state.queuedRequests[target.id].requestId, requestId);
  setResponse({ ok: true, data: { accepted: true } });
  await state.invoke(target, true);
  assert.equal(requests[1].statusOnly, true);
  assert.equal(requests[1].requestId, requestId);
  assert.equal(state.queuedRequests[target.id], null);
  assert.equal(state.testNotice.accepted, true);
});

test('email success releases sending state, dismisses confirmation, and sends once', async () => {
  const { state, calls } = flow({ ok: true, data: { accepted: true } });
  const pending = state.invoke();
  assert.equal(state.sending, true);
  await state.invoke();
  await pending;
  assert.equal(calls(), 1);
  assert.equal(state.sending, false);
  assert.equal(state.confirmTarget, null);
  assert.equal(state.testNotice.accepted, true);
  assert.equal(state.testRequest.current, null);
});

test('email testing cannot start while recipient settings are being saved', async () => {
  const { state, calls } = flow({ ok: true, data: { accepted: true } });
  state.saving = true;
  await state.invoke();
  assert.equal(calls(), 0);
  state.saving = false;
  await state.invoke();
  assert.equal(calls(), 1);
});

test('email rejection releases sending state and displays failure', async () => {
  const { state } = flow({ ok: false, error: { code: 'MAIL_QUOTA_EXCEEDED' } });
  await state.invoke();
  assert.equal(state.sending, false);
  assert.equal(state.confirmTarget, null);
  assert.equal(state.testNotice.accepted, false);
  assert.deepEqual(state.uncertainRequests, {});
});

test('email timeout releases sending state, keeps per-recipient uncertainty map, and ignores late success', async () => {
  const { state, callbacks, calls } = flow();
  await state.invoke();
  assert.equal(state.sending, false);
  assert.equal(state.confirmTarget, null);
  assert.equal(state.testNotice.accepted, false);
  assert.ok(state.uncertainRequests['test-recipient']);
  const notice = state.testNotice;
  callbacks.success({ ok: true, data: { accepted: true } });
  await Promise.resolve();
  assert.equal(state.testNotice, notice);
  assert.equal(calls(), 1);
  // A second recipient timeout does not overwrite the first recipient's uncertain guard.
  await state.invoke({ id: 'second-recipient', version: 'b'.repeat(64) }, false);
  assert.ok(state.uncertainRequests['test-recipient']);
  assert.ok(state.uncertainRequests['second-recipient']);
});

test('pagination slices 50-row pages, clamps out-of-range pages, and resets when filters change', () => {
  const rows = Array.from({ length: 137 }, (_, index) => ({ id: `r${index}` }));
  assert.equal(RECORDS_PAGE_SIZE, 50);
  const first = paginateRecords(rows, 1);
  assert.deepEqual({ page: first.page, pageCount: first.pageCount, total: first.total, count: first.records.length }, { page: 1, pageCount: 3, total: 137, count: 50 });
  assert.equal(first.records[0].id, 'r0');
  const second = paginateRecords(rows, 2);
  assert.equal(second.records[0].id, 'r50');
  const last = paginateRecords(rows, 3);
  assert.equal(last.records[0].id, 'r100');
  assert.equal(last.records.length, 37);
  const clampedHigh = paginateRecords(rows, 99);
  assert.equal(clampedHigh.page, 3);
  assert.equal(clampedHigh.records.at(-1).id, 'r136');
  assert.equal(paginateRecords(rows, -4).page, 1);
  assert.deepEqual(paginateRecords([], 5), { page: 1, pageCount: 1, total: 0, records: [] });
  let pageState = { filterKey: 'status=expired', page: 3 };
  assert.equal(resolveRecordsPage(pageState, 'status=expired', 3), 3);
  assert.equal(resolveRecordsPage(pageState, 'status=soon', 3), 1);
  pageState = syncRecordsPage(pageState, 'status=soon');
  assert.deepEqual(pageState, { filterKey: 'status=soon', page: 1 });
  pageState = syncRecordsPage(pageState, 'status=expired');
  assert.deepEqual(pageState, { filterKey: 'status=expired', page: 1 });
  assert.equal(syncRecordsPage(pageState, 'status=expired'), pageState);
  assert.equal(resolveRecordsPage({ filterKey: 'same', page: 9 }, 'same', 2), 2);
});

test('Records renders only the mobile list at <=950px and only the desktop table above it', () => {
  const record = { id: 'r1', companyName: 'บริษัททดสอบ จำกัด', name: 'เอกสารทดสอบ', detail: 'รายละเอียด', branch: 'นวนคร', documentNumber: 'DOC-001', documentType: 'สัญญา', location: 'สำนักงาน', budget: 1200, startDate: '2026-05-06', endDate: '2027-06-05', notify: true, reminderDays: [30, 7], recipientIds: ['a'] };
  const props = { records: [record], filtered: false, onClearFilters() {}, onAdd() {}, onEdit() {}, onCloseRecord() {}, onRenew() {}, onHistory() {} };
  const context = { readOnly: false, today: '2027-05-06', recordIndex: buildRecordIndex([record], '2027-05-06'), recipientDirectory: buildRecipientMap([{ id: 'a', name: 'ผู้ดูแล A' }]) };
  function renderAt(compact) {
    const originalWindow = globalThis.window;
    globalThis.window = { matchMedia: () => ({ matches: compact, addEventListener() {}, removeEventListener() {} }) };
    try {
      return viewModule.renderRecords(context, props);
    } finally {
      if (originalWindow === undefined) delete globalThis.window;
      else globalThis.window = originalWindow;
    }
  }
  const mobile = renderAt(true);
  assert.match(mobile, /class="mobile-records"/);
  assert.match(mobile, /class="record-card"/);
  assert.doesNotMatch(mobile, /active-table/);
  assert.doesNotMatch(mobile, /<table/);
  const desktop = renderAt(false);
  assert.match(desktop, /class="table-wrap active-table"/);
  assert.match(desktop, /<table/);
  assert.doesNotMatch(desktop, /mobile-records/);
  assert.doesNotMatch(desktop, /class="record-card"/);
});

test('attachment selection validates allowlisted names, MIME types, sizes, and viewer mode follows blob type', () => {
  const pdf = new File([new Uint8Array([1, 2, 3])], 'contract.pdf', { type: 'application/pdf' });
  assert.equal(viewModule.validateAttachmentFile(pdf), pdf);
  const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const docx = new File([new Uint8Array([1])], 'contract.docx', { type: docxType });
  assert.equal(viewModule.validateAttachmentFile(docx), docx);
  const sanitized = viewModule.validateAttachmentFile(new File([new Uint8Array([1])], '../unsafe/contract.pdf', { type: 'application/pdf' }));
  assert.equal(sanitized.name, '..unsafecontract.pdf');
  assert.equal(viewModule.validateAttachmentFile(new File([new Uint8Array([1])], 'contract.pdf', { type: docxType })), null);
  assert.equal(viewModule.validateAttachmentFile({ name: 'contract.exe', type: 'application/pdf', size: 10 }), null);
  assert.equal(viewModule.validateAttachmentFile({ name: 'contract.pdf', type: 'application/pdf', size: 0 }), null);
  assert.equal(viewModule.validateAttachmentFile({ name: 'contract.pdf', type: 'application/pdf', size: 5 * 1024 * 1024 + 1 }), null);
  const pdfNamedDocx = new File([new Uint8Array([1])], 'contract.docx', { type: 'application/pdf' });
  assert.deepEqual(viewModule.attachmentViewerState(pdfNamedDocx, true), { pdf: true, inlinePdf: true });
  const docxNamedPdf = new File([new Uint8Array([1])], 'contract.pdf', { type: docxType });
  assert.deepEqual(viewModule.attachmentViewerState(docxNamedPdf, true), { pdf: false, inlinePdf: false });
  assert.deepEqual(viewModule.attachmentViewerState(pdf, false), { pdf: true, inlinePdf: false });
  assert.deepEqual(viewModule.attachmentViewerState(null, true), { pdf: false, inlinePdf: false });
  assert.equal(safeAppUrl('https://example.com/docdue?x=1'), 'https://example.com/docdue?x=1');
  assert.equal(safeAppUrl('javascript:alert(1)'), '');
  assert.equal(safeAppUrl('http://example.com/docdue'), '');
  assert.equal(safeAppUrl('not a url'), '');
});

test('draft snapshots stay lazy, dirty checks track every signal, and toast observation only collects dialogs', () => {
  let serializations = 0;
  const draft = { name: 'A', nested: { toJSON() { serializations += 1; return { name: 'A' }; } } };
  const first = lazyDraftSnapshot(draft, undefined);
  assert.equal(serializations, 1);
  const second = lazyDraftSnapshot({ name: 'B' }, first);
  assert.equal(second, first);
  assert.equal(serializations, 1);
  assert.equal(JSON.parse(first).nested.name, 'A');
  assert.equal(isDraftDirty(first, first), false);
  assert.equal(isDraftDirty('{"name":"B"}', first), true);
  assert.equal(isDraftDirty(first, first, '7'), true);
  assert.equal(isDraftDirty(first, first, '', { action: 'remove' }), true);
  const dialog = { nodeType: 1, matches: selector => selector === 'dialog', querySelectorAll: () => [] };
  const nested = { nodeType: 1, matches: () => false, querySelectorAll: selector => selector === 'dialog' ? [dialog] : [] };
  const unrelated = { nodeType: 1, matches: () => false, querySelectorAll: () => [] };
  const text = { nodeType: 3 };
  assert.deepEqual(collectAddedDialogs([unrelated, text, nested, dialog, null]), [dialog]);
  const observations = [];
  const observer = { observe(target, options) { observations.push({ target, options }); } };
  const openDialog = { ...dialog, open: true };
  const doc = {
    dialogs: [openDialog],
    querySelectorAll(selector) {
      if (selector === 'dialog') return this.dialogs;
      if (selector === 'dialog[open]') return this.dialogs.filter(item => item.open);
      return [];
    },
  };
  let portalHost;
  const handleMutations = observeDialogs({ root: unrelated, observer, document: doc, onDialogs: value => { portalHost = value; } });
  assert.deepEqual(observations[0], { target: unrelated, options: { childList: true, subtree: true } });
  assert.equal(observations.some(item => item.target === unrelated && item.options.attributeFilter), false);
  assert.equal(observations.some(item => item.target === openDialog && item.options.attributeFilter?.[0] === 'open'), true);
  assert.equal(portalHost, openDialog);
  const addedDialog = { ...dialog, open: false };
  doc.dialogs.push(addedDialog);
  handleMutations([{ type: 'childList', addedNodes: [unrelated, addedDialog] }]);
  const addedObservations = observations.filter(item => item.target === addedDialog).length;
  assert.equal(addedObservations, 1);
  handleMutations([{ type: 'childList', addedNodes: [addedDialog] }]);
  assert.equal(observations.filter(item => item.target === addedDialog).length, addedObservations);
  addedDialog.open = true;
  handleMutations([{ type: 'attributes', target: addedDialog, addedNodes: [] }]);
  assert.equal(portalHost, addedDialog);
});

test('record index, deferred search output, recipient map, and formatters stay behaviorally consistent', () => {
  const today = '2027-05-06';
  const index = buildRecordIndex(DEMO_RECORDS, today);
  assert.equal(index.size, DEMO_RECORDS.length);
  for (const record of DEMO_RECORDS) {
    const cached = index.get(record.id);
    assert.equal(cached.status, getStatus(record, today));
    assert.equal(cached.days, record.expiryMode === 'undated' ? null : daysLeft(record.endDate, today));
    assert.equal(cached.searchKey, `${record.companyName || ''} ${record.documentNumber || ''} ${record.name} ${record.detail}`.toLocaleLowerCase('th'));
    assert.equal(cached.year, String(startYear(record.startDate)));
    assert.equal(cached.typeKey, documentTypeKey(record.documentType));
  }
  const queries = ['', 'ส', 'สัญ', 'สัญญา'];
  let deferredRender = [];
  for (const query of queries) deferredRender = filterRecords(DEMO_RECORDS, { search: query, sort: 'asc', today, index });
  assert.deepEqual(deferredRender.map(record => record.id), filterRecords(DEMO_RECORDS, { search: 'สัญญา', sort: 'asc', today }).map(record => record.id));
  assert.deepEqual(filterRecords(DEMO_RECORDS, { search: 'พ.ร.บ.', today, index }), filterRecords(DEMO_RECORDS, { search: 'พ.ร.บ.', today }));
  const directory = buildRecipientMap([{ id: 'a', name: 'ผู้ดูแล A' }, { id: 'b', name: 'ผู้ดูแล B' }, { id: 'a', name: 'ผู้ดูแล A (ใหม่)' }]);
  assert.equal(directory.size, 2);
  assert.equal(directory.get('a'), 'ผู้ดูแล A (ใหม่)');
  assert.equal([...directory.keys()].join(','), 'a,b');
  assert.equal(formatBudget(15000), formatBudgetSatang(1500000n));
  assert.equal(formatBudget(1234.5), formatBudgetSatang(123450n));
  const stamp = formatThaiDateTime('2027-05-06T03:04:00Z');
  assert.equal(stamp, '6 พ.ค. 2027 10:04');
  assert.equal(formatThaiDateTime('2027-05-06T03:04:00Z'), stamp);
  assert.equal(formatThaiDateTime(''), '');
  assert.equal(formatThaiDateTime('not-a-date'), '');
});

test('sendTest preserves uncertain inbox acknowledgement on pre-send BUSY/quota errors and blocks double-submit before React state commits', async () => {
  const { state, calls, requests, setResponse } = flow({ ok: false, error: { code: 'MAIL_QUOTA_EXCEEDED' } });
  const target = state.confirmTarget;
  const ackId = randomUUID();
  state.acknowledgedUncertain.current[target.id] = ackId;
  await state.invoke(target, false);
  assert.equal(state.acknowledgedUncertain.current[target.id], ackId);

  // Double-submit guard even if setSending is deferred (like React batching)
  const originalSetSending = state.setSending;
  state.setSending = () => {};
  setResponse({ ok: true, data: { accepted: true } });
  const first = state.invoke(target, false);
  const second = state.invoke(target, false);
  await Promise.all([first, second]);
  state.setSending = originalSetSending;
  assert.equal(calls(), 2); // 1 from quota + 1 from first (second blocked by sendPending)
  assert.equal(requests[1].acknowledgeUncertainRequestId, ackId);
  assert.equal(state.acknowledgedUncertain.current[target.id], undefined);
});
