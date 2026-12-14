import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { sendEmailTest } from '../src/api.js';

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
