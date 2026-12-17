import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CircleCheck, Mail, Pencil, Plus, Send, TriangleAlert, UserRound, X } from 'lucide-react';
import { saveRecipient, sendEmailTest } from './api.js';
import { setModalOpen } from './model.js';

function RecipientIcon({ icon: Component, ...props }) { return <Component size={18} strokeWidth={1.8} aria-hidden="true" {...props} />; }

export function useModal(ref, open = true) {
  useLayoutEffect(() => {
    if (!open) return;
    const node = ref.current;
    if (!node) return;
    const trigger = document.activeElement;
    node.showModal();
    setModalOpen(node, true);
    const initialFocus = node.querySelector('[data-autofocus]:not(:disabled)');
    if (initialFocus) initialFocus.focus();
    return () => {
      setModalOpen(node, false);
      if (node.open) node.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [ref, open]);
}

function RecipientForm({ recipient, saving, busy = false, onSavingChange, onUncertainChange, onCancel, onReload, onSaved }) {
  const [name, setName] = useState(recipient?.name || '');
  const [active, setActive] = useState(recipient?.active ?? true);
  const [email, setEmail] = useState('');
  const [clearEmail, setClearEmail] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const requestRef = useRef(null);
  const submitPending = useRef(false);
  const locked = saving || busy;

  useEffect(() => {
    onUncertainChange?.(uncertain);
    return () => onUncertainChange?.(false);
  }, [uncertain, onUncertainChange]);

  function cancelEdit() {
    if (locked) return;
    if (uncertain && onReload) onReload();
    onCancel();
  }

  async function submit(event) {
    event.preventDefault();
    if (locked || submitPending.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('กรุณากรอกชื่อผู้รับ');
      return;
    }
    const action = clearEmail ? 'clear' : email.trim() ? 'set' : 'keep';
    if (!requestRef.current) requestRef.current = {
      requestId: crypto.randomUUID(),
      ...(recipient ? { id: recipient.id, version: recipient.version } : {}),
      name: trimmedName, active, emailAction: action,
      ...(action === 'set' ? { email: email.trim() } : {}),
    };
    submitPending.current = true;
    onSavingChange(true);
    setError('');
    setErrorCode('');
    try {
      const data = await saveRecipient(requestRef.current);
      setUncertain(false);
      onSaved(data);
    } catch (cause) {
      setError(cause.message);
      setErrorCode(cause.code || '');
      setUncertain(Boolean(cause.uncertain));
      if (!cause.uncertain) requestRef.current = null;
    } finally {
      submitPending.current = false;
      onSavingChange(false);
    }
  }
  const reloadable = ['CONFLICT', 'RECIPIENT_CHANGED'].includes(errorCode);

  return <form className="recipient-editor" onSubmit={submit}>
    <div className="recipient-editor-heading"><div><strong>{recipient ? 'แก้ไขผู้รับ' : 'เพิ่มผู้รับ'}</strong><p>กำหนดอีเมลสำหรับรับการแจ้งเตือนของรายการเอกสาร</p></div><button type="button" className="icon-button" aria-label="ยกเลิกการแก้ไข" disabled={locked} onClick={cancelEdit}><RecipientIcon icon={X} /></button></div>
    <label className="field">ชื่อผู้รับ<input data-autofocus autoFocus autoComplete="off" maxLength={80} required value={name} disabled={locked || uncertain} onChange={event => { setName(event.target.value); setError(''); setErrorCode(''); }} /></label>
    <label className="field">อีเมลผู้รับ{recipient?.emailConfigured && <small>เว้นว่างเพื่อเก็บค่าปัจจุบัน</small>}<input type="email" autoComplete="email" spellCheck="false" maxLength={254} required={active && (!recipient || !recipient.emailConfigured)} placeholder="name@example.com" value={email} disabled={locked || uncertain || clearEmail} onChange={event => { setEmail(event.target.value.trim()); setError(''); setErrorCode(''); }} /></label>
    <label className="recipient-active"><input type="checkbox" checked={active} disabled={locked || uncertain} onChange={event => { setActive(event.target.checked); if (event.target.checked) setClearEmail(false); }} />เปิดใช้งานผู้รับ</label>
    {recipient?.emailConfigured && <label className="recipient-active"><input type="checkbox" checked={clearEmail} disabled={active || locked || uncertain} onChange={event => setClearEmail(event.target.checked)} />ลบอีเมลที่บันทึกไว้ <small>ปิดใช้งานผู้รับก่อนจึงลบได้</small></label>}
    {error && <div role="alert" className="form-error"><RecipientIcon icon={TriangleAlert} />{error}{reloadable && <button type="button" className="text-button" disabled={locked || uncertain} onClick={() => { setError(''); setErrorCode(''); requestRef.current = null; onReload?.(); }}>โหลดข้อมูลล่าสุด</button>}</div>}
    <div className="footer-actions"><button type="button" className="button secondary" disabled={locked} onClick={cancelEdit}>{uncertain ? 'ยกเลิกและโหลดล่าสุด' : 'ยกเลิก'}</button><button type="submit" className="button primary" disabled={locked} aria-busy={saving || undefined}>{saving ? 'กำลังบันทึก…' : uncertain ? 'ลองคำขอเดิมอีกครั้ง' : 'บันทึกผู้รับ'}</button></div>
  </form>;
}

export default function RecipientsDialog({ open = false, recipients = [], isOwner = false, onClose, onReload, onSaved }) {
  const dialog = useRef(null);
  const confirmation = useRef(null);
  const [editing, setEditing] = useState(undefined);
  const [editorUncertain, setEditorUncertain] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [sending, setSending] = useState(false);
  const [testNotice, setTestNotice] = useState(null);
  const [uncertainRequests, setUncertainRequests] = useState({});
  const testRequest = useRef(null);
  const sendPending = useRef(false);
  const acknowledgedUncertain = useRef({});
  const [queuedRequests, setQueuedRequests] = useState({});
  const busy = saving || sending;
  useModal(dialog, open);
  useModal(confirmation, Boolean(confirmTarget));
  useEffect(() => {
    if (open) return;
    setEditing(undefined);
    setEditorUncertain(false);
    setTestNotice(null);
    setConfirmTarget(null);
  }, [open]);

  function handleCloseDialog() {
    if (busy) return;
    if (editorUncertain && onReload) onReload();
    setEditorUncertain(false);
    setEditing(undefined);
    onClose();
  }

  async function sendTest(target = confirmTarget, statusOnly = false) {
    if (!target || busy || sendPending.current) return;
    if (!statusOnly && (!testRequest.current || testRequest.current.recipientId !== target.id)) {
      const acknowledgement = acknowledgedUncertain.current[target.id] || '';
      testRequest.current = { requestId: crypto.randomUUID(), recipientId: target.id, recipientVersion: target.version, ...(acknowledgement ? { acknowledgeUncertainRequestId: acknowledgement } : {}) };
    }
    sendPending.current = true;
    setSending(true);
    setTestNotice(null);
    const request = statusOnly ? queuedRequests[target.id] : testRequest.current;
    try {
      const result = await sendEmailTest({ ...request, statusOnly });
      setQueuedRequests(current => ({ ...current, [target.id]: result.queued ? { ...request, requestId: result.requestId } : null }));
      setTestNotice({ id: target.id, accepted: !result.queued, waiting: result.queued, message: result.queued ? 'คิวของเจ้าของชีตทำงานทุก 5 นาที' : 'ส่งคำขอสำเร็จ · ตรวจกล่องจดหมายของผู้รับ' });
      testRequest.current = null;
      delete acknowledgedUncertain.current[target.id];
    } catch (cause) {
      setTestNotice({ id: target.id, accepted: false, uncertain: cause.uncertain, message: cause.message });
      if (statusOnly && cause.uncertain && cause.code !== 'MAIL_RESULT_UNKNOWN') return;
      setQueuedRequests(current => ({ ...current, [target.id]: null }));
      if (cause.uncertain) {
        const pendingRequestId = cause.pendingRequestId || request?.requestId;
        if (pendingRequestId) setUncertainRequests(current => ({ ...current, [target.id]: pendingRequestId }));
        testRequest.current = null;
        delete acknowledgedUncertain.current[target.id];
      } else {
        testRequest.current = null;
        const keepAckOnPreSendRejection = ['BUSY', 'MAIL_QUOTA_EXCEEDED', 'DATA_LIMIT', 'MAIL_TEST_QUEUE_UNAVAILABLE', 'MAIL_CONFIG_REQUIRED'].includes(cause.code);
        if (!keepAckOnPreSendRejection) delete acknowledgedUncertain.current[target.id];
      }
    } finally {
      sendPending.current = false;
      setSending(false);
      setConfirmTarget(null);
    }
  }

  const uncertainEntries = Object.entries(uncertainRequests);
  return <dialog ref={dialog} className="record-dialog recipient-dialog" aria-labelledby="recipient-dialog-title" onCancel={event => {
    if (busy) { event.preventDefault(); return; }
    if (editing !== undefined) {
      event.preventDefault();
      if (editorUncertain && onReload) onReload();
      setEditorUncertain(false);
      setEditing(undefined);
      return;
    }
    handleCloseDialog();
  }}>
    <div className="dialog-header"><div><h2 id="recipient-dialog-title">ผู้รับอีเมล</h2></div><button type="button" className="icon-button" aria-label="ปิดหน้าผู้รับอีเมล" disabled={busy} onClick={handleCloseDialog}><RecipientIcon icon={X} /></button></div>
    <div className="dialog-body">
      <div className="notice"><RecipientIcon icon={Mail} /><div><strong>อีเมลส่งจากบัญชีเจ้าของชีต</strong>{!isOwner && <p>คำขอทดสอบของคุณจะเข้าคิว ให้กดตรวจสถานะจากรายชื่อผู้รับ</p>}</div></div>
      {uncertainEntries.map(([recipientId, requestId]) => {
        const person = recipients.find(item => item.id === recipientId);
        return <div key={recipientId} className="notice warning recipient-uncertain" role="alert"><RecipientIcon icon={TriangleAlert} /><div><strong>ตรวจกล่องจดหมายก่อนส่งซ้ำ</strong><p>{person?.name || 'ผู้รับนี้'} อาจได้รับอีเมลแล้ว กรุณาตรวจกล่องจดหมายของผู้รับก่อน</p><button type="button" className="button secondary small" disabled={sending} onClick={() => {
          acknowledgedUncertain.current[recipientId] = requestId;
          setUncertainRequests(current => { const next = { ...current }; delete next[recipientId]; return next; });
          setTestNotice({ id: recipientId, accepted: false, info: true, message: 'ยืนยันแล้วว่าตรวจกล่องจดหมายและไม่พบอีเมลเดิม กดส่งทดสอบอีกครั้งเพื่อยืนยันการส่งใหม่' });
        }}>ตรวจแล้ว ไม่พบอีเมลเดิม</button></div></div>;
      })}

      <div className="recipient-list-heading"><div><h3>รายชื่อผู้รับ</h3></div><button type="button" className="button secondary small" disabled={editing !== undefined || busy} onClick={() => { setTestNotice(null); setEditing(null); }}><RecipientIcon icon={Plus} size={16} />เพิ่มผู้รับ</button></div>
      {editing !== undefined && <RecipientForm key={editing?.id || 'new'} recipient={editing || null} saving={saving} busy={busy} onSavingChange={setSaving} onUncertainChange={setEditorUncertain} onCancel={() => { setEditorUncertain(false); setEditing(undefined); }} onReload={onReload ? () => { setEditorUncertain(false); setTestNotice(null); setEditing(undefined); onReload(); } : undefined} onSaved={data => { setEditorUncertain(false); onSaved(data); setEditing(undefined); }} />}
      <div className="recipient-settings-list">{recipients.length ? recipients.map(recipient => <article className={`recipient-settings-card ${recipient.active ? '' : 'inactive'}`} key={recipient.id}>
        <span className="avatar" aria-hidden="true"><RecipientIcon icon={UserRound} size={16} /></span>
        <div className="recipient-settings-info"><strong>{recipient.name}</strong><span className={`recipient-state ${!recipient.active ? 'inactive' : recipient.emailConfigured ? 'ready' : 'missing'}`}>{!recipient.active ? 'ปิดใช้งาน' : recipient.emailConfigured ? 'พร้อมรับอีเมล' : 'ยังไม่ได้ตั้งอีเมล'}</span>
        {queuedRequests[recipient.id] && <span className="recipient-state missing">รอส่ง</span>}
        {testNotice?.id === recipient.id && <span className={`recipient-test-notice ${testNotice.accepted ? 'success' : testNotice.waiting || testNotice.info ? '' : testNotice.uncertain ? 'warning' : 'error'}`} role={testNotice.accepted || testNotice.waiting || testNotice.info ? 'status' : 'alert'}>{testNotice.accepted && <RecipientIcon icon={CircleCheck} size={14} />}{testNotice.message}</span>}
        </div><div className="recipient-settings-actions"><button type="button" className="button secondary small" disabled={editing !== undefined || busy} onClick={() => { setTestNotice(null); setEditing(recipient); }}><RecipientIcon icon={Pencil} size={14} />แก้ไข</button>{queuedRequests[recipient.id] ? <button type="button" className="button secondary small" disabled={editing !== undefined || busy} aria-busy={sending || undefined} onClick={() => sendTest(recipient, true)}>ตรวจสถานะ</button> : <button type="button" className="button secondary small" disabled={editing !== undefined || !recipient.active || !recipient.emailConfigured || busy || Boolean(uncertainRequests[recipient.id])} title={!recipient.emailConfigured ? 'ต้องตั้งค่าอีเมลก่อน' : uncertainRequests[recipient.id] ? 'ตรวจกล่องจดหมายก่อนส่งซ้ำ' : undefined} onClick={() => { setTestNotice(null); testRequest.current = null; setConfirmTarget(recipient); }}><RecipientIcon icon={Send} size={14} />{uncertainRequests[recipient.id] ? 'ตรวจก่อน' : 'ส่งทดสอบ'}</button>}</div>
      </article>) : <p className="muted recipient-empty">ยังไม่มีผู้รับอีเมลที่ตั้งค่าไว้</p>}</div>
    </div>
    <div className="dialog-footer"><button type="button" className="button secondary" disabled={busy} onClick={handleCloseDialog}>ปิด</button></div>
    {confirmTarget && <dialog ref={confirmation} className="confirm-dialog" role="alertdialog" aria-labelledby="email-test-title" onCancel={event => { event.preventDefault(); event.stopPropagation(); if (!sending) setConfirmTarget(null); }}><h2 id="email-test-title">ส่งอีเมลทดสอบจริงหรือไม่</h2><p>จะส่งอีเมลทดสอบหนึ่งฉบับจากบัญชีเจ้าของชีตถึง <strong>{confirmTarget.name}</strong> คนเดียว โดยไม่สร้างงานแจ้งเตือนของเอกสาร</p>{acknowledgedUncertain.current[confirmTarget.id] && <p className="muted">คุณยืนยันว่าตรวจกล่องจดหมายแล้วไม่พบอีเมลทดสอบครั้งก่อน</p>}<div className="footer-actions"><button type="button" data-autofocus autoFocus className="button secondary" disabled={sending} onClick={() => setConfirmTarget(null)}>ยกเลิก</button><button type="button" className="button primary" disabled={sending} aria-busy={sending || undefined} onClick={() => sendTest()}>{sending ? 'กำลังส่ง…' : 'ส่งอีเมลทดสอบ'}</button></div></dialog>}
  </dialog>;
}
