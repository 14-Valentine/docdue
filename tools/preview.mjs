// Dependency-free preview fallback. React/JSX libraries load in the browser from pinned CDNs.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DEMO_RECORDS, DEMO_TODAY } from '../src/model.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const mime = { '.html': 'text/html', '.jsx': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const installFiles = {
  '/__install/Code.gs': 'Code.gs',
  '/__install/Index.html': 'Index.html',
  '/__install/PrivacyPolicy.html': 'PrivacyPolicy.html',
  '/__install/appsscript.json': 'appsscript.json',
  '/__install/Setup.gs': 'Setup.gs',
  '/__install/attachment-service/Code.gs': 'attachment-service/Code.gs',
  '/__install/attachment-service/appsscript.json': 'attachment-service/appsscript.json',
};

export function resolvePreviewPath(rawPathname, rootDir = root) {
  let decoded;
  try { decoded = decodeURIComponent(rawPathname); } catch (_) { return null; }
  if (decoded.includes('\0')) return null;
  const normalizedRoot = resolve(rootDir);
  const exactAllowed = new Set([
    resolve(normalizedRoot, 'prototype.html'),
    resolve(normalizedRoot, 'tools', 'build.html'),
  ]);
  const dirAllowed = [
    resolve(normalizedRoot, 'src') + sep,
    resolve(normalizedRoot, 'public') + sep,
  ];
  const target = decoded === '/' ? resolve(normalizedRoot, 'prototype.html') : resolve(normalizedRoot, `.${decoded}`);
  if (exactAllowed.has(target)) return target;
  if (dirAllowed.some(prefix => target.startsWith(prefix))) return target;
  return null;
}

export function isAllowedHost(hostHeader, port) {
  return hostHeader === `127.0.0.1:${port}`;
}

export function parseRequestUrl(requestUrl, origin = 'http://127.0.0.1') {
  try {
    return new URL(requestUrl, origin);
  } catch (_) {
    return null;
  }
}

export function injectBeforeModule(html, insertion, marker = '<script type="module">') {
  if (!html.includes(marker)) return null;
  return html.replace(marker, () => insertion + marker);
}

