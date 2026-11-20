import React, { useEffect, useRef, useState } from 'react';
import { Check, CircleCheck, KeyRound, Pencil, Plus, Send, TriangleAlert, UserRound, X } from 'lucide-react';
import { saveRecipient, sendLineTest } from '/src/api.js';

function RecipientIcon({ icon: Component, ...props }) { return <Component size={18} strokeWidth={1.8} aria-hidden="true" {...props} />; }

function RecipientForm({ recipient, onCancel, onSaved }) {
  const [name, setName] = useState(recipient?.name || '');
  const [active, setActive] = useState(recipient?.active ?? true);
  const [lineUserId, setLineUserId] = useState('');
  const [clearLineUserId, setClearLineUserId] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const requestRef = useRef(null);

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const action = clearLineUserId ? 'clear' : lineUserId.trim() ? 'set' : 'keep';
    if (!requestRef.current) requestRef.current = {
      requestId: crypto.randomUUID(),
      ...(recipient ? { id: recipient.id, version: recipient.version } : {}),
      name, active, lineUserIdAction: action,
      ...(action === 'set' ? { lineUserId: lineUserId.trim() } : {}),
    };
    setSaving(true);
    setError('');
    try {
      const data = await saveRecipient(requestRef.current);
      onSaved(data);
    } catch (cause) {
      setError(cause.message);
      setUncertain(Boolean(cause.uncertain));
      if (!cause.uncertain) requestRef.current = null;
    } finally {
      setSaving(false);
    }
  }

  return <form className="recipient-editor" onSubmit={submit}>
    <div className="recipient-editor-heading"><div><strong>{recipient ? 'แก้ไขผู้รับ' : 'เพิ่มผู้รับ'}</strong><p>ใช้ LINE user ID จาก provider เดียวกับ Messaging API</p></div><button type="button" className="icon-button" aria-label="ยกเลิกการแก้ไข" onClick={onCancel}><RecipientIcon icon={X} /></button></div>
    <label className="field">ชื่อผู้รับ<input autoComplete="off" maxLength={80} required value={name} disabled={saving || uncertain} onChange={event => setName(event.target.value)} /></label>
    <label className="field">LINE user ID{recipient?.lineUserIdConfigured && <small>เว้นว่างเพื่อเก็บค่าปัจจุบัน</small>}<input autoComplete="off" spellCheck="false" maxLength={33} pattern="U[0-9a-f]{32}" required={active && (!recipient || !recipient.lineUserIdConfigured)} placeholder="U ตามด้วยเลขฐานสิบหก 32 ตัว" value={lineUserId} disabled={saving || uncertain || clearLineUserId} onChange={event => setLineUserId(event.target.value.trim())} /></label>
    <label className="recipient-active"><input type="checkbox" checked={active} disabled={saving || uncertain} onChange={event => setActive(event.target.checked)} />เปิดใช้งานผู้รับ</label>
    {recipient?.lineUserIdConfigured && <label className="recipient-active"><input type="checkbox" checked={clearLineUserId} disabled={saving || uncertain} onChange={event => setClearLineUserId(event.target.checked)} />ลบรหัส LINE ที่บันทึกไว้</label>}
    {error && <div role="alert" className="form-error"><RecipientIcon icon={TriangleAlert} />{error}</div>}
    <div className="footer-actions"><button type="button" className="button secondary" disabled={saving} onClick={onCancel}>ยกเลิก</button><button type="submit" className="button primary" disabled={saving}>{saving ? 'กำลังบันทึก…' : uncertain ? 'ลองคำขอเดิมอีกครั้ง' : 'บันทึกผู้รับ'}</button></div>
  </form>;
}

