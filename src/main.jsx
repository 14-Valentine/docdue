import React, { createContext, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { LayoutDashboard, Files, Bell, BellOff, Building2, Plus, ArrowUpRight, ArrowRight, ChevronDown, Search, SlidersHorizontal, CalendarDays, Clock3, ShieldCheck, TriangleAlert, CircleCheck, X, Ellipsis, RotateCcw, Check, Info, FlaskConical, FileText, Users, Menu, ChevronRight, CircleHelp, Inbox, Send, Mail, UserRound, Hash, Tag, MapPin, Banknote, Database } from 'lucide-react';
import { STATUS, formatDate, formatDocumentTitle, formatBudget, formatBudgetSatang, formatExpiryMonth, formatThaiDateTime, daysLeft, getStatus, summarize, summarizeRisks, summarizeBudgets, buildExpiryTimeline, filterRecords, isReminderDay, validateRecord, startYear, documentTypeKey, buildRecordIndex, buildRecipientMap, paginateRecords, clampRecordsPageState, isNotStarted, MAX_REMINDER_ROUNDS, toggleReminderDay, snapshotRecordDraft, isRecordDraftDirty, documentTypesFromRecords, mergeDocumentRecords, subscribeModalHost, RECORDS_PAGE_SIZE } from './model.js';
import { IS_LIVE, loadBootstrap, saveDocument, closeDocument, renewDocument, getDocumentHistory, listArchivedDocuments, openDocumentAttachment, encodeAttachment, isAllowedAttachment, safeAppUrl, sanitizeAttachmentName, getSystemHealth } from './api.js';
import RecipientsDialog, { useModal } from './RecipientsDialog.jsx';

const DataContext = createContext(null);

class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { hasError: false }; }
  static getDerivedStateFromError() { return { hasError: true }; }
  render() {
    if (this.state.hasError) {
      return <div className="connection-page"><h1>DocDue</h1><h2>เกิดข้อผิดพลาดในการแสดงผล</h2><p role="alert">กรุณารีเฟรชหน้าเว็บเพื่อโหลดข้อมูลใหม่ หรือติดต่อผู้ดูแลระบบ</p><button type="button" className="button primary" onClick={() => window.location.reload()}>รีเฟรชหน้าเว็บ</button></div>;
    }
    return this.props.children;
  }
}

