import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { sendLineTest } from '../src/api.js';

// Exercise the actual event handler without starting Chrome or sending to LINE.
// This checks state transitions, not React rendering or browser accessibility.
const source = await readFile(new URL('../src/RecipientsDialog.jsx', import.meta.url), 'utf8');
const handler = source.slice(source.indexOf('  async function sendTest()'), source.indexOf('  const uncertainRecipient'));

function flow(response) {
  const callbacks = {};
  let calls = 0;
  const run = {
    withSuccessHandler(fn) { callbacks.success = fn; return this; },
    withFailureHandler(fn) { callbacks.failure = fn; return this; },
    sendLineTest() {
      calls += 1;
      if (response) queueMicrotask(() => callbacks.success(response));
    },
  };
  const state = {
    crypto: { randomUUID },
    confirmTarget: { id: 'test-recipient', version: 'a'.repeat(64) }, sending: false,
    testRequest: { current: null }, acknowledgedUncertain: { current: null },
    sendLineTest: request => sendLineTest(request, { run, timeoutMs: 5 }),
  };
  for (const name of ['Sending', 'TestNotice', 'ConfirmTarget', 'UncertainRequest']) {
    const key = name[0].toLowerCase() + name.slice(1);
    state[`set${name}`] = value => { state[key] = value; };
  }
  vm.createContext(state);
  vm.runInContext(`${handler}\nglobalThis.invoke = sendTest;`, state);
  return { state, callbacks, calls: () => calls };
}

test('LINE success releases sending state, dismisses confirmation, and sends once', async () => {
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

test('LINE rejection releases sending state and displays failure', async () => {
  const { state } = flow({ ok: false, error: { code: 'LINE_AUTH_FAILED' } });
  await state.invoke();
  assert.equal(state.sending, false);
  assert.equal(state.confirmTarget, null);
  assert.equal(state.testNotice.accepted, false);
  assert.equal(state.uncertainRequest, undefined);
});

test('LINE timeout releases sending state, keeps uncertainty, and ignores late success', async () => {
  const { state, callbacks, calls } = flow();
  await state.invoke();
  assert.equal(state.sending, false);
  assert.equal(state.confirmTarget, null);
  assert.equal(state.testNotice.accepted, false);
  assert.equal(state.uncertainRequest.recipientId, 'test-recipient');
  assert.ok(state.uncertainRequest.requestId);
  const notice = state.testNotice;
  callbacks.success({ ok: true, data: { accepted: true } });
  await Promise.resolve();
  assert.equal(state.testNotice, notice);
  assert.equal(calls(), 1);
});
