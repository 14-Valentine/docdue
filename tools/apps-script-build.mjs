import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const installFiles = ['Code.gs', 'Index.html', 'PrivacyPolicy.html', 'appsscript.json'];
const sha256 = value => createHash('sha256').update(value).digest('hex');
export async function buildInput() {
  const [model, api, main, recipientsDialog, rawCss] = await Promise.all(['src/model.js', 'src/api.js', 'src/main.jsx', 'src/RecipientsDialog.jsx', 'src/styles.css'].map(async path => (await fs.readFile(new URL(path, root), 'utf8')).replace(/\r\n/g, '\n')));
  const { transform } = await import('esbuild');
  const css = (await transform(rawCss, { loader: 'css', minify: true })).code;
  const demoStart = model.indexOf('export const DEMO_RECORDS');
  const demoAdapterStart = api.indexOf("  if (mode === 'demo') {");
  const liveAdapterStart = api.indexOf("  if (mode !== 'live'");
  if (demoStart < 0 || demoAdapterStart < 0 || liveAdapterStart < 0) throw new Error('Source layout changed; review the build inputs before packaging');
  const reactImport = /^import React, \{ ([^}\n]+) \} from 'react';\n/m;
  const iconsImport = /^import \{ ([^}\n]+) \} from 'lucide-react';\n/m;
  function sharedImports(pattern) {
    const names = [main, recipientsDialog].flatMap(component => {
      const match = component.match(pattern);
      if (!match) throw new Error('Component imports changed; review the build inputs before packaging');
      return match[1].split(',').map(name => name.trim());
    });
    return [...new Set(names)].join(', ');
  }
  const source = [
    `import React, { ${sharedImports(reactImport)} } from 'react';`,
    `import { ${sharedImports(iconsImport)} } from 'lucide-react';`,
    model.slice(0, demoStart).replace(/^export /gm, '').replace(/^const RECIPIENTS[^\n]*\n/m, ''),
    (api.slice(0, demoAdapterStart) + api.slice(liveAdapterStart))
      .replace(/^import \{ DEMO_RECORDS \} from '\.\/model\.js';\n/m, '')
      .replace(/^export /gm, ''),
    recipientsDialog
      .replace(reactImport, '')
      .replace(iconsImport, '')
      .replace(/^import \{ saveRecipient, sendEmailTest \} from '(?:\.|\/src)\/api\.js';\r?\n/m, '')
      .replace(/^import \{ setModalOpen \} from '(?:\.|\/src)\/model\.js';\r?\n/m, '')
      .replace(/^export function useModal/m, 'function useModal')
      .replace(/^export default function RecipientsDialog/m, 'function RecipientsDialog'),
    main
      .replace(reactImport, '')
      .replace(iconsImport, '')
      .replace(/^import .* from '(?:\.|\/src)\/(model|api)\.js';\r?\n/gm, '')
      .replace(/^import .* from '(?:\.|\/src)\/RecipientsDialog\.jsx';\r?\n/m, ''),
  ].join('\n');
  return { source, css, digest: createHash('sha256').update(source).update(css).digest('hex') };
}