function Icon({ icon: Component, ...props }) { return <Component size={20} strokeWidth={1.8} aria-hidden="true" {...props} />; }
function StatusBadge({ record }) {
  const { today, recordIndex } = useContext(DataContext);
  const status = STATUS[recordIndex?.get(record.id)?.status ?? getStatus(record, today)];
  return <span className="badge-stack">
    {isNotStarted(record, today) && <span className="badge future-start" title="ยังไม่ถึงวันที่เริ่มต้น">ยังไม่เริ่ม</span>}
    <span className={`badge ${status.tone}`}><span className="status-dot" />{status.label}</span>
  </span>;
}
function Remaining({ record }) {
  const { today, recordIndex } = useContext(DataContext);
  if (record.expiryMode === 'undated') return null;
  const cached = recordIndex?.get(record.id);
  const days = cached?.days ?? daysLeft(record.endDate, today);
  return <span className={`remaining ${STATUS[cached?.status ?? getStatus(record, today)].tone}`}>{days < 0 ? `เกิน ${Math.abs(days)} วัน` : days === 0 ? 'ครบกำหนดวันนี้' : `เหลือ ${days} วัน`}</span>;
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

const THAI_NUMBER_FORMAT = new Intl.NumberFormat('th-TH');
const EMPTY_BRANCHES = [];
const EMPTY_RECORDS = [];
const EMPTY_BRANCH_COUNTS = [];
const EMPTY_COUNTS = { total: 0, normal: 0, soon: 0, expired: 0, undated: 0 };
const EMPTY_RISKS = { notifyOff: 0, recipientIssue: 0, total: 0 };
const EMPTY_BUDGETS = { totalBudgetSatang: 0n, budgetedCount: 0, urgentBudgetSatang: 0n, urgentBudgetedCount: 0, totalRecords: 0 };

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia(query);
    const onChange = event => setMatches(event.matches);
    setMatches(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

function RecordExtraMeta({ record, budgetText = formatBudget(record.budget) }) {
  if (!record.documentType && !record.location && !budgetText) return null;
  return <>
    {record.documentType && <span className="meta-chip subtle"><Icon icon={Tag} size={11} />{record.documentType}</span>}
    {record.location && <span className="meta-chip subtle"><Icon icon={MapPin} size={11} />{record.location}</span>}
    {budgetText && <span className="meta-chip subtle"><Icon icon={Banknote} size={11} />{budgetText} บาท</span>}
  </>;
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

function attachmentViewerState(blob, inlineSupported) {
  const pdf = blob?.type === 'application/pdf';
  return { pdf, inlinePdf: pdf && inlineSupported };
}

function AttachmentDialog({ record, standalone = false, onClose }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const dialog = useRef(null);
  useModal(dialog);
  const attachmentName = record.attachment?.name || '';
  const attachmentSize = record.attachment?.size || 0;
  useEffect(() => {
    let current = true;
    let url;
    setResult(null);
    setError('');
    const request = IS_LIVE
      ? openDocumentAttachment(record.id)
      : record.demoFile
        ? Promise.resolve({
            name: attachmentName,
            blob: /\.pdf$/i.test(attachmentName) ? new Blob([record.demoFile], { type: 'application/pdf' }) : record.demoFile,
          })
        : Promise.reject(new Error('ไม่พบไฟล์แนบตัวอย่าง'));
    request.then(({ name, blob }) => {
      if (!current) return;
      url = URL.createObjectURL(blob);
      setResult({ name, url, ...attachmentViewerState(blob, canPreviewPdfInline()) });
    }).catch(reason => { if (current) setError(reason.message); });
    return () => { current = false; if (url) URL.revokeObjectURL(url); };
  }, [record.id, attachmentName, attachmentSize, record.demoFile]);
  const appUrl = standalone ? safeAppUrl(globalThis.DOCDUE_APP_URL) : '';
  return <dialog ref={dialog} className="record-dialog attachment-dialog" aria-label="ไฟล์แนบ" onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
    <div className="dialog-header"><h2>{result?.name || record.attachment.name}</h2><button type="button" className="icon-button" aria-label="ปิดไฟล์แนบ" onClick={onClose}><Icon icon={X} /></button></div>
    <div className="dialog-body">
      {!result && !error && <p role="status">กำลังตรวจสิทธิ์และโหลดไฟล์…</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {result?.inlinePdf && <iframe title={result.name} src={result.url} />}
      {result && !result.inlinePdf && <p className="muted attachment-note">{result.pdf ? 'เบราว์เซอร์นี้ไม่รองรับการแสดงตัวอย่าง PDF ในหน้านี้ กรุณาเปิดในแท็บใหม่หรือดาวน์โหลดไฟล์' : 'ไฟล์ DOCX ไม่สามารถแสดงตัวอย่างในหน้านี้ได้ กรุณาดาวน์โหลดไฟล์เพื่อเปิดดู'}</p>}
      {(result || appUrl) && <div className="attachment-actions">
        {result?.pdf && <a className="button secondary small" href={result.url} target="_blank" rel="noopener noreferrer">เปิดในแท็บใหม่</a>}
        {result && <a className="button secondary small" href={result.url} download={result.name}>ดาวน์โหลดไฟล์</a>}
        {appUrl && <a className="button primary small" href={appUrl} target="_top">เปิดหน้าหลัก DocDue</a>}
      </div>}
    </div>
  </dialog>;
}

function AttachmentButton({ record, standalone = false }) {
  const { openAttachment } = useContext(DataContext) || {};
  const [open, setOpen] = useState(standalone);
  if (!record.attachment) return null;
  return <>
    {(!standalone || !open) && <button type="button" className="text-button attachment-button" onClick={() => standalone ? setOpen(true) : openAttachment?.(record)}><Icon icon={FileText} size={16} />เปิดไฟล์แนบ</button>}
    {standalone && open && <AttachmentDialog record={record} standalone onClose={() => setOpen(false)} />}
  </>;
}

function validateAttachmentFile(file) {
  if (!file) return null;
  const safeName = sanitizeAttachmentName(file.name);
  if (!isAllowedAttachment(safeName, file.type) || file.size < 1 || file.size > 5 * 1024 * 1024) return null;
  return safeName === file.name ? file : new File([file], safeName, { type: file.type, lastModified: file.lastModified });
}

function Confirmation({ titleId, onCancel, busy = false, children }) {
  const ref = useRef(null);
  useModal(ref);
  return <dialog ref={ref} className="confirm-dialog" role="alertdialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!busy) onCancel(); }}>{children}</dialog>;
}

function RecordForm({ record, defaultBranch, documentTypes, renewing = false, onClose, onSave, onReload, onOpenRecipients }) {
  const { branches: BRANCHES, recipients: RECIPIENTS, recipientSettings = [], records: existingRecords = [] } = useContext(DataContext);
  const dialog = useRef(null);
  const errorRef = useRef(null);
  const submitPending = useRef(false);
  const startDateInputRef = useRef(null);
  const endDateInputRef = useRef(null);
  const savedDatedRef = useRef(null);
  const backdropDown = useRef(false);
  const [draft, setDraft] = useState(() => {
    if (!record) return { companyName: '', documentNumber: '', documentType: '', location: '', budget: '', name: '', detail: '', branch: defaultBranch || BRANCHES[0], expiryMode: 'dated', startDate: '', endDate: '', notify: IS_LIVE ? false : true, reminderDays: [30, 7], recipientIds: IS_LIVE ? [] : ['a'] };
    const undated = record.expiryMode === 'undated';
    const clearStrayAlerts = undated && !record.notify;
    return { ...record, companyName: record.companyName || '', documentNumber: record.documentNumber || '', documentType: record.documentType || '', location: record.location || '', budget: record.budget === undefined || record.budget === null ? '' : String(record.budget), expiryMode: undated ? 'undated' : 'dated', startDate: renewing ? '' : record.startDate, endDate: renewing ? '' : record.endDate, reminderDays: clearStrayAlerts ? [] : [...(record.reminderDays || [])], recipientIds: clearStrayAlerts ? [] : [...(record.recipientIds || [])] };
  });
  const initialDraftSnapshot = useRef(null);
  if (initialDraftSnapshot.current === null) initialDraftSnapshot.current = snapshotRecordDraft(draft);
  const [extraDay, setExtraDay] = useState('');
  const [attachmentChange, setAttachmentChange] = useState(null);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [retryRequest, setRetryRequest] = useState(null);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [renewConfirm, setRenewConfirm] = useState(false);
  const isDirty = isRecordDraftDirty(draft, initialDraftSnapshot.current, extraDay, attachmentChange);
  function requestClose() {
    if (saving) return;
    if (!isDirty && !uncertain) { onClose(); return; }
    setCloseConfirm(true);
  }
  const undated = !renewing && draft.expiryMode === 'undated';
  const previousEndDate = renewing && record.expiryMode !== 'undated' ? record.endDate : '';
  const recipientIds = draft.recipientIds;
  const reminderDays = draft.reminderDays;
  const availableRecipientIds = useMemo(() => new Set(RECIPIENTS.map(person => person.id)), [RECIPIENTS]);
  const recipientOptions = useMemo(() => IS_LIVE
    ? recipientSettings.filter(person => (person.active && person.emailConfigured && availableRecipientIds.has(person.id)) || recipientIds.includes(person.id))
    : RECIPIENTS, [RECIPIENTS, recipientSettings, availableRecipientIds, recipientIds]);
  const readyRecipients = useMemo(() => IS_LIVE ? recipientOptions.filter(person => person.active && person.emailConfigured && availableRecipientIds.has(person.id)) : recipientOptions, [recipientOptions, availableRecipientIds]);
  const readyRecipientCount = useMemo(() => readyRecipients.filter(person => recipientIds.includes(person.id)).length, [readyRecipients, recipientIds]);
  const beforeDays = useMemo(() => reminderDays.filter(day => day > 0).sort((a, b) => a - b), [reminderDays]);
  const reminderSummary = useMemo(() => [
    beforeDays.length ? `เตือน ${beforeDays.join(' และ ')} วันก่อนหมดอายุ` : '',
    reminderDays.includes(0) ? 'เตือนวันครบกำหนด' : '',
  ].filter(Boolean).join(' · '), [beforeDays, reminderDays]);
  const presetDays = useMemo(() => [...new Set([30, 15, 7, 1, 0, ...reminderDays])].sort((a, b) => b - a), [reminderDays]);
  const reminderCapReached = reminderDays.length >= MAX_REMINDER_ROUNDS;
  useModal(dialog);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const update = useCallback((key, value) => {
    if (saving || uncertain) return;
    setDraft(current => ({ ...current, [key]: value }));
    setError(''); setErrorCode(''); setRetryRequest(null);
  }, [saving, uncertain]);
  const toggle = useCallback((key, value) => {
    if (saving || uncertain) return;
    if (key === 'reminderDays') {
      const nextSelection = toggleReminderDay(reminderDays, value);
      if (nextSelection.error) { setError(nextSelection.error); setErrorCode(''); setRetryRequest(null); return; }
      setDraft(current => ({ ...current, reminderDays: nextSelection.days }));
    } else {
      setDraft(current => ({ ...current, [key]: current[key].includes(value) ? current[key].filter(item => item !== value) : [...current[key], value] }));
    }
    setError(''); setErrorCode(''); setRetryRequest(null);
  }, [saving, uncertain, reminderDays]);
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
        reminderDays: restored?.reminderDays ? [...restored.reminderDays] : [30, 7],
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
    const safeFile = validateAttachmentFile(file);
    if (!safeFile) {
      setError('กรุณาเลือกไฟล์ PDF หรือ DOCX ขนาดไม่เกิน 5 MiB'); return;
    }
    updateAttachment({ action: 'replace', file: safeFile });
  }
  function addDay() {
    if (saving || uncertain) return;
    const day = Number(extraDay);
    if (!/^\d+$/.test(extraDay) || !isReminderDay(day)) { setError('กรุณาระบุจำนวนวันเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป'); return; }
    if (!reminderDays.includes(day) && reminderDays.length >= MAX_REMINDER_ROUNDS) { setError('เลือกรอบแจ้งเตือนได้สูงสุด 100 รอบ'); return; }
    update('reminderDays', [...new Set([...reminderDays, day])].sort((a, b) => b - a)); setExtraDay('');
  }
  async function submit(event) {
    event.preventDefault();
    if (saving || submitPending.current) return;
    const normalizedDocNumber = draft.documentNumber.trim().toLowerCase();
    const demoDuplicate = !IS_LIVE && normalizedDocNumber && existingRecords.some(item => item.id !== record?.id && (item.documentNumber || '').trim().toLowerCase() === normalizedDocNumber);
    const cleanedRecipientIds = draft.notify
      ? draft.recipientIds
      : draft.recipientIds.filter(id => availableRecipientIds.has(id) || (record?.recipientIds || []).includes(id));
    const draftToValidate = draft.notify ? draft : { ...draft, recipientIds: cleanedRecipientIds };
    const startDateError = undated ? 'กรุณาระบุวันที่เริ่มต้นให้ถูกต้อง หรือล้างช่องให้ว่าง' : 'กรุณาระบุวันที่เริ่มต้นให้ถูกต้อง';
    const message = (startDateInputRef.current?.validity?.badInput ? startDateError : '')
      || (!undated && endDateInputRef.current?.validity?.badInput ? 'กรุณาระบุวันที่สิ้นสุดให้ถูกต้อง' : '')
      || (draft.notify && extraDay !== '' ? 'กดเพิ่มจำนวนวันที่กรอกไว้ หรือล้างช่องก่อนบันทึก' : validateRecord(draftToValidate, BRANCHES))
      || (demoDuplicate ? 'เลขที่เอกสารนี้ถูกใช้แล้ว กรุณาระบุเลขอื่น' : '')
      || (previousEndDate && draft.endDate <= previousEndDate ? `กรุณาเลือกวันที่สิ้นสุดรอบใหม่หลังวันที่ ${formatDate(previousEndDate)}` : '')
      || (draft.notify && readyRecipientCount !== draft.recipientIds.length ? 'กรุณาเลือกเฉพาะผู้รับที่พร้อมรับอีเมล' : '');
    if (message) { setError(message); return; }
    const trimmedBudget = typeof draft.budget === 'string' ? draft.budget.trim() : draft.budget;
    const normalized = { ...draftToValidate, companyName: draft.companyName.trim(), documentNumber: draft.documentNumber.trim(), documentType: (draft.documentType || '').trim(), location: (draft.location || '').trim(), name: draft.name.trim(), reminderDays: [...new Set(draft.reminderDays)].sort((a, b) => b - a) };
    normalized.budget = trimmedBudget === '' || trimmedBudget === undefined ? '' : Number(trimmedBudget);
    const fields = ['companyName', 'documentNumber', 'name', 'branch', 'startDate', 'endDate', 'notify', 'reminderDays', 'recipientIds', 'expiryMode', 'documentType', 'location', 'budget'];
    if (!renewing) fields.push('id', 'revision');
    if (renewing && !renewConfirm && !retryRequest) { setRenewConfirm(true); return; }
    submitPending.current = true; setSaving(true); setError('');
    let request = retryRequest;
    try {
      if (!request) {
        const preparedAttachment = attachmentChange
          ? (IS_LIVE ? await encodeAttachment(attachmentChange) : attachmentChange)
          : undefined;
        request = {
          requestId: crypto.randomUUID(),
          record: Object.fromEntries(fields.filter(key => normalized[key] !== undefined).map(key => [key, normalized[key]])),
          ...(renewing ? { id: record.id, revision: record.revision } : {}),
          ...(preparedAttachment ? { attachment: preparedAttachment } : {}),
        };
      }
      setRetryRequest(request);
      await Promise.resolve(onSave(normalized, request, renewing));
      setRetryRequest(null);
    } catch (saveError) {
      setError(saveError.message);
      setErrorCode(saveError.code || '');
      const keepRetryForAttachmentBusy = saveError.code === 'BUSY' && request?.attachment?.action === 'replace';
      setUncertain(Boolean(saveError.uncertain));
      if (!saveError.uncertain && !keepRetryForAttachmentBusy) {
        setRetryRequest(null);
      }
    } finally {
      submitPending.current = false;
      setSaving(false);
    }
  }
  const documentTypeOptions = useMemo(() => documentTypes.map(type => <option key={type} value={type} />), [documentTypes]);
  const reminderChipElements = useMemo(() => presetDays.map(day => {
    const selected = reminderDays.includes(day);
    return <button disabled={saving || uncertain || (!selected && reminderCapReached)} type="button" key={day} aria-pressed={selected} className={`day-chip ${selected ? 'selected' : ''}`} onClick={() => toggle('reminderDays', day)}>{selected && <Icon icon={Check} size={14} />}{day === 0 ? 'วันครบกำหนด' : `${day} วัน`}</button>;
  }), [presetDays, reminderDays, saving, uncertain, reminderCapReached, toggle]);
  const recipientOptionElements = useMemo(() => recipientOptions.map((person, index) => <label className={`recipient-option ${recipientIds.includes(person.id) ? 'selected' : ''}`} key={person.id}><input disabled={saving || uncertain || ((person.active === false || (IS_LIVE && (!person.emailConfigured || !availableRecipientIds.has(person.id)))) && !recipientIds.includes(person.id))} type="checkbox" checked={recipientIds.includes(person.id)} onChange={() => toggle('recipientIds', person.id)} /><span className={`avatar person-${index}`} aria-hidden="true">{person.name.slice(0,1)}</span><span>{person.name}<small>{person.active === false ? 'ปิดใช้งาน • ยกเลิกการเลือกได้' : IS_LIVE && !person.emailConfigured ? 'ต้องตั้งค่าอีเมลก่อน' : IS_LIVE && !availableRecipientIds.has(person.id) ? 'รอยืนยันสถานะผู้รับ' : 'พร้อมรับอีเมล'}</small></span></label>), [recipientOptions, recipientIds, saving, uncertain, availableRecipientIds, toggle]);
  return <dialog ref={dialog} className="record-dialog" aria-labelledby="form-title" onCancel={event => { event.preventDefault(); requestClose(); }} onPointerDown={event => { backdropDown.current = isBackdropPointerDown(event); }} onClick={event => { if (backdropDown.current && event.target === event.currentTarget) requestClose(); backdropDown.current = false; }}>
    <form onSubmit={submit} noValidate>
      <div className="dialog-header"><div><h2 id="form-title">{renewing ? 'ต่ออายุเอกสาร' : record ? 'แก้ไขเอกสาร' : 'เพิ่มเอกสาร'}</h2></div><button type="button" className="icon-button" aria-label="ปิดฟอร์ม" disabled={saving} onClick={requestClose}><Icon icon={X} /></button></div>
      <div className="dialog-body">
        {!IS_LIVE && <div className="notice compact"><Icon icon={FlaskConical} /><span>ข้อมูลจำลองจะรีเซ็ตเมื่อโหลดใหม่</span></div>}
        <div className="form-section-title"><h3>ข้อมูลเอกสาร</h3></div>
        <div className="form-grid">
          <label className="field">ชื่อบริษัท<input disabled={saving || uncertain} maxLength={200} placeholder="เช่น บริษัท ABC จำกัด" value={draft.companyName} onChange={e => update('companyName', e.target.value)} /></label>
          <label className="field">ชื่อเอกสาร <span aria-hidden="true">*</span><input disabled={saving || uncertain} data-autofocus autoFocus required maxLength={150} placeholder="เช่น ใบเสนอราคา, พ.ร.บ." value={draft.name} onChange={e => update('name', e.target.value)} /></label>
        </div>
        <div className="title-preview" aria-live="polite">
          <span className="title-preview-label">หัวข้อที่แสดง</span>
          {draft.companyName.trim() || draft.name.trim()
            ? <strong className="title-preview-value"><DocumentTitle record={draft} /></strong>
            : <span className="title-preview-placeholder">บริษัท ABC จำกัด — ใบเสนอราคา</span>}
        </div>
        <div className="form-grid">
          <label className="field">สาขา <span aria-hidden="true">*</span><select disabled={saving || uncertain} required value={draft.branch} onChange={e => update('branch', e.target.value)}>{draft.branch && !BRANCHES.includes(draft.branch) && <option value={draft.branch}>{draft.branch} (ปิดใช้งาน)</option>}{BRANCHES.map(branch => <option key={branch} value={branch}>{branch}</option>)}</select></label>
          <label className="field">เลขที่เอกสาร<input disabled={saving || uncertain} maxLength={150} placeholder="เช่น DOC-001" value={draft.documentNumber} onChange={e => update('documentNumber', e.target.value)} /></label>
        </div>
        <label className="field">ประเภท<input list="document-types" disabled={saving || uncertain} maxLength={100} placeholder="เช่น สัญญา, ใบอนุญาต, ประกันภัย" value={draft.documentType ?? ''} onChange={e => update('documentType', e.target.value)} /></label>
        <datalist id="document-types">{documentTypeOptions}</datalist>
        <div className="form-section-title"><h3>สถานที่และระยะเวลา</h3></div>
        <div className="form-grid">
          <label className="field">สถานที่<input disabled={saving || uncertain} maxLength={250} placeholder="เช่น สำนักงานใหญ่, คลังสินค้า" value={draft.location ?? ''} onChange={e => update('location', e.target.value)} /></label>
          <label className="field">ปี พ.ศ.<input readOnly placeholder={record ? 'คำนวณจากวันที่เริ่มต้น' : 'คำนวณจากวันที่สิ้นสุด'} value={startYear(record ? draft.startDate : draft.endDate)} /><small>{record ? 'ใช้ปีของวันที่เริ่มต้นของรายการที่บันทึก' : 'ใช้ปีของวันที่สิ้นสุดก่อนบันทึก'}</small></label>
        </div>
        {!renewing && <label className="field">การหมดอายุ<select disabled={saving || uncertain} value={undated ? 'undated' : 'dated'} onChange={event => changeExpiry(event.target.value)}>
          <option value="dated">มีวันหมดอายุ</option><option value="undated">ไม่มีวันหมดอายุ</option>
        </select></label>}
        <div className="form-grid">
          <label className="field">วันที่เริ่มต้น {!undated && <span aria-hidden="true">*</span>}<input ref={startDateInputRef} disabled={saving || uncertain} type="date" max="2399-12-31" required={!undated} value={draft.startDate} onChange={e => update('startDate', e.target.value)} /><small>{draft.startDate ? `${formatDate(draft.startDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.'}</small></label>
          {!undated && <label className="field">วันที่สิ้นสุด <span aria-hidden="true">*</span>
            <input ref={endDateInputRef} disabled={saving || uncertain} type="date" max="2399-12-31" required value={draft.endDate} onChange={e => update('endDate', e.target.value)} />
            <small>{previousEndDate ? `รอบเดิมสิ้นสุด ${formatDate(previousEndDate)} · รอบใหม่ต้องสิ้นสุดหลังรอบเดิม` : draft.endDate ? `${formatDate(draft.endDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.'}</small>
          </label>}
        </div>
        <div className="form-section-title"><h3>งบประมาณและไฟล์แนบ</h3></div>
        <label className="field">ค่าใช้จ่าย/งบประมาณ<input disabled={saving || uncertain} type="text" inputMode="decimal" placeholder="เช่น 15000 หรือ 15000.50" value={draft.budget ?? ''} onChange={e => update('budget', e.target.value)} /><small>ตัวเลขไม่ติดลบ สูงสุด 999,999,999,999.99 ทศนิยมไม่เกิน 2 ตำแหน่ง (ไม่ใส่เครื่องหมาย ,)</small></label>
        <div className="attachment-field">
          <label className="field">{renewing ? 'ไฟล์เอกสารรอบใหม่' : 'ไฟล์เอกสาร'}<input type="file" accept=".pdf,.docx" disabled={saving || uncertain} onChange={selectAttachment} /><small>{renewing ? 'PDF หรือ DOCX ขนาดไม่เกิน 5 MiB · แนบไฟล์สัญญาใหม่ได้ 1 ไฟล์ (ไม่บังคับ)' : 'PDF หรือ DOCX ขนาดไม่เกิน 5 MiB · แนบได้ 1 ไฟล์'}</small></label>
          {attachmentChange?.action === 'replace' && <p><strong>{attachmentChange.file.name}</strong> <button type="button" className="text-button" disabled={saving || uncertain} onClick={() => updateAttachment(null)}>ยกเลิกไฟล์ที่เลือก</button></p>}
          {!renewing && !attachmentChange && record?.attachment && <p><strong>{record.attachment.name}</strong> <button type="button" className="text-button" disabled={saving || uncertain} onClick={() => updateAttachment({ action: 'remove' })}>ถอดไฟล์แนบ</button></p>}
          {!renewing && attachmentChange?.action === 'remove' && <p>จะถอดไฟล์แนบเมื่อบันทึก <button type="button" className="text-button" disabled={saving || uncertain} onClick={() => updateAttachment(null)}>เก็บไฟล์เดิม</button></p>}
        </div>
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
          <fieldset className="reminder-fieldset"><legend>แจ้งเตือนล่วงหน้า <small>เลือกได้หลายรอบ</small></legend><div className="day-options">{reminderChipElements}</div><div className="custom-day"><input disabled={saving || uncertain} aria-label="จำนวนวันแจ้งเตือนเอง" type="number" min="0" step="1" placeholder="กำหนดจำนวนวันเอง" value={extraDay} onChange={e => { if (!saving && !uncertain) { setExtraDay(e.target.value); setError(''); } }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addDay(); } }} /><button disabled={saving || uncertain} type="button" className="button secondary small" onClick={addDay}><Icon icon={Plus} size={16} />เพิ่ม</button></div></fieldset>
          {recipientOptions.length > 0 &&
          <fieldset className="recipient-fieldset"><legend>ผู้รับแจ้งเตือน </legend><div className="recipient-options">{recipientOptionElements}</div></fieldset>
          }
          <div className="message-preview" aria-live="polite"><Icon icon={Bell} size={18} /><p>{reminderSummary || 'ยังไม่ได้เลือกรอบเตือน'} · {readyRecipientCount ? `ผู้รับ ${readyRecipientCount} คน` : 'ยังไม่ได้เลือกผู้รับ'}</p></div>
        </>}
        </>}
      </div>
      <div className="dialog-footer record-footer">{error && <div ref={errorRef} tabIndex={-1} role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{error}{['CONFLICT', 'NOT_FOUND'].includes(errorCode) && <button type="button" className="text-button" onClick={onReload}>โหลดล่าสุดและทิ้งฉบับร่าง</button>}</div>}<div className="footer-actions"><button type="button" className="button secondary" disabled={saving} onClick={requestClose}>ยกเลิก</button><button type="submit" disabled={saving} aria-busy={saving || undefined} className="button primary"><Icon icon={Check} size={18} />{saving ? 'กำลังบันทึก…' : uncertain ? 'ลองส่งคำขอเดิมอีกครั้ง' : IS_LIVE ? 'บันทึก' : 'บันทึกตัวอย่าง'}</button></div></div>
    </form>
    {renewConfirm && <Confirmation titleId="renew-confirm-title" busy={saving} onCancel={() => setRenewConfirm(false)}><h2 id="renew-confirm-title">ยืนยันการต่ออายุ</h2><p>ระบบจะปิดรอบเดิมของ “{formatDocumentTitle(record)}” และสร้างรอบใหม่ตามวันที่ที่ระบุ ต้องการดำเนินการต่อหรือไม่</p><div className="footer-actions"><button type="button" data-autofocus autoFocus className="button secondary" disabled={saving} onClick={() => setRenewConfirm(false)}>กลับไปตรวจสอบ</button><button type="button" className="button primary" disabled={saving} onClick={() => { setRenewConfirm(false); submit({ preventDefault() {} }); }}>ยืนยันต่ออายุ</button></div></Confirmation>}
    {closeConfirm && <Confirmation titleId="close-title" busy={saving} onCancel={() => setCloseConfirm(false)}><h2 id="close-title">ออกจากฟอร์มหรือไม่</h2><p>{uncertain ? 'ยังไม่ทราบผลการบันทึก หากออกจากฟอร์ม ระบบจะโหลดข้อมูลล่าสุดเพื่อยืนยันสถานะ' : 'ข้อมูลที่ยังไม่บันทึกจะหายไป'}</p><div className="footer-actions"><button type="button" data-autofocus autoFocus className="button secondary" onClick={() => setCloseConfirm(false)}>กลับไปแก้ไข</button><button type="button" className="button primary" onClick={() => { if (uncertain) onReload(); onClose(); }}>ออกจากฟอร์ม</button></div></Confirmation>}
  </dialog>;
}

function RenewButton({ record, onRenew, prominent = false }) {
  return <button className={`button ${prominent ? 'primary' : 'secondary'} small renew-button`}
    aria-label={`ต่ออายุ ${formatDocumentTitle(record)}`} disabled={!IS_LIVE}
    title={!IS_LIVE ? 'การต่ออายุใช้ได้กับข้อมูลจริง' : undefined}
    onClick={() => onRenew(record)}><Icon icon={RotateCcw} size={15} />ต่ออายุ</button>;
}

function RecordActions({ record, onEdit, onCloseRecord, onRenew, onHistory, prominent = false }) {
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
    document.addEventListener('focusin', onOutside);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      document.removeEventListener('focusin', onOutside);
    };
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
      const wrap = menuRef.current.closest('.table-wrap');
      const wrapStyle = wrap ? getComputedStyle(wrap) : null;
      const clipsVertical = wrapStyle && wrapStyle.overflowY !== 'visible';
      const wrapRect = clipsVertical ? wrap.getBoundingClientRect() : null;
      const spaceBelow = Math.min(window.innerHeight, wrapRect?.bottom ?? Infinity) - rect.bottom;
      const spaceAbove = rect.top - Math.max(0, wrapRect?.top ?? 0);
      const spaceBelowInWrap = wrapRect ? wrapRect.bottom - rect.bottom : spaceBelow;
      // When the wrap extends below the viewport, the user can scroll down to the menu.
      const canDropUp = wrapRect ? spaceAbove >= 150 && (spaceBelowInWrap < 160 || spaceAbove >= spaceBelow) : spaceAbove >= spaceBelow;
      setDropUp(spaceBelow < 160 && canDropUp);
    }
    setOpen(isOpen);
  }
  return <div className="record-actions">
    {!readOnly && record.expiryMode !== 'undated' && <RenewButton record={record} onRenew={onRenew} prominent={prominent} />}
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
  const budgetText = formatBudget(record.budget);
  const hasMeta = Boolean(record.documentNumber || record.attachment || record.documentType || record.location || budgetText);
  return <div className="record-identity-inner">
    <strong className="record-title"><DocumentTitle record={record} /></strong>
    {record.detail && <small className="record-detail-text">{record.detail}</small>}
    {hasMeta && <div className="record-meta-row">
      {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span>}
      <RecordExtraMeta record={record} budgetText={budgetText} />
      <AttachmentButton record={record} />
    </div>}
  </div>;
}

