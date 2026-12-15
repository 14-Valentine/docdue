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
  const clears = [];
  const mailCalls = [];
  const triggers = [];
  const logs = [];
  const scriptCacheStore = new Map();
  const context = {
    Session: { getActiveUser: () => ({ getEmail: () => email }), getEffectiveUser: () => ({ getEmail: () => effective }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => props[name], setProperty: (name, value) => { props[name] = value; }, getProperties: () => ({ ...props }), deleteProperty: name => { delete props[name]; } }) },
    CacheService: { getScriptCache: () => ({
      get: key => scriptCacheStore.has(key) ? scriptCacheStore.get(key) : null,
      put: (key, value) => { scriptCacheStore.set(key, String(value)); },
      remove: key => { scriptCacheStore.delete(key); },
      removeAll: keys => keys.forEach(key => scriptCacheStore.delete(key)),
    }) },
    Utilities: { formatDate: (date, timeZone, format) => format === 'HH' ? new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(date) : new Intl.DateTimeFormat('en-CA', { timeZone }).format(date), getUuid: () => `10000000-0000-4000-8000-${String(nextId++).padStart(12,'0')}`, DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'UTF-8' }, computeDigest: (algorithm, value) => Array.from(createHash(algorithm).update(value, 'utf8').digest()).map(byte => byte > 127 ? byte - 256 : byte) },
    LockService: { getScriptLock: () => ({ tryLock: () => { if (locked) return false; locked = true; return true; }, hasLock: () => locked, releaseLock: () => { locked = false; } }) },
    HtmlService: { createHtmlOutputFromFile: fileName => ({ fileName, setTitle() { return this; }, addMetaTag() { return this; } }), createHtmlOutput: html => ({ html, setTitle() { return this; } }) },
    ScriptApp: {
      EventType: { CLOCK: 'CLOCK' },
      getProjectTriggers: () => {
        const currentEmail = context.Session.getEffectiveUser().getEmail();
        return triggers.filter(trigger => !trigger.ownerEmail || trigger.ownerEmail === currentEmail);
      },
      deleteTrigger: trigger => {
        const index = triggers.indexOf(trigger);
        if (index !== -1) triggers.splice(index, 1);
      },
      newTrigger: handler => {
        const trigger = { getUniqueId: () => trigger.uid, getHandlerFunction: () => handler, getEventType: () => 'CLOCK' };
        return {
          timeBased() { return this; },
          atHour(hour) { trigger.hour = hour; return this; },
          everyDays(days) { trigger.days = days; return this; },
          everyMinutes(minutes) { trigger.minutes = minutes; return this; },
          inTimezone(timeZone) { trigger.timeZone = timeZone; return this; },
          create() { trigger.uid = `trigger-${nextTrigger++}`; trigger.ownerEmail = context.Session.getEffectiveUser().getEmail(); triggers.push(trigger); return trigger; },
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
      getLastRow: () => {
        const rows = tables[name];
        for (let index = rows.length; index > 0; index--) {
          if (Array.isArray(rows[index - 1]) && rows[index - 1].some(value => value !== '' && value !== null && value !== undefined)) return index;
        }
        return 0;
      },
      getMaxRows: () => 1000,
      getMaxColumns: () => 26,
      insertRowsAfter() {},
      getDataRange: () => {
        const rows = tables[name];
        let last = 0;
        for (let index = rows.length; index > 0; index--) {
          if (Array.isArray(rows[index - 1]) && rows[index - 1].some(value => value !== '' && value !== null && value !== undefined)) { last = index; break; }
        }
        if (!last) return { getValues: () => [] };
        let width = 0;
        for (let index = 0; index < last; index++) {
          const row = rows[index] || [];
          for (let col = row.length; col > 0; col--) {
            if (row[col - 1] !== '' && row[col - 1] !== null && row[col - 1] !== undefined) { width = Math.max(width, col); break; }
          }
        }
        return {
          getValues: () => rows.slice(0, last).map(row => Array.from({ length: width }, (_, index) => (row && row[index] !== undefined ? row[index] : ''))),
        };
      },
      getRange: (row, column, height, width) => ({
        getValues: () => tables[name].slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width)),
        clearContent() { clears.push({ name, row, height }); tables[name].splice(row - 1, height); },
        setValues(values) {
          writes.push({ name, row, column });
          context.beforeWrite?.(name, row);
          values.forEach((values, offset) => {
            const target = tables[name][row - 1 + offset] ||= Array(tables[name][0]?.length || width).fill('');
            values.forEach((value, index) => {
              target[column - 1 + index] = typeof value === 'string' && value.startsWith("'") ? value.slice(1) : value;
            });
          });
          context.afterWrite?.(name, row);
        },
      }),
    };
  }
  context.SpreadsheetApp = {
    flush() {},
    openById: () => book,
  };
  return { context, tables, writes, clears, mailCalls, triggers, logs, scriptCacheStore, reads: () => reads, setLocked: value => { locked = value; }, setMailQuota: value => { activeMailQuota = value; }, setMailFailure: value => { activeMailFailure = value; }, properties: props };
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
  assert.deepEqual(publicFunctions, ['doGet', 'getBootstrap', 'getSystemHealth', 'saveDocument', 'openDocumentAttachment', 'renewDocument', 'listArchivedDocuments', 'getDocumentHistory', 'closeDocument', 'saveRecipient', 'sendEmailTest']);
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
  let lastMediaRequest;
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
    getRange: (row, column, _height, width) => ({
      getValues: () => [entries[row - 1].slice(0, width)],
      setValues: values => values.forEach((vals, offset) => {
        const target = entries[row - 1 + offset] ||= [];
        vals.forEach((value, index) => { target[column - 1 + index] = value; });
      }),
      createTextFinder: id => ({ matchEntireCell: () => ({ findNext: () => {
        const index = entries.findIndex(entry => entry[0] === id);
        return index === -1 ? null : { getRow: () => index + 1 };
      } }) }),
    }),
    appendRow: row => entries.push(row),
  };
  const nonces = new Map();
  const service = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => ({
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret, SPREADSHEET_ID: 'book', DOCDUE_ATTACHMENT_FOLDER_ID: 'folder', DOCDUE_ATTACHMENT_LEDGER_ID: 'ledger',
    })[name] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    CacheService: { getScriptCache: () => ({
      get: key => nonces.has(key) ? nonces.get(key) : null,
      put: (key, value) => { nonces.set(key, String(value)); },
      remove: key => { nonces.delete(key); },
      removeAll: keys => keys.forEach(key => nonces.delete(key)),
    }) },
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
      update: (metadata, id) => {
        const file = files.get(id);
        if (!file) throw Error('missing');
        Object.assign(file, metadata);
        return { id, ...metadata };
      },
    } },
    ScriptApp: { getOAuthToken: () => 'fixture-oauth-token' },
    UrlFetchApp: { fetch: (url, options) => {
      const id = decodeURIComponent(url.split('/files/')[1].split('?')[0]);
      lastMediaRequest = { url, options };
      reads++;
      return { getResponseCode: () => 200, getContent: () => files.get(id).bytes };
    } },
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
  assert.match(lastMediaRequest.url, /\?alt=media$/);
  assert.equal(lastMediaRequest.options.headers.Authorization, 'Bearer fixture-oauth-token');
  const signedRead = lastEnvelope;
  assert.equal(JSON.parse(service.doPost({ postData: { contents: signedRead } }).getContentText()).code, 'ACCESS_DENIED');
  const staleRequest = JSON.parse(JSON.parse(signedRead).body);
  staleRequest.jti = '30000000-0000-4000-8000-000000000001';
  staleRequest.issuedAt = Date.now() - 61000;
  const staleBody = JSON.stringify(staleRequest);
  const staleEnvelope = JSON.stringify({ body: staleBody, mac: utilities.base64EncodeWebSafe(utilities.computeHmacSha256Signature(staleBody, secret)) });
  assert.equal(JSON.parse(service.doPost({ postData: { contents: staleEnvelope } }).getContentText()).code, 'ACCESS_DENIED');
  const unsigned = JSON.parse(signedRead);
  unsigned.mac = 'wrong';
  assert.equal(JSON.parse(service.doPost({ postData: { contents: JSON.stringify(unsigned) } }).getContentText()).code, 'ACCESS_DENIED');
  const stale = context.saveDocument({ ...request, requestId: requestId(2), record: draft({ id: doc.id, revision: 2 }) });
  assert.equal(stale.error.code, 'CONFLICT');
  assert.equal(creates, 2);
  const rolledBackFile = Array.from(files.values()).find(file => file.name === 'contract.pdf' && file.trashed);
  assert.ok(rolledBackFile);
  assert.equal(entries.some(entry => entry[0] === requestId(2) && entry[3] === ''), true);
  const removed = context.saveDocument({ requestId: requestId(3), record: draft({ id: doc.id, revision: 1 }), attachment: { action: 'remove' } });
  assert.equal(removed.data.record.attachment, null);
  assert.equal(Array.from(files.values()).filter(file => file.name && !file.trashed).length, 1);
  assert.equal(entries.length, 3);
  editors.length = 0;
  assert.equal(context.getBootstrap().error.code, 'ACCESS_DENIED');
  assert.equal(context.openDocumentAttachment({ id: doc.id }).error.code, 'ACCESS_DENIED');
  assert.equal(JSON.parse(service.doPost({ postData: { contents: signedRead } }).getContentText()).code, 'ACCESS_DENIED');
  assert.equal(reads, 1);
});
test('attachment-service manifest requests only least-privilege Drive scopes', async () => {
  const manifest = JSON.parse(await fs.readFile(new URL('../apps-script/attachment-service/appsscript.json', import.meta.url), 'utf8'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive.file'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.external_request'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/spreadsheets'));
  assert.ok(manifest.oauthScopes.includes('https://www.googleapis.com/auth/userinfo.email'));
  assert.ok(!manifest.oauthScopes.includes('https://www.googleapis.com/auth/drive'));
  assert.equal(manifest.dependencies.enabledAdvancedServices[0].userSymbol, 'Drive');
  assert.deepEqual(manifest.urlFetchWhitelist, ['https://www.googleapis.com/drive/v3/files/']);
  assert.equal(manifest.webapp.executeAs, 'USER_DEPLOYING');
  assert.equal(manifest.webapp.access, 'ANYONE_ANONYMOUS');
});
test('attachment-service reads media through Drive REST and rejects non-200 responses', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  assert.doesNotMatch(serviceSource, /DriveApp/);
  assert.match(serviceSource, /encodeURIComponent\(fileId\)/);
  const requests = [];
  let response = { getResponseCode: () => 500 };
  const service = {
    Drive: { Files: { get: () => ({
      id: 'file-1', name: 'contract.pdf', mimeType: 'application/pdf', size: '8', parents: ['folder'],
      ownedByMe: true, shared: false, trashed: false, appProperties: { fingerprint: 'a'.repeat(64) },
    }) } },
    ScriptApp: { getOAuthToken: () => 'fixture-oauth-token' },
    UrlFetchApp: { fetch: (url, options) => { requests.push({ url, options }); return response; } },
    Utilities: { base64Encode: bytes => Buffer.from(bytes).toString('base64') },
  };
  vm.runInNewContext(serviceSource, service);
  assert.throws(() => service.readAttachmentFile_('folder', 'file-1'), error => error.safeCode === 'ATTACHMENT_UNAVAILABLE');
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/file-1\?alt=media$/);
  assert.equal(requests[0].options.method, 'get');
  assert.equal(requests[0].options.muteHttpExceptions, true);
  assert.equal(requests[0].options.headers.Authorization, 'Bearer fixture-oauth-token');
  response = { getResponseCode: () => 200, getContent: () => Buffer.from('%PDF-1.') };
  assert.throws(() => service.readAttachmentFile_('folder', 'file-1'), error => error.safeCode === 'ATTACHMENT_UNAVAILABLE');
  assert.equal(requests.length, 2);
  response = { getResponseCode: () => 200, getContent: () => Buffer.from('%PDF-1.7') };
  assert.equal(service.readAttachmentFile_('folder', 'file-1').base64, Buffer.from('%PDF-1.7').toString('base64'));
  assert.equal(requests.length, 3);
});
test('attachment rollback trashes the uploaded file and removes its ledger row idempotently', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const fingerprint = 'c'.repeat(64);
  const ledgerRequestId = requestId(830);
  const entries = [['requestId', 'actor', 'fingerprint', 'fileId', 'createdAt'], [ledgerRequestId, 'second@example.com', fingerprint, 'file-1', new Date()]];
  let deletedRow = -1;
  let trashed = false;
  const ledgerSheet = {
    getLastRow: () => entries.length,
    getRange: (row, column, _height, width) => ({
      getValues: () => [entries[row - 1].slice(0, width)],
      setValues: values => values.forEach((vals, offset) => {
        const target = entries[row - 1 + offset] ||= [];
        vals.forEach((value, index) => { target[column - 1 + index] = value; });
      }),
      createTextFinder: id => ({ matchEntireCell: () => ({ findNext: () => {
        const index = entries.findIndex(entry => entry[0] === id);
        return index === -1 ? null : { getRow: () => index + 1 };
      } }) }),
    }),
    deleteRow: row => { deletedRow = row; entries.splice(row - 1, 1); },
  };
  const properties = {
    DOCDUE_ATTACHMENT_SERVICE_SECRET: 'ab'.repeat(32),
    SPREADSHEET_ID: 'book',
    DOCDUE_ATTACHMENT_FOLDER_ID: 'folder',
    DOCDUE_ATTACHMENT_LEDGER_ID: 'ledger',
  };
  const service = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => properties[name] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, openById: id => id === 'ledger' ? { getSheetByName: () => ledgerSheet } : { getOwner: () => ({ getEmail: () => 'owner@example.com' }) } },
    Drive: { Files: {
      get: id => id === 'ledger'
        ? { mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, shared: false, trashed: false }
        : { id, trashed: true },
      update: (metadata, id) => { trashed = Boolean(metadata.trashed); return { id, ...metadata }; },
    } },
    Date, JSON, String, Error,
  };
  vm.runInNewContext(serviceSource, service);
  const first = service.rollbackAttachment_(service.PropertiesService.getScriptProperties(), 'folder', { requestId: ledgerRequestId, actor: 'second@example.com', fingerprint });
  assert.equal(first.removed, true);
  assert.equal(first.fileId, 'file-1');
  assert.equal(trashed, true);
  assert.equal(deletedRow, -1);
  assert.equal(entries.length, 2);
  assert.equal(entries[1][0], ledgerRequestId);
  assert.equal(entries[1][3], '');
  const second = service.rollbackAttachment_(service.PropertiesService.getScriptProperties(), 'folder', { requestId: ledgerRequestId, actor: 'second@example.com', fingerprint });
  assert.equal(second.removed, false);
  assert.equal(entries.length, 2);
  assert.equal(entries[1][3], '');
});

test('attachment-service nonce claims are single-use and only skip enforcement when CacheService is absent', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const claimed = new Map();
  const service = {
    CacheService: { getScriptCache: () => ({
      get: key => claimed.has(key) ? claimed.get(key) : null,
      put: (key, value) => { claimed.set(key, value); },
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  };
  vm.runInNewContext(serviceSource, service);
  assert.equal(service.claimAttachmentNonce_('30000000-0000-4000-8000-000000000000'), true);
  assert.equal(service.claimAttachmentNonce_('30000000-0000-4000-8000-000000000000'), false);
  const withoutCache = {};
  vm.runInNewContext(serviceSource, withoutCache);
  assert.equal(withoutCache.claimAttachmentNonce_('30000000-0000-4000-8000-000000000000'), true);
  for (const CacheService of [
    { getScriptCache: () => { throw new Error('cache unavailable'); } },
    { getScriptCache: () => null },
    null,
  ]) {
    const failing = { CacheService };
    vm.runInNewContext(serviceSource, failing);
    assert.throws(() => failing.claimAttachmentNonce_('30000000-0000-4000-8000-000000000000'), error => error.safeCode === 'ATTACHMENT_UNAVAILABLE');
  }
});

test('attachment nonce claims serialize interleaved doPost replays so only the first claim succeeds', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const secret = '9a'.repeat(32);
  const jti = '30000000-0000-4000-8000-0000000000aa';
  const key = 'DOCDUE_ATTACHMENT_NONCE_' + jti;
  const body = JSON.stringify({ operation: 'list', actor: 'owner@example.com', issuedAt: Date.now(), jti });
  const envelope = JSON.stringify({ body, mac: Buffer.from(createHmac('sha256', secret).update(body).digest()).toString('base64url') });

  // Baseline: the old unlocked check-and-set lets a replay that reads between
  // get and put observe an empty cache, so both concurrent claims succeed.
  const unlockedStore = new Map();
  let unlockedStarted = false;
  let unlockedReplay = null;
  const unlockedClaim = () => {
    if (unlockedStore.get(key)) return false;
    if (!unlockedStarted) { unlockedStarted = true; unlockedReplay = unlockedClaim(); }
    unlockedStore.set(key, '1');
    return true;
  };
  assert.equal(unlockedClaim(), true);
  assert.equal(unlockedReplay, true);
  assert.equal(unlockedStore.get(key), '1');

  // Fixed service: a replay arriving between get and put waits for the first
  // claim to release the lock, then sees the nonce and is denied.
  const nonces = new Map();
  let lockHeld = false;
  let queuedReplay = null;
  let firstRead = true;
  let replayResponse = null;
  const service = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => ({
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret, SPREADSHEET_ID: 'book', DOCDUE_ATTACHMENT_FOLDER_ID: 'folder',
    })[name] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    CacheService: { getScriptCache: () => ({
      get: name => {
        if (name === key && firstRead) {
          firstRead = false;
          queuedReplay = () => { replayResponse = service.doPost({ postData: { contents: envelope } }); };
        }
        return nonces.has(name) ? nonces.get(name) : null;
      },
      put: (name, value) => { nonces.set(name, String(value)); },
    }) },
    Utilities: {
      computeHmacSha256Signature: (value, keyValue) => createHmac('sha256', keyValue).update(value).digest(),
      base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
    },
    LockService: { getScriptLock: () => ({
      tryLock: () => { if (lockHeld) return false; lockHeld = true; return true; },
      releaseLock: () => {
        lockHeld = false;
        if (queuedReplay) { const run = queuedReplay; queuedReplay = null; run(); }
      },
    }) },
    SpreadsheetApp: { openById: () => ({ getOwner: () => ({ getEmail: () => 'owner@example.com' }) }) },
    Drive: { Files: {
      get: id => {
        if (id === 'folder') return { mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false };
        throw Error('missing');
      },
      list: () => ({ files: [] }),
    } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => ({ getContentText: () => text }) }) },
    Date, JSON, String, Number, Error,
  };
  vm.runInNewContext(serviceSource, service);
  const first = JSON.parse(service.doPost({ postData: { contents: envelope } }).getContentText());
  assert.equal(first.ok, true);
  assert.ok(replayResponse);
  assert.equal(JSON.parse(replayResponse.getContentText()).code, 'ACCESS_DENIED');
  assert.equal(nonces.size, 1);
  assert.equal(nonces.get(key), '1');
});

