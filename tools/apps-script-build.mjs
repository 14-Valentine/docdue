import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
export async function buildInput() {
  const [model, api, main, recipientsDialog, css] = await Promise.all(['src/model.js', 'src/api.js', 'src/main.jsx', 'src/RecipientsDialog.jsx', 'src/styles.css'].map(path => fs.readFile(new URL(path, root), 'utf8')));
  const demoStart = model.indexOf('export const DEMO_RECORDS');
  const demoAdapterStart = api.indexOf("  if (mode === 'demo') {");
  const liveAdapterStart = api.indexOf("  if (mode !== 'live'");
  if (demoStart < 0 || demoAdapterStart < 0 || liveAdapterStart < 0) throw new Error('Source layout changed; review the build inputs before packaging');
  const source = [
    model.slice(0, demoStart).replace(/^export /gm, '').replace(/^const RECIPIENTS[^\n]*\n/m, ''),
    (api.slice(0, demoAdapterStart) + api.slice(liveAdapterStart)).replace(/^export /gm, ''),
    recipientsDialog
      .replace(/^import React, .* from 'react';\r?\n/m, '')
      .replace(/^import \{ Check, CircleCheck, KeyRound, Pencil, Plus, Send, TriangleAlert, UserRound, X \} from 'lucide-react';\r?\n/m, "import { KeyRound, UserRound } from 'lucide-react';\n")
      .replace(/^import \{ saveRecipient, sendLineTest \} from '\/src\/api\.js';\r?\n/m, '')
      .replace(/^export default function RecipientsDialog/m, 'function RecipientsDialog'),
    main
      .replace(/^import .* from '\/src\/(model|api)\.js';\r?\n/gm, '')
      .replace(/^import RecipientsDialog from '\/src\/RecipientsDialog\.jsx';\r?\n/m, ''),
  ].join('\n');
  return { source, css, digest: createHash('sha256').update(source).update(css).digest('hex') };
}

export async function saveCompiledBuild({ code, digest }) {
  const input = await buildInput();
  if (digest !== input.digest || typeof code !== 'string' || code.length < 1000 || code.length > 2000000 || /DEMO_RECORDS|ทดสอบ UI/.test(code)) throw new Error('Invalid or outdated build; reload the build page');
  const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DocDue</title><style>${input.css.replace(/<\/style/gi, '<\\/style')}</style><script>globalThis.DOCDUE_MODE = "live";</script><script type="importmap">{"imports":{"react":"https://esm.sh/react@19.2.0","react-dom/client":"https://esm.sh/react-dom@19.2.0/client?external=react","lucide-react":"https://esm.sh/lucide-react@0.468.0?external=react"}}</script></head><body><div id="root"></div><script type="module">${code.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
  await fs.writeFile(new URL('apps-script/Index.html', root), html);
  await fs.writeFile(new URL('apps-script/build-result.json', root), JSON.stringify({ sourceDigest: digest, htmlDigest: createHash('sha256').update(html).digest('hex'), compiler: '@babel/standalone@7.28.5 (build time only)', runtime: 'React 19.2.0 via pinned HTTPS ESM CDN', includesDemoRecords: false }, null, 2) + '\n');
  return { ok: true, file: 'apps-script/Index.html', bytes: Buffer.byteLength(html), digest };
}