function ReminderText({ record }) {
  const { recipientDirectory } = useContext(DataContext) || {};
  const names = (record.recipientIds || []).map(id => recipientDirectory?.get(id)).filter(Boolean);
  const recipientSummary = names.length > 2 ? `${names.slice(0, 2).join(', ')} และอีก ${names.length - 2} คน` : names.join(', ');
  return <div className="reminder-cell">
    <span className={`reminder-text ${record.notify ? 'active' : ''}`}><Icon icon={Bell} size={14} />
      {record.notify ? record.reminderDays.map(day => day === 0 ? 'วันครบกำหนด' : `ก่อน ${day} วัน`).join(', ') : 'ปิดแจ้งเตือน'}
    </span>
    {record.notify && recipientSummary && <small className="reminder-recipients"><Icon icon={UserRound} size={12} />{recipientSummary}</small>}
  </div>;
}

function Records({ records, filtered, onClearFilters, onAdd, ...actions }) {
  const { readOnly } = useContext(DataContext);
  const compact = useMediaQuery('(max-width: 950px)');
  if (!records.length) return <div className="empty-state">
    <span className="empty-state-icon"><Icon icon={Inbox} size={28} /></span>
    <h3>{filtered ? 'ไม่พบเอกสารที่ตรงกับตัวกรอง' : 'ยังไม่มีเอกสารที่ติดตาม'}</h3>
    <p>{filtered ? 'ลองปรับคำค้นหาหรือล้างตัวกรองเพื่อดูรายการทั้งหมด' : 'เริ่มต้นเพิ่มเอกสารฉบับแรกเพื่อติดตามวันหมดอายุและแจ้งเตือนอัตโนมัติ'}</p>
    {filtered ? <button className="button secondary" onClick={onClearFilters}>ล้างตัวกรอง</button>
      : !readOnly && <button className="button primary" onClick={onAdd}><Icon icon={Plus} size={16} />เพิ่มเอกสาร</button>}
  </div>;
  if (compact) return <div className="mobile-records">{records.map(record => <article className="record-card" key={record.id}>
    <div className="record-card-top"><h3 className="record-title"><DocumentTitle record={record} /></h3><StatusBadge record={record} /></div>
    {record.detail && <p className="record-card-detail">{record.detail}</p>}
    <div className="record-card-chips">
      <span className="meta-chip"><Icon icon={Building2} size={12} />{record.branch}</span>
      {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span>}
      <RecordExtraMeta record={record} />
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
  </article>)}</div>;
  return <div className="table-wrap active-table">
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
  </div>;
}

function RecordPager({ page, pageCount, total, onPage }) {
  if (pageCount <= 1) return null;
  return <nav className="record-pager" aria-label="แบ่งหน้ารายการเอกสาร">
    <span>หน้า {page} จาก {pageCount} · {total} รายการ</span>
    <div className="footer-actions">
      <button type="button" className="button secondary small" disabled={page <= 1} onClick={() => onPage(page - 1)}>ก่อนหน้า</button>
      <button type="button" className="button secondary small" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>ถัดไป</button>
    </div>
  </nav>;
}

function formatCompactBudget(satang) {
  if (satang === 0n) return '—';
  if (satang < 1000000n) return `฿${formatBudgetSatang(satang)}`;
  const amount = Number(satang) / 100;
  if (amount >= 1000000) return `฿${(amount / 1000000).toFixed(amount % 1000000 === 0 ? 0 : 1)}M`;
  if (amount >= 999950) return '฿1M';
  return `฿${(amount / 1000).toFixed(amount % 1000 === 0 ? 0 : 1)}k`;
}

function SilentRiskBanner({ risks, onInspect }) {
  if (!risks.total) return null;
  return <section className="risk-banner" aria-label="จุดเสี่ยงการแจ้งเตือน">
    <div className="risk-banner-head">
      <span className="risk-banner-icon"><Icon icon={BellOff} size={18} /></span>
      <div>
        <strong>พบจุดเสี่ยงการแจ้งเตือน {risks.total} รายการ</strong>
        <p>เอกสารที่มีวันหมดอายุเหล่านี้อาจไม่ได้รับอีเมลแจ้งเตือนอัตโนมัติ</p>
      </div>
    </div>
    <div className="risk-banner-actions">
      {risks.notifyOff > 0 && <button type="button" className="risk-pill" onClick={() => onInspect('notify_off')}>
        <span>ปิดแจ้งเตือนอีเมล</span><strong>{risks.notifyOff}</strong><Icon icon={ArrowRight} size={14} />
      </button>}
      {risks.recipientIssue > 0 && <button type="button" className="risk-pill danger" onClick={() => onInspect('recipient_issue')}>
        <span>ผู้รับไม่พร้อมรับอีเมล</span><strong>{risks.recipientIssue}</strong><Icon icon={ArrowRight} size={14} />
      </button>}
    </div>
  </section>;
}

function BudgetSummaryCard({ budgets }) {
  return <section className="panel budget-panel" aria-labelledby="budget-summary-title">
    <div className="panel-heading">
      <div><h2 id="budget-summary-title">สรุปงบประมาณ</h2><p>ยอดค่าใช้จ่ายจากเอกสารในขอบเขตตัวกรอง</p></div>
      <span className="soft-icon"><Icon icon={Banknote} size={19} /></span>
    </div>
    <div className="budget-metrics">
      <div className={`budget-metric ${budgets.urgentBudgetSatang > 0n ? 'urgent' : ''}`}>
        <span className="budget-metric-label">งบเตรียมต่ออายุ (เร่งด่วน)</span>
        <strong className="budget-metric-value">{formatBudgetSatang(budgets.urgentBudgetSatang)} <small>บาท</small></strong>
        <span className="budget-metric-sub">จาก {budgets.urgentBudgetedCount} รายการที่หมดอายุ/ใกล้หมดอายุ</span>
      </div>
      <div className="budget-metric">
        <span className="budget-metric-label">งบประมาณรวมทั้งหมด</span>
        <strong className="budget-metric-value">{formatBudgetSatang(budgets.totalBudgetSatang)} <small>บาท</small></strong>
        <span className="budget-metric-sub">ระบุงบแล้ว {budgets.budgetedCount} จาก {budgets.totalRecords} รายการ</span>
      </div>
    </div>
  </section>;
}

