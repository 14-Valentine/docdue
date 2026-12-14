import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Standalone, loopback-only fixture. It never loads a real Apps Script bridge.
const html = await readFile(new URL('../apps-script/Index.html', import.meta.url), 'utf8');
export const DIAGNOSTIC_PORT = 5174;
const scenarios = new Set(['success', 'rejected', 'timeout']);

function fixture(scenario) {
  const script = `<script>
    globalThis.DOCDUE_TIMEOUT_MS = 800;
    const scenario = ${JSON.stringify(scenario)};
    let calls = 0;
    let success;
    const report = (status, detail) => parent.postMessage({diagnostic:true, scenario, status, detail, calls}, location.origin);
    const bootstrap = {mode:'live',today:'2026-11-17',user:{name:'ผู้ดูแลจำลอง',email:'synthetic@example.invalid'},isOwner:true,branches:['นวนคร','สุวรรณภูมิ','ชลบุรี'],recipients:[{id:'synthetic',name:'ผู้รับจำลอง'}],recipientSettings:[{id:'synthetic',name:'ผู้รับจำลอง',active:true,emailConfigured:true,version:'a'.repeat(64)}],records:[],readOnly:false};
    globalThis.google = {script:{run:{
      withSuccessHandler(fn){success=fn;return this},
      withFailureHandler(){return this},
      getBootstrap(){const callback=success;setTimeout(()=>callback({ok:true,data:bootstrap}),0)},
      sendEmailTest(){calls++; const callback=success;
        if(scenario==='timeout')return;
        setTimeout(()=>callback(scenario==='success'?{ok:true,data:{accepted:true}}:{ok:false,error:{code:'MAIL_TEST_REJECTED'}}),30);
      }
    }}};
    const waitFor = async (find) => {const start=Date.now();while(Date.now()-start<20000){const result=find();if(result)return result;await new Promise(resolve=>setTimeout(resolve,40))}throw Error('ไม่พบองค์ประกอบหรือหน้าจอไม่คืนผล')};
    const button = text => [...document.querySelectorAll('button')].find(node=>node.textContent.trim()===text);
    addEventListener('error',event=>report('FAIL',event.message));
    addEventListener('unhandledrejection',()=>report('FAIL','Unhandled rejection'));
    (async()=>{try{
      (await waitFor(()=>button('ผู้รับอีเมล'))).click();
      (await waitFor(()=>button('ส่งทดสอบ'))).click();
      (await waitFor(()=>button('ส่งอีเมลทดสอบ'))).click();
      await waitFor(()=>!document.querySelector('.confirm-dialog[open]'));
      const notice=await waitFor(()=>document.querySelector('.recipient-test-notice'));
      const expected=scenario==='success'?notice.classList.contains('success'):scenario==='timeout'?notice.classList.contains('warning'):notice.classList.contains('error');
      if(!expected||calls!==1)throw Error('ผลแสดงหรือจำนวนคำขอไม่ตรง');
      if(scenario==='timeout'&&!document.querySelector('.recipient-uncertain'))throw Error('ไม่มีคำเตือนผลส่งไม่แน่นอน');
      const close=button('ปิด');if(!close||close.disabled)throw Error('ปุ่มปิดยังถูกล็อก');
      close.click();
      await waitFor(()=>!document.querySelector('dialog[open]'));
      report('PASS','แสดงผลและปิดหน้าผู้รับได้');
    }catch(error){report('FAIL',error.message)}})();
  </script>`;
  return html.replace('<script type="module">', () => script + '<script type="module">');
}

const page = `<!doctype html><html lang="th"><meta charset="utf-8"><title>DocDue — ทดสอบหน้าจอจำลอง</title>
<style>body{font:16px Tahoma,sans-serif;margin:24px;color:#183862}iframe{width:100%;height:540px;border:1px solid #aaa}button{padding:12px}pre{white-space:pre-wrap}</style>
<h1>ทดสอบหน้าจอส่งอีเมลด้วยข้อมูลจำลอง</h1><p>ไม่มีการส่งอีเมลหรือเชื่อม Google Sheets ใช้หน้าจอจากชุดติดตั้งปัจจุบันและจำลองผลตอบกลับสามกรณี</p>
<button id="start">เริ่มทดสอบอัตโนมัติ</button><pre id="result">พร้อมทดสอบ</pre><div id="frames"></div>
<script>
const cases=['success','rejected','timeout'];let index=0;let watchdog;
function next(){const scenario=cases[index];if(!scenario){document.querySelector('#start').disabled=false;return}
document.querySelector('#result').textContent+='\\nกำลังทดสอบ '+scenario;
document.querySelector('#frames').innerHTML='<iframe title="หน้าผู้รับจำลอง" src="/case/'+scenario+'"></iframe>';
watchdog=setTimeout(()=>{document.querySelector('#result').textContent+='\\nไม่คืนผลภายใน 25 วินาที: '+scenario;document.querySelector('#start').disabled=false},25000)}
document.querySelector('#start').onclick=()=>{index=0;document.querySelector('#start').disabled=true;document.querySelector('#result').textContent='เริ่มทดสอบ';next()};
addEventListener('message',event=>{const frame=document.querySelector('iframe');if(event.origin!==location.origin||event.source!==frame?.contentWindow||!event.data?.diagnostic||event.data?.scenario!==cases[index])return;
clearTimeout(watchdog);document.querySelector('#result').textContent+='\\n'+event.data.status+' '+event.data.scenario+': '+event.data.detail+' (คำขอจำลอง '+event.data.calls+' ครั้ง)';
if(event.data.status==='PASS'){index++;setTimeout(next,300)}else document.querySelector('#start').disabled=false});
</script></html>`;

export function createDiagnosticServer({ port = DIAGNOSTIC_PORT } = {}) {
  return http.createServer((request, response) => {
    if (request.headers.host !== `127.0.0.1:${port}`) {
      response.writeHead(403);
      response.end('Forbidden host');
      return;
    }
    let url;
    try {
      url = new URL(request.url, `http://127.0.0.1:${port}`);
    } catch (_) {
      response.writeHead(400);
      response.end('Bad request');
      return;
    }
    const path = url.pathname;
    let content;
    if (path === '/') content = page;
    else if (path.startsWith('/case/') && scenarios.has(path.slice(6))) content = fixture(path.slice(6));
    else { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(content);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  createDiagnosticServer().listen(DIAGNOSTIC_PORT, '127.0.0.1', () => console.log(`Synthetic UI diagnostic: http://127.0.0.1:${DIAGNOSTIC_PORT}/`));
}
