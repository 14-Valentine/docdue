import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { buildInput, saveCompiledBuild } from '../tools/apps-script-build.mjs';

test('prototype import map resolves react-dom for createPortal using the shared React module', async () => {
  const html = await readFile(new URL('../prototype.html', import.meta.url), 'utf8');
  const { imports } = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.equal(imports['react-dom'], 'https://esm.sh/react-dom@19.2.0?external=react');
});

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
  assert.match(source, /data-autofocus/);
  assert.match(source, /onUncertainChange/);
  assert.match(source, /document\.addEventListener\('keydown', onKeyDown\)/);
  assert.match(source, /toast\.type === 'error'/);
  assert.match(source, /RecordExtraMeta/);
  assert.match(source, /SilentRiskBanner/);
  assert.match(source, /BudgetSummaryCard/);
  assert.match(source, /ExpiryTimeline/);
  assert.match(source, /NotificationHealthCard/);
  assert.match(source, /bar-row-button/);
  assert.match(source, /dashboard-clear/);
  assert.match(source, /DOCDUE_APP_URL/);
  assert.match(source, /เปิดหน้าหลัก DocDue/);
  assert.match(source, /class ErrorBoundary/);
  assert.match(source, /popover="manual"/);
  assert.match(source, /bootstrapEpoch/);
  assert.match(source, /dateField/);
  assert.doesNotMatch(source, /className="status-filter"/);
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.table-wrap thead th \{ position: static; \}/);
  assert.match(css, /\.table-wrap \{ overflow-x: auto; min-height: 260px; \}/);
  assert.match(css, /\.topbar \{[^}]*z-index: 22;/);
  assert.match(css, /scroll-padding-top: 112px/);
});

test('attachment dialogs stay lifted, reset on record changes, and archived create returns to active records', async () => {
  const { source } = await buildInput();
  assert.match(source, /function AttachmentDialog\(\{ record, standalone = false, onClose \}\)/);
  assert.match(source, /\}, \[record\.id, attachmentName, attachmentSize, record\.demoFile\]\);/);
  assert.match(source, /return \(\) => \{ current = false; if \(url\) URL\.revokeObjectURL\(url\); \};/);
  assert.match(source, /openAttachment: setAttachmentTarget/);
  assert.match(source, /attachmentTarget && <AttachmentDialog record=\{attachmentTarget\} onClose=\{\(\) => setAttachmentTarget\(null\)\} \/>/);
  assert.match(source, /globalThis\.DOCDUE_ATTACHMENT_ID/);
  assert.match(source, /<AttachmentButton record=\{reportAttachment\} standalone \/>/);
  assert.equal((source.match(/if \(!draft\.id && showArchived\) setShowArchived\(false\);/g) || []).length, 2);
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 820px\) \{\s*\.dashboard-filters, \.dashboard-filters\.has-clear \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/);
  assert.match(css, /@media \(max-width: 600px\) \{\s*\.dashboard-filters, \.dashboard-filters\.has-clear \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
});

test('public privacy notice states actual data use and does not expose live identifiers', async () => {
  const page = await readFile(new URL('../apps-script/PrivacyPolicy.html', import.meta.url), 'utf8');
  assert.match(page, /EPE Packaging \(Thailand\) Co\.,Ltd/);
  assert.match(page, /อีเมลผู้รับ/);
  assert.match(page, /ไม่มีการลบข้อมูลเอกสารอัตโนมัติ/);
  assert.match(page, /Auto-Archive/);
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

test('github-export/docdue stays in sync with canonical root files and omits live identifiers', async () => {
  const exportRoot = new URL('../github-export/docdue/', import.meta.url);
  if (!existsSync(exportRoot)) return;
  const parityFiles = [
    'package.json',
    'package-lock.json',
    'index.html',
    'prototype.html',
    'vite.config.js',
    'src/model.js',
    'src/api.js',
    'src/main.jsx',
    'src/RecipientsDialog.jsx',
    'src/styles.css',
    'apps-script/Code.gs',
    'apps-script/Index.html',
    'apps-script/PrivacyPolicy.html',
    'apps-script/appsscript.json',
    'apps-script/build-result.json',
    'apps-script/script-properties.example.json',
    'apps-script/attachment-service/Code.gs',
    'apps-script/attachment-service/appsscript.json',
    'tools/Setup.gs',
    'tools/apps-script-build.mjs',
    'tools/build.html',
    'tools/preview.mjs',
  ];
  for (const rel of parityFiles) {
    const canonical = await readFile(new URL(`../${rel}`, import.meta.url), 'utf8');
    const exported = await readFile(new URL(rel, exportRoot), 'utf8');
    assert.equal(exported.replace(/\r\n/g, '\n'), canonical.replace(/\r\n/g, '\n'), `Mismatch in github-export/docdue/${rel}`);
    assert.doesNotMatch(exported, /@gmail\.com|AKfycb|docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{20,}/i, `Sensitive literal found in ${rel}`);
  }
  assert.equal(existsSync(new URL('apps-script/deployment.json', exportRoot)), false);
});