function ExpiryTimeline({ buckets, months, onChangeMonths, onSelectMonth }) {
  const maxCount = Math.max(...buckets.map(item => item.count), 1);
  const totalCount = buckets.reduce((sum, item) => sum + item.count, 0);
  const totalBudgetSatang = buckets.reduce((sum, item) => sum + item.budgetSatang, 0n);
  return <section className="panel timeline-panel" aria-labelledby="timeline-title">
    <div className="panel-heading">
      <div>
        <h2 id="timeline-title">แนวโน้มหมดอายุรายเดือน</h2>
        <p>วางแผนโหลดงานและงบต่ออายุล่วงหน้า · คลิกเดือนเพื่อดูรายการ</p>
      </div>
      <div className="timeline-toggle" role="group" aria-label="ช่วงเดือนที่แสดง">
        <button type="button" aria-pressed={months === 3} className={`timeline-toggle-btn ${months === 3 ? 'active' : ''}`} onClick={() => onChangeMonths(3)}>3 เดือน</button>
        <button type="button" aria-pressed={months === 6} className={`timeline-toggle-btn ${months === 6 ? 'active' : ''}`} onClick={() => onChangeMonths(6)}>6 เดือน</button>
      </div>
    </div>
    <div className="timeline-chart" style={{ '--timeline-cols': buckets.length }}>
      {buckets.map(item => <button
        key={item.key}
        type="button"
        disabled={item.count === 0}
        className={`timeline-col ${item.count === 0 ? 'empty' : item.urgentCount > 0 ? 'urgent' : 'normal'}`}
        aria-label={`${item.label} · ${item.count} รายการ${item.budgetSatang > 0n ? ` · งบประมาณ ${formatBudgetSatang(item.budgetSatang)} บาท` : ''}`}
        onClick={() => onSelectMonth(item.key)}
      >
        <span className="timeline-count">{item.count}</span>
        <span className="timeline-bar-track">
          <span className="timeline-bar-fill" style={{ height: item.count ? `${Math.max(16, (item.count / maxCount) * 100)}%` : '0%' }} />
        </span>
        <span className="timeline-month">{item.shortLabel}</span>
        <span className="timeline-budget">{formatCompactBudget(item.budgetSatang)}</span>
      </button>)}
    </div>
    <div className="timeline-footer">
      <span>รวม {totalCount} รายการใน {months} เดือนข้างหน้า</span>
      {totalBudgetSatang > 0n && <strong>งบรวม {formatBudgetSatang(totalBudgetSatang)} บาท</strong>}
    </div>
  </section>;
}

function NotificationHealthCard({ today, notificationHour, health, isOwner }) {
  const scheduleWindow = notificationHour === 10 ? '10:00–11:00' : '08:00–09:00';
  const staleDay = IS_LIVE && Boolean(health) && health.available === true && health.today !== today;
  const attentionCount = (health?.needsReview || 0) + (health?.needsFix || 0);
  const runFailed = health?.runState === 'failed' || health?.runState === 'partial_failure';
  const statusInfo = !IS_LIVE
    ? { tone: 'slate', label: 'โหมดทดลอง' }
    : !health || !health.available
      ? { tone: 'red', label: 'อ่านคิวไม่ได้' }
      : staleDay
        ? { tone: 'slate', label: 'กำลังอัปเดตสถานะวันนี้' }
        : attentionCount > 0
          ? { tone: 'red', label: `ต้องตรวจสอบ ${attentionCount} งาน` }
          : runFailed
            ? { tone: 'red', label: 'รอบวันนี้ขัดข้อง' }
            : !health.triggerConfigured
              ? { tone: 'amber', label: 'ยังไม่เปิด Trigger' }
              : health.runState === 'finished'
                ? { tone: 'green', label: 'ตรวจรอบวันนี้แล้ว' }
                : health.runState === 'in_progress'
                  ? { tone: 'blue', label: 'กำลังส่งรอบวันนี้' }
                  : { tone: 'slate', label: 'รอถึงรอบเช้า' };
  const toneClass = statusInfo.tone === 'red' ? 'health-alert' : statusInfo.tone === 'amber' ? 'health-warn' : '';
  return <section className={`schedule-strip ${toneClass}`} aria-labelledby="notification-health-title">
    <div className="schedule-head">
      <span className="schedule-icon"><Icon icon={statusInfo.tone === 'red' ? TriangleAlert : CalendarDays} size={19} /></span>
      <div className="schedule-head-text">
        <strong id="notification-health-title">สุขภาพการแจ้งเตือนอีเมล</strong>
        <p>{IS_LIVE ? 'วันที่ปัจจุบัน' : 'วันที่อ้างอิงจำลอง'} {formatDate(today)} · เขตเวลาไทย · รอบ {scheduleWindow} น.{IS_LIVE && notificationHour !== 10 && ' · งานค้างส่งต่อภายในวัน'}</p>
      </div>
      <span className={`health-badge ${statusInfo.tone}`}>{statusInfo.label}</span>
    </div>
    {IS_LIVE && health && health.available && !staleDay ? <>
      <div className="health-metrics">
        <span className="health-chip">ส่งแล้ววันนี้ <strong>{health.sentToday || 0}</strong> ฉบับ</span>
        {(health.pending || 0) > 0 && <span className="health-chip">รอส่ง <strong>{health.pending}</strong> ฉบับ</span>}
        {(health.needsReview || 0) > 0 && <span className="health-chip danger">needs_review <strong>{health.needsReview}</strong> งาน</span>}
        {(health.needsFix || 0) > 0 && <span className="health-chip warn">needs_fix <strong>{health.needsFix}</strong> งาน</span>}
      </div>
      {(attentionCount > 0 || runFailed) && <p className="health-guidance" role="alert">
        {isOwner ? 'มีงานส่งอีเมลค้างหรือขัดข้อง — เปิด Apps Script Editor แล้วรัน reviewNotificationJobs_() เพื่อตรวจและส่งใหม่' : 'มีงานส่งอีเมลที่ต้องตรวจสอบ กรุณาแจ้งเจ้าของชีตดูแลคิวแจ้งเตือน'}
      </p>}
      {attentionCount === 0 && !runFailed && !health.triggerConfigured && <p className="health-guidance warn" role="status">
        {isOwner ? 'ยังไม่ได้ติดตั้ง Trigger รายวัน — รัน setupDocDueTrigger() ใน Apps Script Editor' : 'ยังไม่ได้เปิด Trigger แจ้งเตือนรายวัน กรุณาแจ้งเจ้าของชีตตั้งค่า'}
      </p>}
    </> : !IS_LIVE ? <p className="health-demo-note">ยังไม่เปิดแจ้งเตือนจริง · สถานะจาก NotificationJobs จะแสดงอัตโนมัติเมื่อเชื่อมต่อ Google Sheets</p> : staleDay ? <p className="health-guidance" role="status">กำลังอัปเดตสถานะการแจ้งเตือนของวันนี้…</p> : <p className="health-guidance" role="alert">
      {isOwner ? 'ไม่สามารถอ่านสถานะคิว NotificationJobs ได้ กรุณาตรวจโครงสร้างตารางและการเชื่อมต่อใน Google Sheets' : 'ไม่สามารถอ่านสถานะคิวแจ้งเตือนได้ กรุณาแจ้งเจ้าของชีตตรวจสอบ'}
    </p>}
  </section>;
}

const STORAGE_TABLE_LABELS = {
  Documents: 'เอกสาร',
  AuditLog: 'AuditLog',
  NotificationJobs: 'คิวแจ้งเตือน',
  NotificationAttempts: 'ประวัติส่งเมล',
  DocumentPayloadParts: 'PayloadParts',
};

function bangkokDayOf(value) {
  if (typeof value !== 'string' || !value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(date);
}

function StorageHealthCard({ storage, isOwner }) {
  const safeNum = (value, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);
  const limit = safeNum(storage?.limit, 10000) || 10000;
  const warnPercent = safeNum(storage?.warnPercent, 75);
  const alertPercent = safeNum(storage?.alertPercent, 90);
  const maxPercent = Math.min(100, Math.max(0, safeNum(storage?.maxPercent, 0)));
  const maxTable = STORAGE_TABLE_LABELS[storage?.maxTable] || storage?.maxTable || 'Documents';
  const archive = storage?.autoArchive && typeof storage.autoArchive === 'object' ? storage.autoArchive : null;
  const archiveError = archive?.lastStatus === 'error';
  const statusInfo = !IS_LIVE
    ? { tone: 'slate', label: 'โหมดทดลอง' }
    : !storage || !storage.available
      ? { tone: 'red', label: 'อ่านความจุไม่ได้' }
      : maxPercent >= alertPercent
        ? { tone: 'red', label: `ใกล้เต็ม ${maxPercent}%` }
        : archiveError
          ? { tone: 'amber', label: 'Archive ขัดข้อง' }
          : maxPercent >= warnPercent
            ? { tone: 'amber', label: `เร่งย้ายอัตโนมัติ ${maxPercent}%` }
            : { tone: 'green', label: `พื้นที่ปกติ ${maxPercent}%` };
  const toneClass = statusInfo.tone === 'red' ? 'health-alert' : statusInfo.tone === 'amber' ? 'health-warn' : '';
  const tables = storage?.tables && typeof storage.tables === 'object' ? storage.tables : {};
  const visibleTables = [
    { key: 'Documents', label: 'เอกสาร', always: true },
    { key: 'AuditLog', label: 'AuditLog', always: true },
    { key: 'NotificationJobs', label: 'คิวแจ้งเตือน', always: true },
    { key: 'NotificationAttempts', label: 'ประวัติส่งเมล', always: false },
    { key: 'DocumentPayloadParts', label: 'PayloadParts', always: false },
  ].filter(item => item.always || safeNum(tables[item.key]?.used, 0) > 0);
  const checkedDay = bangkokDayOf(archive?.lastCheckedDay);
  const runDay = bangkokDayOf(archive?.lastRunDay) || bangkokDayOf(archive?.lastRunAt);
  const archivedTotal = safeNum(archive?.lastArchivedTotal, 0);
  const prunedParts = safeNum(archive?.lastPrunedParts, 0);
  const remaining = safeNum(archive?.remaining, 0);
  const archiveNote = archive?.lastStatus === 'archived' && archivedTotal > 0
    ? `ย้ายล่าสุด ${THAI_NUMBER_FORMAT.format(archivedTotal)} แถว${archive.lastArchiveName ? ` → ${archive.lastArchiveName}` : ''}${runDay ? ` (${formatDate(runDay)})` : ''}${remaining > 0 ? ` · เหลือรออีก ${THAI_NUMBER_FORMAT.format(remaining)} แถว` : ''}`
    : archive?.lastStatus === 'archived' && prunedParts > 0
      ? `เก็บกวาดข้อมูลส่วนเสริม ${THAI_NUMBER_FORMAT.format(prunedParts)} แถว${runDay ? ` (${formatDate(runDay)})` : ''}`
      : archive?.lastStatus === 'deferred'
        ? 'รอบล่าสุดเลื่อนชั่วคราวเพราะชีตกำลังถูกใช้งาน จะตรวจซ้ำอัตโนมัติรอบถัดไป'
        : checkedDay
          ? `ตรวจ Auto-Archive ล่าสุด ${formatDate(checkedDay)} · ยังไม่มีแถวเก่าเกินกำหนด`
          : 'รอตรวจ Auto-Archive อัตโนมัติหลังรอบแจ้งเตือนเช้าวันนี้';
  return <section className={`schedule-strip ${toneClass}`} aria-labelledby="storage-health-title">
    <div className="schedule-head">
      <span className="schedule-icon"><Icon icon={statusInfo.tone === 'red' ? TriangleAlert : Database} size={19} /></span>
      <div className="schedule-head-text">
        <strong id="storage-health-title">พื้นที่ชีตและ Auto-Archive</strong>
        <p>{IS_LIVE
          ? `เก็บ Log ในชีตหลัก ${safeNum(archive?.retentionDays, 365)} วัน · ย้ายอัตโนมัติรายปี (เร่งย้ายที่ ${safeNum(archive?.pressurePercent, 75)}%)`
          : 'Auto-Archive ย้าย Log เก่าไปไฟล์สำรองรายปีอัตโนมัติเมื่อเชื่อมต่อ Google Sheets'}</p>
      </div>
      <span className={`health-badge ${statusInfo.tone}`}>{statusInfo.label}</span>
    </div>
    {IS_LIVE && storage && storage.available ? <>
      <div className="storage-meter" role="progressbar" aria-label={`การใช้งานพื้นที่สูงสุด ${maxTable}`} aria-valuenow={maxPercent} aria-valuemin={0} aria-valuemax={100}>
        <span className={`storage-bar ${statusInfo.tone}`} style={{ width: `${Math.max(maxPercent, maxPercent > 0 ? 2 : 0)}%` }} />
      </div>
      <div className="health-metrics">
        {visibleTables.map(item => {
          const raw = tables[item.key] || {};
          const used = safeNum(raw.used, 0);
          const tableLimit = safeNum(raw.limit, limit);
          const percent = safeNum(raw.percent, 0);
          const chipTone = percent >= alertPercent ? 'danger' : percent >= warnPercent ? 'warn' : '';
          return <span key={item.key} className={`health-chip ${chipTone}`}>{item.label} <strong>{THAI_NUMBER_FORMAT.format(used)}</strong>/{THAI_NUMBER_FORMAT.format(tableLimit)}</span>;
        })}
      </div>
      <p className="storage-meta">{archiveNote}</p>
      {archiveError && <p className="health-guidance warn" role="alert">
        {isOwner
          ? `Auto-Archive รอบล่าสุดขัดข้อง (${archive.lastErrorCode || 'ARCHIVE_FAILED'}) · ชีตหลักไม่ถูกลบ เปิด Apps Script Editor รัน archiveOldLogs_() เพื่อตรวจสอบ`
          : 'ระบบ Auto-Archive รอบล่าสุดขัดข้อง (ข้อมูลหลักปลอดภัย) กรุณาแจ้งเจ้าของชีตตรวจสอบ'}
      </p>}
      {maxPercent >= alertPercent && <p className="health-guidance" role="alert">
        {isOwner
          ? `แท็บ${maxTable}ใช้พื้นที่แล้ว ${maxPercent}% — เปิด Apps Script Editor รัน archiveOldLogs_() เพื่อเร่งย้าย Log เก่า`
          : `พื้นที่แท็บ${maxTable}ใกล้เต็ม (${maxPercent}%) กรุณาแจ้งเจ้าของชีตตรวจสอบ`}
      </p>}
    </> : !IS_LIVE ? <p className="health-demo-note">เพดาน 10,000 แถว/แท็บ · ระบบจะย้าย NotificationJobs, NotificationAttempts และ AuditLog เก่าออกให้อัตโนมัติ</p> : <p className="health-guidance" role="alert">
      {isOwner ? 'ไม่สามารถอ่านความจุของชีตได้ กรุณาตรวจโครงสร้างตารางใน Google Sheets' : 'ไม่สามารถอ่านสถานะพื้นที่ชีตได้ กรุณาแจ้งเจ้าของชีตตรวจสอบ'}
    </p>}
  </section>;
}

function UrgentDocuments({ records, branch, count, filtered = false, hasAnyRecords = false, onRenew, onEdit, onCloseRecord, onHistory, onAdd, onView, onClearFilters }) {
  const { readOnly, today, recordIndex } = useContext(DataContext);
  return <section className="panel urgent-panel" aria-labelledby="urgent-title">
    <div className="panel-heading">
      <div>
        <h2 id="urgent-title">เอกสารที่ต้องจัดการ <span className="number-pill">{records.length}</span></h2>
        <p>รายการที่หมดอายุแล้วและใกล้ครบกำหนดที่ควรเร่งดำเนินการ</p>
      </div>
      {records.length > 0 && <button type="button" className="text-button urgent-view" onClick={onView}>ดูทั้งหมด <Icon icon={ArrowRight} size={15} /></button>}
    </div>
    {records.length ? <><ul className="urgent-list">{records.slice(0, 5).map(record => <li className={`urgent-item ${recordIndex?.get(record.id)?.status ?? getStatus(record, today)}`} key={record.id}>
      <div className="urgent-detail">
        <strong className="record-title"><DocumentTitle record={record} /></strong>
        <div className="urgent-meta">
          <span className="meta-chip"><Icon icon={Building2} size={12} />{record.branch}</span>
          <span>หมดอายุ {formatDate(record.endDate)}</span>
          {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={11} />{record.documentNumber}</span>}
          <AttachmentButton record={record} />
        </div>
      </div>
      <div className="urgent-right">
        <Remaining record={record} />
        <RecordActions prominent record={record} onRenew={onRenew} onEdit={onEdit} onCloseRecord={onCloseRecord} onHistory={onHistory} />
      </div>
    </li>)}</ul>{records.length > 5 && <p className="urgent-more">แสดง 5 จาก {records.length} รายการเร่งด่วน</p>}</> : <div className="urgent-empty">
      <span className="empty-state-icon success"><Icon icon={count ? CircleCheck : Inbox} size={26} /></span>
      <p>{count ? (branch ? `ไม่มีเอกสารเร่งด่วนในสาขา${branch}` : 'ไม่มีเอกสารเร่งด่วนในขณะนี้') : filtered && hasAnyRecords ? 'ไม่พบเอกสารตามตัวกรองที่เลือก' : `ยังไม่มีเอกสารที่ติดตาม${branch ? `ในสาขา${branch}` : ''}`}</p>
      {filtered && hasAnyRecords && !count && onClearFilters && <button type="button" className="button secondary" onClick={onClearFilters}>ล้างตัวกรอง</button>}
      {!count && !(filtered && hasAnyRecords) && !readOnly && <button type="button" className="button primary" onClick={onAdd}><Icon icon={Plus} size={16} />เพิ่มเอกสาร</button>}
    </div>}
  </section>;
}

function ToastBanner({ toast, onDismiss }) {
  const ref = useRef(null);
  const [portalHost, setPortalHost] = useState(null);
  useLayoutEffect(() => subscribeModalHost(setPortalHost), []);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof node.showPopover !== 'function') return;
    try { node.showPopover(); } catch (_) {}
    return () => { try { if (node.matches(':popover-open')) node.hidePopover(); } catch (_) {} };
  }, [toast, portalHost]);
  const banner = <div ref={ref} popover="manual" role={toast.type === 'error' ? 'alert' : 'status'} className={`toast ${toast.type === 'error' ? 'error' : ''}`}><Icon icon={toast.type === 'error' ? TriangleAlert : CircleCheck} size={19} /><span>{toast.message}<small>{toast.type === 'error' ? 'ไม่สามารถอัปเดตข้อมูลล่าสุดได้' : IS_LIVE ? 'บันทึกลง Google Sheets แล้ว' : 'ยังไม่ได้บันทึกลง Google Sheets'}</small></span><button type="button" className="icon-button" aria-label="ปิดข้อความ" onClick={onDismiss}><Icon icon={X} size={16} /></button></div>;
  return portalHost ? createPortal(banner, portalHost) : banner;
}

