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

async function mount(view, { live = false, bootstrap, archived = [] } = {}) {
  if (live) installBridge(bootstrap, archived);
  else delete globalThis.google;
  window.document.body.innerHTML = '<div id="root"></div>';
  const container = window.document.getElementById('root');
  const root = view.createRoot(container);
  await view.act(async () => {
    root.render(view.React.createElement(view.App));
    await settle();
  });
  return { view, root, container };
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
