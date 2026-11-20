import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LayoutDashboard, Files, Bell, Building2, Plus, ArrowUpRight, ArrowRight, ChevronDown, Search, SlidersHorizontal, CalendarDays, Clock3, ShieldCheck, TriangleAlert, CircleCheck, X, Pencil, RotateCcw, Check, Info, FlaskConical, FileText, Users, Menu, ChevronRight, CircleHelp, Inbox, Send } from 'lucide-react';
import { STATUS, formatDate, daysLeft, getStatus, summarize, filterRecords, validateRecord } from '/src/model.js';
import { IS_LIVE, loadBootstrap, saveDocument, closeDocument, renewDocument, getDocumentHistory } from '/src/api.js';
import RecipientsDialog from '/src/RecipientsDialog.jsx';

const DataContext = createContext(null);

function Icon({ icon: Component, ...props }) { return <Component size={20} strokeWidth={1.8} aria-hidden="true" {...props} />; }
function StatusBadge({ record }) {
  const { today } = useContext(DataContext);
  const status = STATUS[getStatus(record, today)];
  return <span className={`badge ${status.tone}`}><span className="status-dot" />{status.label}</span>;
}
function Remaining({ record }) {
  const { today } = useContext(DataContext);
  const days = daysLeft(record.endDate, today);
  return <span className={`remaining ${STATUS[getStatus(record, today)].tone}`}>{days < 0 ? `เกิน ${Math.abs(days)} วัน` : days === 0 ? 'ครบกำหนดวันนี้' : `เหลือ ${days} วัน`}</span>;
}

