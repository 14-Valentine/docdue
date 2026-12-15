import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build as esbuild, stop as stopEsbuild } from 'esbuild';
import { JSDOM } from 'jsdom';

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

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://docdue.test/',
});
after(() => dom.window.close());
const { window } = dom;
Object.defineProperty(globalThis, 'window', { value: window, configurable: true });
Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
for (const name of ['HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLDialogElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'Node', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'File', 'Blob', 'FormData']) {
  if (window[name] !== undefined) Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
}
window.scrollTo = () => {};
window.matchMedia = query => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent: () => false,
});
window.HTMLDialogElement.prototype.showModal = function showModal() { this.setAttribute('open', ''); };
window.HTMLDialogElement.prototype.show = function show() { this.setAttribute('open', ''); };
window.HTMLDialogElement.prototype.close = function close() {
  this.removeAttribute('open');
  this.dispatchEvent(new window.Event('close'));
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

async function loadAppModule(live) {
  const { outputFiles } = await esbuild({
    stdin: {
      contents: `
        import React, { act } from 'react';
        import { createRoot } from 'react-dom/client';
        import { App } from './src/main.jsx';
        export { React, act, createRoot, App };
      `,
      resolveDir: projectRoot,
      loader: 'jsx',
      sourcefile: live ? 'app-navigation-live.jsx' : 'app-navigation-demo.jsx',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    jsx: 'transform',
    define: {
      'process.env.NODE_ENV': '"development"',
      'globalThis.DOCDUE_MODE': live ? '"live"' : 'undefined',
    },
    logLevel: 'silent',
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
}

const demoView = await loadAppModule(false);
const liveView = await loadAppModule(true);
await stopEsbuild();

const text = element => (element?.textContent || '').replace(/\s+/g, ' ').trim();
const buttonByText = (container, label, selector = 'button') => [...container.querySelectorAll(selector)].find(button => text(button).startsWith(label));
const settle = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));

function liveBootstrap(records, overrides = {}) {
  return {
    mode: 'live',
    today: '2027-05-06',
    user: { name: 'ผู้ดูแลระบบ', email: 'owner@example.com' },
    isOwner: true,
    branches: ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'],
    recipients: [],
    recipientSettings: [],
    records,
    readOnly: false,
    notificationHour: 8,
    ...overrides,
  };
}

function activeRecord(id, name, overrides = {}) {
  return {
    id,
    companyName: 'บริษัททดสอบ',
    documentNumber: `DOC-${id}`,
    documentType: 'สัญญา',
    location: 'สำนักงานนวนคร',
    budget: 15000,
    name,
    detail: `รายละเอียด ${name}`,
    branch: 'นวนคร',
    startDate: '2026-05-06',
    endDate: '2027-06-05',
    notify: true,
    reminderDays: [30, 7],
    recipientIds: [],
    revision: 1,
    lifecycle: 'active',
    ...overrides,
  };
}

function archivedRecord(id, name) {
  return {
    id,
    companyName: 'บริษัทเดิม',
    documentNumber: `OLD-${id}`,
    documentType: 'สัญญา',
    location: 'สำนักงานเดิม',
    budget: 5000,
    name,
    detail: `ปิดแล้ว ${name}`,
    branch: 'ชลบุรี',
    startDate: '2025-05-06',
    endDate: '2026-05-05',
    notify: false,
    reminderDays: [],
    recipientIds: [],
    closeNote: `สิ้นสุดสัญญา ${name}`,
    closedAt: '2026-05-06T03:04:00.000Z',
    lifecycle: 'archived',
    revision: 2,
  };
}

function installBridge(bootstrap, archived = []) {
  const calls = [];
  const responseForArchive = request => ({
    ok: true,
    data: {
      records: typeof archived === 'function' ? archived(request) : archived,
      nextOffset: null,
      total: (typeof archived === 'function' ? archived(request) : archived).length,
    },
  });
  const chain = success => ({
    withSuccessHandler(handler) { success = handler; return this; },
    withFailureHandler() { return this; },
    getBootstrap() {
      calls.push({ method: 'getBootstrap' });
      queueMicrotask(() => success({ ok: true, data: structuredClone(bootstrap) }));
    },
    listArchivedDocuments(request) {
      calls.push({ method: 'listArchivedDocuments', request });
      queueMicrotask(() => success(responseForArchive(request)));
    },
  });
  const run = { withSuccessHandler(handler) { return chain(handler); } };
  globalThis.google = { script: { run } };
  return calls;
}

function defaultHealth(bootstrap) {
  return {
    ok: true,
    data: {
      mode: 'live',
      serverTime: Date.now(),
      today: bootstrap.today,
      notificationHealth: { available: true, today: bootstrap.today, runState: 'finished', triggerConfigured: true, sentToday: 0, needsReview: 0, needsFix: 0, pending: 0 },
      storageHealth: { available: true, limit: 10000, warnPercent: 75, alertPercent: 90, maxPercent: 0, maxTable: 'Documents', tables: {}, autoArchive: { enabled: true } },
    },
  };
}

function installBridgeHandlers(bootstrap, handlers = {}) {
  const calls = [];
  const defaults = {
    getBootstrap: () => ({ ok: true, data: structuredClone(bootstrap) }),
    listArchivedDocuments: () => ({ ok: true, data: { records: [], nextOffset: null, total: 0 } }),
    getSystemHealth: () => defaultHealth(bootstrap),
  };
  function invoke(success, failure, method, request) {
    calls.push({ method, ...(request === undefined ? {} : { request }) });
    const handler = handlers[method] || defaults[method];
    queueMicrotask(() => {
      if (!handler) { failure(new Error(`Unexpected call: ${method}`)); return; }
      try {
        const result = handler(request);
        if (result && result.__failure) failure(new Error(result.message || 'Mock failure'));
        else if (result && result.__error) success(result.__error);
        else success(result);
      } catch (error) {
        failure(error);
      }
    });
  }
  const make = (success, failure) => ({
    withSuccessHandler(handler) { return make(handler, failure); },
    withFailureHandler(handler) { return make(success, handler); },
    getBootstrap() { invoke(success, failure, 'getBootstrap'); },
    listArchivedDocuments(request) { invoke(success, failure, 'listArchivedDocuments', request); },
    saveDocument(request) { invoke(success, failure, 'saveDocument', request); },
    renewDocument(request) { invoke(success, failure, 'renewDocument', request); },
    closeDocument(request) { invoke(success, failure, 'closeDocument', request); },
    saveRecipient(request) { invoke(success, failure, 'saveRecipient', request); },
    getSystemHealth() { invoke(success, failure, 'getSystemHealth'); },
    getDocumentHistory(request) { invoke(success, failure, 'getDocumentHistory', request); },
    openDocumentAttachment(request) { invoke(success, failure, 'openDocumentAttachment', request); },
    sendEmailTest(request) { invoke(success, failure, 'sendEmailTest', request); },
  });
  globalThis.google = { script: { run: make(handler => handler, () => {}) } };
  return calls;
}

async function mount(view, { live = false, bootstrap, archived = [], handlers = null } = {}) {
  const calls = live ? (handlers ? installBridgeHandlers(bootstrap, handlers) : installBridge(bootstrap, archived)) : [];
  if (!live) delete globalThis.google;
  window.document.body.innerHTML = '<div id="root"></div>';
  const container = window.document.getElementById('root');
  const root = view.createRoot(container);
  await view.act(async () => {
    root.render(view.React.createElement(view.App));
    await settle();
  });
  return { view, root, container, calls };
}

async function unmount(app) {
  await app.view.act(async () => { app.root.unmount(); });
  app.container.remove();
  delete globalThis.google;
}

async function click(app, element) {
  assert.ok(element, 'expected a clickable element');
  await app.view.act(async () => {
    element.click();
    await settle();
  });
}

async function setInput(app, input, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  await app.view.act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await settle();
  });
}