test('setupAttachmentStorage_ creates the private folder and ledger once and fails closed for non-owners', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const properties = { SPREADSHEET_ID: 'book' };
  const driveFiles = new Map();
  const ledgerBooks = new Map();
  const logs = [];
  let nextId = 0;
  const header = ['requestId', 'actor', 'fingerprint', 'fileId', 'createdAt'];
  const makeLedgerBook = () => {
    let title = 'Sheet1';
    const values = [];
    const sheet = {
      getLastRow: () => values.length,
      getRange: (row, column, height, width) => ({
        getValues: () => Array.from({ length: height }, (_, rowOffset) => Array.from({ length: width }, (_, columnOffset) => (values[row - 1 + rowOffset] || [])[column - 1 + columnOffset] ?? '')),
        setValues: rows => rows.forEach((rowValues, rowOffset) => {
          const target = values[row - 1 + rowOffset] || [];
          rowValues.forEach((value, columnOffset) => { target[column - 1 + columnOffset] = value; });
          values[row - 1 + rowOffset] = target;
        }),
      }),
      setName: name => { title = name; return sheet; },
    };
    return {
      getSheetByName: name => name === title ? sheet : null,
      getSheets: () => [sheet],
      insertSheet: name => { title = name; return sheet; },
    };
  };
  const service = {
    PropertiesService: { getScriptProperties: () => ({
      getProperty: name => properties[name],
      setProperty: (name, value) => { properties[name] = value; },
    }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: {
      flush() {},
      openById: id => id === 'book' ? { getOwner: () => ({ getEmail: () => 'owner@example.com' }) } : ledgerBooks.get(id),
    },
    Drive: { Files: {
      get: id => {
        if (!driveFiles.has(id)) throw Error('missing');
        return driveFiles.get(id);
      },
      create: metadata => {
        const id = (metadata.mimeType === 'application/vnd.google-apps.folder' ? 'folder-' : 'ledger-') + (++nextId);
        driveFiles.set(id, { ...metadata, id, ownedByMe: true, shared: false, trashed: false });
        if (metadata.mimeType === 'application/vnd.google-apps.spreadsheet') ledgerBooks.set(id, makeLedgerBook());
        return { id };
      },
    } },
    console: { log: value => logs.push(value) },
  };
  vm.runInNewContext(serviceSource, service);
  const first = service.setupAttachmentStorage_();
  assert.deepEqual({ ...first }, { ok: true, folderId: 'folder-1', ledgerId: 'ledger-2', createdFolder: true, createdLedger: true });
  assert.equal(properties.DOCDUE_ATTACHMENT_FOLDER_ID, 'folder-1');
  assert.equal(properties.DOCDUE_ATTACHMENT_LEDGER_ID, 'ledger-2');
  assert.deepEqual(JSON.parse(logs[0]), { ok: true, folderId: 'folder-1', ledgerId: 'ledger-2', createdFolder: true, createdLedger: true });
  assert.equal(driveFiles.get('folder-1').mimeType, 'application/vnd.google-apps.folder');
  assert.deepEqual(Array.from(ledgerBooks.get('ledger-2').getSheetByName('Attachments').getRange(1, 1, 1, header.length).getValues()[0]), header);

  const second = service.setupAttachmentStorage_();
  assert.equal(second.createdFolder, false);
  assert.equal(second.createdLedger, false);
  assert.equal(second.folderId, first.folderId);
  assert.equal(second.ledgerId, first.ledgerId);
  assert.equal(driveFiles.size, 2);

  service.LockService = { getScriptLock: () => ({ tryLock: () => false, releaseLock() {} }) };
  assert.throws(() => service.setupAttachmentStorage_(), error => error.safeCode === 'ATTACHMENT_UNAVAILABLE');
  assert.equal(driveFiles.size, 2);
  service.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };

  properties.DOCDUE_ATTACHMENT_FOLDER_ID = 'missing-folder';
  properties.DOCDUE_ATTACHMENT_LEDGER_ID = 'missing-ledger';
  const recovered = service.setupAttachmentStorage_();
  assert.equal(recovered.createdFolder, true);
  assert.equal(recovered.createdLedger, true);
  assert.equal(recovered.folderId, 'folder-3');
  assert.equal(recovered.ledgerId, 'ledger-4');
  assert.equal(properties.DOCDUE_ATTACHMENT_FOLDER_ID, 'folder-3');
  assert.equal(properties.DOCDUE_ATTACHMENT_LEDGER_ID, 'ledger-4');

  ledgerBooks.set('ledger-4', makeLedgerBook());
  const missingTab = service.setupAttachmentStorage_();
  assert.equal(missingTab.createdFolder, false);
  assert.equal(missingTab.createdLedger, true);
  assert.equal(missingTab.folderId, 'folder-3');
  assert.equal(missingTab.ledgerId, 'ledger-5');
  assert.equal(properties.DOCDUE_ATTACHMENT_LEDGER_ID, 'ledger-5');
  assert.deepEqual(Array.from(ledgerBooks.get('ledger-5').getSheetByName('Attachments').getRange(1, 1, 1, header.length).getValues()[0]), header);

  ledgerBooks.get('ledger-5').getSheetByName('Attachments').getRange(1, 1, 1, header.length).setValues([header.map(() => 'wrong')]);
  const wrongHeader = service.setupAttachmentStorage_();
  assert.equal(wrongHeader.createdFolder, false);
  assert.equal(wrongHeader.createdLedger, true);
  assert.equal(wrongHeader.folderId, 'folder-3');
  assert.equal(wrongHeader.ledgerId, 'ledger-6');
  assert.equal(properties.DOCDUE_ATTACHMENT_LEDGER_ID, 'ledger-6');
  assert.deepEqual(Array.from(ledgerBooks.get('ledger-6').getSheetByName('Attachments').getRange(1, 1, 1, header.length).getValues()[0]), header);

  service.Session = { getEffectiveUser: () => ({ getEmail: () => 'editor@example.com' }) };
  assert.throws(() => service.setupAttachmentStorage_(), error => error.safeCode === 'CONFIG_REQUIRED');
  assert.equal(driveFiles.size, 6);
  properties.SPREADSHEET_ID = '';
  service.Session = { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) };
  assert.throws(() => service.setupAttachmentStorage_(), error => error.safeCode === 'CONFIG_REQUIRED');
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
  assert.deepEqual(manifest.urlFetchWhitelist, ['https://script.google.com/macros/s/']);
  const { context, reads, mailCalls, writes } = environment({ email: '' });
  for (const result of [context.getBootstrap(), context.getSystemHealth(), context.saveDocument({}), context.renewDocument({}), context.getDocumentHistory('doc-1'), context.closeDocument({}), context.saveRecipient({}), context.sendEmailTest({})]) {
    assert.equal(result.error.code, 'ACCESS_DENIED');
  }
  assert.equal(reads(), 0);
  assert.deepEqual(writes, []);
  assert.deepEqual(mailCalls, []);
});

