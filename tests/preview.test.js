import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePreviewPath, isAllowedHost, createPreviewServer, injectBeforeModule, parseRequestUrl } from '../tools/preview.mjs';
import { buildInput } from '../tools/apps-script-build.mjs';
import { createDiagnosticServer } from '../tools/email-ui-diagnostic.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('resolvePreviewPath allows only prototype, build helper, src/, and public/ and blocks URL-encoded traversal', () => {
  assert.equal(resolvePreviewPath('/', root), resolve(root, 'prototype.html'));
  assert.equal(resolvePreviewPath('/prototype.html', root), resolve(root, 'prototype.html'));
  assert.equal(resolvePreviewPath('/tools/build.html', root), resolve(root, 'tools', 'build.html'));
  assert.equal(resolvePreviewPath('/src/model.js', root), resolve(root, 'src', 'model.js'));
  assert.equal(resolvePreviewPath('/public/favicon.svg', root), resolve(root, 'public', 'favicon.svg'));

  const blocked = [
    '/src/..%2f.env',
    '/src/..%2fapps-script%2fdeployment.json',
    '/src/..%2fapps-script%2fscript-properties.json',
    '/public/..%5cpackage.json',
    '/apps-script/deployment.json',
    '/package.json',
    '/.git/config',
    '/src/%00model.js',
    '/src/%E0%A4%A',
  ];
  for (const candidate of blocked) {
    assert.equal(resolvePreviewPath(candidate, root), null, `Expected blocked path: ${candidate}`);
  }
});

test('isAllowedHost permits only exact loopback host and port', () => {
  assert.equal(isAllowedHost('127.0.0.1:5173', 5173), true);
  assert.equal(isAllowedHost('localhost:5173', 5173), false);
  assert.equal(isAllowedHost('evil.example:5173', 5173), false);
  assert.equal(isAllowedHost('127.0.0.1:9999', 5173), false);
  assert.equal(isAllowedHost(undefined, 5173), false);
});

function httpRequest(port, path, host = `127.0.0.1:${port}`) {
  return new Promise((resolveReq, rejectReq) => {
    const req = http.request({ host: '127.0.0.1', port, path, headers: { Host: host } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolveReq({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', rejectReq);
    req.end();
  });
}

test('preview server enforces host check, blocks traversal over HTTP, rejects malformed targets, and serves allowed assets with CORP header', async () => {
  const port = 15173;
  const server = createPreviewServer({ port, rootDir: root });
  await new Promise(resolveListen => server.listen(port, '127.0.0.1', resolveListen));
  try {
    const ok = await httpRequest(port, '/src/model.js');
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['cross-origin-resource-policy'], 'same-origin');

    const traversal = await httpRequest(port, '/src/..%2fpackage.json');
    assert.equal(traversal.status, 404);

    const badHost = await httpRequest(port, '/src/model.js', 'attacker.invalid:15173');
    assert.equal(badHost.status, 403);

    const malformed = await httpRequest(port, '//[');
    assert.equal(malformed.status, 400);
  } finally {
    await new Promise(resolveClose => server.close(resolveClose));
  }
});

test('preview URL parsing rejects malformed targets and mock injection is dollar-safe', () => {
  assert.equal(parseRequestUrl('//[', 'http://127.0.0.1:5173'), null);
  assert.equal(parseRequestUrl('/src/model.js', 'http://127.0.0.1:5173').pathname, '/src/model.js');
  const insertion = 'const marker = "$&$`$\'";';
  const html = '<!doctype html><script type="module">x</script>';
  assert.equal(injectBeforeModule(html, insertion), `<!doctype html>${insertion}<script type="module">x</script>`);
  assert.equal(injectBeforeModule('<div></div>', insertion), null);
});

test('email UI diagnostic enforces loopback host, rejects malformed targets, and guards optional message data', async () => {
  const port = 15174;
  const server = createDiagnosticServer({ port });
  await new Promise(resolveListen => server.listen(port, '127.0.0.1', resolveListen));
  try {
    const page = await httpRequest(port, '/');
    assert.equal(page.status, 200);
    assert.match(page.body, /event\.data\?\.diagnostic/);
    assert.equal((await httpRequest(port, '/case/success')).status, 200);
    assert.equal((await httpRequest(port, '/case/unknown')).status, 404);
    assert.equal((await httpRequest(port, '/', 'localhost:15174')).status, 403);
    assert.equal((await httpRequest(port, '//[')).status, 400);
  } finally {
    await new Promise(resolveClose => server.close(resolveClose));
  }
});

test('repository hygiene removes remote font imports and ignores local deployment/QA artifacts', async () => {
  const css = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /@import\s+url\(['"]https:\/\/fonts\.googleapis\.com/);
  const ignore = await readFile(new URL('../.gitignore', import.meta.url), 'utf8');
  assert.match(ignore, /apps-script\/deployment\.json/);
  assert.match(ignore, /apps-script\/script-properties\.json/);
  assert.match(ignore, /outputs\/qa-local-\*\//);
  assert.match(ignore, /\.playwright-mcp\//);
  assert.match(ignore, /^\*\.log$/m);
  if (existsSync(resolve(root, '.git'))) {
    const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
    assert.equal(tracked.some(file => file.startsWith('.playwright-mcp/') || /\.log$/i.test(file)), false);
  }
});

test('Apps Script build inlines minified CSS without remote imports', async () => {
  const rawCss = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8');
  const { css } = await buildInput();
  assert.ok(css.length > 0);
  assert.doesNotMatch(css, /@import/);
  assert.ok(css.length < rawCss.length);
  assert.equal(css.trim().includes('\n'), false);
});