export async function saveCompiledBuild({ code, digest, session }, compiler = 'esbuild (bundled, build time only)', compiledAt = new Date().toISOString()) {
  if (typeof session !== 'string' || !/^session-[1-9]\d{0,5}$/.test(session)) throw new Error('Choose a new session number');
  const input = await buildInput();
  if (digest !== input.digest || typeof code !== 'string' || code.length < 1000 || code.length > 2000000 || /DEMO_RECORDS|ทดสอบ UI/.test(code)) throw new Error('Invalid or outdated build; reload the build page');
  const favicon = (await fs.readFile(new URL('public/favicon.svg', root))).toString('utf8').replace(/\r\n/g, '\n').trim();
  const faviconHref = `data:image/svg+xml;base64,${Buffer.from(favicon, 'utf8').toString('base64')}`;
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DocDue</title><link rel="icon" type="image/svg+xml" href="${faviconHref}"><style>${input.css.replace(/<\/style/gi, '<\\/style')}</style><script>globalThis.DOCDUE_MODE = "live";</script></head><body><div id="root"><p style="font-family:Tahoma,sans-serif;padding:30px;color:#53657b">กำลังเปิด DocDue…</p></div><script>function __docdueBootErr(){var r=document.getElementById("root");if(r&&!r.querySelector(".app-shell,.connection-page"))r.innerHTML='<p role="alert" style="font-family:Tahoma,sans-serif;padding:30px;color:#9e3440">ไม่สามารถเปิดหน้าแอป DocDue ได้ กรุณารีเฟรชหน้าเว็บหรือติดต่อผู้ดูแล</p>';}addEventListener("error",__docdueBootErr);addEventListener("unhandledrejection",__docdueBootErr);</script><script type="module">${code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
  const files = Object.fromEntries(await Promise.all(installFiles.map(async name => [
    name, name === 'Index.html' ? html : await fs.readFile(new URL(`apps-script/${name}`, root)),
  ])));
  const attachmentServiceFiles = Object.fromEntries(await Promise.all(['Code.gs', 'appsscript.json'].map(async name => [
    name, await fs.readFile(new URL(`apps-script/attachment-service/${name}`, root)),
  ])));
  const setup = await fs.readFile(new URL('tools/Setup.gs', root));
  const productionCode = files['Code.gs'].toString('utf8').replace(/\r\n/g, '\n');
  const hourDeclaration = /^var DOCDUE_TRIGGER_HOUR_ = 8;$/m;
  if (!hourDeclaration.test(productionCode)) throw new Error('Production trigger hour must be 8');
  const continuationDeclaration = /^var DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ = true;$/m;
  if (!continuationDeclaration.test(productionCode)) throw new Error('Production must continue deferred notifications until midnight');
  const testCodePath = 'test-10/Code.gs';
  const testCode = '// TEST PROJECT ONLY — 10:00–11:00 Asia/Bangkok\n' +
    productionCode.replace(hourDeclaration, 'var DOCDUE_TRIGGER_HOUR_ = 10;')
      .replace(continuationDeclaration, 'var DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ = false;');
  const output = new URL(`outputs/${session}/`, root);
  await fs.mkdir(new URL('outputs/', root), { recursive: true });
  try {
    await fs.mkdir(output);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('This session already has output; choose a new session number');
    throw error;
  }
  await fs.mkdir(new URL('test-10/', output));
  await fs.mkdir(new URL('attachment-service/', output));
  const manifest = JSON.stringify({
    session, sourceDigest: digest, compiledAt, compiler,
    runtime: 'React 19.2.0 bundled into Index.html (no runtime JS CDN)',
    includesDemoRecords: false,
    files: Object.fromEntries(installFiles.map(name => [name, sha256(files[name])])),
    attachmentService: Object.fromEntries(Object.entries(attachmentServiceFiles).map(([name, data]) => [name, sha256(data)])),
    setupDigest: sha256(setup),
    frontendDigest: sha256(code),
    testCode: { path: testCodePath, sha256: sha256(testCode), hour: 10 },
  }, null, 2) + '\n';
  await Promise.all([
    ...installFiles.map(name => fs.writeFile(new URL(name, output), files[name])),
    ...Object.entries(attachmentServiceFiles).map(([name, data]) => fs.writeFile(new URL(`attachment-service/${name}`, output), data)),
    fs.writeFile(new URL('Setup.gs', output), setup),
    fs.writeFile(new URL('frontend.mjs', output), code),
    fs.writeFile(new URL(testCodePath, output), testCode),
  ]);
  await fs.writeFile(new URL('build-result.json', output), manifest);
  await fs.writeFile(new URL('apps-script/Index.html', root), html);
  await fs.writeFile(new URL('apps-script/build-result.json', root), manifest);
  return { ok: true, directory: `outputs/${session}/`, bytes: Buffer.byteLength(html), digest };
}

export async function compileAppsScriptBundle() {
  const { build, version } = await import('esbuild');
  const { source, digest } = await buildInput();
  const bundled = await build({
    stdin: { contents: source, resolveDir: fileURLToPath(root), sourcefile: 'DocDue.jsx', loader: 'jsx' },
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    define: { 'process.env.NODE_ENV': '"production"' },
    jsx: 'transform',
    charset: 'utf8',
    legalComments: 'none',
    write: false,
  });
  return { code: bundled.outputFiles[0].text, digest, compiler: `esbuild@${version} (bundled, build time only)` };
}

// Set SOURCE_DATE_EPOCH (Unix seconds) to reproduce the manifest timestamp.
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [session, ...extra] = process.argv.slice(2);
  if (!/^session-[1-9]\d{0,5}$/.test(session) || extra.length) {
    throw new Error('Usage: node tools/apps-script-build.mjs session-N');
  }
  const epoch = process.env.SOURCE_DATE_EPOCH;
  let compiledAt;
  if (epoch !== undefined) {
    const date = new Date(Number(epoch) * 1000);
    if (!/^\d+$/.test(epoch) || !Number.isFinite(date.getTime())) {
      throw new Error('SOURCE_DATE_EPOCH must be a valid Unix timestamp in seconds');
    }
    compiledAt = date.toISOString();
  }
  const { code, digest, compiler } = await compileAppsScriptBundle();
  const result = await saveCompiledBuild({ code, digest, session }, compiler, compiledAt);
  console.log(JSON.stringify(result, null, 2));
}