function RecordForm({ record, renewing = false, onClose, onSave, onReload }) {
  const { branches: BRANCHES, recipients: RECIPIENTS, recipientSettings = [], lineEnabled } = useContext(DataContext);
  const dialog = useRef(null);
  const errorRef = useRef(null);
  const submitPending = useRef(false);
  const [draft, setDraft] = useState(record ? { ...record, companyName: record.companyName || '', documentNumber: record.documentNumber || '', startDate: renewing ? '' : record.startDate, endDate: renewing ? '' : record.endDate, reminderDays: [...(record.reminderDays || [])], recipientIds: [...(record.recipientIds || [])] } : { companyName: '', documentNumber: '', name: '', detail: '', branch: BRANCHES[0], startDate: '', endDate: '', notify: IS_LIVE ? false : true, reminderDays: [30, 7], recipientIds: IS_LIVE ? [] : ['a'] });
  const [extraDay, setExtraDay] = useState('');
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [retryRequest, setRetryRequest] = useState(null);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [renewConfirm, setRenewConfirm] = useState(false);
  const recipientOptions = [...RECIPIENTS, ...recipientSettings.filter(person => !person.active && draft.recipientIds.includes(person.id))];
  useEffect(() => { const node = dialog.current; node.showModal(); return () => { node.close(); }; }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const update = (key, value) => { if (saving || uncertain) return; setDraft(current => ({ ...current, [key]: value })); setError(''); setErrorCode(''); setRetryRequest(null); };
  const toggle = (key, value) => update(key, draft[key].includes(value) ? draft[key].filter(item => item !== value) : [...draft[key], value]);
  function addDay() {
    if (saving || uncertain) return;
    if (!/^\d+$/.test(extraDay) || !Number.isSafeInteger(Number(extraDay))) { setError('กรุณาระบุจำนวนวันเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป'); return; }
    update('reminderDays', [...new Set([...draft.reminderDays, Number(extraDay)])].sort((a, b) => b - a)); setExtraDay('');
  }
  function submit(event) {
    event.preventDefault();
    if (saving || submitPending.current) return;
    const message = extraDay !== '' ? 'กดเพิ่มจำนวนวันที่กรอกไว้ หรือล้างช่องก่อนบันทึก' : validateRecord(draft);
    if (message) { setError(message); return; }
    const normalized = { ...draft, companyName: draft.companyName.trim(), documentNumber: draft.documentNumber.trim(), name: draft.name.trim(), detail: draft.detail.trim(), reminderDays: [...new Set(draft.reminderDays)].sort((a, b) => b - a) };
    const request = retryRequest || (renewing ? { requestId: crypto.randomUUID(), id: record.id, revision: record.revision, record: Object.fromEntries(['companyName','documentNumber','name','detail','branch','startDate','endDate','notify','reminderDays','recipientIds'].map(key => [key, normalized[key]])) } : { requestId: crypto.randomUUID(), record: Object.fromEntries(['id','revision','companyName','documentNumber','name','detail','branch','startDate','endDate','notify','reminderDays','recipientIds'].filter(key => normalized[key] !== undefined).map(key => [key, normalized[key]])) });
    if (renewing && !renewConfirm) { setRenewConfirm(true); return; }
    submitPending.current = true; setRetryRequest(request); setSaving(true); setError('');
    Promise.resolve(onSave(normalized, request, renewing)).then(() => { setRetryRequest(null); }).catch(saveError => { setError(saveError.message); setErrorCode(saveError.code || ''); setUncertain(Boolean(saveError.uncertain)); }).finally(() => { submitPending.current = false; setSaving(false); });
  }
  return <dialog ref={dialog} className="record-dialog" aria-labelledby="form-title" onCancel={event => { event.preventDefault(); if (!saving) setCloseConfirm(true); }} onClick={event => { if (event.target === event.currentTarget && !saving) setCloseConfirm(true); }}>
    <form onSubmit={submit}>
      <div className="dialog-header"><div><span className="eyebrow">DOCUMENT DETAILS</span><h2 id="form-title">{renewing ? 'ต่ออายุเอกสาร' : record ? 'แก้ไขรายการ' : 'เพิ่มรายการใหม่'}</h2><p>{renewing ? 'ตรวจสอบข้อมูลเดิม แล้วระบุวันเริ่มต้นและวันสิ้นสุดรอบใหม่' : 'เก็บวันสำคัญให้ครบ แล้วให้เราช่วยติดตาม'}</p></div><button type="button" className="icon-button" aria-label="ปิดฟอร์ม" disabled={saving} onClick={() => setCloseConfirm(true)}><Icon icon={X} /></button></div>
      <div className="dialog-body">
        <div className="notice compact"><Icon icon={IS_LIVE ? ShieldCheck : FlaskConical} /><span>{IS_LIVE ? 'บันทึกลง Google Sheets เมื่อกดยืนยัน' : 'ทดลองบันทึกได้ ข้อมูลอยู่เฉพาะหน้านี้และจะรีเซ็ตเมื่อโหลดใหม่'}</span></div>
        <div className="form-section-title"><span>01</span><h3>ข้อมูลเอกสาร</h3></div>
        <label className="field">ชื่อบริษัท<input disabled={saving || uncertain} maxLength={200} placeholder="เช่น บริษัทตัวอย่าง จำกัด" value={draft.companyName} onChange={e => update('companyName', e.target.value)} /></label>
        <label className="field">เลขที่เอกสาร<input disabled={saving || uncertain} maxLength={150} placeholder="เช่น DOC-001" value={draft.documentNumber} onChange={e => update('documentNumber', e.target.value)} /></label>
        <label className="field">ชื่อรายการ <span aria-hidden="true">*</span><input disabled={saving || uncertain} autoFocus required maxLength={150} placeholder="เช่น พ.ร.บ." value={draft.name} onChange={e => update('name', e.target.value)} /></label>
        <label className="field">รายละเอียดเอกสาร <span aria-hidden="true">*</span><textarea disabled={saving || uncertain} required maxLength={500} rows={2} placeholder="เช่น ต่อ พ.ร.บ. รถยนต์" value={draft.detail} onChange={e => update('detail', e.target.value)} /></label>
        <label className="field">สาขา <span aria-hidden="true">*</span><select disabled={saving || uncertain} required value={draft.branch} onChange={e => update('branch', e.target.value)}>{BRANCHES.map(branch => <option key={branch}>{branch}</option>)}</select></label>
        <div className="form-grid"><label className="field">วันที่เริ่มต้น <span aria-hidden="true">*</span><input disabled={saving || uncertain} type="date" required value={draft.startDate} onChange={e => update('startDate', e.target.value)} /><small>{draft.startDate ? `${formatDate(draft.startDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.'}</small></label><label className="field">วันที่สิ้นสุด <span aria-hidden="true">*</span><input disabled={saving || uncertain} type="date" required value={draft.endDate} onChange={e => update('endDate', e.target.value)} /><small>{draft.endDate ? `${formatDate(draft.endDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.'}</small></label></div>
        <div className="form-section-title"><span>02</span><h3>ตั้งค่าการแจ้งเตือน</h3></div>
        <div className="notification-toggle"><div className="toggle-description"><span className="line-mark">L</span><div><strong>แจ้งเตือนผ่าน LINE</strong><p>{IS_LIVE && RECIPIENTS.length === 0 ? 'ยังไม่มีผู้รับที่เปิดใช้งาน' : 'ส่งถึงผู้รับรายบุคคลก่อนวันสิ้นสุด'}</p></div></div><button type="button" role="switch" aria-checked={draft.notify} aria-label="เปิดแจ้งเตือน LINE" disabled={saving || uncertain || (IS_LIVE && RECIPIENTS.length === 0 && !draft.notify)} className={`switch ${draft.notify ? 'on' : ''}`} onClick={() => update('notify', !draft.notify)}><span /></button></div>
        {draft.notify && recipientOptions.length ? <>
          <fieldset className="reminder-fieldset"><legend>แจ้งเตือนล่วงหน้า <small>เลือกได้หลายรอบ</small></legend><div className="day-options">{[...new Set([30, 15, 7, 1, 0, ...draft.reminderDays])].sort((a, b) => b - a).map(day => <button disabled={saving || uncertain} type="button" key={day} aria-pressed={draft.reminderDays.includes(day)} className={`day-chip ${draft.reminderDays.includes(day) ? 'selected' : ''}`} onClick={() => toggle('reminderDays', day)}>{draft.reminderDays.includes(day) && <Icon icon={Check} size={14} />}{day === 0 ? 'วันครบกำหนด' : `${day} วัน`}</button>)}</div><div className="custom-day"><input disabled={saving || uncertain} aria-label="จำนวนวันแจ้งเตือนเอง" type="number" min="0" step="1" placeholder="กำหนดจำนวนวันเอง" value={extraDay} onChange={e => { if (!saving && !uncertain) { setExtraDay(e.target.value); setError(''); } }} /><button disabled={saving || uncertain} type="button" className="button secondary small" onClick={addDay}><Icon icon={Plus} size={16} />เพิ่ม</button></div></fieldset>
          <div className="message-preview"><Icon icon={Bell} size={18} /><p>{draft.reminderDays.length ? <>จะเตือน {draft.reminderDays.slice().sort((a, b) => b - a).map(day => day === 0 ? 'วันครบกำหนด' : `ก่อน ${day} วัน`).join(' และ ')}{draft.endDate && ` • สิ้นสุด ${formatDate(draft.endDate)}`}</> : 'เลือกรอบแจ้งเตือนอย่างน้อย 1 รอบ'}<small>{IS_LIVE ? (lineEnabled ? 'ระบบจะตรวจรอบแจ้งเตือนตามเวลาที่ตั้งไว้' : 'ต้องตั้งค่า LINE Token ก่อนระบบจะส่งข้อความได้') : 'ต้นแบบนี้ยังไม่ส่งข้อความ LINE จริง'}</small></p></div>
        </> : draft.notify ? <p className="muted toggle-hint">ยังไม่มีผู้รับ LINE ที่เปิดใช้งาน</p> : <p className="muted toggle-hint">ปิดการส่ง LINE สำหรับรายการนี้ สถานะบน Dashboard ยังคำนวณจากวันสิ้นสุด</p>}
        {(draft.notify || draft.recipientIds.length > 0) && recipientOptions.length > 0 && <>
          <fieldset className="recipient-fieldset"><legend>ผู้รับแจ้งเตือน <small>{IS_LIVE ? 'ผู้รับที่ตั้งค่าไว้' : 'รายชื่อจำลอง'}</small></legend><div className="recipient-options">{recipientOptions.map((person, index) => <label className={`recipient-option ${draft.recipientIds.includes(person.id) ? 'selected' : ''}`} key={person.id}><input disabled={saving || uncertain || (person.active === false && !draft.recipientIds.includes(person.id))} type="checkbox" checked={draft.recipientIds.includes(person.id)} onChange={() => toggle('recipientIds', person.id)} /><span className={`avatar person-${index}`}>{person.name.slice(0,1)}</span><span>{person.name}<small>{person.active === false ? 'ปิดใช้งาน • ยกเลิกการเลือกได้' : 'LINE ส่วนบุคคล'}</small></span></label>)}</div></fieldset>
        </>}
      </div>
      <div className="dialog-footer record-footer">{error && <div ref={errorRef} tabIndex={-1} role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{error}{['CONFLICT', 'NOT_FOUND'].includes(errorCode) && <button type="button" className="text-button" onClick={onReload}>โหลดล่าสุดและทิ้งฉบับร่าง</button>}</div>}<div className="footer-actions"><button type="button" className="button secondary" disabled={saving} onClick={() => setCloseConfirm(true)}>ยกเลิก</button><button type="submit" disabled={saving} className="button primary"><Icon icon={Check} size={18} />{saving ? 'กำลังบันทึก…' : uncertain ? 'ลองส่งคำขอเดิมอีกครั้ง' : IS_LIVE ? 'บันทึก' : 'บันทึกตัวอย่าง'}</button></div></div>
    </form>
    {renewConfirm && <div className="confirm-scrim"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="renew-confirm-title"><h2 id="renew-confirm-title">ยืนยันการต่ออายุ</h2><p>ระบบจะปิดรอบเดิมของ “{record.name}” และสร้างรอบใหม่ตามวันที่ที่ระบุ ต้องการดำเนินการต่อหรือไม่</p><div className="footer-actions"><button type="button" className="button secondary" disabled={saving} onClick={() => setRenewConfirm(false)}>กลับไปตรวจสอบ</button><button type="button" className="button primary" disabled={saving} onClick={() => { setRenewConfirm(false); submit({ preventDefault() {} }); }}>ยืนยันต่ออายุ</button></div></section></div>}
    {closeConfirm && <div className="confirm-scrim"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="close-title"><h2 id="close-title">ออกจากฟอร์มหรือไม่</h2><p>{uncertain ? 'ยังไม่ทราบผลการบันทึก หากออกจากฟอร์ม ระบบจะโหลดข้อมูลล่าสุดเพื่อยืนยันสถานะ' : 'ข้อมูลที่ยังไม่บันทึกจะหายไป'}</p><div className="footer-actions"><button className="button secondary" onClick={() => setCloseConfirm(false)}>กลับไปแก้ไข</button><button className="button primary" onClick={() => { if (uncertain) onReload(); onClose(); }}>ออกจากฟอร์ม</button></div></section></div>}
  </dialog>;
}

function Records({ records, onEdit, onCloseRecord, onRenew, onHistory, compact = false }) {
  const { today, readOnly } = useContext(DataContext);
  if (!records.length) return <div className="empty-state"><Icon icon={Inbox} size={38} /><h3>ไม่พบรายการที่ตรงกัน</h3><p>ลองเปลี่ยนคำค้นหาหรือล้างตัวกรอง</p></div>;
  return <>
    <div className={`table-wrap ${compact ? 'compact-table' : ''}`}><table><thead><tr><th scope="col">ลำดับ</th><th scope="col">ชื่อรายการ / เอกสาร</th><th scope="col">ชื่อบริษัท</th><th scope="col">เลขที่เอกสาร</th><th scope="col">สาขา</th><th scope="col">วันที่เริ่มต้น – สิ้นสุด</th><th scope="col">สถานะ</th><th scope="col">แจ้งเตือน</th><th scope="col"><span className="sr-only">จัดการ</span></th></tr></thead><tbody>{records.map((record, index) => <tr key={record.id}><td className="row-number">{String(index + 1).padStart(2, '0')}</td><td><div className="document-cell"><span className={`document-icon ${STATUS[getStatus(record, today)].tone}`}><Icon icon={FileText} size={19} /></span><div><strong>{record.name}</strong><small>{record.detail}</small></div></div></td><td className="table-text">{record.companyName || '—'}</td><td className="table-text">{record.documentNumber || '—'}</td><td><span className="branch-label"><Icon icon={Building2} size={14} />{record.branch}</span></td><td className="date-cell"><span>{formatDate(record.startDate)} – {formatDate(record.endDate)}</span><Remaining record={record} /></td><td><StatusBadge record={record} /></td><td><span className={`reminder-text ${!record.notify ? 'muted' : ''}`}><Icon icon={record.notify ? Bell : Clock3} size={14} />{record.notify ? record.reminderDays.map(day => day === 0 ? 'วันครบกำหนด' : day).join(', ') + (record.reminderDays.some(day => day > 0) ? ' วัน' : '') : 'ปิดการเตือน'}</span></td><td className="record-actions"><button className="text-button action-link" onClick={() => onHistory(record)}>ประวัติ</button>{!readOnly && <><button className="text-button action-link" disabled={!IS_LIVE} title={!IS_LIVE ? 'การต่ออายุใช้ได้กับข้อมูลจริง' : undefined} aria-label={`ต่ออายุ ${record.name}`} onClick={() => onRenew(record)}><Icon icon={RotateCcw} size={15} />ต่ออายุ</button><button className="icon-button edit-button" aria-label={`แก้ไข ${record.name}`} onClick={() => onEdit(record)}><Icon icon={Pencil} size={17} /></button><button className="icon-button close-record-button" aria-label={`ปิด ${record.name}`} onClick={() => onCloseRecord(record)}><Icon icon={X} size={17} /></button></>}</td></tr>)}</tbody></table></div>
    <div className="mobile-records">{records.map((record, index) => <article className="record-card" key={record.id}><div className="record-card-top"><span className="row-number">{String(index + 1).padStart(2, '0')}</span><StatusBadge record={record} /></div><h3>{record.name}</h3><p>{record.detail}</p><p className="record-card-meta">{record.companyName ? `บริษัท: ${record.companyName}` : 'ไม่ระบุบริษัท'}{record.documentNumber ? ` · เลขที่: ${record.documentNumber}` : ''}</p><div className="record-card-info"><span><Icon icon={Building2} size={14} />{record.branch}</span><Remaining record={record} /></div><div className="record-card-date"><Icon icon={CalendarDays} size={15} />{formatDate(record.startDate)} – {formatDate(record.endDate)}</div><div className="record-card-reminder"><Icon icon={Bell} size={14} />{record.notify ? `เตือน ${record.reminderDays.map(day => day === 0 ? 'วันครบกำหนด' : `ก่อน ${day} วัน`).join(', ')}` : 'ปิดการแจ้งเตือน LINE'}</div><div className="record-card-actions"><button className="text-button" onClick={() => onHistory(record)}>ประวัติ</button>{!readOnly && <><button className="text-button" disabled={!IS_LIVE} onClick={() => onRenew(record)}><Icon icon={RotateCcw} size={15} />ต่ออายุ</button><button className="icon-button edit-button" aria-label={`แก้ไข ${record.name}`} onClick={() => onEdit(record)}><Icon icon={Pencil} size={17} /></button><button className="icon-button close-record-button" aria-label={`ปิด ${record.name}`} onClick={() => onCloseRecord(record)}><Icon icon={X} size={17} /></button></>}</div></article>)}</div>
  </>;
}

function App() {
  const [bootstrap, setBootstrap] = useState(null);
  const [connectionError, setConnectionError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [page, setPage] = useState('dashboard');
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
  useEffect(() => {
    let active = true;
    setConnectionError(''); setBootstrap(null);
    loadBootstrap().then(data => { if (active) { setBootstrap(data); setRecords(data.records); } }).catch(error => { if (active) setConnectionError(error.message); });
    return () => { active = false; };
  }, [loadAttempt]);
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer); } }, [toast]);
  function navigate(next) { setPage(next); setMenuOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function goRecords(nextStatus = '') { setStatus(nextStatus); setSearch(''); setFrom(''); setTo(''); navigate('records'); }
  async function saveRecord(draft, request) {
    if (IS_LIVE) {
      const data = await saveDocument(request);
      setBootstrap(data); setRecords(data.records); setForm(null);
      setToast(draft.id ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มรายการแล้ว');
      return;
    }
    setRecords(current => draft.id ? current.map(item => item.id === draft.id ? draft : item) : [...current, { ...draft, id: crypto.randomUUID() }]);
    setForm(null); setToast(draft.id ? 'แก้ไขข้อมูลตัวอย่างแล้ว' : 'เพิ่มรายการตัวอย่างแล้ว');
  }
  async function renewRecord(draft, request) {
    if (!IS_LIVE) throw new Error('การต่ออายุใช้ได้กับข้อมูลจริงเท่านั้น');
    const data = await renewDocument(request);
    setBootstrap(data); setRecords(data.records); setForm(null); setHistoryTarget(null); setToast('ต่ออายุเอกสารแล้ว');
  }
  function saveRecipientSettings(data) {
    setBootstrap(data); setRecords(data.records); setToast('บันทึกผู้รับ LINE แล้ว');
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
  function resetDemo() { setBranch(''); setStatus(''); setSearch(''); setFrom(''); setTo(''); setSort('asc'); setLoadAttempt(value => value + 1); }
  const { today, branches: BRANCHES = [], user = {}, readOnly = true } = bootstrap || {};
  const branchRecords = filterRecords(records, { branch, today });
  const counts = summarize(branchRecords, today);
  const visibleRecords = filterRecords(records, { branch, status, search, from, to, sort, today });
  const urgent = filterRecords(branchRecords.filter(record => getStatus(record, today) !== 'normal'), { sort: 'asc', today });
  const dashboardPreview = filterRecords(branchRecords, { sort: 'asc', today });
  const branchCounts = BRANCHES.filter(item => !branch || item === branch).map(item => ({ name: item, ...summarize(records.filter(record => record.branch === item), today) }));
  const cards = [
    { key: 'total', title: 'เอกสารทั้งหมด', icon: Files, tone: 'blue', note: 'รายการที่กำลังติดตาม', filter: '' },
    { key: 'normal', title: 'ยังไม่ถึงช่วงเตือน', icon: ShieldCheck, tone: 'green', note: 'ยังมีเวลาดำเนินการ', filter: 'normal' },
    { key: 'soon', title: 'ใกล้หมดอายุ', icon: Clock3, tone: 'amber', note: 'อยู่ในช่วงแจ้งเตือน', filter: 'soon' },
    { key: 'expired', title: 'หมดอายุแล้ว', icon: TriangleAlert, tone: 'red', note: 'ควรดำเนินการต่ออายุ', filter: 'expired' },
  ];
  if (!bootstrap) return <div className="connection-page"><span className="brand-icon"><Icon icon={FileText} size={28} /></span><h1>DocDue</h1>{connectionError ? <><h2>ยังโหลดข้อมูลไม่ได้</h2><p role="alert">{connectionError}</p><button className="button primary" onClick={() => setLoadAttempt(value => value + 1)}>ลองโหลดอีกครั้ง</button></> : <><h2>กำลังโหลดข้อมูล…</h2><p role="status">{IS_LIVE ? 'กำลังตรวจสิทธิ์และอ่าน Google Sheets' : 'กำลังเปิดต้นแบบข้อมูลจำลอง'}</p></>}</div>;
  return <DataContext.Provider value={bootstrap}><div className="app-shell">
    {menuOpen && <button className="sidebar-scrim" aria-label="ปิดเมนู" onClick={() => setMenuOpen(false)} />}
    <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
      <a className="brand" href="#" onClick={event => { event.preventDefault(); navigate('dashboard'); }}><span className="brand-icon"><Icon icon={FileText} size={25} /></span><span>Doc<span className="brand-light">Due</span><small>DOCUMENT TRACKER</small></span></a>
      <div className="workspace-label">WORKSPACE <span>01</span></div>
      <div className="workspace"><span className="workspace-icon"><Icon icon={Building2} size={17} /></span><div>พื้นที่ทำงานของคุณ<small>ระบบติดตามเอกสาร</small></div></div>
      <div className="nav-label">เมนูหลัก</div>
      <nav aria-label="เมนูหลัก"><button className={`nav-item ${page === 'dashboard' ? 'active' : ''}`} aria-current={page === 'dashboard' ? 'page' : undefined} onClick={() => navigate('dashboard')}><Icon icon={LayoutDashboard} />ภาพรวม Dashboard{page === 'dashboard' && <span className="nav-active-dot" />}</button><button className={`nav-item ${page === 'records' ? 'active' : ''}`} aria-current={page === 'records' ? 'page' : undefined} onClick={() => goRecords()}><Icon icon={Files} />รายการเอกสาร<span className="nav-count">{records.length}</span></button>{IS_LIVE && <button className="nav-item" onClick={() => { setRecipientsOpen(true); setMenuOpen(false); }}><Icon icon={Send} />ผู้รับ LINE</button>}</nav>
      <div className="sidebar-bottom"><div className="sidebar-note"><span className="sidebar-note-icon"><Icon icon={Bell} size={20} /></span><strong>ไม่พลาดทุกวันสำคัญ</strong><p>รวมเอกสารไว้ที่เดียว<br />ติดตามกำหนดได้ง่ายขึ้น</p><span className="sidebar-note-line" /></div><button className="help-button" onClick={() => { setHelpOpen(true); setMenuOpen(false); }}><Icon icon={CircleHelp} size={18} />เกี่ยวกับต้นแบบ<Icon icon={ArrowUpRight} size={15} /></button><div className="profile"><span className="avatar">{user.name?.slice(0, 1).toUpperCase()}</span><div>{user.name}<small>{IS_LIVE ? user.email : "บัญชีตัวอย่าง • ผู้ดูแลระบบ"}</small></div><span className="profile-dot" /></div></div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><div className="breadcrumbs"><button className="icon-button menu-button" aria-label="เปิดเมนู" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Icon icon={Menu} /></button><span className="breadcrumb-home">พื้นที่ทำงาน</span><Icon icon={ChevronRight} size={14} /><strong>{page === 'dashboard' ? 'ภาพรวม' : 'รายการเอกสาร'}</strong></div><div className="topbar-right"><span className="prototype-pill"><span />{IS_LIVE ? "เชื่อมต่อ Google Sheets" : "ต้นแบบเซสชั่น 2"}</span><span className="topbar-divider" /><span className="avatar small-avatar">{user.name?.slice(0, 1).toUpperCase()}</span></div></header>
      <main>
        <div className="demo-banner"><div><Icon icon={IS_LIVE ? ShieldCheck : FlaskConical} size={17} /><span><strong>{IS_LIVE ? "เชื่อมต่อ Google Sheets" : "โหมดทดลอง"}</strong><span className="demo-description">{IS_LIVE ? ` · บันทึกข้อมูลจริงได้ • ${bootstrap.lineEnabled ? 'ตั้งค่า LINE Token แล้ว' : 'LINE ยังไม่ตั้งค่า'}` : " · ข้อมูลจำลอง ยังไม่เชื่อม Google Sheets และ LINE"}</span></span></div><button onClick={resetDemo}><Icon icon={RotateCcw} size={13} /><span>{IS_LIVE ? "โหลดข้อมูลใหม่" : "รีเซ็ตตัวอย่าง"}</span></button></div>
        <div className="page-heading"><div><div className="eyebrow">{page === 'dashboard' ? 'YOUR DOCUMENTS, AT A GLANCE' : 'ALL YOUR DOCUMENTS'}</div><h1>{page === 'dashboard' ? 'ทุกวันสำคัญ อยู่ในการดูแล' : 'รายการเอกสาร'}</h1><p>{page === 'dashboard' ? 'ติดตามสถานะเอกสารและวันครบกำหนดทั้งหมดได้ในที่เดียว' : 'จัดการเอกสาร กำหนดวันสิ้นสุด และตั้งค่าการแจ้งเตือน'}</p></div><button disabled={readOnly} title={readOnly ? 'กำลังตรวจสิทธิ์การบันทึก' : undefined} className="button primary add-button" onClick={() => setForm({ record: null })}><Icon icon={Plus} size={19} />เพิ่มรายการใหม่</button></div>
        <div className="section-toolbar"><div className="section-heading-inline"><span className="section-line" /><h2>{page === 'dashboard' ? 'ภาพรวมเอกสาร' : 'เอกสารที่ติดตาม'}</h2><span className="tiny-label">{branch || 'ทุกสาขา'}</span></div><label className="branch-filter"><Icon icon={Building2} size={16} /><span className="sr-only">กรองสาขา</span><select aria-label="กรองสาขา" value={branch} onChange={event => setBranch(event.target.value)}><option value="">ทุกสาขา</option>{BRANCHES.map(item => <option key={item}>{item}</option>)}</select><Icon icon={ChevronDown} size={14} /></label></div>
        {page === 'dashboard' ? <>
          <div className="stats-grid">{cards.map(card => <button key={card.key} className={`stat-card ${card.tone}`} onClick={() => goRecords(card.filter)}><div className="stat-top"><span>{card.title}</span><span className={`stat-icon ${card.tone}`}><Icon icon={card.icon} size={20} /></span></div><div className="stat-value">{counts[card.key].toString().padStart(2, '0')}<span>รายการ</span><Icon icon={ArrowUpRight} size={18} /></div><div className="stat-caption"><span className={`caption-dot ${card.tone}`} />{card.note}</div></button>)}</div>
          <div className="insights-grid">
            <section className="panel branch-panel"><div className="panel-heading"><div><h2>เอกสารแยกตามสาขา</h2><p>ภาพรวมสถานะของแต่ละพื้นที่</p></div><span className="soft-icon"><Icon icon={Building2} size={20} /></span></div><div className="bar-chart">{branchCounts.map(item => <div className="bar-row" key={item.name}><div className="bar-label"><span>{item.name}</span><strong>{item.total}<small> รายการ</small></strong></div><div className="bar-track" role="img" aria-label={`${item.name}: ปกติ ${item.normal}, ใกล้หมดอายุ ${item.soon}, หมดอายุ ${item.expired}`} style={{ '--bar-scale': `${(item.total / Math.max(...branchCounts.map(entry => entry.total), 1)) * 100}%` }}><div className="bar-stack">{['normal', 'soon', 'expired'].map(key => <span key={key} className={`bar-segment ${STATUS[key].tone}`} style={{ flex: item[key] }} />)}</div></div></div>)}</div><div className="chart-legend"><span><i className="green" />ปกติ</span><span><i className="amber" />ใกล้หมดอายุ</span><span><i className="red" />หมดอายุ</span></div></section>
            <section className="panel urgent-panel"><div className="panel-heading"><div><h2>สิ่งที่ต้องดูแลก่อน <span className="number-pill">{urgent.length}</span></h2><p>เรียงตามวันสิ้นสุดที่ใกล้ที่สุด</p></div><span className="soft-icon amber"><Icon icon={Clock3} size={20} /></span></div><div className="urgent-list">{urgent.length ? urgent.slice(0, 3).map(record => <button className="urgent-item" key={record.id} onClick={() => !readOnly && setForm({ record })}><span className={`urgent-date ${STATUS[getStatus(record, today)].tone}`}><strong>{Number(record.endDate.slice(8))}</strong><small>{new Intl.DateTimeFormat('th-TH', { month: 'short', timeZone: 'UTC' }).format(new Date(`${record.endDate}T00:00:00Z`))}</small></span><span className="urgent-detail"><strong>{record.name}</strong><small>{record.branch} <span>·</span> <Remaining record={record} /></small></span><Icon icon={ChevronRight} size={17} /></button>) : <div className="urgent-empty"><Icon icon={CircleCheck} size={28} /><p>ยังไม่มีรายการเร่งด่วนในสาขานี้</p></div>}</div><button className="text-button urgent-link" onClick={() => goRecords()}>{urgent.length ? 'ดูรายการและสถานะทั้งหมด' : 'ดูเอกสารทั้งหมด'}<Icon icon={ArrowRight} size={16} /></button></section>
          </div>
          <section className="schedule-strip"><span className="schedule-icon"><Icon icon={CalendarDays} size={20} /></span><div><strong>ติดตามวันนี้ เตรียมพร้อมก่อนวันหมดอายุ</strong><p>{IS_LIVE ? "วันที่ปัจจุบัน" : "วันที่อ้างอิงจำลอง"} {formatDate(today)} · เขตเวลาไทย · รอบตรวจที่ออกแบบไว้ 08:00–09:00 น.</p></div><span className="schedule-status"><span />ยังไม่เปิดแจ้งเตือนจริง</span></section>
          <section className="panel records-panel"><div className="panel-heading"><div><h2>รายการที่ต้องติดตาม</h2><p>เอกสารทั้งหมด เรียงตามวันสิ้นสุด</p></div><button className="text-button" onClick={() => goRecords()}>ดูทั้งหมด <span className="count-bubble">{counts.total}</span><Icon icon={ArrowUpRight} size={17} /></button></div><Records records={dashboardPreview.slice(0, 5)} compact onEdit={record => setForm({ record })} onCloseRecord={setCloseTarget} onRenew={record => setForm({ record, renewing: true })} onHistory={record => setHistoryTarget(record)} /><div className="table-footer"><span>แสดง {Math.min(5, counts.total)} จาก {counts.total} รายการ</span><span>{IS_LIVE ? "ข้อมูล Google Sheets • วันที่" : "ข้อมูลตัวอย่าง • วันที่อ้างอิง"} {formatDate(today)}</span></div></section>
        </> : <section className="panel records-panel full-records">
          <div className="records-filters"><label className="search-box"><Icon icon={Search} size={18} /><span className="sr-only">ค้นหารายการ</span><input placeholder="ค้นหาชื่อรายการ หรือรายละเอียด…" aria-label="ค้นหารายการ" value={search} onChange={e => setSearch(e.target.value)} /></label><label className="status-filter"><span className="sr-only">กรองสถานะ</span><select aria-label="กรองสถานะ" value={status} onChange={e => setStatus(e.target.value)}><option value="">ทุกสถานะ</option>{Object.entries(STATUS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label><button className={`button secondary filter-button ${showDates ? 'is-active' : ''}`} aria-expanded={showDates} onClick={() => setShowDates(!showDates)}><Icon icon={SlidersHorizontal} size={17} />ช่วงวันที่{(from || to) && <span className="filter-dot" />}</button><label className="sort-select"><span className="sr-only">เรียงวันสิ้นสุด</span><select aria-label="เรียงวันสิ้นสุด" value={sort} onChange={e => setSort(e.target.value)}><option value="asc">ครบกำหนดใกล้สุด</option><option value="desc">ครบกำหนดไกลสุด</option></select></label></div>
          {showDates && <div className="date-filters"><span>วันสิ้นสุด</span><label>ตั้งแต่<input type="date" aria-label="วันสิ้นสุดตั้งแต่" value={from} onChange={e => setFrom(e.target.value)} /></label><label>ถึง<input type="date" aria-label="วันสิ้นสุดถึง" value={to} onChange={e => setTo(e.target.value)} /></label><small>ปี ค.ศ.</small></div>}
          {(search || status || branch || from || to) && <div className="filter-summary"><span>พบ {visibleRecords.length} รายการ{from && to && from > to ? ' • วันเริ่มช่วงต้องไม่เกินวันสิ้นช่วง' : ''}</span><button className="text-button" onClick={() => { setSearch(''); setStatus(''); setBranch(''); setFrom(''); setTo(''); }}>ล้างตัวกรอง <Icon icon={X} size={14} /></button></div>}
          <Records records={visibleRecords} onEdit={record => setForm({ record })} onCloseRecord={setCloseTarget} onRenew={record => setForm({ record, renewing: true })} onHistory={record => setHistoryTarget(record)} /><div className="table-footer"><span>ทั้งหมด {visibleRecords.length} รายการ</span><span>{IS_LIVE ? "ข้อมูลจาก Google Sheets" : "ข้อมูลอยู่เฉพาะหน้านี้ • โหลดใหม่เพื่อเริ่มต้นอีกครั้ง"}</span></div>
        </section>}
        <footer className="page-footer"><span>DocDue <span>·</span> ดูแลง่าย ไม่พลาดกำหนด</span><span>{IS_LIVE ? "ระบบจริง" : "ต้นแบบ UI / เซสชั่น 2"} <span>·</span> {IS_LIVE ? (bootstrap.lineEnabled ? "Google Sheets • LINE Token ตั้งค่าแล้ว" : "Google Sheets • LINE ยังไม่ตั้งค่า") : "ข้อมูลจำลอง"}</span></footer>
      </main>
    </div>
    {form && <RecordForm key={`${form.record?.id || 'new'}-${form.renewing ? 'renew' : 'edit'}`} record={form.record} renewing={form.renewing} onClose={() => setForm(null)} onReload={reloadLatest} onSave={saveOrRenew} />}
    {historyTarget && <HistoryDialog record={historyTarget} onClose={() => setHistoryTarget(null)} />}
    {IS_LIVE && <RecipientsDialog open={recipientsOpen} recipients={bootstrap.recipientSettings || []} lineEnabled={Boolean(bootstrap.lineEnabled)} onClose={() => setRecipientsOpen(false)} onSaved={saveRecipientSettings} />}
    {closeTarget && <div className="confirm-scrim"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="close-record-title"><h2 id="close-record-title">ปิดรายการนี้หรือไม่</h2><p>“{closeTarget.name}” จะถูกนำออกจากรายการที่ติดตาม</p>{closeError && <div role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{closeError}{['CONFLICT', 'NOT_FOUND'].includes(closeErrorCode) && <button type="button" className="text-button" onClick={reloadLatest}>โหลดล่าสุด</button>}</div>}<div className="footer-actions"><button className="button secondary" disabled={closing} onClick={() => { if (closeUncertain) reloadLatest(); else setCloseTarget(null); }}>ยกเลิก{closeUncertain ? 'และโหลดล่าสุด' : ''}</button><button className="button primary" disabled={closing} onClick={closeRecord}>{closing ? 'กำลังปิด…' : closeError ? 'ลองส่งคำขอเดิมอีกครั้ง' : 'ปิดรายการ'}</button></div></section></div>}
    {toast && <div role="status" className="toast"><Icon icon={CircleCheck} size={19} /><span>{toast}<small>{IS_LIVE ? 'บันทึกลง Google Sheets แล้ว' : 'ยังไม่ได้บันทึกลง Google Sheets'}</small></span><button className="icon-button" aria-label="ปิดข้อความ" onClick={() => setToast('')}><Icon icon={X} size={16} /></button></div>}
    {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} />}
  </div></DataContext.Provider>;
}

function HistoryDialog({ record, onClose }) {
  const ref = useRef(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  useEffect(() => {
    let active = true;
    if (!IS_LIVE) { setResult({ records: [record], audit: [] }); return () => { active = false; }; }
    getDocumentHistory({ id: record.id }).then(data => { if (active) setResult(data); }).catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [record]);
  const lifecycleLabel = value => ({ active: 'รอบปัจจุบัน', renewed: 'ต่ออายุแล้ว', archived: 'ปิดแล้ว' }[value] || value || '—');
  const auditActionLabel = value => ({ create: 'เพิ่มรายการ', update: 'แก้ไขรายการ', close: 'ปิดรายการ', renew: 'ต่ออายุเอกสาร' }[value] || value || 'กิจกรรม');
  const notificationLabel = status => ({ accepted: 'LINE รับคำขอแล้ว', superseded: 'ข้ามรอบเก่า', cancelled: 'ยกเลิก', pending: 'รอส่ง', sending: 'กำลังส่ง', retry: 'รอลองใหม่', needs_review: 'ต้องตรวจสอบ', needs_fix: 'ต้องแก้ไข' }[status] || status);
  const formatAuditAt = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('th-TH-u-ca-gregory', { timeZone: 'Asia/Bangkok', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  };
  return <dialog ref={ref} className="record-dialog history-dialog" aria-labelledby="history-title" onCancel={onClose}>
    <div className="dialog-header"><div><span className="eyebrow">DOCUMENT HISTORY</span><h2 id="history-title">ประวัติเอกสาร</h2><p>{record.name} · {record.branch}</p></div><button className="icon-button" aria-label="ปิดประวัติ" onClick={onClose}><Icon icon={X} /></button></div>
    <div className="dialog-body">{!result && !error && <p role="status">กำลังโหลดประวัติ…</p>}{error && <div role="alert" className="form-error"><Icon icon={TriangleAlert} size={18} />{error}<button className="text-button" onClick={() => { setError(''); setResult(null); getDocumentHistory({ id: record.id }).then(setResult).catch(reason => setError(reason.message)); }}>ลองอีกครั้ง</button></div>}{result && <>{!IS_LIVE && <p className="muted">ข้อมูลตัวอย่างแสดงเฉพาะรายการนี้ ไม่มีประวัติการเปลี่ยนแปลง</p>}<div className="history-list">{result.records.map(item => <article className="history-item" key={item.id}><div><strong>{item.name}</strong><span className="history-lifecycle">{lifecycleLabel(item.lifecycle)}</span></div><p>{item.detail} · {item.branch}</p>{(item.companyName || item.documentNumber) && <small>{item.companyName || 'ไม่ระบุบริษัท'}{item.documentNumber ? ` · เลขที่ ${item.documentNumber}` : ''}</small>}<small>{formatDate(item.startDate)} – {formatDate(item.endDate)} · revision {item.revision}</small>{result.notifications?.filter(job => job.documentId === item.id).map(job => <small key={job.id}>{job.recipientName ? `ชื่อผู้รับปัจจุบัน ${job.recipientName}` : "ไม่พบชื่อผู้รับ"} · รอบ {job.milestoneDays} วัน ({formatDate(job.dueDate)}) · {notificationLabel(job.status)}</small>)}</article>)}</div>{result.audit.length > 0 && <><h3 className="history-audit-heading">กิจกรรม</h3><ul className="history-audit">{result.audit.map((item, index) => <li key={`${item.at}-${index}`}><strong>{auditActionLabel(item.action)}</strong><span>{item.actor || 'ผู้ดูแล'} · {formatAuditAt(item.at)}</span></li>)}</ul></>}</>}</div>
    <div className="dialog-footer"><button className="button secondary" onClick={onClose}>ปิด</button></div>
  </dialog>;
}

function HelpDialog({ onClose }) {
  const ref = useRef(null);
  useEffect(() => { const dialog = ref.current; dialog.showModal(); return () => dialog.close(); }, []);
  if (IS_LIVE) return <dialog ref={ref} className="help-dialog" aria-labelledby="live-help-title" onCancel={onClose}><div className="dialog-header"><h2 id="live-help-title">การจัดการข้อมูลจริง</h2><button className="icon-button" aria-label="ปิดคำแนะนำ" onClick={onClose}><Icon icon={X} /></button></div><div className="dialog-body"><p>ข้อมูลอ่านและบันทึกลง Google Sheets ตามสิทธิ์บัญชีที่ได้รับอนุญาต ใช้วันที่ปัจจุบันตามเวลาไทย การเพิ่ม แก้ไข และปิดรายการจะอัปเดตข้อมูลจริงหลังบันทึกสำเร็จ</p><p>การแจ้งเตือน LINE ต้องตั้งค่า Token เปิดแจ้งเตือนในเอกสาร และเลือกผู้รับที่เปิดใช้งาน ปุ่มโหลดข้อมูลใหม่จะอ่านตารางอีกครั้ง</p></div><div className="dialog-footer"><button className="button primary" onClick={onClose}>เข้าใจแล้ว</button></div></dialog>;
  return <dialog ref={ref} className="help-dialog" aria-labelledby="help-title" onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}><div className="dialog-header"><div><span className="eyebrow">PROTOTYPE GUIDE</span><h2 id="help-title">เกี่ยวกับต้นแบบ</h2></div><button className="icon-button" aria-label="ปิดคำแนะนำ" onClick={onClose}><Icon icon={X} /></button></div><div className="dialog-body"><p>เซสชั่น 2 ใช้ตรวจหน้าตาและขั้นตอนใช้งานด้วยข้อมูลจำลอง 12 รายการ วันที่อ้างอิง 06/05/2027</p><div className="help-feature"><Icon icon={LayoutDashboard} /><div><strong>ทดลองได้ตอนนี้</strong><p>ดู Dashboard กรอง/ค้นหา เพิ่มและแก้ไขรายการ เลือกรอบเตือนและผู้รับ ข้อมูลรีเซ็ตเมื่อโหลดใหม่</p></div></div><div className="help-feature"><Icon icon={Users} /><div><strong>ยังไม่ใช่ระบบจริง</strong><p>ชื่อผู้ดูแลเป็นชื่อจำลอง ยังไม่ได้ลงชื่อเข้าใช้ เชื่อม Google Sheets หรือส่ง LINE</p></div></div><div className="help-feature"><Icon icon={Info} /><div><strong>ขั้นตอนถัดไป</strong><p>เชื่อมระบบและสิทธิ์ในเซสชั่น 3 จัดการข้อมูลจริงในเซสชั่น 4 ต่ออายุในเซสชั่น 5 และ LINE ในเซสชั่น 6–7</p></div></div></div><div className="dialog-footer"><button className="button primary" onClick={onClose}>เข้าใจแล้ว</button></div></dialog>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
