import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LayoutDashboard, Files, Bell, Building2, Plus, ArrowUpRight, ArrowRight, ChevronDown, Search, SlidersHorizontal, CalendarDays, Clock3, ShieldCheck, TriangleAlert, CircleCheck, X, Ellipsis, RotateCcw, Check, Info, FlaskConical, FileText, Users, Menu, ChevronRight, CircleHelp, Inbox, Send, Mail, UserRound, Hash } from 'lucide-react';
import { STATUS, formatDate, formatDocumentTitle, daysLeft, getStatus, summarize, filterRecords, isReminderDay, validateRecord } from './model.js';
import { IS_LIVE, loadBootstrap, saveDocument, closeDocument, renewDocument, getDocumentHistory, listArchivedDocuments, openDocumentAttachment } from './api.js';
import RecipientsDialog, { useModal } from './RecipientsDialog.jsx';

const DataContext = createContext(null);

function Icon({ icon: Component, ...props }) { return <Component size={20} strokeWidth={1.8} aria-hidden="true" {...props} />; }
function StatusBadge({ record }) {
  const { today } = useContext(DataContext);
  const status = STATUS[getStatus(record, today)];
  return <span className={`badge ${status.tone}`}><span className="status-dot" />{status.label}</span>;
}
function Remaining({ record }) {
  const { today } = useContext(DataContext);
  if (record.expiryMode === 'undated') return null;
  const days = daysLeft(record.endDate, today);
  return <span className={`remaining ${STATUS[getStatus(record, today)].tone}`}>{days < 0 ? `เกิน ${Math.abs(days)} วัน` : days === 0 ? 'ครบกำหนดวันนี้' : `เหลือ ${days} วัน`}</span>;
}

function deadlineLabel(record) {
  return record.expiryMode === 'undated' ? STATUS.undated.label : formatDate(record.endDate);
}

function DocumentTitle({ record }) {
  const company = typeof record?.companyName === 'string' ? record.companyName.trim() : '';
  const name = typeof record?.name === 'string' ? record.name.trim() : '';
  if (company && name) {
    return <span className="doc-title-text">{company}<span className="doc-title-sep" aria-hidden="true"> — </span>{name}</span>;
  }
  return <span className="doc-title-text">{name || company}</span>;
}

function isBackdropPointerDown(event) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
}