function isBootstrapPayload(data) {
  return Boolean(data && data.mode === 'live' && data.readOnly === false && Array.isArray(data.records) && Array.isArray(data.branches) && Array.isArray(data.recipients) && typeof data.user?.email === 'string' && typeof data.today === 'string');
}

function mergeRecipientDeltaState(current, data) {
  const recipient = data.recipient;
  const recipientSettings = Array.isArray(current.recipientSettings) ? [...current.recipientSettings] : [];
  const index = recipientSettings.findIndex(person => person.id === recipient.id);
  if (index >= 0) recipientSettings[index] = recipient;
  else recipientSettings.push(recipient);
  const ready = recipient.active === true && recipient.emailConfigured === true;
  const existingRecipients = Array.isArray(current.recipients) ? current.recipients : [];
  const recipients = [];
  let found = false;
  for (const person of existingRecipients) {
    if (person.id !== recipient.id) {
      recipients.push(person);
      continue;
    }
    found = true;
    if (ready) recipients.push({ id: recipient.id, name: recipient.name });
  }
  if (ready && !found) recipients.push({ id: recipient.id, name: recipient.name });
  return {
    ...current,
    recipients,
    recipientSettings,
    today: data.today || current.today,
    serverTime: data.serverTime ?? current.serverTime,
  };
}