async function setSelect(app, select, value) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
  await app.view.act(async () => {
    setter.call(select, value);
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    await settle();
  });
}

async function closeDirtyDialog(app, dialog) {
  await click(app, dialog.querySelector('button[aria-label="ปิดฟอร์ม"]'));
  const confirmDialog = [...app.container.querySelectorAll('dialog.confirm-dialog[open]')].at(-1);
  if (confirmDialog) await click(app, buttonByText(confirmDialog, 'ออกจากฟอร์ม'));
}

function assertHealthy(container) {
  assert.ok(container.querySelector('.app-shell'), 'App should render its shell');
  assert.equal(container.querySelector('.connection-page'), null, 'App should not be stuck on the connection page');
  assert.doesNotMatch(text(container), /เกิดข้อผิดพลาดในการแสดงผล/);
}

function subtitle(container) {
  return text(container.querySelector('.page-heading p'));
}

function statValue(container, title) {
  const card = [...container.querySelectorAll('.stat-card')].find(item => text(item).includes(title));
  return text(card?.querySelector('.stat-value'));
}

test('App renders the dashboard for zero and populated records without an error boundary', async () => {
  const empty = await mount(liveView, { live: true, bootstrap: liveBootstrap([]) });
  try {
    assertHealthy(empty.container);
    assert.equal(text(empty.container.querySelector('h1')), 'ภาพรวมเอกสาร');
    assert.equal(subtitle(empty.container), 'ติดตามสถานะเอกสารทั้งหมด 0 รายการ · ทุกสาขา');
    assert.match(statValue(empty.container, 'เอกสารทั้งหมด'), /^0/);
  } finally {
    await unmount(empty);
  }

  const populated = await mount(demoView);
  try {
    assertHealthy(populated.container);
    assert.equal(text(populated.container.querySelector('h1')), 'ภาพรวมเอกสาร');
    assert.equal(subtitle(populated.container), 'ติดตามสถานะเอกสารทั้งหมด 12 รายการ · ทุกสาขา');
    assert.match(statValue(populated.container, 'เอกสารทั้งหมด'), /^12/);
    assert.match(text(buttonByText(populated.container, 'รายการเอกสาร')), /12/);
  } finally {
    await unmount(populated);
  }
});