const requestId = n => `20000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const persistedRows = rows => rows.filter(row => Array.isArray(row) && row.some(value => value !== '' && value !== null && value !== undefined));
const persistedIds = rows => persistedRows(rows).slice(1).map(row => row[0]);
const draft = (changes = {}) => ({ companyName: 'บริษัททดสอบ', documentNumber: 'DOC-100', name: 'พ.ร.บ.', detail: 'ต่อ พ.ร.บ. รถยนต์', branch: 'ชลบุรี', startDate: '2026-12-12', endDate: '2027-06-05', notify: false, reminderDays: [7,30,7], recipientIds: [], ...changes });
test('documents can be saved without details while edits and renewals preserve historical details', () => {
  const { context, tables } = environment();
  const { detail, ...withoutDetails } = draft();
  const create = { requestId: requestId(1), record: withoutDetails };
  const created = context.saveDocument(create).data.records[0];
  assert.equal(created.detail, '');
  assert.equal(context.saveDocument(create).data.records.length, 1);
  const edit = context.saveDocument({ requestId: requestId(2), record: {
    ...withoutDetails, id: created.id, revision: created.revision, name: 'แก้ไขโดยไม่ระบุรายละเอียด',
  } }).data.records[0];
  assert.equal(edit.detail, '');
  const closed = context.closeDocument({ requestId: requestId(3), id: edit.id, revision: edit.revision, closeNote: 'เรียบร้อย' });
  assert.equal(closed.ok, true);
  assert.equal(context.listArchivedDocuments({ search: edit.name, offset: 0 }).data.records[0].detail, '');
  assert.equal(context.getDocumentHistory({ id: edit.id }).data.records[0].detail, '');

  const undatedDraft = { ...withoutDetails, documentNumber: 'UNDATED', expiryMode: 'undated', startDate: '', endDate: '' };
  const undated = save(context, 4, undatedDraft).data.records.find(item => item.documentNumber === 'UNDATED');
  assert.equal(undated.detail, '');
  assert.equal(undated.startDate, '');
  const historicalDraft = { ...withoutDetails, documentNumber: 'HISTORICAL' };
  const historical = save(context, 5, { ...historicalDraft, detail }).data.records.find(item => item.documentNumber === 'HISTORICAL');
  const changed = save(context, 6, { ...historicalDraft, id: historical.id, revision: historical.revision }).data.records.find(item => item.id === historical.id);
  assert.equal(changed.detail, detail);
  const renew = { requestId: requestId(7), id: changed.id, revision: changed.revision, record: { ...historicalDraft, endDate: '2028-06-05' } };
  const renewed = context.renewDocument(renew).data.records.find(item => item.documentNumber === 'HISTORICAL');
  assert.equal(renewed.detail, detail);
  assert.equal(context.renewDocument(renew).data.records.find(item => item.documentNumber === 'HISTORICAL').id, renewed.id);
  assert.equal(tables.Documents.length, 5);
  const group = { document: { name: created.name, branchId: created.branchId, endDate: created.endDate, detail: '' } };
  const cache = { branches: [{ id: created.branchId, name: created.branch }] };
  const reminder = context.notificationMessage_({}, group, '2027-06-04', cache);
  assert.equal(reminder.text.split('\n').includes(''), false);
  assert.match(reminder.text, /เหลือ 1 วัน/);
});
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
  const recipientId = recipient.data.recipient.id;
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
  assert.equal(first.data.operation, 'recipient-create');
  assert.equal(first.data.recipient.emailConfigured, true);
  assert.match(first.data.recipient.version, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(first).includes(recipientEmail));
  assert.ok(!JSON.stringify(tables.AuditLog).includes(recipientEmail));
  assert.equal(Object.keys(properties).some(key => key.startsWith('PENDING_RECIPIENT_')), false);
  assert.equal(tables.Recipients.length, 2);
  const repeated = context.saveRecipient(create);
  assert.equal(repeated.ok, true, JSON.stringify(repeated));
  assert.equal(repeated.data.recipient.id, first.data.recipient.id);
  assert.equal(repeated.data.recipient.version, first.data.recipient.version);
  assert.equal(tables.Recipients.length, 2);
  assert.equal(context.saveRecipient({ ...create, name: 'ผู้รับ B' }).error.code, 'REQUEST_REUSED');
  const recipientId = first.data.recipient.id;
  const update = { requestId: requestId(901), id: recipientId, version: first.data.recipient.version, name: 'ผู้รับ A', active: false, emailAction: 'keep' };
  const updated = context.saveRecipient(update);
  assert.equal(updated.ok, true);
  assert.equal(updated.data.operation, 'recipient-update');
  assert.equal(updated.data.recipient.active, false);
  assert.notEqual(updated.data.recipient.version, update.version);
  assert.equal(context.getBootstrap().data.recipients.length, 0);
  assert.equal(context.saveRecipient(update).ok, true);
  assert.equal(context.saveRecipient({ ...update, version: updated.data.recipient.version }).error.code, 'REQUEST_REUSED');
  assert.ok(!JSON.stringify(updated).includes(recipientEmail));
  assert.ok(!JSON.stringify(tables.AuditLog).includes(recipientEmail));
  const clearEmail = context.saveRecipient({ requestId: requestId(913), id: recipientId, version: updated.data.recipient.version, name: 'ผู้รับ A', active: false, emailAction: 'clear' });
  assert.equal(clearEmail.ok, true);
  assert.equal(clearEmail.data.recipient.emailConfigured, false);
});

test('recipient emails are validated, case-insensitively unique, and omitted from browser and audit summaries', () => {
  const { context, tables } = environment();
  const first = context.saveRecipient({
    requestId: requestId(970), name: 'ผู้รับอีเมล', active: false,
    emailAction: 'set', email: ' Alert@example.com ',
  });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(tables.Recipients[1][6], 'Alert@example.com');
  assert.equal(first.data.recipient.emailConfigured, true);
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

test('single-line fields reject control characters while multi-line notes keep newlines and emails reject separators', () => {
  const { context, tables } = environment();
  let n = 1100;
  for (const [field, value] of [['companyName', 'ACME\r'], ['documentNumber', 'DOC\n1'], ['name', 'Name\u0007'], ['branch', 'ชลบุรี\t']]) {
    assert.equal(save(context, n++, draft({ [field]: value })).error.code, 'VALIDATION_FAILED', field);
  }
  assert.equal(tables.Documents.length, 1);
  const multiline = save(context, n++, draft({ detail: 'line 1\nline 2' }));
  assert.equal(multiline.ok, true, JSON.stringify(multiline));
  assert.equal(multiline.data.records[0].detail, 'line 1\nline 2');
  assert.equal(save(context, n++, draft({ detail: 'line 1\rline 2' })).error.code, 'VALIDATION_FAILED');
  assert.equal(context.closeDocument({ requestId: requestId(n++), id: multiline.data.records[0].id, revision: 1, closeNote: 'note 1\nnote 2' }).ok, true);
  assert.equal(context.saveRecipient({ requestId: requestId(n++), name: 'recipient\nname', active: false }).error.code, 'VALIDATION_FAILED');
  for (const email of ['a<b@example.com', 'a>b@example.com', 'a,b@example.com', 'a;b@example.com', 'a"b@example.com', 'a\tb@example.com']) {
    assert.equal(context.saveRecipient({ requestId: requestId(n++), name: 'Recipient', active: false, emailAction: 'set', email }).error.code, 'VALIDATION_FAILED', email);
  }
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
  const second=save(context,2,draft({name:'อีกเอกสาร', documentNumber:'DOC-200'})).data.record;
  tables.Documents.splice(1,0,tables.Documents.pop(), Array(17).fill(''));
  const edit=save(context,3,{...original,name:'ชื่อแก้ไข'});
  assert.equal(edit.ok,true);
  assert.equal(edit.data.record.revision,2);
  assert.equal(edit.data.records.find(r=>r.id===original.id).revision,2);
  assert.equal(context.getBootstrap().data.records.find(r=>r.id===second.id).name,'อีกเอกสาร');
  const closed=context.closeDocument({requestId:requestId(4), id:original.id, revision:2, closeNote:'Replaced by new policy'});
  assert.equal(closed.ok,true);
  assert.equal(closed.data.removedId,original.id);
  assert.equal(closed.data.records.length,0);
  assert.equal(tables.Documents.find(r=>r[0]===original.id)[11],'archived');
  assert.equal(tables.AuditLog.length,5);
  assert.equal(tables.AuditLog[4][2],'close');
});

test('report fields stay with the correct term and closing requires a replay-safe note', () => {
  const { context } = environment();
  const fields = { documentType: '  Permit ', location: ' อาคาร A ', budget: 0 };
  assert.equal(save(context, 1, draft({ ...fields, budget: 1.234 })).error.code, 'VALIDATION_FAILED');
  const created = save(context, 2, draft(fields)).data;
  const original = created.record;
  assert.equal(original.documentType, 'Permit');
  assert.equal(original.location, 'อาคาร A');
  assert.equal(original.budget, 0);
  assert.deepEqual(Array.from(context.getBootstrap().data.documentTypes), ['Permit']);
  const edited = save(context, 3, { ...original, budget: 950.5 }).data.record;
  assert.equal(edited.budget, 950.5);
  const next = context.renewDocument({
    requestId: requestId(4), id: edited.id, revision: edited.revision,
    record: { ...edited, endDate: '2028-06-05', location: 'อาคาร B' },
  }).data.record;
  assert.equal(next.documentType, 'Permit');
  assert.equal(next.location, 'อาคาร B');
  assert.equal(next.budget, 950.5);
  const close = { requestId: requestId(5), id: next.id, revision: next.revision };
  assert.equal(context.closeDocument(close).error.code, 'VALIDATION_FAILED');
  assert.equal(context.closeDocument({ ...close, closeNote: '  ' }).error.code, 'VALIDATION_FAILED');
  assert.equal(context.closeDocument({ ...close, closeNote: ' สิ้นสุดสัญญา ' }).ok, true);
  assert.equal(context.closeDocument({ ...close, closeNote: 'สิ้นสุดสัญญา' }).ok, true);
  assert.equal(context.closeDocument({ ...close, closeNote: 'เหตุผลอื่น' }).error.code, 'REQUEST_REUSED');
  const archived = context.listArchivedDocuments({ search: '', offset: 0 }).data.records;
  assert.equal(archived.length, 1);
  assert.equal(archived[0].id, next.id);
  assert.equal(archived[0].closeNote, 'สิ้นสุดสัญญา');
  const history = context.getDocumentHistory({ id: original.id }).data.records;
  assert.equal(history.find(record => record.id === next.id).closeNote, 'สิ้นสุดสัญญา');
  assert.equal(history.find(record => record.id === original.id).closeNote, '');
});

test('document numbers are unique across series, including archived and previous terms', () => {
  const { context, writes } = environment();
  const first = save(context, 1, draft()).data.records[0];
  const second = save(context, 2, draft({ documentNumber: 'DOC-200' })).data.record;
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
  assert.equal(context.closeDocument({ requestId: requestId(7), id: changed.id, revision: changed.revision, closeNote: 'Policy ended' }).ok, true);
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
  assert.equal(context.closeDocument({requestId:requestId(4),id:record.id,revision:1,closeNote:'Policy ended'}).error.code,'CONFLICT');
  assert.equal(save(context,5,{...record,id:requestId(55)}).error.code,'NOT_FOUND');
  context.closeDocument({requestId:requestId(6),id:record.id,revision:2,closeNote:'Policy ended'});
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
    assert.equal(retained.data.record.notify, false);
    assert.deepEqual(Array.from(retained.data.record.recipientIds), ['person-1']);
    assert.equal(context.getBootstrap().data.recipients.length, 0);
    assert.equal(context.getBootstrap().data.recipientSettings[0].active, false);
    const current = retained.data.record;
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
    assert.equal(result.data.record.name,name);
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

  const close = { requestId: requestId(5), id: archiveId, revision: 1, closeNote: 'Policy ended' };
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

test('scheduled mail quota exhaustion defers the queue row and recovers automatically', () => {
  const quota = reminders({ mailQuota: 0 });
  quota.create();
  quota.context.installNotificationTrigger_();
  const deferred = quota.run();
  assert.equal(deferred.status, 'deferred');
  assert.equal(deferred.outcomes.deferred, 1);
  assert.equal(deferred.outcomes.needs_fix, undefined);
  const [queueRow] = quota.rows('NotificationRunQueue');
  assert.equal(queueRow.state, 'pending');
  const job = quota.rows().find(row => row.milestoneDays === 7);
  assert.equal(job.status, 'pending');
  assert.equal(job.lastError, 'MAIL_QUOTA_EXCEEDED');
  assert.equal(quota.properties.DOCDUE_NOTIFICATION_RUN_FINISHED, undefined);
  assert.equal(quota.mailCalls.length, 0);
  quota.setMailQuota(1);
  const recovered = quota.run('2027-05-29T01:20:00Z');
  assert.equal(recovered.outcomes.accepted, 1);
  assert.equal(quota.rows('NotificationRunQueue')[0].state, 'accepted');
  assert.equal(quota.rows().find(row => row.milestoneDays === 7).status, 'accepted');
  assert.equal(quota.mailCalls.length, 1);
});

test('manual retry with no mail quota still marks the job needs_fix', () => {
  const quota = reminders({ mailQuota: 0 });
  quota.create();
  quota.context.installNotificationTrigger_();
  quota.run();
  const job = quota.rows().find(row => row.milestoneDays === 7);
  const jobRow = quota.tables.NotificationJobs.find(row => row[0] === job.id);
  jobRow[6] = 'needs_fix';
  jobRow[11] = 'MAIL_QUOTA_EXCEEDED';
  const [review] = quota.context.reviewNotificationJobs_();
  assert.equal(review.status, 'needs_fix');
  quota.properties.DOCDUE_NOTIFICATION_RETRY_JOB_ID = review.jobId;
  assert.equal(quota.context.retryNotificationJobs_().status, 'needs_fix');
  assert.equal(quota.mailCalls.length, 0);
});

test('a DATA_INVALID queue row fails once and does not block daily Auto-Archive', () => {
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date('2027-05-29T01:15:00Z'));
  const oldIso = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const { context, tables, create, run, rows, mailCalls, properties } = reminders({
    alter: t => { t.AuditLog.push(['audit-old', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]); },
  });
  attachArchiveMock(context);
  create();
  context.installNotificationTrigger_();
  context.beforeWrite = (name, row) => {
    if (name === 'NotificationRunQueue' && row > 1) {
      context.beforeWrite = undefined;
      tables.Documents[1][9] = 'broken';
    }
  };
  assert.throws(() => run(), { safeCode: 'NOTIFICATION_FAILED' });
  assert.equal(rows('NotificationRunQueue')[0].state, 'failed');
  assert.equal(mailCalls.length, 0);
  assert.equal(properties.DOCDUE_ARCHIVE_LAST_CHECK, today);
  const retry = run('2027-05-29T01:20:00Z');
  assert.equal(retry.outcomes.failed, undefined);
  assert.equal(rows('NotificationRunQueue')[0].state, 'failed');
  assert.equal(mailCalls.length, 0);
  assert.equal(properties.DOCDUE_NOTIFICATION_RUN_FINISHED, today);
});

test('a mixed DATA_INVALID and healthy queue row reports partial failure and finishes on the next tick', () => {
  const { context, tables, run, rows, mailCalls, properties } = reminders();
  attachArchiveMock(context);
  save(context, 700, draft({ notify: true, recipientIds: ['person-1'] }));
  save(context, 701, draft({ documentNumber: 'DOC-200', notify: true, recipientIds: ['person-1'] }));
  context.installNotificationTrigger_();
  context.beforeWrite = (name, row) => {
    if (name === 'NotificationRunQueue' && row > 1) {
      context.beforeWrite = undefined;
      tables.Documents[2][9] = 'broken';
    }
  };
  const report = run();
  assert.equal(report.status, 'partial_failure');
  assert.equal(report.outcomes.accepted, 1);
  assert.equal(report.outcomes.failed, 1);
  assert.equal(mailCalls.length, 1);
  assert.deepEqual(rows('NotificationRunQueue').map(row => row.state).sort(), ['accepted', 'failed']);
  assert.equal(properties.DOCDUE_ARCHIVE_LAST_CHECK, report.checkDate);
  assert.equal(properties.DOCDUE_NOTIFICATION_RUN_FINISHED, undefined);
  const finish = run('2027-05-29T01:20:00Z');
  assert.equal(finish.status, 'checked');
  assert.equal(finish.outcomes.failed, undefined);
  assert.equal(properties.DOCDUE_NOTIFICATION_RUN_FINISHED, report.checkDate);
  assert.equal(mailCalls.length, 1);
});

test('mail authorization failures wait for owner repair', () => {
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
    const result = operation === 'close' ? context.closeDocument({ requestId: requestId(701), id: doc.id, revision: doc.revision, closeNote: 'Policy ended' }) :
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
    assert.equal(rows().find(job => job.recipientId === 'person-2' && job.milestoneDays === 7).status, changed === 'recipient' ? 'pending' : 'cancelled');
    assert.equal(save(context, 703, draft({ ...doc, revision: next.revision })).ok, true);
    setMailQuota(10);
    run('2027-05-30T01:15:00Z');
    assert.equal(mailCalls.length, 2);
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
      const settings = edited.data.recipient;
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
  const { context, create, run, mailCalls, tables, firstTarget, secondTarget, setLocked } = reminders();
  const doc = create({ recipientIds: ['person-1', 'person-2'] });
  context.installNotificationTrigger_();
  // Batched lock acquisition means trigger invocations contend as a unit.
  setLocked(true);
  const first = run();
  assert.equal(first.outcomes.busy, 1);
  assert.equal(mailCalls.length, 0);
  assert.ok(!tables.NotificationRunQueue || tables.NotificationRunQueue.length <= 1);
  setLocked(false);
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 0;
  assert.equal(run('2027-05-29T02:00:00Z').outcomes.deferred, 2);
  assert.deepEqual(tables.NotificationRunQueue.slice(1).map(row => row[5]), ['pending', 'pending']);
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 300000;
  const extra = save(context, 705, draft({ documentNumber: 'NEW', notify: true, recipientIds: ['person-2'] }));
  assert.equal(extra.ok, true);
  assert.equal(run('2027-05-29T02:05:00Z').outcomes.accepted, 2);
  assert.deepEqual(mailCalls.map(call => call.to), [firstTarget, secondTarget]);
  assert.equal(tables.NotificationRunQueue.every((row, index) => !index || row[1] === doc.id), true);
});

test('deferred rows are revalidated and old queues do not send after midnight', () => {
  const { context, create, run, mailCalls, tables } = reminders();
  const doc = create();
  context.installNotificationTrigger_();
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 0;
  assert.equal(run().outcomes.deferred, 1);
  assert.equal(context.closeDocument({ requestId: requestId(701), id: doc.id, revision: doc.revision, closeNote: 'Policy ended' }).ok, true);
  context.DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 300000;
  assert.equal(run('2027-05-29T02:05:00Z').outcomes.ineligible, 1);
  assert.equal(mailCalls.length, 0);
  assert.equal(run('2027-05-29T17:00:00Z').status, 'outside_window');
  assert.equal(run('2027-05-30T01:00:00Z').outcomes.accepted, undefined);
  assert.equal(tables.NotificationRunQueue.length, 1);
});

test('quota-deferred queue rows are rebuilt and do not send after midnight', () => {
  const quota = reminders({ mailQuota: 0 });
  const doc = quota.create();
  quota.context.installNotificationTrigger_();
  const deferred = quota.run();
  assert.equal(deferred.status, 'deferred');
  assert.equal(quota.rows('NotificationRunQueue')[0].state, 'pending');
  assert.equal(quota.mailCalls.length, 0);
  assert.equal(quota.context.closeDocument({ requestId: requestId(702), id: doc.id, revision: doc.revision, closeNote: 'Closed before quota reset' }).ok, true);
  quota.setMailQuota(1);
  const next = quota.run('2027-05-30T01:15:00Z');
  assert.equal(next.outcomes.accepted, undefined);
  assert.equal(quota.mailCalls.length, 0);
  assert.equal(quota.tables.NotificationRunQueue.length, 1);
  assert.equal(quota.properties.DOCDUE_NOTIFICATION_RUN_FINISHED, next.checkDate);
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
  const jobRow = tables.NotificationJobs.find(row => row[3] === 7);
  jobRow[6] = 'needs_fix';
  jobRow[11] = 'MAIL_QUOTA_EXCEEDED';
  const index = tables.NotificationJobs.indexOf(jobRow);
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
      assert.equal(context.closeDocument({ requestId: requestId(4), id: record.id, revision: record.revision, closeNote: 'Policy ended' }).error.code, 'DOCUMENT_RECOVERY_CONFLICT');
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
  assert.equal(save(context, 2, pendingDraft).data.records.length, 1);
  assert.equal(save(context, 2, pendingDraft).data.record.name, 'Pending');
  assert.equal(tables.AuditLog[2][2], 'create');
  assert.equal(tables.Documents.length, 10001);
});

test('archived documents are searchable and stably paginated after closing the latest term', () => {
  const { context, tables } = environment({ email: 'second@example.com' });
  const original = save(context, 1, draft()).data.records[0];
  const renewed = context.renewDocument({ requestId: requestId(2), id: original.id, revision: original.revision, record: draft({ endDate: '2028-06-05', name: 'Archive Example', detail: 'Searchable note', companyName: 'Unique Archival Company', documentNumber: 'ARC-120' }) }).data.records[0];
  assert.equal(context.closeDocument({ requestId: requestId(3), id: renewed.id, revision: renewed.revision, closeNote: 'Contract completed' }).data.records.length, 0);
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
    assert.ok((reads.AuditLog || 0) <= 2, `Expected batched AuditLog reads, got ${reads.AuditLog}`);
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

test('writeObject_ prefixes all text columns so Google Sheets never coerces numeric, date-like, or boolean strings', () => {
  const { context, tables } = environment();
  // Wrap setValues on every sheet to simulate Google Sheets automatic type coercion when a leading quote is absent.
  const coerceLikeSheets = value => {
    if (typeof value !== 'string') return value;
    if (value.startsWith("'")) return value.slice(1);
    if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
    if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
    if (/^\d{1,2}\/\d{4}$/.test(value)) return new Date(2026, 0, 1);
    return value;
  };
  const originalOpen = context.SpreadsheetApp.openById;
  context.SpreadsheetApp.openById = id => {
    const book = originalOpen(id);
    const getSheet = book.getSheetByName.bind(book);
    return {
      ...book,
      getSheetByName(name) {
        const s = getSheet(name);
        if (!s) return null;
        const origGetRange = s.getRange.bind(s);
        return {
          ...s,
          getRange(row, col, h, w) {
            const range = origGetRange(row, col, h, w);
            return {
              ...range,
              setValues(values) {
                return range.setValues(values.map(r => r.map(coerceLikeSheets)));
              },
            };
          },
        };
      },
    };
  };
  const saved = save(context, 970, draft({
    companyName: '12345',
    documentNumber: '00123',
    name: '1/2026',
    detail: 'TRUE',
    documentType: '007',
    location: '301',
    budget: 1500.5,
  }));
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const rec = saved.data.records[0];
  assert.equal(rec.companyName, '12345');
  assert.equal(rec.documentNumber, '00123');
  assert.equal(rec.name, '1/2026');
  assert.equal(rec.detail, 'TRUE');
  assert.equal(rec.documentType, '007');
  assert.equal(rec.location, '301');
  assert.equal(rec.budget, 1500.5);
  const closed = context.closeDocument({ requestId: requestId(971), id: rec.id, revision: rec.revision, closeNote: '0099' });
  assert.equal(closed.ok, true, JSON.stringify(closed));
  const archived = context.listArchivedDocuments({ search: '0099', offset: 0 });
  assert.equal(archived.ok, true);
  assert.equal(archived.data.total, 1);
  assert.equal(archived.data.records[0].closeNote, '0099');
  assert.ok(archived.data.records[0].closedAt);
  const recipient = context.saveRecipient({ requestId: requestId(972), name: '0042', active: true, emailAction: 'set', email: 'num@example.com' });
  assert.equal(recipient.ok, true, JSON.stringify(recipient));
  assert.equal(recipient.data.recipient.name, '0042');
  assert.equal(tables.Documents.length, 2);
});

test('reminder emails include companyName, documentNumber, documentType, and location; test email respects DOCDUE_ORG_NAME', () => {
  const { context, create, run, mailCalls } = reminders({
    properties: { DOCDUE_ORG_NAME: 'Acme Thailand Co.,Ltd' },
  });
  context.installNotificationTrigger_();
  create({
    companyName: 'บริษัท เอ็นเตอร์ไพรส์ จำกัด',
    documentNumber: 'CT-2027-01',
    documentType: 'สัญญา',
    location: 'อาคารสำนักงานใหญ่',
    name: 'สัญญาเช่า',
    detail: 'สัญญาเช่าพื้นที่ชั้น 5',
    reminderDays: [30],
  });
  assert.equal(run('2027-05-06T01:00:00Z').outcomes.accepted, 1);
  assert.equal(mailCalls[0].subject, 'DocDue: บริษัท เอ็นเตอร์ไพรส์ จำกัด — สัญญาเช่า — เหลือ 30 วัน');
  assert.match(mailCalls[0].body, /บริษัท เอ็นเตอร์ไพรส์ จำกัด — สัญญาเช่า/);
  assert.match(mailCalls[0].body, /เลขที่เอกสาร CT-2027-01/);
  assert.match(mailCalls[0].body, /ประเภท สัญญา/);
  assert.match(mailCalls[0].body, /สถานที่ อาคารสำนักงานใหญ่/);

  const version = recipientVersion(context);
  const tested = context.sendEmailTest({ requestId: requestId(975), recipientId: 'person-1', recipientVersion: version });
  assert.equal(tested.ok, true);
  assert.equal(mailCalls[1].body, 'ข้อความทดสอบจากระบบ DocDue โดย Acme Thailand Co.,Ltd');
});

test('budget enforces 999,999,999,999.99 upper limit and bootstrap supports dynamic active branches', () => {
  const { context } = environment({
    alter: t => {
      t.Branches.push(['branch-rayong', 'ระยอง', true, '', '']);
    },
  });
  const boot = context.getBootstrap();
  assert.equal(boot.ok, true, JSON.stringify(boot));
  assert.deepEqual(Array.from(boot.data.branches), ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี', 'ระยอง']);
  assert.equal(save(context, 980, draft({ branch: 'ระยอง', budget: 999999999999.99 })).ok, true);
  assert.equal(save(context, 981, draft({ budget: 1000000000000 })).error.code, 'VALIDATION_FAILED');
  assert.equal(save(context, 982, draft({ budget: 1e21 })).error.code, 'VALIDATION_FAILED');

  const noBranches = environment({ alter: t => { t.Branches.splice(1); } });
  assert.equal(noBranches.context.getBootstrap().error.code, 'CONFIG_REQUIRED');
  const dupBranches = environment({ alter: t => { t.Branches.push(['branch-dup', 'ชลบุรี', true, '', '']); } });
  assert.equal(dupBranches.context.getBootstrap().error.code, 'CONFIG_REQUIRED');
});

test('database lock and previous cache are restored when the spreadsheet ID cannot be read', () => {
  const { context } = environment();
  const previousCache = { bookId: 'previous' };
  const book = context.SpreadsheetApp.openById();
  context.DOCDUE_ACTIVE_CACHE_ = previousCache;
  book.getId = () => { throw new Error('Spreadsheet ID unavailable'); };
  assert.throws(() => context.withDatabaseLock_({ book }, () => assert.fail('Operation started')), /Spreadsheet ID unavailable/);
  assert.equal(context.DOCDUE_ACTIVE_CACHE_, previousCache);
  const lock = context.LockService.getScriptLock();
  assert.equal(lock.tryLock(0), true);
  lock.releaseLock();

  // Missing IDs must never identify two different spreadsheet wrappers as the same book.
  for (const missingId of [null, undefined]) {
    book.getId = () => missingId;
    book.getSpreadsheetTimeZone = () => {
      assert.equal(context.DOCDUE_ACTIVE_CACHE_.bookId, '');
      assert.equal(context.activeCache_({ getId: () => missingId }), null);
      assert.equal(context.activeCache_(book), context.DOCDUE_ACTIVE_CACHE_);
      throw new Error('Stop before touching sheets');
    };
    assert.throws(() => context.withDatabaseLock_({ book }, () => assert.fail('Operation started')), /Stop before touching sheets/);
  }
});

test('attachment upload/download releases ScriptLock during HTTP fetch, renewal accepts new attachment, and Phase 2 detects conflict', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const secret = 'ef'.repeat(32);
  let lockHeld = false;
  const fetchLockStates = [];
  const { context } = environment({
    properties: {
      DOCDUE_ATTACHMENT_SERVICE_URL: 'https://script.google.com/macros/s/fixture/exec',
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret,
    },
  });
  context.LockService = {
    getScriptLock: () => ({
      tryLock() { if (lockHeld) return false; lockHeld = true; return true; },
      releaseLock() { lockHeld = false; },
    }),
  };
  const entries = [['requestId', 'actor', 'fingerprint', 'fileId', 'createdAt']];
  const files = new Map();
  let nextFile = 0;
  const utilities = {
    ...context.Utilities,
    computeHmacSha256Signature: (body, key) => createHmac('sha256', key).update(body).digest(),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
    base64Encode: bytes => Buffer.from(bytes).toString('base64'),
    base64Decode: value => Buffer.from(value, 'base64'),
    newBlob: bytes => bytes,
  };
  context.Utilities = utilities;
  const ledgerSheet = {
    getLastRow: () => entries.length,
    getRange: (row, _c, _h, width) => ({
      getValues: () => [entries[row - 1].slice(0, width)],
      createTextFinder: id => ({ matchEntireCell: () => ({ findNext: () => {
        const index = entries.findIndex(e => e[0] === id);
        return index === -1 ? null : { getRow: () => index + 1 };
      } }) }),
    }),
    appendRow: row => entries.push(row),
    deleteRow: row => { entries.splice(row - 1, 1); },
  };
  const serviceNonces = new Map();
  const service = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => ({
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret, SPREADSHEET_ID: 'book', DOCDUE_ATTACHMENT_FOLDER_ID: 'folder', DOCDUE_ATTACHMENT_LEDGER_ID: 'ledger',
    })[name] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    CacheService: { getScriptCache: () => ({
      get: key => serviceNonces.has(key) ? serviceNonces.get(key) : null,
      put: (key, value) => { serviceNonces.set(key, String(value)); },
      remove: key => { serviceNonces.delete(key); },
      removeAll: keys => keys.forEach(key => serviceNonces.delete(key)),
    }) },
    Utilities: utilities,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, openById: id => id === 'ledger' ? { getSheetByName: () => ledgerSheet } : context.SpreadsheetApp.openById() },
    Drive: { Files: {
      get: id => {
        if (id === 'folder') return { mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false };
        if (id === 'ledger') return { mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, shared: false };
        if (!files.has(id)) throw Error('missing');
        return files.get(id);
      },
      generateIds: () => ({ ids: [`file-${++nextFile}`] }),
      create: (file, bytes) => { files.set(file.id, { ...file, size: String(bytes.length), ownedByMe: true, shared: false, bytes }); },
      update: (metadata, id) => {
        const file = files.get(id);
        if (!file) throw Error('missing');
        Object.assign(file, metadata);
        return { id, ...metadata };
      },
    } },
    ScriptApp: { getOAuthToken: () => 'fixture-oauth-token' },
    UrlFetchApp: { fetch: (url, _options) => {
      const id = decodeURIComponent(url.split('/files/')[1].split('?')[0]);
      return { getResponseCode: () => 200, getContent: () => files.get(id).bytes };
    } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => ({ getContentText: () => text }) }) },
    Date, Math, JSON, Number, String, Error,
  };
  vm.createContext(service);
  vm.runInContext(serviceSource, service);
  let onFetch = null;
  context.UrlFetchApp = {
    fetch: (_, init) => {
      fetchLockStates.push(lockHeld);
      const out = service.doPost({ postData: { contents: init.payload } });
      if (onFetch) { const cb = onFetch; onFetch = null; cb(); }
      return out;
    },
  };

  const pdf1 = Buffer.from('%PDF-1.4\nround1').toString('base64');
  const pdf2 = Buffer.from('%PDF-1.4\nround2').toString('base64');
  const created = context.saveDocument({
    requestId: requestId(985),
    record: draft({ documentType: 'สัญญา', location: 'ชั้น 2', budget: 5000 }),
    attachment: { action: 'replace', name: 'round1.pdf', base64: pdf1 },
  });
  assert.equal(created.ok, true, JSON.stringify(created));
  const doc1 = created.data.records[0];
  assert.equal(doc1.attachment.name, 'round1.pdf');

  const opened = context.openDocumentAttachment({ id: doc1.id });
  assert.equal(opened.ok, true);
  assert.equal(opened.data.name, 'round1.pdf');

  // Renew with a brand-new attachment; reject 'remove' on renewal.
  assert.equal(context.renewDocument({
    requestId: requestId(986), id: doc1.id, revision: doc1.revision,
    record: draft({ endDate: '2028-06-05' }),
    attachment: { action: 'remove' },
  }).error.code, 'ATTACHMENT_INVALID');

  const renewReq = {
    requestId: requestId(987), id: doc1.id, revision: doc1.revision,
    record: draft({ endDate: '2028-06-05', documentType: 'สัญญา', location: 'ชั้น 2', budget: 6000 }),
    attachment: { action: 'replace', name: 'round2.pdf', base64: pdf2 },
  };
  const renewed = context.renewDocument(renewReq);
  assert.equal(renewed.ok, true, JSON.stringify(renewed));
  const doc2 = renewed.data.records[0];
  assert.equal(doc2.attachment.name, 'round2.pdf');
  assert.equal(context.renewDocument(renewReq).data.records[0].id, doc2.id);

  // History includes report fields and keeps round 1's original attachment untouched.
  const history = context.getDocumentHistory({ id: doc2.id });
  assert.equal(history.ok, true);
  assert.equal(history.data.records.find(r => r.id === doc1.id).attachment.name, 'round1.pdf');
  assert.equal(history.data.records.find(r => r.id === doc2.id).budget, 6000);

  // Concurrent edit while attachment is uploading must fail Phase 2 with CONFLICT.
  onFetch = () => {
    const concurrent = save(context, 988, { ...doc2, name: 'Modified mid-upload' });
    assert.equal(concurrent.ok, true);
  };
  const conflicted = context.saveDocument({
    requestId: requestId(989),
    record: { ...doc2, name: 'Stale upload' },
    attachment: { action: 'replace', name: 'round3.pdf', base64: pdf2 },
  });
  assert.equal(conflicted.ok, false);
  assert.equal(conflicted.error.code, 'CONFLICT');

  // Phase 2 failure rolls back the already-uploaded file and its ledger row.
  const rolledBack = Array.from(files.values()).find(file => file.name === 'round3.pdf');
  assert.ok(rolledBack);
  assert.equal(rolledBack.trashed, true);
  assert.equal(entries.some(entry => entry[3] === rolledBack.id), false);

  // ScriptLock was NEVER held during any of the HTTP attachment fetches.
  assert.ok(fetchLockStates.length >= 4);
  assert.ok(fetchLockStates.every(held => held === false), `Expected lock released during HTTP fetches, got ${JSON.stringify(fetchLockStates)}`);
});

test('attachment rollback only trashes files before the durable journal, never after a document commit', async () => {
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const secret = 'cd'.repeat(32);
  const { context, tables } = environment({
    properties: {
      DOCDUE_ATTACHMENT_SERVICE_URL: 'https://script.google.com/macros/s/fixture/exec',
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret,
    },
  });
  const utilities = {
    ...context.Utilities,
    computeHmacSha256Signature: (value, key) => createHmac('sha256', key).update(value).digest(),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
    base64Encode: bytes => Buffer.from(bytes).toString('base64'),
    base64Decode: value => Buffer.from(value, 'base64'),
    newBlob: bytes => bytes,
  };
  context.Utilities = utilities;
  const entries = [['requestId', 'actor', 'fingerprint', 'fileId', 'createdAt']];
  const files = new Map();
  let nextFile = 0;
  const ledgerSheet = {
    getLastRow: () => entries.length,
    getRange: (row, column, _height, width) => ({
      getValues: () => [entries[row - 1].slice(0, width)],
      setValues: values => values.forEach((vals, offset) => {
        const target = entries[row - 1 + offset] ||= [];
        vals.forEach((value, index) => { target[column - 1 + index] = value; });
      }),
      createTextFinder: id => ({ matchEntireCell: () => ({ findNext: () => {
        const index = entries.findIndex(entry => entry[0] === id);
        return index === -1 ? null : { getRow: () => index + 1 };
      } }) }),
    }),
    appendRow: row => entries.push(row),
    deleteRow: row => { entries.splice(row - 1, 1); },
  };
  const nonces = new Map();
  const service = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => ({
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret, SPREADSHEET_ID: 'book', DOCDUE_ATTACHMENT_FOLDER_ID: 'folder', DOCDUE_ATTACHMENT_LEDGER_ID: 'ledger',
    })[name] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    CacheService: { getScriptCache: () => ({
      get: key => nonces.has(key) ? nonces.get(key) : null,
      put: (key, value) => { nonces.set(key, String(value)); },
      remove: key => { nonces.delete(key); },
      removeAll: keys => keys.forEach(key => nonces.delete(key)),
    }) },
    Utilities: utilities,
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { flush() {}, openById: id => id === 'ledger' ? { getSheetByName: () => ledgerSheet } : context.SpreadsheetApp.openById() },
    Drive: { Files: {
      get: id => {
        if (id === 'folder') return { mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false };
        if (id === 'ledger') return { mimeType: 'application/vnd.google-apps.spreadsheet', ownedByMe: true, shared: false };
        if (!files.has(id)) throw Error('missing');
        return files.get(id);
      },
      generateIds: () => ({ ids: [`file-${++nextFile}`] }),
      create: (file, bytes) => { files.set(file.id, { ...file, size: String(bytes.length), ownedByMe: true, shared: false, bytes }); },
      update: (metadata, id) => {
        const file = files.get(id);
        if (!file) throw Error('missing');
        Object.assign(file, metadata);
        return { id, ...metadata };
      },
    } },
    ScriptApp: { getOAuthToken: () => 'fixture-oauth-token' },
    UrlFetchApp: { fetch: url => {
      const id = decodeURIComponent(url.split('/files/')[1].split('?')[0]);
      return { getResponseCode: () => 200, getContent: () => files.get(id).bytes };
    } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => ({ getContentText: () => text }) }) },
    Date, Math, JSON, Number, String, Error,
  };
  vm.runInNewContext(serviceSource, service);
  let onFetch = null;
  context.UrlFetchApp = {
    fetch: (_url, init) => {
      const response = service.doPost({ postData: { contents: init.payload } });
      if (onFetch) { const callback = onFetch; onFetch = null; callback(); }
      return response;
    },
  };
  const storedFiles = () => Array.from(files.values()).filter(file => file.name);
  const ledgerFileIds = () => entries.slice(1).map(entry => entry[3]);
  const pdf = Buffer.from('%PDF-1.4\nfixture').toString('base64');

  const created = save(context, 1201, draft());
  assert.equal(created.ok, true, JSON.stringify(created));
  const doc = created.data.records[0];

  // Failure before the pending audit is durable (CONFLICT) trashes the file and deletes its ledger row.
  onFetch = () => {
    assert.equal(save(context, 1202, { ...doc, name: 'Concurrent edit' }).ok, true);
  };
  const conflicted = context.saveDocument({
    requestId: requestId(1203),
    record: { ...doc, name: 'Stale upload' },
    attachment: { action: 'replace', name: 'conflict.pdf', base64: pdf },
  });
  assert.equal(conflicted.ok, false);
  assert.equal(conflicted.error.code, 'CONFLICT');
  const conflictFile = storedFiles().find(file => file.name === 'conflict.pdf');
  assert.ok(conflictFile);
  assert.equal(conflictFile.trashed, true);
  assert.equal(ledgerFileIds().includes(conflictFile.id), false);

  // Failure before the pending audit is durable (duplicate documentNumber) also rolls back.
  onFetch = () => {
    assert.equal(save(context, 1204, draft({ documentNumber: 'DOC-DUP', name: 'Number owner' })).ok, true);
  };
  const duplicate = context.saveDocument({
    requestId: requestId(1205),
    record: draft({ documentNumber: 'DOC-DUP', name: 'Duplicate upload' }),
    attachment: { action: 'replace', name: 'duplicate.pdf', base64: pdf },
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error.code, 'DUPLICATE_DOCUMENT_NUMBER');
  const duplicateFile = storedFiles().find(file => file.name === 'duplicate.pdf');
  assert.ok(duplicateFile);
  assert.equal(duplicateFile.trashed, true);
  assert.equal(ledgerFileIds().includes(duplicateFile.id), false);

  // Failure on setValues AFTER the pending AuditLog row is persisted must keep the uploaded file and ledger row.
  const setValuesRequest = {
    requestId: requestId(1206),
    record: draft({ documentNumber: 'DOC-OK', name: 'Committed after setValues timeout' }),
    attachment: { action: 'replace', name: 'committed.pdf', base64: pdf },
  };
  context.afterWrite = (name, row) => {
    if (name === 'AuditLog' && tables.AuditLog[row - 1]?.[0] === setValuesRequest.requestId) {
      context.afterWrite = undefined;
      throw new Error('setValues timeout after the pending row persisted');
    }
  };
  const setValuesTimedOut = context.saveDocument(setValuesRequest);
  assert.equal(setValuesTimedOut.ok, false);
  assert.equal(setValuesTimedOut.error.code, 'WRITE_FAILED');
  assert.equal(tables.AuditLog.find(row => row[0] === setValuesRequest.requestId)[2], 'pending:create');
  const committedFile = storedFiles().find(file => file.name === 'committed.pdf');
  assert.ok(committedFile);
  assert.notEqual(committedFile.trashed, true);
  assert.ok(ledgerFileIds().includes(committedFile.id));
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(tables.AuditLog.find(row => row[0] === setValuesRequest.requestId)[2], 'create');
  assert.ok(context.getBootstrap().data.records.some(record => record.name === 'Committed after setValues timeout'));
  const retriedSetValues = context.saveDocument(setValuesRequest);
  assert.equal(retriedSetValues.ok, true);
  assert.equal(retriedSetValues.data.record.id, tables.AuditLog.find(row => row[0] === setValuesRequest.requestId)[1]);
  assert.notEqual(committedFile.trashed, true);
  assert.ok(ledgerFileIds().includes(committedFile.id));

  // Failure on SpreadsheetApp.flush() after the pending AuditLog row persisted also preserves the file and journal.
  const flushRequest = {
    requestId: requestId(1207),
    record: draft({ documentNumber: 'DOC-THROW', name: 'Committed after flush timeout' }),
    attachment: { action: 'replace', name: 'committed-throw.pdf', base64: pdf },
  };
  const originalFlush = context.SpreadsheetApp.flush;
  context.SpreadsheetApp.flush = () => {
    if (tables.AuditLog.some(row => row[0] === flushRequest.requestId && row[2] === 'pending:create')) {
      context.SpreadsheetApp.flush = originalFlush;
      throw new Error('flush timeout after the pending row persisted');
    }
  };
  const flushTimedOut = context.saveDocument(flushRequest);
  assert.equal(flushTimedOut.ok, false);
  assert.equal(flushTimedOut.error.code, 'WRITE_FAILED');
  assert.equal(tables.AuditLog.find(row => row[0] === flushRequest.requestId)[2], 'pending:create');
  const throwFile = storedFiles().find(file => file.name === 'committed-throw.pdf');
  assert.ok(throwFile);
  assert.notEqual(throwFile.trashed, true);
  assert.ok(ledgerFileIds().includes(throwFile.id));
  assert.equal(context.getBootstrap().ok, true);
  const throwRecord = context.getBootstrap().data.records.find(record => record.name === 'Committed after flush timeout');
  assert.ok(throwRecord);
  assert.equal(tables.AuditLog.find(row => row[0] === flushRequest.requestId)[2], 'create');
  assert.equal(context.saveDocument(flushRequest).data.record.id, throwRecord.id);

  // A renewal flush failure after its pending journal also keeps the new round's attachment.
  const renewRequest = {
    requestId: requestId(1208),
    id: throwRecord.id,
    revision: throwRecord.revision,
    record: draft({ endDate: '2028-06-05', name: 'Renewed during flush timeout', documentNumber: 'DOC-THROW' }),
    attachment: { action: 'replace', name: 'renewed-throw.pdf', base64: pdf },
  };
  context.SpreadsheetApp.flush = () => {
    if (tables.AuditLog.some(row => row[0] === renewRequest.requestId && row[2] === 'pending:renew')) {
      context.SpreadsheetApp.flush = originalFlush;
      throw new Error('renew flush timeout after the pending row persisted');
    }
  };
  const renewFlushed = context.renewDocument(renewRequest);
  assert.equal(renewFlushed.ok, false);
  assert.equal(renewFlushed.error.code, 'WRITE_FAILED');
  const renewFile = storedFiles().find(file => file.name === 'renewed-throw.pdf');
  assert.ok(renewFile);
  assert.notEqual(renewFile.trashed, true);
  assert.ok(ledgerFileIds().includes(renewFile.id));
  assert.equal(context.getBootstrap().ok, true);
  const renewed = context.getBootstrap().data.records.find(record => record.name === 'Renewed during flush timeout');
  assert.ok(renewed);
  assert.equal(renewed.attachment.name, 'renewed-throw.pdf');
  assert.equal(context.renewDocument(renewRequest).data.record.id, renewed.id);
});
test('bootstrap reports privacy-safe notificationHealth counts and degrades gracefully on broken NotificationJobs', () => {
  const today = '2027-05-06';
  const { context } = environment({
    email: 'editor@example.com',
    editors: ['editor@example.com'],
    properties: {
      DOCDUE_NOTIFICATION_TRIGGER_UID: 'trig-1',
      DOCDUE_NOTIFICATION_RUN_STARTED: today,
      DOCDUE_NOTIFICATION_RUN_FINISHED: today,
    },
    alter: t => {
      // Accepted today (Bangkok 08:15 = UTC 01:15)
      t.NotificationJobs.push(['j-today', 'doc-1', 1, 30, 'r-1', '2027-05-06', 'accepted', 'k1', 1, '2027-05-06T01:15:00.000Z', '2027-05-06T01:15:05.000Z', '', '', '', 1, 'email']);
      // Accepted yesterday (Bangkok 23:30 May 5 = UTC 16:30 May 5)
      t.NotificationJobs.push(['j-prev', 'doc-1', 1, 7, 'r-1', '2027-05-05', 'accepted', 'k2', 1, '2027-05-05T16:30:00.000Z', '2027-05-05T16:30:05.000Z', '', '', '', 1, 'email']);
      // Legacy LINE accepted today should NOT count as email sentToday
      t.NotificationJobs.push(['j-line', 'doc-1', 1, 15, 'r-1', '2027-05-06', 'accepted', 'k3', 1, '2027-05-06T01:10:00.000Z', '2027-05-06T01:10:05.000Z', '', '', '', 1, 'line']);
      // Attention states: needs_review, stuck sending, needs_fix, pending
      t.NotificationJobs.push(['j-rev', 'doc-2', 1, 30, 'r-2', '2027-05-06', 'needs_review', 'k4', 1, '', '', 'MAIL_RESULT_UNKNOWN', '', '', 1, 'email']);
      t.NotificationJobs.push(['j-send', 'doc-3', 1, 30, 'r-2', '2027-05-06', 'sending', 'k5', 1, '', '', '', '', '', 1, 'email']);
      t.NotificationJobs.push(['j-fix', 'doc-4', 1, 7, 'r-3', '2027-05-06', 'needs_fix', 'k6', 0, '', '', 'MAIL_QUOTA_EXCEEDED', '', '', 0, 'email']);
      t.NotificationJobs.push(['j-pend', 'doc-5', 1, 7, 'r-1', '2027-05-06', 'pending', '', 0, '', '', '', '', '', 0, 'email']);
    },
  });
  // Freeze Date inside context to 2027-05-06 02:00 UTC (09:00 Bangkok)
  const fixedNow = Date.parse('2027-05-06T02:00:00Z');
  const RealDate = Date;
  context.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [fixedNow])); }
    static now() { return fixedNow; }
  };
  const boot = context.getBootstrap();
  assert.equal(boot.ok, true, JSON.stringify(boot));
  assert.deepEqual({ ...boot.data.notificationHealth }, {
    available: true,
    today: '2027-05-06',
    runState: 'finished',
    triggerConfigured: true,
    sentToday: 1,
    needsReview: 2,
    needsFix: 1,
    pending: 1,
  });
  // Verify no document IDs or emails leak in notificationHealth
  assert.doesNotMatch(JSON.stringify(boot.data.notificationHealth), /doc-1|doc-2|@/);

  // Broken NotificationJobs header must degrade gracefully without breaking bootstrap
  const broken = environment({
    alter: t => { t.NotificationJobs[0][15] = 'corrupted-col'; },
  });
  const degraded = broken.context.getBootstrap();
  assert.equal(degraded.ok, true, JSON.stringify(degraded));
  assert.equal(degraded.data.notificationHealth.available, false);
});

test('bootstrap notification health still works when CacheService is unavailable', () => {
  const { context } = environment();
  delete context.CacheService;
  const result = context.getBootstrap();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.data.notificationHealth.available, true);
});

test('in-lock table cache and schema-ready flag cut redundant Sheets reads while preserving between-call freshness and readback safety', () => {
  const { context, tables, reads, properties } = environment();
  // First bootstrap populates DOCDUE_SCHEMA_READY_V1
  const first = context.getBootstrap();
  assert.equal(first.ok, true);
  assert.ok(properties.DOCDUE_SCHEMA_READY_V1);

  // Steady-state bootstrap should read each needed sheet at most once (AuditLog, Branches, Recipients, Documents, NotificationJobs = 5)
  const beforeBootReads = reads();
  const second = context.getBootstrap();
  assert.equal(second.ok, true);
  const bootReads = reads() - beforeBootReads;
  assert.ok(bootReads <= 5, `Expected <= 5 sheet lookups on steady-state bootstrap, got ${bootReads}`);

  // Steady-state saveDocument should reuse cached sheets/tables inside the lock (<= 5 sheet lookups total)
  const beforeSaveReads = reads();
  const saved = save(context, 990, draft({ name: 'Fast Save Doc', documentNumber: 'FAST-01' }));
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const saveReads = reads() - beforeSaveReads;
  assert.ok(saveReads <= 5, `Expected <= 5 sheet lookups on steady-state saveDocument, got ${saveReads}`);

  // Direct between-call edit in Google Sheets must NOT be masked by cache
  tables.Documents[1][3] = 'Manually Edited Directly';
  const afterManual = context.getBootstrap();
  assert.equal(afterManual.ok, true);
  assert.equal(afterManual.data.records[0].name, 'Manually Edited Directly');

  // Single-row readback must catch corrupted write immediately
  const originalOpen = context.SpreadsheetApp.openById;
  context.SpreadsheetApp.openById = id => {
    const book = originalOpen(id);
    const getSheet = book.getSheetByName.bind(book);
    return {
      ...book,
      getSheetByName(name) {
        const s = getSheet(name);
        if (!s || name !== 'Documents') return s;
        const origGetRange = s.getRange.bind(s);
        return {
          ...s,
          getRange(row, col, h, w) {
            const r = origGetRange(row, col, h, w);
            return {
              ...r,
              setValues(values) {
                const corrupted = values.map(v => v.slice());
                corrupted[0][3] = 'CORRUPTED_BY_SHEETS';
                return r.setValues(corrupted);
              },
            };
          },
        };
      },
    };
  };
  const failed = save(context, 991, draft({ name: 'Should Fail Readback', documentNumber: 'FAST-02' }));
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'WRITE_FAILED');
});

test('doGet injects DOCDUE_APP_URL for standalone attachment route when service URL is available', () => {
  const { context } = environment();
  context.HtmlService.createHtmlOutputFromFile = fileName => {
    const out = { fileName, html: '<html><head></head><body></body></html>', getContent() { return this.html; }, setContent(v) { this.html = v; return this; }, setTitle() { return this; }, addMetaTag() { return this; } };
    return out;
  };
  context.ScriptApp.getService = () => ({ getUrl: () => 'https://script.google.com/macros/s/test-url/exec' });
  const page = context.doGet({ parameter: { attachment: 'doc-123' } });
  assert.match(page.html, /DOCDUE_ATTACHMENT_ID="doc-123"/);
  assert.match(page.html, /DOCDUE_APP_URL="https:\/\/script\.google\.com\/macros\/s\/test-url\/exec"/);
});

function attachArchiveMock(context) {
  const archiveBooks = new Map();
  const createdNames = [];
  let seq = 1;
  const origOpen = context.SpreadsheetApp.openById;
  function makeBook(id, name) {
    const sheets = { Sheet1: [] };
    const book = {
      id,
      name,
      timeZone: 'Asia/Bangkok',
      sheets,
      corruptReadbackFor: null,
      getId: () => id,
      getName: () => name,
      setSpreadsheetTimeZone(tz) { this.timeZone = tz; },
      getSpreadsheetTimeZone() { return this.timeZone; },
      getSheetByName: sName => (sheets[sName] ? makeSheet(sName) : null),
      insertSheet(sName) { sheets[sName] = []; return makeSheet(sName); },
    };
    function makeSheet(sName) {
      let currentName = sName;
      return {
        setName(nextName) { sheets[nextName] = sheets[currentName]; delete sheets[currentName]; currentName = nextName; return this; },
        setFrozenRows() {},
        getLastColumn: () => sheets[currentName][0]?.length || 0,
        getLastRow: () => {
          const rows = sheets[currentName];
          for (let index = rows.length; index > 0; index--) {
            if (Array.isArray(rows[index - 1]) && rows[index - 1].some(value => value !== '' && value !== null && value !== undefined)) return index;
          }
          return 0;
        },
        getMaxRows: () => Math.max(1000, sheets[currentName].length + 100),
        insertRowsAfter() {},
        getRange: (row, column, height, width) => ({
          getValues: () => {
            const slice = sheets[currentName].slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width));
            if (book.corruptReadbackFor === currentName && row > 1) {
              return slice.map(r => ['CORRUPTED_KEY', ...r.slice(1)]);
            }
            return slice;
          },
          clearContent() { sheets[currentName].splice(row - 1, height); },
          setValues(values) {
            values.forEach((vals, offset) => {
              const target = sheets[currentName][row - 1 + offset] ||= Array(sheets[currentName][0]?.length || width).fill('');
              vals.forEach((val, idx) => {
                target[column - 1 + idx] = typeof val === 'string' && val.startsWith("'") ? val.slice(1) : val;
              });
            });
          },
        }),
      };
    }
    archiveBooks.set(id, book);
    return book;
  }
  context.SpreadsheetApp.create = name => {
    createdNames.push(name);
    return makeBook(`archive-book-${seq++}`, name);
  };
  context.SpreadsheetApp.openById = id => (archiveBooks.has(id) ? archiveBooks.get(id) : origOpen(id));
  return { archiveBooks, createdNames, makeBook };
}

test('compactSheetRows_ rewrites all remaining rows atomically without clearContent', () => {
  const iso = '2026-01-01T00:00:00.000Z';
  const { context, tables, writes, clears } = environment({
    alter: t => {
      t.AuditLog.push(
        ['audit-1', 'doc-1', 'create', '', '{}', 'owner@example.com', iso],
        ['audit-2', 'doc-1', 'update', '', '{}', 'owner@example.com', iso],
        ['audit-3', 'doc-1', 'update', '', '{}', 'owner@example.com', iso],
        ['audit-4', 'doc-1', 'update', '', '{}', 'owner@example.com', iso],
      );
    },
  });
  const book = context.SpreadsheetApp.openById();
  const sheet = book.getSheetByName('AuditLog');
  const writeStart = writes.length;
  context.compactSheetRows_(book, sheet, 'AuditLog', [tables.AuditLog[1], tables.AuditLog[3]]);
  assert.deepEqual(writes.slice(writeStart), [{ name: 'AuditLog', row: 2, column: 1 }]);
  assert.deepEqual(clears, []);
  assert.equal(sheet.getLastRow(), 3);
  assert.deepEqual(tables.AuditLog.slice(1).map(row => row[0]).filter(Boolean), ['audit-1', 'audit-3']);
  assert.deepEqual(tables.AuditLog[3], Array(tables.AuditLog[0].length).fill(''));
  assert.deepEqual(tables.AuditLog[4], Array(tables.AuditLog[0].length).fill(''));
});

test('compactSheetRows_ clears all data rows in one write and is a no-op on an empty table', () => {
  const iso = '2026-01-01T00:00:00.000Z';
  const { context, tables, writes } = environment({
    alter: t => {
      for (let index = 1; index <= 4; index++) {
        t.AuditLog.push([`audit-${index}`, 'doc-1', 'update', '', '{}', 'owner@example.com', iso]);
      }
    },
  });
  const book = context.SpreadsheetApp.openById();
  const sheet = book.getSheetByName('AuditLog');
  let maxRows = 3;
  const order = [];
  sheet.getMaxRows = () => maxRows;
  sheet.insertRowsAfter = (after, count) => { order.push(['insert', after, count]); maxRows += count; };
  const getRange = sheet.getRange.bind(sheet);
  sheet.getRange = (...args) => {
    const range = getRange(...args);
    const setValues = range.setValues.bind(range);
    range.setValues = values => { order.push(['set', args[0], values.length]); return setValues(values); };
    return range;
  };
  const before = writes.length;
  context.compactSheetRows_(book, sheet, 'AuditLog', []);
  assert.deepEqual(order, [['insert', 3, 2], ['set', 2, 4]]);
  assert.deepEqual(writes.slice(before), [{ name: 'AuditLog', row: 2, column: 1 }]);
  assert.equal(sheet.getLastRow(), 1);
  assert.deepEqual(tables.AuditLog[0], Array.from(context.DOCDUE_SCHEMA_.AuditLog));
  assert.ok(tables.AuditLog.slice(1).every(row => Array.isArray(row) && row.every(value => value === '')));

  const empty = environment();
  const emptyBook = empty.context.SpreadsheetApp.openById();
  const emptySheet = emptyBook.getSheetByName('AuditLog');
  const emptyBefore = empty.writes.length;
  empty.context.compactSheetRows_(emptyBook, emptySheet, 'AuditLog', []);
  assert.equal(empty.writes.length, emptyBefore);
  assert.equal(emptySheet.getLastRow(), 1);
});

test('sheetValue_ escapes leading whitespace and formula prefixes like attachment ledger text', () => {
  const { context } = environment();
  for (const value of [' =1+1', '\t=1', '\r=1', '-1', '+1', '@name', "'quoted"]) {
    assert.equal(context.sheetValue_(value, false), "'" + value);
  }
  assert.equal(context.sheetValue_(1234, false), 1234);
});

test('archiveOldLogs_ defers before compacting when the execution budget is exhausted', () => {
  const oldIso = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const { context, tables } = environment({
    alter: t => { t.AuditLog.push(['audit-budget', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]); },
  });
  attachArchiveMock(context);
  const result = context.archiveOldLogs_({ deadline: Date.now() - 1 });
  assert.equal(result.ok, true);
  assert.equal(result.deferred, true);
  assert.equal(result.status, 'deferred');
  assert.equal(tables.AuditLog.length, 2);
});

test('archiveOldLogs_ is lazy when no rows qualify and supports dryRun', () => {
  const { context, properties } = environment();
  const { createdNames } = attachArchiveMock(context);
  const dry = context.archiveOldLogs_({ dryRun: true });
  assert.equal(dry.ok, true);
  assert.equal(dry.dryRun, true);
  assert.equal(dry.archivedTotal, 0);
  assert.equal(createdNames.length, 0);

  const idle = context.archiveOldLogs_();
  assert.equal(idle.ok, true);
  assert.equal(idle.status, 'idle');
  assert.equal(idle.archivedTotal, 0);
  assert.equal(createdNames.length, 0);
  assert.ok(properties.DOCDUE_ARCHIVE_LAST_CHECK);
});

test('archiveOldLogs_ safely archives old completed logs and payload parts while protecting active dedupe jobs, unresolved jobs, pending audits, today rows, and Documents', () => {
  const now = new Date();
  const oldIso = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const oldDay = oldIso.slice(0, 10);
  const recentIso = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000).toISOString();
  const todayIso = now.toISOString();
  const livePayloadJson = JSON.stringify({ request: { id: 'doc-active' }, document: { id: 'doc-active', seriesId: 'series-a' } });
  const oldPayloadJson = JSON.stringify({ request: { id: 'doc-closed' }, document: { id: 'doc-closed', seriesId: 'series-c' } });
  const livePayloadHash = createHash('sha256').update(livePayloadJson, 'utf8').digest('hex');
  const oldPayloadHash = createHash('sha256').update(oldPayloadJson, 'utf8').digest('hex');
  const oldPartKey = 'a-audit-old-after';
  const livePartKey = 'a-audit-conflict-after';
  const oldPartMarker = `docdue-parts:v1:1:${oldPayloadHash}:${oldPartKey}`;
  const livePartMarker = `docdue-parts:v1:1:${livePayloadHash}:${livePartKey}`;

  const { context, tables } = environment({
    alter: t => {
      // Active doc (rev 2) + archived doc
      t.Documents.push(
        ['doc-active', 'series-a', '', 'Active Contract', 'Detail', 'branch-nav', '2025-01-01', '2026-12-31', true, '[30]', '["rec-1"]', 'active', 1, oldIso, 'owner@example.com', oldIso, 'owner@example.com', 'Co A', 'DOC-A', 2, 'dated', '', '', '', '', ''],
        ['doc-closed', 'series-c', '', 'Closed Contract', 'Detail', 'branch-nav', '2024-01-01', '2025-01-01', false, '[]', '[]', 'archived', 1, oldIso, 'owner@example.com', oldIso, 'owner@example.com', 'Co C', 'DOC-C', 1, 'dated', '', '', '', '', 'done'],
      );
      t.NotificationJobs.push(
        // MUST BE KEPT: active doc matching current scheduleRevision (2) even though old -> prevents duplicate send!
        ['job-active-dedupe', 'doc-active', 2, 30, 'rec-1', oldDay, 'accepted', 'rk-1', 1, oldIso, oldIso, '', oldIso, 'h1', 1, 'email'],
        // MUST BE ARCHIVED: active doc OLD scheduleRevision (1)
        ['job-old-sched', 'doc-active', 1, 30, 'rec-1', oldDay, 'accepted', 'rk-2', 1, oldIso, oldIso, '', oldIso, 'h2', 1, 'email'],
        // MUST BE ARCHIVED: archived doc completed old job
        ['job-closed-old', 'doc-closed', 1, 30, 'rec-1', oldDay, 'accepted', 'rk-3', 1, oldIso, oldIso, '', oldIso, 'h3', 1, 'email'],
        // MUST BE KEPT: unresolved needs_review even though old
        ['job-needs-review', 'doc-closed', 1, 14, 'rec-1', oldDay, 'needs_review', 'rk-4', 1, oldIso, '', 'MAIL_RESULT_UNKNOWN', oldIso, 'h4', 1, 'email'],
        // MUST BE KEPT: today's accepted job
        ['job-today', 'doc-closed', 1, 7, 'rec-1', todayIso.slice(0, 10), 'accepted', 'rk-5', 1, todayIso, todayIso, '', todayIso, 'h5', 1, 'email'],
      );
      t.NotificationAttempts.push(
        // MUST BE KEPT: belongs to live job-active-dedupe
        ['job-active-dedupe', oldIso, 'accepted', '', 1, oldIso],
        // MUST BE ARCHIVED: belongs to archived job-closed-old
        ['job-closed-old', oldIso, 'accepted', '', 1, oldIso],
        // MUST BE KEPT: still sending
        ['job-orphan-sending', oldIso, 'sending', '', 1, ''],
      );
      t.AuditLog.push(
        // MUST BE ARCHIVED: finalized old audit with payload part
        ['audit-old', 'doc-closed', 'update', '', oldPartMarker, 'owner@example.com', oldIso],
        // MUST BE KEPT: unresolved conflict write even if old (keeps payload part alive too)
        ['audit-conflict', 'doc-active', 'conflict:update', '', livePartMarker, 'owner@example.com', oldIso],
        // MUST BE KEPT: uncertain email test even if old
        ['audit-uncertain-mail', '', 'email-test-unknown', '', '{"recipientId":"rec-1","state":"unknown"}', 'owner@example.com', oldIso],
        // MUST BE KEPT: recent finalized audit
        ['audit-recent', 'doc-active', 'update', '', '{}', 'owner@example.com', recentIso],
      );
      t.DocumentPayloadParts = [
        ['payloadKey', 'partIndex', 'data'],
        [oldPartKey, 0, '~' + oldPayloadJson],
        [livePartKey, 0, '~' + livePayloadJson],
        ['h-already-orphan', 0, '~orphan'],
      ];
    },
  });
  const { archiveBooks, createdNames } = attachArchiveMock(context);
  const res = context.archiveOldLogs_();
  assert.equal(res.ok, true);
  assert.equal(res.status, 'archived');
  assert.equal(createdNames.length, 1);
  assert.match(createdNames[0], /^DocDue-Archive-\d{4}$/);
  assert.equal(res.byTable.NotificationJobs, 2);
  assert.equal(res.byTable.NotificationAttempts, 1);
  assert.equal(res.byTable.AuditLog, 1);
  assert.equal(res.byTable.DocumentPayloadParts, 2); // oldPartKey + h-already-orphan pruned

  // Documents completely untouched
  assert.equal(tables.Documents.length, 3);
  // Protected rows remain in main sheet
  assert.deepEqual(persistedIds(tables.NotificationJobs), ['job-active-dedupe', 'job-needs-review', 'job-today']);
  assert.deepEqual(persistedIds(tables.NotificationAttempts), ['job-active-dedupe', 'job-orphan-sending']);
  assert.deepEqual(persistedIds(tables.AuditLog), ['audit-conflict', 'audit-uncertain-mail', 'audit-recent']);
  assert.deepEqual(persistedIds(tables.DocumentPayloadParts), [livePartKey]);

  // Archive book has exact archived rows + archived payload part
  const book = Array.from(archiveBooks.values())[0];
  assert.deepEqual(persistedIds(book.sheets.NotificationJobs), ['job-old-sched', 'job-closed-old']);
  assert.deepEqual(persistedIds(book.sheets.NotificationAttempts), ['job-closed-old']);
  assert.deepEqual(persistedIds(book.sheets.AuditLog), ['audit-old']);
  assert.deepEqual(persistedIds(book.sheets.DocumentPayloadParts), [oldPartKey]);
});

test('archiveOldLogs_ aborts without pruning on archive verification failure and is idempotent on retry', () => {
  const oldIso = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const { context, tables } = environment({
    alter: t => {
      t.AuditLog.push(['audit-1', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]);
      t.AuditLog.push(['audit-2', 'doc-2', 'update', '', '{}', 'owner@example.com', oldIso]);
    },
  });
  const { archiveBooks } = attachArchiveMock(context);
  const origCreate = context.SpreadsheetApp.create;
  context.SpreadsheetApp.create = name => {
    const b = origCreate(name);
    b.corruptReadbackFor = 'AuditLog';
    return b;
  };
  assert.throws(() => context.archiveOldLogs_(), { safeCode: 'ARCHIVE_VERIFY_FAILED' });
  // Main AuditLog MUST NOT have lost any row!
  assert.equal(tables.AuditLog.length, 3);

  // Now fix readback corruption and retry — archive book already has audit-1 & audit-2 from the failed attempt,
  // so retry must deduplicate (no duplicate rows in archive book) and cleanly prune main AuditLog!
  const book = Array.from(archiveBooks.values())[0];
  book.corruptReadbackFor = null;
  const retried = context.archiveOldLogs_();
  assert.equal(retried.ok, true);
  assert.equal(persistedRows(tables.AuditLog).length, 1); // header only
  assert.deepEqual(book.sheets.AuditLog.slice(1).map(r => r[0]), ['audit-1', 'audit-2']);
});

test('archiveOldLogs_ tightens retention to 90 days at 75% pressure and rolls over yearly archive book at capacity', () => {
  const now = new Date();
  const day120 = new Date(now.getTime() - 120 * 24 * 60 * 60 * 1000).toISOString();
  const day30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now).slice(0, 4);

  const { context, tables, properties } = environment({
    alter: t => {
      // Fill AuditLog to 7500 rows (75% pressure): 7498 recent + 2 rows aged 120 days
      t.AuditLog.push(['audit-120a', 'doc-1', 'update', '', '{}', 'owner@example.com', day120]);
      t.AuditLog.push(['audit-120b', 'doc-1', 'update', '', '{}', 'owner@example.com', day120]);
      for (let i = 0; i < 7498; i++) {
        t.AuditLog.push([`audit-r-${i}`, 'doc-1', 'update', '', '{}', 'owner@example.com', day30]);
      }
    },
  });
  const { createdNames, makeBook } = attachArchiveMock(context);
  // Pre-seed yearly archive book #1 nearly full (9999 rows in AuditLog) so appending 2 rows must roll over to -2!
  const fullBook = makeBook('full-archive-1', `DocDue-Archive-${year}`);
  fullBook.sheets.AuditLog = [Array.from(context.DOCDUE_SCHEMA_.AuditLog)];
  for (let i = 0; i < 9999; i++) fullBook.sheets.AuditLog.push([`prev-${i}`, '', 'update', '', '{}', 'owner@example.com', day120]);
  properties[`DOCDUE_ARCHIVE_BOOK_${year}`] = JSON.stringify({ id: 'full-archive-1', part: 1, name: `DocDue-Archive-${year}` });

  const res = context.archiveOldLogs_();
  assert.equal(res.ok, true);
  assert.equal(res.underPressure, true);
  assert.equal(res.retentionDays, 90);
  assert.equal(res.byTable.AuditLog, 2);
  assert.equal(res.archiveBookName, `DocDue-Archive-${year}-2`);
  assert.deepEqual(createdNames, [`DocDue-Archive-${year}-2`]);
  assert.equal(persistedRows(tables.AuditLog).length, 7499); // header + 7498 recent rows
});

test('runNotificationTrigger_ runs Auto-Archive once daily after morning completion and bootstrap exposes privacy-safe storageHealth', () => {
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now);
  const oldIso = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const { context, tables, properties } = environment({
    properties: {
      DOCDUE_NOTIFICATION_TRIGGER_UID: 'trigger-1',
      DOCDUE_NOTIFICATION_RUN_STARTED: today,
      DOCDUE_NOTIFICATION_RUN_FINISHED: today,
    },
    alter: t => {
      t.AuditLog.push(['audit-trig-old', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]);
    },
  });
  // Freeze Date at 09:05 Bangkok time so hour >= 8 and finished === today
  const nineAm = new Date(`${today}T02:05:00.000Z`);
  const RealDate = Date;
  context.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [nineAm.getTime()])); }
    static now() { return nineAm.getTime(); }
  };
  const { createdNames } = attachArchiveMock(context);

  // First tick after morning finished runs Auto-Archive
  const rep1 = context.runNotificationTrigger_({ triggerUid: 'trigger-1' });
  assert.equal(rep1.checkDate, today);
  assert.equal(persistedRows(tables.AuditLog).length, 1);
  assert.equal(createdNames.length, 1);
  assert.equal(properties.DOCDUE_ARCHIVE_LAST_CHECK, today);

  // Second tick same day skips Auto-Archive (no extra reads/writes)
  const rep2 = context.runNotificationTrigger_({ triggerUid: 'trigger-1' });
  assert.equal(rep2.checkDate, today);
  assert.equal(createdNames.length, 1);

  // Bootstrap exposes privacy-safe storageHealth without leaking archive spreadsheet ID
  const boot = context.getBootstrap();
  assert.equal(boot.ok, true);
  assert.equal(boot.data.storageHealth.available, true);
  assert.equal(boot.data.storageHealth.autoArchive.lastStatus, 'archived');
  assert.equal(boot.data.storageHealth.autoArchive.lastArchivedTotal, 1);
  assert.equal(boot.data.storageHealth.autoArchive.lastCheckedDay, today);
  assert.doesNotMatch(JSON.stringify(boot.data.storageHealth), /archive-book-1/);
  assert.doesNotMatch(JSON.stringify(boot.data.storageHealth), /test-database/);
});

test('archiveOldLogs_ preserves Date-typed NotificationJobs.dueDate as YYYY-MM-DD and blocks self-archiving', () => {
  const now = new Date();
  const oldIso = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const { context, tables } = environment({
    alter: t => {
      t.Documents.push(['doc-1', 'doc-1', '', 'Doc 1', 'Detail', 'branch-nav', '2026-01-01', '2027-01-01', true, '[30]', '["rec-1"]', 'active', 1, oldIso, 'owner@example.com', oldIso, 'owner@example.com', 'Co', 'D-1', 1, 'dated', '', '', '', '', '']);
      t.Recipients.push(['rec-1', 'User 1', '', true, oldIso, oldIso, 'u1@example.com']);
      t.NotificationJobs.push(
        ['job-old', 'doc-closed', 1, 30, 'rec-1', '2024-01-01', 'accepted', '', 1, oldIso, oldIso, '', '', '', 0, 'email'],
        // Sheets Date for 2026-12-02 00:00 Asia/Bangkok (= 2026-12-01T17:00:00.000Z)
        ['job-keep', 'doc-1', 1, 30, 'rec-1', new Date('2026-12-01T17:00:00.000Z'), 'accepted', '', 1, now.toISOString(), now.toISOString(), '', '', '', 0, 'email'],
      );
    },
  });
  attachArchiveMock(context);
  const res = context.archiveOldLogs_();
  assert.equal(res.ok, true);
  assert.equal(tables.NotificationJobs[1][5], '2026-12-02');
  const hist = context.getDocumentHistory({ id: 'doc-1' });
  assert.equal(hist.ok, true);
  assert.equal(hist.data.notifications[0].dueDate, '2026-12-02');

  // Self-archive protection: DOCDUE_ARCHIVE_SPREADSHEET_ID === SPREADSHEET_ID must fail closed without deleting rows
  const selfEnv = environment({
    properties: { DOCDUE_ARCHIVE_SPREADSHEET_ID: 'test-database' },
    alter: t => { t.AuditLog.push(['audit-old-self', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]); },
  });
  assert.throws(() => selfEnv.context.archiveOldLogs_(), { safeCode: 'ARCHIVE_CONFIG_INVALID' });
  assert.equal(selfEnv.tables.AuditLog.length, 2);
});

test('storageHealth_ seeds aux counts on first bootstrap, runEmailTestTrigger_ handles Date at, trimmed branches work, and attachment ledger prefixes formula strings', async () => {
  const now = new Date();
  const iso = now.toISOString();
  const { context, properties } = environment({
    alter: t => {
      t.Branches.push(['branch-trim', 'ระยอง ', true, '', '']);
      for (let i = 0; i < 12; i++) {
        t.NotificationAttempts.push([`job-${i}`, iso, 'accepted', '', 1, iso]);
      }
    },
  });
  const boot = context.getBootstrap();
  assert.equal(boot.ok, true);
  assert.equal(boot.data.storageHealth.tables.NotificationAttempts.used, 12);
  assert.ok(boot.data.branches.includes('ระยอง'));
  const saved = context.saveDocument({
    requestId: '33333333-3333-4333-8333-333333333333',
    record: { name: 'Doc Trim', detail: 'Detail', branch: 'ระยอง', startDate: '2026-01-01', endDate: '2027-01-01', notify: false, reminderDays: [], recipientIds: [] },
  });
  assert.equal(saved.ok, true);

  // runEmailTestTrigger_ matches Date-typed AuditLog.at and survives malformed queue JSON
  const reqId = '44444444-4444-4444-8444-444444444444';
  const recVersion = createHash('sha256').update(JSON.stringify({ id: 'rec-1', name: 'User 1', lineUserId: '', active: true, createdAt: '', updatedAt: '', email: 'u1@example.com' }), 'utf8').digest('hex');
  const sig = JSON.stringify({ recipientId: 'rec-1', acknowledgeUncertainRequestId: '', recipientVersion: recVersion });
  const queueEntry = { id: reqId, actor: 'second@example.com', at: iso, request: sig, recipientId: 'rec-1', channel: 'email' };
  const mailEnv = environment({
    properties: {
      DOCDUE_EMAIL_TEST_TRIGGER_UID: 'trig-mail',
      ['DOCDUE_EMAIL_TEST_QUEUE_' + reqId]: JSON.stringify(queueEntry),
      DOCDUE_EMAIL_TEST_QUEUE_CORRUPT: '{not-json',
    },
    alter: t => {
      t.Recipients.push(['rec-1', 'User 1', '', true, '', '', 'u1@example.com']);
      t.AuditLog.push([reqId, '', 'email-test-queued', '', JSON.stringify({ request: sig, recipientId: 'rec-1', channel: 'email', state: 'queued', errorCode: '' }), 'second@example.com', new Date(iso)]);
    },
  });
  mailEnv.context.ScriptApp.getProjectTriggers = () => [{ getUniqueId: () => 'trig-mail', getHandlerFunction: () => 'runEmailTestTrigger_', getEventType: () => 'CLOCK' }];
  mailEnv.context.runEmailTestTrigger_({ triggerUid: 'trig-mail' });
  assert.equal(mailEnv.mailCalls.length, 1);
  assert.equal(mailEnv.tables.AuditLog[1][2], 'email-test-accepted');

  // attachment-service safeLedgerText_ prefixes formula-like actor and fileId
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const svcCtx = {};
  vm.runInNewContext(serviceSource, svcCtx);
  assert.equal(svcCtx.safeLedgerText_('-drive-id'), "'-drive-id");
  assert.equal(svcCtx.safeLedgerText_('=evil@example.com'), "'=evil@example.com");
  assert.equal(svcCtx.safeLedgerText_('10000000-0000-4000-8000-000000000001'), '10000000-0000-4000-8000-000000000001');

  // maybeRunAutoArchive_ does not lock out same-day retries on transient error, but does on permanent ARCHIVE_CONFIG_INVALID
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now);
  const oldIso = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const retryEnv = environment({
    properties: { DOCDUE_NOTIFICATION_TRIGGER_UID: 'trig-1' },
    alter: t => { t.AuditLog.push(['audit-transient', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]); },
  });
  retryEnv.context.ScriptApp.getProjectTriggers = () => [{ getUniqueId: () => 'trig-1', getHandlerFunction: () => 'runNotificationTrigger_', getEventType: () => 'CLOCK' }];
  retryEnv.context.SpreadsheetApp.create = () => { throw new Error('Transient 503'); };
  retryEnv.context.maybeRunAutoArchive_(retryEnv.context.PropertiesService.getScriptProperties(), { triggerUid: 'trig-1' }, today);
  assert.equal(retryEnv.properties.DOCDUE_ARCHIVE_LAST_CHECK, undefined);
});

test('session-38 hardening: activeCache_ V8 proxy identity, over-limit payloadParts/AuditLog recovery, archive config validation, and extended safeLedgerText_', async () => {
  // H1: activeCache_ matches distinct sheet.getParent() wrapper proxy with same getId()
  const now = new Date();
  const iso = now.toISOString();
  const { context: proxyCtx, tables: proxyTables } = environment({
    alter: t => {
      t.Documents.push([
        'doc-proxy', 'doc-proxy', '', 'Proxy Doc', 'Detail', 'branch-nav', '2026-01-01', '2027-01-01',
        true, '[30]', '["rec-1"]', 'active', 1, iso, 'owner@example.com', iso, 'owner@example.com', '', '', 1, 'dated', '', '', '', '', '',
      ]);
      t.Recipients.push(['rec-1', 'User 1', '', true, iso, iso, 'u1@example.com']);
      t.NotificationJobs.push(['job-proxy', 'doc-proxy', 1, 30, 'rec-1', '2026-12-02', 'pending', 'req-j1', 0, '', '', '', '', '', 0, 'email']);
    },
  });
  const origOpenById = proxyCtx.SpreadsheetApp.openById;
  proxyCtx.SpreadsheetApp.openById = id => {
    const book = origOpenById(id);
    if (typeof book.getId !== 'function') book.getId = () => id;
    const origGetSheet = book.getSheetByName.bind(book);
    book.getSheetByName = name => {
      const sheet = origGetSheet(name);
      if (!sheet) return null;
      return { ...sheet, getParent: () => ({ ...book }) };
    };
    return book;
  };
  const updated = proxyCtx.saveDocument({
    requestId: '55555555-5555-4555-8555-555555555555',
    record: {
      id: 'doc-proxy', revision: 1, name: 'Proxy Doc', detail: 'Detail', branch: 'นวนคร',
      startDate: '2026-01-01', endDate: '2027-01-01', notify: false, reminderDays: [], recipientIds: [],
    },
  });
  assert.equal(updated.ok, true);
  assert.equal(proxyTables.NotificationJobs[1][6], 'cancelled');
  // Must NOT return stale notificationHealth.pending === 1 from un-invalidated cache!
  assert.equal(proxyCtx.getSystemHealth().data.notificationHealth.pending, 0);

  // M2A: archiveOldLogs_ succeeds even when DocumentPayloadParts exceeds DOCDUE_ROW_LIMIT_ + 1
  const oldIso = new Date(now.getTime() - 400 * 24 * 60 * 60 * 1000).toISOString();
  const payloadJson = JSON.stringify({ after: 'x'.repeat(20) });
  const payloadHash = createHash('sha256').update(payloadJson, 'utf8').digest('hex');
  const partKey = 'a-audit-over-part-after';
  const partMarker = `docdue-parts:v1:1:${payloadHash}:${partKey}`;
  const overPartsEnv = environment({
    alter: t => {
      t.AuditLog.push(['audit-over-part', 'doc-1', 'update', '', partMarker, 'owner@example.com', oldIso]);
      t.DocumentPayloadParts = [['payloadKey', 'partIndex', 'data'], [partKey, 0, '~' + payloadJson]];
      for (let i = 0; i < 10002; i++) {
        t.DocumentPayloadParts.push([`orphan-${i}`, 0, '~x']);
      }
    },
  });
  attachArchiveMock(overPartsEnv.context);
  const partsRes = overPartsEnv.context.archiveOldLogs_();
  assert.equal(partsRes.ok, true);
  assert.equal(partsRes.byTable.AuditLog, 1);
  assert.ok(partsRes.byTable.DocumentPayloadParts >= 1);

  // M2B: runNotificationTrigger_ triggers Auto-Archive & records failed status when AuditLog exceeds DOCDUE_ROW_LIMIT_ + 1
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now);
  const overAuditEnv = environment({
    properties: { DOCDUE_NOTIFICATION_TRIGGER_UID: 'trig-over' },
    alter: t => {
      t.AuditLog.push(['audit-old-1', 'doc-1', 'update', '', '{}', 'owner@example.com', oldIso]);
      for (let i = 0; i < 10002; i++) {
        t.AuditLog.push([`audit-fill-${i}`, 'doc-1', 'update', '', '{}', 'owner@example.com', oldIso]);
      }
    },
  });
  overAuditEnv.context.ScriptApp.getProjectTriggers = () => [{ getUniqueId: () => 'trig-over', getHandlerFunction: () => 'runNotificationTrigger_', getEventType: () => 'CLOCK' }];
  attachArchiveMock(overAuditEnv.context);
  const fakeWindowDate = new Date(Date.parse(today + 'T08:15:00+07:00'));
  const OrigDate = overAuditEnv.context.Date;
  overAuditEnv.context.Date = class extends OrigDate {
    constructor(...args) { super(...(args.length ? args : [fakeWindowDate.getTime()])); }
    static now() { return fakeWindowDate.getTime(); }
  };
  assert.throws(() => overAuditEnv.context.runNotificationTrigger_({ triggerUid: 'trig-over' }), { safeCode: 'DATA_LIMIT' });
  assert.equal(overAuditEnv.properties.DOCDUE_NOTIFICATION_LAST_STATUS, `${today}:failed`);
  assert.equal(JSON.parse(overAuditEnv.properties.DOCDUE_ARCHIVE_LAST_RESULT).status, 'archived');
  assert.ok(persistedRows(overAuditEnv.tables.AuditLog).length < 10002);

  // L2: malformed DOCDUE_ARCHIVE_SPREADSHEET_ID fails ARCHIVE_CONFIG_INVALID; stored yearly book owned by another user fails ARCHIVE_CONFIG_INVALID
  const badCfgEnv = environment({
    properties: { DOCDUE_ARCHIVE_SPREADSHEET_ID: 'https://docs.google.com/spreadsheets/d/not-an-id/edit' },
    alter: t => { t.AuditLog.push(['audit-cfg', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]); },
  });
  attachArchiveMock(badCfgEnv.context);
  assert.throws(() => badCfgEnv.context.archiveOldLogs_(), { safeCode: 'ARCHIVE_CONFIG_INVALID' });

  const year = today.slice(0, 4);
  const wrongOwnerEnv = environment({
    properties: { [`DOCDUE_ARCHIVE_BOOK_${year}`]: JSON.stringify({ id: 'foreign-book', part: 1, name: `DocDue-Archive-${year}` }) },
    alter: t => { t.AuditLog.push(['audit-own', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]); },
  });
  const { makeBook } = attachArchiveMock(wrongOwnerEnv.context);
  const foreignBook = makeBook('foreign-book', `DocDue-Archive-${year}`);
  foreignBook.getOwner = () => ({ getEmail: () => 'intruder@example.com' });
  assert.throws(() => wrongOwnerEnv.context.archiveOldLogs_(), { safeCode: 'ARCHIVE_CONFIG_INVALID' });

  // L4: attachment-service safeLedgerText_ prefixes scientific notation, month-name dates, leading space, and preserves normal UUIDs
  const serviceSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const svcCtx = {};
  vm.runInNewContext(serviceSource, svcCtx);
  assert.equal(svcCtx.safeLedgerText_('123e4'), "'123e4");
  assert.equal(svcCtx.safeLedgerText_('Jan-2026'), "'Jan-2026");
  assert.equal(svcCtx.safeLedgerText_(' =1+1'), "' =1+1");
  assert.equal(svcCtx.safeLedgerText_('10000000-0000-4000-8000-000000000001'), '10000000-0000-4000-8000-000000000001');
});

test('save and renew return compact deltas and getSystemHealth returns lazy health', () => {
  const { context, tables } = environment({ alter: t => {
    t.Recipients.push(['person-1', 'ผู้รับ', '', true, '', '', 'person-1@example.com']);
    t.NotificationJobs.push(['job-h', 'doc-1', 1, 7, 'person-1', '2027-06-05', 'pending', '', 0, '', '', '', '', '', 1, 'email']);
  } });
  const created = context.saveDocument({ requestId: requestId(1501), record: draft({ notify: true, recipientIds: ['person-1'] }) });
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(created.data.mode, 'live');
  assert.equal(created.data.operation, 'create');
  assert.equal(created.data.record.revision, 1);
  assert.equal(created.data.records.length, 1);
  assert.equal(created.data.revision, 1);
  assert.equal(typeof created.data.serverTime, 'number');
  assert.match(created.data.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(created.data.branches, undefined);
  const edited = context.saveDocument({ requestId: requestId(1502), record: { ...created.data.record, name: 'Delta edit' } });
  assert.equal(edited.data.operation, 'update');
  assert.equal(edited.data.record.revision, 2);
  const renewed = context.renewDocument({ requestId: requestId(1503), id: edited.data.record.id, revision: 2, record: draft({ endDate: '2028-06-05', notify: false, recipientIds: [] }) });
  assert.equal(renewed.data.operation, 'renew');
  assert.equal(renewed.data.previousId, edited.data.record.id);
  assert.equal(renewed.data.record.revision, 1);
  assert.equal(renewed.data.records[0].id, renewed.data.record.id);
  const closed = context.closeDocument({ requestId: requestId(1504), id: renewed.data.record.id, revision: 1, closeNote: 'Closed delta' });
  assert.equal(closed.data.operation, 'close');
  assert.equal(closed.data.record, null);
  assert.deepEqual(Array.from(closed.data.records), []);
  assert.equal(closed.data.removedId, renewed.data.record.id);
  assert.equal(closed.data.revision, 2);
  assert.equal(tables.NotificationJobs.length, 2);

  const health = context.getSystemHealth();
  assert.equal(health.ok, true, JSON.stringify(health));
  assert.equal(health.data.mode, 'live');
  assert.equal(health.data.notificationHealth.available, true);
  assert.equal(health.data.storageHealth.available, true);
  assert.equal(typeof health.data.serverTime, 'number');
  assert.equal(health.data.records, undefined);
  const denied = environment({ email: 'outsider@example.com' });
  assert.equal(denied.context.getSystemHealth().error.code, 'ACCESS_DENIED');
  assert.equal(denied.reads(), 0);
});

test('timezone is checked once per execution, storage health is cached then invalidated on writes, and lazy health is fresh', () => {
  const { context } = environment();
  const book = context.SpreadsheetApp.openById();
  let zoneCalls = 0;
  book.getSpreadsheetTimeZone = () => { zoneCalls += 1; return 'Asia/Bangkok'; };
  const boot = context.getBootstrap();
  assert.equal(boot.ok, true);
  assert.equal(zoneCalls, 1);
  const before = context.getSystemHealth().data.storageHealth.tables.AuditLog.used;
  assert.equal(before, 0);
  assert.equal(zoneCalls, 2);
  const saved = save(context, 1601, draft());
  assert.equal(saved.ok, true);
  assert.equal(zoneCalls, 3);
  const after = context.getSystemHealth().data.storageHealth.tables.AuditLog.used;
  assert.equal(after, 1);
  assert.equal(zoneCalls, 4);
});

test('Auto-Archive still runs once daily on a deferred (quota) notification run', () => {
  const fixed = Date.parse('2027-05-29T01:15:00Z');
  const oldIso = new Date(fixed - 400 * 24 * 60 * 60 * 1000).toISOString();
  const env = reminders({
    mailQuota: 0,
    alter: t => { t.AuditLog.push(['audit-old-deferred', 'doc-1', 'create', '', '{}', 'owner@example.com', oldIso]); },
  });
  const { createdNames } = attachArchiveMock(env.context);
  env.create();
  env.context.installNotificationTrigger_();
  const report = env.run();
  assert.equal(report.status, 'deferred');
  assert.equal(report.outcomes.deferred, 1);
  assert.equal(env.properties.DOCDUE_ARCHIVE_LAST_CHECK, '2027-05-29');
  assert.equal(createdNames.length, 1);
  const second = env.run('2027-05-29T01:20:00Z');
  assert.equal(second.status, 'deferred');
  assert.equal(createdNames.length, 1);
});

test('stale email-test trigger properties are rejected, repaired, and queued entries expire safely', () => {
  const first = emailTestQueueFixture();
  assert.equal(first.context.sendEmailTest(first.request).data.queued, true);
  const queuedKey = 'DOCDUE_EMAIL_TEST_QUEUE_' + first.request.requestId;
  const queuedAudit = first.tables.AuditLog.find(row => row[0] === first.request.requestId);
  first.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID = 'missing-trigger-uid';
  first.useAccount(first.editors[0]);
  const staleRepeat = first.context.sendEmailTest({ ...first.request, statusOnly: true });
  assert.equal(staleRepeat.error.code, 'MAIL_TEST_QUEUE_UNAVAILABLE');
  assert.equal(first.properties[queuedKey], undefined);
  assert.equal(first.context.sendEmailTest(first.request).error.code, 'MAIL_TEST_QUEUE_UNAVAILABLE');

  const second = emailTestQueueFixture();
  assert.equal(second.context.sendEmailTest(second.request).data.queued, true);
  const secondKey = 'DOCDUE_EMAIL_TEST_QUEUE_' + second.request.requestId;
  second.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID = 'missing-trigger-uid';
  second.useAccount(second.editors[1]);
  const staleQueued = second.context.sendEmailTest({ ...second.request, requestId: requestId(989) });
  assert.equal(staleQueued.error.code, 'MAIL_TEST_QUEUE_UNAVAILABLE');
  assert.equal(second.properties[secondKey], undefined);

  const expired = emailTestQueueFixture();
  assert.equal(expired.context.sendEmailTest(expired.request).data.queued, true);
  const expiredKey = 'DOCDUE_EMAIL_TEST_QUEUE_' + expired.request.requestId;
  const entry = JSON.parse(expired.properties[expiredKey]);
  entry.at = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  expired.properties[expiredKey] = JSON.stringify(entry);
  expired.useAccount(expired.editors[1]);
  const replacement = { ...expired.request, requestId: requestId(990) };
  const accepted = expired.context.sendEmailTest(replacement);
  assert.equal(accepted.ok, true, JSON.stringify(accepted));
  assert.equal(accepted.data.queued, true);
  assert.equal(accepted.data.requestId, replacement.requestId);
  assert.equal(expired.properties[expiredKey], undefined);

  const brokenInstall = emailTestQueueFixture();
  brokenInstall.useAccount('owner@example.com');
  brokenInstall.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID = 'stale-replace-uid';
  brokenInstall.context.ScriptApp.newTrigger = () => { throw new Error('new trigger failed after old triggers removed'); };
  assert.throws(() => brokenInstall.context.installEmailTestTrigger_(), { safeCode: 'NOTIFICATION_FAILED' });
  assert.equal(brokenInstall.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID, undefined);
  assert.equal(brokenInstall.properties.DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT, undefined);
  assert.equal(brokenInstall.triggers.some(trigger => trigger.getHandlerFunction() === 'runEmailTestTrigger_'), false);
  assert.ok(queuedAudit);
});

test('Editor email-test readiness uses trigger heartbeat while owner verifies real triggers', () => {
  const heartbeatKey = 'DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT';

  // Scenario 1: Editor cannot see the owner's trigger, queues via heartbeat, and owner delivery refreshes heartbeat.
  const delivered = emailTestQueueFixture();
  assert.deepEqual(delivered.context.ScriptApp.getProjectTriggers(), []);
  assert.equal(delivered.context.sendEmailTest(delivered.request).data.queued, true);
  assert.equal(delivered.context.sendEmailTest({ ...delivered.request, statusOnly: true }).data.queued, true);
  const previousAt = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  delivered.properties[heartbeatKey] = JSON.stringify({ uid: delivered.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID, at: previousAt });
  delivered.useAccount('owner@example.com');
  assert.equal(delivered.context.runEmailTestTrigger_(delivered.event).processed, 1);
  assert.equal(delivered.mailCalls.length, 1);
  assert.equal(delivered.tables.AuditLog[1][2], 'email-test-accepted');
  const refreshed = JSON.parse(delivered.properties[heartbeatKey]);
  assert.equal(refreshed.uid, delivered.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID);
  assert.ok(Date.parse(refreshed.at) > Date.parse(previousAt));

  // Scenario 2: Mismatched heartbeat uid rejects Editor and deletes the stale queue entry.
  const mismatch = emailTestQueueFixture();
  assert.equal(mismatch.context.sendEmailTest(mismatch.request).data.queued, true);
  mismatch.properties[heartbeatKey] = JSON.stringify({ uid: 'other-trigger-uid', at: new Date().toISOString() });
  const mismatchRepeat = mismatch.context.sendEmailTest({ ...mismatch.request, statusOnly: true });
  assert.equal(mismatchRepeat.error.code, 'MAIL_TEST_QUEUE_UNAVAILABLE');
  assert.equal(mismatch.properties['DOCDUE_EMAIL_TEST_QUEUE_' + mismatch.request.requestId], undefined);

  // Scenario 3: Expired heartbeat (>30 minutes) rejects Editor and deletes the stale queue entry.
  const stale = emailTestQueueFixture();
  assert.equal(stale.context.sendEmailTest(stale.request).data.queued, true);
  stale.properties[heartbeatKey] = JSON.stringify({ uid: stale.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID, at: new Date(Date.now() - 31 * 60 * 1000).toISOString() });
  const staleQueued = stale.context.sendEmailTest({ ...stale.request, requestId: requestId(991) });
  assert.equal(staleQueued.error.code, 'MAIL_TEST_QUEUE_UNAVAILABLE');
  assert.equal(stale.properties['DOCDUE_EMAIL_TEST_QUEUE_' + stale.request.requestId], undefined);

  // Scenario 4: Upgrade transition without heartbeat allows Editor queue; idle owner tick records heartbeat.
  const upgrade = emailTestQueueFixture();
  delete upgrade.properties[heartbeatKey];
  assert.equal(upgrade.context.sendEmailTest(upgrade.request).data.queued, true);
  assert.equal(upgrade.properties[heartbeatKey], undefined);
  const idle = emailTestQueueFixture();
  delete idle.properties[heartbeatKey];
  idle.useAccount('owner@example.com');
  assert.equal(idle.context.runEmailTestTrigger_(idle.event).processed, 0);
  const recorded = JSON.parse(idle.properties[heartbeatKey]);
  assert.equal(recorded.uid, idle.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID);
  assert.ok(Number.isFinite(Date.parse(recorded.at)));

  // Scenario 5: Owner detects a deleted trigger, cleans stale UID + heartbeat, and later Editor calls are rejected.
  const removed = emailTestQueueFixture();
  assert.equal(removed.context.sendEmailTest(removed.request).data.queued, true);
  removed.useAccount('owner@example.com');
  removed.context.ScriptApp.deleteTrigger(removed.triggers.find(trigger => trigger.getHandlerFunction() === 'runEmailTestTrigger_'));
  const ownerSend = removed.context.sendEmailTest({ ...removed.request, requestId: requestId(992) });
  assert.equal(ownerSend.ok, true, JSON.stringify(ownerSend));
  assert.equal(removed.properties.DOCDUE_EMAIL_TEST_TRIGGER_UID, undefined);
  assert.equal(removed.properties[heartbeatKey], undefined);
  removed.useAccount(removed.editors[0]);
  const denied = removed.context.sendEmailTest({ ...removed.request, requestId: requestId(993) });
  assert.equal(denied.error.code, 'MAIL_TEST_QUEUE_UNAVAILABLE');
});

test('recovery markers skip clean scans, self-heal on mismatch, and empty stale markers are cleared', () => {
  const { context, tables, properties } = environment();
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(properties.DOCDUE_RECOVERY_CLEAN_V1, '1');
  const propStore = context.PropertiesService.getScriptProperties();
  let enumerated = 0;
  const originalGetProperties = propStore.getProperties;
  context.PropertiesService = { getScriptProperties: () => ({
    getProperty: name => properties[name],
    setProperty: (name, value) => { properties[name] = value; },
    deleteProperty: name => { delete properties[name]; },
    getProperties: () => { enumerated += 1; return originalGetProperties(); },
  }) };
  const read = context.readTable_;
  const readCounts = {};
  context.readTable_ = (book, name) => { readCounts[name] = (readCounts[name] || 0) + 1; return read(book, name); };
  assert.equal(context.getBootstrap().ok, true);
  assert.equal(readCounts.AuditLog || 0, 0);
  assert.equal(enumerated, 0);

  context.PropertiesService = { getScriptProperties: () => propStore };
  const created = save(context, 1700, draft());
  assert.equal(created.ok, true);
  const record = created.data.record;
  assert.ok(record);
  context.beforeWrite = name => {
    if (name === 'Documents') {
      context.beforeWrite = undefined;
      throw new Error('interrupted update');
    }
  };
  assert.equal(save(context, 1701, { ...record, name: 'recovered by mismatch fallback' }).ok, false);
  assert.equal(tables.AuditLog[2][2], 'pending:update');
  properties.DOCDUE_RECOVERY_PENDING_V1 = JSON.stringify({ requestId: 'mismatched-id', action: 'pending:create', at: '2027-05-29T00:00:00.000Z' });
  const recovered = context.getBootstrap();
  assert.equal(recovered.ok, true);
  assert.equal(recovered.data.records[0].name, 'recovered by mismatch fallback');
  assert.equal(tables.AuditLog[2][2], 'update');
  assert.equal(properties.DOCDUE_RECOVERY_PENDING_V1, undefined);
  assert.equal(properties.DOCDUE_RECOVERY_CLEAN_V1, '1');

  const stale = environment();
  stale.properties.DOCDUE_RECOVERY_PENDING_V1 = '{corrupt-marker';
  stale.properties.DOCDUE_RECOVERY_CONFLICT_V1 = 'stale-conflict';
  assert.equal(stale.context.getBootstrap().ok, true);
  assert.equal(stale.properties.DOCDUE_RECOVERY_PENDING_V1, undefined);
  assert.equal(stale.properties.DOCDUE_RECOVERY_CONFLICT_V1, undefined);
  assert.equal(stale.properties.DOCDUE_RECOVERY_CLEAN_V1, '1');
});

test('DocumentPayloadParts same-lock updates target the real appended physical rows', () => {
  const { context, tables } = environment();
  const book = context.SpreadsheetApp.openById();
  const auth = { email: 'owner@example.com', owner: 'owner@example.com', properties: context.PropertiesService.getScriptProperties(), book };
  const result = context.withDatabaseLock_(auth, function (_, lockedBook) {
    context.payloadPartsSheet_(lockedBook);
    var index = context.payloadPartsIndex_(lockedBook);
    var firstSpec = { key: 'h-' + '1'.repeat(64), hash: '1'.repeat(64), chunks: ['~alpha', '~beta'] };
    var firstMarker = context.storePayloadParts_(index, firstSpec, true);
    assert.match(firstMarker, /^docdue-parts:v1:2:/);
    var parts = index.groups.get(firstSpec.key);
    assert.equal(parts.get(0), 2);
    assert.equal(parts.get(1), 3);
    var updateSpec = { key: firstSpec.key, hash: '2'.repeat(64), chunks: ['~gamma', '~delta'] };
    context.storePayloadParts_(index, updateSpec, true);
    return { parts: Array.from(parts.entries()) };
  });
  assert.deepEqual(Array.from(result.parts, entry => [entry[0], entry[1]]), [[0, 2], [1, 3]]);
  assert.deepEqual(tables.DocumentPayloadParts[0], ['payloadKey', 'partIndex', 'data']);
  assert.equal(tables.DocumentPayloadParts[1][2], '~gamma');
  assert.equal(tables.DocumentPayloadParts[2][2], '~delta');
  assert.equal(tables.DocumentPayloadParts.length, 3);
});

test('attachment-service refreshes editor authorization after an operation and rejects mid-request revocation', async () => {
  const attachmentSource = await fs.readFile(new URL('../apps-script/attachment-service/Code.gs', import.meta.url), 'utf8');
  const secret = '7c'.repeat(32);
  const editors = ['editor@example.com'];
  const book = { getOwner: () => ({ getEmail: () => 'owner@example.com' }), getEditors: () => editors.map(email => ({ getEmail: () => email })) };
  const service = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => ({
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret, SPREADSHEET_ID: 'book', DOCDUE_ATTACHMENT_FOLDER_ID: 'folder',
    })[name] }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }) },
    CacheService: { getScriptCache: () => ({ get: () => null, put() {} }) },
    Utilities: { computeHmacSha256Signature: (value, key) => createHmac('sha256', key).update(value).digest(), base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url') },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { openById: () => book },
    Drive: { Files: {
      get: id => id === 'folder' ? { mimeType: 'application/vnd.google-apps.folder', ownedByMe: true, shared: false, trashed: false } : (() => { throw Error('missing'); })(),
      list: () => {
        editors.length = 0;
        return { files: [] };
      },
    } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => ({ getContentText: () => text }) }) },
    Date, Math, JSON, Number, String, Error,
  };
  vm.runInNewContext(attachmentSource, service);
  const body = JSON.stringify({ operation: 'list', actor: 'editor@example.com', issuedAt: Date.now(), jti: '30000000-0000-4000-8000-0000000000bb' });
  const envelope = JSON.stringify({ body, mac: Buffer.from(createHmac('sha256', secret).update(body).digest()).toString('base64url') });
  const response = JSON.parse(service.doPost({ postData: { contents: envelope } }).getContentText());
  assert.equal(response.code, 'ACCESS_DENIED');
});

test('locked upload commit re-verifies editor access under the lock and rolls back on mid-upload revocation', () => {
  const secret = 'ab'.repeat(32);
  const editors = ['second@example.com'];
  const env = environment({
    email: 'second@example.com',
    properties: {
      ALLOWED_EMAILS: '',
      DOCDUE_ATTACHMENT_SERVICE_URL: 'https://script.google.com/macros/s/fixture/exec',
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret,
    },
    editors,
  });
  const pdf = Buffer.from('%PDF-1.7\nrevoked mid upload').toString('base64');
  env.context.Utilities = {
    ...env.context.Utilities,
    computeHmacSha256Signature: (value, key) => createHmac('sha256', key).update(value).digest(),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
  };
  let storeCalls = 0;
  let lockCalls = 0;
  const originalGetLock = env.context.LockService.getScriptLock;
  env.context.LockService.getScriptLock = () => { lockCalls += 1; return originalGetLock(); };
  env.context.UrlFetchApp = {
    fetch: (_url, request) => {
      const payload = JSON.parse(request.payload);
      const body = JSON.parse(payload.body);
      if (body.operation === 'store') {
        storeCalls += 1;
        editors.length = 0;
        return { getContentText: () => JSON.stringify({ ok: true, data: { fileId: 'file-revoked', name: body.name, mimeType: body.mimeType, size: body.size } }) };
      }
      return { getContentText: () => JSON.stringify({ ok: true, data: { removed: true, fileId: 'file-revoked' } }) };
    },
  };
  const result = env.context.saveDocument({
    requestId: requestId(1801),
    record: draft(),
    attachment: { action: 'replace', name: 'revoked.pdf', base64: pdf },
  });
  assert.equal(result.error.code, 'ACCESS_DENIED');
  assert.equal(storeCalls, 1);
  assert.equal(env.tables.Documents.length, 1);
  assert.equal(env.tables.AuditLog.length, 1);
  assert.equal(lockCalls, 2); // one locked commit attempt plus OPT-1 safe rollback verification lock
});

test('attachment save validates shape before upload and acquires the database lock only once on success', () => {
  const secret = 'ac'.repeat(32);
  const env = environment({
    properties: {
      DOCDUE_ATTACHMENT_SERVICE_URL: 'https://script.google.com/macros/s/fixture/exec',
      DOCDUE_ATTACHMENT_SERVICE_SECRET: secret,
    },
  });
  const pdf = Buffer.from('%PDF-1.7\nsingle lock').toString('base64');
  env.context.Utilities = {
    ...env.context.Utilities,
    computeHmacSha256Signature: (value, key) => createHmac('sha256', key).update(value).digest(),
    base64EncodeWebSafe: bytes => Buffer.from(bytes).toString('base64url'),
  };
  let lockCalls = 0;
  const originalGetLock = env.context.LockService.getScriptLock;
  env.context.LockService.getScriptLock = () => { lockCalls += 1; return originalGetLock(); };
  env.context.UrlFetchApp = {
    fetch: (_url, request) => {
      const body = JSON.parse(JSON.parse(request.payload).body);
      if (body.operation === 'store') return { getContentText: () => JSON.stringify({ ok: true, data: { fileId: 'file-single', name: body.name, mimeType: body.mimeType, size: body.size } }) };
      return { getContentText: () => JSON.stringify({ ok: true, data: { removed: true, fileId: 'file-single' } }) };
    },
  };
  const invalid = env.context.saveDocument({ requestId: requestId(1811), record: draft({ name: '' }), attachment: { action: 'replace', name: 'invalid.pdf', base64: pdf } });
  assert.equal(invalid.error.code, 'VALIDATION_FAILED');
  assert.equal(lockCalls, 0);
  const saved = env.context.saveDocument({ requestId: requestId(1812), record: draft(), attachment: { action: 'replace', name: 'single.pdf', base64: pdf } });
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.equal(lockCalls, 1);
  const removed = env.context.saveDocument({ requestId: requestId(1813), record: { ...saved.data.record, revision: 1 }, attachment: { action: 'remove' } });
  assert.equal(removed.ok, true);
  assert.equal(lockCalls, 2);
});

test('targeted notification job retirement, history, archive, and attachment reads avoid full table scans', () => {
  const { context, tables } = environment();
  const original = save(context, 1901, draft({ notify: false })).data.record;
  let jobsReads = 0;
  const originalReadTable = context.readTable_;
  context.readTable_ = (book, name) => {
    if (name === 'NotificationJobs') jobsReads += 1;
    return originalReadTable(book, name);
  };
  const changed = save(context, 1902, { ...original, endDate: '2027-07-05' });
  assert.equal(changed.ok, true);
  assert.equal(jobsReads, 0);
  context.readTable_ = originalReadTable;

  const readTableNames = [];
  context.readTable_ = (book, name) => {
    readTableNames.push(name);
    return originalReadTable(book, name);
  };
  const history = context.getDocumentHistory({ id: changed.data.record.id });
  assert.equal(history.ok, true, JSON.stringify(history));
  assert.equal(readTableNames.includes('Documents'), false);
  assert.equal(readTableNames.includes('AuditLog'), false);
  assert.equal(readTableNames.includes('NotificationJobs'), false);
  assert.equal(readTableNames.includes('DocumentPayloadParts'), false);
  context.readTable_ = originalReadTable;

  const archived = context.closeDocument({ requestId: requestId(1903), id: changed.data.record.id, revision: changed.data.record.revision, closeNote: 'Archived targeted' });
  assert.equal(archived.ok, true);
  const readTableRaw = context.readTableRaw_;
  let fullDocumentReads = 0;
  let rawDocumentReads = 0;
  context.readTable_ = (book, name) => { if (name === 'Documents') fullDocumentReads += 1; return originalReadTable(book, name); };
  context.readTableRaw_ = (book, name) => { if (name === 'Documents') rawDocumentReads += 1; return readTableRaw(book, name); };
  const list = context.listArchivedDocuments({ search: 'Archived targeted', offset: 0 });
  assert.equal(list.ok, true);
  assert.equal(list.data.records.length, 1);
  assert.equal(fullDocumentReads, 0);
  assert.equal(rawDocumentReads, 1);
  context.readTable_ = originalReadTable;
  context.readTableRaw_ = readTableRaw;

  const withParts = environment({ alter: t => {
    for (let i = 1; i <= 1200; i++) t.Recipients.push([`recipient-long-identifier-${String(i).padStart(6, '0')}`, `ผู้รับ ${i}`, '', true, '', '', `rp${i}@example.com`]);
  } });
  const ids = Array.from({ length: 1200 }, (_, i) => `recipient-long-identifier-${String(i + 1).padStart(6, '0')}`);
  const saved = save(withParts.context, 1904, draft({ notify: true, recipientIds: ids }));
  assert.equal(saved.ok, true, JSON.stringify(saved));
  const partsReads = [];
  const partsOriginalRead = withParts.context.readTable_;
  withParts.context.readTable_ = (book, name) => { partsReads.push(name); return partsOriginalRead(book, name); };
  const partsHistory = withParts.context.getDocumentHistory({ id: saved.data.record.id });
  assert.equal(partsHistory.ok, true);
  assert.equal(partsHistory.data.records[0].recipientIds.length, 1200);
  assert.equal(partsReads.includes('DocumentPayloadParts'), false);
  assert.equal(partsReads.includes('Documents'), false);
  withParts.context.readTable_ = partsOriginalRead;
  assert.ok(withParts.tables.DocumentPayloadParts.length > 1);
});