function canPreviewPdfInline() {
  if (typeof navigator === 'undefined') return false;
  return navigator.pdfViewerEnabled !== false && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

function AttachmentButton({ record }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const dialog = useRef(null);
  useModal(dialog, open);
  useEffect(() => {
    if (!open || !record.attachment) return;
    let current = true;
    let url;
    const request = IS_LIVE
      ? openDocumentAttachment(record.id)
      : record.demoFile
        ? Promise.resolve({
            name: record.attachment.name,
            blob: /\.pdf$/i.test(record.attachment.name) ? new Blob([record.demoFile], { type: 'application/pdf' }) : record.demoFile,
          })
        : Promise.reject(new Error('ไม่พบไฟล์แนบตัวอย่าง'));
    request.then(({ name, blob }) => {
      if (!current) return;
      url = URL.createObjectURL(blob);
      setResult({ name, url, pdf: /\.pdf$/i.test(name), inlinePdf: /\.pdf$/i.test(name) && canPreviewPdfInline() });
    }).catch(reason => { if (current) setError(reason.message); });
    return () => { current = false; if (url) URL.revokeObjectURL(url); };
  }, [open, record.id, record.attachment, record.demoFile]);
  if (!record.attachment) return null;
  function close() { setOpen(false); setResult(null); setError(''); }
  return <>
    <button type="button" className="text-button attachment-button" onClick={() => setOpen(true)}><Icon icon={FileText} size={16} />เปิดไฟล์แนบ</button>
    {open && <dialog ref={dialog} className="record-dialog attachment-dialog" aria-label="ไฟล์แนบ" onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}>
      <div className="dialog-header"><h2>{record.attachment.name}</h2><button type="button" className="icon-button" aria-label="ปิดไฟล์แนบ" onClick={close}><Icon icon={X} /></button></div>
      <div className="dialog-body">
        {!result && !error && <p role="status">กำลังตรวจสิทธิ์และโหลดไฟล์…</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {result?.inlinePdf && <iframe title={result.name} src={result.url} />}
        {result && <div className="attachment-actions">
          {result.pdf && <a className="button secondary small" href={result.url} target="_blank" rel="noopener noreferrer">เปิดในแท็บใหม่</a>}
          <a className="button secondary small" href={result.url} download={result.name}>ดาวน์โหลดไฟล์</a>
        </div>}
      </div>
    </dialog>}
  </>;
}

function Confirmation({ titleId, onCancel, busy = false, children }) {
  const ref = useRef(null);
  useModal(ref);
  return <dialog ref={ref} className="confirm-dialog" role="alertdialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!busy) onCancel(); }}>{children}</dialog>;
}

function RecordForm({ record, defaultBranch, renewing = false, onClose, onSave, onReload, onOpenRecipients }) {
  const { branches: BRANCHES, recipients: RECIPIENTS, recipientSettings = [], records: existingRecords = [] } = useContext(DataContext);
  const dialog = useRef(null);
  const errorRef = useRef(null);
  const submitPending = useRef(false);
  const savedDatedRef = useRef(null);
  const backdropDown = useRef(false);
  const [draft, setDraft] = useState(record ? { ...record, companyName: record.companyName || '', documentNumber: record.documentNumber || '', startDate: renewing ? '' : record.startDate, endDate: renewing ? '' : record.endDate, reminderDays: [...(record.reminderDays || [])], recipientIds: [...(record.recipientIds || [])] } : { companyName: '', documentNumber: '', name: '', detail: '', branch: defaultBranch || BRANCHES[0], startDate: '', endDate: '', notify: IS_LIVE ? false : true, reminderDays: [30, 7], recipientIds: IS_LIVE ? [] : ['a'] });
  const [extraDay, setExtraDay] = useState('');
  const [attachmentChange, setAttachmentChange] = useState(null);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [retryRequest, setRetryRequest] = useState(null);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [renewConfirm, setRenewConfirm] = useState(false);
  const undated = !renewing && draft.expiryMode === 'undated';
  const previousEndDate = renewing && record.expiryMode !== 'undated' ? record.endDate : '';
  const recipientOptions = IS_LIVE
    ? recipientSettings.filter(person => (person.active && person.emailConfigured) || draft.recipientIds.includes(person.id))
    : RECIPIENTS;
  const readyRecipients = IS_LIVE ? recipientOptions.filter(person => person.active && person.emailConfigured) : recipientOptions;
  const readyRecipientCount = readyRecipients.filter(person => draft.recipientIds.includes(person.id)).length;
  const beforeDays = draft.reminderDays.filter(day => day > 0).sort((a, b) => a - b);
  const reminderSummary = [
    beforeDays.length ? `เตือน ${beforeDays.join(' และ ')} วันก่อนหมดอายุ` : '',
    draft.reminderDays.includes(0) ? 'เตือนวันครบกำหนด' : '',
  ].filter(Boolean).join(' · ');
  useModal(dialog);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const update = (key, value) => { if (saving || uncertain) return; setDraft(current => ({ ...current, [key]: value })); setError(''); setErrorCode(''); setRetryRequest(null); };
  const toggle = (key, value) => update(key, draft[key].includes(value) ? draft[key].filter(item => item !== value) : [...draft[key], value]);
  function changeExpiry(value) {
    if (saving || uncertain) return;
    if (value === 'undated') {
      savedDatedRef.current = { endDate: draft.endDate, notify: draft.notify, reminderDays: [...draft.reminderDays], recipientIds: [...draft.recipientIds] };
      setDraft(current => ({ ...current, expiryMode: 'undated', endDate: '', notify: false, reminderDays: [], recipientIds: [] }));
    } else {
      const restored = savedDatedRef.current;
      setDraft(current => ({
        ...current,
        expiryMode: 'dated',
        endDate: restored?.endDate || '',
        notify: restored?.notify ?? false,
        reminderDays: restored?.reminderDays?.length ? [...restored.reminderDays] : [30, 7],
        recipientIds: restored?.recipientIds ? [...restored.recipientIds] : [],
      }));
    }
    setExtraDay(''); setError(''); setErrorCode(''); setRetryRequest(null);
  }
  function updateAttachment(change) {
    if (saving || uncertain) return;
    setAttachmentChange(change); setRetryRequest(null); setError(''); setErrorCode('');
  }
  function selectAttachment(event) {
    if (saving || uncertain) return;
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!/\.(pdf|docx)$/i.test(file.name) || file.name.length > 200 || file.size < 1 || file.size > 5 * 1024 * 1024) {
      setError('กรุณาเลือกไฟล์ PDF หรือ DOCX ขนาดไม่เกิน 5 MiB'); return;
    }
    updateAttachment({ action: 'replace', file });
  }
  function addDay() {
    if (saving || uncertain) return;
    const day = Number(extraDay);
    if (!/^\d+$/.test(extraDay) || !isReminderDay(day)) { setError('กรุณาระบุจำนวนวันเป็นจำนวนเต็มตั้งแต่ 0 ถึง 9007199254740991'); return; }
    update('reminderDays', [...new Set([...draft.reminderDays, day])].sort((a, b) => b - a)); setExtraDay('');
  }
  function submit(event) {
    event.preventDefault();
    if (saving || submitPending.current) return;
    const normalizedDocNumber = draft.documentNumber.trim().toLowerCase();
    const demoDuplicate = !IS_LIVE && normalizedDocNumber && existingRecords.some(item => item.id !== record?.id && (item.documentNumber || '').trim().toLowerCase() === normalizedDocNumber);
    const message = (draft.notify && extraDay !== '' ? 'กดเพิ่มจำนวนวันที่กรอกไว้ หรือล้างช่องก่อนบันทึก' : validateRecord(draft, BRANCHES))
      || (demoDuplicate ? 'เลขที่เอกสารนี้ถูกใช้แล้ว กรุณาระบุเลขอื่น' : '')
      || (previousEndDate && draft.endDate <= previousEndDate ? `กรุณาเลือกวันที่สิ้นสุดรอบใหม่หลังวันที่ ${formatDate(previousEndDate)}` : '')
      || (draft.notify && readyRecipientCount !== draft.recipientIds.length ? 'กรุณาเลือกเฉพาะผู้รับที่พร้อมรับอีเมล' : '');
    if (message) { setError(message); return; }
    const normalized = { ...draft, companyName: draft.companyName.trim(), documentNumber: draft.documentNumber.trim(), name: draft.name.trim(), detail: draft.detail.trim(), reminderDays: [...new Set(draft.reminderDays)].sort((a, b) => b - a) };
    const fields = ['companyName', 'documentNumber', 'name', 'detail', 'branch', 'startDate', 'endDate', 'notify', 'reminderDays', 'recipientIds', 'expiryMode'];
    if (!renewing) fields.push('id', 'revision');
    const request = retryRequest || {
      requestId: crypto.randomUUID(),
      record: Object.fromEntries(fields.filter(key => normalized[key] !== undefined).map(key => [key, normalized[key]])),
      ...(renewing ? { id: record.id, revision: record.revision } : {}),
      ...(attachmentChange ? { attachment: attachmentChange } : {}),
    };
    if (renewing && !renewConfirm && !retryRequest) { setRenewConfirm(true); return; }
    submitPending.current = true; setRetryRequest(request); setSaving(true); setError('');
    Promise.resolve(onSave(normalized, request, renewing)).then(() => { setRetryRequest(null); }).catch(saveError => {
      setError(saveError.message);
      setErrorCode(saveError.code || '');
      setUncertain(Boolean(saveError.uncertain));
      if (!saveError.uncertain) setRetryRequest(null);
    }).finally(() => { submitPending.current = false; setSaving(false); });
  }
  return <dialog ref={dialog} className="record-dialog" aria-labelledby="form-title" onCancel={event => { event.preventDefault(); if (!saving) setCloseConfirm(true); }} onPointerDown={event => { backdropDown.current = isBackdropPointerDown(event); }} onClick={event => { if (backdropDown.current && event.target === event.currentTarget && !saving) setCloseConfirm(true); backdropDown.current = false; }}>
    <form onSubmit={submit}>
      <div className="dialog-header"><div><h2 id="form-title">{renewing ? 'ต่ออายุเอกสาร' : record ? 'แก้ไขเอกสาร' : 'เพิ่มเอกสาร'}</h2></div><button type="button" className="icon-button" aria-label="ปิดฟอร์ม" disabled={saving} onClick={() => setCloseConfirm(true)}><Icon icon={X} /></button></div>
      <div className="dialog-body">
        {!IS_LIVE && <div className="notice compact"><Icon icon={FlaskConical} /><span>ข้อมูลจำลองจะรีเซ็ตเมื่อโหลดใหม่</span></div>}
        <div className="form-section-title"><h3>ข้อมูลเอกสาร</h3></div>
        <div className="form-grid">
          <label className="field">ชื่อบริษัท<input disabled={saving || uncertain} maxLength={200} placeholder="เช่น บริษัท ABC จำกัด" value={draft.companyName} onChange={e => update('companyName', e.target.value)} /></label>
          <label className="field">ชื่อเอกสาร <span aria-hidden="true">*</span><input disabled={saving || uncertain} autoFocus required maxLength={150} placeholder="เช่น ใบเสนอราคา, พ.ร.บ." value={draft.name} onChange={e => update('name', e.target.value)} /></label>
        </div>
        <div className="title-preview" aria-live="polite">
          <span className="title-preview-label">หัวข้อที่แสดง</span>
          {draft.companyName.trim() || draft.name.trim()
            ? <strong className="title-preview-value"><DocumentTitle record={draft} /></strong>
            : <span className="title-preview-placeholder">บริษัท ABC จำกัด — ใบเสนอราคา</span>}
        </div>
        <div className="form-grid">
          <label className="field">สาขา <span aria-hidden="true">*</span><select disabled={saving || uncertain} required value={draft.branch} onChange={e => update('branch', e.target.value)}>{BRANCHES.map(branch => <option key={branch}>{branch}</option>)}</select></label>
          <label className="field">เลขที่เอกสาร<input disabled={saving || uncertain} maxLength={150} placeholder="เช่น DOC-001" value={draft.documentNumber} onChange={e => update('documentNumber', e.target.value)} /></label>
        </div>
        {!renewing && <label className="field">การหมดอายุ<select disabled={saving || uncertain} value={undated ? 'undated' : 'dated'} onChange={event => changeExpiry(event.target.value)}>
          <option value="dated">มีวันหมดอายุ</option><option value="undated">ไม่มีวันหมดอายุ</option>
        </select></label>}
        <div className="form-grid">
          <label className="field">วันที่เริ่มต้น {!undated && <span aria-hidden="true">*</span>}<input disabled={saving || uncertain} type="date" required={!undated} value={draft.startDate} onChange={e => update('startDate', e.target.value)} /><small>{draft.startDate ? `${formatDate(draft.startDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.'}</small></label>
          {!undated && <label className="field">วันที่สิ้นสุด <span aria-hidden="true">*</span>
            <input disabled={saving || uncertain} type="date" required value={draft.endDate} onChange={e => update('endDate', e.target.value)} />
            <small>{previousEndDate ? `รอบเดิมสิ้นสุด ${formatDate(previousEndDate)} · รอบใหม่ต้องสิ้นสุดหลังรอบเดิม` : draft.endDate ? `${formatDate(draft.endDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.'}</small>
          </label>}
        </div>
        <label className="field">รายละเอียดเอกสาร <span aria-hidden="true">*</span><textarea disabled={saving || uncertain} required maxLength={500} rows={2} placeholder="เช่น ต่อ พ.ร.บ. รถยนต์" value={draft.detail} onChange={e => update('detail', e.target.value)} /></label>
        {!renewing && <div className="attachment-field">
          <label className="field">ไฟล์สัญญา<input type="file" accept=".pdf,.docx" disabled={saving || uncertain} onChange={selectAttachment} /><small>PDF หรือ DOCX ขนาดไม่เกิน 5 MiB · แนบได้ 1 ไฟล์</small></label>
          {attachmentChange?.action === 'replace' && <p><strong>{attachmentChange.file.name}</strong> <button type="button" className="text-button" disabled={saving || uncertain} onClick={() => updateAttachment(null)}>ยกเลิกไฟล์ที่เลือก</button></p>}
          {!attachmentChange && record?.attachment && <p><strong>{record.attachment.name}</strong> <button type="button" className="text-button" disabled={saving || uncertain} onClick={() => updateAttachment({ action: 'remove' })}>ถอดไฟล์แนบ</button></p>}
          {attachmentChange?.action === 'remove' && <p>จะถอดไฟล์แนบเมื่อบันทึก <button type="button" className="text-button" disabled={saving || uncertain} onClick={() => updateAttachment(null)}>เก็บไฟล์เดิม</button></p>}
        </div>}
        {!undated && <>
        <div className="form-section-title"><h3>การแจ้งเตือน</h3></div>
        <div className="notification-toggle">
          <div className="toggle-description"><span className="email-mark"><Icon icon={Mail} size={18} /></span><strong>แจ้งเตือนทางอีเมล</strong></div>
          <button type="button" role="switch" aria-checked={draft.notify} aria-label="เปิดแจ้งเตือนทางอีเมล" disabled={saving || uncertain || (!readyRecipients.length && !draft.notify)} className={`switch ${draft.notify ? 'on' : ''}`} onClick={() => update('notify', !draft.notify)}><span /></button>
        </div>
        {IS_LIVE && <div className="recipient-shortcut">
          {!readyRecipients.length && <p>ยังไม่มีผู้รับที่พร้อมรับอีเมล</p>}
          <button type="button" className="button secondary small" disabled={saving || uncertain} onClick={onOpenRecipients}>จัดการผู้รับอีเมล</button>
        </div>}
        {draft.notify && <>
          <fieldset className="reminder-fieldset"><legend>แจ้งเตือนล่วงหน้า <small>เลือกได้หลายรอบ</small></legend><div className="day-options">{[...new Set([30, 15, 7, 1, 0, ...draft.reminderDays])].sort((a, b) => b - a).map(day => <button disabled={saving || uncertain} type="button" key={day} aria-pressed={draft.reminderDays.includes(day)} className={`day-chip ${draft.reminderDays.includes(day) ? 'selected' : ''}`} onClick={() => toggle('reminderDays', day)}>{draft.reminderDays.includes(day) && <Icon icon={Check} size={14} />}{day === 0 ? 'วันครบกำหนด' : `${day} วัน`}</button>)}</div><div className="custom-day"><input disabled={saving || uncertain} aria-label="จำนวนวันแจ้งเตือนเอง" type="number" min="0" step="1" placeholder="กำหนดจำนวนวันเอง" value={extraDay} onChange={e => { if (!saving && !uncertain) { setExtraDay(e.target.value); setError(''); } }} /><button disabled={saving || uncertain} type="button" className="button secondary small" onClick={addDay}><Icon icon={Plus} size={16} />เพิ่ม</button></div></fieldset>
          {recipientOptions.length > 0 &&
          <fieldset className="recipient-fieldset"><legend>ผู้รับแจ้งเตือน </legend><div className="recipient-options">{recipientOptions.map((person, index) => <label className={`recipient-option ${draft.recipientIds.includes(person.id) ? 'selected' : ''}`} key={person.id}><input disabled={saving || uncertain || ((person.active === false || (IS_LIVE && !person.emailConfigured)) && !draft.recipientIds.includes(person.id))} type="checkbox" checked={draft.recipientIds.includes(person.id)} onChange={() => toggle('recipientIds', person.id)} /><span className={`avatar person-${index}`}>{person.name.slice(0,1)}</span><span>{person.name}<small>{person.active === false ? 'ปิดใช้งาน • ยกเลิกการเลือกได้' : IS_LIVE && !person.emailConfigured ? 'ต้องตั้งค่าอีเมลก่อน' : 'พร้อมรับอีเมล'}</small></span></label>)}</div></fieldset>
          }
          <div className="message-preview" aria-live="polite"><Icon icon={Bell} size={18} /><p>{reminderSummary || 'ยังไม่ได้เลือกรอบเตือน'} · {readyRecipientCount ? `ผู้รับ ${readyRecipientCount} คน` : 'ยังไม่ได้เลือกผู้รับ'}</p></div>
        </>}
        </>}
      </div>
      <div className="dialog-footer record-footer">{error && <div ref={errorRef} tabIndex={-1} role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{error}{['CONFLICT', 'NOT_FOUND'].includes(errorCode) && <button type="button" className="text-button" onClick={onReload}>โหลดล่าสุดและทิ้งฉบับร่าง</button>}</div>}<div className="footer-actions"><button type="button" className="button secondary" disabled={saving} onClick={() => setCloseConfirm(true)}>ยกเลิก</button><button type="submit" disabled={saving} aria-busy={saving || undefined} className="button primary"><Icon icon={Check} size={18} />{saving ? 'กำลังบันทึก…' : uncertain ? 'ลองส่งคำขอเดิมอีกครั้ง' : IS_LIVE ? 'บันทึก' : 'บันทึกตัวอย่าง'}</button></div></div>
    </form>
    {renewConfirm && <Confirmation titleId="renew-confirm-title" busy={saving} onCancel={() => setRenewConfirm(false)}><h2 id="renew-confirm-title">ยืนยันการต่ออายุ</h2><p>ระบบจะปิดรอบเดิมของ “{formatDocumentTitle(record)}” และสร้างรอบใหม่ตามวันที่ที่ระบุ ต้องการดำเนินการต่อหรือไม่</p><div className="footer-actions"><button type="button" autoFocus className="button secondary" disabled={saving} onClick={() => setRenewConfirm(false)}>กลับไปตรวจสอบ</button><button type="button" className="button primary" disabled={saving} onClick={() => { setRenewConfirm(false); submit({ preventDefault() {} }); }}>ยืนยันต่ออายุ</button></div></Confirmation>}
    {closeConfirm && <Confirmation titleId="close-title" busy={saving} onCancel={() => setCloseConfirm(false)}><h2 id="close-title">ออกจากฟอร์มหรือไม่</h2><p>{uncertain ? 'ยังไม่ทราบผลการบันทึก หากออกจากฟอร์ม ระบบจะโหลดข้อมูลล่าสุดเพื่อยืนยันสถานะ' : 'ข้อมูลที่ยังไม่บันทึกจะหายไป'}</p><div className="footer-actions"><button autoFocus className="button secondary" onClick={() => setCloseConfirm(false)}>กลับไปแก้ไข</button><button className="button primary" onClick={() => { if (uncertain) onReload(); onClose(); }}>ออกจากฟอร์ม</button></div></Confirmation>}
  </dialog>;
}

function RenewButton({ record, onRenew, prominent = false }) {
  return <button className={`button ${prominent ? 'primary' : 'secondary'} small renew-button`}
    aria-label={`ต่ออายุ ${formatDocumentTitle(record)}`} disabled={!IS_LIVE}
    title={!IS_LIVE ? 'การต่ออายุใช้ได้กับข้อมูลจริง' : undefined}
    onClick={() => onRenew(record)}><Icon icon={RotateCcw} size={15} />ต่ออายุ</button>;
}

function RecordActions({ record, onEdit, onCloseRecord, onRenew, onHistory }) {
  const { readOnly } = useContext(DataContext);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  useEffect(() => {
    if (!open) return;
    function onOutside(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        menuRef.current.open = false;
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [open]);
  function runAction(action) {
    if (menuRef.current) {
      menuRef.current.open = false;
      menuRef.current.querySelector('summary')?.focus();
    }
    setOpen(false);
    action(record);
  }
  function handleToggle(event) {
    const isOpen = event.currentTarget.open;
    if (isOpen && menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect();
      setDropUp(window.innerHeight - rect.bottom < 190);
    }
    setOpen(isOpen);
  }
  return <div className="record-actions">
    {!readOnly && record.expiryMode !== 'undated' && <RenewButton record={record} onRenew={onRenew} />}
    <details ref={menuRef} className={`record-menu ${dropUp ? 'drop-up' : ''}`}
      onToggle={handleToggle}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return;
        event.stopPropagation();
        event.currentTarget.open = false;
        setOpen(false);
        event.currentTarget.querySelector('summary')?.focus();
      }}>
      <summary className="icon-button" aria-label={`จัดการ ${formatDocumentTitle(record)}`}><Icon icon={Ellipsis} size={18} /></summary>
      <div className="record-menu-actions">
        <button type="button" onClick={() => runAction(onHistory)}>ประวัติ</button>
        {!readOnly && <>
          <button type="button" onClick={() => runAction(onEdit)}>แก้ไข</button>
          <button type="button" className="danger-action" onClick={() => runAction(onCloseRecord)}>ปิดรายการ</button>
        </>}
      </div>
    </details>
  </div>;
}

function RecordIdentity({ record }) {
  return <div className="record-identity-inner">
    <strong className="record-title"><DocumentTitle record={record} /></strong>
    <small className="record-detail-text">{record.detail}</small>
    {(record.documentNumber || record.attachment) && <div className="record-meta-row">
      {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span>}
      <AttachmentButton record={record} />
    </div>}
  </div>;
}

function ReminderText({ record }) {
  return <span className={`reminder-text ${record.notify ? 'active' : ''}`}><Icon icon={Bell} size={14} />
    {record.notify ? record.reminderDays.map(day => day === 0 ? 'วันครบกำหนด' : `ก่อน ${day} วัน`).join(', ') : 'ปิดแจ้งเตือน'}
  </span>;
}

function Records({ records, filtered, onClearFilters, onAdd, ...actions }) {
  const { readOnly } = useContext(DataContext);
  if (!records.length) return <div className="empty-state">
    <span className="empty-state-icon"><Icon icon={Inbox} size={28} /></span>
    <h3>{filtered ? 'ไม่พบเอกสารที่ตรงกับตัวกรอง' : 'ยังไม่มีเอกสารที่ติดตาม'}</h3>
    <p>{filtered ? 'ลองปรับคำค้นหาหรือล้างตัวกรองเพื่อดูรายการทั้งหมด' : 'เริ่มต้นเพิ่มเอกสารฉบับแรกเพื่อติดตามวันหมดอายุและแจ้งเตือนอัตโนมัติ'}</p>
    {filtered ? <button className="button secondary" onClick={onClearFilters}>ล้างตัวกรอง</button>
      : !readOnly && <button className="button primary" onClick={onAdd}><Icon icon={Plus} size={16} />เพิ่มเอกสาร</button>}
  </div>;
  return <>
    <div className="table-wrap active-table">
      <table>
        <thead><tr><th scope="col">เอกสาร</th><th scope="col">สาขา</th><th scope="col">วันหมดอายุ</th><th scope="col">สถานะ</th><th scope="col">อีเมลแจ้งเตือน</th><th scope="col">จัดการ</th></tr></thead>
        <tbody>{records.map(record => <tr key={record.id}>
          <td className="record-identity"><RecordIdentity record={record} /></td>
          <td><span className="branch-pill"><Icon icon={Building2} size={13} />{record.branch}</span></td>
          <td className="record-deadline"><strong>{deadlineLabel(record)}</strong><Remaining record={record} />{record.startDate && <small>เริ่ม {formatDate(record.startDate)}</small>}</td>
          <td><StatusBadge record={record} /></td>
          <td><ReminderText record={record} /></td>
          <td className="record-actions-cell"><RecordActions record={record} {...actions} /></td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="mobile-records">{records.map(record => <article className="record-card" key={record.id}>
      <div className="record-card-top"><h3 className="record-title"><DocumentTitle record={record} /></h3><StatusBadge record={record} /></div>
      <p className="record-card-detail">{record.detail}</p>
      <div className="record-card-chips">
        <span className="meta-chip"><Icon icon={Building2} size={12} />{record.branch}</span>
        {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span>}
        {record.startDate && <span className="meta-chip subtle">เริ่ม {formatDate(record.startDate)}</span>}
      </div>
      {record.expiryMode !== 'undated' && <div className="record-deadline"><strong>หมดอายุ {deadlineLabel(record)}</strong><Remaining record={record} /></div>}
      <div className="record-card-footer">
        <div className="record-card-extras">
          <ReminderText record={record} />
          <AttachmentButton record={record} />
        </div>
        <RecordActions record={record} {...actions} />
      </div>
    </article>)}</div>
  </>;
}

function UrgentDocuments({ records, branch, count, onRenew, onAdd, onView }) {
  const { readOnly, today } = useContext(DataContext);
  return <section className="panel urgent-panel" aria-labelledby="urgent-title">
    <div className="panel-heading">
      <div>
        <h2 id="urgent-title">เอกสารที่ต้องจัดการ <span className="number-pill">{records.length}</span></h2>
        <p>รายการที่หมดอายุแล้วและใกล้ครบกำหนดที่ควรเร่งดำเนินการ</p>
      </div>
      {count > 0 && <button className="text-button urgent-view" onClick={onView}>ดูทั้งหมด <Icon icon={ArrowRight} size={15} /></button>}
    </div>
    {records.length ? <><ul className="urgent-list">{records.slice(0, 5).map(record => <li className={`urgent-item ${getStatus(record, today)}`} key={record.id}>
      <div className="urgent-detail">
        <strong className="record-title"><DocumentTitle record={record} /></strong>
        <div className="urgent-meta">
          <span className="meta-chip"><Icon icon={Building2} size={12} />{record.branch}</span>
          <span>หมดอายุ {formatDate(record.endDate)}</span>
          {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={11} />{record.documentNumber}</span>}
        </div>
      </div>
      <div className="urgent-right">
        <Remaining record={record} />
        {!readOnly && <RenewButton record={record} onRenew={onRenew} prominent />}
      </div>
    </li>)}</ul>{records.length > 5 && <p className="urgent-more">แสดง 5 จาก {records.length} รายการเร่งด่วน</p>}</> : <div className="urgent-empty">
      <span className="empty-state-icon success"><Icon icon={count ? CircleCheck : Inbox} size={26} /></span>
      <p>{count ? (branch ? `ไม่มีเอกสารเร่งด่วนในสาขา${branch}` : 'ไม่มีเอกสารเร่งด่วนในขณะนี้') : `ยังไม่มีเอกสารที่ติดตาม${branch ? `ในสาขา${branch}` : ''}`}</p>
      {!count && !readOnly && <button className="button primary" onClick={onAdd}><Icon icon={Plus} size={16} />เพิ่มเอกสาร</button>}
    </div>}
  </section>;
}

function App() {
  const [displayDay, setDisplayDay] = useState(null);
  const [bootstrap, setBootstrap] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const hasBootstrap = useRef(false);
  const [page, setPage] = useState('dashboard');
  const [showArchived, setShowArchived] = useState(false);
  const [archiveInput, setArchiveInput] = useState('');
  const [archiveRequest, setArchiveRequest] = useState({ search: '', offset: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [branch, setBranch] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState('asc');
  const [showDates, setShowDates] = useState(false);
  const [form, setForm] = useState(null);
  const [historyTarget, setHistoryTarget] = useState(null);
  const [toast, setToast] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [recipientsOpen, setRecipientsOpen] = useState(false);
  const [closeTarget, setCloseTarget] = useState(null);
  const [closeError, setCloseError] = useState('');
  const [closeErrorCode, setCloseErrorCode] = useState('');
  const [closeUncertain, setCloseUncertain] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeRequest = useRef(null);
  const closePending = useRef(false);
  const sidebarRef = useRef(null);
  const menuToggle = useRef(null);
  const pageHeading = useRef(null);
  const afterMenuClose = useRef(null);
  useLayoutEffect(() => {
    if (menuOpen) {
      sidebarRef.current?.querySelector('[aria-current="page"]')?.focus();
    } else if (afterMenuClose.current) {
      const onClosed = afterMenuClose.current;
      afterMenuClose.current = null;
      onClosed();
    }
  }, [menuOpen]);
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 720px)');
    const onResize = event => {
      if (!event.matches && sidebarRef.current?.classList.contains('open')) {
        afterMenuClose.current = () => pageHeading.current?.focus({ preventScroll: true });
        setMenuOpen(false);
      }
    };
    mobile.addEventListener('change', onResize);
    return () => mobile.removeEventListener('change', onResize);
  }, []);
  useEffect(() => {
    let active = true;
    setConnectionError('');
    if (hasBootstrap.current) setRefreshing(true);
    loadBootstrap().then(data => {
      if (!active) return;
      hasBootstrap.current = true;
      setBootstrap(data);
      setRecords(data.records);
    }).catch(error => {
      if (!active) return;
      if (hasBootstrap.current) setToast(error.message);
      else setConnectionError(error.message);
    }).finally(() => {
      if (active) setRefreshing(false);
    });
    return () => { active = false; };
  }, [loadAttempt]);
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer); } }, [toast]);
  const serverTime = bootstrap?.serverTime;
  const serverDay = bootstrap?.today;
  useEffect(() => {
    if (!IS_LIVE || !serverDay) return;
    const dayMs = 86400000;
    const bangkokOffset = 7 * 3600000;
    const receivedAt = Date.now();
    const localTimeOfDay = (receivedAt + bangkokOffset) % dayMs;
    const initialTime = serverTime ?? (Date.parse(serverDay + 'T00:00:00+07:00') + localTimeOfDay);
    let timer;
    function refreshDay() {
      clearTimeout(timer);
      const bangkokTime = initialTime + (Date.now() - receivedAt) + bangkokOffset;
      const day = new Date(bangkokTime).toISOString().slice(0, 10);
      setDisplayDay(day);
      timer = setTimeout(refreshDay, dayMs - (bangkokTime % dayMs));
    }
    refreshDay();
    document.addEventListener('visibilitychange', refreshDay);
    window.addEventListener('pageshow', refreshDay);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshDay);
      window.removeEventListener('pageshow', refreshDay);
    };
  }, [serverTime, serverDay]);
  function closeMenu(onClosed = () => menuToggle.current?.focus()) {
    afterMenuClose.current = onClosed;
    setMenuOpen(false);
  }
  function handleMenuKeys(event) {
    if (!menuOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
    }
    if (event.key !== 'Tab') return;
    const items = sidebarRef.current.querySelectorAll('a[href], button:not(:disabled)');
    const first = items[0];
    const last = items[items.length - 1];
    if (event.target !== (event.shiftKey ? first : last)) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
  function openFromSidebar(open) {
    if (menuOpen) {
      closeMenu(() => {
        menuToggle.current?.focus();
        open(true);
      });
    } else {
      open(true);
    }
  }
  function navigate(next) {
    setPage(next);
    window.scrollTo({ top: 0 });
    const focusHeading = () => pageHeading.current?.focus({ preventScroll: true });
    if (menuOpen) closeMenu(focusHeading);
    else focusHeading();
  }
  function clearFilters() { setStatus(''); setSearch(''); setFrom(''); setTo(''); setSort('asc'); setShowDates(false); }
  function showActiveRecords() { setShowArchived(false); setArchiveInput(''); setArchiveRequest({ search: '', offset: 0 }); }
  function goRecords(nextStatus = '') { clearFilters(); setStatus(nextStatus); showActiveRecords(); navigate('records'); }
  function addRecord() { setForm({ record: null, branch }); }
  function openRenewal(record) { setForm({ record, renewing: true }); }
  async function saveRecord(draft, request) {
    if (IS_LIVE) {
      const data = await saveDocument(request);
      setBootstrap(data); setRecords(data.records); setForm(null);
      setToast(draft.id ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มรายการแล้ว');
      return;
    }
    const change = request.attachment;
    const saved = change ? {
      ...draft,
      attachment: change.action === 'remove' ? null : { name: change.file.name, size: change.file.size },
      demoFile: change.action === 'remove' ? null : change.file,
    } : draft;
    setRecords(current => saved.id ? current.map(item => item.id === saved.id ? saved : item) : [...current, { ...saved, id: crypto.randomUUID() }]);
    setForm(null); setToast(draft.id ? 'แก้ไขข้อมูลตัวอย่างแล้ว' : 'เพิ่มรายการตัวอย่างแล้ว');
  }
  async function renewRecord(draft, request) {
    if (!IS_LIVE) throw new Error('การต่ออายุใช้ได้กับข้อมูลจริงเท่านั้น');
    const data = await renewDocument(request);
    setBootstrap(data); setRecords(data.records); setForm(null); setHistoryTarget(null); setToast('ต่ออายุเอกสารแล้ว');
  }
  function saveRecipientSettings(data) {
    setBootstrap(data); setRecords(data.records); setToast('บันทึกผู้รับอีเมลแล้ว');
  }
  function saveOrRenew(draft, request, renewing) { return renewing ? renewRecord(draft, request) : saveRecord(draft, request); }
  async function closeRecord() {
    if (!closeTarget || closing || closePending.current) return;
    closePending.current = true;
    setClosing(true); setCloseError(''); setCloseErrorCode('');
    if (IS_LIVE) {
      if (!closeRequest.current || closeRequest.current.id !== closeTarget.id || closeRequest.current.revision !== closeTarget.revision) closeRequest.current = { requestId: crypto.randomUUID(), id: closeTarget.id, revision: closeTarget.revision };
      try { const data = await closeDocument(closeRequest.current); setBootstrap(data); setRecords(data.records); setCloseTarget(null); closeRequest.current = null; setCloseUncertain(false); setCloseError(''); setCloseErrorCode(''); setToast('ปิดรายการแล้ว'); }
      catch (error) { setCloseError(error.message); setCloseErrorCode(error.code || ''); setCloseUncertain(Boolean(error.uncertain)); }
      finally { closePending.current = false; setClosing(false); }
      return;
    }
    setRecords(current => current.filter(item => item.id !== closeTarget.id)); setCloseTarget(null); closePending.current = false; setClosing(false); setToast('ปิดรายการตัวอย่างแล้ว');
  }
  function reloadLatest() { setLoadAttempt(value => value + 1); setForm(null); setCloseTarget(null); closeRequest.current = null; setCloseError(''); setCloseErrorCode(''); setCloseUncertain(false); }
  function refreshData() { setLoadAttempt(value => value + 1); }
  function resetDemo() { setBranch(''); clearFilters(); refreshData(); }
  const today = IS_LIVE && displayDay > serverDay ? displayDay : serverDay;
  const { branches: BRANCHES = [], user = {}, readOnly = true } = bootstrap || {};
  const branchRecords = filterRecords(records, { branch, today });
  const counts = summarize(branchRecords, today);
  const visibleRecords = filterRecords(records, { branch, status, search, from, to, sort, today });
  const urgent = branchRecords.filter(record => ['soon', 'expired'].includes(getStatus(record, today)));
  const hasFilters = Boolean(branch || status || search || from || to);
  const branchCounts = BRANCHES.filter(item => !branch || item === branch).map(item => ({ name: item, ...summarize(records.filter(record => record.branch === item), today) }));
  const cards = [
    { key: 'total', title: 'เอกสารทั้งหมด', icon: Files, tone: 'blue', filter: '' },
    { key: 'normal', title: 'ยังไม่ถึงช่วงเตือน', icon: ShieldCheck, tone: 'green', filter: 'normal' },
    { key: 'soon', title: 'ใกล้หมดอายุ', icon: Clock3, tone: 'amber', filter: 'soon' },
    { key: 'expired', title: 'หมดอายุแล้ว', icon: TriangleAlert, tone: 'red', filter: 'expired' },
  ];
  if (!bootstrap) return <div className="connection-page"><span className="brand-icon"><Icon icon={FileText} size={28} /></span><h1>DocDue</h1>{connectionError ? <><h2>ยังโหลดข้อมูลไม่ได้</h2><p role="alert">{connectionError}</p><button className="button primary" onClick={() => setLoadAttempt(value => value + 1)}>ลองโหลดอีกครั้ง</button></> : <><h2>กำลังโหลดข้อมูล…</h2><p role="status">{IS_LIVE ? 'กำลังตรวจสิทธิ์และอ่าน Google Sheets' : 'กำลังเปิดต้นแบบข้อมูลจำลอง'}</p></>}</div>;
  return <DataContext.Provider value={{ ...bootstrap, records, today }}><div className="app-shell" onKeyDown={handleMenuKeys}>
    {menuOpen && <button type="button" className="sidebar-scrim" aria-label="ปิดเมนู" tabIndex={-1} onClick={() => closeMenu()} />}
    <aside ref={sidebarRef} className={`sidebar ${menuOpen ? 'open' : ''}`} id="main-sidebar">
      <div className="sidebar-top"><a className="brand" href="#" onClick={event => { event.preventDefault(); navigate('dashboard'); }}><span className="brand-icon"><Icon icon={FileText} size={25} /></span><span>Doc<span className="brand-light">Due</span></span></a><button type="button" className="icon-button sidebar-close" aria-label="ปิดเมนู" onClick={() => closeMenu()}><Icon icon={X} /></button></div>

      <div className="nav-label">เมนูหลัก</div>
      <nav aria-label="เมนูหลัก"><button className={`nav-item ${page === 'dashboard' ? 'active' : ''}`} aria-current={page === 'dashboard' ? 'page' : undefined} onClick={() => navigate('dashboard')}><Icon icon={LayoutDashboard} />ภาพรวม{page === 'dashboard' && <span className="nav-active-dot" />}</button><button className={`nav-item ${page === 'records' ? 'active' : ''}`} aria-current={page === 'records' ? 'page' : undefined} onClick={() => goRecords()}><Icon icon={Files} />รายการเอกสาร<span className="nav-count">{records.length}</span></button>{IS_LIVE && !readOnly && <button className="nav-item" onClick={() => openFromSidebar(setRecipientsOpen)}><Icon icon={Send} />ผู้รับอีเมล</button>}</nav>
      <div className="sidebar-bottom"><button className="help-button" onClick={() => openFromSidebar(setHelpOpen)}><Icon icon={CircleHelp} size={18} />{IS_LIVE ? 'วิธีใช้งาน' : 'เกี่ยวกับต้นแบบ'}<Icon icon={ArrowUpRight} size={15} /></button><div className="profile"><span className="avatar">{user.name?.slice(0, 1).toUpperCase()}</span><div>{user.name}<small>{IS_LIVE ? user.email : "บัญชีตัวอย่าง • ผู้ดูแลระบบ"}</small></div><span className="profile-dot" /></div></div>
    </aside>
    <div className="main-shell" inert={menuOpen}>
      <header className="topbar"><div className="breadcrumbs"><button ref={menuToggle} className="icon-button menu-button" aria-controls="main-sidebar" aria-label={menuOpen ? 'ปิดเมนู' : 'เปิดเมนู'} aria-expanded={menuOpen} onClick={() => menuOpen ? closeMenu() : setMenuOpen(true)}><Icon icon={Menu} /></button><span className="breadcrumb-home">พื้นที่ทำงาน</span><Icon icon={ChevronRight} size={14} /><strong>{page === 'dashboard' ? 'ภาพรวม' : 'รายการเอกสาร'}</strong></div><div className="topbar-right"><span className="prototype-pill"><span />{IS_LIVE ? "เชื่อมต่อ Google Sheets" : "ข้อมูลจำลอง"}</span><span className="topbar-divider" /><span className="avatar small-avatar">{user.name?.slice(0, 1).toUpperCase()}</span></div></header>
      <main>
        <div className="demo-banner"><div><Icon icon={IS_LIVE ? ShieldCheck : FlaskConical} size={17} /><span><strong>{IS_LIVE ? "เชื่อมต่อ Google Sheets" : "โหมดทดลอง"}</strong><span className="demo-description">{IS_LIVE ? ' · บันทึกข้อมูลจริงได้ • ส่งอีเมลจากบัญชีเจ้าของชีต' : ' · ข้อมูลจำลอง ยังไม่เชื่อม Google Sheets หรือส่งอีเมล'}</span></span></div><button type="button" disabled={refreshing} aria-busy={refreshing || undefined} onClick={IS_LIVE ? refreshData : resetDemo}><Icon icon={RotateCcw} size={13} /><span>{refreshing ? 'กำลังโหลด…' : IS_LIVE ? "โหลดข้อมูลใหม่" : "รีเซ็ตตัวอย่าง"}</span></button></div>
        <div className="page-heading">
          <div className="page-title-block">
            <h1 ref={pageHeading} tabIndex={-1}>{page === 'dashboard' ? 'ภาพรวมเอกสาร' : 'รายการเอกสาร'}</h1>
            <p>{page === 'dashboard' ? `ติดตามสถานะเอกสารทั้งหมด ${counts.total} รายการ${branch ? ` · สาขา${branch}` : ' · ทุกสาขา'}` : showArchived ? 'ค้นหาเอกสารที่ปิดรายการและประวัติย้อนหลัง' : `กำลังติดตาม ${visibleRecords.length} จาก ${counts.total} รายการ${branch ? ` · สาขา${branch}` : ''}`}</p>
          </div>
          <div className="page-actions">
            {(page === 'dashboard' || !showArchived) && <label className="branch-filter"><Icon icon={Building2} size={16} /><span className="sr-only">กรองสาขา</span><select aria-label="กรองสาขา" value={branch} onChange={event => setBranch(event.target.value)}><option value="">ทุกสาขา</option>{BRANCHES.map(item => <option key={item}>{item}</option>)}</select><Icon icon={ChevronDown} size={14} /></label>}
            <button disabled={readOnly} className="button primary add-button" onClick={addRecord}><Icon icon={Plus} size={18} />เพิ่มเอกสาร</button>
          </div>
        </div>
        {page === 'records' && IS_LIVE && <div className="archive-controls segmented-control" role="group" aria-label="มุมมองรายการเอกสาร">
          <button className="segment-button" aria-pressed={!showArchived} onClick={showActiveRecords}>กำลังติดตาม <span className="segment-count">{records.length}</span></button>
          <button className="segment-button" aria-pressed={showArchived} onClick={() => setShowArchived(true)}>ปิดแล้ว</button>
        </div>}

        {page === 'dashboard' ? <>
          <div className="stats-grid">{cards.map(card => <button key={card.key} className={`stat-card ${card.tone}`} onClick={() => goRecords(card.filter)}><div className="stat-top"><span>{card.title}</span><span className={`stat-icon ${card.tone}`}><Icon icon={card.icon} size={19} /></span></div><div className="stat-value">{counts[card.key]}<span>รายการ</span><Icon icon={ArrowUpRight} size={17} /></div></button>)}</div>

          <div className="dashboard-grid">
            <UrgentDocuments records={urgent} branch={branch} count={counts.total} onRenew={openRenewal} onAdd={addRecord} onView={() => goRecords()} />

            <div className="dashboard-side">
              <section className="panel branch-panel">
                <div className="panel-heading"><div><h2>เอกสารแยกตามสาขา</h2><p>ภาพรวมสถานะของแต่ละพื้นที่</p></div><span className="soft-icon"><Icon icon={Building2} size={19} /></span></div>
                <div className="bar-chart">{branchCounts.map(item => <div className="bar-row" key={item.name}>
                  <div className="bar-label"><span>{item.name}</span><strong>{item.total}<small> รายการ</small></strong></div>
                  <div className="bar-track" role="img" aria-label={[item.name, ...Object.entries(STATUS).map(([key, entry]) => `${entry.short} ${item[key]}`)].join(' · ')} style={{ '--bar-scale': `${(item.total / Math.max(...branchCounts.map(entry => entry.total), 1)) * 100}%` }}>
                    <div className="bar-stack">{Object.entries(STATUS).map(([key, entry]) => <span key={key} className={`bar-segment ${entry.tone}`} style={{ flex: item[key] }} />)}</div>
                  </div>
                </div>)}</div>
                <div className="chart-legend">{Object.entries(STATUS).map(([key, entry]) => <span key={key}><i className={entry.tone} />{entry.short}</span>)}</div>
              </section>

              <section className="schedule-strip"><span className="schedule-icon"><Icon icon={CalendarDays} size={19} /></span><div><strong>รอบตรวจแจ้งเตือนรายวัน</strong><p>{IS_LIVE ? "วันที่ปัจจุบัน" : "วันที่อ้างอิงจำลอง"} {formatDate(today)} · เขตเวลาไทย · เริ่มรอบ {bootstrap.notificationHour === 10 ? '10:00–11:00' : '08:00–09:00'} น.{IS_LIVE && bootstrap.notificationHour !== 10 && ' · งานค้างอาจส่งต่อภายในวัน'}</p></div>{!IS_LIVE && <span className="schedule-status"><span />ยังไม่เปิดแจ้งเตือนจริง</span>}</section>
            </div>
          </div>

        </> : showArchived ? <ArchivedRecords searchInput={archiveInput} setSearchInput={setArchiveInput} request={archiveRequest} setRequest={setArchiveRequest} onHistory={setHistoryTarget} /> : <section className="panel records-panel full-records">
          <div className="status-chips" role="group" aria-label="กรองตามสถานะด่วน">
            {[
              { key: '', label: 'ทั้งหมด', count: counts.total, tone: 'all' },
              { key: 'expired', label: 'หมดอายุแล้ว', count: counts.expired, tone: 'red' },
              { key: 'soon', label: 'ใกล้หมดอายุ', count: counts.soon, tone: 'amber' },
              { key: 'normal', label: 'ยังไม่ถึงช่วงเตือน', count: counts.normal, tone: 'green' },
              { key: 'undated', label: 'ไม่มีวันหมดอายุ', count: counts.undated, tone: 'slate' },
            ].map(chip => <button key={chip.key || 'all'} type="button" aria-pressed={status === chip.key} className={`status-chip ${chip.tone} ${status === chip.key ? 'active' : ''}`} onClick={() => setStatus(chip.key)}>
              {chip.key && <span className="status-dot" />}
              <span>{chip.label}</span>
              <span className="chip-count">{chip.count}</span>
            </button>)}
          </div>
          <div className="records-filters"><label className="search-box"><Icon icon={Search} size={17} /><span className="sr-only">ค้นหารายการ</span><input placeholder="ค้นหาบริษัท ชื่อเอกสาร เลขที่เอกสาร หรือรายละเอียด…" aria-label="ค้นหารายการ" value={search} onChange={e => setSearch(e.target.value)} /></label><label className="status-filter"><span className="sr-only">กรองสถานะ</span><select aria-label="กรองสถานะ" value={status} onChange={e => setStatus(e.target.value)}><option value="">ทุกสถานะ</option>{Object.entries(STATUS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label><button className={`button secondary filter-button ${showDates ? 'is-active' : ''}`} aria-expanded={showDates} onClick={() => setShowDates(!showDates)}><Icon icon={SlidersHorizontal} size={16} />ช่วงวันที่{(from || to) && <span className="filter-dot" />}</button><label className="sort-select"><span className="sr-only">เรียงวันสิ้นสุด</span><select aria-label="เรียงวันสิ้นสุด" value={sort} onChange={e => setSort(e.target.value)}><option value="asc">ครบกำหนดใกล้สุด</option><option value="desc">ครบกำหนดไกลสุด</option></select></label></div>
          {showDates && <div className="date-filters"><span>วันสิ้นสุด</span><label>ตั้งแต่<input type="date" aria-label="วันสิ้นสุดตั้งแต่" value={from} onChange={e => setFrom(e.target.value)} /></label><label>ถึง<input type="date" aria-label="วันสิ้นสุดถึง" value={to} onChange={e => setTo(e.target.value)} /></label><small>ปี ค.ศ.</small></div>}
          {from && to && from > to && <p className="filter-summary" role="alert">วันเริ่มช่วงต้องไม่เกินวันสิ้นช่วง</p>}
          {hasFilters && visibleRecords.length > 0 && <div className="filter-summary"><span>พบ {visibleRecords.length} รายการ</span><button className="text-button" onClick={() => { setBranch(''); clearFilters(); }}>ล้างตัวกรอง <Icon icon={X} size={14} /></button></div>}
          <Records records={visibleRecords} filtered={hasFilters} onClearFilters={() => { setBranch(''); clearFilters(); }} onAdd={addRecord} onEdit={record => setForm({ record })} onCloseRecord={setCloseTarget} onRenew={openRenewal} onHistory={record => setHistoryTarget(record)} /><div className="table-footer"><span>ทั้งหมด {visibleRecords.length} รายการ</span><span>{IS_LIVE ? "ข้อมูลจาก Google Sheets" : "ข้อมูลอยู่เฉพาะหน้านี้ • โหลดใหม่เพื่อเริ่มต้นอีกครั้ง"}</span></div>
        </section>}

      </main>
    </div>
    {form && <RecordForm key={`${form.record?.id || 'new'}-${form.renewing ? 'renew' : 'edit'}`} record={form.record} defaultBranch={form.branch} onOpenRecipients={() => setRecipientsOpen(true)} renewing={form.renewing} onClose={() => setForm(null)} onReload={reloadLatest} onSave={saveOrRenew} />}
    {historyTarget && <HistoryDialog record={historyTarget} onClose={() => setHistoryTarget(null)} />}
    {IS_LIVE && !readOnly && <RecipientsDialog open={recipientsOpen} recipients={bootstrap.recipientSettings || []} isOwner={bootstrap.isOwner === true} onClose={() => setRecipientsOpen(false)} onReload={reloadLatest} onSaved={saveRecipientSettings} />}
    {closeTarget && <Confirmation titleId="close-record-title" busy={closing} onCancel={() => { if (closeUncertain) reloadLatest(); else setCloseTarget(null); }}><h2 id="close-record-title">ปิดรายการนี้หรือไม่</h2><p>“{formatDocumentTitle(closeTarget)}” จะถูกนำออกจากรายการที่ติดตาม</p>{closeError && <div role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{closeError}{['CONFLICT', 'NOT_FOUND'].includes(closeErrorCode) && <button type="button" className="text-button" onClick={reloadLatest}>โหลดล่าสุด</button>}</div>}<div className="footer-actions"><button type="button" autoFocus className="button secondary" disabled={closing} onClick={() => { if (closeUncertain) reloadLatest(); else setCloseTarget(null); }}>ยกเลิก{closeUncertain ? 'และโหลดล่าสุด' : ''}</button><button type="button" className="button primary" disabled={closing} aria-busy={closing || undefined} onClick={closeRecord}>{closing ? 'กำลังปิด…' : closeError ? 'ลองส่งคำขอเดิมอีกครั้ง' : 'ปิดรายการ'}</button></div></Confirmation>}
    {toast && <div role="status" className="toast"><Icon icon={CircleCheck} size={19} /><span>{toast}<small>{IS_LIVE ? 'บันทึกลง Google Sheets แล้ว' : 'ยังไม่ได้บันทึกลง Google Sheets'}</small></span><button className="icon-button" aria-label="ปิดข้อความ" onClick={() => setToast('')}><Icon icon={X} size={16} /></button></div>}
    {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
  </div></DataContext.Provider>;
}

function ArchivedRecords({ searchInput, setSearchInput, request, setRequest, onHistory }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setResult(null);
    setError('');
    listArchivedDocuments(request).then(data => {
      if (active) setResult(data);
    }).catch(reason => {
      if (active) setError(reason.message);
    });
    return () => { active = false; };
  }, [request]);

  function searchArchived(event) {
    event.preventDefault();
    setRequest({ search: searchInput.trim(), offset: 0 });
  }

  function historyButton(record) {
    return <button className="text-button" aria-label={`ประวัติ ${formatDocumentTitle(record)}`} onClick={() => onHistory(record)}>ประวัติ</button>;
  }

  return <section className="panel records-panel full-records" aria-label="เอกสารที่ปิดแล้ว">
    <form className="archive-controls records-filters" onSubmit={searchArchived}>
      <label className="search-box"><Icon icon={Search} size={17} /><span className="sr-only">ค้นหาเอกสารที่ปิดแล้ว</span>
        <input maxLength={500} placeholder="ค้นหาบริษัท ชื่อเอกสาร เลขที่เอกสาร หรือรายละเอียด…" value={searchInput} onChange={event => setSearchInput(event.target.value)} />
      </label>
      <button className="button secondary" type="submit">ค้นหา</button>
    </form>
    {!result && !error && <p className="archive-message" role="status">กำลังโหลดรายการที่ปิดแล้ว…</p>}
    {error && <div className="archive-message" role="alert">{error} <button className="text-button" onClick={() => setRequest({ ...request })}>ลองอีกครั้ง</button></div>}
    {result && !result.records.length && <p className="archive-message">ไม่พบรายการที่ปิดแล้ว</p>}
    {result && result.records.length > 0 && <>
      <div className="table-wrap active-table"><table>
        <thead><tr><th scope="col">ชื่อรายการ / เอกสาร</th><th scope="col">สาขา</th><th scope="col">วันสิ้นสุด</th><th scope="col">ประวัติ</th></tr></thead>
        <tbody>{result.records.map(record => <tr key={record.id}>
          <td className="record-identity"><div className="record-identity-inner"><strong className="record-title"><DocumentTitle record={record} /></strong><small className="record-detail-text">{record.detail}</small>{record.documentNumber && <div className="record-meta-row"><span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span></div>}</div></td>
          <td><span className="branch-pill"><Icon icon={Building2} size={13} />{record.branch}</span></td>
          <td className="record-deadline"><strong>{deadlineLabel(record)}</strong></td>
          <td><div className="archived-actions">{historyButton(record)} <AttachmentButton record={record} /></div></td>
        </tr>)}</tbody>
      </table></div>
      <div className="mobile-records">{result.records.map(record => <article className="record-card" key={record.id}>
        <h3 className="record-title"><DocumentTitle record={record} /></h3>
        <p className="record-card-detail">{record.detail}</p>
        <div className="record-card-chips">
          <span className="meta-chip"><Icon icon={Building2} size={12} />{record.branch}</span>
          {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span>}
          <span className="meta-chip subtle">{deadlineLabel(record)}</span>
        </div>
        <div className="record-card-actions">{historyButton(record)}<AttachmentButton record={record} /></div>
      </article>)}</div>
    </>}
    {result && (request.offset > 0 || result.nextOffset !== null) && <div className="table-footer">
      <button className="button secondary" disabled={!request.offset} onClick={() => setRequest({ ...request, offset: request.offset - 50 })}>ก่อนหน้า</button>
      <button className="button secondary" disabled={result.nextOffset === null} onClick={() => setRequest({ ...request, offset: result.nextOffset })}>ถัดไป</button>
    </div>}
  </section>;
}

function HistoryDialog({ record, onClose }) {
  const ref = useRef(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useModal(ref);
  useEffect(() => {
    let active = true;
    if (!IS_LIVE) { setResult({ records: [record], audit: [] }); return () => { active = false; }; }
    getDocumentHistory({ id: record.id }).then(data => { if (active) setResult(data); }).catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [record]);
  const lifecycleLabel = value => ({ active: 'รอบปัจจุบัน', renewed: 'ต่ออายุแล้ว', archived: 'ปิดแล้ว' }[value] || value || '—');
  const auditActionLabel = value => value?.startsWith('conflict:') ? 'การบันทึกขัดแย้ง · รอเจ้าของตรวจสอบ' : ({ create: 'เพิ่มรายการ', update: 'แก้ไขรายการ', close: 'ปิดรายการ', renew: 'ต่ออายุเอกสาร' }[value] || value || 'กิจกรรม');
  const notificationLabel = status => ({ accepted: 'ส่งอีเมลแล้ว', superseded: 'ข้ามรอบเก่า', cancelled: 'ยกเลิก', pending: 'รอส่ง', sending: 'กำลังส่ง', retry: 'รอลองใหม่', needs_review: 'ต้องตรวจสอบ', needs_fix: 'ต้องแก้ไข' }[status] || status);
  const formatAuditAt = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: 'Asia/Bangkok', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  };
  return <dialog ref={ref} className="record-dialog history-dialog" aria-labelledby="history-title" onCancel={onClose}>
    <div className="dialog-header"><div><h2 id="history-title">ประวัติเอกสาร</h2><p><DocumentTitle record={record} /> · {record.branch}</p></div><button className="icon-button" aria-label="ปิดประวัติ" onClick={onClose}><Icon icon={X} /></button></div>
    <div className="dialog-body">{!result && !error && <p role="status">กำลังโหลดประวัติ…</p>}{error && <div role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{error}<button className="text-button" onClick={() => { setError(''); setResult(null); getDocumentHistory({ id: record.id }).then(setResult).catch(reason => setError(reason.message)); }}>ลองอีกครั้ง</button></div>}{result && <>{!IS_LIVE && <p className="muted">ข้อมูลตัวอย่างแสดงเฉพาะรายการนี้ ไม่มีประวัติการเปลี่ยนแปลง</p>}<div className="history-list">{result.records.map(item => <article className="history-item" key={item.id}><div className="history-item-head"><strong className="record-title"><DocumentTitle record={item} /></strong><span className={`history-lifecycle ${item.lifecycle || ''}`}>{lifecycleLabel(item.lifecycle)}</span></div><p>{item.detail} · {item.branch}</p>{item.documentNumber && <div className="record-meta-row"><span className="doc-number-chip"><Icon icon={Hash} size={12} />{item.documentNumber}</span></div>}<small>{item.startDate && `${formatDate(item.startDate)} – `}{deadlineLabel(item)} · revision {item.revision}</small><AttachmentButton record={item} />{result.notifications?.filter(job => job.documentId === item.id).map(job => <small key={job.id}>{job.recipientName ? `ชื่อผู้รับปัจจุบัน ${job.recipientName}` : "ไม่พบชื่อผู้รับ"} · รอบ {job.milestoneDays} วัน ({formatDate(job.dueDate)}) · {notificationLabel(job.status)}</small>)}</article>)}</div>{result.audit.length > 0 && <><h3 className="history-audit-heading">กิจกรรม</h3><ul className="history-audit">{result.audit.map((item, index) => <li key={`${item.at}-${index}`}><strong>{auditActionLabel(item.action)}</strong><span>{item.actor || 'ผู้ดูแล'} · {formatAuditAt(item.at)}</span></li>)}</ul></>}</>}</div>
    <div className="dialog-footer"><button className="button secondary" onClick={onClose}>ปิด</button></div>
  </dialog>;
}

function HelpDialog({ onClose }) {
  const ref = useRef(null);
  const backdropDown = useRef(false);
  useModal(ref);
  if (IS_LIVE) return <dialog ref={ref} className="help-dialog" aria-labelledby="live-help-title" onCancel={onClose}><div className="dialog-header"><h2 id="live-help-title">การจัดการข้อมูลจริง</h2><button type="button" className="icon-button" aria-label="ปิดคำแนะนำ" onClick={onClose}><Icon icon={X} /></button></div><div className="dialog-body"><p>ข้อมูลอ่านและบันทึกลง Google Sheets ตามสิทธิ์บัญชีที่ได้รับอนุญาต ใช้วันที่ปัจจุบันตามเวลาไทย การเพิ่ม แก้ไข และปิดรายการจะอัปเดตข้อมูลจริงหลังบันทึกสำเร็จ</p><p>การแจ้งเตือนทางอีเมลต้องเปิดแจ้งเตือนในเอกสารและเลือกผู้รับที่เปิดใช้งาน การส่งตามกำหนดจะออกจากบัญชีเจ้าของชีตเสมอ ปุ่มโหลดข้อมูลใหม่จะอ่านตารางอีกครั้ง</p></div><div className="dialog-footer"><button type="button" className="button primary" onClick={onClose}>เข้าใจแล้ว</button></div></dialog>;
  return <dialog ref={ref} className="help-dialog" aria-labelledby="help-title" onCancel={onClose} onPointerDown={event => { backdropDown.current = isBackdropPointerDown(event); }} onClick={event => { if (backdropDown.current && event.target === event.currentTarget) onClose(); backdropDown.current = false; }}><div className="dialog-header"><div><span className="eyebrow">PROTOTYPE GUIDE</span><h2 id="help-title">เกี่ยวกับต้นแบบ</h2></div><button type="button" className="icon-button" aria-label="ปิดคำแนะนำ" onClick={onClose}><Icon icon={X} /></button></div><div className="dialog-body"><p>เซสชั่น 2 ใช้ตรวจหน้าตาและขั้นตอนใช้งานด้วยข้อมูลจำลอง 12 รายการ วันที่อ้างอิง 06/05/2027</p><div className="help-feature"><Icon icon={LayoutDashboard} /><div><strong>ทดลองได้ตอนนี้</strong><p>ดู Dashboard กรอง/ค้นหา เพิ่มและแก้ไขรายการ เลือกรอบเตือนและผู้รับ ข้อมูลรีเซ็ตเมื่อโหลดใหม่</p></div></div><div className="help-feature"><Icon icon={Users} /><div><strong>ยังไม่ใช่ระบบจริง</strong><p>ชื่อผู้ดูแลเป็นชื่อจำลอง ยังไม่ได้ลงชื่อเข้าใช้ เชื่อม Google Sheets หรือส่งอีเมล</p></div></div><div className="help-feature"><Icon icon={Info} /><div><strong>ขั้นตอนถัดไป</strong><p>เชื่อมระบบและสิทธิ์ในเซสชั่น 3 จัดการข้อมูลจริงในเซสชั่น 4 ต่ออายุในเซสชั่น 5 และอีเมลในเซสชั่น 6–7</p></div></div></div><div className="dialog-footer"><button type="button" className="button primary" onClick={onClose}>เข้าใจแล้ว</button></div></dialog>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