test('records view renders the tracked subtitle and empty state with zero records', async () => {
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap([]) });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    assertHealthy(app.container);
    assert.equal(text(app.container.querySelector('h1')), 'รายการเอกสาร');
    assert.equal(subtitle(app.container), 'กำลังติดตาม 0 จาก 0 รายการ');
    const emptyState = app.container.querySelector('.empty-state');
    assert.match(text(emptyState), /ยังไม่มีเอกสารที่ติดตาม/);
    assert.ok(buttonByText(emptyState, 'เพิ่มเอกสาร'), 'empty state should offer the add action');
  } finally {
    await unmount(app);
  }
});

test('read-only records view hides the empty-state add action and disables topbar add', async () => {
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap([], { readOnly: true }) });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    assertHealthy(app.container);
    assert.equal(subtitle(app.container), 'กำลังติดตาม 0 จาก 0 รายการ');
    assert.equal(app.container.querySelector('.empty-state button'), null);
    const addButtons = [...app.container.querySelectorAll('button')].filter(button => text(button) === 'เพิ่มเอกสาร');
    assert.ok(addButtons.length >= 1);
    assert.ok(addButtons.every(button => button.disabled));
  } finally {
    await unmount(app);
  }
});

test('records view renders populated records and tracked counts without crashing', async () => {
  const app = await mount(demoView);
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    assertHealthy(app.container);
    assert.equal(text(app.container.querySelector('h1')), 'รายการเอกสาร');
    assert.equal(subtitle(app.container), 'กำลังติดตาม 12 จาก 12 รายการ');
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 12);
    const allChip = [...app.container.querySelectorAll('.status-chip')].find(chip => text(chip).startsWith('ทั้งหมด'));
    assert.equal(text(allChip?.querySelector('.chip-count')), '12');
  } finally {
    await unmount(app);
  }
});

test('archived mode handles empty and populated archives, then returns to active records and dashboard', async () => {
  let archived = [];
  const records = [activeRecord('r1', 'สัญญาเช่าสำนักงาน'), activeRecord('r2', 'ใบอนุญาตประกอบกิจการ')];
  const app = await mount(liveView, {
    live: true,
    bootstrap: liveBootstrap(records),
    archived: () => archived,
  });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    assert.equal(subtitle(app.container), 'กำลังติดตาม 2 จาก 2 รายการ');

    await click(app, buttonByText(app.container, 'ปิดแล้ว'));
    assertHealthy(app.container);
    assert.equal(text(app.container.querySelector('h1')), 'รายการเอกสาร');
    assert.equal(subtitle(app.container), 'ค้นหาเอกสารที่ปิดรายการและประวัติย้อนหลัง');
    assert.match(text(app.container.querySelector('.archive-message')), /ไม่พบรายการที่ปิดแล้ว/);

    await click(app, buttonByText(app.container, 'กำลังติดตาม'));
    assert.equal(subtitle(app.container), 'กำลังติดตาม 2 จาก 2 รายการ');
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 2);

    archived = [archivedRecord('a1', 'สัญญาเก่า'), archivedRecord('a2', 'ใบรับรองเก่า')];
    await click(app, buttonByText(app.container, 'ปิดแล้ว'));
    assertHealthy(app.container);
    assert.equal(subtitle(app.container), 'ค้นหาเอกสารที่ปิดรายการและประวัติย้อนหลัง');
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 2);
    assert.match(text(app.container), /สัญญาเก่า/);
    assert.match(text(app.container), /สิ้นสุดสัญญา สัญญาเก่า/);

    await click(app, buttonByText(app.container, 'กำลังติดตาม'));
    await click(app, buttonByText(app.container, 'ภาพรวม'));
    assertHealthy(app.container);
    assert.equal(text(app.container.querySelector('h1')), 'ภาพรวมเอกสาร');
    assert.equal(subtitle(app.container), 'ติดตามสถานะเอกสารทั้งหมด 2 รายการ · ทุกสาขา');
  } finally {
    await unmount(app);
  }
});

