import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePreviewPath, isAllowedHost, createPreviewServer } from '../tools/preview.mjs';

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

test('preview server enforces host check, blocks traversal over HTTP, and serves allowed assets with CORP header', async () => {
  const port = 15173;
  const server = createPreviewServer({ port, rootDir: root });
  await new Promise(resolveListen => server.listen(port, '127.0.0.1', resolveListen));
  function request(path, host = `127.0.0.1:${port}`) {
    return new Promise((resolveReq, rejectReq) => {
      const req = http.request({ host: '127.0.0.1', port, path, headers: { Host: host } }, res => {
        res.resume();
        res.on('end', () => resolveReq({ status: res.statusCode, headers: res.headers }));
      });
      req.on('error', rejectReq);
      req.end();
    });
  }
  try {
    const ok = await request('/src/model.js');
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['cross-origin-resource-policy'], 'same-origin');

    const traversal = await request('/src/..%2fpackage.json');
    assert.equal(traversal.status, 404);

    const badHost = await request('/src/model.js', 'attacker.invalid:15173');
    assert.equal(badHost.status, 403);
  } finally {
    await new Promise(resolveClose => server.close(resolveClose));
  }
});
