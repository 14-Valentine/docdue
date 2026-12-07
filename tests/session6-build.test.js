import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { buildInput, saveCompiledBuild } from '../tools/apps-script-build.mjs';

test('browser source binds email-recipient saves, refreshes bootstrap, and preserves uncertain mail outcomes', async () => {
  const { source } = await buildInput();
  assert.match(source, /function saveRecipient\(request, options = \{\}\)/);
  assert.match(source, /await saveRecipient\(requestRef\.current\)/);
  assert.doesNotMatch(source, /saveRecipientApi/);
  assert.match(source, /function saveRecipientSettings\(data\)/);
  assert.match(source, /onSaved\(data\)/);
  assert.match(source, /acknowledgeUncertainRequestId/);
  assert.match(source, /pendingRequestId/);
  assert.match(source, /uncertainRequests/);
  assert.match(source, /function sendEmailTest/);
  assert.match(source, /isOwner=\{bootstrap\.isOwner === true\}/);
  assert.match(source, /ตรวจสถานะ/);
  assert.match(source, /import \{[^}]*UserRound[^}]*\} from 'lucide-react';/);
  assert.match(source, /function formatDocumentTitle\(record\)/);
  assert.match(source, /function DocumentTitle\(\{ record \}\)/);
  assert.doesNotMatch(source, /sendLineTest|LINE_CHANNEL_ACCESS_TOKEN/);
  assert.match(source, /<RecipientsDialog open=\{recipientsOpen\}/);
});

test('public privacy notice states actual data use and does not expose live identifiers', async () => {
  const page = await readFile(new URL('../apps-script/PrivacyPolicy.html', import.meta.url), 'utf8');
  assert.match(page, /EPE Packaging \(Thailand\) Co\.,Ltd/);
  assert.match(page, /อีเมลผู้รับ/);
  assert.match(page, /ไม่มีการลบข้อมูลอัตโนมัติ/);
  assert.match(page, /marketing@epethai\.com/);
  assert.match(page, /ไม่โหลดไลบรารี JavaScript จาก CDN ภายนอก/);
  assert.doesNotMatch(page, /ฉบับร่างสำหรับตรวจทานภายใน/);
  assert.doesNotMatch(page, /docs\.google\.com\/spreadsheets\/d\/|script\.google\.com\/macros\/s\/|AKfycb|LINE_CHANNEL_ACCESS_TOKEN|LINE Messaging API|U[0-9a-f]{32}/);
});

test('Apps Script installer includes the privacy page referenced by doGet', async () => {
  const preview = await readFile(new URL('../tools/preview.mjs', import.meta.url), 'utf8');
  const buildPage = await readFile(new URL('../tools/build.html', import.meta.url), 'utf8');
  assert.match(preview, /'\/__install\/PrivacyPolicy\.html': 'PrivacyPolicy\.html'/);
  assert.match(buildPage, /data-copy="PrivacyPolicy\.html"/);
  assert.doesNotMatch(buildPage, /@babel\/standalone/);
});

test('generated Apps Script HTML matches current source, bundles dependencies, and contains no demo or mock data', async () => {
  const { digest } = await buildInput();
  const html = await readFile(new URL('../apps-script/Index.html', import.meta.url), 'utf8');
  const manifest = await readFile(new URL('../apps-script/build-result.json', import.meta.url), 'utf8');
  const result = JSON.parse(manifest);
  const output = new URL(`../outputs/${result.session}/`, import.meta.url);
  const hash = data => createHash('sha256').update(data).digest('hex');
  assert.equal(await readFile(new URL('build-result.json', output), 'utf8'), manifest);
  assert.equal(result.sourceDigest, digest);
  assert.equal(result.includesDemoRecords, false);
  assert.deepEqual(Object.keys(result.files), ['Code.gs', 'Index.html', 'PrivacyPolicy.html', 'appsscript.json']);
  for (const [name, expected] of Object.entries(result.files)) {
    const canonical = await readFile(new URL(`../apps-script/${name}`, import.meta.url));
    assert.equal(hash(canonical), expected);
    assert.deepEqual(await readFile(new URL(name, output)), canonical);
  }
  const code = await readFile(new URL('frontend.mjs', output), 'utf8');
  for (const name of ['Code.gs', 'appsscript.json']) {
    const service = await readFile(new URL(`../apps-script/attachment-service/${name}`, import.meta.url));
    assert.equal(hash(service), result.attachmentService[name]);
    assert.deepEqual(await readFile(new URL(`attachment-service/${name}`, output)), service);
  }
  const setup = await readFile(new URL('../tools/Setup.gs', import.meta.url));
  assert.equal(hash(setup), result.setupDigest);
  assert.deepEqual(await readFile(new URL('Setup.gs', output)), setup);
  assert.equal(hash(code), result.frontendDigest);
  assert.ok(html.endsWith(`<script type="module">${code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`));
  const testCode = await readFile(new URL(result.testCode.path, output), 'utf8');
  assert.equal(hash(testCode), result.testCode.sha256);
  assert.match(testCode, /^var DOCDUE_TRIGGER_HOUR_ = 10;$/m);
  await assert.rejects(saveCompiledBuild({ code, digest }), /Choose a new session number/);
  await assert.rejects(saveCompiledBuild({ code, digest, session: result.session }), /already has output/);
  assert.doesNotMatch(html, /https:\/\/esm\.sh|<script type="importmap">/);
  assert.match(html, /saveRecipient/);
  assert.match(html, /sendEmailTest/);
  assert.match(html, /isOwner/);
  assert.doesNotMatch(html, /saveRecipientApi|sendLineTest|LINE_CHANNEL_ACCESS_TOKEN|DEMO_RECORDS|U22222222222222222222222222222222|MOCK ONLY|mock-token-not-real/);
});

test('public repository files omit live deployment metadata and personal identifiers', async () => {
  const repoRoot = new URL('../', import.meta.url);
  assert.equal(existsSync(new URL('apps-script/deployment.json', repoRoot)), false);
  assert.equal(existsSync(new URL('apps-script/script-properties.json', repoRoot)), false);
  const checkedFiles = [
    'README.md',
    'apps-script/Code.gs',
    'apps-script/Index.html',
    'apps-script/PrivacyPolicy.html',
    'apps-script/appsscript.json',
    'apps-script/script-properties.example.json',
    'apps-script/attachment-service/Code.gs',
    'tools/Setup.gs',
  ];
  for (const rel of checkedFiles) {
    if (!existsSync(new URL(rel, repoRoot))) continue;
    const text = await readFile(new URL(rel, repoRoot), 'utf8');
    assert.doesNotMatch(text, /@gmail\.com|AKfycb|docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{20,}/i, `Sensitive literal found in ${rel}`);
  }
});