test('filtering to zero matches shows the filtered empty state and clearing restores records', async () => {
  const app = await mount(demoView);
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    const input = app.container.querySelector('input[aria-label="ค้นหารายการ"]');
    await setInput(app, input, 'zzzz-no-match');
    assertHealthy(app.container);
    assert.equal(subtitle(app.container), 'กำลังติดตาม 0 จาก 12 รายการ');
    const emptyState = app.container.querySelector('.empty-state');
    assert.match(text(emptyState), /ไม่พบเอกสารที่ตรงกับตัวกรอง/);
    await click(app, buttonByText(emptyState, 'ล้างตัวกรอง'));
    assert.equal(subtitle(app.container), 'กำลังติดตาม 12 จาก 12 รายการ');
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 12);
  } finally {
    await unmount(app);
  }
});

test('add document dialog opens from both records entry points and closes cleanly', async () => {
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap([]) });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    await click(app, app.container.querySelector('.empty-state button.primary'));
    let dialog = app.container.querySelector('dialog.record-dialog[open]');
    assert.ok(dialog, 'empty-state add should open the record form');
    assert.match(text(dialog), /เพิ่มเอกสาร/);
    await click(app, dialog.querySelector('button[aria-label="ปิดฟอร์ม"]'));
    assert.equal(app.container.querySelector('dialog.record-dialog[open]'), null);

    await click(app, app.container.querySelector('.page-actions .add-button'));
    dialog = app.container.querySelector('dialog.record-dialog[open]');
    assert.ok(dialog, 'topbar add should open the record form');
    assert.match(text(dialog), /เพิ่มเอกสาร/);
    await click(app, buttonByText(dialog, 'ยกเลิก'));
    assert.equal(app.container.querySelector('dialog.record-dialog[open]'), null);
    assertHealthy(app.container);
  } finally {
    await unmount(app);
  }
});

test('definite save retry error clears the uncertain lock and re-enables form inputs', async () => {
  let attempts = 0;
  const app = await mount(liveView, {
    live: true,
    bootstrap: liveBootstrap([]),
    handlers: {
      saveDocument: () => {
        attempts += 1;
        return attempts === 1 ? { __failure: true, message: 'network interrupted' } : { ok: false, error: { code: 'VALIDATION_FAILED' } };
      },
    },
  });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    await click(app, app.container.querySelector('.empty-state button.primary'));
    const dialog = app.container.querySelector('dialog.record-dialog[open]');
    const nameInput = dialog.querySelector('input[data-autofocus]');
    await setInput(app, nameInput, 'เอกสารทดสอบ');
    const dateInputs = dialog.querySelectorAll('input[type="date"]');
    await setInput(app, dateInputs[0], '2026-05-06');
    await setInput(app, dateInputs[1], '2027-05-06');

    await click(app, dialog.querySelector('button[type="submit"]'));
    assert.equal(attempts, 1);
    assert.equal(nameInput.disabled, true);
    assert.match(text(dialog.querySelector('button[type="submit"]')), /ลองส่งคำขอเดิมอีกครั้ง/);

    await click(app, dialog.querySelector('button[type="submit"]'));
    assert.equal(attempts, 2);
    assert.equal(nameInput.disabled, false);
    assert.match(text(dialog.querySelector('button[type="submit"]')), /บันทึก/);
  } finally {
    await unmount(app);
  }
});

