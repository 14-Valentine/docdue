// Dependency-free preview fallback. React/JSX libraries load in the browser from pinned CDNs.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInput, saveCompiledBuild } from './apps-script-build.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.DOCDUE_PREVIEW_PORT || 5173);
const origin = `http://127.0.0.1:${port}`;
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('DOCDUE_PREVIEW_PORT must be between 1024 and 65535');
const mime = { '.html': 'text/html', '.jsx': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const allowed = ['/src/', '/public/'];
const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
  const installFiles = { '/__install/Code.gs': 'Code.gs', '/__install/Index.html': 'Index.html', '/__install/PrivacyPolicy.html': 'PrivacyPolicy.html', '/__install/appsscript.json': 'appsscript.json' };
  if (request.method === 'GET' && Object.hasOwn(installFiles, pathname)) {
    try { response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(await readFile(resolve(root, 'apps-script', installFiles[pathname]))); }
    catch (_) { response.writeHead(404); response.end('Build the installation files first'); }
    return;
  }
  if (pathname === '/__build-input' && request.method === 'GET') {
    try { response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); response.end(JSON.stringify(await buildInput())); }
    catch (_) { response.end(JSON.stringify({ error: 'Could not prepare build inputs' })); }
    return;
  }
  if (pathname === '/__build-output' && request.method === 'POST') {
    if (request.headers.origin !== origin || request.headers['content-type'] !== 'application/json') { response.writeHead(403); response.end(); return; }
    try {
      let body = '';
      for await (const chunk of request) { body += chunk; if (Buffer.byteLength(body) > 2200000) throw new Error('Payload too large'); }
      const result = await saveCompiledBuild(JSON.parse(body));
      response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(result));
    } catch (_) { response.writeHead(400, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ error: 'Invalid build payload or source changed; reload this page' })); }
    return;
  }
  if (pathname === '/__live-check' && request.method === 'GET') {
    try { response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); response.end(await readFile(resolve(root, 'apps-script/Index.html'))); }
    catch (_) { response.writeHead(404); response.end('Build Index.html first'); }
    return;
  }
  if (pathname === '/__live-check-mock' && request.method === 'GET') {
    try {
      const html = await readFile(resolve(root, 'apps-script/Index.html'), 'utf8');
      const mockScript = `<script>(function(){
        const recipients = [];
        let nextId = 1;
        let lineCalls = 0;
        const notice = document.createElement('div');
        notice.textContent = 'ทดสอบจำลองเท่านั้น — ไม่มีการเขียนลง Sheets และไม่มีการส่งข้อความ LINE จริง';
        notice.setAttribute('role', 'status');
        notice.style.cssText = 'position:sticky;top:0;z-index:100000;padding:10px;text-align:center;background:#7c2d12;color:white;font:600 13px Tahoma,sans-serif';
        function placeNotice(){const target=document.querySelector('dialog[open]')||document.body;if(notice.parentElement!==target)target.insertBefore(notice,target.firstChild)}
        new MutationObserver(placeNotice).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
        document.title='MOCK — DocDue';
        placeNotice();
        function bootstrap(){return {mode:'live',today:'2026-11-17',user:{email:'mock@example.com',name:'บัญชีทดสอบ'},branches:['นวนคร','สุวรรณภูมิ','ชลบุรี'],recipients:recipients.filter(item=>item.active).map(item=>({id:item.id,name:item.name})),recipientSettings:recipients.map(({id,name,active,lineUserIdConfigured})=>({id,name,active,lineUserIdConfigured})),records:[],readOnly:false,lineEnabled:true}}
        const run={success(){},failure(){},withSuccessHandler(handler){this.success=handler;return this},withFailureHandler(handler){this.failure=handler;return this},getBootstrap(){this.success({ok:true,data:bootstrap()})},saveRecipient(request){let item=recipients.find(value=>value.id===request.id);if(!item){item={id:request.id||'mock-recipient-'+nextId++,lineUserIdConfigured:false};recipients.push(item)}item.name=request.name;item.active=request.active;if(request.lineUserIdAction==='set')item.lineUserIdConfigured=true;if(request.lineUserIdAction==='clear')item.lineUserIdConfigured=false;this.success({ok:true,data:bootstrap()})},sendLineTest(request){lineCalls++;if(lineCalls===1){notice.textContent='MOCK ONLY — simulated uncertain response; no LINE call was made';this.success({ok:false,error:{code:'LINE_RESULT_UNKNOWN',message:'mock uncertain result',pendingRequestId:request.requestId}});return}const acknowledged=Boolean(request.acknowledgeUncertainRequestId);notice.textContent='MOCK ONLY — no LINE call was made; retry acknowledgement forwarded: '+acknowledged;this.success({ok:true,data:{accepted:true}})}};
        globalThis.google={script:{run:run}};
      })();</script>`;
      const marker = '<script type="module">';
      if (!html.includes(marker)) throw new Error('Missing frontend module');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(html.replace(marker, mockScript + marker));
    } catch (_) { response.writeHead(404); response.end('Build Index.html first'); }
    return;
  }
  if (pathname !== '/' && pathname !== '/prototype.html' && pathname !== '/tools/build.html' && !allowed.some(prefix => pathname.startsWith(prefix))) {
    response.writeHead(404); response.end('Not found'); return;
  }
  let target;
  try { target = resolve(root, pathname === '/' ? 'prototype.html' : `.${decodeURIComponent(pathname)}`); }
  catch (_) { response.writeHead(400); response.end('Invalid path'); return; }
  if (!target.startsWith(resolve(root) + sep)) { response.writeHead(403); response.end(); return; }
  try {
    const contents = await readFile(target);
    response.writeHead(200, { 'Content-Type': `${mime[extname(target)] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    response.end(contents);
  } catch { response.writeHead(404); response.end('Not found'); }
});
server.listen(port, '127.0.0.1', () => console.log(`Local: ${origin}/ (CDN prototype; requires browser internet)`));
