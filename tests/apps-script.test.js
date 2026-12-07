import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import { createHash, createHmac } from 'node:crypto';

const source = await fs.readFile(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');
function environment({ email = 'owner@example.com', effective = email, properties = {}, alter, mailQuota = 100, mailFailure = false, editors = ['owner@example.com','second@example.com'], scriptSource = source } = {}) {
  let reads = 0;
  const props = { OWNER_EMAIL: 'owner@example.com', ALLOWED_EMAILS: '["owner@example.com"]', SPREADSHEET_ID: 'test-database', ...properties };
  let nextId = 1;
  let locked = false;
  let activeMailQuota = mailQuota;
  let activeMailFailure = mailFailure;
  let nextTrigger = 1;
  const writes = [];
  const mailCalls = [];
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
          everyMinutes(minutes) { trigger.minutes = minutes; return this; },
          inTimezone(timeZone) { trigger.timeZone = timeZone; return this; },
          create() { trigger.uid = `trigger-${nextTrigger++}`; triggers.push(trigger); return trigger; },
        };
      },
    },
    console: { log: value => logs.push(value) },
    MailApp: {
      getRemainingDailyQuota: () => activeMailQuota,
      sendEmail: message => {
        mailCalls.push({ ...message });
        context.onMail?.(message);
        if (activeMailFailure) throw new Error('mock mail failure');
        activeMailQuota--;
      },
    },
    Date, Set,
  };
  vm.runInNewContext(scriptSource, context);
  const tables = Object.fromEntries(Object.entries(context.DOCDUE_SCHEMA_).map(([name, columns]) => [name, [Array.from(columns)]]));
  tables.Branches.push(['branch-nav', 'นวนคร', true, '', ''], ['branch-suv', 'สุวรรณภูมิ', true, '', ''], ['branch-chon', 'ชลบุรี', true, '', '']);
  alter?.(tables);
  const book = {
    getOwner: () => ({ getEmail: () => 'owner@example.com' }),
    getEditors: () => editors.map(value => ({ getEmail: () => value })),
    getSpreadsheetTimeZone: () => 'Asia/Bangkok',
    getSheetByName: name => (++reads, sheet(name)),
    insertSheet(name) { tables[name] = []; return sheet(name); },
  };
  function sheet(name) {
    if (!tables[name]) return null;
    return {
      getParent: () => book,
      getLastColumn: () => tables[name][0]?.length || 0,
      getLastRow: () => tables[name].length,
      getMaxRows: () => 1000,
      getMaxColumns: () => 26,
      insertRowsAfter() {},
      getRange: (row, column, height, width) => ({
        getValues: () => tables[name].slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width)),
        clearContent() { tables[name].splice(row - 1, height); },
        setValues(values) {
          writes.push({ name, row, column });
          context.beforeWrite?.(name, row);
          values.forEach((values, offset) => {
            const target = tables[name][row - 1 + offset] ||= Array(tables[name][0]?.length || width).fill('');
            values.forEach((value, index) => {
              target[column - 1 + index] = typeof value === 'string' && value.startsWith("'") ? value.slice(1) : value;
            });
          });
        },
      }),
    };
  }
  context.SpreadsheetApp = {
    flush() {},
    openById: () => book,
  };
  return { context, tables, writes, mailCalls, triggers, logs, reads: () => reads, setLocked: value => { locked = value; }, setMailQuota: value => { activeMailQuota = value; }, setMailFailure: value => { activeMailFailure = value; }, properties: props };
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
  const result = environment().context.getBootstrap();
  assert.equal(result.ok, true);
  assert.equal(result.data.mode, 'live');
  assert.equal(result.data.records.length, 0);
  assert.equal(result.data.branches.join(','), 'นวนคร,สุวรรณภูมิ,ชลบุรี');
  assert.equal(result.data.readOnly, false);
  assert.equal(result.data.isOwner, true);
  assert.deepEqual(Array.from(result.data.recipientSettings), []);
  assert.ok(!JSON.stringify(result).includes('mock-token-not-real'));
});
test('a spreadsheet Editor is authorized without an application allowlist', () => {
  const allowed = environment({ email: 'second@example.com', properties: { ALLOWED_EMAILS: '', OWNER_EMAIL: '' } });
  const result = allowed.context.getBootstrap();
  assert.equal(result.ok, true);
  assert.equal(result.data.isOwner, false);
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
test('active rows serialize dates and omit legacy recipient values', () => {
  const result = environment({ alter: tables => {
    tables.Recipients.push(['person-1', 'ผู้รับ', 'legacy-recipient-value', true, '', '']);
    tables.Documents.push(['doc-1', 'series-1', '', 'พ.ร.บ.', 'ต่อ พ.ร.บ.', 'branch-chon', new Date('2026-12-11T17:00:00Z'), '2027-06-05', true, '[30,7]', '["person-1"]', 'active', 1, '', '', '', '', 'บริษัททดสอบ', 'DOC-100']);
  } }).context.getBootstrap();
  assert.equal(result.ok, true);
  assert.equal(result.data.records[0].startDate, '2026-12-12');
  assert.equal(result.data.records[0].branch, 'ชลบุรี');
  assert.equal(result.data.records[0].companyName, 'บริษัททดสอบ');
  assert.equal(result.data.records[0].documentNumber, 'DOC-100');
  assert.ok(!JSON.stringify(result).includes('legacy-recipient-value'));
});
test('active recipients without an email stay editable but cannot be newly selected for delivery', () => {
  const { context } = environment({ alter: tables => tables.Recipients.push(['person-1', 'ผู้รับที่ยังไม่พร้อม', 'legacy-value', true, '', '', '']) });
  const result = context.getBootstrap();
  assert.equal(result.ok, true);
  assert.equal(result.data.recipientSettings[0].emailConfigured, false);
  assert.deepEqual(Array.from(result.data.recipients), []);
  assert.equal(context.saveDocument({ requestId: requestId(898), record: draft({ notify: true, recipientIds: ['person-1'] }) }).error.code, 'VALIDATION_FAILED');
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
test('only authorized bootstrap, document, recipient, and email operations are public', () => {
  const publicFunctions = [...source.matchAll(/^function (\w+)\(/gm)].map(match => match[1]).filter(name => !name.endsWith('_'));
  assert.deepEqual(publicFunctions, ['doGet', 'getBootstrap', 'saveDocument', 'openDocumentAttachment', 'renewDocument', 'listArchivedDocuments', 'getDocumentHistory', 'closeDocument', 'saveRecipient', 'sendEmailTest']);
});

test('the owner service stores attachments once and denies the same Editor after revocation', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const secret = 'ab'.repeat(32);
  const actor = 'second@example.com';
  const editors = [actor];
  const { context, tables } = environment({ email: actor, editors, properties: {
    DOCDUE_ATTACHMENT_SERVICE_URL: 'https://script.google.com/macros/s/fixture/exec',
    DOCDUE_ATTACHMENT_SERVICE_SECRET: secret,
  } });
  const entries = [['requestId', 'actor', 'fingerprint', 'fileId', 'createdAt']];
  const files = new Map();
  let creates = 0;
  let reads = 0;
  let lastEnvelope;
  let nextFile = 0;
  const hmac = (body, key) => createHmac('sha256', key).update(body).digest();
  const utilities = {
    ...context.Utilities,
    computeHmacSha256Signature: hmac,
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
    base64Encode: bytes => Buffer.from(bytes).toString('base64'),
    base64Decode: value => Buffer.from(value, 'base64'),
    newBlob: bytes => bytes,
  };
  context.Utilities = utilities;
  const sheet = {
    getLastRow: () => entries.length,
    getRange: (row, _column, _height, width) => ({
      getValues: () => [entries[row - 1].slice(0, width)],
      createTextFinder: id => ({ matchEntireCell: () => ({ findNext: () => {
        const index = entries.findIndex(entry => entry[0] === id);
        return index === -1 ? null : { getRow: () => index + 1 };
      } }) }),
    }),
    appendRow: row => entries.push(row),
  };
  const service = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => ({
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret, SPREADSHEET_ID: 'book', DOCDUE_ATTACHMENT_FOLDER_ID: 'folder', DOCDUE_ATTACHMENT_LEDGER_ID: 'ledger',
    })[name] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    Utilities: utilities,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, openById: id => id === 'ledger' ? { getSheetByName: () => sheet } : context.SpreadsheetApp.openById() },
    Drive: { Files: {
      get: id => {
        if (id === 'folder') return { mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false };
        if (id === 'ledger') return { mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, shared: false };
        if (!files.has(id)) throw Error('missing');
        return files.get(id);
      },
      generateIds: () => ({ ids: [`file-${++nextFile}`] }),
      create: (file, bytes) => {
        creates++;
        files.set(file.id, { ...file, size: String(bytes.length), ownedByMe: true, shared: false, bytes });
        if (creates === 1) throw Error('temporary failure after the Drive write');
      },
    } },
    DriveApp: { getFileById: id => ({ getBlob: () => ({ getBytes: () => { reads++; return files.get(id).bytes; } }) }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: value => ({ setMimeType: () => ({ getContentText: () => value }) }) },
  };
  vm.runInNewContext(serviceSource, service);
  context.UrlFetchApp = { fetch: (_url, request) => {
    lastEnvelope = request.payload;
    return service.doPost({ postData: { contents: request.payload } });
  } };
  const data = Buffer.from('%PDF-1.7\nfixture').toString('base64');
  const request = { requestId: requestId(1), record: draft(), attachment: { action: 'replace', name: 'contract.pdf', base64: data } };
  const rejected = context.saveDocument({ ...request, attachment: { ...request.attachment, base64: Buffer.from('text').toString('base64') } });
  assert.equal(rejected.error.code, 'ATTACHMENT_INVALID');
  assert.equal(creates, 0);
  context.beforeWrite = name => { if (name === 'AuditLog') throw Error('interruption before the journal'); };
  assert.equal(context.saveDocument(request).ok, false);
  assert.equal(creates, 1);
  assert.equal(tables.Documents.length, 1);
  delete context.beforeWrite;
  const saved = context.saveDocument(request);
  assert.equal(saved.ok, true);
  assert.equal(creates, 1);
  assert.equal(tables.Documents.length, 2);
  const doc = saved.data.records[0];
  assert.equal(doc.attachment.name, 'contract.pdf');
  assert.equal('fileId' in doc.attachment, false);
  assert.ok(!tables.AuditLog.flat().some(cell => String(cell).includes(data)));
  assert.equal(context.saveDocument(request).ok, true);
  assert.equal(creates, 1);
  assert.equal(context.openDocumentAttachment({ id: doc.id }).data.base64, data);
  assert.equal(reads, 1);
  const signedRead = lastEnvelope;
  const unsigned = JSON.parse(signedRead);
  unsigned.mac = 'wrong';
  assert.equal(JSON.parse(service.doPost({ postData: { contents: JSON.stringify(unsigned) } }).getContentText()).code, 'ACCESS_DENIED');
  const stale = context.saveDocument({ ...request, requestId: requestId(2), record: draft({ id: doc.id, revision: 2 }) });
  assert.equal(stale.error.code, 'CONFLICT');
  assert.equal(creates, 1);
  const removed = context.saveDocument({ requestId: requestId(3), record: draft({ id: doc.id, revision: 1 }), attachment: { action: 'remove' } });
  assert.equal(removed.data.records[0].attachment, null);
  assert.equal(files.size, 1);
  editors.length = 0;
  assert.equal(context.getBootstrap().error.code, 'ACCESS_DENIED');
  assert.equal(context.openDocumentAttachment({ id: doc.id }).error.code, 'ACCESS_DENIED');
  assert.equal(JSON.parse(service.doPost({ postData: { contents: signedRead } }).getContentText()).code, 'ACCESS_DENIED');
  assert.equal(reads, 1);
});
test('Apps Script manifest keeps the application private by default and exposes only guarded data operations', async () => {
  const manifest = JSON.parse(await fs.readFile(new URL('../apps-script/appsscript.json', import.meta.url), 'utf8'));
  assert.equal(manifest.webapp.executeAs, 'USER_ACCESSING');
  assert.equal(manifest.webapp.access, 'MYSELF');
  assert.equal(manifest.timeZone, 'Asia/Bangkok');
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.external_request'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.scriptapp'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.send_mail'));
  assert.ok(!manifest.oauthScopes.some(scope => /drive/.test(scope)));
  const { context, reads, mailCalls, writes } = environment({ email: '' });
  for (const result of [context.getBootstrap(), context.saveDocument({}), context.renewDocument({}), context.getDocumentHistory('doc-1'), context.closeDocument({}), context.saveRecipient({}), context.sendEmailTest({})]) {
    assert.equal(result.error.code, 'ACCESS_DENIED');
  }
  assert.equal(reads(), 0);
  assert.deepEqual(writes, []);
  assert.deepEqual(mailCalls, []);
});

const requestId = n => `20000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const draft = (changes = {}) => ({ companyName: 'บริษัททดสอบ', documentNumber: 'DOC-100', name: 'พ.ร.บ.', detail: 'ต่อ พ.ร.บ. รถยนต์', branch: 'ชลบุรี', startDate: '2026-12-12', endDate: '2027-06-05', notify: false, reminderDays: [7,30,7], recipientIds: [], ...changes });
test('spreadsheet sharing revocation and viewer access block every business operation', () => {
  const editors = ['editor@example.com'];
  const { context, writes, mailCalls, reads } = environment({ email: editors[0], editors, properties: { ALLOWED_EMAILS: '', OWNER_EMAIL: '' } });
  assert.equal(context.getBootstrap().ok, true);
  const previousReads = reads();
  editors.length = 0;
  for (const result of [context.getBootstrap(), context.saveDocument({}), context.openDocumentAttachment({ id: 'doc-1' }), context.renewDocument({}), context.closeDocument({}), context.saveRecipient({}), context.sendEmailTest({}), context.getDocumentHistory('doc-1'), context.listArchivedDocuments({ search: '', offset: 0 })]) {
    assert.equal(result.error.code, 'ACCESS_DENIED');
  }
  assert.equal(reads(), previousReads);
  assert.deepEqual(writes, []);
  assert.deepEqual(mailCalls, []);
});

test('an Editor can configure recipients and save notifications without becoming the email sender', () => {
  const { context, mailCalls } = environment({ email: 'second@example.com', properties: { ALLOWED_EMAILS: '', OWNER_EMAIL: '' } });
  const recipient = context.saveRecipient({
    requestId: requestId(899), name: 'ผู้รับจาก Editor', active: true,
    emailAction: 'set', email: 'recipient@example.com',
  });
  assert.equal(recipient.ok, true, JSON.stringify(recipient));
  const recipientId = recipient.data.recipientSettings[0].id;
  const saved = context.saveDocument({ requestId: requestId(900), record: draft({ notify: true, recipientIds: [recipientId] }) });
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(context.getBootstrap().data.isOwner, false);
  assert.deepEqual(mailCalls, []);
  assert.equal(context.sendEmailTest({}).error.code, 'VALIDATION_FAILED');
});

test('recipient settings save emails only server-side, update by request ID, and omit emails from bootstrap', () => {
  const { context, tables, properties } = environment();
  const recipientEmail = 'recipient-a@example.com';
  const create = { requestId: requestId(900), name: 'ผู้รับ A', active: true, emailAction: 'set', email: recipientEmail };
  const first = context.saveRecipient(create);
  assert.equal(first.ok, true);
  assert.equal(first.data.recipientSettings.length, 1);
  assert.equal(first.data.recipientSettings[0].emailConfigured, true);
  assert.match(first.data.recipientSettings[0].version, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(first).includes(recipientEmail));
  assert.ok(!JSON.stringify(tables.AuditLog).includes(recipientEmail));
  assert.equal(Object.keys(properties).some(key => key.startsWith('PENDING_RECIPIENT_')), false);
  assert.equal(tables.Recipients.length, 2);
  const repeated = context.saveRecipient(create);
  assert.equal(repeated.ok, true, JSON.stringify(repeated));
  assert.equal(repeated.data.recipientSettings.length, 1);
  assert.equal(tables.Recipients.length, 2);
  assert.equal(context.saveRecipient({ ...create, name: 'ผู้รับ B' }).error.code, 'REQUEST_REUSED');
  const recipientId = first.data.recipientSettings[0].id;
  const update = { requestId: requestId(901), id: recipientId, version: first.data.recipientSettings[0].version, name: 'ผู้รับ A', active: false, emailAction: 'keep' };
  const updated = context.saveRecipient(update);
  assert.equal(updated.ok, true);
  assert.equal(updated.data.recipients.length, 0);
  assert.equal(updated.data.recipientSettings[0].active, false);
  assert.notEqual(updated.data.recipientSettings[0].version, update.version);
  assert.equal(context.saveRecipient(update).ok, true);
  assert.equal(context.saveRecipient({ ...update, version: updated.data.recipientSettings[0].version }).error.code, 'REQUEST_REUSED');
  assert.ok(!JSON.stringify(updated).includes(recipientEmail));
  assert.ok(!JSON.stringify(tables.AuditLog).includes(recipientEmail));
  const clearEmail = context.saveRecipient({ requestId: requestId(913), id: recipientId, version: updated.data.recipientSettings[0].version, name: 'ผู้รับ A', active: false, emailAction: 'clear' });
  assert.equal(clearEmail.ok, true);
  assert.equal(clearEmail.data.recipientSettings[0].emailConfigured, false);
});

test('recipient emails are validated, case-insensitively unique, and omitted from browser and audit summaries', () => {
  const { context, tables } = environment();
  const first = context.saveRecipient({
    requestId: requestId(970), name: 'ผู้รับอีเมล', active: false,
    emailAction: 'set', email: ' Alert@example.com ',
  });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(tables.Recipients[1][6], 'Alert@example.com');
  assert.equal(first.data.recipientSettings[0].emailConfigured, true);
  assert.ok(!JSON.stringify(first).includes('Alert@example.com'));
  assert.ok(!JSON.stringify(tables.AuditLog).includes('Alert@example.com'));

  assert.equal(context.saveRecipient({
    requestId: requestId(971), name: 'ผู้รับซ้ำ', active: false,
    emailAction: 'set', email: 'alert@example.com',
  }).error.code, 'DUPLICATE_RECIPIENT_EMAIL');
  assert.equal(context.saveRecipient({
    requestId: requestId(972), name: 'อีเมลผิดรูปแบบ', active: false,
    emailAction: 'set', email: 'invalid-address',
  }).error.code, 'VALIDATION_FAILED');
  assert.equal(tables.Recipients.length, 2);
});

test('bootstrap rejects malformed or duplicate email addresses from legacy sheet edits', () => {
  for (const addresses of [
    ['bad-address', 'second@example.com'],
    ['same@example.com', 'SAME@example.com'],
  ]) {
    const { context, writes } = environment({
      alter: rows => {
        rows.Recipients.push(['person-1', 'ผู้รับ A', '', false, '', '', addresses[0]]);
        rows.Recipients.push(['person-2', 'ผู้รับ B', '', false, '', '', addresses[1]]);
      },
    });
    const result = context.getBootstrap();
    assert.equal(result.error.code, 'DATA_INVALID');
    assert.ok(!JSON.stringify(result).includes(addresses[0]));
    assert.deepEqual(writes, []);
  }
});

test('recipient creation has no two-person application cap', () => {
  const { context, tables } = environment();
  for (let index = 0; index < 3; index++) {
    const result = context.saveRecipient({
      requestId: requestId(973 + index), name: 'ผู้รับ ' + (index + 1),
      active: false,
    });
    assert.equal(result.ok, true, JSON.stringify(result));
  }
  assert.equal(tables.Recipients.length, 4);
});

test('documents accept more than one hundred recipient IDs within database capacity', () => {
  const recipientIds = Array.from({ length: 101 }, (_, index) => 'person-' + (index + 1));
  const { context } = environment({
    alter: tables => recipientIds.forEach((id, index) => {
      tables.Recipients.push([
        id, 'ผู้รับ ' + (index + 1), 'legacy-recipient-' + (index + 1),
        true, '', '', 'person-' + (index + 1) + '@example.com',
      ]);
    }),
  });
  const result = save(context, 974, draft({ notify: true, recipientIds }));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.data.records[0].recipientIds.length, 101);
});

test('recipient updates require a version and stale forms cannot undo a disable', () => {
  const { context, tables, writes } = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ A', 'legacy-recipient-value', true, '', '', 'recipient-a@example.com']) });
  const recipient = context.getBootstrap().data.recipientSettings[0];
  const stale = { requestId: requestId(940), id: recipient.id, name: recipient.name, active: true, emailAction: 'keep' };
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
});

test('recipient version detects a remapped email destination even when timestamps stay unchanged', () => {
  const { context, tables, writes } = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ A', 'legacy-recipient-value', true, '', '', 'first@example.com']) });
  const recipient = context.getBootstrap().data.recipientSettings[0];
  const remappedEmail = 'remapped@example.com';
  tables.Recipients[1][6] = remappedEmail;
  const current = context.getBootstrap().data.recipientSettings[0];
  assert.notEqual(current.version, recipient.version);
  assert.ok(!JSON.stringify(current).includes(remappedEmail));
  const result = context.saveRecipient({ requestId: requestId(942), id: recipient.id, version: recipient.version, name: 'ชื่อจากฟอร์มเก่า', active: false, emailAction: 'keep' });
  assert.equal(result.error.code, 'CONFLICT');
  assert.equal(tables.Recipients[1][6], remappedEmail);
  assert.equal(tables.Recipients[1][1], recipient.name);
  assert.deepEqual(writes, []);
});

test('recipient writes recover after an interrupted Sheets update', () => {
  const { context, tables } = environment();
  let failOnce = true;
  context.beforeWrite = table => { if (table === 'Recipients' && failOnce) { failOnce = false; throw new Error('mock interruption'); } };
  const recipientEmail = 'recipient-a@example.com';
  const request = { requestId: requestId(902), name: 'ผู้รับ A', active: true, emailAction: 'set', email: recipientEmail };
  assert.equal(context.saveRecipient(request).error.code, 'WRITE_FAILED');
  assert.equal(tables.Recipients.length, 1);
  context.beforeWrite = undefined;
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(tables.Recipients.length, 2);
  assert.equal(tables.AuditLog[1][2], 'recipient:create');
  assert.ok(!JSON.stringify(tables.AuditLog).includes(recipientEmail));
  assert.equal(Object.keys(context.PropertiesService.getScriptProperties().getProperties()).some(key => key.startsWith('PENDING_RECIPIENT_')), false);
});

test('a pending recipient write from the old schema recovers with a blank email column', () => {
  const request = { requestId: requestId(975), name: 'ผู้รับเดิม', active: false, lineUserIdAction: 'clear' };
  const signature = createHash('sha256').update(JSON.stringify({
    id: null, name: request.name, active: request.active,
    lineUserIdAction: request.lineUserIdAction, lineUserId: '',
  }), 'utf8').digest('hex');
  const stamp = '2026-11-17T00:00:00.000Z';
  const after = { id: 'legacy-pending', name: request.name, lineUserId: '', active: false, createdAt: stamp, updatedAt: stamp };
  const audit = {
    id: request.requestId, documentId: '', action: 'recipient:create', before: 'null',
    after: JSON.stringify({ request: signature, recipient: { id: after.id, name: after.name, active: false, lineUserIdConfigured: false } }),
    actor: 'owner@example.com', at: stamp,
  };
  const pendingKey = 'PENDING_RECIPIENT_' + request.requestId;
  const pending = { requestId: request.requestId, signature, actor: 'owner@example.com', before: null, after, audit };
  const { context, tables, properties } = environment({ properties: { [pendingKey]: JSON.stringify(pending) } });
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(tables.Recipients[1][0], after.id);
  assert.equal(tables.Recipients[1][6], '');
  assert.equal(tables.AuditLog[1][2], 'recipient:create');
  assert.equal(properties[pendingKey], undefined);
});

const fillAuditLogToLimit = tables => {
  for (let index = 0; index < 10000; index++) tables.AuditLog.push([`audit-${index}`, '', 'archive', '', '', 'owner@example.com', '2026-11-17T00:00:00.000Z']);
};

test('recipient save rejects a full audit log before writing and bootstrap remains usable', () => {
  const { context, tables, writes, properties } = environment({ alter: fillAuditLogToLimit });
  const result = context.saveRecipient({ requestId: requestId(930), name: 'ผู้รับ A', active: false });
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
  const audit = { id: request.requestId, documentId: '', action: 'recipient:create', before: 'null', after: JSON.stringify({ request: signature, recipient: { id: after.id, name: after.name, active: false, lineUserIdConfigured: false, emailConfigured: false } }), actor: 'owner@example.com', at: after.createdAt };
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

test('recipient validation rejects malformed or duplicate emails and active recipients without one', () => {
  const { context } = environment({ alter: tables => tables.Recipients.push(['person-1', 'ผู้รับเดิม', 'legacy-recipient-value', true, '', '', 'existing@example.com']) });
  assert.equal(context.saveRecipient({ requestId: requestId(903), name: 'ผู้รับใหม่', active: true, emailAction: 'set', email: 'bad-address' }).error.code, 'VALIDATION_FAILED');
  assert.equal(context.saveRecipient({ requestId: requestId(904), name: 'ผู้รับซ้ำ', active: true, emailAction: 'set', email: 'existing@example.com' }).error.code, 'DUPLICATE_RECIPIENT_EMAIL');
  assert.equal(context.saveRecipient({ requestId: requestId(905), name: 'ผู้รับไม่มีอีเมล', active: true, emailAction: 'keep' }).error.code, 'VALIDATION_FAILED');
});
test('activating a legacy recipient requires an email and ignores its historic value', () => {
  const { context, tables, writes } = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับเดิม', 'legacy-invalid-id', false, '', '']) });
  const version = context.getBootstrap().data.recipientSettings[0].version;
  const result = context.saveRecipient({ requestId: requestId(923), id: 'person-1', version, name: 'ผู้รับเดิม', active: true, emailAction: 'keep' });
  assert.equal(result.error.code, 'VALIDATION_FAILED');
  assert.equal(tables.AuditLog.length, 1);
  assert.deepEqual(writes, []);
});
function recipientVersion(context, id = 'person-1') {
  return context.getBootstrap().data.recipientSettings.find(recipient => recipient.id === id).version;
}


test('the owner can send one audited email test without exposing the destination or changing notification jobs', () => {
  const address = 'recipient@example.com';
  const { context, tables, mailCalls } = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', address]) });
  const request = { requestId: requestId(980), recipientId: 'person-1', recipientVersion: recipientVersion(context) };
  const beforeJobs = structuredClone(tables.NotificationJobs);
  const result = context.sendEmailTest(request);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(mailCalls, [{ to: address, subject: '[ทดสอบ] DocDue', body: 'ข้อความทดสอบจากระบบ DocDue โดย EPE Packaging (Thailand) Co.,Ltd' }]);
  assert.equal(context.sendEmailTest(request).ok, true);
  assert.equal(mailCalls.length, 1);
  assert.deepEqual(tables.NotificationJobs, beforeJobs);
  assert.ok(!JSON.stringify(tables.AuditLog).includes(address));
});

test('email test keeps owner as sender, validates readiness and requires review after an uncertain result', () => {
  const missing = environment({ alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', '']) });
  assert.equal(missing.context.sendEmailTest({ requestId: requestId(981), recipientId: 'person-1', recipientVersion: recipientVersion(missing.context) }).error.code, 'RECIPIENT_UNAVAILABLE');
  assert.equal(missing.mailCalls.length, 0);

  const editor = environment({ email: 'second@example.com', properties: { ALLOWED_EMAILS: '' }, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', 'recipient@example.com']) });
  assert.equal(editor.context.sendEmailTest({ requestId: requestId(982), recipientId: 'person-1', recipientVersion: recipientVersion(editor.context) }).error.code, 'MAIL_TEST_QUEUE_UNAVAILABLE');
  assert.equal(editor.mailCalls.length, 0);

  const unknown = environment({ mailFailure: true, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', 'recipient@example.com']) });
  const firstId = requestId(983);
  const request = { requestId: firstId, recipientId: 'person-1', recipientVersion: recipientVersion(unknown.context) };
  assert.equal(unknown.context.sendEmailTest(request).error.code, 'MAIL_RESULT_UNKNOWN');
  assert.equal(unknown.context.sendEmailTest({ ...request, requestId: requestId(984) }).error.pendingRequestId, firstId);
  unknown.setMailFailure(false);
  assert.equal(unknown.context.sendEmailTest({ ...request, requestId: requestId(985), acknowledgeUncertainRequestId: firstId }).ok, true);
  assert.equal(unknown.mailCalls.length, 2);
});

test('email test stops before sending when the owner has no daily mail quota', () => {
  const { context, mailCalls } = environment({ mailQuota: 0, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', 'recipient@example.com']) });
  const response = context.sendEmailTest({ requestId: requestId(986), recipientId: 'person-1', recipientVersion: recipientVersion(context) });
  assert.equal(response.error.code, 'MAIL_QUOTA_EXCEEDED');
  assert.deepEqual(mailCalls, []);
});

function emailTestQueueFixture() {
  const editors = ['second@example.com', 'third@example.com'];
  const env = environment({ editors, alter: rows => rows.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', 'recipient@example.com']) });
  const { context, triggers } = env;
  context.installNotificationTrigger_();
  assert.equal(context.installEmailTestTrigger_().intervalMinutes, 5);
  assert.equal(context.installEmailTestTrigger_().reused, true);
  assert.equal(triggers.length, 2);
  assert.equal(triggers[0].minutes, 5);
  assert.equal(triggers[1].minutes, 5);
  function useAccount(email) {
    context.Session.getActiveUser = () => ({ getEmail: () => email });
    context.Session.getEffectiveUser = context.Session.getActiveUser;
  }
  useAccount(editors[0]);
  const request = { requestId: requestId(987), recipientId: 'person-1', recipientVersion: recipientVersion(context) };
  const event = { triggerUid: triggers[1].uid };
  return { ...env, editors, useAccount, request, event };
}

test('Editor requests are deduplicated and only the registered owner trigger delivers', () => {
  const { context, mailCalls, tables, useAccount, request, event, triggers } = emailTestQueueFixture();
  assert.equal(context.sendEmailTest({ ...request, statusOnly: true }).error.code, 'NOT_FOUND');
  assert.equal(context.sendEmailTest(request).data.requestId, request.requestId);
  assert.equal(context.sendEmailTest({ ...request, requestId: requestId(988) }).data.requestId, request.requestId);
  assert.equal(context.sendEmailTest({ ...request, statusOnly: true }).data.queued, true);
  assert.equal(mailCalls.length, 0);
  assert.throws(() => context.runEmailTestTrigger_(event), /เจ้าของชีต/);
  useAccount('third@example.com');
  assert.equal(context.sendEmailTest(request).error.code, 'REQUEST_REUSED');
  assert.equal(context.sendEmailTest({ ...request, requestId: requestId(989) }).error.code, 'MAIL_TEST_ALREADY_QUEUED');
  useAccount('owner@example.com');
  assert.throws(() => context.runEmailTestTrigger_({ triggerUid: triggers[0].uid }), /Trigger/);
  context.onMail = () => { assert.equal(context.Session.getEffectiveUser().getEmail(), 'owner@example.com'); };
  assert.equal(context.runEmailTestTrigger_(event).processed, 1);
  assert.equal(context.runEmailTestTrigger_(event).processed, 0);
  assert.equal(mailCalls.length, 1);
  assert.equal(tables.AuditLog[1][2], 'email-test-accepted');
  assert.equal(tables.AuditLog[1][5], 'second@example.com');
  assert.equal(tables.NotificationJobs.length, 1);
  assert.ok(!JSON.stringify(tables.AuditLog).includes(mailCalls[0].to));
  useAccount('second@example.com');
  assert.equal(context.sendEmailTest({ ...request, statusOnly: true }).data.accepted, true);
});

test('queued delivery cancels on recipient changes or loss of requester access', () => {
  for (const reason of ['RECIPIENT_CHANGED', 'ACCESS_DENIED']) {
    const { context, editors, mailCalls, tables, useAccount, request, event } = emailTestQueueFixture();
    assert.equal(context.sendEmailTest(request).data.queued, true);
    if (reason === 'RECIPIENT_CHANGED') tables.Recipients[1][6] = 'changed@example.com';
    else editors.shift();
    useAccount('owner@example.com');
    assert.equal(context.runEmailTestTrigger_(event).processed, 1);
    assert.equal(context.runEmailTestTrigger_(event).processed, 0);
    assert.deepEqual(mailCalls, []);
    assert.equal(tables.AuditLog[1][2], 'email-test-failed');
    assert.equal(JSON.parse(tables.AuditLog[1][4]).errorCode, reason);
  }
});

test('restoring a queued audit row cannot replay an already delivered email', () => {
  const { context, mailCalls, tables, useAccount, request, event } = emailTestQueueFixture();
  assert.equal(context.sendEmailTest(request).data.queued, true);
  const queuedRow = [...tables.AuditLog[1]];
  useAccount('owner@example.com');
  context.runEmailTestTrigger_(event);
  tables.AuditLog[1] = queuedRow;
  assert.equal(context.runEmailTestTrigger_(event).processed, 0);
  assert.equal(mailCalls.length, 1);
});

test('an interrupted queued send is visible as uncertain and is never sent again by the trigger', () => {
  const { context, mailCalls, useAccount, request, event } = emailTestQueueFixture();
  assert.equal(context.sendEmailTest(request).data.queued, true);
  context.onMail = () => {
    context.beforeWrite = () => { throw new Error('simulated final audit failure'); };
  };
  useAccount('owner@example.com');
  assert.throws(() => context.runEmailTestTrigger_(event), /ยังยืนยันผลรอบแจ้งเตือนไม่ได้/);
  assert.equal(context.runEmailTestTrigger_(event).processed, 0);
  assert.equal(mailCalls.length, 1);
  useAccount('second@example.com');
  const response = context.sendEmailTest({ ...request, statusOnly: true });
  assert.equal(response.error.code, 'MAIL_RESULT_UNKNOWN');
  assert.equal(response.error.pendingRequestId, request.requestId);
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
  assert.equal(context.renewDocument({requestId:requestId(2),id:original.id,revision:1,record: draft({ endDate: '2028-06-05' })}).ok,true);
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
    const { today, serverTime } = context.getBootstrap().data;
    assert.equal(today, expected);
    assert.equal(serverTime, Date.parse(instant));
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
  const second=save(context,2,draft({name:'อีกเอกสาร', documentNumber:'DOC-200'})).data.records[1];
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

test('document numbers are unique across series, including archived and previous terms', () => {
  const { context, writes } = environment();
  const first = save(context, 1, draft()).data.records[0];
  const second = save(context, 2, draft({ documentNumber: 'DOC-200' })).data.records[1];
  const writeCount = writes.length;
  const duplicate = 'DUPLICATE_DOCUMENT_NUMBER';
  assert.equal(save(context, 3, draft({ branch: 'นวนคร', documentNumber: ' doc-100 ' })).error.code, duplicate);
  assert.equal(save(context, 4, { ...second, documentNumber: 'DOC-100' }).error.code, duplicate);
  const renewal = { requestId: requestId(5), id: second.id, revision: second.revision, record: draft({ startDate: '2027-06-06', endDate: '2028-06-05' }) };
  assert.equal(context.renewDocument(renewal).error.code, duplicate);
  assert.equal(writes.length, writeCount);

  const renewed = context.renewDocument({ ...renewal, id: first.id, revision: first.revision }).data.records.find(record => record.id !== second.id);
  assert.equal(renewed.documentNumber, first.documentNumber);
  const changed = save(context, 6, { ...renewed, documentNumber: 'DOC-101' }).data.records.find(record => record.id === renewed.id);
  assert.equal(context.closeDocument({ requestId: requestId(7), id: changed.id, revision: changed.revision }).ok, true);
  assert.equal(save(context, 8, draft()).error.code, duplicate);
  assert.equal(save(context, 9, draft({ documentNumber: 'DOC-101' })).error.code, duplicate);
  assert.equal(save(context, 10, draft({ documentNumber: '' })).ok, true);
  assert.equal(save(context, 11, draft({ documentNumber: '  ' })).ok, true);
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
      rows.Recipients.push(['person-1', 'ผู้รับ A', 'legacy-recipient-value', true, '', '', 'recipient-a@example.com']);
      rows.Recipients.push(['person-2', 'ผู้รับ B', '', false, '', '']);
    } });
    const original = save(context, 950, draft({ notify: true, recipientIds: ['person-1'] })).data.records[0];
    tables.Recipients[1][3] = false;
    const mutate = (n, changes) => operation === 'save'
      ? save(context, n, { ...original, ...changes })
      : context.renewDocument({ requestId: requestId(n), id: original.id, revision: original.revision, record: draft({ ...original, endDate: '2028-06-05', ...changes }) });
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
    const result=save(context,i+1,draft({name, documentNumber: ''}));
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
  const firstTarget = 'person-1@example.com';
  const secondTarget = 'person-2@example.com';
  const env = environment({
    ...options,
    properties: { ...options.properties },
    alter: tables => {
      tables.Recipients.push(['person-1', 'A', 'legacy-recipient-value-a', true, '', '', firstTarget], ['person-2', 'B', 'legacy-recipient-value-b', true, '', '', secondTarget]);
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
  return { ...env, firstTarget, secondTarget, create, run, rows, event, setTime: time => { instant = time; } };
}

test('a copied legacy database upgrades in place and its pre-upgrade snapshot remains readable offline', () => {
  const legacyWidths = { Documents: 19, NotificationJobs: 12, NotificationAttempts: 4, Recipients: 6 };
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
  assert.deepEqual(restoredCounts, [1, 2, 1, 2]);

  assert.equal(upgraded.context.getBootstrap().data.records[0].id, document.id);
  assert.deepEqual(upgraded.writes.map(({ name, row, column }) => [name, row, column]), [
    ['Documents', 1, 20], ['Recipients', 1, 7], ['NotificationJobs', 1, 13],
    ['NotificationJobs', 2, 16], ['NotificationAttempts', 1, 5],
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
  assert.deepEqual(upgraded.tables.NotificationJobs.slice(1).map(row => row[15]), ['line', 'line']);
  assert.ok(upgraded.tables.Recipients.slice(1).every(row => row[6] === undefined || row[6] === ''));
  assert.equal(upgraded.context.getBootstrap().ok, true);
  assert.equal(upgraded.writes.length, 5);
  assert.equal(upgraded.triggers.length + restored.triggers.length, 0);
});

test('the current legacy notification-job schema migrates with an explicit LINE channel', () => {
  const { context, tables } = environment({
    alter: rows => {
      rows.NotificationJobs[0] = rows.NotificationJobs[0].slice(0, 15);
      rows.NotificationJobs.push(['legacy-job', 'doc-1', 1, 7, 'person-1', '2027-05-29', 'accepted', 'retry', 1, '', '', '', '', '', 1]);
    },
  });
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(tables.NotificationJobs[0][15], 'channel');
  assert.equal(tables.NotificationJobs[1][15], 'line');
  assert.equal(tables.NotificationJobs[1][6], 'accepted');
});

test('a notification table with a conflicting full-width header is rejected without migration writes', () => {
  const { context, tables, writes } = environment({
    alter: rows => {
      rows.NotificationJobs[0][15] = 'unexpected-channel';
      rows.NotificationJobs.push(['legacy-job', 'doc-1', 1, 7, 'person-1', '2027-05-29', 'accepted', 'retry', 1, '', '', '', '', '', 1, '']);
    },
  });
  const book = context.SpreadsheetApp.openById();
  context.ensureNotificationSchema_(book);
  assert.equal(tables.NotificationJobs[1][15], '');
  assert.deepEqual(writes, []);
  assert.throws(() => context.readTable_(book, 'NotificationJobs'), { safeCode: 'SCHEMA_INVALID' });
});

test('a legacy notification-job migration resumes after the header is added but channel backfill fails', () => {
  const { context, tables } = environment({
    alter: rows => {
      rows.NotificationJobs[0] = rows.NotificationJobs[0].slice(0, 15);
      rows.NotificationJobs.push(['legacy-job', 'doc-1', 1, 7, 'person-1', '2027-05-29', 'accepted', 'retry', 1, '', '', '', '', '', 1]);
    },
  });
  let failOnce = true;
  context.beforeWrite = (table, row) => {
    if (table === 'NotificationJobs' && row === 2 && failOnce) {
      failOnce = false;
      throw new Error('mock migration interruption');
    }
  };
  assert.equal(context.getBootstrap().ok, false);
  assert.equal(tables.NotificationJobs[0][15], 'channel');
  context.beforeWrite = undefined;
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(tables.NotificationJobs[1][15], 'line');
});

test('LINE and email notification histories have distinct logical job identities', () => {
  const { context } = environment();
  const document = { id: 'doc-1', scheduleRevision: 1, endDate: '2027-06-05' };
  const lineGroup = { document, recipientId: 'person-1', channel: 'line' };
  const emailGroup = { document, recipientId: 'person-1', channel: 'email' };
  const lineJob = context.notificationJobFor_(lineGroup, [], 7);
  const emailJob = context.notificationJobFor_(emailGroup, [lineJob], 7);
  assert.notEqual(emailJob.id, lineJob.id);
  assert.equal(emailJob.channel, 'email');
  assert.equal(context.notificationJobFor_(emailGroup, [lineJob, emailJob], 7).id, emailJob.id);
});

test('accepted or uncertain legacy LINE jobs block retrospective email delivery', () => {
  for (const status of ['accepted', 'sending']) {
    const { context, tables, create, run, rows, mailCalls } = reminders();
    const document = create();
    tables.NotificationJobs.push([
      'legacy-line-' + status, document.id, 1, 7, 'person-1', '2027-05-29', status,
      'legacy-key', 1, '2027-05-29T01:00:00.000Z', status === 'accepted' ? '2027-05-29T01:00:00.000Z' : '',
      status === 'sending' ? 'LINE_RESULT_UNKNOWN' : '', '2027-05-29T01:00:00.000Z', 'legacy-hash', 1, 'line'
    ]);
    context.installNotificationTrigger_();
    const result = run();
    assert.equal(result.outcomes[status === 'accepted' ? 'already_accepted' : 'needs_review'], 1);
    assert.equal(mailCalls.length, 0);
    assert.equal(rows().find(job => job.id === 'legacy-line-' + status).status, status === 'accepted' ? 'accepted' : 'needs_review');
  }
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

test('history reads and sorts notification dates across ordinary and extended years', () => {
  const { context, create, run, rows } = reminders();
  const milestones = [0, 30, 3650000, Number.MAX_SAFE_INTEGER];
  const document = create({ reminderDays: milestones });
  context.installNotificationTrigger_();
  assert.equal(run('2027-06-05T01:10:00Z').outcomes.accepted, 1);
  const history = context.getDocumentHistory({ id: document.id });
  assert.equal(history.ok, true);
  assert.deepEqual(Array.from(history.data.notifications, job => job.milestoneDays), milestones);
  assert.deepEqual(Array.from(history.data.notifications, job => job.dueDate), [
    '2027-06-05', '2027-05-06', '-007966-01-24', rows().find(job => job.milestoneDays === Number.MAX_SAFE_INTEGER).dueDate,
  ]);
  assert.match(history.data.notifications.at(-1).dueDate, /^-\d{14}-\d{2}-\d{2}$/);
});

test('extended notification dates obey Gregorian leap years and document inputs still reject signed dates', () => {
  const { context, tables } = environment();
  const document = save(context, 1, draft()).data.records[0];
  const row = ['extended-job', document.id, 1, 30, 'person-1', '-008000-02-29', 'superseded'];
  tables.NotificationJobs.push(row);
  for (const dueDate of ['-008000-02-29', '+010000-02-29']) {
    row[5] = dueDate;
    assert.equal(context.getDocumentHistory({ id: document.id }).data.notifications[0].dueDate, dueDate);
  }
  for (const dueDate of ['-008100-02-29', '+010000-02-30', '-000000-01-01', '2027-02-29']) {
    row[5] = dueDate;
    assert.equal(context.getDocumentHistory({ id: document.id }).error.code, 'DATA_INVALID');
  }
  assert.equal(save(context, 2, draft({ startDate: '-008000-02-29' })).error.code, 'VALIDATION_FAILED');
  for (const day of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '30']) {
    assert.equal(save(context, 2, draft({ reminderDays: [day] })).error.code, 'VALIDATION_FAILED');
  }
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

test('existing document IDs survive edit, renewal, and archive without normalization or duplicate writes', () => {
  const { context, tables } = environment();
  save(context, 1, draft());
  save(context, 2, draft({ documentNumber: 'DOC-200' }));
  const id = ' OnFile-Doc-001 ';
  const archiveId = ` Legacy-${'A'.repeat(141)} `;
  for (const [index, legacyId] of [[1, id], [2, archiveId]]) {
    tables.Documents[index][0] = legacyId;
    tables.Documents[index][1] = legacyId;
    tables.AuditLog[index][1] = legacyId;
  }

  const before = context.getBootstrap().data.records.find(record => record.id === id);
  assert.equal(before?.revision, 1);
  assert.equal(context.getDocumentHistory({ id }).data.records[0].id, id);
  const edit = { requestId: requestId(3), record: { ...before, name: 'Updated legacy document' } };
  assert.equal(context.saveDocument(edit).data.records.find(record => record.id === id).revision, 2);
  assert.equal(context.saveDocument(edit).data.records.find(record => record.id === id).revision, 2);

  const renewal = { requestId: requestId(4), id, revision: 2, record: draft({ startDate: '2027-06-06', endDate: '2028-06-05' }) };
  assert.equal(context.renewDocument({ ...renewal, revision: 1 }).error.code, 'CONFLICT');
  assert.equal(context.renewDocument({ ...renewal, id: id.toLowerCase() }).error.code, 'NOT_FOUND');
  const renewed = context.renewDocument(renewal).data.records.find(record => record.id !== archiveId);
  assert.match(renewed.id, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  assert.equal(context.renewDocument(renewal).data.records.find(record => record.id !== archiveId).id, renewed.id);
  const history = context.getDocumentHistory({ id: renewed.id }).data;
  const previous = history.records.find(record => record.id === id);
  const successor = history.records.find(record => record.id === renewed.id);
  assert.equal(previous.lifecycle, 'renewed');
  assert.equal(previous.revision, 3);
  assert.equal(successor.previousId, id);
  assert.equal(successor.seriesId, previous.seriesId);
  assert.deepEqual(Array.from(history.audit, entry => entry.action).sort(), ['create', 'renew', 'update']);

  const close = { requestId: requestId(5), id: archiveId, revision: 1 };
  assert.equal(context.closeDocument(close).ok, true);
  assert.equal(context.closeDocument(close).ok, true);
  const archived = context.listArchivedDocuments({ search: '', offset: 0 }).data.records[0];
  assert.equal(archived.id, archiveId);
  assert.equal(context.getDocumentHistory({ id: archived.id }).data.records[0].revision, 2);
  assert.equal(tables.Documents.length, 4);
  assert.equal(tables.AuditLog.length, 6);
});

test('all document operations reject invalid IDs and writes still require a UUID request ID', () => {
  const { context, writes } = environment();
  for (const id of [null, '', '  ', 'a'.repeat(151)]) {
    const request = { requestId: requestId(1), id, revision: 1 };
    assert.equal(context.getDocumentHistory({ id }).error.code, 'VALIDATION_FAILED');
    assert.equal(context.closeDocument(request).error.code, 'VALIDATION_FAILED');
    assert.equal(context.renewDocument({ ...request, record: draft() }).error.code, 'VALIDATION_FAILED');
    assert.equal(context.saveDocument({ requestId: request.requestId, record: draft({ id, revision: 1 }) }).error.code, 'VALIDATION_FAILED');
  }
  const request = { requestId: 'old-format-id', id: 'Legacy-123', revision: 1 };
  assert.equal(context.closeDocument(request).error.code, 'VALIDATION_FAILED');
  assert.equal(context.renewDocument({ ...request, record: draft() }).error.code, 'VALIDATION_FAILED');
  assert.equal(context.saveDocument({ requestId: request.requestId, record: draft({ id: request.id, revision: 1 }) }).error.code, 'VALIDATION_FAILED');
  assert.equal(writes.length, 0);
});

test('only the spreadsheet owner can install or run the current registered daily trigger', () => {
  const { context, run, triggers, reads } = reminders();
  assert.equal(context.installNotificationTrigger_().reused, false);
  const other = context.ScriptApp.newTrigger('anotherHandler').timeBased().create();
  context.ScriptApp.newTrigger('runNotificationTrigger_').timeBased().create();
  assert.equal(context.installNotificationTrigger_().reused, true);
  assert.deepEqual(triggers.map(trigger => trigger.uid), ['trigger-1', other.uid]);
  assert.equal(triggers[0].minutes, 5);
  const count = reads();
  for (const event of [undefined, {}, { triggerUid: 'trigger-2' }]) {
    assert.throws(() => context.runNotificationTrigger_(event), { safeCode: 'TRIGGER_NOT_REGISTERED' });
  }
  assert.equal(reads(), count);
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

test('trigger installation verifies the owner MailApp authorization without requiring a mail quota', () => {
  const unauthorized = reminders();
  unauthorized.context.MailApp.getRemainingDailyQuota = () => { throw new Error('authorization required'); };
  assert.throws(() => unauthorized.context.installNotificationTrigger_(), { safeCode: 'MAIL_CONFIG_REQUIRED' });
  assert.equal(unauthorized.triggers.length, 0);

  const noQuota = reminders({ mailQuota: 0 });
  assert.equal(noQuota.context.installNotificationTrigger_().reused, false);
  assert.equal(noQuota.triggers.length, 1);
});

test('Bangkok calendar milestones send one email each in the morning, including zero days', () => {
  const { context, create, run, rows, mailCalls } = reminders();
  context.installNotificationTrigger_();
  create({ reminderDays: [30, 7, 0] });
  assert.equal(run('2027-05-05T01:59:59Z').outcomes.accepted, undefined);
  assert.equal(run('2027-05-05T16:59:59Z').checkDate, '2027-05-05');
  assert.equal(run('2027-05-05T17:00:00Z').checkDate, '2027-05-06');
  assert.equal(run('2027-05-06T00:59:59Z').status, 'outside_window');
  assert.equal(run('2027-05-06T01:00:00Z').outcomes.accepted, 1);
  assert.equal(run('2027-05-06T02:00:00Z').status, 'outside_window');
  assert.equal(run('2027-05-06T01:05:00Z').outcomes.accepted, undefined);
  run('2027-05-29T01:00:00Z');
  run('2027-06-05T01:00:00Z');
  run('2027-06-06T01:00:00Z');
  assert.equal(mailCalls.length, 3);
  assert.deepEqual(rows().map(job => [job.milestoneDays, job.dueDate, job.status]), [[30, '2027-05-06', 'accepted'], [7, '2027-05-29', 'accepted'], [0, '2027-06-05', 'accepted']]);
  assert.match(mailCalls[2].body, /ครบกำหนดวันนี้/);
  assert.match(mailCalls[2].subject, /^DocDue: /);
});

test('isolated test package sends email only within the 10:00 Bangkok hour', async () => {
  const manifest = JSON.parse(await fs.readFile(new URL('../apps-script/build-result.json', import.meta.url), 'utf8'));
  const scriptSource = await fs.readFile(new URL(`../outputs/${manifest.session}/${manifest.testCode.path}`, import.meta.url), 'utf8');
  const { context, create, run, triggers, mailCalls, rows } = reminders({ scriptSource });
  assert.equal(context.installNotificationTrigger_().hour, 10);
  assert.equal(triggers[0].minutes, 5);
  assert.equal(context.getBootstrap().data.notificationHour, 10);
  create({ endDate: '2027-05-29', reminderDays: [0] });
  for (const instant of ['2027-05-29T01:30:00Z', '2027-05-29T02:59:59Z']) {
    assert.equal(run(instant).status, 'outside_window');
  }
  assert.equal(run('2027-05-29T03:00:00Z').outcomes.accepted, 1);
  assert.equal(run('2027-05-29T03:59:59Z').outcomes.accepted, undefined);
  assert.equal(run('2027-05-29T04:00:00Z').status, 'outside_window');
  assert.equal(mailCalls.length, 1);
  assert.equal(rows('NotificationAttempts').length, 1);
});

test('overdue email checks choose the latest configured milestone per recipient before looking at job status', () => {
  const { context, tables, create, run, rows, mailCalls } = reminders({
    alter: tables => { tables.Documents[0].splice(19); tables.NotificationJobs[0].splice(12); tables.NotificationAttempts[0].splice(4); },
  });
  const doc = create({ recipientIds: ['person-1', 'person-2'] });
  tables.Documents[1][19] = ''; // Legacy blank document schedule revision.
  tables.NotificationJobs.push(['old-job', doc.id, 1, 7, 'person-1', '2027-05-29', 'accepted', '', 1, '', '2027-05-29T01:00:00Z', '']);
  context.installNotificationTrigger_();
  run('2027-06-08T01:00:00Z');
  assert.equal(mailCalls.length, 1);
  assert.match(mailCalls[0].body, /เกินกำหนด 3 วัน/);
  assert.equal(rows().find(job => job.id === 'old-job').acceptedAt, '2027-05-29T01:00:00Z');
  assert.deepEqual(rows().filter(job => job.status === 'superseded').map(job => job.milestoneDays), [30, 30]);
  assert.ok(rows().every(job => job.scheduleRevision === 1));
});

test('editing an expired contract to undated preserves accepted mail and cancels pending mail', () => {
  const { context, tables, create, run, rows, mailCalls } = reminders();
  const doc = create({ endDate: '2027-06-05' });
  context.installNotificationTrigger_();
  run('2027-06-01T01:00:00Z');
  const accepted = rows().find(job => job.status === 'accepted');
  assert.ok(accepted);
  const header = tables.NotificationJobs[0];
  tables.NotificationJobs.push(header.map(key => ({ ...accepted, id: 'pending-undated', milestoneDays: 0, dueDate: '2027-06-05', status: 'pending', acceptedAt: '', attemptCount: 0, keyAttemptCount: 0 })[key] ?? ''));
  const result = context.saveDocument({ requestId: requestId(77), record: draft({ id: doc.id, revision: doc.revision, expiryMode: 'undated', startDate: '', notify: true }) });
  assert.equal(result.ok, true);
  assert.equal(result.data.records[0].expiryMode, 'undated');
  assert.equal(result.data.records[0].startDate, '');
  assert.equal(result.data.records[0].endDate, '');
  assert.equal(result.data.records[0].notify, false);
  const audit = tables.AuditLog.find(row => row[0] === requestId(77));
  assert.equal(JSON.parse(audit[3]).endDate, '2027-06-05');
  assert.equal(rows().find(job => job.id === 'pending-undated').status, 'cancelled');
  assert.equal(rows().find(job => job.id === accepted.id).status, 'accepted');
  run('2027-06-07T01:00:00Z');
  assert.equal(mailCalls.length, 1);
  assert.equal(context.renewDocument({ requestId: requestId(78), id: doc.id, revision: result.data.records[0].revision, record: draft() }).error.code, 'VALIDATION_FAILED');
  const restored = context.saveDocument({ requestId: requestId(79), record: draft({ id: doc.id, revision: result.data.records[0].revision }) });
  assert.equal(restored.data.records[0].expiryMode, 'dated');
  assert.equal(tables.Documents[1][19], 3);
});

test('a slow or interrupted email cannot be claimed again while the original lock is held', () => {
  const { context, event, create, run, rows, mailCalls } = reminders();
  create();
  context.installNotificationTrigger_();
  let flushed = false;
  context.SpreadsheetApp.flush = () => { if (rows('NotificationAttempts')[0]?.result === 'sending') flushed = true; };
  context.onMail = () => {
    const intent = rows().find(job => job.milestoneDays === 7);
    assert.equal(intent.status, 'sending');
    assert.equal(intent.attemptCount, 1);
    assert.equal(intent.retryStartedAt, '2027-05-29T01:15:00.000Z');
    assert.match(intent.requestHash, /^[a-f0-9]{64}$/);
    assert.ok(flushed);
    assert.equal(context.runNotificationTrigger_(event).outcomes.busy, 1);
    assert.throws(() => context.reviewNotificationJobs_(), { safeCode: 'BUSY' });
    assert.equal(context.getBootstrap().error.code, 'BUSY');
  };
  run();
  assert.equal(mailCalls.length, 1);
  assert.equal(rows('NotificationAttempts')[0].result, 'accepted');
});

test('a per-recipient write failure does not stop another email or expose private details', () => {
  const { context, create, run, rows, mailCalls, logs, secondTarget } = reminders();
  create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  context.beforeWrite = table => {
    if (table === 'NotificationAttempts') {
      context.beforeWrite = undefined;
      throw new Error(`private error: ${secondTarget}`);
    }
  };

  const report = run();
  assert.equal(report.status, 'partial_failure');
  assert.equal(report.outcomes.failed, 1);
  assert.equal(report.outcomes.accepted, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(report.failures)), { NOTIFICATION_FAILED: 1 });
  assert.deepEqual(mailCalls.map(call => call.to), [secondTarget]);
  assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'sending');
  assert.doesNotMatch(logs.at(-1), /private error|person-[12]|@example\.com/);
  assert.equal(run('2027-05-29T01:55:00Z').outcomes.needs_review, 1);
  assert.equal(mailCalls.length, 1);
});

test('a post-send write failure leaves an email pending review instead of sending it again', () => {
  const { context, create, run, rows, mailCalls, firstTarget, secondTarget } = reminders();
  create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  context.beforeWrite = table => {
    if (table === 'NotificationAttempts' && mailCalls.length === 1) {
      context.beforeWrite = undefined;
      throw new Error('could not persist the first mail response');
    }
  };

  assert.equal(run().status, 'partial_failure');
  assert.deepEqual(mailCalls.map(call => call.to), [firstTarget, secondTarget]);
  assert.equal(rows('NotificationAttempts')[0].result, 'sending');
  const next = run('2027-05-30T01:14:59Z');
  assert.equal(next.outcomes.needs_review, 1);
  assert.equal(next.outcomes.already_accepted, 1);
  assert.equal(mailCalls.length, 2);
});

test('a shared schema failure aborts the run before sending', () => {
  const { context, create, run, tables, mailCalls } = reminders();
  create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  tables.NotificationAttempts[0][0] = 'wrong-column';
  assert.throws(() => run(), { safeCode: 'SCHEMA_INVALID' });
  assert.equal(mailCalls.length, 0);
});

test('an interrupted email intent remains durable and requires review before any resend', () => {
  const { context, create, run, rows, mailCalls, logs, properties, setMailQuota } = reminders();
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
  const report = JSON.parse(logs.at(-1));
  assert.equal(report.status, 'failed');
  assert.equal(report.outcomes.failed, 1);
  assert.deepEqual(report.failures, { NOTIFICATION_FAILED: 1 });
  assert.doesNotMatch(logs.at(-1), /private error detail/);
  assert.equal(mailCalls.length, 0);
  const intent = rows().find(job => job.milestoneDays === 7);
  assert.equal(intent.status, 'sending');
  assert.equal(run('2027-05-29T01:55:00Z').outcomes.needs_review, 1);
  const [review] = context.reviewNotificationJobs_();
  properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = review.jobId;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'CONFIRMATION_REQUIRED' });
  properties.DOCDUE_NOTIFICATION_RETRY_CONFIRMATION = review.confirmation;
  setMailQuota(1);
  assert.equal(context.retryNotificationJobs_().status, 'accepted');
  assert.match(mailCalls[0].body, /เหลือ 7 วัน/);
  assert.equal(rows().find(job => job.milestoneDays === 7).attemptCount, 2);
});

test('one uncertain email does not prevent another recipient and never auto-resends', () => {
  const { context, create, run, rows, mailCalls, logs, secondTarget, setMailFailure } = reminders();
  create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  context.onMail = message => setMailFailure(message.to === secondTarget);
  run();
  assert.equal(run('2027-05-30T01:14:00Z').outcomes.needs_review, 1);
  run('2027-05-31T01:14:00Z');
  assert.deepEqual(mailCalls.map(call => call.to), ['person-1@example.com', secondTarget]);
  assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'accepted');
  assert.equal(rows().find(job => job.recipientId === 'person-2' && job.milestoneDays === 7).status, 'needs_review');
  for (const secret of [secondTarget, 'mock mail failure']) {
    assert.ok(!JSON.stringify([rows(), rows('NotificationAttempts'), logs]).includes(secret));
  }
});

test('manual email recovery requires a current confirmation and consumes it after sending', () => {
  const { context, create, run, rows, mailCalls, properties, setMailFailure } = reminders({ mailFailure: true });
  create();
  context.installNotificationTrigger_();
  assert.equal(run().outcomes.needs_review, 1);
  const [review] = context.reviewNotificationJobs_();
  properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = review.jobId;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'CONFIRMATION_REQUIRED' });
  properties.DOCDUE_NOTIFICATION_RETRY_CONFIRMATION = review.confirmation;
  setMailFailure(false);
  assert.equal(context.retryNotificationJobs_().status, 'accepted');
  assert.equal(mailCalls.length, 2);
  assert.equal(rows('NotificationAttempts').at(-1).result, 'accepted');
  properties.DOCDUE_NOTIFICATION_RETRY_CONFIRMATION = review.confirmation;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'NOT_RETRYABLE' });
});

test('mail quota and mail authorization failures wait for owner repair', () => {
  const quota = reminders({ mailQuota: 0 });
  quota.create();
  quota.context.installNotificationTrigger_();
  assert.equal(quota.run().outcomes.needs_fix, 1);
  assert.equal(quota.rows().find(job => job.milestoneDays === 7).lastError, 'MAIL_QUOTA_EXCEEDED');
  assert.equal(quota.mailCalls.length, 0);
  const [quotaReview] = quota.context.reviewNotificationJobs_();
  quota.properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = quotaReview.jobId;
  quota.setMailQuota(1);
  assert.equal(quota.context.retryNotificationJobs_().status, 'accepted');

  const permission = reminders();
  permission.create();
  permission.context.installNotificationTrigger_();
  permission.context.MailApp.getRemainingDailyQuota = () => { throw new Error('authorization required'); };
  assert.equal(permission.run().outcomes.needs_fix, 1);
  assert.equal(permission.rows().find(job => job.milestoneDays === 7).lastError, 'MAIL_CONFIG_REQUIRED');
  permission.context.MailApp.getRemainingDailyQuota = () => 1;
  const [permissionReview] = permission.context.reviewNotificationJobs_();
  permission.properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = permissionReview.jobId;
  assert.equal(permission.context.retryNotificationJobs_().status, 'accepted');
});

test('a title edit keeps accepted history, while an end-date edit creates a separate schedule revision', () => {
  const { context, create, run, rows, mailCalls } = reminders();
  const doc = create();
  context.installNotificationTrigger_();
  run();
  const renamed = save(context, 701, draft({ ...doc, name: 'ชื่อใหม่' })).data.records[0];
  run();
  assert.equal(mailCalls.length, 1);
  assert.equal(save(context, 702, draft({ ...renamed, endDate: '2027-06-04' })).ok, true);
  run('2027-05-30T01:15:00Z');
  assert.equal(mailCalls.length, 2);
  assert.deepEqual(rows().filter(job => job.status === 'accepted').map(job => job.scheduleRevision), [1, 2]);
});

test('disabling reminders, closing, or renewing retires the old pending jobs while holding the write lock', () => {
  for (const operation of ['disable', 'close', 'renew']) {
    const { context, create, run, rows, mailCalls, setMailQuota } = reminders({ mailQuota: 0 });
    const doc = create();
    context.installNotificationTrigger_();
    run();
    const changes = { ...doc, notify: false };
    const result = operation === 'close' ? context.closeDocument({ requestId: requestId(701), id: doc.id, revision: doc.revision }) :
      operation === 'renew' ? context.renewDocument({ requestId: requestId(701), id: doc.id, revision: doc.revision, record: draft({ ...changes, endDate: '2028-06-05' }) }) :
      save(context, 701, draft(changes));
    assert.equal(result.ok, true);
    assert.equal(rows().find(job => job.milestoneDays === 7).status, operation === 'renew' ? 'superseded' : 'cancelled');
    setMailQuota(10);
    run('2027-05-30T01:15:00Z');
    assert.equal(mailCalls.length, 0);
  }
});

test('removing and re-adding an unsent recipient or milestone reactivates only the current job', () => {
  for (const changed of ['recipient', 'milestone']) {
    const { context, create, run, rows, mailCalls, setMailQuota } = reminders({ mailQuota: 0 });
    const doc = create({ recipientIds: ['person-1', 'person-2'] });
    context.installNotificationTrigger_();
    run();
    const changedFields = changed === 'recipient' ? { recipientIds: ['person-2'] } : { reminderDays: [30] };
    const next = save(context, 702, draft({ ...doc, ...changedFields })).data.records[0];
    assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'cancelled');
    assert.equal(rows().find(job => job.recipientId === 'person-2' && job.milestoneDays === 7).status, changed === 'recipient' ? 'needs_fix' : 'cancelled');
    assert.equal(save(context, 703, draft({ ...doc, revision: next.revision })).ok, true);
    setMailQuota(10);
    run('2027-05-30T01:15:00Z');
    assert.equal(mailCalls.length, changed === 'recipient' ? 1 : 2);
    assert.ok(rows().every(job => job.scheduleRevision === 1));
  }
});

test('disabling or changing a recipient cannot redirect an unresolved email or disturb accepted jobs', () => {
  for (const change of ['disable', 'remap']) {
    const { context, create, run, rows, mailCalls, firstTarget, setMailFailure } = reminders();
    create({ recipientIds: ['person-1', 'person-2'] });
    context.installNotificationTrigger_();
    context.onMail = message => setMailFailure(message.to === firstTarget);
    run();
    const person = context.getBootstrap().data.recipientSettings[0];
    const edited = context.saveRecipient({ requestId: requestId(701), id: person.id, version: person.version, name: person.name,
      active: change === 'remap', emailAction: change === 'remap' ? 'set' : 'keep', ...(change === 'remap' ? { email: 'replacement@example.com' } : {}) });
    assert.equal(edited.ok, true);
    assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'cancelled');
    run('2027-05-30T01:14:59Z');
    if (change === 'disable') {
      const settings = edited.data.recipientSettings[0];
      assert.equal(context.saveRecipient({ requestId: requestId(702), id: settings.id, version: settings.version, name: settings.name, active: true, emailAction: 'keep' }).ok, true);
      run('2027-05-31T01:15:00Z');
    }
    assert.equal(mailCalls.length, 2);
    assert.equal(rows().find(job => job.recipientId === 'person-1' && job.milestoneDays === 7).status, 'needs_review');
    assert.equal(rows().find(job => job.recipientId === 'person-2' && job.milestoneDays === 7).status, 'accepted');
  }
});

test('a durable accepted attempt repairs the job after interrupted finalization', () => {
  const { context, create, run, rows, mailCalls, properties } = reminders();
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
  assert.equal(mailCalls.length, 1);
});

test('when an email result cannot be stored, the durable intent blocks a fresh send', () => {
  const { context, create, run, rows, mailCalls, properties } = reminders();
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
  assert.equal(run('2027-05-29T01:59:00Z').outcomes.needs_review, 1);
  assert.equal(run('2027-05-30T01:15:00Z').outcomes.needs_review, 1);
  properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = rows().find(job => job.status === 'needs_review').id;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'CONFIRMATION_REQUIRED' });
  assert.equal(mailCalls.length, 1);
});

test('an old daily trigger is replaced once and an existing database gains a queue', () => {
  const env = reminders();
  const legacy = env.context.ScriptApp.newTrigger('runNotificationTrigger_').timeBased().atHour(8).everyDays(1).create();
  env.properties.DOCDUE_NOTIFICATION_TRIGGER_UID = legacy.uid;
  assert.equal(env.tables.NotificationRunQueue, undefined);
  const installed = env.context.installNotificationTrigger_();
  assert.notEqual(installed.triggerUid, legacy.uid);
  assert.equal(env.triggers.length, 1);
  assert.equal(env.triggers[0].minutes, 5);
  assert.equal(env.context.installNotificationTrigger_().triggerUid, installed.triggerUid);
  assert.deepEqual(env.tables.NotificationRunQueue[0], Array.from(env.context.DOCDUE_NOTIFICATION_QUEUE_COLUMNS_));
  assert.throws(() => env.run(), { safeCode: 'TRIGGER_NOT_REGISTERED' });
});

test('initial contention preserves the morning run and the queue continues later the same day', () => {
  const { context, create, run, mailCalls, setLocked, tables } = reminders();
  create();
  context.installNotificationTrigger_();
  setLocked(true);
  assert.equal(run('2027-05-29T01:55:00Z').outcomes.busy, 1);
  assert.equal(tables.NotificationRunQueue.length, 1);
  setLocked(false);
  assert.equal(run('2027-05-29T02:05:00Z').outcomes.accepted, 1);
  assert.equal(run('2027-05-29T02:10:00Z').status, 'outside_window');
  assert.equal(mailCalls.length, 1);
});

test('contested or time-limited queue rows stay pending while other recipients continue', () => {
  const { context, create, run, mailCalls, tables, firstTarget, secondTarget } = reminders();
  const doc = create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  const getLock = context.LockService.getScriptLock;
  let calls = 0;
  context.LockService.getScriptLock = () => ++calls === 2 ? { tryLock: () => false } : getLock();
  const first = run();
  assert.equal(first.outcomes.busy, 1);
  assert.equal(first.outcomes.accepted, 1);
  assert.deepEqual(mailCalls.map(call => call.to), [secondTarget]);
  assert.equal(tables.NotificationRunQueue[1][5], 'pending');
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 0;
  assert.equal(run('2027-05-29T02:00:00Z').outcomes.deferred, 1);
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 300000;
  const extra = save(context, 705, draft({ documentNumber: 'NEW', notify: true, recipientIds: ['person-2'] }));
  assert.equal(extra.ok, true);
  assert.equal(run('2027-05-29T02:05:00Z').outcomes.accepted, 1);
  assert.deepEqual(mailCalls.map(call => call.to), [secondTarget, firstTarget]);
  assert.equal(tables.NotificationRunQueue.every((row, index) => !index || row[1] === doc.id), true);
});

test('deferred rows are revalidated and old queues do not send after midnight', () => {
  const { context, create, run, mailCalls, tables } = reminders();
  const doc = create();
  context.installNotificationTrigger_();
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 0;
  assert.equal(run().outcomes.deferred, 1);
  assert.equal(context.closeDocument({ requestId: requestId(701), id: doc.id, revision: doc.revision }).ok, true);
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 300000;
  assert.equal(run('2027-05-29T02:05:00Z').outcomes.ineligible, 1);
  assert.equal(mailCalls.length, 0);
  assert.equal(run('2027-05-29T17:00:00Z').status, 'outside_window');
  assert.equal(run('2027-05-30T01:00:00Z').outcomes.accepted, undefined);
  assert.equal(tables.NotificationRunQueue.length, 1);
});

test('a failed queue checkpoint reuses the accepted attempt instead of sending again', () => {
  const { context, create, run, mailCalls } = reminders();
  create();
  context.installNotificationTrigger_();
  context.beforeWrite = name => {
    if (name === 'NotificationRunQueue' && mailCalls.length === 1) {
      context.beforeWrite = undefined;
      throw new Error('queue checkpoint interrupted');
    }
  };
  assert.throws(() => run(), { safeCode: 'NOTIFICATION_FAILED' });
  assert.equal(run('2027-05-29T02:05:00Z').outcomes.already_accepted, 1);
  assert.equal(mailCalls.length, 1);
});

test('the owner can reconcile a sending job before the next scheduled run', () => {
  const { context, create, run, mailCalls, properties, setMailQuota } = reminders();
  create();
  context.installNotificationTrigger_();
  context.beforeWrite = name => {
    if (name === 'NotificationAttempts') {
      context.beforeWrite = undefined;
      throw new Error('interrupted attempt');
    }
  };
  assert.throws(() => run(), { safeCode: 'NOTIFICATION_FAILED' });
  const [job] = context.reviewNotificationJobs_();
  assert.equal(job.status, 'needs_review');
  assert.match(job.confirmation, /^[a-f0-9]{64}$/);
  properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = job.jobId;
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'CONFIRMATION_REQUIRED' });
  properties.DOCDUE_NOTIFICATION_RETRY_CONFIRMATION = job.confirmation;
  setMailQuota(0);
  assert.throws(() => context.retryNotificationJobs_(), { safeCode: 'MAIL_QUOTA_EXCEEDED' });
  assert.equal(context.reviewNotificationJobs_()[0].status, 'needs_review');
  setMailQuota(1);
  assert.equal(context.retryNotificationJobs_().status, 'accepted');
  assert.equal(properties.DOCDUE_NOTIFICATION_RETRY_CONFIRMATION, undefined);
  assert.equal(context.reviewNotificationJobs_().length, 0);
  assert.equal(mailCalls.length, 1);
});

test('a quarantined document does not stop unrelated writes, history, or reminders', () => {
  const { context, create, run, tables, mailCalls, secondTarget } = reminders();
  const first = create();
  const second = save(context, 701, draft({ documentNumber: 'OTHER', notify: true, recipientIds: ['person-2'] })).data.records.find(row => row.id !== first.id);
  context.installNotificationTrigger_();
  context.beforeWrite = name => {
    if (name === 'Documents') {
      context.beforeWrite = undefined;
      throw new Error('interrupted update');
    }
  };
  assert.equal(save(context, 702, { ...first, name: 'requested update' }).error.code, 'WRITE_FAILED');
  tables.Documents[1][3] = 'edited directly';
  assert.equal(context.getDocumentHistory({ id: second.id }).ok, true);
  assert.equal(save(context, 703, { ...second, name: 'unrelated update' }).ok, true);
  assert.equal(run().outcomes.accepted, 1);
  assert.deepEqual(mailCalls.map(call => call.to), [secondTarget]);
  assert.equal(tables.Documents[1][3], 'edited directly');
});

test('renewal preflights both terms before changing the original conflicting series', () => {
  const { context, tables } = environment();
  const original = save(context, 1, draft()).data.records[0];
  const originalRow = tables.Documents[1].slice();
  context.beforeWrite = name => {
    if (name === 'Documents') {
      context.beforeWrite = undefined;
      throw new Error('interrupted renewal');
    }
  };
  const request = { requestId: requestId(2), id: original.id, revision: original.revision, record: draft({ endDate: '2028-06-05' }) };
  assert.equal(context.renewDocument(request).error.code, 'WRITE_FAILED');
  const next = JSON.parse(tables.AuditLog[2][4]).changes.find(change => change.after.id !== original.id).after;
  const nextRow = tables.Documents[0].map(key => next[key]);
  nextRow[3] = 'conflicting successor';
  tables.Documents.push(nextRow);
  assert.equal(context.getBootstrap().ok, true);
  assert.deepEqual(tables.Documents[1], originalRow);
  assert.equal(tables.AuditLog[2][2], 'conflict:renew');
  assert.equal(context.renewDocument(request).error.code, 'DOCUMENT_RECOVERY_CONFLICT');
  tables.Documents.pop();
  context.PropertiesService.getScriptProperties().setProperty('DOCDUE_DOCUMENT_RECOVERY_REQUEST_ID', requestId(2));
  assert.equal(context.retryDocumentConflict_().action, 'renew');
  assert.equal(context.renewDocument(request).data.records[0].id, next.id);
  assert.equal(tables.Documents.length, 3);
});

test('a time-limited run defers remaining recipients without sending', () => {
  const { context, create, run, mailCalls } = reminders();
  create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 0;
  assert.equal(run().outcomes.deferred, 2);
  assert.equal(mailCalls.length, 0);
});

test('manual recovery refuses a duplicate logical identity even when the selected row ID is unique', () => {
  const { context, tables, create, run, rows, mailCalls, properties } = reminders({ mailQuota: 0 });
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
  assert.equal(mailCalls.length, 0);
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
      assert.equal(recovered.ok, true);
      assert.equal(tables.Documents[1][3], 'manual edit');
      assert.equal(tables.AuditLog[2][2], 'conflict:update');
      assert.equal(context.getDocumentHistory({ id: record.id }).ok, true);
      assert.equal(save(context, 2, { ...record, name: 'updated once' }).error.code, 'DOCUMENT_RECOVERY_CONFLICT');
      assert.equal(save(context, 3, { ...record, name: 'new edit' }).error.code, 'DOCUMENT_RECOVERY_CONFLICT');
      assert.equal(context.closeDocument({ requestId: requestId(4), id: record.id, revision: record.revision }).error.code, 'DOCUMENT_RECOVERY_CONFLICT');
      assert.equal(context.renewDocument({ requestId: requestId(5), id: record.id, revision: record.revision, record: draft() }).error.code, 'DOCUMENT_RECOVERY_CONFLICT');
      assert.equal(context.reviewDocumentConflicts_()[0].requestId, requestId(2));
      const props = context.PropertiesService.getScriptProperties();
      props.setProperty('DOCDUE_DOCUMENT_RECOVERY_REQUEST_ID', requestId(2));
      assert.throws(() => context.retryDocumentConflict_(), { safeCode: 'DOCUMENT_RECOVERY_CONFLICT' });
      tables.Documents[1][3] = record.name;
      assert.equal(context.retryDocumentConflict_().action, 'update');
      assert.equal(context.getBootstrap().data.records[0].revision, 2);
      assert.equal(save(context, 2, { ...record, name: 'updated once' }).data.records[0].revision, 2);
    } else {
      assert.equal(recovered.data.records[0].name,'updated once');
      assert.equal(recovered.data.records[0].revision,2);
      assert.equal(save(context,2,{...record,name:'updated once'}).data.records[0].revision,2);
    }
  }
});

test('renewal checks physical capacity before journaling and can use the final row', () => {
  for (const fullTable of ['Documents', 'AuditLog', null]) {
    const { context, tables, writes } = environment();
    const original = save(context, 1, draft()).data.records[0];
    const request = { requestId: requestId(2), id: original.id, revision: 1, record: draft({ endDate: '2028-06-05' }) };
    for (const name of ['Documents', 'AuditLog']) {
      const count = name === fullTable ? 10000 : 9999;
      while (tables[name].length <= count) {
        const row = [...tables[name][1]];
        row[0] = 'archive-' + tables[name].length;
        if (name === 'Documents') row[11] = 'renewed';
        tables[name].push(row);
      }
    }
    const capacity = context.verifySetup_().renewalCapacity;
    for (const name of ['Documents', 'AuditLog']) {
      assert.equal(capacity[name].used, tables[name].length - 1);
      assert.equal(capacity[name].limit, 10000);
    }
    const before = writes.length;
    const result = context.renewDocument(request);
    if (fullTable) {
      assert.equal(result.error.code, 'DATA_LIMIT');
      assert.equal(result.error.table, fullTable);
      assert.equal(writes.length, before);
    } else {
      assert.equal(result.ok, true);
      assert.equal(tables.Documents.length, 10001);
      assert.equal(tables.AuditLog.length, 10001);
      assert.equal(context.renewDocument(request).ok, true);
    }
  }
});

test('create checks the physical last row with gaps and leaves reads and updates available', () => {
  const { context, tables, writes } = environment();
  const original = save(context, 1, draft()).data.records[0];
  const finalRow = tables.Documents.pop();
  const emptyRow = finalRow.map(() => '');
  while (tables.Documents.length < 9999) tables.Documents.push(emptyRow);
  tables.Documents.push(finalRow);
  assert.equal(save(context, 2, draft({ name: 'Last slot', documentNumber: 'DOC-200' })).ok, true);
  assert.equal(tables.Documents.length, 10001);
  const writeCount = writes.length;
  const blocked = save(context, 3, draft({ documentNumber: 'DOC-300' }));
  assert.equal(blocked.error.code, 'DATA_LIMIT');
  assert.equal(blocked.error.table, 'Documents');
  assert.equal(writes.length, writeCount);
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(save(context, 4, { ...original, name: 'Updated' }).ok, true);
});

test('a pending create waits at capacity and commits once when space returns', () => {
  const { context, tables } = environment();
  save(context, 1, draft());
  const pendingDraft = draft({ name: 'Pending', documentNumber: 'DOC-200' });
  context.beforeWrite = name => { if (name === 'Documents') throw new Error('Interrupted'); };
  assert.equal(save(context, 2, pendingDraft).ok, false);
  context.beforeWrite = undefined;
  const finalRow = tables.Documents.pop();
  const emptyRow = finalRow.map(() => '');
  while (tables.Documents.length < 10000) tables.Documents.push(emptyRow);
  tables.Documents.push(finalRow);
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(tables.AuditLog[2][2], 'pending:create');
  const current = context.getBootstrap().data.records[0];
  assert.equal(save(context, 3, { ...current, documentNumber: 'DOC-200' }).error.code, 'DUPLICATE_DOCUMENT_NUMBER');
  const replay = save(context, 2, pendingDraft);
  assert.equal(replay.error.pending, true);
  assert.equal(replay.error.table, 'Documents');
  tables.Documents.splice(1, 1);
  assert.equal(context.getBootstrap().data.records.length, 2);
  assert.equal(save(context, 2, pendingDraft).data.records.length, 2);
  assert.equal(tables.AuditLog[2][2], 'create');
  assert.equal(tables.Documents.length, 10001);
});

test('archived documents are searchable and stably paginated after closing the latest term', () => {
  const { context, tables } = environment({ email: 'second@example.com' });
  const original = save(context, 1, draft()).data.records[0];
  const renewed = context.renewDocument({ requestId: requestId(2), id: original.id, revision: original.revision, record: draft({ endDate: '2028-06-05', name: 'Archive Example', detail: 'Searchable note', companyName: 'Unique Archival Company', documentNumber: 'ARC-120' }) }).data.records[0];
  assert.equal(context.closeDocument({ requestId: requestId(3), id: renewed.id, revision: renewed.revision }).data.records.length, 0);
  const archived = tables.Documents[2];
  for (let n = 1; n <= 50; n++) {
    const id = `archive-${String(n).padStart(2, '0')}`;
    tables.Documents.push([id, id, '', 'Older document', 'Searchable note', ...archived.slice(5, 7), '2027-05-01', ...archived.slice(8, 17), '', '', ...archived.slice(19)]);
  }
  assert.equal(context.listArchivedDocuments({ search: ' archive example ', offset: 0 }).data.records[0].id, renewed.id);
  assert.equal(context.listArchivedDocuments({ search: ' arc-120 ', offset: 0 }).data.records[0].id, renewed.id);
  assert.equal(context.listArchivedDocuments({ search: 'archival company', offset: 0 }).data.records[0].companyName, 'Unique Archival Company');
  assert.equal(context.listArchivedDocuments({ search: 'Older document', offset: 0 }).data.records[0].documentNumber, '');
  const first = context.listArchivedDocuments({ search: 'SEARCHABLE', offset: 0 }).data;
  const second = context.listArchivedDocuments({ search: 'SEARCHABLE', offset: first.nextOffset }).data;
  assert.equal(first.records.length, 50);
  assert.equal(first.records[0].id, renewed.id);
  assert.equal(second.records[0].id, 'archive-50');
  assert.equal(second.nextOffset, null);
  assert.equal(context.listArchivedDocuments({ search: '', offset: -1 }).error.code, 'VALIDATION_FAILED');
  assert.equal(context.getDocumentHistory({ id: renewed.id }).data.records.length, 2);
});


test('renewal requires a later end date, accepts overlap, and checks stale revisions first', () => {
  const { context, tables } = environment();
  const previous = save(context, 1, draft()).data.records[0];
  const renew = (endDate, revision = 1) => context.renewDocument({
    requestId: requestId(2), id: previous.id, revision, record: draft({ endDate }),
  });
  for (const endDate of [previous.endDate, '2027-01-01']) {
    assert.equal(renew(endDate).error.code, 'VALIDATION_FAILED');
    assert.equal(tables.Documents.length, 2);
    assert.equal(tables.AuditLog.length, 2);
  }
  assert.equal(renew(previous.endDate, 2).error.code, 'CONFLICT');
  assert.equal(renew('2027-06-06').ok, true);
});

test('a malformed schedule is reported without blocking a healthy daily reminder', () => {
  const { context, create, run, tables, mailCalls, logs } = reminders();
  create();
  save(context, 900, draft({ documentNumber: 'OTHER', notify: true, recipientIds: ['person-1'] }));
  tables.Documents[2][7] = 'invalid';
  context.installNotificationTrigger_();
  assert.equal(run().invalidDocuments, 1);
  assert.ok(logs.some(line => line.includes(tables.Documents[2][0]) && line.includes('2027-05-29')));
  run();
  assert.equal(mailCalls.length, 1);
});

test('reminder processing reuses document conflict reads only inside each lock', () => {
  for (const count of [1, 10, 100]) {
    const { context, create, run, mailCalls } = reminders({ alter: tables => {
      for (let id = 3; id <= count; id++) tables.Recipients.push(['person-' + id, 'Recipient ' + id, '', true, '', '', 'person-' + id + '@example.com']);
    } });
    create({ recipientIds: Array.from({ length: count }, (_, i) => 'person-' + (i + 1)) });
    context.installNotificationTrigger_();
    const reads = {};
    const read = context.readTable_;
    context.readTable_ = (book, name) => {
      reads[name] = (reads[name] || 0) + 1;
      return read(book, name);
    };
    run();
    assert.equal(mailCalls.length, count);
    assert.equal(reads.AuditLog, 1 + count);
    if (count === 1) assert.ok(Object.values(reads).reduce((a, b) => a + b, 0) < 9);
  }
});

test('DocumentPayloadParts is auto-created when absent and round-trips oversized recipientIds', () => {
  const { context, tables } = environment({ alter: t => {
    delete t.DocumentPayloadParts;
    for (let i = 1; i <= 1500; i++) {
      t.Recipients.push([`recipient-long-identifier-${String(i).padStart(6, '0')}`, `ผู้รับ ${i}`, '', true, '', '', `r${i}@example.com`]);
    }
  } });
  const ids = Array.from({ length: 1500 }, (_, i) => `recipient-long-identifier-${String(i + 1).padStart(6, '0')}`);
  const saved = save(context, 950, draft({ notify: true, recipientIds: ids }));
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.ok(Array.isArray(tables.DocumentPayloadParts));
  assert.deepEqual(tables.DocumentPayloadParts[0], ['payloadKey', 'partIndex', 'data']);
  assert.ok(tables.DocumentPayloadParts.length > 1);
  assert.equal(saved.data.records[0].recipientIds.length, 1500);
});

test('inputDate_ rejects Buddhist Era years (>= 2400) while legacy rows remain readable', () => {
  const { context } = environment({ alter: t => {
    t.Documents.push(['legacy-be', 'legacy-be', '', 'สัญญาเดิม', 'รายละเอียดเดิม', 'branch-chon', '2569-01-01', '2570-01-01', false, '[]', '[]', 'active', 1, '2026-01-01T00:00:00Z', 'owner@example.com', '2026-01-01T00:00:00Z', 'owner@example.com', '', '', 1, '', '']);
  } });
  const loaded = context.getBootstrap();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.data.records.length, 1);
  const rejected = save(context, 951, draft({ startDate: '2569-05-01', endDate: '2570-05-01' }));
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.code, 'VALIDATION_FAILED');
  assert.match(rejected.error.message, /ปี ค\.ศ\./);
});

test('sendEmailTest allows retry acknowledgement when prior client timeout never reached AuditLog', () => {
  const { context, mailCalls } = environment({ alter: t => t.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', 'p1@example.com']) });
  const version = recipientVersion(context);
  const res = context.sendEmailTest({
    requestId: requestId(960),
    recipientId: 'person-1',
    recipientVersion: version,
    acknowledgeUncertainRequestId: requestId(959),
  });
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(mailCalls.length, 1);
  // Acknowledging an already accepted request is rejected to prevent duplicates.
  const dupAck = context.sendEmailTest({
    requestId: requestId(961),
    recipientId: 'person-1',
    recipientVersion: version,
    acknowledgeUncertainRequestId: requestId(960),
  });
  assert.equal(dupAck.ok, false);
  assert.equal(dupAck.error.code, 'VALIDATION_FAILED');
});

test('listUnreferencedAttachments_ reports orphan Drive files for owner without deleting them', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const secret = 'b'.repeat(64);
  const folderFiles = new Map([
    ['file-referenced', { id: 'file-referenced', name: 'keep.pdf', mimeType: 'application/pdf', size: '12', createdTime: '2026-12-01T00:00:00Z', parents: ['folder'], ownedByMe: true, shared: false, trashed: false, appProperties: { fingerprint: 'c'.repeat(64) } }],
    ['file-orphan', { id: 'file-orphan', name: 'old.pdf', mimeType: 'application/pdf', size: '24', createdTime: '2026-11-01T00:00:00Z', parents: ['folder'], ownedByMe: true, shared: false, trashed: false, appProperties: { fingerprint: 'd'.repeat(64) } }],
  ]);
  let deleted = 0;
  const { context } = environment({
    properties: { DOCDUE_ATTACHMENT_SERVICE_URL: 'https://script.google.com/macros/s/fixture/exec', DOCDUE_ATTACHMENT_SERVICE_SECRET: secret },
    alter: t => {
      t.Documents.push(['doc-keep', 'doc-keep', '', 'สัญญา', 'รายละเอียด', 'branch-chon', '2026-12-01', '2027-12-01', false, '[]', '[]', 'active', 1, '2026-12-01T00:00:00Z', 'owner@example.com', '2026-12-01T00:00:00Z', 'owner@example.com', '', '', 1, '', JSON.stringify({ fileId: 'file-referenced', name: 'keep.pdf', mimeType: 'application/pdf', size: 12 })]);
    },
  });
  const utilities = {
    ...context.Utilities,
    computeHmacSha256Signature: (body, key) => createHmac('sha256', key).update(body).digest(),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
  };
  context.Utilities = utilities;
  const serviceCtx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => ({ DOCDUE_ATTACHMENT_SERVICE_SECRET: secret, SPREADSHEET_ID: 'book', DOCDUE_ATTACHMENT_FOLDER_ID: 'folder' })[k] || null }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    SpreadsheetApp: { openById: () => ({ getOwner: () => ({ getEmail: () => 'owner@example.com' }), getEditors: () => [] }) },
    Drive: { Files: {
      get: id => id === 'folder' ? { mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false, trashed: false } : folderFiles.get(id),
      list: () => ({ files: [...folderFiles.values()] }),
      remove: () => { deleted++; },
    } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => ({ getContentText: () => text }) }) },
    Utilities: utilities,
    Date, Math, JSON, Number, String, Error,
  });
  vm.runInContext(serviceSource, serviceCtx);
  context.UrlFetchApp = { fetch: (_, init) => serviceCtx.doPost({ postData: { contents: init.payload } }) };
  const report = context.listUnreferencedAttachments_();
  assert.equal(report.totalFiles, 2);
  assert.equal(report.referencedCount, 1);
  assert.equal(report.unreferencedCount, 1);
  assert.equal(report.unreferenced[0].fileId, 'file-orphan');
  assert.equal(deleted, 0);
});