export default function RecipientsDialog({ open = false, recipients = [], lineEnabled = false, onClose, onSaved }) {
  const dialog = useRef(null);
  const [editing, setEditing] = useState(undefined);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [sending, setSending] = useState(false);
  const [testNotice, setTestNotice] = useState(null);
  const [uncertainRequest, setUncertainRequest] = useState(null);
  const testRequest = useRef(null);
  const acknowledgedUncertain = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    if (open && !node.open) node.showModal();
    else if (!open && node.open) node.close();
    return () => { if (node.open) node.close(); };
  }, [open]);

  async function sendTest() {
    if (!confirmTarget || sending) return;
    if (!testRequest.current || testRequest.current.recipientId !== confirmTarget.id) {
      const acknowledgement = acknowledgedUncertain.current?.recipientId === confirmTarget.id ? acknowledgedUncertain.current.requestId : '';
      testRequest.current = { requestId: crypto.randomUUID(), recipientId: confirmTarget.id, recipientVersion: confirmTarget.version, ...(acknowledgement ? { acknowledgeUncertainRequestId: acknowledgement } : {}) };
    }
    setSending(true);
    setTestNotice(null);
    try {
      await sendLineTest(testRequest.current);
      setTestNotice({ id: confirmTarget.id, accepted: true, message: 'LINE รับคำขอทดสอบแล้ว ยังไม่ยืนยันว่าข้อความแสดงบนอุปกรณ์ผู้รับ' });
      testRequest.current = null;
      acknowledgedUncertain.current = null;
    } catch (cause) {
      setTestNotice({ id: confirmTarget.id, accepted: false, message: cause.message });
      if (cause.uncertain) {
        const pendingRequestId = cause.pendingRequestId || testRequest.current?.requestId;
        setUncertainRequest(pendingRequestId ? { recipientId: confirmTarget.id, requestId: pendingRequestId } : null);
        testRequest.current = null;
        acknowledgedUncertain.current = null;
      } else {
        testRequest.current = null;
        acknowledgedUncertain.current = null;
      }
    } finally {
      setSending(false);
      setConfirmTarget(null);
    }
  }

  const uncertainRecipient = uncertainRequest && recipients.find(item => item.id === uncertainRequest.recipientId);
  return <dialog ref={dialog} className="record-dialog recipient-dialog" aria-labelledby="recipient-dialog-title" onCancel={event => { if (sending) { event.preventDefault(); return; } onClose(); }}>
    <div className="dialog-header"><div><span className="eyebrow">LINE RECIPIENTS</span><h2 id="recipient-dialog-title">ผู้รับและการทดสอบ LINE</h2><p>รหัสผู้รับและ Token จะไม่แสดงกลับในหน้าจอ</p></div><button className="icon-button" aria-label="ปิดหน้าผู้รับ LINE" disabled={sending} onClick={onClose}><RecipientIcon icon={X} /></button></div>
    <div className="dialog-body">
      <div className={`notice ${lineEnabled ? '' : 'warning'}`}><RecipientIcon icon={lineEnabled ? Check : KeyRound} /><div><strong>{lineEnabled ? 'พบการตั้งค่า Token ฝั่งเซิร์ฟเวอร์' : 'ยังไม่ได้ตั้งค่า LINE channel access token'}</strong><p>{lineEnabled ? 'ยังต้องกดส่งทดสอบและตรวจแชตของผู้รับ' : 'เจ้าของระบบตั้งค่า LINE_CHANNEL_ACCESS_TOKEN ที่ Apps Script → Project Settings → Script Properties'}</p></div></div>
      {uncertainRequest && <div className="notice warning recipient-uncertain" role="alert"><RecipientIcon icon={TriangleAlert} /><div><strong>ตรวจผลส่ง LINE ก่อนส่งซ้ำ</strong><p>{uncertainRecipient?.name || 'ผู้รับนี้'} อาจได้รับข้อความแล้ว กรุณาตรวจแชตของผู้รับก่อน</p><button type="button" className="button secondary small" disabled={sending} onClick={() => { acknowledgedUncertain.current = uncertainRequest; setUncertainRequest(null); setTestNotice({ id: uncertainRequest.recipientId, accepted: false, message: 'ยืนยันแล้วว่าตรวจแชตและไม่พบข้อความเดิม กดส่งทดสอบอีกครั้งเพื่อยืนยันการส่งใหม่' }); }}>ตรวจแชตแล้ว ไม่พบข้อความเดิม</button></div></div>}
      <p className="recipient-id-help">LINE user ID ของบัญชีที่ผูกกับ channel ดูได้จาก Basic settings ใน LINE Developers Console ผู้รับคนอื่นต้องได้ ID จาก webhook หรือช่องทางที่ LINE รองรับ และต้องมาจาก provider เดียวกับ Messaging API</p>
      <div className="recipient-list-heading"><div><h3>รายชื่อผู้รับ</h3><small>จำกัด 2 คนตามขอบเขตระบบ</small></div><button className="button secondary small" disabled={editing !== undefined || recipients.length >= 2} onClick={() => { setTestNotice(null); setEditing(null); }}><RecipientIcon icon={Plus} size={16} />เพิ่มผู้รับ</button></div>
      {editing !== undefined && <RecipientForm key={editing?.id || 'new'} recipient={editing || null} onCancel={() => setEditing(undefined)} onSaved={data => { onSaved(data); setEditing(undefined); }} />}
      <div className="recipient-settings-list">{recipients.length ? recipients.map(recipient => <article className={`recipient-settings-card ${recipient.active ? '' : 'inactive'}`} key={recipient.id}>
        <span className="avatar"><RecipientIcon icon={UserRound} size={16} /></span><div className="recipient-settings-info"><strong>{recipient.name}</strong><small>{recipient.active ? 'เปิดใช้งาน' : 'ปิดใช้งาน'} · {recipient.lineUserIdConfigured ? 'มี LINE user ID' : 'ยังไม่มี LINE user ID'}</small>
        {testNotice?.id === recipient.id && <span className={`recipient-test-notice ${testNotice.accepted ? 'success' : 'error'}`} role={testNotice.accepted ? 'status' : 'alert'}>{testNotice.accepted && <RecipientIcon icon={CircleCheck} size={14} />}{testNotice.message}</span>}
        </div><div className="recipient-settings-actions"><button className="button secondary small" disabled={editing !== undefined || sending} onClick={() => { setTestNotice(null); setEditing(recipient); }}><RecipientIcon icon={Pencil} size={14} />แก้ไข</button><button className="button secondary small" disabled={!recipient.active || !recipient.lineUserIdConfigured || !lineEnabled || sending || uncertainRequest?.recipientId === recipient.id} title={!lineEnabled ? 'ต้องตั้งค่า Token ก่อน' : !recipient.lineUserIdConfigured ? 'ต้องตั้ง LINE user ID ก่อน' : uncertainRequest?.recipientId === recipient.id ? 'ตรวจแชตก่อนส่งซ้ำ' : undefined} onClick={() => { setTestNotice(null); testRequest.current = null; setConfirmTarget(recipient); }}><RecipientIcon icon={Send} size={14} />{uncertainRequest?.recipientId === recipient.id ? 'ตรวจแชตก่อน' : 'ส่งทดสอบ'}</button></div>
      </article>) : <p className="muted recipient-empty">ยังไม่มีผู้รับ LINE ที่ตั้งค่าไว้</p>}</div>
    </div>
    <div className="dialog-footer"><button className="button secondary" disabled={sending} onClick={onClose}>ปิด</button></div>
    {confirmTarget && <div className="confirm-scrim"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="line-test-title"><h2 id="line-test-title">ส่งข้อความ LINE จริงหรือไม่</h2><p>จะส่งข้อความทดสอบหนึ่งข้อความถึง <strong>{confirmTarget.name}</strong> คนเดียว โดยไม่สร้างงานแจ้งเตือนของเอกสาร</p>{acknowledgedUncertain.current?.recipientId === confirmTarget.id && <p className="muted">คุณยืนยันว่าตรวจแชตแล้วไม่พบข้อความทดสอบครั้งก่อน</p>}<div className="footer-actions"><button className="button secondary" disabled={sending} onClick={() => setConfirmTarget(null)}>ยกเลิก</button><button className="button primary" disabled={sending} onClick={sendTest}>{sending ? 'กำลังส่ง…' : 'ส่งข้อความทดสอบ'}</button></div></section></div>}
  </dialog>;
}
