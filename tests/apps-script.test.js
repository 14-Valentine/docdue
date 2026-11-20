import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { createHash } from 'node:crypto';

const source = await fs.readFile(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
function environment({ email = 'owner@example.com', effective = email, properties = {}, alter, lineStatus = 200, lineFailure = false, editors = ['owner@example.com','second@example.com'] } = {}) {
  let reads = 0;
  const props = { OWNER_EMAIL: 'owner@example.com', ALLOWED_EMAILS: '["owner@example.com"]', SPREADSHEET_ID: 'test-database', LINE_CHANNEL_ACCESS_TOKEN: '', ...properties };
  let nextId = 1;
  let locked = false;
  let activeLineStatus = lineStatus;
  let activeLineFailure = lineFailure;
  let responseHeaders = {};
  let nextTrigger = 1;
  const writes = [];
  const lineCalls = [];
  const triggers = [];
  const logs = [];
  const context = {
    Session: { getActiveUser: () => ({ getEmail: () => email }), getEffectiveUser: () => ({ getEmail: () => effective }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => props[name], setProperty: (name, value) => { props[name] = value; }, getProperties: () => ({ ...props }), deleteProperty: name => { delete props[name]; } }) },
    Utilities: { formatDate: (date, timeZone, format) => format === 'HH' ? new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(date) : new Intl.DateTimeFormat('en-CA', { timeZone }).format(date), getUuid: () => `10000000-0000-4000-8000-${String(nextId++).padStart(12,'0')}`, DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'UTF-8' }, computeDigest: (algorithm, value) => Array.from(createHash(algorithm).update(value, 'utf8').digest()).map(byte => byte > 127 ? byte - 256 : byte) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (locked) return false; locked = true; return true; }, hasLock: () => locked, releaseLock: () => { locked = false; } }) },
    HtmlService: { createHtmlOutputFromFile: fileName => ({ fileName, setTitle() { return this; }, addMetaTag() { return this; } }), createHtmlOutput: html => ({ html, setTitle() { return this; } }) },
    ScriptApp: {
      EventType: { CLOCK: 'CLOCK' },
      getProjectTriggers: () => [...triggers],
      deleteTrigger: trigger => triggers.splice(triggers.indexOf(trigger), 1),
      newTrigger: handler => {
        const trigger = { getUniqueId: () => trigger.uid, getHandlerFunction: () => handler, getEventType: () => 'CLOCK' };
        return {
          timeBased() { return this; },
          atHour(hour) { trigger.hour = hour; return this; },
          everyDays(days) { trigger.days = days; return this; },
          inTimezone(timeZone) { trigger.timeZone = timeZone; return this; },
          create() { trigger.uid = `trigger-${nextTrigger++}`; triggers.push(trigger); return trigger; },
        };
      },
    },
    console: { log: value => logs.push(value) },
    UrlFetchApp: { fetch: (url, options) => { lineCalls.push({ url, options }); context.onFetch?.(url, options); if (activeLineFailure) throw new Error('mock network failure'); return { getResponseCode: () => activeLineStatus, getAllHeaders: () => responseHeaders }; } },
    Date, Set,
  };
  vm.runInNewContext(source, context);
  const tables = Object.fromEntries(Object.entries(context.DOCDUE_SCHEMA_).map(([name, columns]) => [name, [Array.from(columns)]]));
  tables.Branches.push(['branch-nav', 'นวนคร', true, '', ''], ['branch-suv', 'สุวรรณภูมิ', true, '', ''], ['branch-chon', 'ชลบุรี', true, '', '']);
  alter?.(tables);
  context.SpreadsheetApp = { flush() {}, openById: () => { return { getOwner: () => ({ getEmail: () => 'owner@example.com' }), getEditors: () => editors.map(value => ({getEmail: () => value})), getSpreadsheetTimeZone: () => 'Asia/Bangkok', getSheetByName: name => (++reads, tables[name]) && ({ getLastColumn: () => tables[name][0].length, getLastRow: () => tables[name].length, getMaxRows: () => 1000, getMaxColumns: () => 26, insertRowsAfter() {}, getRange: (row, column, height, width) => ({ getValues: () => tables[name].slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width)), setValues(values) { writes.push({name,row,column}); context.beforeWrite?.(name,row); values.forEach((values,offset) => { tables[name][row-1+offset] ||= Array(tables[name][0].length).fill(''); values.forEach((value,index) => { tables[name][row-1+offset][column-1+index] = typeof value === 'string' && value.startsWith("'") ? value.slice(1) : value; }); }); } }) }) }; } };
  return { context, tables, writes, lineCalls, triggers, logs, reads: () => reads, setLocked: value => { locked = value; }, setLineStatus: (value, headers = {}) => { activeLineStatus = value; responseHeaders = headers; }, setLineFailure: value => { activeLineFailure = value; }, properties: props };
}
test('unknown and blank accounts are rejected before touching sheet tables', () => {
  for (const email of ['outsider@example.com', '']) {
    const { context, reads } = environment({ email });
    assert.equal(context.getBootstrap().error.code, 'ACCESS_DENIED');
    assert.equal(reads(), 0);
    assert.match(context.doGet().html, /ยังไม่สามารถเปิด/);
    assert.equal(reads(), 0);
  }
});
test('privacy notice is static and available without reading private application data', () => {
  const { context, reads } = environment({ email: '' });
  const page = context.doGet({ parameter: { privacy: '1' } });
  assert.equal(page.fileName, 'PrivacyPolicy');
  assert.equal(reads(), 0);
  assert.match(source, /createHtmlOutputFromFile\('PrivacyPolicy'\)/);
});
test('missing spreadsheet configuration or execution as another account fails closed', () => {
  assert.equal(environment({ properties: { SPREADSHEET_ID: '' } }).context.getBootstrap().error.code, 'CONFIG_REQUIRED');
  assert.equal(environment({ effective: 'different@example.com' }).context.getBootstrap().error.code, 'DEPLOYMENT_INVALID');
});
test('entry page distinguishes setup failure from denied access without leaking private details', () => {
  const missing = environment({ properties: { SPREADSHEET_ID: '' } });
  assert.match(missing.context.doGet().html, /SPREADSHEET_ID/);
  assert.equal(missing.reads(), 0);
  assert.match(environment({ email: 'outsider@example.com' }).context.doGet().html, /Editor/);
  assert.match(environment({ effective: 'different@example.com' }).context.doGet().html, /Execute as/);
  const failing = environment();
  failing.context.PropertiesService.getScriptProperties = () => { throw new Error('private-token-or-service-error'); };
  assert.doesNotMatch(failing.context.doGet().html, /private-token-or-service-error/);
});
test('owner can read an empty real database without demo data or secret fields', () => {
  const result = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' } }).context.getBootstrap();
  assert.equal(result.ok, true);
  assert.equal(result.data.mode, 'live');
  assert.equal(result.data.records.length, 0);
  assert.equal(result.data.branches.join(','), 'นวนคร,สุวรรณภูมิ,ชลบุรี');
  assert.equal(result.data.readOnly, false);
  assert.equal(result.data.lineEnabled, true);
  assert.deepEqual(Array.from(result.data.recipientSettings), []);
  assert.ok(!JSON.stringify(result).includes('mock-token-not-real'));
});
test('a spreadsheet Editor is authorized without an application allowlist', () => {
  const allowed = environment({ email: 'second@example.com', properties: { ALLOWED_EMAILS: '', OWNER_EMAIL: '' } });
  assert.equal(allowed.context.getBootstrap().ok, true);
});
test('schema errors and service exceptions return sanitized failures', () => {
  const broken = environment({ alter: tables => { tables.Documents[0][0] = 'changed-id'; } });
  assert.equal(broken.context.getBootstrap().error.code, 'SCHEMA_INVALID');
  const service = environment();
  service.context.SpreadsheetApp.openById = () => { throw new Error('secret-must-not-leak'); };
  const response = service.context.getBootstrap();
  assert.equal(response.error.code, 'ACCESS_DENIED');
  assert.ok(!JSON.stringify(response).includes('secret-must-not-leak'));
});
test('active rows serialize dates and omit recipient LINE IDs', () => {
  const result = environment({ alter: tables => {
    tables.Recipients.push(['person-1', 'ผู้รับ', 'private-line-user-id', true, '', '']);
    tables.Documents.push(['doc-1', 'series-1', '', 'พ.ร.บ.', 'ต่อ พ.ร.บ.', 'branch-chon', new Date('2026-12-11T17:00:00Z'), '2027-06-05', true, '[30,7]', '["person-1"]', 'active', 1, '', '', '', '', 'บริษัททดสอบ', 'DOC-100']);
  } }).context.getBootstrap();
  assert.equal(result.ok, true);
  assert.equal(result.data.records[0].startDate, '2026-12-12');
  assert.equal(result.data.records[0].branch, 'ชลบุรี');
  assert.equal(result.data.records[0].companyName, 'บริษัททดสอบ');
  assert.equal(result.data.records[0].documentNumber, 'DOC-100');
  assert.ok(!JSON.stringify(result).includes('private-line-user-id'));
});
test('invalid and duplicate records never silently become a healthy zero', () => {
  for (const patch of ['invalid-date', 'invalid-json', 'duplicate-id']) {
    const result = environment({ alter: tables => {
      const row = ['doc-1', 'series-1', '', 'พ.ร.บ.', 'รายละเอียด', 'branch-chon', '2026-12-12', '2027-06-05', false, '[30,7]', '[]', 'active', 1, '', '', '', ''];
      if (patch === 'invalid-date') row[7] = '2027-02-31';
      if (patch === 'invalid-json') row[9] = 'broken';
      tables.Documents.push(row);
      if (patch === 'duplicate-id') tables.Documents.push([...row]);
    } }).context.getBootstrap();
    assert.equal(result.error.code, 'DATA_INVALID');
  }
});
test('only authorized bootstrap, document, recipient and LINE operations are public', () => {
  const publicFunctions = [...source.matchAll(/^function (\w+)\(/gm)].map(match => match[1]).filter(name => !name.endsWith('_'));
  assert.deepEqual(publicFunctions, ['doGet', 'getBootstrap', 'saveDocument', 'renewDocument', 'getDocumentHistory', 'closeDocument', 'saveRecipient', 'sendLineTest']);
});
test('Apps Script manifest keeps the application private by default and exposes only guarded data operations', async () => {
  const manifest = JSON.parse(await fs.readFile(new URL('../apps-script/appsscript.json', import.meta.url), 'utf8'));
  assert.equal(manifest.webapp.executeAs, 'USER_ACCESSING');
  assert.equal(manifest.webapp.access, 'MYSELF');
  assert.equal(manifest.timeZone, 'Asia/Bangkok');
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.external_request'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.scriptapp'));
  assert.ok(!manifest.oauthScopes.some(scope => /drive/.test(scope)));
  const { context, reads, lineCalls, writes } = environment({ email: '' });
  for (const result of [context.getBootstrap(), context.saveDocument({}), context.renewDocument({}), context.getDocumentHistory('doc-1'), context.closeDocument({}), context.saveRecipient({}), context.sendLineTest({})]) {
    assert.equal(result.error.code, 'ACCESS_DENIED');
  }
  assert.equal(reads(), 0);
  assert.deepEqual(writes, []);
  assert.deepEqual(lineCalls, []);
});