function App() {
  const [displayDay, setDisplayDay] = useState(null);
  const [bootstrap, setBootstrap] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const hasBootstrap = useRef(false);
  const bootstrapEpoch = useRef(0);
  const recordsRef = useRef([]);
  const healthEpoch = useRef(0);
  const healthDayRefresh = useRef('');
  const mountedRef = useRef(true);
  const [page, setPage] = useState('dashboard');
  const [showArchived, setShowArchived] = useState(false);
  const [archiveInput, setArchiveInput] = useState('');
  const [archiveRequest, setArchiveRequest] = useState({ search: '', offset: 0 });
  const [menuOpen, setMenuOpen] = useState(false);
  const [records, setRecords] = useState([]);
  const [branch, setBranch] = useState('');
  const [year, setYear] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [status, setStatus] = useState('');
  const [risk, setRisk] = useState('');
  const [expiryMonth, setExpiryMonth] = useState('');
  const [timelineMonths, setTimelineMonths] = useState(6);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [dateField, setDateField] = useState('endDate');
  const [sort, setSort] = useState('asc');
  const [recordsPage, setRecordsPage] = useState({ filterKey: '', page: 1 });
  const recordsFilterKey = [branch, year, documentType, status, risk, expiryMonth, from, to, dateField, sort, search, showArchived].join('\u0000');
  const [showDates, setShowDates] = useState(false);
  const [form, setForm] = useState(null);
  const [historyTarget, setHistoryTarget] = useState(null);
  const [attachmentTarget, setAttachmentTarget] = useState(null);
  const [toast, setToast] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [recipientsOpen, setRecipientsOpen] = useState(false);
  const [closeTarget, setCloseTarget] = useState(null);
  const [closeNote, setCloseNote] = useState('');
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
    if (!menuOpen) return;
    const onKeyDown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMenu();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);
  useEffect(() => {
    let active = true;
    const epoch = ++bootstrapEpoch.current;
    setConnectionError('');
    if (hasBootstrap.current) setRefreshing(true);
    loadBootstrap().then(data => {
      if (!active || epoch !== bootstrapEpoch.current) return;
      hasBootstrap.current = true;
      recordsRef.current = data.records;
      setBootstrap(data);
      setRecords(data.records);
    }).catch(error => {
      if (!active || epoch !== bootstrapEpoch.current) return;
      if (hasBootstrap.current) setToast({ type: 'error', message: error.message });
      else setConnectionError(error.message);
    }).finally(() => {
      if (active && epoch === bootstrapEpoch.current) setRefreshing(false);
    });
    return () => { active = false; };
  }, [loadAttempt]);
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(null), 4500); return () => clearTimeout(timer); } }, [toast]);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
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
      if (day > serverDay && healthDayRefresh.current !== day) {
        healthDayRefresh.current = day;
        refreshSystemHealth().then(ok => { if (!ok && healthDayRefresh.current === day) healthDayRefresh.current = ''; });
      }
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
  function clearFilters() { setStatus(''); setRisk(''); setExpiryMonth(''); setSearch(''); setFrom(''); setTo(''); setDateField('endDate'); setSort('asc'); setShowDates(false); }
  function showActiveRecords() { setShowArchived(false); setArchiveInput(''); setArchiveRequest({ search: '', offset: 0 }); }
  function goRecordsWith({ status: nextStatus = '', risk: nextRisk = '', expiryMonth: nextMonth = '' } = {}, keepDashboardFilters = false) {
    clearFilters();
    if (!keepDashboardFilters) { setBranch(''); setYear(''); setDocumentType(''); }
    setStatus(nextStatus); setRisk(nextRisk); setExpiryMonth(nextMonth);
    showActiveRecords(); navigate('records');
  }
  function goRecords(nextStatus = '', keepDashboardFilters = false) {
    goRecordsWith({ status: nextStatus }, keepDashboardFilters);
  }
  function clearDashboardFilters() { setBranch(''); setYear(''); setDocumentType(''); }
  function clearRecordFilters() { setBranch(''); setYear(''); setDocumentType(''); clearFilters(); }
  function openCloseRecord(record) {
    closeRequest.current = null; setCloseUncertain(false); setCloseNote(''); setCloseError(''); setCloseErrorCode(''); setCloseTarget(record);
  }
  const addRecord = useCallback(() => setForm({ record: null, branch }), [branch]);
  function openRenewal(record) { setForm({ record, renewing: true }); }
  async function refreshSystemHealth() {
    if (!IS_LIVE) return false;
    const epoch = ++healthEpoch.current;
    try {
      const health = await getSystemHealth();
      if (!mountedRef.current || epoch !== healthEpoch.current) return false;
      setBootstrap(current => current ? {
        ...current,
        today: health.today || current.today,
        serverTime: health.serverTime ?? current.serverTime,
        notificationHealth: health.notificationHealth ?? current.notificationHealth,
        storageHealth: health.storageHealth ?? current.storageHealth,
      } : current);
      return true;
    } catch (_) {
      return false;
    }
  }
  function applyDocumentDelta(data, fallbackId = '') {
    const nextRecords = mergeDocumentRecords(recordsRef.current, data, fallbackId);
    recordsRef.current = nextRecords;
    setRecords(nextRecords);
    setBootstrap(current => current ? {
      ...current,
      today: data.today || current.today,
      serverTime: data.serverTime ?? current.serverTime,
      documentTypes: documentTypesFromRecords(nextRecords),
    } : current);
  }
  async function saveRecord(draft, request) {
    if (IS_LIVE) {
      const data = await saveDocument(request);
      bootstrapEpoch.current += 1;
      setRefreshing(false);
      if (isBootstrapPayload(data)) {
        recordsRef.current = data.records;
        setBootstrap(data); setRecords(data.records);
      } else {
        applyDocumentDelta(data, draft?.id);
        refreshSystemHealth();
      }
      setForm(null);
      if (!draft.id && showArchived) setShowArchived(false);
      setToast({ type: 'success', message: draft.id ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มรายการแล้ว' });
      return;
    }
    const change = request.attachment;
    const saved = change ? {
      ...draft,
      attachment: change.action === 'remove' ? null : { name: change.file.name, size: change.file.size },
      demoFile: change.action === 'remove' ? null : change.file,
    } : draft;
    const nextRecords = saved.id ? recordsRef.current.map(item => item.id === saved.id ? saved : item) : [...recordsRef.current, { ...saved, id: crypto.randomUUID() }];
    recordsRef.current = nextRecords;
    setRecords(nextRecords);
    setForm(null);
    if (!draft.id && showArchived) setShowArchived(false);
    setToast({ type: 'success', message: draft.id ? 'แก้ไขข้อมูลตัวอย่างแล้ว' : 'เพิ่มรายการตัวอย่างแล้ว' });
  }
  async function renewRecord(draft, request) {
    if (!IS_LIVE) throw new Error('การต่ออายุใช้ได้กับข้อมูลจริงเท่านั้น');
    const data = await renewDocument(request);
    bootstrapEpoch.current += 1;
    setRefreshing(false);
    if (isBootstrapPayload(data)) {
      recordsRef.current = data.records;
      setBootstrap(data); setRecords(data.records);
    } else {
      applyDocumentDelta(data, request?.id);
      refreshSystemHealth();
    }
    setForm(null); setHistoryTarget(null); setToast({ type: 'success', message: 'ต่ออายุเอกสารแล้ว' });
  }
  function saveRecipientSettings(data) {
    bootstrapEpoch.current += 1;
    setRefreshing(false);
    if (isBootstrapPayload(data)) {
      recordsRef.current = data.records;
      setBootstrap(data); setRecords(data.records);
    } else {
      setBootstrap(current => current ? mergeRecipientDeltaState(current, data) : current);
      refreshSystemHealth();
    }
    setToast({ type: 'success', message: 'บันทึกผู้รับอีเมลแล้ว' });
  }
  function saveOrRenew(draft, request, renewing) { return renewing ? renewRecord(draft, request) : saveRecord(draft, request); }
  async function closeRecord() {
    if (!closeTarget || !closeNote.trim() || closing || closePending.current) return;
    closePending.current = true;
    setClosing(true); setCloseError(''); setCloseErrorCode('');
    if (IS_LIVE) {
      if (!closeRequest.current || closeRequest.current.id !== closeTarget.id || closeRequest.current.revision !== closeTarget.revision || closeRequest.current.closeNote !== closeNote.trim()) {
        closeRequest.current = { requestId: crypto.randomUUID(), id: closeTarget.id, revision: closeTarget.revision, closeNote: closeNote.trim() };
      }
      const closingId = closeTarget.id;
      try {
        const data = await closeDocument(closeRequest.current);
        bootstrapEpoch.current += 1;
        setRefreshing(false);
        if (isBootstrapPayload(data)) {
          recordsRef.current = data.records;
          setBootstrap(data); setRecords(data.records);
        } else {
          applyDocumentDelta(data, closingId);
          refreshSystemHealth();
        }
        setCloseTarget(null); closeRequest.current = null; setCloseUncertain(false); setCloseError(''); setCloseErrorCode(''); setToast({ type: 'success', message: 'ปิดรายการแล้ว' });
      }
      catch (error) { setCloseError(error.message); setCloseErrorCode(error.code || ''); setCloseUncertain(Boolean(error.uncertain)); if (!error.uncertain) closeRequest.current = null; }
      finally { closePending.current = false; setClosing(false); }
      return;
    }
    const nextRecords = recordsRef.current.filter(item => item.id !== closeTarget.id);
    recordsRef.current = nextRecords;
    setRecords(nextRecords); setCloseTarget(null); closePending.current = false; setClosing(false); setToast({ type: 'success', message: 'ปิดรายการตัวอย่างแล้ว' });
  }
  function reloadLatest() { setLoadAttempt(value => value + 1); setForm(null); setCloseTarget(null); closeRequest.current = null; setCloseError(''); setCloseErrorCode(''); setCloseUncertain(false); }
  const refreshData = useCallback(() => setLoadAttempt(value => value + 1), []);
  function resetDemo() { clearRecordFilters(); refreshData(); }
  const today = IS_LIVE && displayDay > serverDay ? displayDay : serverDay;
  const { user = {}, readOnly = true } = bootstrap || {};
  const BRANCHES = bootstrap?.branches || EMPTY_BRANCHES;
  const recordIndex = useMemo(() => buildRecordIndex(records, today), [records, today]);
  const years = useMemo(() => {
    const values = new Set();
    for (const entry of recordIndex.values()) if (entry.year !== '') values.add(entry.year);
    return [...values].sort((a, b) => b - a);
  }, [recordIndex]);
  const typesByKey = useMemo(() => {
    const map = new Map();
    for (const record of records) {
      const key = documentTypeKey(record.documentType);
      if (key) map.set(key, record.documentType);
    }
    return map;
  }, [records]);
  const documentTypes = useMemo(() => [...typesByKey.values()].sort((a, b) => a.localeCompare(b, 'th')), [typesByKey]);
  const formDocumentTypes = bootstrap?.documentTypes ?? documentTypes;
  const readyRecipientIds = useMemo(() => {
    const selectable = new Set((bootstrap?.recipients || []).map(person => person.id));
    return new Set(IS_LIVE
      ? (bootstrap?.recipientSettings || []).filter(person => person.active && person.emailConfigured && selectable.has(person.id)).map(person => person.id)
      : [...selectable]);
  }, [bootstrap]);
  const recipientDirectory = useMemo(() => buildRecipientMap(IS_LIVE ? bootstrap?.recipientSettings || [] : bootstrap?.recipients || []), [bootstrap]);
  const dashboardView = useMemo(() => {
    if (page !== 'dashboard') return null;
    const scopedWithoutBranch = filterRecords(records, { year, documentType, today, index: recordIndex, skipSort: true });
    const branchRecords = filterRecords(records, { branch, year, documentType, today, index: recordIndex });
    const counts = summarize(branchRecords, today, recordIndex);
    const risks = summarizeRisks(branchRecords, readyRecipientIds);
    const budgets = summarizeBudgets(branchRecords, today, recordIndex);
    const timelineBuckets = buildExpiryTimeline(branchRecords, today, timelineMonths, recordIndex);
    const urgent = branchRecords.filter(record => ['soon', 'expired'].includes(recordIndex.get(record.id)?.status ?? getStatus(record, today)));
    const branchCounts = BRANCHES.map(item => ({ name: item, ...summarize(scopedWithoutBranch.filter(record => record.branch === item), today, recordIndex) }));
    return { counts, risks, budgets, timelineBuckets, urgent, branchCounts };
  }, [page, records, branch, year, documentType, today, timelineMonths, recordIndex, readyRecipientIds, BRANCHES]);
  const recordsView = useMemo(() => {
    if (page !== 'records' || showArchived) return null;
    const scopedRecords = filterRecords(records, { branch, year, documentType, today, index: recordIndex, skipSort: true });
    const chipBaseRecords = filterRecords(records, { branch, year, documentType, risk, expiryMonth, readyRecipientIds, search: deferredSearch, from, to, dateField, today, index: recordIndex, skipSort: true });
    const visibleRecords = filterRecords(records, { branch, year, documentType, status, risk, expiryMonth, readyRecipientIds, search: deferredSearch, from, to, dateField, sort, today, index: recordIndex });
    return { counts: summarize(scopedRecords, today, recordIndex), chipCounts: summarize(chipBaseRecords, today, recordIndex), visibleRecords };
  }, [page, showArchived, records, branch, year, documentType, status, risk, expiryMonth, readyRecipientIds, deferredSearch, from, to, dateField, sort, today, recordIndex]);
  const counts = dashboardView?.counts ?? recordsView?.counts ?? EMPTY_COUNTS;
  const risks = dashboardView?.risks ?? EMPTY_RISKS;
  const budgets = dashboardView?.budgets ?? EMPTY_BUDGETS;
  const timelineBuckets = dashboardView?.timelineBuckets ?? EMPTY_RECORDS;
  const urgent = dashboardView?.urgent ?? EMPTY_RECORDS;
  const branchCounts = dashboardView?.branchCounts ?? EMPTY_BRANCH_COUNTS;
  const chipCounts = recordsView?.chipCounts ?? EMPTY_COUNTS;
  const visibleRecords = recordsView?.visibleRecords ?? EMPTY_RECORDS;
  const hasDashboardFilters = Boolean(branch || year || documentType);
  const hasFilters = Boolean(branch || year || documentType || status || risk || expiryMonth || search || from || to);
  const cards = counts ? [
    { key: 'total', title: 'เอกสารทั้งหมด', icon: Files, tone: 'blue', filter: '' },
    { key: 'normal', title: 'ยังไม่ถึงช่วงเตือน', icon: ShieldCheck, tone: 'green', filter: 'normal' },
    { key: 'soon', title: 'ใกล้หมดอายุ', icon: Clock3, tone: 'amber', filter: 'soon' },
    { key: 'expired', title: 'หมดอายุแล้ว', icon: TriangleAlert, tone: 'red', filter: 'expired' },
    ...(counts.undated > 0 ? [{ key: 'undated', title: 'ไม่มีวันหมดอายุ', icon: FileText, tone: 'slate', filter: 'undated' }] : []),
  ] : [];
  const visibleRecordTotal = visibleRecords.length;
  const recordPageCount = Math.max(1, Math.ceil(visibleRecordTotal / RECORDS_PAGE_SIZE));
  const currentRecordsPage = Math.min(Math.max(1, Math.trunc(Number(recordsPage.filterKey === recordsFilterKey ? recordsPage.page : 1)) || 1), recordPageCount);
  useEffect(() => { setRecordsPage(current => clampRecordsPageState(current, recordsFilterKey, recordPageCount)); }, [recordsFilterKey, recordPageCount]);
  const pagedRecords = useMemo(() => paginateRecords(visibleRecords, currentRecordsPage).records, [visibleRecords, currentRecordsPage]);
  const dataContextValue = useMemo(() => ({
    ...bootstrap,
    records,
    today,
    recordIndex,
    recipientDirectory,
    openAttachment: setAttachmentTarget,
  }), [bootstrap, records, today, recordIndex, recipientDirectory]);
  const dashboardScope = [
    year && `ปี พ.ศ. ${year}`,
    documentType && `ประเภท ${typesByKey.get(documentType) || documentType}`,
    branch ? `สาขา${branch}` : 'ทุกสาขา',
  ].filter(Boolean).join(' · ');
  const recordsScope = [
    year && `ปี พ.ศ. ${year}`,
    documentType && `ประเภท ${typesByKey.get(documentType) || documentType}`,
    branch && `สาขา${branch}`,
  ].filter(Boolean).join(' · ');
  const branchOptions = <><option value="">ทุกสาขา</option>{branch && !BRANCHES.includes(branch) && <option value={branch}>{branch}</option>}{BRANCHES.map(item => <option key={item} value={item}>{item}</option>)}</>;
  const addButton = <button disabled={readOnly} className="button primary add-button" onClick={addRecord}><Icon icon={Plus} size={18} />เพิ่มเอกสาร</button>;
  if (!bootstrap) return <div className="connection-page"><span className="brand-icon"><Icon icon={FileText} size={28} /></span><h1>DocDue</h1>{connectionError ? <><h2>ยังโหลดข้อมูลไม่ได้</h2><p role="alert">{connectionError}</p><button className="button primary" onClick={() => setLoadAttempt(value => value + 1)}>ลองโหลดอีกครั้ง</button></> : <><h2>กำลังโหลดข้อมูล…</h2><p role="status">{IS_LIVE ? 'กำลังตรวจสิทธิ์และอ่าน Google Sheets' : 'กำลังเปิดต้นแบบข้อมูลจำลอง'}</p></>}</div>;
  return <DataContext.Provider value={dataContextValue}><div className="app-shell" onKeyDown={handleMenuKeys}>
    {menuOpen && <button type="button" className="sidebar-scrim" aria-label="ปิดเมนู" tabIndex={-1} onClick={() => closeMenu()} />}
    <aside ref={sidebarRef} className={`sidebar ${menuOpen ? 'open' : ''}`} id="main-sidebar">
      <div className="sidebar-top"><a className="brand" href="#" onClick={event => { event.preventDefault(); navigate('dashboard'); }}><span className="brand-icon"><Icon icon={FileText} size={25} /></span><span>Doc<span className="brand-light">Due</span></span></a><button type="button" className="icon-button sidebar-close" aria-label="ปิดเมนู" onClick={() => closeMenu()}><Icon icon={X} /></button></div>

      <div className="nav-label">เมนูหลัก</div>
      <nav aria-label="เมนูหลัก"><button className={`nav-item ${page === 'dashboard' ? 'active' : ''}`} aria-current={page === 'dashboard' ? 'page' : undefined} onClick={() => navigate('dashboard')}><Icon icon={LayoutDashboard} />ภาพรวม{page === 'dashboard' && <span className="nav-active-dot" />}</button><button className={`nav-item ${page === 'records' ? 'active' : ''}`} aria-current={page === 'records' ? 'page' : undefined} onClick={() => goRecords()}><Icon icon={Files} />รายการเอกสาร<span className="nav-count">{records.length}</span></button>{IS_LIVE && !readOnly && <button className="nav-item" onClick={() => openFromSidebar(setRecipientsOpen)}><Icon icon={Send} />ผู้รับอีเมล</button>}</nav>
      <div className="sidebar-bottom"><button className="help-button" onClick={() => openFromSidebar(setHelpOpen)}><Icon icon={CircleHelp} size={18} />{IS_LIVE ? 'วิธีใช้งาน' : 'เกี่ยวกับต้นแบบ'}<Icon icon={ArrowUpRight} size={15} /></button><div className="profile"><span className="avatar" aria-hidden="true">{user.name?.slice(0, 1).toUpperCase()}</span><div>{user.name}<small>{IS_LIVE ? user.email : "บัญชีตัวอย่าง • ผู้ดูแลระบบ"}</small></div><span className="profile-dot" /></div></div>
    </aside>
    <div className="main-shell" inert={menuOpen}>
      <header className="topbar"><div className="breadcrumbs"><button ref={menuToggle} className="icon-button menu-button" aria-controls="main-sidebar" aria-label={menuOpen ? 'ปิดเมนู' : 'เปิดเมนู'} aria-expanded={menuOpen} onClick={() => menuOpen ? closeMenu() : setMenuOpen(true)}><Icon icon={Menu} /></button><span className="breadcrumb-home">พื้นที่ทำงาน</span><Icon icon={ChevronRight} size={14} /><strong>{page === 'dashboard' ? 'ภาพรวม' : 'รายการเอกสาร'}</strong></div><div className="topbar-right"><span className="prototype-pill"><span />{IS_LIVE ? "เชื่อมต่อ Google Sheets" : "ข้อมูลจำลอง"}</span><span className="topbar-divider" /><span className="avatar small-avatar" aria-hidden="true">{user.name?.slice(0, 1).toUpperCase()}</span></div></header>
      <main>
        <div className="demo-banner"><div><Icon icon={IS_LIVE ? ShieldCheck : FlaskConical} size={17} /><span><strong>{IS_LIVE ? "เชื่อมต่อ Google Sheets" : "โหมดทดลอง"}</strong><span className="demo-description">{IS_LIVE ? (readOnly ? ' · โหมดอ่านอย่างเดียว • ดูข้อมูลจาก Google Sheets' : ' · บันทึกข้อมูลจริงได้ • ส่งอีเมลจากบัญชีเจ้าของชีต') : ' · ข้อมูลจำลอง ยังไม่เชื่อม Google Sheets หรือส่งอีเมล'}</span></span></div><button type="button" disabled={refreshing} aria-busy={refreshing || undefined} onClick={IS_LIVE ? refreshData : resetDemo}><Icon icon={RotateCcw} size={13} /><span>{refreshing ? 'กำลังโหลด…' : IS_LIVE ? "โหลดข้อมูลใหม่" : "รีเซ็ตตัวอย่าง"}</span></button></div>
        <div className="page-heading">
          <div className="page-title-block">
            <h1 ref={pageHeading} tabIndex={-1}>{page === 'dashboard' ? 'ภาพรวมเอกสาร' : 'รายการเอกสาร'}</h1>
            <p>{page === 'dashboard' ? `ติดตามสถานะเอกสารทั้งหมด ${counts.total} รายการ · ${dashboardScope}` : showArchived ? 'ค้นหาเอกสารที่ปิดรายการและประวัติย้อนหลัง' : `กำลังติดตาม ${visibleRecords.length} จาก ${counts.total} รายการ${recordsScope ? ` · ${recordsScope}` : ''}`}</p>
          </div>
          {page === 'records' && <div className="page-actions">
            {!showArchived && <label className="branch-filter"><Icon icon={Building2} size={16} /><span className="sr-only">กรองสาขา</span><select aria-label="กรองสาขา" value={branch} onChange={event => setBranch(event.target.value)}>{branchOptions}</select><Icon icon={ChevronDown} size={14} /></label>}
            {addButton}
          </div>}
        </div>
        {page === 'records' && IS_LIVE && <div className="archive-controls segmented-control" role="group" aria-label="มุมมองรายการเอกสาร">
          <button className="segment-button" aria-pressed={!showArchived} onClick={showActiveRecords}>กำลังติดตาม <span className="segment-count">{records.length}</span></button>
          <button className="segment-button" aria-pressed={showArchived} onClick={() => setShowArchived(true)}>ปิดแล้ว</button>
        </div>}

        {page === 'dashboard' ? <>
          <div className={`dashboard-filters ${hasDashboardFilters ? 'has-clear' : ''}`}>
            <label className="field">ปี พ.ศ.<select aria-label="ปี พ.ศ." value={year} onChange={event => setYear(event.target.value)}><option value="">ทุกปี</option>{year && !years.includes(year) && <option value={year}>{year}</option>}{years.map(item => <option key={item}>{item}</option>)}</select></label>
            <label className="field">ประเภท<select aria-label="ประเภท" value={documentType} onChange={event => setDocumentType(event.target.value)}><option value="">ทุกประเภท</option>{documentType && !typesByKey.has(documentType) && <option value={documentType}>{documentType}</option>}{documentTypes.map(item => <option key={documentTypeKey(item)} value={documentTypeKey(item)}>{item}</option>)}</select></label>
            <label className="field">สาขา<select aria-label="กรองสาขา" value={branch} onChange={event => setBranch(event.target.value)}>{branchOptions}</select></label>
            {hasDashboardFilters && <button type="button" className="button secondary dashboard-clear" onClick={clearDashboardFilters}><Icon icon={X} size={15} />ล้างตัวกรอง</button>}
            {addButton}
          </div>
          <div className={`stats-grid ${counts.undated > 0 ? 'has-undated' : ''}`}>{cards.map(card => <button key={card.key} className={`stat-card ${card.tone}`} onClick={() => goRecords(card.filter, true)}><div className="stat-top"><span>{card.title}</span><span className={`stat-icon ${card.tone}`}><Icon icon={card.icon} size={19} /></span></div><div className="stat-value">{counts[card.key]}<span>รายการ</span><Icon icon={ArrowUpRight} size={17} /></div></button>)}</div>

          <SilentRiskBanner risks={risks} onInspect={nextRisk => goRecordsWith({ risk: nextRisk }, true)} />

          <div className="dashboard-grid">
            <div className="dashboard-main">
              <UrgentDocuments records={urgent} branch={branch} count={counts.total} filtered={hasDashboardFilters} hasAnyRecords={records.length > 0} onRenew={openRenewal} onEdit={record => setForm({ record })} onCloseRecord={openCloseRecord} onHistory={record => setHistoryTarget(record)} onAdd={addRecord} onView={() => goRecordsWith({ status: 'urgent' }, true)} onClearFilters={clearDashboardFilters} />
              <ExpiryTimeline buckets={timelineBuckets} months={timelineMonths} onChangeMonths={setTimelineMonths} onSelectMonth={monthKey => goRecordsWith({ expiryMonth: monthKey }, true)} />
            </div>

            <div className="dashboard-side">
              <BudgetSummaryCard budgets={budgets} />
              <section className="panel branch-panel">
                <div className="panel-heading"><div><h2>เอกสารแยกตามสาขา</h2><p>คลิกสาขาเพื่อกรองภาพรวม{branch ? ` · กำลังกรองสาขา${branch}` : ''}</p></div><span className="soft-icon"><Icon icon={Building2} size={19} /></span></div>
                <div className="bar-chart">{branchCounts.map(item => <button type="button" className={`bar-row-button ${branch === item.name ? 'active' : branch ? 'dimmed' : ''}`} aria-pressed={branch === item.name} key={item.name} onClick={() => setBranch(current => current === item.name ? '' : item.name)}>
                  <div className="bar-label"><span>{item.name}</span><strong>{item.total}<small> รายการ</small></strong></div>
                  <div className="bar-track" role="img" aria-label={[item.name, ...Object.entries(STATUS).map(([key, entry]) => `${entry.short} ${item[key]}`)].join(' · ')} style={{ '--bar-scale': `${(item.total / Math.max(...branchCounts.map(entry => entry.total), 1)) * 100}%` }}>
                    <div className="bar-stack">{Object.entries(STATUS).filter(([key]) => item[key] > 0).map(([key, entry]) => <span key={key} className={`bar-segment ${entry.tone}`} style={{ flex: item[key] }} />)}</div>
                  </div>
                </button>)}</div>
                <div className="chart-legend">{Object.entries(STATUS).map(([key, entry]) => <span key={key}><i className={entry.tone} />{entry.short}</span>)}</div>
              </section>

              <NotificationHealthCard today={today} notificationHour={bootstrap.notificationHour} health={bootstrap.notificationHealth} isOwner={bootstrap.isOwner === true} />
              <StorageHealthCard storage={bootstrap.storageHealth} isOwner={bootstrap.isOwner === true} />
            </div>
          </div>

        </> : showArchived ? <ArchivedRecords searchInput={archiveInput} setSearchInput={setArchiveInput} request={archiveRequest} setRequest={setArchiveRequest} refreshKey={loadAttempt} onHistory={setHistoryTarget} /> : <section className="panel records-panel full-records">
          <div className="status-chips" role="group" aria-label="กรองตามสถานะด่วน">
            {[
              { key: '', label: 'ทั้งหมด', count: chipCounts.total, tone: 'all' },
              { key: 'urgent', label: 'เร่งด่วน', count: chipCounts.expired + chipCounts.soon, tone: 'urgent' },
              { key: 'expired', label: 'หมดอายุแล้ว', count: chipCounts.expired, tone: 'red' },
              { key: 'soon', label: 'ใกล้หมดอายุ', count: chipCounts.soon, tone: 'amber' },
              { key: 'normal', label: 'ยังไม่ถึงช่วงเตือน', count: chipCounts.normal, tone: 'green' },
              { key: 'undated', label: 'ไม่มีวันหมดอายุ', count: chipCounts.undated, tone: 'slate' },
            ].map(chip => <button key={chip.key || 'all'} type="button" aria-pressed={status === chip.key} className={`status-chip ${chip.tone} ${status === chip.key ? 'active' : ''}`} onClick={() => setStatus(chip.key)}>
              {chip.key && <span className="status-dot" />}
              <span>{chip.label}</span>
              <span className="chip-count">{chip.count}</span>
            </button>)}
          </div>
          <div className="records-filters">
            <label className="search-box"><Icon icon={Search} size={17} /><span className="sr-only">ค้นหารายการ</span><input placeholder="ค้นหาบริษัท ชื่อเอกสาร เลขที่เอกสาร หรือรายละเอียด…" aria-label="ค้นหารายการ" value={search} onChange={e => setSearch(e.target.value)} /></label>
            <label className="sort-select"><span className="sr-only">กรองปี พ.ศ.</span><select aria-label="ปี พ.ศ." value={year} onChange={event => setYear(event.target.value)}><option value="">ทุกปี พ.ศ.</option>{year && !years.includes(year) && <option value={year}>พ.ศ. {year}</option>}{years.map(item => <option key={item} value={item}>พ.ศ. {item}</option>)}</select></label>
            <label className="sort-select"><span className="sr-only">กรองประเภท</span><select aria-label="ประเภท" value={documentType} onChange={event => setDocumentType(event.target.value)}><option value="">ทุกประเภท</option>{documentType && !typesByKey.has(documentType) && <option value={documentType}>{documentType}</option>}{documentTypes.map(item => <option key={documentTypeKey(item)} value={documentTypeKey(item)}>{item}</option>)}</select></label>
            <button type="button" className={`button secondary filter-button ${showDates ? 'is-active' : ''}`} aria-expanded={showDates} onClick={() => setShowDates(!showDates)}><Icon icon={SlidersHorizontal} size={16} />ช่วงวันที่{(from || to) && <span className="filter-dot" />}</button>
            <label className="sort-select"><span className="sr-only">เรียงวันสิ้นสุด</span><select aria-label="เรียงวันสิ้นสุด" value={sort} onChange={e => setSort(e.target.value)}><option value="asc">ครบกำหนดใกล้สุด</option><option value="desc">ครบกำหนดไกลสุด</option></select></label>
          </div>
          {showDates && <div className="date-filters">
            <label className="date-field-select"><span className="sr-only">ประเภทวันที่ที่กรอง</span><select aria-label="กรองตามวันที่" value={dateField} onChange={e => setDateField(e.target.value)}><option value="endDate">วันที่สิ้นสุด</option><option value="startDate">วันที่เริ่มต้น</option></select></label>
            <label>ตั้งแต่<input type="date" max="2399-12-31" aria-label={dateField === 'endDate' ? 'วันที่สิ้นสุดตั้งแต่' : 'วันที่เริ่มต้นตั้งแต่'} value={from} onChange={e => setFrom(e.target.value)} /></label>
            <label>ถึง<input type="date" max="2399-12-31" aria-label={dateField === 'endDate' ? 'วันที่สิ้นสุดถึง' : 'วันที่เริ่มต้นถึง'} value={to} onChange={e => setTo(e.target.value)} /></label>
            <small>ปี ค.ศ.</small>
          </div>}
          {from && to && from > to && <p className="filter-summary" role="alert">วันเริ่มช่วงต้องไม่เกินวันสิ้นช่วง</p>}
          {(risk || expiryMonth) && <div className="active-drill-filters">
            {risk && <span className="drill-chip">{risk === 'notify_off' ? 'จุดเสี่ยง: ปิดแจ้งเตือนอีเมล' : 'จุดเสี่ยง: ผู้รับไม่พร้อมรับอีเมล'} <button type="button" aria-label="ล้างตัวกรองจุดเสี่ยง" onClick={() => setRisk('')}><Icon icon={X} size={13} /></button></span>}
            {expiryMonth && <span className="drill-chip">หมดอายุเดือน {formatExpiryMonth(expiryMonth, true)} <button type="button" aria-label="ล้างตัวกรองเดือนหมดอายุ" onClick={() => setExpiryMonth('')}><Icon icon={X} size={13} /></button></span>}
          </div>}
          {hasFilters && visibleRecordTotal > 0 && <div className="filter-summary"><span>พบ {visibleRecordTotal} รายการ</span><button type="button" className="text-button" onClick={clearRecordFilters}>ล้างตัวกรอง <Icon icon={X} size={14} /></button></div>}
          <Records records={pagedRecords} filtered={hasFilters} onClearFilters={clearRecordFilters} onAdd={addRecord} onEdit={record => setForm({ record })} onCloseRecord={openCloseRecord} onRenew={openRenewal} onHistory={record => setHistoryTarget(record)} />
          <RecordPager page={currentRecordsPage} pageCount={recordPageCount} total={visibleRecordTotal} onPage={page => setRecordsPage({ filterKey: recordsFilterKey, page })} />
          <div className="table-footer"><span>ทั้งหมด {visibleRecordTotal} รายการ</span><span>{IS_LIVE ? "ข้อมูลจาก Google Sheets" : "ข้อมูลอยู่เฉพาะหน้านี้ • โหลดใหม่เพื่อเริ่มต้นอีกครั้ง"}</span></div>
        </section>}

      </main>
    </div>
    {form && <RecordForm key={`${form.record?.id || 'new'}-${form.renewing ? 'renew' : 'edit'}`} record={form.record} defaultBranch={form.branch} documentTypes={formDocumentTypes} onOpenRecipients={() => setRecipientsOpen(true)} renewing={form.renewing} onClose={() => setForm(null)} onReload={reloadLatest} onSave={saveOrRenew} />}
    {historyTarget && <HistoryDialog record={historyTarget} onClose={() => setHistoryTarget(null)} />}
    {attachmentTarget && <AttachmentDialog record={attachmentTarget} onClose={() => setAttachmentTarget(null)} />}
    {IS_LIVE && !readOnly && <RecipientsDialog open={recipientsOpen} recipients={bootstrap.recipientSettings || []} isOwner={bootstrap.isOwner === true} onClose={() => setRecipientsOpen(false)} onReload={refreshData} onSaved={saveRecipientSettings} />}
    {closeTarget && <Confirmation titleId="close-record-title" busy={closing} onCancel={() => { if (closeUncertain) reloadLatest(); else setCloseTarget(null); }}><h2 id="close-record-title">ปิดรายการนี้หรือไม่</h2><p>“{formatDocumentTitle(closeTarget)}” จะถูกนำออกจากรายการที่ติดตาม</p><label className="field">หมายเหตุการปิด <span aria-hidden="true">*</span><textarea required rows={3} maxLength={500} placeholder="เช่น สิ้นสุดสัญญา, ยกเลิกบริการ, เปลี่ยนผู้ให้บริการ" value={closeNote} disabled={closing || closeUncertain} onChange={event => { setCloseNote(event.target.value); setCloseError(''); setCloseErrorCode(''); }} /></label>{closeError && <div role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{closeError}{['CONFLICT', 'NOT_FOUND'].includes(closeErrorCode) && <button type="button" className="text-button" onClick={reloadLatest}>โหลดล่าสุด</button>}</div>}<div className="footer-actions"><button type="button" data-autofocus autoFocus className="button secondary" disabled={closing} onClick={() => { if (closeUncertain) reloadLatest(); else setCloseTarget(null); }}>ยกเลิก{closeUncertain ? 'และโหลดล่าสุด' : ''}</button><button type="button" className="button primary" disabled={closing || !closeNote.trim()} aria-busy={closing || undefined} onClick={closeRecord}>{closing ? 'กำลังปิด…' : closeUncertain ? 'ลองส่งคำขอเดิมอีกครั้ง' : 'ปิดรายการ'}</button></div></Confirmation>}
    {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
    {toast && <ToastBanner toast={toast} onDismiss={() => setToast(null)} />}
  </div></DataContext.Provider>;
}

function ArchivedRecords({ searchInput, setSearchInput, request, setRequest, refreshKey = 0, onHistory }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const compact = useMediaQuery('(max-width: 950px)');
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
  }, [request, refreshKey]);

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
        <input maxLength={500} placeholder="ค้นหาบริษัท ชื่อเอกสาร เลขที่เอกสาร รายละเอียด หรือหมายเหตุการปิด…" value={searchInput} onChange={event => setSearchInput(event.target.value)} />
      </label>
      <button className="button secondary" type="submit">ค้นหา</button>
    </form>
    {!result && !error && <p className="archive-message" role="status">กำลังโหลดรายการที่ปิดแล้ว…</p>}
    {error && <div className="archive-message" role="alert">{error} <button type="button" className="text-button" onClick={() => setRequest({ ...request })}>ลองอีกครั้ง</button></div>}
    {result && !result.records.length && <p className="archive-message">ไม่พบรายการที่ปิดแล้ว</p>}
    {result && result.records.length > 0 && (compact ? <div className="mobile-records">{result.records.map(record => <article className="record-card" key={record.id}>
      <h3 className="record-title"><DocumentTitle record={record} /></h3>
      {record.detail && <p className="record-card-detail">{record.detail}</p>}
      {record.closeNote && <p className="record-card-detail">หมายเหตุการปิด: {record.closeNote}</p>}
      {record.closedAt && formatThaiDateTime(record.closedAt) && <p className="record-card-detail">ปิดรายการเมื่อ {formatThaiDateTime(record.closedAt)}</p>}
      <div className="record-card-chips">
        <span className="meta-chip"><Icon icon={Building2} size={12} />{record.branch}</span>
        {record.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span>}
        <span className="meta-chip subtle">{deadlineLabel(record)}</span>
      </div>
      <div className="record-card-actions">{historyButton(record)}<AttachmentButton record={record} /></div>
    </article>)}</div> : <div className="table-wrap active-table"><table>
      <thead><tr><th scope="col">ชื่อรายการ / เอกสาร</th><th scope="col">สาขา</th><th scope="col">วันสิ้นสุด</th><th scope="col">ประวัติ</th></tr></thead>
      <tbody>{result.records.map(record => <tr key={record.id}>
        <td className="record-identity"><div className="record-identity-inner"><strong className="record-title"><DocumentTitle record={record} /></strong>{record.detail && <small className="record-detail-text">{record.detail}</small>}{record.closeNote && <small className="record-detail-text">หมายเหตุการปิด: {record.closeNote}</small>}{record.closedAt && formatThaiDateTime(record.closedAt) && <small className="record-detail-text">ปิดรายการเมื่อ {formatThaiDateTime(record.closedAt)}</small>}{record.documentNumber && <div className="record-meta-row"><span className="doc-number-chip"><Icon icon={Hash} size={12} />{record.documentNumber}</span></div>}</div></td>
        <td><span className="branch-pill"><Icon icon={Building2} size={13} />{record.branch}</span></td>
        <td className="record-deadline"><strong>{deadlineLabel(record)}</strong></td>
        <td><div className="archived-actions">{historyButton(record)} <AttachmentButton record={record} /></div></td>
      </tr>)}</tbody>
    </table></div>)}
    {result && <div className="table-footer">
      <span>{result.total !== undefined ? `ทั้งหมด ${result.total} รายการ` : `แสดง ${result.records.length} รายการ`}</span>
      {(request.offset > 0 || result.nextOffset !== null) && <div className="footer-actions">
        <button type="button" className="button secondary small" disabled={!request.offset} onClick={() => setRequest({ ...request, offset: request.offset - 50 })}>ก่อนหน้า</button>
        <button type="button" className="button secondary small" disabled={result.nextOffset === null} onClick={() => setRequest({ ...request, offset: result.nextOffset })}>ถัดไป</button>
      </div>}
    </div>}
  </section>;
}

