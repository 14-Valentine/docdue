import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buildInput } from '../tools/apps-script-build.mjs';

test('session 6 browser source binds recipient saves, refreshes bootstrap, and preserves uncertain LINE outcomes', async () => {
  const { source } = await buildInput();
  assert.match(source, /function saveRecipient\(request, options = \{\}\)/);
  assert.match(source, /await saveRecipient\(requestRef\.current\)/);
  assert.doesNotMatch(source, /saveRecipientApi/);
  assert.match(source, /function saveRecipientSettings\(data\)/);
  assert.match(source, /onSaved\(data\)/);
  assert.match(source, /acknowledgeUncertainRequestId/);
  assert.match(source, /pendingRequestId/);
  assert.match(source, /uncertainRequest/);
  assert.match(source, /<RecipientsDialog open=\{recipientsOpen\}/);
});

test('public privacy notice states actual data use and does not expose live identifiers', async () => {
  const page = await readFile(new URL('../apps-script/PrivacyPolicy.html', import.meta.url), 'utf8');
  assert.match(page, /LINE user ID/);
  assert.match(page, /ไม่มีการลบข้อมูลอัตโนมัติ/);
  assert.match(page, /โปรดติดต่อผู้ดูแล/);
  assert.doesNotMatch(page, /mailto:|\/macros\/s\/|LINE_CHANNEL_ACCESS_TOKEN|U[0-9a-f]{32}/);
});

test('Apps Script installer includes the privacy page referenced by doGet', async () => {
  const preview = await readFile(new URL('../tools/preview.mjs', import.meta.url), 'utf8');
  const buildPage = await readFile(new URL('../tools/build.html', import.meta.url), 'utf8');
  assert.match(preview, /'\/__install\/PrivacyPolicy\.html': 'PrivacyPolicy\.html'/);
  assert.match(buildPage, /data-copy="PrivacyPolicy\.html"/);
});

test('generated Apps Script HTML matches current source and contains no demo or mock data', async () => {
  const { digest } = await buildInput();
  const html = await readFile(new URL('../apps-script/Index.html', import.meta.url), 'utf8');
  const result = JSON.parse(await readFile(new URL('../apps-script/build-result.json', import.meta.url), 'utf8'));
  assert.equal(result.sourceDigest, digest);
  assert.equal(result.htmlDigest, createHash('sha256').update(html).digest('hex'));
  assert.equal(result.includesDemoRecords, false);
  assert.match(html, /function saveRecipient\(/);
  assert.match(html, /recipientVersion: confirmTarget\.version/);
  assert.match(html, /bootstrap\.lineEnabled \? 'ตั้งค่า LINE Token แล้ว' : 'LINE ยังไม่ตั้งค่า'/);
  assert.doesNotMatch(html, /saveRecipientApi|DEMO_RECORDS|U22222222222222222222222222222222|MOCK ONLY|mock-token-not-real/);
});