test('add form derives BE year from endDate while edit form derives it from startDate across year boundaries', async () => {
  const record = activeRecord('r-year', 'เอกสารข้ามปี', { startDate: '2026-12-15', endDate: '2027-01-15' });
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap([record]) });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    await click(app, app.container.querySelector('.page-actions .add-button'));
    let dialog = app.container.querySelector('dialog.record-dialog[open]');
    let yearInput = dialog.querySelector('input[readonly]');
    assert.equal(yearInput.getAttribute('placeholder'), 'คำนวณจากวันที่สิ้นสุด');
    const dateInputs = dialog.querySelectorAll('input[type="date"]');
    await setInput(app, dateInputs[0], '2026-12-15');
    await setInput(app, dateInputs[1], '2027-01-15');
    assert.equal(yearInput.value, '2570');
    await closeDirtyDialog(app, dialog);
    assert.equal(app.container.querySelector('dialog.record-dialog[open]'), null);

    const row = [...app.container.querySelectorAll('.table-wrap.active-table tbody tr')].find(item => text(item).includes('เอกสารข้ามปี'));
    await click(app, buttonByText(row, 'แก้ไข'));
    dialog = app.container.querySelector('dialog.record-dialog[open]');
    yearInput = dialog.querySelector('input[readonly]');
    assert.equal(yearInput.getAttribute('placeholder'), 'คำนวณจากวันที่เริ่มต้น');
    assert.equal(yearInput.value, '2569');
  } finally {
    await unmount(app);
  }
});

test('future-start records show the additional not-started badge without changing status counts', async () => {
  const record = activeRecord('future', 'เอกสารอนาคต', { startDate: '2027-06-01', endDate: '2027-12-31' });
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap([record]) });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    const row = app.container.querySelector('.table-wrap.active-table tbody tr');
    assert.match(text(row), /ยังไม่เริ่ม/);
    assert.match(text(row), /ยังไม่ถึงช่วงเตือน/);
    assert.ok(row.querySelector('.badge.future-start'));
  } finally {
    await unmount(app);
  }
});

test('year filters do not render a duplicate option for the selected year', async () => {
  const record = activeRecord('r-year-filter', 'เอกสารกรองปี');
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap([record]) });
  try {
    let select = app.container.querySelector('select[aria-label="ปี พ.ศ."]');
    await setSelect(app, select, '2569');
    select = app.container.querySelector('select[aria-label="ปี พ.ศ."]');
    assert.equal([...select.options].filter(option => option.value === '2569').length, 1);
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    select = app.container.querySelector('select[aria-label="ปี พ.ศ."]');
    assert.equal([...select.options].filter(option => option.value === '2569').length, 1);
  } finally {
    await unmount(app);
  }
});

test('preset reminder chips are disabled once the 100-round cap is reached', async () => {
  const reminderDays = Array.from({ length: 100 }, (_, index) => index + 2);
  const record = activeRecord('r-cap', 'เอกสารเตือนครบร้อย', { reminderDays, notify: true, startDate: '2026-05-06', endDate: '2027-12-31' });
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap([record]) });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    const row = app.container.querySelector('.table-wrap.active-table tbody tr');
    await click(app, buttonByText(row, 'แก้ไข'));
    const dialog = app.container.querySelector('dialog.record-dialog[open]');
    const chips = [...dialog.querySelectorAll('.day-chip')];
    const oneDay = chips.find(chip => text(chip) === '1 วัน');
    const dueDay = chips.find(chip => text(chip) === 'วันครบกำหนด');
    const thirtyDays = chips.find(chip => text(chip) === '30 วัน');
    assert.equal(oneDay.disabled, true);
    assert.equal(dueDay.disabled, true);
    assert.equal(thirtyDays.disabled, false);
  } finally {
    await unmount(app);
  }
});

test('records page state clamps when filtered results shrink and does not jump back on growth', async () => {
  const records = Array.from({ length: 60 }, (_, index) => {
    const number = index + 1;
    return activeRecord(`r-${number}`, `เอกสาร ${number}`, { startDate: '2026-05-06', endDate: '2027-12-31', notify: false, reminderDays: [] });
  });
  const app = await mount(liveView, { live: true, bootstrap: liveBootstrap(records) });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 50);
    assert.match(text(app.container.querySelector('.record-pager')), /หน้า 1 จาก 2/);
    await click(app, buttonByText(app.container, 'ถัดไป'));
    assert.match(text(app.container.querySelector('.record-pager')), /หน้า 2 จาก 2/);
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 10);

    const searchInput = app.container.querySelector('input[aria-label="ค้นหารายการ"]');
    await setInput(app, searchInput, 'เอกสาร 60');
    await app.view.act(async () => { await settle(40); });
    await setInput(app, searchInput, '');
    await app.view.act(async () => { await settle(40); });
    assert.match(text(app.container.querySelector('.record-pager')), /หน้า 1 จาก 2/);
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 50);
  } finally {
    await unmount(app);
  }
});