function HistoryDialog({ record, onClose }) {
  const ref = useRef(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useModal(ref);
  useEffect(() => {
    let active = true;
    setError('');
    setResult(null);
    if (!IS_LIVE) { setResult({ records: [record], audit: [] }); return () => { active = false; }; }
    getDocumentHistory({ id: record.id }).then(data => { if (active) setResult(data); }).catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [record, attempt]);
  const lifecycleLabel = value => ({ active: 'รอบปัจจุบัน', renewed: 'ต่ออายุแล้ว', archived: 'ปิดแล้ว' }[value] || value || '—');
  const auditActionLabel = value => value?.startsWith('conflict:') ? 'การบันทึกขัดแย้ง · รอเจ้าของตรวจสอบ' : ({ create: 'เพิ่มรายการ', update: 'แก้ไขรายการ', close: 'ปิดรายการ', renew: 'ต่ออายุเอกสาร' }[value] || value || 'กิจกรรม');
  const notificationLabel = status => ({ accepted: 'ส่งอีเมลแล้ว', superseded: 'ข้ามรอบเก่า', cancelled: 'ยกเลิก', pending: 'รอส่ง', sending: 'กำลังส่ง', retry: 'รอลองใหม่', needs_review: 'ต้องตรวจสอบ', needs_fix: 'ต้องแก้ไข' }[status] || status);
  const formatAuditAt = value => formatThaiDateTime(value) || '—';
  return <dialog ref={ref} className="record-dialog history-dialog" aria-labelledby="history-title" onCancel={onClose}>
    <div className="dialog-header"><div><h2 id="history-title">ประวัติเอกสาร</h2><p><DocumentTitle record={record} /> · {record.branch}</p></div><button type="button" className="icon-button" aria-label="ปิดประวัติ" onClick={onClose}><Icon icon={X} /></button></div>
    <div className="dialog-body">{!result && !error && <p role="status">กำลังโหลดประวัติ…</p>}{error && <div role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{error}<button type="button" className="text-button" onClick={() => setAttempt(value => value + 1)}>ลองอีกครั้ง</button></div>}{result && <>{!IS_LIVE && <p className="muted">ข้อมูลตัวอย่างแสดงเฉพาะรายการนี้ ไม่มีประวัติการเปลี่ยนแปลง</p>}<div className="history-list">{result.records.map(item => <article className="history-item" key={item.id}><div className="history-item-head"><strong className="record-title"><DocumentTitle record={item} /></strong><span className={`history-lifecycle ${item.lifecycle || ''}`}>{lifecycleLabel(item.lifecycle)}</span></div><p>{item.detail ? `${item.detail} · ` : ''}{item.branch}</p>{item.closeNote && <p>หมายเหตุการปิด: {item.closeNote}</p>}{(item.documentNumber || item.documentType || item.location || formatBudget(item.budget)) && <div className="record-meta-row">{item.documentNumber && <span className="doc-number-chip"><Icon icon={Hash} size={12} />{item.documentNumber}</span>}<RecordExtraMeta record={item} /></div>}<small>{item.startDate && `${formatDate(item.startDate)} – `}{deadlineLabel(item)}{item.revision ? ` · revision ${item.revision}` : ''}</small><AttachmentButton record={item} />{result.notifications?.filter(job => job.documentId === item.id).map(job => <small key={job.id}>{job.recipientName ? `ชื่อผู้รับปัจจุบัน ${job.recipientName}` : "ไม่พบชื่อผู้รับ"} · รอบ {job.milestoneDays} วัน ({formatDate(job.dueDate)}) · {notificationLabel(job.status)}</small>)}</article>)}</div>{result.audit.length > 0 && <><h3 className="history-audit-heading">กิจกรรม</h3><ul className="history-audit">{result.audit.map((item, index) => <li key={`${item.at}-${index}`}><strong>{auditActionLabel(item.action)}</strong><span>{item.actor || 'ผู้ดูแล'} · {formatAuditAt(item.at)}</span></li>)}</ul></>}</>}</div>
    <div className="dialog-footer"><button type="button" className="button secondary" onClick={onClose}>ปิด</button></div>
  </dialog>;
}

function HelpDialog({ onClose }) {
  const ref = useRef(null);
  const backdropDown = useRef(false);
  useModal(ref);
  const backdropProps = {
    onPointerDown: event => { backdropDown.current = isBackdropPointerDown(event); },
    onClick: event => { if (backdropDown.current && event.target === event.currentTarget) onClose(); backdropDown.current = false; },
  };
  if (IS_LIVE) return <dialog ref={ref} className="help-dialog" aria-labelledby="live-help-title" onCancel={onClose} {...backdropProps}><div className="dialog-header"><h2 id="live-help-title">การจัดการข้อมูลจริง</h2><button type="button" className="icon-button" aria-label="ปิดคำแนะนำ" onClick={onClose}><Icon icon={X} /></button></div><div className="dialog-body"><p>ข้อมูลอ่านและบันทึกลง Google Sheets ตามสิทธิ์บัญชีที่ได้รับอนุญาต ใช้วันที่ปัจจุบันตามเวลาไทย การเพิ่ม แก้ไข ต่ออายุ และปิดรายการจะอัปเดตข้อมูลจริงหลังบันทึกสำเร็จ</p><p>การแจ้งเตือนทางอีเมลต้องเปิดแจ้งเตือนในเอกสารและเลือกผู้รับที่เปิดใช้งาน การส่งตามกำหนดจะออกจากบัญชีเจ้าของชีตเสมอ ปุ่มโหลดข้อมูลใหม่จะอ่านตารางอีกครั้ง</p></div><div className="dialog-footer"><button type="button" className="button primary" onClick={onClose}>เข้าใจแล้ว</button></div></dialog>;
  return <dialog ref={ref} className="help-dialog" aria-labelledby="help-title" onCancel={onClose} {...backdropProps}><div className="dialog-header"><div><span className="eyebrow">DEMO MODE</span><h2 id="help-title">เกี่ยวกับโหมดทดลอง</h2></div><button type="button" className="icon-button" aria-label="ปิดคำแนะนำ" onClick={onClose}><Icon icon={X} /></button></div><div className="dialog-body"><p>โหมดทดลองใช้ข้อมูลจำลอง 12 รายการ อ้างอิงวันที่ 06/05/2027 สำหรับทดสอบหน้าจอและการกรองโดยไม่กระทบข้อมูลจริง</p><div className="help-feature"><Icon icon={LayoutDashboard} /><div><strong>ทดลองได้ทันที</strong><p>ดูภาพรวม กรองและค้นหา เพิ่ม แก้ไข ปิดรายการ แนบไฟล์ตัวอย่าง เลือกรอบเตือนและผู้รับ ข้อมูลจะรีเซ็ตเมื่อโหลดหน้าใหม่</p></div></div><div className="help-feature"><Icon icon={Users} /><div><strong>แยกจากระบบจริง</strong><p>ชื่อผู้ดูแลเป็นข้อมูลจำลอง ไม่มีการเชื่อม Google Sheets หรือส่งอีเมลจริง การต่ออายุและการจัดการผู้รับใช้ได้บน Web App จริง</p></div></div></div><div className="dialog-footer"><button type="button" className="button primary" onClick={onClose}>เข้าใจแล้ว</button></div></dialog>;
}

const reportAttachment = IS_LIVE && globalThis.DOCDUE_ATTACHMENT_ID
  ? { id: globalThis.DOCDUE_ATTACHMENT_ID, attachment: { name: 'ไฟล์เอกสาร' } }
  : null;
const reportAppUrl = safeAppUrl(globalThis.DOCDUE_APP_URL);
const rootElement = typeof document !== 'undefined' ? document.getElementById('root') : null;
if (rootElement) createRoot(rootElement).render(<React.StrictMode><ErrorBoundary>{reportAttachment
  ? <main className="connection-page"><h1>ไฟล์เอกสาร DocDue</h1><div className="attachment-actions" style={{ justifyContent: 'center', marginTop: 16 }}><AttachmentButton record={reportAttachment} standalone />{reportAppUrl && <a className="button primary small" href={reportAppUrl} target="_top">เปิดหน้าหลัก DocDue</a>}</div></main>
  : <App />}</ErrorBoundary></React.StrictMode>);
export { App, DataContext, Records, AttachmentDialog, validateAttachmentFile, attachmentViewerState };