export function createPreviewServer({ port = Number(process.env.DOCDUE_PREVIEW_PORT || 5173), rootDir = root } = {}) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('DOCDUE_PREVIEW_PORT must be between 1024 and 65535');
  const origin = `http://127.0.0.1:${port}`;
  const baseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' };
  return http.createServer(async (request, response) => {
    if (!isAllowedHost(request.headers.host, port)) {
      response.writeHead(403, baseHeaders);
      response.end('Forbidden host');
      return;
    }
    const requestUrl = parseRequestUrl(request.url, origin);
    if (!requestUrl) {
      response.writeHead(400, baseHeaders);
      response.end('Bad request');
      return;
    }
    const { pathname, searchParams } = requestUrl;
    if (request.method === 'GET' && Object.hasOwn(installFiles, pathname)) {
      try {
        const { session } = JSON.parse(await readFile(resolve(rootDir, 'apps-script', 'build-result.json'), 'utf8'));
        if (!/^session-[1-9]\d{0,5}$/.test(session)) throw new Error('Invalid session');
        const file = await readFile(resolve(rootDir, 'outputs', session, installFiles[pathname]));
        response.writeHead(200, { ...baseHeaders, 'Content-Type': 'text/plain; charset=utf-8' });
        response.end(file);
      } catch (_) {
        response.writeHead(404, baseHeaders);
        response.end('Build the installation files first');
      }
      return;
    }
    if (pathname === '/__live-check' && request.method === 'GET') {
      try {
        response.writeHead(200, { ...baseHeaders, 'Content-Type': 'text/html; charset=utf-8' });
        response.end(await readFile(resolve(rootDir, 'apps-script', 'Index.html')));
      } catch (_) {
        response.writeHead(404, baseHeaders);
        response.end('Build Index.html first');
      }
      return;
    }
    if (pathname === '/__live-check-mock' && request.method === 'GET') {
      try {
        const html = await readFile(resolve(rootDir, 'apps-script', 'Index.html'), 'utf8');
        const persona = ['editor', 'readonly', 'denied'].find(role => searchParams.get('persona') === role) || 'owner';
        const fixture = searchParams.get('scenario') === 'workspace' ? DEMO_RECORDS : [];
        const mockScript = `<script>(function(){
        const recipients = [];
        let records = ${JSON.stringify(fixture)}.map(record=>({...record,notify:false,recipientIds:[],revision:1,lifecycle:'active'}));
        const archived = records.length ? [{...records.pop(),lifecycle:'archived'}] : [];
        const attachments = new Map();
        const persona = ${JSON.stringify(persona)};
        let nextId = 1;
        let emailCalls = 0;
        function mockVersion(){ return String(nextId++).padStart(64,'0').slice(-64); }
        const queue = new Set();
        const notice = document.createElement('div');
        notice.textContent = 'ทดสอบจำลองเท่านั้น — ไม่มีการเขียนลง Sheets และไม่มีการส่งอีเมลจริง';
        notice.setAttribute('role', 'status');
        notice.style.cssText = 'position:sticky;top:0;z-index:100000;padding:10px;text-align:center;background:#7c2d12;color:white;font:600 13px Tahoma,sans-serif';
        function placeNotice(){const target=Array.from(document.querySelectorAll('dialog[open]')).at(-1)||document.body;if(notice.parentElement!==target)target.insertBefore(notice,target.firstChild)}
        new MutationObserver(placeNotice).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
        document.title='MOCK — DocDue';
        placeNotice();
        function bootstrap(){
          const docPercent = Math.round(records.length * 100 / 10000);
          return {
            mode:'live',today:${JSON.stringify(DEMO_TODAY)},serverTime:Date.now(),notificationHour:8,
            user:{email:'mock@example.com',name:'บัญชีทดสอบ'},
            isOwner:persona==='owner', readOnly:persona==='readonly', branches:['นวนคร','สุวรรณภูมิ','ชลบุรี'],
            recipients:recipients.filter(item=>item.active&&item.emailConfigured).map(({id,name})=>({id,name})),
            recipientSettings:recipients,
            documentTypes:[...new Set(records.map(item=>item.documentType).filter(Boolean))],
            notificationHealth:{available:true,today:${JSON.stringify(DEMO_TODAY)},runState:'finished',triggerConfigured:true,sentToday:0,needsReview:0,needsFix:0,pending:0},
            storageHealth:{available:true,limit:10000,warnPercent:75,alertPercent:90,maxPercent:docPercent,maxTable:'Documents',tables:{Documents:{used:records.length,limit:10000,percent:docPercent},AuditLog:{used:0,limit:10000,percent:0},NotificationJobs:{used:0,limit:10000,percent:0},NotificationAttempts:{used:0,limit:10000,percent:0},DocumentPayloadParts:{used:0,limit:10000,percent:0}},autoArchive:{enabled:true,retentionDays:365,pressurePercent:75,pressureRetentionDays:90,lastCheckedDay:${JSON.stringify(DEMO_TODAY)},lastRunAt:'',lastArchivedTotal:0,lastPrunedParts:0,lastArchiveName:'',lastStatus:'idle',lastErrorCode:'',remaining:0}},
            records,
          };
        }
        function makeRunner(success = () => {}, failure = () => {}) {
          const writeResult = () => success({ok:true,data:bootstrap()});
          return {
            withSuccessHandler(handler){return makeRunner(handler, failure)},
            withFailureHandler(handler){return makeRunner(success, handler)},
            getBootstrap(){if(persona==='denied')success({ok:false,error:{code:'ACCESS_DENIED'}});else writeResult()},
            saveRecipient(request){
              let item=recipients.find(value=>value.id===request.id);
              const created=!item;
              if(!item){item={id:'mock-recipient-'+nextId++,emailConfigured:false};recipients.push(item)}
              item.name=request.name;item.active=request.active;
              if(request.emailAction==='set')item.emailConfigured=true;
              if(request.emailAction==='clear')item.emailConfigured=false;
              item.version=mockVersion();
              success({ok:true,data:{mode:'live',operation:created?'recipient-create':'recipient-update',serverTime:Date.now(),today:${JSON.stringify(DEMO_TODAY)},recipient:{id:item.id,name:item.name,active:item.active,emailConfigured:item.emailConfigured,version:item.version}}});
            },
            saveDocument({record,attachment}){
              const id = record.id || ('mock-document-'+nextId++);
              const operation = record.id ? 'update' : 'create';
              let currentAttachment = records.find(item=>item.id===id)?.attachment || null;
              if(attachment?.action==='remove'){currentAttachment=null;attachments.delete(id);}
              if(attachment?.action==='replace'){
                const mimeType=/\\.pdf$/i.test(attachment.name)?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
                currentAttachment={name:attachment.name,mimeType,size:Math.floor(attachment.base64.length*3/4)};
                attachments.set(id,{name:attachment.name,mimeType,base64:attachment.base64});
              }
              let saved;
              if(record.id){
                records=records.map(item=>{if(item.id!==record.id)return item;saved={...item,...record,attachment:currentAttachment,revision:item.revision+1};return saved;});
              } else {
                saved={...record,id,attachment:currentAttachment,revision:1,lifecycle:'active'};
                records=[...records,saved];
              }
              success({ok:true,data:{mode:'live',operation,serverTime:Date.now(),today:${JSON.stringify(DEMO_TODAY)},record:saved,records:saved?[saved]:[],revision:saved?saved.revision:0}});
            },
            openDocumentAttachment({id}){
              const file=attachments.get(id);
              if(!file){success({ok:false,error:{code:'NOT_FOUND'}});return;}
              success({ok:true,data:file});
            },
            renewDocument({id,record,attachment}){
              const prev = records.find(item=>item.id===id);
              const seriesId = prev?.seriesId || id;
              const nextIdValue = 'mock-document-' + nextId++;
              let nextAttachment = null;
              if(attachment?.action==='replace'){
                const mimeType=/\\.pdf$/i.test(attachment.name)?'application/pdf':'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
                nextAttachment={name:attachment.name,mimeType,size:Math.floor(attachment.base64.length*3/4)};
                attachments.set(nextIdValue,{name:attachment.name,mimeType,base64:attachment.base64});
              }
              if(prev) archived.push({...prev,seriesId,lifecycle:'renewed'});
              records=records.filter(item=>item.id!==id);
              const nextRecord={...record,id:nextIdValue,seriesId,attachment:nextAttachment,revision:1,lifecycle:'active'};
              records.push(nextRecord);
              success({ok:true,data:{mode:'live',operation:'renew',serverTime:Date.now(),today:${JSON.stringify(DEMO_TODAY)},previousId:id,record:nextRecord,records:[nextRecord],revision:nextRecord.revision}});
            },
            closeDocument({id,closeNote}){
              const target=records.find(item=>item.id===id);
              const removedRevision=target?target.revision+1:1;
              if(target)archived.push({...target,lifecycle:'archived',closeNote:closeNote||'',closedAt:new Date().toISOString()});
              records=records.filter(item=>item.id!==id);
              success({ok:true,data:{mode:'live',operation:'close',serverTime:Date.now(),today:${JSON.stringify(DEMO_TODAY)},record:null,records:[],removedId:id,revision:removedRevision}});
            },
            getSystemHealth(){
              const current=bootstrap();
              success({ok:true,data:{mode:'live',serverTime:Date.now(),today:${JSON.stringify(DEMO_TODAY)},notificationHealth:current.notificationHealth,storageHealth:current.storageHealth}});
            },
            listArchivedDocuments({search='',offset=0}){
              const q=String(search).trim().toLocaleLowerCase('th');
              const matches=archived.filter(item=>[item.companyName||'',item.documentNumber||'',item.name,item.detail,item.closeNote||''].join(' ').toLocaleLowerCase('th').includes(q));
              const nextOffset=offset+50;
              success({ok:true,data:{records:matches.slice(offset,nextOffset),nextOffset:nextOffset<matches.length?nextOffset:null,total:matches.length}});
            },
            getDocumentHistory({id}){
              const all=[...records,...archived];
              const target=all.find(item=>item.id===id);
              const series=target?.seriesId||id;
              success({ok:true,data:{records:all.filter(item=>(item.seriesId||item.id)===series),audit:[],notifications:[]}});
            },
            sendEmailTest(request){
              if(persona==='editor'){
                if(!request.statusOnly){
                  queue.add(request.requestId);
                  success({ok:true,data:{queued:true,requestId:request.requestId}});
                }else if(queue.delete(request.requestId)){
                  failure(new Error('Mock network interruption'));
                }else success({ok:true,data:{accepted:true}});
                return;
              }
              if(emailCalls++===0){
                notice.textContent='MOCK ONLY — simulated uncertain response; no email was sent';
                success({ok:false,error:{code:'MAIL_RESULT_UNKNOWN',pendingRequestId:request.requestId}});
                return;
              }
              const acknowledged=Boolean(request.acknowledgeUncertainRequestId);
              notice.textContent='MOCK ONLY — no email was sent; retry acknowledgement forwarded: '+acknowledged;
              success({ok:true,data:{accepted:true}});
            },
          };
        }
        globalThis.google={script:{run:makeRunner()}};
      })();</script>`;
        const output = injectBeforeModule(html, mockScript);
        if (output === null) throw new Error('Missing frontend module');
        response.writeHead(200, { ...baseHeaders, 'Content-Type': 'text/html; charset=utf-8' });
        response.end(output);
      } catch (_) {
        response.writeHead(404, baseHeaders);
        response.end('Build Index.html first');
      }
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, baseHeaders);
      response.end('Method not allowed');
      return;
    }
    const target = resolvePreviewPath(pathname, rootDir);
    if (!target) {
      response.writeHead(404, baseHeaders);
      response.end('Not found');
      return;
    }
    try {
      const contents = await readFile(target);
      response.writeHead(200, { ...baseHeaders, 'Content-Type': `${mime[extname(target)] || 'application/octet-stream'}; charset=utf-8` });
      response.end(request.method === 'HEAD' ? undefined : contents);
    } catch {
      response.writeHead(404, baseHeaders);
      response.end('Not found');
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.DOCDUE_PREVIEW_PORT || 5173);
  createPreviewServer({ port }).listen(port, '127.0.0.1', () => console.log(`Local: http://127.0.0.1:${port}/ (CDN prototype; requires browser internet)`));
}