test('double expiry toggle keeps a pristine add form clean with no close confirmation', async () => {
  const app = await mount(demoView);
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    await click(app, app.container.querySelector('.page-actions .add-button'));
    const dialog = app.container.querySelector('dialog.record-dialog[open]');
    const expirySelect = [...dialog.querySelectorAll('select')].find(select => [...select.options].some(option => option.value === 'undated'));
    await setSelect(app, expirySelect, 'undated');
    await setSelect(app, expirySelect, 'dated');
    await click(app, dialog.querySelector('button[aria-label="ปิดฟอร์ม"]'));
    assert.equal(app.container.querySelector('dialog.record-dialog[open]'), null);
    assert.equal(app.container.querySelector('dialog.confirm-dialog[open]'), null);
  } finally {
    await unmount(app);
  }
});

test('saveDocument deltas merge records, document types, and lazy system health without reloading bootstrap', async () => {
  const existing = activeRecord('r-existing', 'เอกสารเดิม', { documentType: 'สัญญา' });
  const bootstrap = liveBootstrap([existing]);
  let savedRecord = null;
  const app = await mount(liveView, {
    live: true,
    bootstrap,
    handlers: {
      saveDocument: request => {
        savedRecord = { ...request.record, id: 'new-doc', revision: 1, lifecycle: 'active', attachment: null };
        return { ok: true, data: { mode: 'live', operation: 'create', serverTime: Date.now(), today: bootstrap.today, record: savedRecord, records: [savedRecord], revision: 1 } };
      },
      getSystemHealth: () => ({
        ok: true,
        data: {
          mode: 'live', serverTime: Date.now(), today: bootstrap.today,
          notificationHealth: { available: true, today: bootstrap.today, runState: 'finished', triggerConfigured: true, sentToday: 7, needsReview: 0, needsFix: 0, pending: 0 },
          storageHealth: { available: true, limit: 10000, warnPercent: 75, alertPercent: 90, maxPercent: 1, maxTable: 'Documents', tables: { Documents: { used: 2, limit: 10000, percent: 0 } }, autoArchive: { enabled: true, retentionDays: 365, pressurePercent: 75, lastCheckedDay: bootstrap.today, lastStatus: 'idle' } },
        },
      }),
    },
  });
  try {
    await click(app, buttonByText(app.container, 'รายการเอกสาร'));
    await click(app, app.container.querySelector('.page-actions .add-button'));
    const dialog = app.container.querySelector('dialog.record-dialog[open]');
    await setInput(app, dialog.querySelector('input[data-autofocus]'), 'เอกสารใหม่');
    await setInput(app, dialog.querySelector('input[list="document-types"]'), 'ประกันภัย');
    const dateInputs = dialog.querySelectorAll('input[type="date"]');
    await setInput(app, dateInputs[0], '2026-05-06');
    await setInput(app, dateInputs[1], '2027-12-31');
    await click(app, dialog.querySelector('button[type="submit"]'));
    await app.view.act(async () => { await settle(40); });

    assert.equal(app.container.querySelector('dialog.record-dialog[open]'), null);
    assert.equal(app.container.querySelectorAll('.table-wrap.active-table tbody tr').length, 2);
    assert.match(text(app.container), /เอกสารใหม่/);
    assert.equal(app.calls.filter(call => call.method === 'getBootstrap').length, 1);
    assert.equal(app.calls.filter(call => call.method === 'saveDocument').length, 1);
    assert.equal(app.calls.filter(call => call.method === 'getSystemHealth').length, 1);

    await click(app, buttonByText(app.container, 'ภาพรวม'));
    assert.match(text(app.container), /ส่งแล้ววันนี้ 7 ฉบับ/);
    await click(app, app.container.querySelector('.dashboard-filters .add-button'));
    const reopen = app.container.querySelector('dialog.record-dialog[open]');
    const types = [...reopen.querySelectorAll('#document-types option')].map(option => option.value);
    assert.ok(types.includes('ประกันภัย'));
    assert.ok(types.includes('สัญญา'));
  } finally {
    await unmount(app);
  }
});