const requestId = n => `20000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const draft = (changes = {}) => ({ companyName: 'บริษัททดสอบ', documentNumber: 'DOC-100', name: 'พ.ร.บ.', detail: 'ต่อ พ.ร.บ. รถยนต์', branch: 'ชลบุรี', startDate: '2026-12-12', endDate: '2027-06-05', notify: false, reminderDays: [7,30,7], recipientIds: [], ...changes });
const testLineUserId = 'U0123456789abcdef0123456789abcdef';

test('spreadsheet sharing revocation and viewer access block every business operation', () => {
  const editors = ['editor@example.com'];
  const { context, writes, lineCalls, reads } = environment({ email: editors[0], editors, properties: { ALLOWED_EMAILS: '', OWNER_EMAIL: '' } });
  assert.equal(context.getBootstrap().ok, true);
  const previousReads = reads();
  editors.length = 0;
  for (const result of [context.getBootstrap(), context.saveDocument({}), context.renewDocument({}), context.closeDocument({}), context.saveRecipient({}), context.sendLineTest({}), context.getDocumentHistory('doc-1')]) {
    assert.equal(result.error.code, 'ACCESS_DENIED');
  }
  assert.equal(reads(), previousReads);
  assert.deepEqual(writes, []);
  assert.deepEqual(lineCalls, []);
});

test('recipient settings save IDs only server-side, update by request ID, and omit IDs from bootstrap', () => {
  const { context, tables, properties } = environment();
  const create = { requestId: requestId(900), name: 'ผู้รับ A', active: true, lineUserIdAction: 'set', lineUserId: testLineUserId, recipientConsentConfirmed: true };
  const first = context.saveRecipient(create);
  assert.equal(first.ok, true);
  assert.equal(first.data.recipientSettings.length, 1);
  assert.equal(first.data.recipientSettings[0].lineUserIdConfigured, true);
  assert.match(first.data.recipientSettings[0].version, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(first).includes(testLineUserId));
  assert.ok(!JSON.stringify(tables.AuditLog).includes(testLineUserId));
  assert.equal(Object.keys(properties).some(key => key.startsWith('PENDING_RECIPIENT_')), false);
  assert.equal(tables.Recipients.length, 2);
  const repeated = context.saveRecipient(create);
  assert.equal(repeated.ok, true, JSON.stringify(repeated));
  assert.equal(repeated.data.recipientSettings.length, 1);
  assert.equal(tables.Recipients.length, 2);
  assert.equal(context.saveRecipient({ ...create, name: 'ผู้รับ B' }).error.code, 'REQUEST_REUSED');
  const recipientId = first.data.recipientSettings[0].id;
  const update = { requestId: requestId(901), id: recipientId, version: first.data.recipientSettings[0].version, name: 'ผู้รับ A', active: false, lineUserIdAction: 'keep' };
  const updated = context.saveRecipient(update);
  assert.equal(updated.ok, true);
  assert.equal(updated.data.recipients.length, 0);
  assert.equal(updated.data.recipientSettings[0].active, false);
  assert.notEqual(updated.data.recipientSettings[0].version, update.version);
  assert.equal(context.saveRecipient(update).ok, true);
  assert.equal(context.saveRecipient({ ...update, version: updated.data.recipientSettings[0].version }).error.code, 'REQUEST_REUSED');
  assert.ok(!JSON.stringify(updated).includes(testLineUserId));
  assert.ok(!JSON.stringify(tables.AuditLog).includes(testLineUserId));
  const secondLineUserId = 'Uabcdef0123456789abcdef0123456789';
  const setNewId = context.saveRecipient({ requestId: requestId(913), id: recipientId, version: updated.data.recipientSettings[0].version, name: 'ผู้รับ A', active: false, lineUserIdAction: 'set', lineUserId: secondLineUserId, recipientConsentConfirmed: true });
  assert.equal(setNewId.ok, true);
  const clearId = context.saveRecipient({ requestId: requestId(914), id: recipientId, version: setNewId.data.recipientSettings[0].version, name: 'ผู้รับ A', active: false, lineUserIdAction: 'clear' });
  assert.equal(clearId.ok, true);
  assert.ok(!JSON.stringify(tables.AuditLog).includes(testLineUserId));
  assert.ok(!JSON.stringify(tables.AuditLog).includes(secondLineUserId));
});

test('recipient updates require a version and stale forms cannot undo a disable', () => {
  const { context, tables, writes, lineCalls } = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ A', testLineUserId, true, '', '']) });
  const recipient = context.getBootstrap().data.recipientSettings[0];
  const stale = { requestId: requestId(940), id: recipient.id, name: recipient.name, active: true, lineUserIdAction: 'keep' };
  for (const version of [undefined, '', 1, 'invalid']) {
    assert.equal(context.saveRecipient({ ...stale, version }).error.code, 'VALIDATION_FAILED');
  }
  assert.deepEqual(writes, []);
  const disable = { ...stale, requestId: requestId(941), version: recipient.version, active: false };
  assert.equal(context.saveRecipient(disable).ok, true);
  const count = writes.length;
  assert.equal(context.saveRecipient({ ...stale, version: recipient.version }).error.code, 'CONFLICT');
  assert.equal(writes.length, count);
  assert.equal(tables.Recipients[1][3], false);
  assert.equal(context.saveRecipient(disable).ok, true);
  assert.equal(writes.length, count);
  assert.deepEqual(lineCalls, []);
});

test('recipient version detects a remapped destination even when timestamps stay unchanged', () => {
  const { context, tables, writes, lineCalls } = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ A', testLineUserId, true, '', '']) });
  const recipient = context.getBootstrap().data.recipientSettings[0];
  const remappedLineUserId = 'Uabcdef0123456789abcdef0123456789';
  tables.Recipients[1][2] = remappedLineUserId;
  const current = context.getBootstrap().data.recipientSettings[0];
  assert.notEqual(current.version, recipient.version);
  assert.ok(!JSON.stringify(current).includes(remappedLineUserId));
  for (const [index, lineUserIdAction] of ['keep', 'set', 'clear'].entries()) {
    const result = context.saveRecipient({ requestId: requestId(942 + index), id: recipient.id, version: recipient.version, name: 'ชื่อจากฟอร์มเก่า', active: false, lineUserIdAction, ...(lineUserIdAction === 'set' ? { lineUserId: testLineUserId } : {}) });
    assert.equal(result.error.code, 'CONFLICT');
  }
  assert.equal(tables.Recipients[1][2], remappedLineUserId);
  assert.equal(tables.Recipients[1][1], recipient.name);
  assert.deepEqual(writes, []);
  assert.deepEqual(lineCalls, []);
});

test('recipient writes recover after an interrupted Sheets update', () => {
  const { context, tables } = environment();
  let failOnce = true;
  context.beforeWrite = table => { if (table === 'Recipients' && failOnce) { failOnce = false; throw new Error('mock interruption'); } };
  const request = { requestId: requestId(902), name: 'ผู้รับ A', active: true, lineUserIdAction: 'set', lineUserId: testLineUserId, recipientConsentConfirmed: true };
  assert.equal(context.saveRecipient(request).error.code, 'WRITE_FAILED');
  assert.equal(tables.Recipients.length, 1);
  context.beforeWrite = undefined;
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(tables.Recipients.length, 2);
  assert.equal(tables.AuditLog[1][2], 'recipient:create');
  assert.ok(!JSON.stringify(tables.AuditLog).includes(testLineUserId));
  assert.equal(Object.keys(context.PropertiesService.getScriptProperties().getProperties()).some(key => key.startsWith('PENDING_RECIPIENT_')), false);
});

const fillAuditLogToLimit = tables => {
  for (let index = 0; index < 10000; index++) tables.AuditLog.push([`audit-${index}`, '', 'archive', '', '', 'owner@example.com', '2026-11-17T00:00:00.000Z']);
};

test('recipient save rejects a full audit log before writing and bootstrap remains usable', () => {
  const { context, tables, writes, properties } = environment({ alter: fillAuditLogToLimit });
  const result = context.saveRecipient({ requestId: requestId(930), name: 'ผู้รับ A', active: false, lineUserIdAction: 'clear' });
  assert.equal(result.error.code, 'DATA_LIMIT');
  assert.deepEqual(writes, []);
  assert.equal(tables.Recipients.length, 1);
  assert.equal(tables.AuditLog.length, 10001);
  assert.equal(Object.keys(properties).some(key => key.startsWith('PENDING_RECIPIENT_')), false);
  assert.equal(context.getBootstrap().ok, true);
  assert.deepEqual(writes, []);
});

test('a legacy recipient recovery at the audit limit stays pending without blocking bootstrap', () => {
  const request = { requestId: requestId(931), name: 'ผู้รับ A', active: false, lineUserIdAction: 'clear' };
  const signature = createHash('sha256').update(JSON.stringify({ id: null, name: request.name, active: request.active, lineUserIdAction: request.lineUserIdAction, lineUserId: '' }), 'utf8').digest('hex');
  const after = { id: 'pending-recipient', name: request.name, lineUserId: '', active: false, createdAt: '2026-11-17T00:00:00.000Z', updatedAt: '2026-11-17T00:00:00.000Z' };
  const audit = { id: request.requestId, documentId: '', action: 'recipient:create', before: 'null', after: JSON.stringify({ request: signature, recipient: { id: after.id, name: after.name, active: false, lineUserIdConfigured: false } }), actor: 'owner@example.com', at: after.createdAt };
  const pendingKey = `PENDING_RECIPIENT_${request.requestId}`;
  const pending = { requestId: request.requestId, signature, actor: 'owner@example.com', before: null, after, audit };
  const { context, tables, writes, properties } = environment({ properties: { [pendingKey]: JSON.stringify(pending) }, alter: fillAuditLogToLimit });
  const bootstrap = context.getBootstrap();
  assert.equal(bootstrap.ok, true, JSON.stringify(bootstrap));
  assert.equal(tables.Recipients.length, 1);
  assert.equal(tables.AuditLog.length, 10001);
  assert.deepEqual(writes, []);
  assert.ok(properties[pendingKey]);
});

test('recipient validation rejects malformed IDs, duplicate IDs, and active recipients without an ID', () => {
  const { context } = environment({ alter: tables => tables.Recipients.push(['person-1', 'ผู้รับเดิม', testLineUserId, true, '', '']) });
  assert.equal(context.saveRecipient({ requestId: requestId(903), name: 'ผู้รับใหม่', active: true, lineUserIdAction: 'set', lineUserId: 'bad-id' }).error.code, 'VALIDATION_FAILED');
  assert.equal(context.saveRecipient({ requestId: requestId(904), name: 'ผู้รับซ้ำ', active: true, lineUserIdAction: 'set', lineUserId: testLineUserId }).error.code, 'VALIDATION_FAILED');
  assert.equal(context.saveRecipient({ requestId: requestId(905), name: 'ผู้รับไม่มี ID', active: true, lineUserIdAction: 'keep' }).error.code, 'VALIDATION_FAILED');
});
test('activating a legacy recipient validates its kept LINE user ID', () => {
  const { context, tables, writes } = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับเดิม', 'legacy-invalid-id', false, '', '']) });
  const version = context.getBootstrap().data.recipientSettings[0].version;
  const result = context.saveRecipient({ requestId: requestId(923), id: 'person-1', version, name: 'ผู้รับเดิม', active: true, lineUserIdAction: 'keep' });
  assert.equal(result.error.code, 'VALIDATION_FAILED');
  assert.equal(tables.AuditLog.length, 1);
  assert.deepEqual(writes, []);
});
function lineRecipientVersion(context, id = 'person-1') {
  return context.getBootstrap().data.recipientSettings.find(recipient => recipient.id === id).version;
}

test('authorized LINE test targets exactly the selected active recipient and deduplicates the same request', () => {
  const { context, tables, lineCalls } = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => {
    rows.Recipients.push(['person-1', 'ผู้รับ A', testLineUserId, true, '', '']);
    rows.Recipients.push(['person-2', 'ผู้รับ B', 'Uabcdef0123456789abcdef0123456789', true, '', '']);
  } });
  const request = { requestId: requestId(906), recipientId: 'person-2', recipientVersion: lineRecipientVersion(context, 'person-2') };
  const result = context.sendLineTest(request);
  assert.equal(result.ok, true);
  assert.equal(result.data.accepted, true);
  assert.equal(lineCalls.length, 1);
  assert.equal(lineCalls[0].url, 'https://api.line.me/v2/bot/message/push');
  assert.equal(lineCalls[0].options.headers.Authorization, 'Bearer mock-token-not-real');
  assert.match(lineCalls[0].options.headers['X-Line-Retry-Key'], /^[0-9a-f-]{36}$/i);
  const body = JSON.parse(lineCalls[0].options.payload);
  assert.equal(body.to, 'Uabcdef0123456789abcdef0123456789');
  assert.match(body.messages[0].text, /ข้อความทดสอบ/);
  assert.equal(body.messages[0].text, 'ข้อความทดสอบจากระบบ DocDue');
  assert.equal(context.sendLineTest(request).data.accepted, true);
  assert.equal(context.sendLineTest({ ...request, recipientId: 'person-1' }).error.code, 'REQUEST_REUSED');
  assert.equal(lineCalls.length, 1);
  assert.equal(tables.NotificationJobs.length, 1);
  assert.equal(tables.NotificationAttempts.length, 1);
  assert.equal(tables.AuditLog[1][2], 'line-test-accepted');
  assert.ok(!JSON.stringify(result).includes('mock-token-not-real'));
  assert.ok(!JSON.stringify(result).includes(testLineUserId));
});
test('duplicate recipient row IDs stop a LINE test before choosing a destination', () => {
  const { context, lineCalls } = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => {
    rows.Recipients.push(['person-1', 'ผู้รับ A', testLineUserId, true, '', '']);
    rows.Recipients.push(['person-1', 'ผู้รับ B', 'Uabcdef0123456789abcdef0123456789', true, '', '']);
  } });
  const result = context.sendLineTest({ requestId: requestId(924), recipientId: 'person-1' });
  assert.equal(result.error.code, 'DATA_INVALID');
  assert.equal(lineCalls.length, 0);
});

test('LINE test authorizes before Sheets and rejects inactive, unknown, unconfigured, or invalid recipients', () => {
  const outsider = environment({ email: 'outsider@example.com', properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' } });
  assert.equal(outsider.context.sendLineTest({ requestId: requestId(907), recipientId: 'person-1' }).error.code, 'ACCESS_DENIED');
  assert.equal(outsider.context.saveRecipient({ requestId: requestId(915), name: 'ผู้รับ', active: false, lineUserIdAction: 'keep' }).error.code, 'ACCESS_DENIED');
  assert.equal(outsider.reads(), 0);
  assert.equal(outsider.lineCalls.length, 0);
  const inactive = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, false, '', '']) });
  assert.equal(inactive.context.sendLineTest({ requestId: requestId(908), recipientId: 'person-1' }).error.code, 'RECIPIENT_UNAVAILABLE');
  assert.equal(inactive.lineCalls.length, 0);
  const missingToken = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
  assert.equal(missingToken.context.sendLineTest({ requestId: requestId(909), recipientId: 'person-1', recipientVersion: lineRecipientVersion(missingToken.context) }).error.code, 'LINE_CONFIG_REQUIRED');
  assert.equal(missingToken.lineCalls.length, 0);
  const invalidId = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', 'invalid', true, '', '']) });
  assert.equal(invalidId.context.sendLineTest({ requestId: requestId(910), recipientId: 'person-1', recipientVersion: lineRecipientVersion(invalidId.context) }).error.code, 'VALIDATION_FAILED');
  assert.equal(invalidId.lineCalls.length, 0);
  const unknownRecipient = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' } });
  assert.equal(unknownRecipient.context.sendLineTest({ requestId: requestId(916), recipientId: 'does-not-exist' }).error.code, 'RECIPIENT_UNAVAILABLE');
  assert.equal(unknownRecipient.lineCalls.length, 0);
});

test('LINE test failures are sanitized and uncertain responses never resend on the same request ID', () => {
  for (const [status, code] of [[400, 'LINE_REQUEST_REJECTED'], [401, 'LINE_AUTH_FAILED'], [403, 'LINE_PERMISSION_DENIED'], [409, 'LINE_RESULT_UNKNOWN'], [429, 'LINE_QUOTA_EXCEEDED'], [500, 'LINE_RESULT_UNKNOWN']]) {
    const { context, lineCalls } = environment({ lineStatus: status, properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
    const request = { requestId: requestId(911 + status), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) };
    const response = context.sendLineTest(request);
    assert.equal(response.error.code, code);
    assert.ok(!JSON.stringify(response).includes('mock-token-not-real'));
    assert.equal(context.sendLineTest(request).error.code, code);
    assert.equal(lineCalls.length, 1);
  }
  const unknown = environment({ lineFailure: true, properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
  const request = { requestId: requestId(912), recipientId: 'person-1', recipientVersion: lineRecipientVersion(unknown.context) };
  assert.equal(unknown.context.sendLineTest(request).error.code, 'LINE_RESULT_UNKNOWN');
  assert.equal(unknown.context.sendLineTest(request).error.code, 'LINE_RESULT_UNKNOWN');
  assert.equal(unknown.lineCalls.length, 1);
});

test('a LINE test request ID cannot be replayed by another authorized actor', () => {
  const { context, lineCalls } = environment({
    properties: { ALLOWED_EMAILS: '["owner@example.com","second@example.com"]', LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' },
    alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', ''])
  });
  const request = { requestId: requestId(922), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) };
  assert.equal(context.sendLineTest(request).ok, true);
  context.Session.getActiveUser = () => ({ getEmail: () => 'second@example.com' });
  context.Session.getEffectiveUser = context.Session.getActiveUser;
  assert.equal(context.sendLineTest(request).error.code, 'REQUEST_REUSED');
  assert.equal(lineCalls.length, 1);
});

test('unknown LINE result blocks a new request until the user acknowledges checking the chat', () => {
  const { context, tables, lineCalls, setLineStatus } = environment({ lineStatus: 500, properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
  const firstId = requestId(917);
  const first = context.sendLineTest({ requestId: firstId, recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) });
  assert.equal(first.error.code, 'LINE_RESULT_UNKNOWN');
  assert.equal(lineCalls.length, 1);
  setLineStatus(409, { 'X-Line-Accepted-Request-ID': 'mock-accepted-id' });
  const blocked = context.sendLineTest({ requestId: requestId(918), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) });
  assert.equal(blocked.error.code, 'LINE_RESULT_UNKNOWN');
  assert.equal(blocked.error.pendingRequestId, firstId);
  assert.equal(lineCalls.length, 1);
  const retry = context.sendLineTest({ requestId: requestId(919), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context), acknowledgeUncertainRequestId: firstId });
  assert.equal(retry.ok, true);
  assert.equal(lineCalls.length, 2);
  assert.equal(lineCalls[1].options.headers['X-Line-Retry-Key'], lineCalls[0].options.headers['X-Line-Retry-Key']);
  assert.equal(lineCalls[1].options.payload, lineCalls[0].options.payload);
  assert.equal(tables.AuditLog[1][2], 'line-test-checked');
  assert.equal(tables.AuditLog[2][2], 'line-test-accepted');
  assert.ok(!JSON.stringify(tables.AuditLog).includes(testLineUserId));
});

test('LINE retry keys change after 24 hours or when the destination changes', () => {
  for (const change of ['expired', 'destination']) {
    const { context, tables, lineCalls, setLineStatus } = environment({ lineStatus: 500, properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
    const firstId = requestId(change === 'expired' ? 925 : 926);
    assert.equal(context.sendLineTest({ requestId: firstId, recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) }).error.code, 'LINE_RESULT_UNKNOWN');
    if (change === 'expired') {
      const audit = JSON.parse(tables.AuditLog[1][4]);
      audit.retryStartedAt = new Date(Date.now() - 24 * 60 * 60 * 1000 - 1000).toISOString();
      tables.AuditLog[1][4] = JSON.stringify(audit);
    }
    else tables.Recipients[1][2] = 'Uabcdef0123456789abcdef0123456789';
    setLineStatus(200);
    const retry = context.sendLineTest({ requestId: requestId(change === 'expired' ? 927 : 928), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context), acknowledgeUncertainRequestId: firstId });
    assert.equal(retry.ok, true);
    assert.notEqual(lineCalls[1].options.headers['X-Line-Retry-Key'], lineCalls[0].options.headers['X-Line-Retry-Key']);
  }
});

test('acknowledging an unrelated or stale LINE audit row cannot start a send', () => {
  const { context, lineCalls } = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
  const result = context.sendLineTest({ requestId: requestId(929), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context), acknowledgeUncertainRequestId: requestId(930) });
  assert.equal(result.error.code, 'VALIDATION_FAILED');
  assert.equal(lineCalls.length, 0);
});

test('a failure to finalize the LINE audit remains uncertain and blocks duplicate pushes', () => {
  const { context, lineCalls } = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
  const id = requestId(920);
  let auditWriteCount = 0;
  context.beforeWrite = (table, row) => {
    if (table === 'AuditLog' && ++auditWriteCount === 2) throw new Error('mock audit write interruption');
  };
  const uncertain = context.sendLineTest({ requestId: id, recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) });
  assert.equal(uncertain.error.code, 'LINE_SEND_FAILED');
  assert.equal(lineCalls.length, 1);
  context.beforeWrite = undefined;
  const blocked = context.sendLineTest({ requestId: requestId(921), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) });
  assert.equal(blocked.error.code, 'LINE_RESULT_UNKNOWN');
  assert.equal(blocked.error.pendingRequestId, id);
  assert.equal(lineCalls.length, 1);
});

test('an interrupted retry keeps a durable uncertain intent and the original LINE retry key', () => {
  for (const failureRow of [2, 3]) {
    const { context, tables, lineCalls, setLineStatus } = environment({ lineStatus: 500, properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', testLineUserId, true, '', '']) });
    const firstId = requestId(950);
    assert.equal(context.sendLineTest({ requestId: firstId, recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) }).error.code, 'LINE_RESULT_UNKNOWN');
    context.beforeWrite = (table, row) => { if (table === 'AuditLog' && row === failureRow) throw new Error('interrupted retry'); };
    assert.equal(context.sendLineTest({ requestId: requestId(951), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context), acknowledgeUncertainRequestId: firstId }).ok, false);
    assert.equal(lineCalls.length, 1);
    context.beforeWrite = undefined;
    const blocked = context.sendLineTest({ requestId: requestId(952), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) });
    assert.equal(blocked.error.code, 'LINE_RESULT_UNKNOWN');
    setLineStatus(409, { 'X-Line-Accepted-Request-ID': 'mock-accepted-id' });
    assert.equal(context.sendLineTest({ requestId: requestId(953), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context), acknowledgeUncertainRequestId: blocked.error.pendingRequestId }).ok, true);
    assert.equal(lineCalls[1].options.headers['X-Line-Retry-Key'], lineCalls[0].options.headers['X-Line-Retry-Key']);
    assert.ok(!JSON.stringify(tables.AuditLog).includes(testLineUserId));
  }
});

test('LINE test refuses stale or missing recipient confirmation and preserves prior idempotency', () => {
  const { context, tables, lineCalls } = environment({ properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'A', testLineUserId, true, '', '']) });
  const request = { requestId: requestId(960), recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) };
  assert.equal(context.sendLineTest(request).ok, true);
  tables.Recipients[1][2] = 'Uabcdef0123456789abcdef0123456789';
  assert.equal(context.sendLineTest(request).ok, true);
  assert.equal(context.sendLineTest({ ...request, requestId: requestId(961) }).error.code, 'RECIPIENT_CHANGED');
  assert.equal(context.sendLineTest({ ...request, requestId: requestId(961), recipientVersion: undefined }).error.code, 'RECIPIENT_CHANGED');
  assert.equal(lineCalls.length, 1);
});

test('rejection of a reused LINE test key leaves the first delivery uncertain', () => {
  const { context, lineCalls, setLineStatus } = environment({ lineStatus: 500, properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'A', testLineUserId, true, '', '']) });
  const recipient = { recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) };
  const firstId = requestId(962);
  assert.equal(context.sendLineTest({ ...recipient, requestId: firstId }).error.code, 'LINE_RESULT_UNKNOWN');
  setLineStatus(401);
  const retryId = requestId(963);
  assert.equal(context.sendLineTest({ ...recipient, requestId: retryId, acknowledgeUncertainRequestId: firstId }).error.code, 'LINE_RESULT_UNKNOWN');
  assert.equal(context.sendLineTest({ ...recipient, requestId: requestId(964) }).error.pendingRequestId, retryId);
  assert.equal(lineCalls.length, 2);
});

test('a LINE test retry crossing its cutoff during the write keeps the delivery uncertain', () => {
  const { context, lineCalls } = environment({ lineStatus: 500, properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-token-not-real' }, alter: rows => rows.Recipients.push(['person-1', 'A', testLineUserId, true, '', '']) });
  const startedAt = Date.parse('2026-11-18T01:00:00.000Z');
  let now = startedAt;
  context.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  const recipient = { recipientId: 'person-1', recipientVersion: lineRecipientVersion(context) };
  const firstId = requestId(965);
  assert.equal(context.sendLineTest({ ...recipient, requestId: firstId }).error.code, 'LINE_RESULT_UNKNOWN');
  now = startedAt + 24 * 60 * 60 * 1000 - 1;
  context.beforeWrite = (table, row) => { if (table === 'AuditLog' && row === 3) now += 1; };
  const retryId = requestId(966);
  assert.equal(context.sendLineTest({ ...recipient, requestId: retryId, acknowledgeUncertainRequestId: firstId }).error.code, 'LINE_RESULT_UNKNOWN');
  assert.equal(context.sendLineTest({ ...recipient, requestId: requestId(967) }).error.pendingRequestId, retryId);
  assert.equal(lineCalls.length, 1);
});

test('renewal links rounds, excludes old round from Dashboard, and is idempotent', () => {
  const {context,tables}=environment();
  const original=save(context,1,draft()).data.records[0];
  const request={requestId:requestId(2),id:original.id,revision:1,record:draft({startDate:'2027-06-06',endDate:'2028-06-05'})};
  const result=context.renewDocument(request);
  assert.equal(result.ok,true);
  assert.equal(result.data.records.length,1);
  assert.notEqual(result.data.records[0].id,original.id);
  assert.equal(tables.Documents[1][11],'renewed');
  assert.equal(tables.Documents[2][1],original.id);
  assert.equal(tables.Documents[2][2],original.id);
  assert.equal(context.renewDocument(request).data.records.length,1);
  assert.equal(tables.Documents.length,3);
  assert.equal(context.renewDocument({...request,requestId:requestId(3)}).error.code,'CONFLICT');
  const history=context.getDocumentHistory({id:result.data.records[0].id});
  assert.equal(history.data.records.length,2);
  assert.deepEqual(Array.from(history.data.audit,a=>a.action).sort(),['create','renew']);
  assert.ok(!JSON.stringify(history).includes('secret-must-not-leak'));
});

test('interrupted renewal recovers both rounds without creating a second successor', () => {
  for(const failureAt of [1,2,3]) {
    const {context,tables}=environment();
    const original=save(context,1,draft()).data.records[0];
    let writes=0;
    context.beforeWrite=(name)=>{if((name==='Documents'||name==='AuditLog') && ++writes===failureAt+1) throw new Error('interrupt');};
    const request={requestId:requestId(2),id:original.id,revision:1,record:draft({startDate:'2027-06-06',endDate:'2028-06-05'})};
    assert.equal(context.renewDocument(request).ok,false);
    assert.equal(context.getBootstrap().data.records.length,1);
    assert.equal(context.renewDocument(request).ok,true);
    assert.equal(tables.Documents.length,3);
    assert.equal(tables.Documents[1][11],'renewed');
    assert.equal(tables.AuditLog[2][2],'renew');
  }
});

test('renewal supersedes pending old jobs and preserves accepted jobs', () => {
  const {context,tables}=environment();
  const original=save(context,1,draft()).data.records[0];
  tables.NotificationJobs.push(['job-1',original.id,1,30,'person','2027-05-06','pending','retry',0,'','','']);
  tables.NotificationJobs.push(['job-2',original.id,1,7,'person','2027-05-29','accepted','retry2',1,'','','']);
  assert.equal(context.renewDocument({requestId:requestId(2),id:original.id,revision:1,record:draft()}).ok,true);
  assert.equal(tables.NotificationJobs[1][6],'superseded');
  assert.equal(tables.NotificationJobs[2][6],'accepted');
});

test('renewal and history deny outsiders before database access; invalid dates do not write', () => {
  const denied=environment({email:'outsider@example.com'});
  assert.equal(denied.context.renewDocument({}).error.code,'ACCESS_DENIED');
  assert.equal(denied.context.getDocumentHistory({id:requestId(1)}).error.code,'ACCESS_DENIED');
  assert.equal(denied.reads(),0);
  const {context,tables}=environment();
  const original=save(context,1,draft()).data.records[0];
  assert.equal(context.renewDocument({requestId:requestId(2),id:original.id,revision:1,record:draft({endDate:'2028-02-31'})}).error.code,'VALIDATION_FAILED');
  assert.equal(tables.Documents.length,2);
  assert.equal(tables.Documents[1][11],'active');
});

test('bootstrap changes its calendar date at Bangkok midnight', () => {
  for (const [instant, expected] of [['2027-06-05T16:59:59Z','2027-06-05'],['2027-06-05T17:00:00Z','2027-06-06']]) {
    const {context}=environment();
    context.Date=class extends Date { constructor(...args) { super(...(args.length?args:[instant])); } };
    assert.equal(context.getBootstrap().data.today,expected);
  }
});
const save = (context, n, record) => context.saveDocument({requestId:requestId(n),record});

test('create, edit by ID after reordering/blank rows, and close preserve history', () => {
  const {context,tables} = environment();
  const first = save(context,1,draft());
  assert.equal(first.ok,true);
  const original=first.data.records[0];
  assert.equal(original.revision,1);
  assert.deepEqual(Array.from(original.reminderDays),[30,7]);
  const second=save(context,2,draft({name:'อีกเอกสาร'})).data.records[1];
  tables.Documents.splice(1,0,tables.Documents.pop(), Array(17).fill(''));
  const edit=save(context,3,{...original,name:'ชื่อแก้ไข'});
  assert.equal(edit.ok,true);
  assert.equal(edit.data.records.find(r=>r.id===original.id).revision,2);
  assert.equal(edit.data.records.find(r=>r.id===second.id).name,'อีกเอกสาร');
  const closed=context.closeDocument({requestId:requestId(4),id:original.id,revision:2});
  assert.equal(closed.ok,true);
  assert.equal(closed.data.records.length,1);
  assert.equal(tables.Documents.find(r=>r[0]===original.id)[11],'archived');
  assert.equal(tables.AuditLog.length,5);
  assert.equal(tables.AuditLog[4][2],'close');
});

test('duplicate request does not create or revise twice and rejects changed payload/actor', () => {
  const {context,tables}=environment();
  const first=save(context,1,draft());
  assert.equal(save(context,1,draft()).data.records[0].id,first.data.records[0].id);
  assert.equal(tables.Documents.length,2);
  assert.equal(tables.AuditLog.length,2);
  assert.equal(save(context,1,draft({name:'changed'})).error.code,'REQUEST_REUSED');
  const record=first.data.records[0];
  save(context,2,{...record,name:'updated'});
  assert.equal(save(context,2,{...record,name:'updated'}).data.records[0].revision,2);
  context.Session.getActiveUser=()=>({getEmail:()=>'second@example.com'});
  context.Session.getEffectiveUser=context.Session.getActiveUser;
  context.PropertiesService.getScriptProperties=()=>({getProperty:key=>({OWNER_EMAIL:'owner@example.com',ALLOWED_EMAILS:'["owner@example.com","second@example.com"]',SPREADSHEET_ID:'test-database'})[key],getProperties:()=>({}),setProperty(){},deleteProperty(){}});
  assert.equal(save(context,1,draft()).error.code,'REQUEST_REUSED');
});

test('stale revisions, closed rows, missing IDs, and busy locks reject writes', () => {
  const env=environment(), {context,tables}=env;
  const record=save(context,1,draft()).data.records[0];
  assert.equal(save(context,2,{...record,name:'new'}).ok,true);
  assert.equal(save(context,3,{...record,name:'stale'}).error.code,'CONFLICT');
  assert.equal(context.closeDocument({requestId:requestId(4),id:record.id,revision:1}).error.code,'CONFLICT');
  assert.equal(save(context,5,{...record,id:requestId(55)}).error.code,'NOT_FOUND');
  context.closeDocument({requestId:requestId(6),id:record.id,revision:2});
  assert.equal(save(context,7,{...record,revision:3}).error.code,'CONFLICT');
  const count=tables.AuditLog.length;
  env.setLocked(true);
  assert.equal(save(context,8,draft()).error.code,'BUSY');
  assert.equal(tables.AuditLog.length,count);
});

test('save and renew retain inactive selections only with notifications off', () => {
  for (const operation of ['save', 'renew']) {
    const { context, tables, writes } = environment({ alter: rows => {
      rows.Recipients.push(['person-1', 'ผู้รับ A', testLineUserId, true, '', '']);
      rows.Recipients.push(['person-2', 'ผู้รับ B', '', false, '', '']);
    } });
    const original = save(context, 950, draft({ notify: true, recipientIds: ['person-1'] })).data.records[0];
    tables.Recipients[1][3] = false;
    const mutate = (n, changes) => operation === 'save'
      ? save(context, n, { ...original, ...changes })
      : context.renewDocument({ requestId: requestId(n), id: original.id, revision: original.revision, record: draft({ ...original, ...changes }) });
    const count = writes.length;
    for (const changes of [{ notify: true }, { notify: false, recipientIds: ['unknown'] }, { notify: false, recipientIds: ['person-2'] }]) {
      assert.equal(mutate(951, changes).error.code, 'VALIDATION_FAILED');
      assert.equal(writes.length, count);
    }
    const retained = mutate(952, { notify: false });
    assert.equal(retained.ok, true, JSON.stringify(retained));
    assert.equal(retained.data.records[0].notify, false);
    assert.deepEqual(Array.from(retained.data.records[0].recipientIds), ['person-1']);
    assert.equal(retained.data.recipients.length, 0);
    assert.equal(retained.data.recipientSettings[0].active, false);
    const current = retained.data.records[0];
    const cleared = save(context, 953, { ...current, recipientIds: [] });
    assert.equal(cleared.ok, true);
    assert.deepEqual(Array.from(cleared.data.records[0].recipientIds), []);
    assert.equal(save(context, 954, draft({ recipientIds: ['person-1'] })).error.code, 'VALIDATION_FAILED');
  }
});

test('invalid input and inactive recipient fail before journal/database writes', () => {
  for(const record of [draft({endDate:'2027-02-31'}),draft({endDate:'2026-01-01'}),draft({name:' '}),draft({name:'x'.repeat(151)}),draft({reminderDays:[-1]}),draft({notify:true}),draft({recipientIds:['unknown']}),draft({branch:'other'}),draft({notify:'true'})]) {
    const {context,writes}=environment();
    assert.equal(save(context,1,record).error.code,'VALIDATION_FAILED');
    assert.equal(writes.length,0);
  }
  const {context,writes}=environment({email:'outsider@example.com'});
  assert.equal(save(context,1,draft()).error.code,'ACCESS_DENIED');
  assert.equal(context.closeDocument({requestId:requestId(2),id:requestId(3),revision:1}).error.code,'ACCESS_DENIED');
  assert.equal(writes.length,0);
});

test('formula-like and quote-prefixed names stay literal after write and readback', () => {
  const {context}=environment();
  for(const [i,name] of ["=IMPORTXML(\"https://example.com\",\"//x\")",'+SUM(1,2)',"'quoted",'@text','-text'].entries()) {
    const result=save(context,i+1,draft({name}));
    assert.equal(result.ok,true);
    assert.equal(result.data.records[i].name,name);
  }
});

test('interrupted document or commit write recovers journal on next read without duplicates', () => {
  for(const failAt of ['document','commit']) {
    const {context,tables}=environment();
    let injected=false;
    context.beforeWrite=(table,row)=>{
      if(!injected && ((failAt==='document' && table==='Documents') || (failAt==='commit' && table==='AuditLog' && tables.Documents.length===2))) {injected=true;throw new Error('private storage failure');}
    };
    const result=save(context,1,draft());
    assert.equal(result.ok,false);
    assert.ok(!JSON.stringify(result).includes('private storage failure'));
    assert.equal(tables.AuditLog[1][2],'pending:create');
    const recovered=context.getBootstrap();
    assert.equal(recovered.ok,true);
    assert.equal(recovered.data.records.length,1);
    assert.equal(tables.AuditLog[1][2],'create');
    assert.equal(save(context,1,draft()).ok,true);
    assert.equal(tables.Documents.length,2);
    assert.equal(tables.AuditLog.length,2);
  }
});

function reminders(options = {}) {
  let instant = '2027-05-29T01:15:00Z';
  const secondTarget = 'Ufedcba9876543210fedcba9876543210';
  const env = environment({
    ...options,
    properties: { LINE_CHANNEL_ACCESS_TOKEN: 'mock-scheduler-token', ...options.properties },
    alter: tables => {
      tables.Recipients.push(['person-1', 'A', testLineUserId, true, '', ''], ['person-2', 'B', secondTarget, true, '', '']);
      options.alter?.(tables);
    },
  });
  const { context, tables } = env;
  context.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [instant])); }
    static now() { return Date.parse(instant); }
  };
  const event = { triggerUid: 'trigger-1' };
  const create = changes => save(context, 700, draft({ notify: true, recipientIds: ['person-1'], ...changes })).data.records[0];
  const run = (time = instant) => { instant = time; return context.runNotificationTrigger_(event); };
  const rows = (table = 'NotificationJobs') => tables[table].slice(1).map(values => Object.fromEntries(tables[table][0].map((column, index) => [column, values[index]])));
  return { ...env, secondTarget, create, run, rows, event, setTime: time => { instant = time; } };
}

test('a copied legacy database upgrades in place and its pre-upgrade snapshot remains readable offline', () => {
  const legacyWidths = { Documents: 19, NotificationJobs: 12, NotificationAttempts: 4 };
  const { context, create, run, tables } = reminders();
  context.installNotificationTrigger_();
  const document = create({ reminderDays: [30, 7] });
  run('2027-05-30T01:10:00Z');
  const snapshot = structuredClone(tables);
  for (const [table, width] of Object.entries(legacyWidths)) {
    snapshot[table] = snapshot[table].map(row => row.slice(0, width));
  }
  const fromSnapshot = () => environment({ alter: rows => Object.assign(rows, structuredClone(snapshot)) });
  const upgraded = fromSnapshot();
  const restored = fromSnapshot();

  for (const [table, width] of Object.entries(legacyWidths)) {
    restored.context.DOCDUE_SCHEMA_[table] = Array.from(restored.context.DOCDUE_SCHEMA_[table]).slice(0, width);
  }
  const legacyRead = book => Array.from(Object.keys(legacyWidths), table => restored.context.readTable_(book, table).length);
  const restoredCounts = legacyRead(restored.context.SpreadsheetApp.openById());
  assert.deepEqual(restoredCounts, [1, 2, 1]);

  assert.equal(upgraded.context.getBootstrap().data.records[0].id, document.id);
  assert.deepEqual(upgraded.writes.map(({ name, row, column }) => [name, row, column]), [
    ['Documents', 1, 20], ['NotificationJobs', 1, 13], ['NotificationAttempts', 1, 5],
  ]);
  const upgradedBook = upgraded.context.SpreadsheetApp.openById();
  for (const [index, table] of Object.keys(legacyWidths).entries()) {
    assert.deepEqual(upgraded.tables[table][0], Array.from(upgraded.context.DOCDUE_SCHEMA_[table]));
    assert.equal(upgraded.context.readTable_(upgradedBook, table).length, restoredCounts[index]);
    assert.throws(() => restored.context.readTable_(upgradedBook, table), { safeCode: 'SCHEMA_INVALID' });
  }
  for (const [table, originalRows] of Object.entries(snapshot)) {
    assert.deepEqual(upgraded.tables[table].map((row, index) => row.slice(0, originalRows[index].length)), originalRows);
  }
  assert.equal(upgraded.context.getBootstrap().ok, true);
  assert.equal(upgraded.writes.length, 3);
  assert.equal(upgraded.lineCalls.length + restored.lineCalls.length, 0);
  assert.equal(upgraded.triggers.length + restored.triggers.length, 0);
});

test('document history returns notification outcomes by recipient without delivery credentials', () => {
  const { context, create, run } = reminders();
  context.installNotificationTrigger_();
  const document = create({ reminderDays: [30, 7], recipientIds: ['person-1', 'person-2'] });
  run('2027-05-30T01:10:00Z');
  const { data } = context.getDocumentHistory({ id: document.id });
  const accepted = data.notifications.filter(item => item.status === 'accepted');
  assert.deepEqual(Array.from(accepted, item => item.recipientName).sort(), ['A', 'B']);
  assert.ok(data.notifications.every(item => item.documentId === document.id));
  assert.ok(data.notifications.some(item => item.milestoneDays === 30 && item.status === 'superseded'));
  assert.doesNotMatch(JSON.stringify(data.notifications), /retryKey|requestHash|lineUserId/);
});

test('history can read an existing document with a non-UUID ID and a Sheets timestamp', () => {
  const { context, tables } = environment();
  save(context, 1, draft());
  tables.Documents[1][0] = 'existing-test-document';
  tables.Documents[1][1] = 'existing-test-document';
  tables.AuditLog[1][1] = 'existing-test-document';
  tables.AuditLog[1][6] = new Date('2026-11-18T06:30:00Z');
  const { data } = context.getDocumentHistory({ id: 'existing-test-document' });
  assert.equal(data.records[0].id, 'existing-test-document');
  assert.equal(data.audit[0].at, '2026-11-18T06:30:00.000Z');
});

test('only the spreadsheet owner can install or run the current registered daily trigger', () => {
  const { context, run, triggers, reads, lineCalls } = reminders();
  assert.equal(context.installNotificationTrigger_().reused, false);
  const other = context.ScriptApp.newTrigger('anotherHandler').timeBased().create();
  context.ScriptApp.newTrigger('runNotificationTrigger_').timeBased().create();
  assert.equal(context.installNotificationTrigger_().reused, true);
  assert.deepEqual(triggers.map(trigger => trigger.uid), ['trigger-1', other.uid]);
  assert.equal(triggers[0].hour, 8);
  assert.equal(triggers[0].days, 1);
  assert.equal(triggers[0].timeZone, 'Asia/Bangkok');
  const count = reads();
  for (const event of [undefined, {}, { triggerUid: 'trigger-2' }]) {
    assert.throws(() => context.runNotificationTrigger_(event), { safeCode: 'TRIGGER_NOT_REGISTERED' });
  }
  assert.equal(reads(), count);
  assert.equal(lineCalls.length, 0);
  const editor = reminders({ email: 'second@example.com' });
  assert.equal(editor.context.getBootstrap().ok, true);
  assert.throws(() => editor.context.installNotificationTrigger_(), { safeCode: 'ACCESS_DENIED' });
  assert.throws(() => editor.context.reviewNotificationJobs_(), { safeCode: 'ACCESS_DENIED' });
  assert.throws(() => editor.context.retryNotificationJobs_(), { safeCode: 'ACCESS_DENIED' });
  editor.properties.DOCDUE_NOTIFICATION_TRIGGER_UID = 'trigger-1';
  assert.throws(() => editor.run(), { safeCode: 'ACCESS_DENIED' });
  // Clock executions may have no active user; the effective creator is authoritative.
  context.Session.getActiveUser = () => ({ getEmail: () => '' });
  assert.equal(run().status, 'checked');
  assert.throws(() => context.installNotificationTrigger_(), { safeCode: 'ACCESS_DENIED' });
});

test('Bangkok calendar milestones fire once in the morning, including zero days', () => {
  const { context, create, run, rows, lineCalls } = reminders();
  context.installNotificationTrigger_();
  create({ reminderDays: [30, 7, 0] });
  assert.equal(run('2027-05-05T01:59:59Z').outcomes.accepted, undefined);
  assert.equal(run('2027-05-05T16:59:59Z').checkDate, '2027-05-05');
  assert.equal(run('2027-05-05T17:00:00Z').checkDate, '2027-05-06');
  assert.equal(run('2027-05-06T00:59:59Z').status, 'outside_window');
  assert.equal(run('2027-05-06T01:00:00Z').outcomes.accepted, 1);
  assert.equal(run('2027-05-06T02:00:00Z').status, 'outside_window');
  assert.equal(run('2027-05-06T01:05:00Z').outcomes.already_accepted, 1);
  run('2027-05-29T01:00:00Z');
  run('2027-06-05T01:00:00Z');
  run('2027-06-06T01:00:00Z');
  assert.equal(lineCalls.length, 3);
  assert.deepEqual(rows().map(job => [job.milestoneDays, job.dueDate, job.status]), [[30, '2027-05-06', 'accepted'], [7, '2027-05-29', 'accepted'], [0, '2027-06-05', 'accepted']]);
  assert.match(JSON.parse(lineCalls[2].options.payload).messages[0].text, /ครบกำหนดวันนี้/);
});

test('overdue checks choose the latest configured milestone per recipient before looking at job status', () => {
  const { context, tables, create, run, rows, lineCalls } = reminders({
    alter: tables => { tables.Documents[0].pop(); tables.NotificationJobs[0].splice(12); tables.NotificationAttempts[0].splice(4); },
  });
  const doc = create({ recipientIds: ['person-1', 'person-2'] });
  tables.Documents[1].pop(); // Legacy blank document schedule revision.
  tables.NotificationJobs.push(['old-job', doc.id, 1, 7, 'person-1', '2027-05-29', 'accepted', '', 1, '', '2027-05-29T01:00:00Z', '']);
  context.installNotificationTrigger_();
  run('2027-06-08T01:00:00Z');
  assert.equal(lineCalls.length, 1);
  assert.match(JSON.parse(lineCalls[0].options.payload).messages[0].text, /เกินกำหนด 3 วัน/);
  assert.equal(rows().find(job => job.id === 'old-job').acceptedAt, '2027-05-29T01:00:00Z');
  assert.deepEqual(rows().filter(job => job.status === 'superseded').map(job => job.milestoneDays), [30, 30]);
  assert.ok(rows().every(job => job.scheduleRevision === 1));
});

test('a slow or interrupted push cannot be claimed again while the original lock is held', () => {
  const { context, event, create, run, rows, lineCalls } = reminders();
  create();
  context.installNotificationTrigger_();
  let flushed = false;
  context.SpreadsheetApp.flush = () => { if (rows('NotificationAttempts')[0]?.result === 'sending') flushed = true; };
  context.onFetch = () => {
    const intent = rows().find(job => job.milestoneDays === 7);
    assert.equal(intent.status, 'sending');
    assert.equal(intent.attemptCount, 1);
    assert.equal(intent.retryStartedAt, '2027-05-29T01:15:00.000Z');
    assert.match(intent.requestHash, /^[a-f0-9]{64}$/);
    assert.ok(flushed);
    assert.throws(() => context.runNotificationTrigger_(event), { safeCode: 'BUSY' });
    assert.equal(context.getBootstrap().error.code, 'BUSY');
  };
  run();
  assert.equal(lineCalls.length, 1);
  assert.equal(rows('NotificationAttempts')[0].result, 'accepted');
});

test('an interrupted intent remains durable and retries the same payload and key only on the next Bangkok day', () => {
  const { context, create, run, rows, lineCalls, setLineStatus } = reminders();
  create();
  context.installNotificationTrigger_();
  let interrupted = false;
  context.SpreadsheetApp.flush = () => {
    if (!interrupted && rows('NotificationAttempts')[0]?.result === 'sending') {
      interrupted = true;
      throw new Error('interrupt after flushing intent, private error detail');
    }
  };
  assert.throws(() => run(), { safeCode: 'NOTIFICATION_FAILED' });
  assert.equal(lineCalls.length, 0);
  const intent = rows().find(job => job.milestoneDays === 7);
  assert.equal(intent.status, 'sending');
  assert.equal(run('2027-05-29T01:55:00Z').outcomes.retry_wait, 1);
  setLineStatus(409, { 'X-LINE-Accepted-Request-ID': 'mock-accepted-id' });
  assert.equal(run('2027-05-30T01:14:59Z').outcomes.accepted, 1);
  assert.equal(lineCalls[0].options.headers['X-Line-Retry-Key'], intent.retryKey);
  assert.match(JSON.parse(lineCalls[0].options.payload).messages[0].text, /เหลือ 7 วัน/);
  assert.equal(rows().find(job => job.milestoneDays === 7).attemptCount, 2);
});

test('transient retry outcomes are independent by recipient and repeated uncertainty needs review', () => {
  const { context, create, run, rows, lineCalls, properties, logs, secondTarget, setLineFailure } = reminders();
  create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  context.onFetch = (_, options) => setLineFailure(JSON.parse(options.payload).to === secondTarget);
  run();
  assert.equal(run('2027-05-30T01:14:00Z').outcomes.needs_review, 1);
  run('2027-05-31T01:14:00Z');
  assert.deepEqual(lineCalls.map(call => JSON.parse(call.options.payload).to), [testLineUserId, secondTarget, secondTarget]);
  assert.equal(lineCalls[1].options.payload, lineCalls[2].options.payload);
  assert.equal(lineCalls[1].options.headers['X-Line-Retry-Key'], lineCalls[2].options.headers['X-Line-Retry-Key']);
  for (const secret of [properties.LINE_CHANNEL_ACCESS_TOKEN, secondTarget, testLineUserId, 'mock network failure']) {
    assert.ok(!JSON.stringify([rows(), rows('NotificationAttempts'), logs]).includes(secret));
  }
});

test('exact 24-hour expiry and changed request each block automatic retry and reject stale manual confirmation', () => {
  for (const reason of ['expiry', 'changed request']) {
    const { context, create, run, rows, lineCalls, properties, setLineStatus } = reminders({ lineStatus: 503 });
    const doc = create();
    context.installNotificationTrigger_();
    run();
    if (reason === 'changed request') {
      assert.equal(save(context, 701, draft({ ...doc, name: 'แก้ชื่อเอกสาร' })).ok, true);
    }
    const retryAt = reason === 'expiry' ? '2027-05-30T01:15:00Z' : '2027-05-30T01:14:59Z';
    assert.equal(run(retryAt).outcomes.needs_review, 1);
    assert.equal(lineCalls.length, 1);
    const [review] = context.reviewNotificationJobs_();
    properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = review.jobId;
    assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'CONFIRMATION_REQUIRED' });
    properties.DOCDUE_NOTIFICATION_RETRY_CONFIRMATION = review.confirmation;
    setLineStatus(409); // Missing LINE acceptance header.
    assert.equal(context.retryNotificationJobs_().status, 'needs_review');
    assert.notEqual(lineCalls[0].options.headers['X-Line-Retry-Key'], lineCalls[1].options.headers['X-Line-Retry-Key']);
    properties.DOCDUE_NOTIFICATION_RETRY_CONFIRMATION = review.confirmation;
    assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'CONFIRMATION_REQUIRED' });
    assert.equal(lineCalls.length, 2);
    assert.equal(rows('NotificationAttempts').at(-1).errorCode, 'LINE_RESULT_UNKNOWN');
  }
});

test('known LINE auth, destination, and quota failures wait for owner repair', () => {
  for (const code of [400, 401, 403, 429]) {
    const { context, create, run, lineCalls, properties, setLineStatus } = reminders({ lineStatus: code });
    create();
    context.installNotificationTrigger_();
    assert.equal(run().outcomes.needs_fix, 1);
    run('2027-05-30T01:05:00Z');
    assert.equal(lineCalls.length, 1);
    const [review] = context.reviewNotificationJobs_();
    properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = review.jobId;
    setLineStatus(200);
    assert.equal(context.retryNotificationJobs_().status, 'accepted');
    assert.equal(lineCalls.length, 2);
    assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'NOT_RETRYABLE' });
  }
});

test('a title edit keeps accepted history, while an end-date edit creates a separate schedule revision', () => {
  const { context, create, run, rows, lineCalls } = reminders();
  const doc = create();
  context.installNotificationTrigger_();
  run();
  const renamed = save(context, 701, draft({ ...doc, name: 'ชื่อใหม่' })).data.records[0];
  run();
  assert.equal(lineCalls.length, 1);
  assert.equal(save(context, 702, draft({ ...renamed, endDate: '2027-06-04' })).ok, true);
  run();
  assert.equal(lineCalls.length, 2);
  assert.deepEqual(rows().filter(job => job.status === 'accepted').map(job => job.scheduleRevision), [1, 2]);
});

test('disabling reminders, closing, or renewing retires the old pending jobs while holding the write lock', () => {
  for (const operation of ['disable', 'close', 'renew']) {
    const { context, create, run, rows, lineCalls, properties } = reminders({ properties: { LINE_CHANNEL_ACCESS_TOKEN: '' } });
    const doc = create();
    context.installNotificationTrigger_();
    run();
    const changes = { ...doc, notify: false };
    const result = operation === 'close' ? context.closeDocument({ requestId: requestId(701), id: doc.id, revision: doc.revision }) :
      operation === 'renew' ? context.renewDocument({ requestId: requestId(701), id: doc.id, revision: doc.revision, record: draft(changes) }) :
      save(context, 701, draft(changes));
    assert.equal(result.ok, true);
    assert.equal(rows().find(job => job.milestoneDays === 7).status, operation === 'renew' ? 'superseded' : 'cancelled');
    properties.LINE_CHANNEL_ACCESS_TOKEN = 'mock-scheduler-token';
    run();
    assert.equal(lineCalls.length, 0);
  }
});

test('removing and re-adding an unsent recipient or milestone reactivates only the current job', () => {
  for (const changed of ['recipient', 'milestone']) {
    const { context, create, run, rows, lineCalls, properties } = reminders({ lineStatus: 400 });
    const doc = create({ recipientIds: ['person-1', 'person-2'] });
    properties.LINE_CHANNEL_ACCESS_TOKEN = '';
    context.installNotificationTrigger_();
    run();
    const changedFields = changed === 'recipient' ? { recipientIds: ['person-2'] } : { reminderDays: [30] };
    const next = save(context, 702, draft({ ...doc, ...changedFields })).data.records[0];
    assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'cancelled');
    assert.equal(rows().find(job => job.recipientId === 'person-2' && job.milestoneDays === 7).status, changed === 'recipient' ? 'needs_fix' : 'cancelled');
    assert.equal(save(context, 703, draft({ ...doc, revision: next.revision })).ok, true);
    properties.LINE_CHANNEL_ACCESS_TOKEN = 'mock-scheduler-token';
    run();
    assert.equal(lineCalls.length, changed === 'recipient' ? 1 : 2);
    assert.ok(rows().every(job => job.scheduleRevision === 1));
  }
});

test('disabling or remapping a recipient cannot redirect an unresolved attempt or disturb accepted jobs', () => {
  for (const change of ['disable', 'remap']) {
    const { context, create, run, rows, lineCalls, setLineStatus } = reminders();
    create({ recipientIds: ['person-1', 'person-2'] });
    context.installNotificationTrigger_();
    context.onFetch = (_, options) => setLineStatus(JSON.parse(options.payload).to === testLineUserId ? 500 : 200);
    run();
    const person = context.getBootstrap().data.recipientSettings[0];
    const edited = context.saveRecipient({ requestId: requestId(701), id: person.id, version: person.version, name: person.name,
      active: change === 'remap', lineUserIdAction: change === 'remap' ? 'set' : 'keep', lineUserId: 'U11111111111111111111111111111111' });
    assert.equal(edited.ok, true);
    assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'cancelled');
    run('2027-05-30T01:14:59Z');
    if (change === 'disable') {
      const settings = edited.data.recipientSettings[0];
      assert.equal(context.saveRecipient({ requestId: requestId(702), id: settings.id, version: settings.version, name: settings.name, active: true, lineUserIdAction: 'keep' }).ok, true);
      run();
    }
    assert.equal(lineCalls.length, 2);
    assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'needs_review');
    assert.equal(rows().find(job => job.recipientId === 'person-2' && job.milestoneDays === 7).status, 'accepted');
  }
});

test('a durable accepted attempt repairs the job after interrupted finalization', () => {
  const { context, create, run, rows, lineCalls, properties } = reminders();
  create();
  context.installNotificationTrigger_();
  context.beforeWrite = table => {
    if (table === 'NotificationJobs' && rows('NotificationAttempts')[0]?.result === 'accepted') {
      throw new Error('job summary failed');
    }
  };
  assert.throws(() => run(), { safeCode: 'NOTIFICATION_FAILED' });
  assert.equal(rows('NotificationAttempts')[0].result, 'accepted');
  assert.equal(rows().find(job => job.milestoneDays === 7).status, 'sending');
  context.beforeWrite = undefined;
  assert.equal(run('2027-05-31T01:14:00Z').outcomes.already_accepted, 1);
  const job = rows().find(job => job.milestoneDays === 7);
  assert.equal(job.status, 'accepted');
  assert.equal(job.acceptedAt, rows('NotificationAttempts')[0].completedAt);
  properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = job.id;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'NOT_RETRYABLE' });
  assert.equal(lineCalls.length, 1);
});

test('when LINE responds but the attempt result cannot be stored, the durable intent still blocks a fresh key', () => {
  const { context, create, run, rows, lineCalls, properties } = reminders();
  create();
  context.installNotificationTrigger_();
  context.beforeWrite = table => {
    if (table === 'NotificationAttempts' && rows('NotificationAttempts')[0]?.result === 'sending') {
      throw new Error('result write failed');
    }
  };
  assert.throws(() => run(), { safeCode: 'NOTIFICATION_FAILED' });
  context.beforeWrite = undefined;
  assert.equal(rows('NotificationAttempts')[0].result, 'sending');
  assert.equal(run('2027-05-29T01:59:00Z').outcomes.retry_wait, 1);
  assert.equal(run('2027-05-30T01:15:00Z').outcomes.needs_review, 1);
  properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = rows().find(job => job.status === 'needs_review').id;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'CONFIRMATION_REQUIRED' });
  assert.equal(lineCalls.length, 1);
});

test('a retry key crossing its cutoff while flushing intent is never dispatched', () => {
  const { context, create, run, rows, lineCalls, setTime } = reminders({ lineStatus: 500 });
  create();
  context.installNotificationTrigger_();
  assert.equal(run().outcomes.retry, 1);
  context.SpreadsheetApp.flush = () => {
    if (rows('NotificationAttempts')[1]?.result === 'sending') setTime('2027-05-30T01:15:00Z');
  };
  assert.equal(run('2027-05-30T01:14:59Z').outcomes.needs_review, 1);
  assert.equal(rows('NotificationAttempts')[1].errorCode, 'LINE_RETRY_EXPIRED');
  assert.equal(lineCalls.length, 1);
});

test('manual recovery refuses a duplicate logical identity even when the selected row ID is unique', () => {
  const { context, tables, create, run, rows, lineCalls, properties } = reminders({ lineStatus: 400 });
  create();
  context.installNotificationTrigger_();
  run();
  const index = tables.NotificationJobs.findIndex(row => row[6] === 'needs_fix');
  const duplicate = tables.NotificationJobs[index].slice();
  duplicate[0] = 'legacy-duplicate-id';
  duplicate[6] = 'accepted';
  tables.NotificationJobs.push(duplicate);
  properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = rows().find(job => job.status === 'needs_fix').id;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'DATA_INVALID' });
  assert.equal(lineCalls.length, 1);
});

test('pending update recovers exactly once and detects conflicting direct sheet edits', () => {
  for (const tamper of [false,true]) {
    const {context,tables}=environment();
    const record=save(context,1,draft()).data.records[0];
    let once=false;
    context.beforeWrite=name=>{if(name==='Documents' && !once){once=true;throw new Error('interrupted update');}};
    assert.equal(save(context,2,{...record,name:'updated once'}).error.code,'WRITE_FAILED');
    if(tamper) tables.Documents[1][3]='manual edit';
    const recovered=context.getBootstrap();
    if(tamper) {
      assert.equal(recovered.error.code,'DATA_INVALID');
      assert.equal(tables.Documents[1][3],'manual edit');
    } else {
      assert.equal(recovered.data.records[0].name,'updated once');
      assert.equal(recovered.data.records[0].revision,2);
      assert.equal(save(context,2,{...record,name:'updated once'}).data.records[0].revision,2);
    }
  }
});
