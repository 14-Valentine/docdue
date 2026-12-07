function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
const DEMO_TODAY = '2027-05-06';
const BRANCHES = ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'];
const STATUS = {
  normal: {
    label: 'ยังไม่ถึงช่วงเตือน',
    short: 'ปกติ',
    tone: 'green'
  },
  soon: {
    label: 'ใกล้หมดอายุ',
    short: 'ใกล้หมดอายุ',
    tone: 'amber'
  },
  expired: {
    label: 'หมดอายุ',
    short: 'หมดอายุ',
    tone: 'red'
  }
};
function formatDate(value) {
  if (!value) return '—';
  return `${value.slice(-2)}/${value.slice(-5, -3)}/${value.slice(0, -6)}`;
}
function daysLeft(endDate, today = DEMO_TODAY) {
  return Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}
function getStatus(record, today = DEMO_TODAY) {
  const remaining = daysLeft(record.endDate, today);
  if (remaining < 0) return 'expired';
  const threshold = record.notify ? Math.max(...record.reminderDays, 0) : 30;
  return remaining <= threshold ? 'soon' : 'normal';
}
function summarize(records, today = DEMO_TODAY) {
  return records.reduce((totals, record) => {
    totals.total += 1;
    totals[getStatus(record, today)] += 1;
    return totals;
  }, {
    total: 0,
    normal: 0,
    soon: 0,
    expired: 0
  });
}
function filterRecords(records, {
  branch = '',
  status = '',
  search = '',
  from = '',
  to = '',
  sort = 'asc',
  today = DEMO_TODAY
} = {}) {
  const query = search.trim().toLocaleLowerCase('th');
  return records.filter(record => (!branch || record.branch === branch) && (!status || getStatus(record, today) === status) && (!query || `${record.companyName || ''} ${record.documentNumber || ''} ${record.name} ${record.detail}`.toLocaleLowerCase('th').includes(query)) && (!from || record.endDate >= from) && (!to || record.endDate <= to)).sort((a, b) => (sort === 'asc' ? 1 : -1) * a.endDate.localeCompare(b.endDate));
}
function isReminderDay(day) {
  return Number.isSafeInteger(day) && day >= 0;
}
function validateRecord(record) {
  if (!record.name.trim() || !record.detail.trim() || !BRANCHES.includes(record.branch)) return 'กรุณากรอกชื่อรายการ รายละเอียด และสาขาให้ครบ';
  for (const value of [record.startDate, record.endDate]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) return 'กรุณาระบุวันที่ให้ถูกต้อง';
  }
  if (record.endDate < record.startDate) return 'วันสิ้นสุดต้องไม่น้อยกว่าวันเริ่มต้น';
  if (!Array.isArray(record.reminderDays) || record.reminderDays.length > 100 || record.reminderDays.some(day => !isReminderDay(day))) return 'รอบแจ้งเตือนต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 9007199254740991 และเลือกได้สูงสุด 100 รอบ';
  if (record.notify && !record.reminderDays.length) return 'กรุณาเลือกรอบแจ้งเตือนอย่างน้อย 1 รอบ';
  if (record.notify && !record.recipientIds.length) return 'กรุณาเลือกผู้รับแจ้งเตือนอย่างน้อย 1 คน';
  return '';
}
const IS_LIVE = globalThis.DOCDUE_MODE === 'live';
const WRITE_ERRORS = {
  DATA_LIMIT: 'พื้นที่บันทึกข้อมูลเต็ม กรุณาติดต่อผู้ดูแล',
  CONFLICT: 'ข้อมูลรายการเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนแก้ไข',
  NOT_FOUND: 'ไม่พบรายการนี้แล้ว กรุณาโหลดข้อมูลล่าสุด',
  VALIDATION_FAILED: 'ข้อมูลไม่ผ่านการตรวจสอบ กรุณาตรวจสอบช่องที่กรอก',
  REQUEST_REUSED: 'คำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว กรุณาโหลดข้อมูลล่าสุด',
  BUSY: 'ระบบกำลังบันทึกข้อมูลอื่น กรุณาลองอีกครั้ง',
  WRITE_FAILED: 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง',
  ACCESS_DENIED: 'บัญชีนี้ไม่มีสิทธิ์บันทึกข้อมูล',
  MAIL_CONFIG_REQUIRED: 'บัญชีเจ้าของชีตยังไม่ได้อนุญาตสิทธิ์ส่งอีเมล',
  MAIL_QUOTA_EXCEEDED: 'โควตาการส่งอีเมลของบัญชีเจ้าของชีตหมดสำหรับวันนี้',
  MAIL_TEST_QUEUE_UNAVAILABLE: 'คิวทดสอบยังไม่พร้อม กรุณาให้เจ้าของชีตตรวจ Trigger',
  MAIL_TEST_ALREADY_QUEUED: 'ผู้รับนี้มีคำขอทดสอบรอส่งอยู่',
  MAIL_TEST_OWNER_REVIEW: 'ให้เจ้าของชีตตรวจผลคำขอก่อนหน้าก่อนส่งทดสอบอีกครั้ง',
  MAIL_TEST_REJECTED: 'ระบบหยุดคำขอก่อนส่งอีเมล กรุณาให้เจ้าของชีตตรวจคิว',
  RECIPIENT_UNAVAILABLE: 'ผู้รับนี้ไม่มีอยู่หรือปิดใช้งานแล้ว',
  RECIPIENT_CHANGED: 'ข้อมูลผู้รับเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่และเลือกผู้รับอีกครั้ง',
  MAIL_RESULT_UNKNOWN: 'ยังยืนยันผลส่งอีเมลทดสอบไม่ได้ กรุณาตรวจกล่องจดหมายก่อนส่งใหม่',
  MAIL_SEND_FAILED: 'ส่งอีเมลทดสอบไม่สำเร็จ กรุณาให้เจ้าของชีตตรวจการตั้งค่า'
};
function callServer(method, payload, {
  run = globalThis.google?.script?.run,
  timeoutMs = 30000
} = {}) {
  if (!run) return Promise.reject(new Error('ไม่พบการเชื่อมต่อ Apps Script'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (handler, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      handler(value);
    };
    const timer = setTimeout(() => {
      const error = new Error('การเชื่อมต่อล่าช้า อาจบันทึกข้อมูลแล้ว ให้ลองส่งคำขอเดิมอีกครั้ง หรือออกจากฟอร์มเพื่อโหลดข้อมูลใหม่');
      error.uncertain = true;
      finish(reject, error);
    }, timeoutMs);
    try {
      run.withSuccessHandler(value => finish(resolve, value)).withFailureHandler(() => {
        const error = new Error('ติดต่อ Apps Script ไม่สำเร็จ อาจบันทึกข้อมูลแล้ว ให้ลองส่งคำขอเดิมอีกครั้ง หรือออกจากฟอร์มเพื่อโหลดข้อมูลใหม่');
        error.uncertain = true;
        finish(reject, error);
      })[method](payload);
    } catch (_) {
      const error = new Error('เริ่มคำขอ Apps Script ไม่สำเร็จ');
      finish(reject, error);
    }
  });
}
function readWriteResponse(response) {
  if (!response?.ok) {
    const code = response?.error?.code || 'WRITE_FAILED';
    const table = response?.error?.table;
    const capacityError = code === 'DATA_LIMIT' && (table === 'Documents' || table === 'AuditLog');
    const error = new Error(capacityError ? `ชีต ${table} เต็ม กรุณาติดต่อผู้ดูแล` : WRITE_ERRORS[code] || WRITE_ERRORS.WRITE_FAILED);
    error.code = code;
    const definitelyUncommitted = new Set(['CONFLICT', 'NOT_FOUND', 'VALIDATION_FAILED', 'REQUEST_REUSED', 'ACCESS_DENIED', 'CONFIG_REQUIRED', 'DEPLOYMENT_INVALID', 'DATA_LIMIT']);
    if (!definitelyUncommitted.has(code) || capacityError && response.error.pending === true) error.uncertain = true;
    throw error;
  }
  const data = response.data;
  if (!data || data.mode !== 'live' || data.readOnly !== false || !Array.isArray(data.records) || !Array.isArray(data.branches) || !Array.isArray(data.recipients) || typeof data.user?.email !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.today)) {
    const error = new Error('ข้อมูลตอบกลับหลังบันทึกไม่ครบ อาจบันทึกข้อมูลแล้ว ให้ลองส่งคำขอเดิมอีกครั้ง หรือโหลดข้อมูลล่าสุด');
    error.code = 'MALFORMED_RESPONSE';
    error.uncertain = true;
    throw error;
  }
  return data;
}
async function saveDocument({
  requestId,
  record
}, options = {}) {
  return readWriteResponse(await callServer('saveDocument', {
    requestId,
    record
  }, options));
}
async function closeDocument({
  requestId,
  id,
  revision
}, options = {}) {
  return readWriteResponse(await callServer('closeDocument', {
    requestId,
    id,
    revision
  }, options));
}
async function renewDocument({
  requestId,
  id,
  revision,
  record
}, options = {}) {
  return readWriteResponse(await callServer('renewDocument', {
    requestId,
    id,
    revision,
    record
  }, options));
}
async function listArchivedDocuments({
  search,
  offset
}, options = {}) {
  const failureMessage = 'โหลดรายการที่ปิดแล้วไม่สำเร็จ กรุณาลองใหม่';
  const response = await callServer('listArchivedDocuments', {
    search,
    offset
  }, options).catch(() => {
    throw new Error(failureMessage);
  });
  if (!response?.ok) {
    const code = response?.error?.code;
    throw new Error(code === 'ACCESS_DENIED' ? 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงรายการที่ปิดแล้ว' : failureMessage);
  }
  const data = response.data;
  const validOffset = data?.nextOffset === null || Number.isSafeInteger(data?.nextOffset) && data.nextOffset === offset + 50;
  if (!validOffset || !Array.isArray(data?.records) || data.records.length > 50 || data.records.some(record => !record || ['id', 'name', 'detail', 'branch'].some(key => typeof record[key] !== 'string' || !record[key]) || typeof record.endDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.endDate))) throw new Error(failureMessage);
  return data;
}
async function getDocumentHistory({
  id
}, {
  run = globalThis.google?.script?.run,
  timeoutMs = 30000
} = {}) {
  let response;
  try {
    response = await callServer('getDocumentHistory', {
      id
    }, {
      run,
      timeoutMs
    });
  } catch (cause) {
    const error = new Error('อ่านประวัติเอกสารไม่สำเร็จ กรุณาลองใหม่');
    if (cause?.code) error.code = cause.code;
    throw error;
  }
  if (!response?.ok) {
    const error = new Error(response?.error?.code === 'ACCESS_DENIED' ? WRITE_ERRORS.ACCESS_DENIED : 'อ่านประวัติเอกสารไม่สำเร็จ กรุณาลองใหม่');
    error.code = response?.error?.code || 'READ_FAILED';
    throw error;
  }
  const data = response.data;
  if (!Array.isArray(data?.records) || !Array.isArray(data?.audit)) throw new Error('ข้อมูลประวัติที่ได้รับไม่ครบถ้วน');
  return data;
}
async function saveRecipient(request, options = {}) {
  return readWriteResponse(await callServer('saveRecipient', request, options));
}
async function sendEmailTest({
  requestId,
  recipientId,
  recipientVersion,
  acknowledgeUncertainRequestId,
  statusOnly
}, options = {}) {
  const request = {
    requestId,
    recipientId,
    recipientVersion,
    ...(acknowledgeUncertainRequestId ? {
      acknowledgeUncertainRequestId
    } : {}),
    ...(statusOnly ? {
      statusOnly: true
    } : {})
  };
  const response = await callServer('sendEmailTest', request, options);
  if (!response?.ok) {
    const code = response?.error?.code || 'MAIL_SEND_FAILED';
    const error = new Error(WRITE_ERRORS[code] || WRITE_ERRORS.MAIL_SEND_FAILED);
    error.code = code;
    if (/^[0-9a-f-]{36}$/i.test(response?.error?.pendingRequestId || '')) error.pendingRequestId = response.error.pendingRequestId;
    const definitelyRejected = new Set(['VALIDATION_FAILED', 'ACCESS_DENIED', 'CONFIG_REQUIRED', 'DEPLOYMENT_INVALID', 'MAIL_CONFIG_REQUIRED', 'MAIL_QUOTA_EXCEEDED', 'RECIPIENT_UNAVAILABLE', 'RECIPIENT_CHANGED', 'MAIL_TEST_QUEUE_UNAVAILABLE', 'MAIL_TEST_ALREADY_QUEUED', 'MAIL_TEST_OWNER_REVIEW', 'MAIL_TEST_REJECTED', 'NOT_FOUND']);
    if (!definitelyRejected.has(code)) error.uncertain = true;
    throw error;
  }
  if (response.data?.accepted !== true && !(response.data?.queued === true && /^[0-9a-f-]{36}$/i.test(response.data.requestId || ''))) {
    const error = new Error('ข้อมูลยืนยันผลส่งอีเมลทดสอบไม่ครบ กรุณาตรวจกล่องจดหมายก่อนส่งใหม่');
    error.code = 'MALFORMED_RESPONSE';
    error.uncertain = true;
    throw error;
  }
  return response.data;
}
async function loadBootstrap({
  mode = IS_LIVE ? 'live' : 'demo',
  run = globalThis.google?.script?.run,
  timeoutMs = 30000
} = {}) {
  if (mode !== 'live' || !run) throw new Error('ต้องเปิดผ่าน URL ของ Apps Script Web App เพื่ออ่านข้อมูลจริง');
  const response = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('การเชื่อมต่อใช้เวลานาน กรุณาลองโหลดข้อมูลอีกครั้ง')), timeoutMs);
    const finish = handler => value => {
      clearTimeout(timer);
      handler(value);
    };
    try {
      run.withSuccessHandler(finish(resolve)).withFailureHandler(finish(() => reject(new Error('ติดต่อ Apps Script ไม่สำเร็จ กรุณาตรวจบัญชีและสิทธิ์แล้วลองอีกครั้ง')))).getBootstrap();
    } catch (_) {
      clearTimeout(timer);
      reject(new Error('เริ่มการเชื่อมต่อ Apps Script ไม่สำเร็จ'));
    }
  });
  if (!response?.ok) {
    const messages = {
      ACCESS_DENIED: 'บัญชีนี้ไม่มีสิทธิ์เข้าถึง กรุณาใช้บัญชี Google ที่ผู้ดูแลอนุญาต',
      CONFIG_REQUIRED: 'ผู้ดูแลต้องตั้งค่าการเชื่อมต่อก่อนใช้งาน',
      DEPLOYMENT_INVALID: 'การตั้งค่า Web App ไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
      SCHEMA_INVALID: 'โครงสร้างตารางไม่ตรงกับระบบ กรุณาติดต่อผู้ดูแล',
      TIMEZONE_INVALID: 'เขตเวลาฐานข้อมูลไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
      DATA_INVALID: 'พบข้อมูลที่ไม่ถูกต้องในตาราง กรุณาติดต่อผู้ดูแล'
    };
    throw new Error(messages[response?.error?.code] || 'อ่านข้อมูล Google Sheets ไม่สำเร็จ กรุณาลองใหม่หรือติดต่อผู้ดูแล');
  }
  const data = response.data;
  if (data?.mode !== 'live' || !Array.isArray(data.records) || !Array.isArray(data.branches) || !Array.isArray(data.recipients) || typeof data.user?.email !== 'string' || typeof data.isOwner !== 'boolean' || !/^\d{4}-\d{2}-\d{2}$/.test(data.today) || typeof data.readOnly !== 'boolean') throw new Error('ข้อมูลตอบกลับไม่ครบถ้วน กรุณาติดต่อผู้ดูแล');
  return data;
}
function RecipientIcon({
  icon: Component,
  ...props
}) {
  return React.createElement(Component, _extends({
    size: 18,
    strokeWidth: 1.8,
    "aria-hidden": "true"
  }, props));
}
function RecipientForm({
  recipient,
  onCancel,
  onSaved
}) {
  const [name, setName] = useState(recipient?.name || '');
  const [active, setActive] = useState(recipient?.active ?? true);
  const [email, setEmail] = useState('');
  const [clearEmail, setClearEmail] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const requestRef = useRef(null);
  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const action = clearEmail ? 'clear' : email.trim() ? 'set' : 'keep';
    if (!requestRef.current) requestRef.current = {
      requestId: crypto.randomUUID(),
      ...(recipient ? {
        id: recipient.id,
        version: recipient.version
      } : {}),
      name,
      active,
      emailAction: action,
      ...(action === 'set' ? {
        email: email.trim()
      } : {})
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
  return React.createElement("form", {
    className: "recipient-editor",
    onSubmit: submit
  }, React.createElement("div", {
    className: "recipient-editor-heading"
  }, React.createElement("div", null, React.createElement("strong", null, recipient ? 'แก้ไขผู้รับ' : 'เพิ่มผู้รับ'), React.createElement("p", null, "\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E23\u0E31\u0E1A\u0E01\u0E32\u0E23\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E02\u0E2D\u0E07\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23")), React.createElement("button", {
    type: "button",
    className: "icon-button",
    "aria-label": "\u0E22\u0E01\u0E40\u0E25\u0E34\u0E01\u0E01\u0E32\u0E23\u0E41\u0E01\u0E49\u0E44\u0E02",
    onClick: onCancel
  }, React.createElement(RecipientIcon, {
    icon: X
  }))), React.createElement("label", {
    className: "field"
  }, "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A", React.createElement("input", {
    autoComplete: "off",
    maxLength: 80,
    required: true,
    value: name,
    disabled: saving || uncertain,
    onChange: event => setName(event.target.value)
  })), React.createElement("label", {
    className: "field"
  }, "\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A", recipient?.emailConfigured && React.createElement("small", null, "\u0E40\u0E27\u0E49\u0E19\u0E27\u0E48\u0E32\u0E07\u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E40\u0E01\u0E47\u0E1A\u0E04\u0E48\u0E32\u0E1B\u0E31\u0E08\u0E08\u0E38\u0E1A\u0E31\u0E19"), React.createElement("input", {
    type: "email",
    autoComplete: "email",
    spellCheck: "false",
    maxLength: 254,
    required: active && (!recipient || !recipient.emailConfigured),
    placeholder: "name@example.com",
    value: email,
    disabled: saving || uncertain || clearEmail,
    onChange: event => setEmail(event.target.value.trim())
  })), React.createElement("label", {
    className: "recipient-active"
  }, React.createElement("input", {
    type: "checkbox",
    checked: active,
    disabled: saving || uncertain,
    onChange: event => setActive(event.target.checked)
  }), "\u0E40\u0E1B\u0E34\u0E14\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A"), recipient?.emailConfigured && React.createElement("label", {
    className: "recipient-active"
  }, React.createElement("input", {
    type: "checkbox",
    checked: clearEmail,
    disabled: active || saving || uncertain,
    onChange: event => setClearEmail(event.target.checked)
  }), "\u0E25\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E35\u0E48\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E44\u0E27\u0E49 ", React.createElement("small", null, "\u0E1B\u0E34\u0E14\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E01\u0E48\u0E2D\u0E19\u0E08\u0E36\u0E07\u0E25\u0E1A\u0E44\u0E14\u0E49")), error && React.createElement("div", {
    role: "alert",
    className: "form-error"
  }, React.createElement(RecipientIcon, {
    icon: TriangleAlert
  }), error), React.createElement("div", {
    className: "footer-actions"
  }, React.createElement("button", {
    type: "button",
    className: "button secondary",
    disabled: saving,
    onClick: onCancel
  }, "\u0E22\u0E01\u0E40\u0E25\u0E34\u0E01"), React.createElement("button", {
    type: "submit",
    className: "button primary",
    disabled: saving
  }, saving ? 'กำลังบันทึก…' : uncertain ? 'ลองคำขอเดิมอีกครั้ง' : 'บันทึกผู้รับ')));
}
function RecipientsDialog({
  open = false,
  recipients = [],
  isOwner = false,
  onClose,
  onSaved
}) {
  const dialog = useRef(null);
  const [editing, setEditing] = useState(undefined);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [sending, setSending] = useState(false);
  const [testNotice, setTestNotice] = useState(null);
  const [uncertainRequest, setUncertainRequest] = useState(null);
  const testRequest = useRef(null);
  const acknowledgedUncertain = useRef(null);
  const [queuedRequests, setQueuedRequests] = useState({});
  useEffect(() => {
    const node = dialog.current;
    if (open && !node.open) node.showModal();else if (!open && node.open) node.close();
    return () => {
      if (node.open) node.close();
    };
  }, [open]);
  async function sendTest(target = confirmTarget, statusOnly = false) {
    if (!target || sending) return;
    if (!statusOnly && (!testRequest.current || testRequest.current.recipientId !== confirmTarget.id)) {
      const acknowledgement = acknowledgedUncertain.current?.recipientId === confirmTarget.id ? acknowledgedUncertain.current.requestId : '';
      testRequest.current = {
        requestId: crypto.randomUUID(),
        recipientId: confirmTarget.id,
        recipientVersion: confirmTarget.version,
        ...(acknowledgement ? {
          acknowledgeUncertainRequestId: acknowledgement
        } : {})
      };
    }
    setSending(true);
    setTestNotice(null);
    const request = statusOnly ? queuedRequests[target.id] : testRequest.current;
    try {
      const result = await sendEmailTest({
        ...request,
        statusOnly
      });
      setQueuedRequests(current => ({
        ...current,
        [target.id]: result.queued ? {
          ...request,
          requestId: result.requestId
        } : null
      }));
      setTestNotice({
        id: target.id,
        accepted: !result.queued,
        waiting: result.queued,
        message: result.queued ? 'รอส่งจากบัญชีเจ้าของชีต ตรวจสถานะได้หลัง Trigger ทำงาน' : 'ระบบรับคำขอส่งอีเมลทดสอบแล้ว โปรดตรวจกล่องจดหมายของผู้รับ'
      });
      testRequest.current = null;
      acknowledgedUncertain.current = null;
    } catch (cause) {
      setTestNotice({
        id: target.id,
        accepted: false,
        message: cause.message
      });
      if (statusOnly && cause.uncertain && cause.code !== 'MAIL_RESULT_UNKNOWN') return;
      setQueuedRequests(current => ({
        ...current,
        [target.id]: null
      }));
      if (cause.uncertain) {
        const pendingRequestId = cause.pendingRequestId || request?.requestId;
        setUncertainRequest(pendingRequestId ? {
          recipientId: target.id,
          requestId: pendingRequestId
        } : null);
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
  return React.createElement("dialog", {
    ref: dialog,
    className: "record-dialog recipient-dialog",
    "aria-labelledby": "recipient-dialog-title",
    onCancel: event => {
      if (sending) {
        event.preventDefault();
        return;
      }
      onClose();
    }
  }, React.createElement("div", {
    className: "dialog-header"
  }, React.createElement("div", null, React.createElement("span", {
    className: "eyebrow"
  }, "EMAIL RECIPIENTS"), React.createElement("h2", {
    id: "recipient-dialog-title"
  }, "\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E41\u0E25\u0E30\u0E01\u0E32\u0E23\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25"), React.createElement("p", null, "\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E08\u0E30\u0E44\u0E21\u0E48\u0E41\u0E2A\u0E14\u0E07\u0E01\u0E25\u0E31\u0E1A\u0E43\u0E19\u0E2B\u0E19\u0E49\u0E32\u0E08\u0E2D")), React.createElement("button", {
    className: "icon-button",
    "aria-label": "\u0E1B\u0E34\u0E14\u0E2B\u0E19\u0E49\u0E32\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25",
    disabled: sending,
    onClick: onClose
  }, React.createElement(RecipientIcon, {
    icon: X
  }))), React.createElement("div", {
    className: "dialog-body"
  }, React.createElement("div", {
    className: "notice"
  }, React.createElement(RecipientIcon, {
    icon: Mail
  }), React.createElement("div", null, React.createElement("strong", null, "\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E08\u0E32\u0E01\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E0A\u0E35\u0E15\u0E40\u0E2A\u0E21\u0E2D"), React.createElement("p", null, "\u0E17\u0E31\u0E49\u0E07\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E41\u0E25\u0E30 Editor \u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E41\u0E25\u0E30\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E44\u0E14\u0E49 \u0E2A\u0E48\u0E27\u0E19\u0E01\u0E32\u0E23\u0E2A\u0E48\u0E07\u0E15\u0E32\u0E21\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E08\u0E30\u0E17\u0E33\u0E42\u0E14\u0E22 Trigger \u0E17\u0E35\u0E48\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E0A\u0E35\u0E15\u0E15\u0E34\u0E14\u0E15\u0E31\u0E49\u0E07\u0E44\u0E27\u0E49"))), uncertainRequest && React.createElement("div", {
    className: "notice warning recipient-uncertain",
    role: "alert"
  }, React.createElement(RecipientIcon, {
    icon: TriangleAlert
  }), React.createElement("div", null, React.createElement("strong", null, "\u0E15\u0E23\u0E27\u0E08\u0E01\u0E25\u0E48\u0E2D\u0E07\u0E08\u0E14\u0E2B\u0E21\u0E32\u0E22\u0E01\u0E48\u0E2D\u0E19\u0E2A\u0E48\u0E07\u0E0B\u0E49\u0E33"), React.createElement("p", null, uncertainRecipient?.name || 'ผู้รับนี้', " \u0E2D\u0E32\u0E08\u0E44\u0E14\u0E49\u0E23\u0E31\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E41\u0E25\u0E49\u0E27 \u0E01\u0E23\u0E38\u0E13\u0E32\u0E15\u0E23\u0E27\u0E08\u0E01\u0E25\u0E48\u0E2D\u0E07\u0E08\u0E14\u0E2B\u0E21\u0E32\u0E22\u0E02\u0E2D\u0E07\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E01\u0E48\u0E2D\u0E19"), React.createElement("button", {
    type: "button",
    className: "button secondary small",
    disabled: sending,
    onClick: () => {
      acknowledgedUncertain.current = uncertainRequest;
      setUncertainRequest(null);
      setTestNotice({
        id: uncertainRequest.recipientId,
        accepted: false,
        message: 'ยืนยันแล้วว่าตรวจกล่องจดหมายและไม่พบอีเมลเดิม กดส่งทดสอบอีกครั้งเพื่อยืนยันการส่งใหม่'
      });
    }
  }, "\u0E15\u0E23\u0E27\u0E08\u0E41\u0E25\u0E49\u0E27 \u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E40\u0E14\u0E34\u0E21"))), React.createElement("p", {
    className: "recipient-id-help"
  }, "\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E44\u0E14\u0E49\u0E15\u0E32\u0E21\u0E15\u0E49\u0E2D\u0E07\u0E01\u0E32\u0E23 \u0E42\u0E14\u0E22\u0E41\u0E15\u0E48\u0E25\u0E30\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E43\u0E0A\u0E49\u0E44\u0E14\u0E49\u0E01\u0E31\u0E1A\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E2B\u0E19\u0E36\u0E48\u0E07\u0E23\u0E32\u0E22 \u0E40\u0E1E\u0E37\u0E48\u0E2D\u0E1B\u0E49\u0E2D\u0E07\u0E01\u0E31\u0E19\u0E01\u0E32\u0E23\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E0B\u0E49\u0E33 \u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E41\u0E25\u0E30\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E15\u0E32\u0E21\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E08\u0E30\u0E2D\u0E2D\u0E01\u0E08\u0E32\u0E01\u0E1A\u0E31\u0E0D\u0E0A\u0E35 Google \u0E02\u0E2D\u0E07\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E0A\u0E35\u0E15"), !isOwner && React.createElement("p", {
    className: "recipient-id-help"
  }, "\u0E04\u0E33\u0E02\u0E2D\u0E2A\u0E48\u0E07\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E08\u0E30\u0E40\u0E02\u0E49\u0E32\u0E04\u0E34\u0E27\u0E43\u0E2B\u0E49\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E0A\u0E35\u0E15\u0E2A\u0E48\u0E07 \u0E40\u0E21\u0E37\u0E48\u0E2D\u0E2A\u0E48\u0E07\u0E04\u0E33\u0E02\u0E2D\u0E41\u0E25\u0E49\u0E27 \u0E43\u0E2B\u0E49\u0E01\u0E14\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E17\u0E35\u0E48\u0E23\u0E32\u0E22\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A"), React.createElement("div", {
    className: "recipient-list-heading"
  }, React.createElement("div", null, React.createElement("h3", null, "\u0E23\u0E32\u0E22\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A"), React.createElement("small", null, "\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E44\u0E14\u0E49\u0E43\u0E19\u0E41\u0E15\u0E48\u0E25\u0E30\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23")), React.createElement("button", {
    className: "button secondary small",
    disabled: editing !== undefined,
    onClick: () => {
      setTestNotice(null);
      setEditing(null);
    }
  }, React.createElement(RecipientIcon, {
    icon: Plus,
    size: 16
  }), "\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A")), editing !== undefined && React.createElement(RecipientForm, {
    key: editing?.id || 'new',
    recipient: editing || null,
    onCancel: () => setEditing(undefined),
    onSaved: data => {
      onSaved(data);
      setEditing(undefined);
    }
  }), React.createElement("div", {
    className: "recipient-settings-list"
  }, recipients.length ? recipients.map(recipient => React.createElement("article", {
    className: `recipient-settings-card ${recipient.active ? '' : 'inactive'}`,
    key: recipient.id
  }, React.createElement("span", {
    className: "avatar"
  }, React.createElement(RecipientIcon, {
    icon: UserRound,
    size: 16
  })), React.createElement("div", {
    className: "recipient-settings-info"
  }, React.createElement("strong", null, recipient.name), React.createElement("small", null, recipient.active ? 'เปิดใช้งาน' : 'ปิดใช้งาน', " \xB7 ", recipient.emailConfigured ? 'ตั้งค่าอีเมลแล้ว' : 'ยังไม่มีอีเมล'), testNotice?.id === recipient.id && React.createElement("span", {
    className: `recipient-test-notice ${testNotice.accepted ? 'success' : testNotice.waiting ? '' : 'error'}`,
    role: testNotice.accepted || testNotice.waiting ? 'status' : 'alert'
  }, testNotice.accepted && React.createElement(RecipientIcon, {
    icon: CircleCheck,
    size: 14
  }), testNotice.message)), React.createElement("div", {
    className: "recipient-settings-actions"
  }, React.createElement("button", {
    className: "button secondary small",
    disabled: editing !== undefined || sending,
    onClick: () => {
      setTestNotice(null);
      setEditing(recipient);
    }
  }, React.createElement(RecipientIcon, {
    icon: Pencil,
    size: 14
  }), "\u0E41\u0E01\u0E49\u0E44\u0E02"), queuedRequests[recipient.id] ? React.createElement("button", {
    className: "button secondary small",
    disabled: sending,
    onClick: () => sendTest(recipient, true)
  }, "\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E16\u0E32\u0E19\u0E30") : React.createElement("button", {
    className: "button secondary small",
    disabled: !recipient.active || !recipient.emailConfigured || sending || uncertainRequest?.recipientId === recipient.id,
    title: !recipient.emailConfigured ? 'ต้องตั้งค่าอีเมลก่อน' : uncertainRequest?.recipientId === recipient.id ? 'ตรวจกล่องจดหมายก่อนส่งซ้ำ' : undefined,
    onClick: () => {
      setTestNotice(null);
      testRequest.current = null;
      setConfirmTarget(recipient);
    }
  }, React.createElement(RecipientIcon, {
    icon: Send,
    size: 14
  }), uncertainRequest?.recipientId === recipient.id ? 'ตรวจก่อน' : 'ส่งทดสอบ')))) : React.createElement("p", {
    className: "muted recipient-empty"
  }, "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E21\u0E35\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E35\u0E48\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E44\u0E27\u0E49"))), React.createElement("div", {
    className: "dialog-footer"
  }, React.createElement("button", {
    className: "button secondary",
    disabled: sending,
    onClick: onClose
  }, "\u0E1B\u0E34\u0E14")), confirmTarget && React.createElement("div", {
    className: "confirm-scrim"
  }, React.createElement("section", {
    className: "confirm-dialog",
    role: "alertdialog",
    "aria-modal": "true",
    "aria-labelledby": "email-test-title"
  }, React.createElement("h2", {
    id: "email-test-title"
  }, "\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E08\u0E23\u0E34\u0E07\u0E2B\u0E23\u0E37\u0E2D\u0E44\u0E21\u0E48"), React.createElement("p", null, "\u0E08\u0E30\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E2B\u0E19\u0E36\u0E48\u0E07\u0E09\u0E1A\u0E31\u0E1A\u0E08\u0E32\u0E01\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E0A\u0E35\u0E15\u0E16\u0E36\u0E07 ", React.createElement("strong", null, confirmTarget.name), " \u0E04\u0E19\u0E40\u0E14\u0E35\u0E22\u0E27 \u0E42\u0E14\u0E22\u0E44\u0E21\u0E48\u0E2A\u0E23\u0E49\u0E32\u0E07\u0E07\u0E32\u0E19\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E02\u0E2D\u0E07\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23"), acknowledgedUncertain.current?.recipientId === confirmTarget.id && React.createElement("p", {
    className: "muted"
  }, "\u0E04\u0E38\u0E13\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E27\u0E48\u0E32\u0E15\u0E23\u0E27\u0E08\u0E01\u0E25\u0E48\u0E2D\u0E07\u0E08\u0E14\u0E2B\u0E21\u0E32\u0E22\u0E41\u0E25\u0E49\u0E27\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E14\u0E2A\u0E2D\u0E1A\u0E04\u0E23\u0E31\u0E49\u0E07\u0E01\u0E48\u0E2D\u0E19"), React.createElement("div", {
    className: "footer-actions"
  }, React.createElement("button", {
    className: "button secondary",
    disabled: sending,
    onClick: () => setConfirmTarget(null)
  }, "\u0E22\u0E01\u0E40\u0E25\u0E34\u0E01"), React.createElement("button", {
    className: "button primary",
    disabled: sending,
    onClick: () => sendTest()
  }, sending ? 'กำลังส่ง…' : 'ส่งอีเมลทดสอบ')))));
}
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LayoutDashboard, Files, Bell, Building2, Plus, ArrowUpRight, ArrowRight, ChevronDown, Search, SlidersHorizontal, CalendarDays, Clock3, ShieldCheck, TriangleAlert, CircleCheck, X, Pencil, RotateCcw, Check, Info, FlaskConical, FileText, Users, Menu, ChevronRight, CircleHelp, Inbox, Send, Mail, UserRound } from 'lucide-react';
const DataContext = createContext(null);
function Icon({
  icon: Component,
  ...props
}) {
  return React.createElement(Component, _extends({
    size: 20,
    strokeWidth: 1.8,
    "aria-hidden": "true"
  }, props));
}
function StatusBadge({
  record
}) {
  const {
    today
  } = useContext(DataContext);
  const status = STATUS[getStatus(record, today)];
  return React.createElement("span", {
    className: `badge ${status.tone}`
  }, React.createElement("span", {
    className: "status-dot"
  }), status.label);
}
function Remaining({
  record
}) {
  const {
    today
  } = useContext(DataContext);
  const days = daysLeft(record.endDate, today);
  return React.createElement("span", {
    className: `remaining ${STATUS[getStatus(record, today)].tone}`
  }, days < 0 ? `เกิน ${Math.abs(days)} วัน` : days === 0 ? 'ครบกำหนดวันนี้' : `เหลือ ${days} วัน`);
}
function RecordForm({
  record,
  renewing = false,
  onClose,
  onSave,
  onReload
}) {
  const {
    branches: BRANCHES,
    recipients: RECIPIENTS,
    recipientSettings = []
  } = useContext(DataContext);
  const dialog = useRef(null);
  const errorRef = useRef(null);
  const submitPending = useRef(false);
  const [draft, setDraft] = useState(record ? {
    ...record,
    companyName: record.companyName || '',
    documentNumber: record.documentNumber || '',
    startDate: renewing ? '' : record.startDate,
    endDate: renewing ? '' : record.endDate,
    reminderDays: [...(record.reminderDays || [])],
    recipientIds: [...(record.recipientIds || [])]
  } : {
    companyName: '',
    documentNumber: '',
    name: '',
    detail: '',
    branch: BRANCHES[0],
    startDate: '',
    endDate: '',
    notify: IS_LIVE ? false : true,
    reminderDays: [30, 7],
    recipientIds: IS_LIVE ? [] : ['a']
  });
  const [extraDay, setExtraDay] = useState('');
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [retryRequest, setRetryRequest] = useState(null);
  const [closeConfirm, setCloseConfirm] = useState(false);
  const [renewConfirm, setRenewConfirm] = useState(false);
  const recipientOptions = [...RECIPIENTS, ...recipientSettings.filter(person => (!person.active || !person.emailConfigured) && draft.recipientIds.includes(person.id))];
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => {
      node.close();
    };
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  const update = (key, value) => {
    if (saving || uncertain) return;
    setDraft(current => ({
      ...current,
      [key]: value
    }));
    setError('');
    setErrorCode('');
    setRetryRequest(null);
  };
  const toggle = (key, value) => update(key, draft[key].includes(value) ? draft[key].filter(item => item !== value) : [...draft[key], value]);
  function addDay() {
    if (saving || uncertain) return;
    const day = Number(extraDay);
    if (!/^\d+$/.test(extraDay) || !isReminderDay(day)) {
      setError('กรุณาระบุจำนวนวันเป็นจำนวนเต็มตั้งแต่ 0 ถึง 9007199254740991');
      return;
    }
    update('reminderDays', [...new Set([...draft.reminderDays, day])].sort((a, b) => b - a));
    setExtraDay('');
  }
  function submit(event) {
    event.preventDefault();
    if (saving || submitPending.current) return;
    const message = extraDay !== '' ? 'กดเพิ่มจำนวนวันที่กรอกไว้ หรือล้างช่องก่อนบันทึก' : validateRecord(draft);
    if (message) {
      setError(message);
      return;
    }
    const normalized = {
      ...draft,
      companyName: draft.companyName.trim(),
      documentNumber: draft.documentNumber.trim(),
      name: draft.name.trim(),
      detail: draft.detail.trim(),
      reminderDays: [...new Set(draft.reminderDays)].sort((a, b) => b - a)
    };
    const request = retryRequest || (renewing ? {
      requestId: crypto.randomUUID(),
      id: record.id,
      revision: record.revision,
      record: Object.fromEntries(['companyName', 'documentNumber', 'name', 'detail', 'branch', 'startDate', 'endDate', 'notify', 'reminderDays', 'recipientIds'].map(key => [key, normalized[key]]))
    } : {
      requestId: crypto.randomUUID(),
      record: Object.fromEntries(['id', 'revision', 'companyName', 'documentNumber', 'name', 'detail', 'branch', 'startDate', 'endDate', 'notify', 'reminderDays', 'recipientIds'].filter(key => normalized[key] !== undefined).map(key => [key, normalized[key]]))
    });
    if (renewing && !renewConfirm) {
      setRenewConfirm(true);
      return;
    }
    submitPending.current = true;
    setRetryRequest(request);
    setSaving(true);
    setError('');
    Promise.resolve(onSave(normalized, request, renewing)).then(() => {
      setRetryRequest(null);
    }).catch(saveError => {
      setError(saveError.message);
      setErrorCode(saveError.code || '');
      setUncertain(Boolean(saveError.uncertain));
    }).finally(() => {
      submitPending.current = false;
      setSaving(false);
    });
  }
  return React.createElement("dialog", {
    ref: dialog,
    className: "record-dialog",
    "aria-labelledby": "form-title",
    onCancel: event => {
      event.preventDefault();
      if (!saving) setCloseConfirm(true);
    },
    onClick: event => {
      if (event.target === event.currentTarget && !saving) setCloseConfirm(true);
    }
  }, React.createElement("form", {
    onSubmit: submit
  }, React.createElement("div", {
    className: "dialog-header"
  }, React.createElement("div", null, React.createElement("span", {
    className: "eyebrow"
  }, "DOCUMENT DETAILS"), React.createElement("h2", {
    id: "form-title"
  }, renewing ? 'ต่ออายุเอกสาร' : record ? 'แก้ไขรายการ' : 'เพิ่มรายการใหม่'), React.createElement("p", null, renewing ? 'ตรวจสอบข้อมูลเดิม แล้วระบุวันเริ่มต้นและวันสิ้นสุดรอบใหม่' : 'เก็บวันสำคัญให้ครบ แล้วให้เราช่วยติดตาม')), React.createElement("button", {
    type: "button",
    className: "icon-button",
    "aria-label": "\u0E1B\u0E34\u0E14\u0E1F\u0E2D\u0E23\u0E4C\u0E21",
    disabled: saving,
    onClick: () => setCloseConfirm(true)
  }, React.createElement(Icon, {
    icon: X
  }))), React.createElement("div", {
    className: "dialog-body"
  }, React.createElement("div", {
    className: "notice compact"
  }, React.createElement(Icon, {
    icon: IS_LIVE ? ShieldCheck : FlaskConical
  }), React.createElement("span", null, IS_LIVE ? 'บันทึกลง Google Sheets เมื่อกดยืนยัน' : 'ทดลองบันทึกได้ ข้อมูลอยู่เฉพาะหน้านี้และจะรีเซ็ตเมื่อโหลดใหม่')), React.createElement("div", {
    className: "form-section-title"
  }, React.createElement("span", null, "01"), React.createElement("h3", null, "\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23")), React.createElement("label", {
    className: "field"
  }, "\u0E0A\u0E37\u0E48\u0E2D\u0E1A\u0E23\u0E34\u0E29\u0E31\u0E17", React.createElement("input", {
    disabled: saving || uncertain,
    maxLength: 200,
    placeholder: "\u0E40\u0E0A\u0E48\u0E19 \u0E1A\u0E23\u0E34\u0E29\u0E31\u0E17\u0E15\u0E31\u0E27\u0E2D\u0E22\u0E48\u0E32\u0E07 \u0E08\u0E33\u0E01\u0E31\u0E14",
    value: draft.companyName,
    onChange: e => update('companyName', e.target.value)
  })), React.createElement("label", {
    className: "field"
  }, "\u0E40\u0E25\u0E02\u0E17\u0E35\u0E48\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23", React.createElement("input", {
    disabled: saving || uncertain,
    maxLength: 150,
    placeholder: "\u0E40\u0E0A\u0E48\u0E19 DOC-001",
    value: draft.documentNumber,
    onChange: e => update('documentNumber', e.target.value)
  })), React.createElement("label", {
    className: "field"
  }, "\u0E0A\u0E37\u0E48\u0E2D\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 ", React.createElement("span", {
    "aria-hidden": "true"
  }, "*"), React.createElement("input", {
    disabled: saving || uncertain,
    autoFocus: true,
    required: true,
    maxLength: 150,
    placeholder: "\u0E40\u0E0A\u0E48\u0E19 \u0E1E.\u0E23.\u0E1A.",
    value: draft.name,
    onChange: e => update('name', e.target.value)
  })), React.createElement("label", {
    className: "field"
  }, "\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23 ", React.createElement("span", {
    "aria-hidden": "true"
  }, "*"), React.createElement("textarea", {
    disabled: saving || uncertain,
    required: true,
    maxLength: 500,
    rows: 2,
    placeholder: "\u0E40\u0E0A\u0E48\u0E19 \u0E15\u0E48\u0E2D \u0E1E.\u0E23.\u0E1A. \u0E23\u0E16\u0E22\u0E19\u0E15\u0E4C",
    value: draft.detail,
    onChange: e => update('detail', e.target.value)
  })), React.createElement("label", {
    className: "field"
  }, "\u0E2A\u0E32\u0E02\u0E32 ", React.createElement("span", {
    "aria-hidden": "true"
  }, "*"), React.createElement("select", {
    disabled: saving || uncertain,
    required: true,
    value: draft.branch,
    onChange: e => update('branch', e.target.value)
  }, BRANCHES.map(branch => React.createElement("option", {
    key: branch
  }, branch)))), React.createElement("div", {
    className: "form-grid"
  }, React.createElement("label", {
    className: "field"
  }, "\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E40\u0E23\u0E34\u0E48\u0E21\u0E15\u0E49\u0E19 ", React.createElement("span", {
    "aria-hidden": "true"
  }, "*"), React.createElement("input", {
    disabled: saving || uncertain,
    type: "date",
    required: true,
    value: draft.startDate,
    onChange: e => update('startDate', e.target.value)
  }), React.createElement("small", null, draft.startDate ? `${formatDate(draft.startDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.')), React.createElement("label", {
    className: "field"
  }, "\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14 ", React.createElement("span", {
    "aria-hidden": "true"
  }, "*"), React.createElement("input", {
    disabled: saving || uncertain,
    type: "date",
    required: true,
    value: draft.endDate,
    onChange: e => update('endDate', e.target.value)
  }), React.createElement("small", null, draft.endDate ? `${formatDate(draft.endDate)} • วัน/เดือน/ปี ค.ศ.` : 'เลือกจากปฏิทิน • ปี ค.ศ.'))), React.createElement("div", {
    className: "form-section-title"
  }, React.createElement("span", null, "02"), React.createElement("h3", null, "\u0E15\u0E31\u0E49\u0E07\u0E04\u0E48\u0E32\u0E01\u0E32\u0E23\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19")), React.createElement("div", {
    className: "notification-toggle"
  }, React.createElement("div", {
    className: "toggle-description"
  }, React.createElement("span", {
    className: "email-mark"
  }, "@"), React.createElement("div", null, React.createElement("strong", null, "\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E17\u0E32\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25"), React.createElement("p", null, IS_LIVE && RECIPIENTS.length === 0 ? 'ยังไม่มีผู้รับที่เปิดใช้งาน' : 'ส่งถึงผู้รับรายบุคคลก่อนวันสิ้นสุด'))), React.createElement("button", {
    type: "button",
    role: "switch",
    "aria-checked": draft.notify,
    "aria-label": "\u0E40\u0E1B\u0E34\u0E14\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E17\u0E32\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25",
    disabled: saving || uncertain || IS_LIVE && RECIPIENTS.length === 0 && !draft.notify,
    className: `switch ${draft.notify ? 'on' : ''}`,
    onClick: () => update('notify', !draft.notify)
  }, React.createElement("span", null))), draft.notify && recipientOptions.length ? React.createElement(React.Fragment, null, React.createElement("fieldset", {
    className: "reminder-fieldset"
  }, React.createElement("legend", null, "\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E25\u0E48\u0E27\u0E07\u0E2B\u0E19\u0E49\u0E32 ", React.createElement("small", null, "\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E44\u0E14\u0E49\u0E2B\u0E25\u0E32\u0E22\u0E23\u0E2D\u0E1A")), React.createElement("div", {
    className: "day-options"
  }, [...new Set([30, 15, 7, 1, 0, ...draft.reminderDays])].sort((a, b) => b - a).map(day => React.createElement("button", {
    disabled: saving || uncertain,
    type: "button",
    key: day,
    "aria-pressed": draft.reminderDays.includes(day),
    className: `day-chip ${draft.reminderDays.includes(day) ? 'selected' : ''}`,
    onClick: () => toggle('reminderDays', day)
  }, draft.reminderDays.includes(day) && React.createElement(Icon, {
    icon: Check,
    size: 14
  }), day === 0 ? 'วันครบกำหนด' : `${day} วัน`))), React.createElement("div", {
    className: "custom-day"
  }, React.createElement("input", {
    disabled: saving || uncertain,
    "aria-label": "\u0E08\u0E33\u0E19\u0E27\u0E19\u0E27\u0E31\u0E19\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E40\u0E2D\u0E07",
    type: "number",
    min: "0",
    step: "1",
    placeholder: "\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E08\u0E33\u0E19\u0E27\u0E19\u0E27\u0E31\u0E19\u0E40\u0E2D\u0E07",
    value: extraDay,
    onChange: e => {
      if (!saving && !uncertain) {
        setExtraDay(e.target.value);
        setError('');
      }
    }
  }), React.createElement("button", {
    disabled: saving || uncertain,
    type: "button",
    className: "button secondary small",
    onClick: addDay
  }, React.createElement(Icon, {
    icon: Plus,
    size: 16
  }), "\u0E40\u0E1E\u0E34\u0E48\u0E21"))), React.createElement("div", {
    className: "message-preview"
  }, React.createElement(Icon, {
    icon: Bell,
    size: 18
  }), React.createElement("p", null, draft.reminderDays.length ? React.createElement(React.Fragment, null, "\u0E08\u0E30\u0E40\u0E15\u0E37\u0E2D\u0E19 ", draft.reminderDays.slice().sort((a, b) => b - a).map(day => day === 0 ? 'วันครบกำหนด' : `ก่อน ${day} วัน`).join(' และ '), draft.endDate && ` • สิ้นสุด ${formatDate(draft.endDate)}`) : 'เลือกรอบแจ้งเตือนอย่างน้อย 1 รอบ', React.createElement("small", null, IS_LIVE ? 'ระบบจะตรวจรอบแจ้งเตือนตามเวลาที่ตั้งไว้และส่งจากบัญชีเจ้าของชีต' : 'ต้นแบบนี้ยังไม่ส่งอีเมลจริง')))) : draft.notify ? React.createElement("p", {
    className: "muted toggle-hint"
  }, "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E21\u0E35\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E17\u0E35\u0E48\u0E40\u0E1B\u0E34\u0E14\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19") : React.createElement("p", {
    className: "muted toggle-hint"
  }, "\u0E1B\u0E34\u0E14\u0E01\u0E32\u0E23\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E2A\u0E33\u0E2B\u0E23\u0E31\u0E1A\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E19\u0E35\u0E49 \u0E2A\u0E16\u0E32\u0E19\u0E30\u0E1A\u0E19 Dashboard \u0E22\u0E31\u0E07\u0E04\u0E33\u0E19\u0E27\u0E13\u0E08\u0E32\u0E01\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14"), (draft.notify || draft.recipientIds.length > 0) && recipientOptions.length > 0 && React.createElement(React.Fragment, null, React.createElement("fieldset", {
    className: "recipient-fieldset"
  }, React.createElement("legend", null, "\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19 ", React.createElement("small", null, IS_LIVE ? 'ผู้รับที่ตั้งค่าไว้' : 'รายชื่อจำลอง')), React.createElement("div", {
    className: "recipient-options"
  }, recipientOptions.map((person, index) => React.createElement("label", {
    className: `recipient-option ${draft.recipientIds.includes(person.id) ? 'selected' : ''}`,
    key: person.id
  }, React.createElement("input", {
    disabled: saving || uncertain || (person.active === false || IS_LIVE && !person.emailConfigured) && !draft.recipientIds.includes(person.id),
    type: "checkbox",
    checked: draft.recipientIds.includes(person.id),
    onChange: () => toggle('recipientIds', person.id)
  }), React.createElement("span", {
    className: `avatar person-${index}`
  }, person.name.slice(0, 1)), React.createElement("span", null, person.name, React.createElement("small", null, person.active === false ? 'ปิดใช้งาน • ยกเลิกการเลือกได้' : IS_LIVE && !person.emailConfigured ? 'ต้องตั้งค่าอีเมลก่อน' : 'ผู้รับอีเมล')))))))), React.createElement("div", {
    className: "dialog-footer record-footer"
  }, error && React.createElement("div", {
    ref: errorRef,
    tabIndex: -1,
    role: "alert",
    className: "form-error"
  }, React.createElement(Icon, {
    icon: TriangleAlert,
    size: 18
  }), error, ['CONFLICT', 'NOT_FOUND'].includes(errorCode) && React.createElement("button", {
    type: "button",
    className: "text-button",
    onClick: onReload
  }, "\u0E42\u0E2B\u0E25\u0E14\u0E25\u0E48\u0E32\u0E2A\u0E38\u0E14\u0E41\u0E25\u0E30\u0E17\u0E34\u0E49\u0E07\u0E09\u0E1A\u0E31\u0E1A\u0E23\u0E48\u0E32\u0E07")), React.createElement("div", {
    className: "footer-actions"
  }, React.createElement("button", {
    type: "button",
    className: "button secondary",
    disabled: saving,
    onClick: () => setCloseConfirm(true)
  }, "\u0E22\u0E01\u0E40\u0E25\u0E34\u0E01"), React.createElement("button", {
    type: "submit",
    disabled: saving,
    className: "button primary"
  }, React.createElement(Icon, {
    icon: Check,
    size: 18
  }), saving ? 'กำลังบันทึก…' : uncertain ? 'ลองส่งคำขอเดิมอีกครั้ง' : IS_LIVE ? 'บันทึก' : 'บันทึกตัวอย่าง')))), renewConfirm && React.createElement("div", {
    className: "confirm-scrim"
  }, React.createElement("section", {
    className: "confirm-dialog",
    role: "alertdialog",
    "aria-modal": "true",
    "aria-labelledby": "renew-confirm-title"
  }, React.createElement("h2", {
    id: "renew-confirm-title"
  }, "\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E01\u0E32\u0E23\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38"), React.createElement("p", null, "\u0E23\u0E30\u0E1A\u0E1A\u0E08\u0E30\u0E1B\u0E34\u0E14\u0E23\u0E2D\u0E1A\u0E40\u0E14\u0E34\u0E21\u0E02\u0E2D\u0E07 \u201C", record.name, "\u201D \u0E41\u0E25\u0E30\u0E2A\u0E23\u0E49\u0E32\u0E07\u0E23\u0E2D\u0E1A\u0E43\u0E2B\u0E21\u0E48\u0E15\u0E32\u0E21\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E17\u0E35\u0E48\u0E23\u0E30\u0E1A\u0E38 \u0E15\u0E49\u0E2D\u0E07\u0E01\u0E32\u0E23\u0E14\u0E33\u0E40\u0E19\u0E34\u0E19\u0E01\u0E32\u0E23\u0E15\u0E48\u0E2D\u0E2B\u0E23\u0E37\u0E2D\u0E44\u0E21\u0E48"), React.createElement("div", {
    className: "footer-actions"
  }, React.createElement("button", {
    type: "button",
    className: "button secondary",
    disabled: saving,
    onClick: () => setRenewConfirm(false)
  }, "\u0E01\u0E25\u0E31\u0E1A\u0E44\u0E1B\u0E15\u0E23\u0E27\u0E08\u0E2A\u0E2D\u0E1A"), React.createElement("button", {
    type: "button",
    className: "button primary",
    disabled: saving,
    onClick: () => {
      setRenewConfirm(false);
      submit({
        preventDefault() {}
      });
    }
  }, "\u0E22\u0E37\u0E19\u0E22\u0E31\u0E19\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38")))), closeConfirm && React.createElement("div", {
    className: "confirm-scrim"
  }, React.createElement("section", {
    className: "confirm-dialog",
    role: "alertdialog",
    "aria-modal": "true",
    "aria-labelledby": "close-title"
  }, React.createElement("h2", {
    id: "close-title"
  }, "\u0E2D\u0E2D\u0E01\u0E08\u0E32\u0E01\u0E1F\u0E2D\u0E23\u0E4C\u0E21\u0E2B\u0E23\u0E37\u0E2D\u0E44\u0E21\u0E48"), React.createElement("p", null, uncertain ? 'ยังไม่ทราบผลการบันทึก หากออกจากฟอร์ม ระบบจะโหลดข้อมูลล่าสุดเพื่อยืนยันสถานะ' : 'ข้อมูลที่ยังไม่บันทึกจะหายไป'), React.createElement("div", {
    className: "footer-actions"
  }, React.createElement("button", {
    className: "button secondary",
    onClick: () => setCloseConfirm(false)
  }, "\u0E01\u0E25\u0E31\u0E1A\u0E44\u0E1B\u0E41\u0E01\u0E49\u0E44\u0E02"), React.createElement("button", {
    className: "button primary",
    onClick: () => {
      if (uncertain) onReload();
      onClose();
    }
  }, "\u0E2D\u0E2D\u0E01\u0E08\u0E32\u0E01\u0E1F\u0E2D\u0E23\u0E4C\u0E21")))));
}
function Records({
  records,
  onEdit,
  onCloseRecord,
  onRenew,
  onHistory,
  compact = false
}) {
  const {
    today,
    readOnly
  } = useContext(DataContext);
  if (!records.length) return React.createElement("div", {
    className: "empty-state"
  }, React.createElement(Icon, {
    icon: Inbox,
    size: 38
  }), React.createElement("h3", null, "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E15\u0E23\u0E07\u0E01\u0E31\u0E19"), React.createElement("p", null, "\u0E25\u0E2D\u0E07\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E04\u0E33\u0E04\u0E49\u0E19\u0E2B\u0E32\u0E2B\u0E23\u0E37\u0E2D\u0E25\u0E49\u0E32\u0E07\u0E15\u0E31\u0E27\u0E01\u0E23\u0E2D\u0E07"));
  return React.createElement(React.Fragment, null, React.createElement("div", {
    className: `table-wrap ${compact ? 'compact-table' : ''}`
  }, React.createElement("table", null, React.createElement("thead", null, React.createElement("tr", null, React.createElement("th", {
    scope: "col"
  }, "\u0E25\u0E33\u0E14\u0E31\u0E1A"), React.createElement("th", {
    scope: "col"
  }, "\u0E0A\u0E37\u0E48\u0E2D\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 / \u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23"), React.createElement("th", {
    scope: "col"
  }, "\u0E0A\u0E37\u0E48\u0E2D\u0E1A\u0E23\u0E34\u0E29\u0E31\u0E17"), React.createElement("th", {
    scope: "col"
  }, "\u0E40\u0E25\u0E02\u0E17\u0E35\u0E48\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23"), React.createElement("th", {
    scope: "col"
  }, "\u0E2A\u0E32\u0E02\u0E32"), React.createElement("th", {
    scope: "col"
  }, "\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E40\u0E23\u0E34\u0E48\u0E21\u0E15\u0E49\u0E19 \u2013 \u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14"), React.createElement("th", {
    scope: "col"
  }, "\u0E2A\u0E16\u0E32\u0E19\u0E30"), React.createElement("th", {
    scope: "col"
  }, "\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19"), React.createElement("th", {
    scope: "col"
  }, React.createElement("span", {
    className: "sr-only"
  }, "\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23")))), React.createElement("tbody", null, records.map((record, index) => React.createElement("tr", {
    key: record.id
  }, React.createElement("td", {
    className: "row-number"
  }, String(index + 1).padStart(2, '0')), React.createElement("td", null, React.createElement("div", {
    className: "document-cell"
  }, React.createElement("span", {
    className: `document-icon ${STATUS[getStatus(record, today)].tone}`
  }, React.createElement(Icon, {
    icon: FileText,
    size: 19
  })), React.createElement("div", null, React.createElement("strong", null, record.name), React.createElement("small", null, record.detail)))), React.createElement("td", {
    className: "table-text"
  }, record.companyName || '—'), React.createElement("td", {
    className: "table-text"
  }, record.documentNumber || '—'), React.createElement("td", null, React.createElement("span", {
    className: "branch-label"
  }, React.createElement(Icon, {
    icon: Building2,
    size: 14
  }), record.branch)), React.createElement("td", {
    className: "date-cell"
  }, React.createElement("span", null, formatDate(record.startDate), " \u2013 ", formatDate(record.endDate)), React.createElement(Remaining, {
    record: record
  })), React.createElement("td", null, React.createElement(StatusBadge, {
    record: record
  })), React.createElement("td", null, React.createElement("span", {
    className: `reminder-text ${!record.notify ? 'muted' : ''}`
  }, React.createElement(Icon, {
    icon: record.notify ? Bell : Clock3,
    size: 14
  }), record.notify ? record.reminderDays.map(day => day === 0 ? 'วันครบกำหนด' : day).join(', ') + (record.reminderDays.some(day => day > 0) ? ' วัน' : '') : 'ปิดการเตือน')), React.createElement("td", {
    className: "record-actions"
  }, React.createElement("button", {
    className: "text-button action-link",
    onClick: () => onHistory(record)
  }, "\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34"), !readOnly && React.createElement(React.Fragment, null, React.createElement("button", {
    className: "text-button action-link",
    disabled: !IS_LIVE,
    title: !IS_LIVE ? 'การต่ออายุใช้ได้กับข้อมูลจริง' : undefined,
    "aria-label": `ต่ออายุ ${record.name}`,
    onClick: () => onRenew(record)
  }, React.createElement(Icon, {
    icon: RotateCcw,
    size: 15
  }), "\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38"), React.createElement("button", {
    className: "icon-button edit-button",
    "aria-label": `แก้ไข ${record.name}`,
    onClick: () => onEdit(record)
  }, React.createElement(Icon, {
    icon: Pencil,
    size: 17
  })), React.createElement("button", {
    className: "icon-button close-record-button",
    "aria-label": `ปิด ${record.name}`,
    onClick: () => onCloseRecord(record)
  }, React.createElement(Icon, {
    icon: X,
    size: 17
  }))))))))), React.createElement("div", {
    className: "mobile-records"
  }, records.map((record, index) => React.createElement("article", {
    className: "record-card",
    key: record.id
  }, React.createElement("div", {
    className: "record-card-top"
  }, React.createElement("span", {
    className: "row-number"
  }, String(index + 1).padStart(2, '0')), React.createElement(StatusBadge, {
    record: record
  })), React.createElement("h3", null, record.name), React.createElement("p", null, record.detail), React.createElement("p", {
    className: "record-card-meta"
  }, record.companyName ? `บริษัท: ${record.companyName}` : 'ไม่ระบุบริษัท', record.documentNumber ? ` · เลขที่: ${record.documentNumber}` : ''), React.createElement("div", {
    className: "record-card-info"
  }, React.createElement("span", null, React.createElement(Icon, {
    icon: Building2,
    size: 14
  }), record.branch), React.createElement(Remaining, {
    record: record
  })), React.createElement("div", {
    className: "record-card-date"
  }, React.createElement(Icon, {
    icon: CalendarDays,
    size: 15
  }), formatDate(record.startDate), " \u2013 ", formatDate(record.endDate)), React.createElement("div", {
    className: "record-card-reminder"
  }, React.createElement(Icon, {
    icon: Bell,
    size: 14
  }), record.notify ? `เตือน ${record.reminderDays.map(day => day === 0 ? 'วันครบกำหนด' : `ก่อน ${day} วัน`).join(', ')}` : 'ปิดการแจ้งเตือนอีเมล'), React.createElement("div", {
    className: "record-card-actions"
  }, React.createElement("button", {
    className: "text-button",
    onClick: () => onHistory(record)
  }, "\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34"), !readOnly && React.createElement(React.Fragment, null, React.createElement("button", {
    className: "text-button",
    disabled: !IS_LIVE,
    onClick: () => onRenew(record)
  }, React.createElement(Icon, {
    icon: RotateCcw,
    size: 15
  }), "\u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38"), React.createElement("button", {
    className: "icon-button edit-button",
    "aria-label": `แก้ไข ${record.name}`,
    onClick: () => onEdit(record)
  }, React.createElement(Icon, {
    icon: Pencil,
    size: 17
  })), React.createElement("button", {
    className: "icon-button close-record-button",
    "aria-label": `ปิด ${record.name}`,
    onClick: () => onCloseRecord(record)
  }, React.createElement(Icon, {
    icon: X,
    size: 17
  }))))))));
}
function App() {
  const [displayDay, setDisplayDay] = useState(null);
  const [bootstrap, setBootstrap] = useState(null);
  const [connectionError, setConnectionError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [page, setPage] = useState('dashboard');
  const [showArchived, setShowArchived] = useState(false);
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
    setConnectionError('');
    setBootstrap(null);
    loadBootstrap().then(data => {
      if (active) {
        setBootstrap(data);
        setRecords(data.records);
      }
    }).catch(error => {
      if (active) setConnectionError(error.message);
    });
    return () => {
      active = false;
    };
  }, [loadAttempt]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(''), 4500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const serverTime = bootstrap?.serverTime;
  const serverDay = bootstrap?.today;
  useEffect(() => {
    if (!IS_LIVE || !serverDay) return;
    const dayMs = 86400000;
    const bangkokOffset = 7 * 3600000;
    const receivedAt = Date.now();
    const localTimeOfDay = (receivedAt + bangkokOffset) % dayMs;
    const initialTime = serverTime ?? Date.parse(serverDay + 'T00:00:00+07:00') + localTimeOfDay;
    let timer;
    function refreshDay() {
      clearTimeout(timer);
      const bangkokTime = initialTime + (Date.now() - receivedAt) + bangkokOffset;
      const day = new Date(bangkokTime).toISOString().slice(0, 10);
      setDisplayDay(day);
      timer = setTimeout(refreshDay, dayMs - bangkokTime % dayMs);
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
  function navigate(next) {
    setPage(next);
    setMenuOpen(false);
    window.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
  }
  function goRecords(nextStatus = '') {
    setShowArchived(false);
    setStatus(nextStatus);
    setSearch('');
    setFrom('');
    setTo('');
    navigate('records');
  }
  async function saveRecord(draft, request) {
    if (IS_LIVE) {
      const data = await saveDocument(request);
      setBootstrap(data);
      setRecords(data.records);
      setForm(null);
      setToast(draft.id ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มรายการแล้ว');
      return;
    }
    setRecords(current => draft.id ? current.map(item => item.id === draft.id ? draft : item) : [...current, {
      ...draft,
      id: crypto.randomUUID()
    }]);
    setForm(null);
    setToast(draft.id ? 'แก้ไขข้อมูลตัวอย่างแล้ว' : 'เพิ่มรายการตัวอย่างแล้ว');
  }
  async function renewRecord(draft, request) {
    if (!IS_LIVE) throw new Error('การต่ออายุใช้ได้กับข้อมูลจริงเท่านั้น');
    const data = await renewDocument(request);
    setBootstrap(data);
    setRecords(data.records);
    setForm(null);
    setHistoryTarget(null);
    setToast('ต่ออายุเอกสารแล้ว');
  }
  function saveRecipientSettings(data) {
    setBootstrap(data);
    setRecords(data.records);
    setToast('บันทึกผู้รับอีเมลแล้ว');
  }
  function saveOrRenew(draft, request, renewing) {
    return renewing ? renewRecord(draft, request) : saveRecord(draft, request);
  }
  async function closeRecord() {
    if (!closeTarget || closing || closePending.current) return;
    closePending.current = true;
    setClosing(true);
    setCloseError('');
    setCloseErrorCode('');
    if (IS_LIVE) {
      if (!closeRequest.current || closeRequest.current.id !== closeTarget.id || closeRequest.current.revision !== closeTarget.revision) closeRequest.current = {
        requestId: crypto.randomUUID(),
        id: closeTarget.id,
        revision: closeTarget.revision
      };
      try {
        const data = await closeDocument(closeRequest.current);
        setBootstrap(data);
        setRecords(data.records);
        setCloseTarget(null);
        closeRequest.current = null;
        setCloseUncertain(false);
        setCloseError('');
        setCloseErrorCode('');
        setToast('ปิดรายการแล้ว');
      } catch (error) {
        setCloseError(error.message);
        setCloseErrorCode(error.code || '');
        setCloseUncertain(Boolean(error.uncertain));
      } finally {
        closePending.current = false;
        setClosing(false);
      }
      return;
    }
    setRecords(current => current.filter(item => item.id !== closeTarget.id));
    setCloseTarget(null);
    closePending.current = false;
    setClosing(false);
    setToast('ปิดรายการตัวอย่างแล้ว');
  }
  function reloadLatest() {
    setLoadAttempt(value => value + 1);
    setForm(null);
    setCloseTarget(null);
    closeRequest.current = null;
    setCloseError('');
    setCloseErrorCode('');
    setCloseUncertain(false);
  }
  function resetDemo() {
    setBranch('');
    setStatus('');
    setSearch('');
    setFrom('');
    setTo('');
    setSort('asc');
    setLoadAttempt(value => value + 1);
  }
  const today = IS_LIVE && displayDay > serverDay ? displayDay : serverDay;
  const {
    branches: BRANCHES = [],
    user = {},
    readOnly = true
  } = bootstrap || {};
  const branchRecords = filterRecords(records, {
    branch,
    today
  });
  const counts = summarize(branchRecords, today);
  const visibleRecords = filterRecords(records, {
    branch,
    status,
    search,
    from,
    to,
    sort,
    today
  });
  const urgent = filterRecords(branchRecords.filter(record => getStatus(record, today) !== 'normal'), {
    sort: 'asc',
    today
  });
  const dashboardPreview = filterRecords(branchRecords, {
    sort: 'asc',
    today
  });
  const branchCounts = BRANCHES.filter(item => !branch || item === branch).map(item => ({
    name: item,
    ...summarize(records.filter(record => record.branch === item), today)
  }));
  const cards = [{
    key: 'total',
    title: 'เอกสารทั้งหมด',
    icon: Files,
    tone: 'blue',
    note: 'รายการที่กำลังติดตาม',
    filter: ''
  }, {
    key: 'normal',
    title: 'ยังไม่ถึงช่วงเตือน',
    icon: ShieldCheck,
    tone: 'green',
    note: 'ยังมีเวลาดำเนินการ',
    filter: 'normal'
  }, {
    key: 'soon',
    title: 'ใกล้หมดอายุ',
    icon: Clock3,
    tone: 'amber',
    note: 'อยู่ในช่วงแจ้งเตือน',
    filter: 'soon'
  }, {
    key: 'expired',
    title: 'หมดอายุแล้ว',
    icon: TriangleAlert,
    tone: 'red',
    note: 'ควรดำเนินการต่ออายุ',
    filter: 'expired'
  }];
  if (!bootstrap) return React.createElement("div", {
    className: "connection-page"
  }, React.createElement("span", {
    className: "brand-icon"
  }, React.createElement(Icon, {
    icon: FileText,
    size: 28
  })), React.createElement("h1", null, "DocDue"), connectionError ? React.createElement(React.Fragment, null, React.createElement("h2", null, "\u0E22\u0E31\u0E07\u0E42\u0E2B\u0E25\u0E14\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49"), React.createElement("p", {
    role: "alert"
  }, connectionError), React.createElement("button", {
    className: "button primary",
    onClick: () => setLoadAttempt(value => value + 1)
  }, "\u0E25\u0E2D\u0E07\u0E42\u0E2B\u0E25\u0E14\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07")) : React.createElement(React.Fragment, null, React.createElement("h2", null, "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E42\u0E2B\u0E25\u0E14\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u2026"), React.createElement("p", {
    role: "status"
  }, IS_LIVE ? 'กำลังตรวจสิทธิ์และอ่าน Google Sheets' : 'กำลังเปิดต้นแบบข้อมูลจำลอง')));
  return React.createElement(DataContext.Provider, {
    value: {
      ...bootstrap,
      today
    }
  }, React.createElement("div", {
    className: "app-shell"
  }, menuOpen && React.createElement("button", {
    className: "sidebar-scrim",
    "aria-label": "\u0E1B\u0E34\u0E14\u0E40\u0E21\u0E19\u0E39",
    onClick: () => setMenuOpen(false)
  }), React.createElement("aside", {
    className: `sidebar ${menuOpen ? 'open' : ''}`
  }, React.createElement("a", {
    className: "brand",
    href: "#",
    onClick: event => {
      event.preventDefault();
      navigate('dashboard');
    }
  }, React.createElement("span", {
    className: "brand-icon"
  }, React.createElement(Icon, {
    icon: FileText,
    size: 25
  })), React.createElement("span", null, "Doc", React.createElement("span", {
    className: "brand-light"
  }, "Due"), React.createElement("small", null, "DOCUMENT TRACKER"))), React.createElement("div", {
    className: "workspace-label"
  }, "WORKSPACE ", React.createElement("span", null, "01")), React.createElement("div", {
    className: "workspace"
  }, React.createElement("span", {
    className: "workspace-icon"
  }, React.createElement(Icon, {
    icon: Building2,
    size: 17
  })), React.createElement("div", null, "\u0E1E\u0E37\u0E49\u0E19\u0E17\u0E35\u0E48\u0E17\u0E33\u0E07\u0E32\u0E19\u0E02\u0E2D\u0E07\u0E04\u0E38\u0E13", React.createElement("small", null, "\u0E23\u0E30\u0E1A\u0E1A\u0E15\u0E34\u0E14\u0E15\u0E32\u0E21\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23"))), React.createElement("div", {
    className: "nav-label"
  }, "\u0E40\u0E21\u0E19\u0E39\u0E2B\u0E25\u0E31\u0E01"), React.createElement("nav", {
    "aria-label": "\u0E40\u0E21\u0E19\u0E39\u0E2B\u0E25\u0E31\u0E01"
  }, React.createElement("button", {
    className: `nav-item ${page === 'dashboard' ? 'active' : ''}`,
    "aria-current": page === 'dashboard' ? 'page' : undefined,
    onClick: () => navigate('dashboard')
  }, React.createElement(Icon, {
    icon: LayoutDashboard
  }), "\u0E20\u0E32\u0E1E\u0E23\u0E27\u0E21 Dashboard", page === 'dashboard' && React.createElement("span", {
    className: "nav-active-dot"
  })), React.createElement("button", {
    className: `nav-item ${page === 'records' ? 'active' : ''}`,
    "aria-current": page === 'records' ? 'page' : undefined,
    onClick: () => goRecords()
  }, React.createElement(Icon, {
    icon: Files
  }), "\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23", React.createElement("span", {
    className: "nav-count"
  }, records.length)), IS_LIVE && React.createElement("button", {
    className: "nav-item",
    onClick: () => {
      setRecipientsOpen(true);
      setMenuOpen(false);
    }
  }, React.createElement(Icon, {
    icon: Send
  }), "\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E2D\u0E35\u0E40\u0E21\u0E25")), React.createElement("div", {
    className: "sidebar-bottom"
  }, React.createElement("div", {
    className: "sidebar-note"
  }, React.createElement("span", {
    className: "sidebar-note-icon"
  }, React.createElement(Icon, {
    icon: Bell,
    size: 20
  })), React.createElement("strong", null, "\u0E44\u0E21\u0E48\u0E1E\u0E25\u0E32\u0E14\u0E17\u0E38\u0E01\u0E27\u0E31\u0E19\u0E2A\u0E33\u0E04\u0E31\u0E0D"), React.createElement("p", null, "\u0E23\u0E27\u0E21\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23\u0E44\u0E27\u0E49\u0E17\u0E35\u0E48\u0E40\u0E14\u0E35\u0E22\u0E27", React.createElement("br", null), "\u0E15\u0E34\u0E14\u0E15\u0E32\u0E21\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E44\u0E14\u0E49\u0E07\u0E48\u0E32\u0E22\u0E02\u0E36\u0E49\u0E19"), React.createElement("span", {
    className: "sidebar-note-line"
  })), React.createElement("button", {
    className: "help-button",
    onClick: () => {
      setHelpOpen(true);
      setMenuOpen(false);
    }
  }, React.createElement(Icon, {
    icon: CircleHelp,
    size: 18
  }), "\u0E40\u0E01\u0E35\u0E48\u0E22\u0E27\u0E01\u0E31\u0E1A\u0E15\u0E49\u0E19\u0E41\u0E1A\u0E1A", React.createElement(Icon, {
    icon: ArrowUpRight,
    size: 15
  })), React.createElement("div", {
    className: "profile"
  }, React.createElement("span", {
    className: "avatar"
  }, user.name?.slice(0, 1).toUpperCase()), React.createElement("div", null, user.name, React.createElement("small", null, IS_LIVE ? user.email : "บัญชีตัวอย่าง • ผู้ดูแลระบบ")), React.createElement("span", {
    className: "profile-dot"
  })))), React.createElement("div", {
    className: "main-shell"
  }, React.createElement("header", {
    className: "topbar"
  }, React.createElement("div", {
    className: "breadcrumbs"
  }, React.createElement("button", {
    className: "icon-button menu-button",
    "aria-label": "\u0E40\u0E1B\u0E34\u0E14\u0E40\u0E21\u0E19\u0E39",
    "aria-expanded": menuOpen,
    onClick: () => setMenuOpen(!menuOpen)
  }, React.createElement(Icon, {
    icon: Menu
  })), React.createElement("span", {
    className: "breadcrumb-home"
  }, "\u0E1E\u0E37\u0E49\u0E19\u0E17\u0E35\u0E48\u0E17\u0E33\u0E07\u0E32\u0E19"), React.createElement(Icon, {
    icon: ChevronRight,
    size: 14
  }), React.createElement("strong", null, page === 'dashboard' ? 'ภาพรวม' : 'รายการเอกสาร')), React.createElement("div", {
    className: "topbar-right"
  }, React.createElement("span", {
    className: "prototype-pill"
  }, React.createElement("span", null), IS_LIVE ? "เชื่อมต่อ Google Sheets" : "ต้นแบบเซสชั่น 2"), React.createElement("span", {
    className: "topbar-divider"
  }), React.createElement("span", {
    className: "avatar small-avatar"
  }, user.name?.slice(0, 1).toUpperCase()))), React.createElement("main", null, React.createElement("div", {
    className: "demo-banner"
  }, React.createElement("div", null, React.createElement(Icon, {
    icon: IS_LIVE ? ShieldCheck : FlaskConical,
    size: 17
  }), React.createElement("span", null, React.createElement("strong", null, IS_LIVE ? "เชื่อมต่อ Google Sheets" : "โหมดทดลอง"), React.createElement("span", {
    className: "demo-description"
  }, IS_LIVE ? ' · บันทึกข้อมูลจริงได้ • ส่งอีเมลจากบัญชีเจ้าของชีต' : ' · ข้อมูลจำลอง ยังไม่เชื่อม Google Sheets หรือส่งอีเมล'))), React.createElement("button", {
    onClick: resetDemo
  }, React.createElement(Icon, {
    icon: RotateCcw,
    size: 13
  }), React.createElement("span", null, IS_LIVE ? "โหลดข้อมูลใหม่" : "รีเซ็ตตัวอย่าง"))), React.createElement("div", {
    className: "page-heading"
  }, React.createElement("div", null, React.createElement("div", {
    className: "eyebrow"
  }, page === 'dashboard' ? 'YOUR DOCUMENTS, AT A GLANCE' : 'ALL YOUR DOCUMENTS'), React.createElement("h1", null, page === 'dashboard' ? 'ทุกวันสำคัญ อยู่ในการดูแล' : 'รายการเอกสาร'), React.createElement("p", null, page === 'dashboard' ? 'ติดตามสถานะเอกสารและวันครบกำหนดทั้งหมดได้ในที่เดียว' : 'จัดการเอกสาร กำหนดวันสิ้นสุด และตั้งค่าการแจ้งเตือน')), React.createElement("button", {
    disabled: readOnly,
    title: readOnly ? 'กำลังตรวจสิทธิ์การบันทึก' : undefined,
    className: "button primary add-button",
    onClick: () => setForm({
      record: null
    })
  }, React.createElement(Icon, {
    icon: Plus,
    size: 19
  }), "\u0E40\u0E1E\u0E34\u0E48\u0E21\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E43\u0E2B\u0E21\u0E48")), page === 'records' && IS_LIVE && React.createElement("div", {
    className: "archive-controls",
    role: "group",
    "aria-label": "\u0E21\u0E38\u0E21\u0E21\u0E2D\u0E07\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23"
  }, React.createElement("button", {
    className: "button secondary",
    "aria-pressed": !showArchived,
    onClick: () => setShowArchived(false)
  }, "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E15\u0E34\u0E14\u0E15\u0E32\u0E21"), React.createElement("button", {
    className: "button secondary",
    "aria-pressed": showArchived,
    onClick: () => setShowArchived(true)
  }, "\u0E1B\u0E34\u0E14\u0E41\u0E25\u0E49\u0E27")), (page === 'dashboard' || !showArchived) && React.createElement("div", {
    className: "section-toolbar"
  }, React.createElement("div", {
    className: "section-heading-inline"
  }, React.createElement("span", {
    className: "section-line"
  }), React.createElement("h2", null, page === 'dashboard' ? 'ภาพรวมเอกสาร' : 'เอกสารที่ติดตาม'), React.createElement("span", {
    className: "tiny-label"
  }, branch || 'ทุกสาขา')), React.createElement("label", {
    className: "branch-filter"
  }, React.createElement(Icon, {
    icon: Building2,
    size: 16
  }), React.createElement("span", {
    className: "sr-only"
  }, "\u0E01\u0E23\u0E2D\u0E07\u0E2A\u0E32\u0E02\u0E32"), React.createElement("select", {
    "aria-label": "\u0E01\u0E23\u0E2D\u0E07\u0E2A\u0E32\u0E02\u0E32",
    value: branch,
    onChange: event => setBranch(event.target.value)
  }, React.createElement("option", {
    value: ""
  }, "\u0E17\u0E38\u0E01\u0E2A\u0E32\u0E02\u0E32"), BRANCHES.map(item => React.createElement("option", {
    key: item
  }, item))), React.createElement(Icon, {
    icon: ChevronDown,
    size: 14
  }))), page === 'dashboard' ? React.createElement(React.Fragment, null, React.createElement("div", {
    className: "stats-grid"
  }, cards.map(card => React.createElement("button", {
    key: card.key,
    className: `stat-card ${card.tone}`,
    onClick: () => goRecords(card.filter)
  }, React.createElement("div", {
    className: "stat-top"
  }, React.createElement("span", null, card.title), React.createElement("span", {
    className: `stat-icon ${card.tone}`
  }, React.createElement(Icon, {
    icon: card.icon,
    size: 20
  }))), React.createElement("div", {
    className: "stat-value"
  }, counts[card.key].toString().padStart(2, '0'), React.createElement("span", null, "\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23"), React.createElement(Icon, {
    icon: ArrowUpRight,
    size: 18
  })), React.createElement("div", {
    className: "stat-caption"
  }, React.createElement("span", {
    className: `caption-dot ${card.tone}`
  }), card.note)))), React.createElement("div", {
    className: "insights-grid"
  }, React.createElement("section", {
    className: "panel branch-panel"
  }, React.createElement("div", {
    className: "panel-heading"
  }, React.createElement("div", null, React.createElement("h2", null, "\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23\u0E41\u0E22\u0E01\u0E15\u0E32\u0E21\u0E2A\u0E32\u0E02\u0E32"), React.createElement("p", null, "\u0E20\u0E32\u0E1E\u0E23\u0E27\u0E21\u0E2A\u0E16\u0E32\u0E19\u0E30\u0E02\u0E2D\u0E07\u0E41\u0E15\u0E48\u0E25\u0E30\u0E1E\u0E37\u0E49\u0E19\u0E17\u0E35\u0E48")), React.createElement("span", {
    className: "soft-icon"
  }, React.createElement(Icon, {
    icon: Building2,
    size: 20
  }))), React.createElement("div", {
    className: "bar-chart"
  }, branchCounts.map(item => React.createElement("div", {
    className: "bar-row",
    key: item.name
  }, React.createElement("div", {
    className: "bar-label"
  }, React.createElement("span", null, item.name), React.createElement("strong", null, item.total, React.createElement("small", null, " \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23"))), React.createElement("div", {
    className: "bar-track",
    role: "img",
    "aria-label": `${item.name}: ปกติ ${item.normal}, ใกล้หมดอายุ ${item.soon}, หมดอายุ ${item.expired}`,
    style: {
      '--bar-scale': `${item.total / Math.max(...branchCounts.map(entry => entry.total), 1) * 100}%`
    }
  }, React.createElement("div", {
    className: "bar-stack"
  }, ['normal', 'soon', 'expired'].map(key => React.createElement("span", {
    key: key,
    className: `bar-segment ${STATUS[key].tone}`,
    style: {
      flex: item[key]
    }
  }))))))), React.createElement("div", {
    className: "chart-legend"
  }, React.createElement("span", null, React.createElement("i", {
    className: "green"
  }), "\u0E1B\u0E01\u0E15\u0E34"), React.createElement("span", null, React.createElement("i", {
    className: "amber"
  }), "\u0E43\u0E01\u0E25\u0E49\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38"), React.createElement("span", null, React.createElement("i", {
    className: "red"
  }), "\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38"))), React.createElement("section", {
    className: "panel urgent-panel"
  }, React.createElement("div", {
    className: "panel-heading"
  }, React.createElement("div", null, React.createElement("h2", null, "\u0E2A\u0E34\u0E48\u0E07\u0E17\u0E35\u0E48\u0E15\u0E49\u0E2D\u0E07\u0E14\u0E39\u0E41\u0E25\u0E01\u0E48\u0E2D\u0E19 ", React.createElement("span", {
    className: "number-pill"
  }, urgent.length)), React.createElement("p", null, "\u0E40\u0E23\u0E35\u0E22\u0E07\u0E15\u0E32\u0E21\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14\u0E17\u0E35\u0E48\u0E43\u0E01\u0E25\u0E49\u0E17\u0E35\u0E48\u0E2A\u0E38\u0E14")), React.createElement("span", {
    className: "soft-icon amber"
  }, React.createElement(Icon, {
    icon: Clock3,
    size: 20
  }))), React.createElement("div", {
    className: "urgent-list"
  }, urgent.length ? urgent.slice(0, 3).map(record => React.createElement("button", {
    className: "urgent-item",
    key: record.id,
    onClick: () => !readOnly && setForm({
      record
    })
  }, React.createElement("span", {
    className: `urgent-date ${STATUS[getStatus(record, today)].tone}`
  }, React.createElement("strong", null, Number(record.endDate.slice(8))), React.createElement("small", null, new Intl.DateTimeFormat('th-TH', {
    month: 'short',
    timeZone: 'UTC'
  }).format(new Date(`${record.endDate}T00:00:00Z`)))), React.createElement("span", {
    className: "urgent-detail"
  }, React.createElement("strong", null, record.name), React.createElement("small", null, record.branch, " ", React.createElement("span", null, "\xB7"), " ", React.createElement(Remaining, {
    record: record
  }))), React.createElement(Icon, {
    icon: ChevronRight,
    size: 17
  }))) : React.createElement("div", {
    className: "urgent-empty"
  }, React.createElement(Icon, {
    icon: CircleCheck,
    size: 28
  }), React.createElement("p", null, "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E21\u0E35\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E40\u0E23\u0E48\u0E07\u0E14\u0E48\u0E27\u0E19\u0E43\u0E19\u0E2A\u0E32\u0E02\u0E32\u0E19\u0E35\u0E49"))), React.createElement("button", {
    className: "text-button urgent-link",
    onClick: () => goRecords()
  }, urgent.length ? 'ดูรายการและสถานะทั้งหมด' : 'ดูเอกสารทั้งหมด', React.createElement(Icon, {
    icon: ArrowRight,
    size: 16
  })))), React.createElement("section", {
    className: "schedule-strip"
  }, React.createElement("span", {
    className: "schedule-icon"
  }, React.createElement(Icon, {
    icon: CalendarDays,
    size: 20
  })), React.createElement("div", null, React.createElement("strong", null, "\u0E15\u0E34\u0E14\u0E15\u0E32\u0E21\u0E27\u0E31\u0E19\u0E19\u0E35\u0E49 \u0E40\u0E15\u0E23\u0E35\u0E22\u0E21\u0E1E\u0E23\u0E49\u0E2D\u0E21\u0E01\u0E48\u0E2D\u0E19\u0E27\u0E31\u0E19\u0E2B\u0E21\u0E14\u0E2D\u0E32\u0E22\u0E38"), React.createElement("p", null, IS_LIVE ? "วันที่ปัจจุบัน" : "วันที่อ้างอิงจำลอง", " ", formatDate(today), " \xB7 \u0E40\u0E02\u0E15\u0E40\u0E27\u0E25\u0E32\u0E44\u0E17\u0E22 \xB7 \u0E23\u0E2D\u0E1A\u0E15\u0E23\u0E27\u0E08 ", bootstrap.notificationHour === 10 ? '10:00–11:00' : '08:00–09:00', " \u0E19.")), !IS_LIVE && React.createElement("span", {
    className: "schedule-status"
  }, React.createElement("span", null), "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E40\u0E1B\u0E34\u0E14\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E08\u0E23\u0E34\u0E07")), React.createElement("section", {
    className: "panel records-panel"
  }, React.createElement("div", {
    className: "panel-heading"
  }, React.createElement("div", null, React.createElement("h2", null, "\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E15\u0E49\u0E2D\u0E07\u0E15\u0E34\u0E14\u0E15\u0E32\u0E21"), React.createElement("p", null, "\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23\u0E17\u0E31\u0E49\u0E07\u0E2B\u0E21\u0E14 \u0E40\u0E23\u0E35\u0E22\u0E07\u0E15\u0E32\u0E21\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14")), React.createElement("button", {
    className: "text-button",
    onClick: () => goRecords()
  }, "\u0E14\u0E39\u0E17\u0E31\u0E49\u0E07\u0E2B\u0E21\u0E14 ", React.createElement("span", {
    className: "count-bubble"
  }, counts.total), React.createElement(Icon, {
    icon: ArrowUpRight,
    size: 17
  }))), React.createElement(Records, {
    records: dashboardPreview.slice(0, 5),
    compact: true,
    onEdit: record => setForm({
      record
    }),
    onCloseRecord: setCloseTarget,
    onRenew: record => setForm({
      record,
      renewing: true
    }),
    onHistory: record => setHistoryTarget(record)
  }), React.createElement("div", {
    className: "table-footer"
  }, React.createElement("span", null, "\u0E41\u0E2A\u0E14\u0E07 ", Math.min(5, counts.total), " \u0E08\u0E32\u0E01 ", counts.total, " \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23"), React.createElement("span", null, IS_LIVE ? "ข้อมูล Google Sheets • วันที่" : "ข้อมูลตัวอย่าง • วันที่อ้างอิง", " ", formatDate(today))))) : showArchived ? React.createElement(ArchivedRecords, {
    onHistory: setHistoryTarget
  }) : React.createElement("section", {
    className: "panel records-panel full-records"
  }, React.createElement("div", {
    className: "records-filters"
  }, React.createElement("label", {
    className: "search-box"
  }, React.createElement(Icon, {
    icon: Search,
    size: 18
  }), React.createElement("span", {
    className: "sr-only"
  }, "\u0E04\u0E49\u0E19\u0E2B\u0E32\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23"), React.createElement("input", {
    placeholder: "\u0E04\u0E49\u0E19\u0E2B\u0E32\u0E0A\u0E37\u0E48\u0E2D\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 \u0E2B\u0E23\u0E37\u0E2D\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u2026",
    "aria-label": "\u0E04\u0E49\u0E19\u0E2B\u0E32\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23",
    value: search,
    onChange: e => setSearch(e.target.value)
  })), React.createElement("label", {
    className: "status-filter"
  }, React.createElement("span", {
    className: "sr-only"
  }, "\u0E01\u0E23\u0E2D\u0E07\u0E2A\u0E16\u0E32\u0E19\u0E30"), React.createElement("select", {
    "aria-label": "\u0E01\u0E23\u0E2D\u0E07\u0E2A\u0E16\u0E32\u0E19\u0E30",
    value: status,
    onChange: e => setStatus(e.target.value)
  }, React.createElement("option", {
    value: ""
  }, "\u0E17\u0E38\u0E01\u0E2A\u0E16\u0E32\u0E19\u0E30"), Object.entries(STATUS).map(([key, item]) => React.createElement("option", {
    key: key,
    value: key
  }, item.label)))), React.createElement("button", {
    className: `button secondary filter-button ${showDates ? 'is-active' : ''}`,
    "aria-expanded": showDates,
    onClick: () => setShowDates(!showDates)
  }, React.createElement(Icon, {
    icon: SlidersHorizontal,
    size: 17
  }), "\u0E0A\u0E48\u0E27\u0E07\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48", (from || to) && React.createElement("span", {
    className: "filter-dot"
  })), React.createElement("label", {
    className: "sort-select"
  }, React.createElement("span", {
    className: "sr-only"
  }, "\u0E40\u0E23\u0E35\u0E22\u0E07\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14"), React.createElement("select", {
    "aria-label": "\u0E40\u0E23\u0E35\u0E22\u0E07\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14",
    value: sort,
    onChange: e => setSort(e.target.value)
  }, React.createElement("option", {
    value: "asc"
  }, "\u0E04\u0E23\u0E1A\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E43\u0E01\u0E25\u0E49\u0E2A\u0E38\u0E14"), React.createElement("option", {
    value: "desc"
  }, "\u0E04\u0E23\u0E1A\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E44\u0E01\u0E25\u0E2A\u0E38\u0E14")))), showDates && React.createElement("div", {
    className: "date-filters"
  }, React.createElement("span", null, "\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14"), React.createElement("label", null, "\u0E15\u0E31\u0E49\u0E07\u0E41\u0E15\u0E48", React.createElement("input", {
    type: "date",
    "aria-label": "\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14\u0E15\u0E31\u0E49\u0E07\u0E41\u0E15\u0E48",
    value: from,
    onChange: e => setFrom(e.target.value)
  })), React.createElement("label", null, "\u0E16\u0E36\u0E07", React.createElement("input", {
    type: "date",
    "aria-label": "\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14\u0E16\u0E36\u0E07",
    value: to,
    onChange: e => setTo(e.target.value)
  })), React.createElement("small", null, "\u0E1B\u0E35 \u0E04.\u0E28.")), (search || status || branch || from || to) && React.createElement("div", {
    className: "filter-summary"
  }, React.createElement("span", null, "\u0E1E\u0E1A ", visibleRecords.length, " \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23", from && to && from > to ? ' • วันเริ่มช่วงต้องไม่เกินวันสิ้นช่วง' : ''), React.createElement("button", {
    className: "text-button",
    onClick: () => {
      setSearch('');
      setStatus('');
      setBranch('');
      setFrom('');
      setTo('');
    }
  }, "\u0E25\u0E49\u0E32\u0E07\u0E15\u0E31\u0E27\u0E01\u0E23\u0E2D\u0E07 ", React.createElement(Icon, {
    icon: X,
    size: 14
  }))), React.createElement(Records, {
    records: visibleRecords,
    onEdit: record => setForm({
      record
    }),
    onCloseRecord: setCloseTarget,
    onRenew: record => setForm({
      record,
      renewing: true
    }),
    onHistory: record => setHistoryTarget(record)
  }), React.createElement("div", {
    className: "table-footer"
  }, React.createElement("span", null, "\u0E17\u0E31\u0E49\u0E07\u0E2B\u0E21\u0E14 ", visibleRecords.length, " \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23"), React.createElement("span", null, IS_LIVE ? "ข้อมูลจาก Google Sheets" : "ข้อมูลอยู่เฉพาะหน้านี้ • โหลดใหม่เพื่อเริ่มต้นอีกครั้ง"))), React.createElement("footer", {
    className: "page-footer"
  }, React.createElement("span", null, "DocDue ", React.createElement("span", null, "\xB7"), " \u0E14\u0E39\u0E41\u0E25\u0E07\u0E48\u0E32\u0E22 \u0E44\u0E21\u0E48\u0E1E\u0E25\u0E32\u0E14\u0E01\u0E33\u0E2B\u0E19\u0E14"), React.createElement("span", null, IS_LIVE ? "ระบบจริง" : "ต้นแบบ UI / เซสชั่น 2", " ", React.createElement("span", null, "\xB7"), " ", IS_LIVE ? "Google Sheets • อีเมลจากบัญชีเจ้าของชีต" : "ข้อมูลจำลอง")))), form && React.createElement(RecordForm, {
    key: `${form.record?.id || 'new'}-${form.renewing ? 'renew' : 'edit'}`,
    record: form.record,
    renewing: form.renewing,
    onClose: () => setForm(null),
    onReload: reloadLatest,
    onSave: saveOrRenew
  }), historyTarget && React.createElement(HistoryDialog, {
    record: historyTarget,
    onClose: () => setHistoryTarget(null)
  }), IS_LIVE && React.createElement(RecipientsDialog, {
    open: recipientsOpen,
    recipients: bootstrap.recipientSettings || [],
    isOwner: bootstrap.isOwner === true,
    onClose: () => setRecipientsOpen(false),
    onSaved: saveRecipientSettings
  }), closeTarget && React.createElement("div", {
    className: "confirm-scrim"
  }, React.createElement("section", {
    className: "confirm-dialog",
    role: "alertdialog",
    "aria-modal": "true",
    "aria-labelledby": "close-record-title"
  }, React.createElement("h2", {
    id: "close-record-title"
  }, "\u0E1B\u0E34\u0E14\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E19\u0E35\u0E49\u0E2B\u0E23\u0E37\u0E2D\u0E44\u0E21\u0E48"), React.createElement("p", null, "\u201C", closeTarget.name, "\u201D \u0E08\u0E30\u0E16\u0E39\u0E01\u0E19\u0E33\u0E2D\u0E2D\u0E01\u0E08\u0E32\u0E01\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E15\u0E34\u0E14\u0E15\u0E32\u0E21"), closeError && React.createElement("div", {
    role: "alert",
    className: "form-error"
  }, React.createElement(Icon, {
    icon: TriangleAlert,
    size: 18
  }), closeError, ['CONFLICT', 'NOT_FOUND'].includes(closeErrorCode) && React.createElement("button", {
    type: "button",
    className: "text-button",
    onClick: reloadLatest
  }, "\u0E42\u0E2B\u0E25\u0E14\u0E25\u0E48\u0E32\u0E2A\u0E38\u0E14")), React.createElement("div", {
    className: "footer-actions"
  }, React.createElement("button", {
    className: "button secondary",
    disabled: closing,
    onClick: () => {
      if (closeUncertain) reloadLatest();else setCloseTarget(null);
    }
  }, "\u0E22\u0E01\u0E40\u0E25\u0E34\u0E01", closeUncertain ? 'และโหลดล่าสุด' : ''), React.createElement("button", {
    className: "button primary",
    disabled: closing,
    onClick: closeRecord
  }, closing ? 'กำลังปิด…' : closeError ? 'ลองส่งคำขอเดิมอีกครั้ง' : 'ปิดรายการ')))), toast && React.createElement("div", {
    role: "status",
    className: "toast"
  }, React.createElement(Icon, {
    icon: CircleCheck,
    size: 19
  }), React.createElement("span", null, toast, React.createElement("small", null, IS_LIVE ? 'บันทึกลง Google Sheets แล้ว' : 'ยังไม่ได้บันทึกลง Google Sheets')), React.createElement("button", {
    className: "icon-button",
    "aria-label": "\u0E1B\u0E34\u0E14\u0E02\u0E49\u0E2D\u0E04\u0E27\u0E32\u0E21",
    onClick: () => setToast('')
  }, React.createElement(Icon, {
    icon: X,
    size: 16
  }))), helpOpen && React.createElement(HelpDialog, {
    onClose: () => setHelpOpen(false)
  })));
}
function ArchivedRecords({
  onHistory
}) {
  const [searchInput, setSearchInput] = useState('');
  const [request, setRequest] = useState({
    search: '',
    offset: 0
  });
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
    return () => {
      active = false;
    };
  }, [request]);
  function searchArchived(event) {
    event.preventDefault();
    setRequest({
      search: searchInput.trim(),
      offset: 0
    });
  }
  function historyButton(record) {
    return React.createElement("button", {
      className: "text-button",
      "aria-label": `ประวัติ ${record.name}`,
      onClick: () => onHistory(record)
    }, "\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34");
  }
  return React.createElement("section", {
    className: "panel records-panel full-records",
    "aria-label": "\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23\u0E17\u0E35\u0E48\u0E1B\u0E34\u0E14\u0E41\u0E25\u0E49\u0E27"
  }, React.createElement("form", {
    className: "archive-controls records-filters",
    onSubmit: searchArchived
  }, React.createElement("label", {
    className: "search-box"
  }, React.createElement(Icon, {
    icon: Search,
    size: 18
  }), React.createElement("span", {
    className: "sr-only"
  }, "\u0E04\u0E49\u0E19\u0E2B\u0E32\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23\u0E17\u0E35\u0E48\u0E1B\u0E34\u0E14\u0E41\u0E25\u0E49\u0E27"), React.createElement("input", {
    maxLength: 500,
    placeholder: "\u0E04\u0E49\u0E19\u0E2B\u0E32\u0E0A\u0E37\u0E48\u0E2D\u0E2B\u0E23\u0E37\u0E2D\u0E23\u0E32\u0E22\u0E25\u0E30\u0E40\u0E2D\u0E35\u0E22\u0E14\u2026",
    value: searchInput,
    onChange: event => setSearchInput(event.target.value)
  })), React.createElement("button", {
    className: "button secondary",
    type: "submit"
  }, "\u0E04\u0E49\u0E19\u0E2B\u0E32")), !result && !error && React.createElement("p", {
    className: "archive-message",
    role: "status"
  }, "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E42\u0E2B\u0E25\u0E14\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E1B\u0E34\u0E14\u0E41\u0E25\u0E49\u0E27\u2026"), error && React.createElement("div", {
    className: "archive-message",
    role: "alert"
  }, error, " ", React.createElement("button", {
    className: "text-button",
    onClick: () => setRequest({
      ...request
    })
  }, "\u0E25\u0E2D\u0E07\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07")), result && !result.records.length && React.createElement("p", {
    className: "archive-message"
  }, "\u0E44\u0E21\u0E48\u0E1E\u0E1A\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E17\u0E35\u0E48\u0E1B\u0E34\u0E14\u0E41\u0E25\u0E49\u0E27"), result && result.records.length > 0 && React.createElement(React.Fragment, null, React.createElement("div", {
    className: "table-wrap"
  }, React.createElement("table", null, React.createElement("thead", null, React.createElement("tr", null, React.createElement("th", {
    scope: "col"
  }, "\u0E0A\u0E37\u0E48\u0E2D\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 / \u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23"), React.createElement("th", {
    scope: "col"
  }, "\u0E2A\u0E32\u0E02\u0E32"), React.createElement("th", {
    scope: "col"
  }, "\u0E27\u0E31\u0E19\u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14"), React.createElement("th", {
    scope: "col"
  }, "\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34"))), React.createElement("tbody", null, result.records.map(record => React.createElement("tr", {
    key: record.id
  }, React.createElement("td", null, React.createElement("div", {
    className: "document-cell"
  }, React.createElement("div", null, React.createElement("strong", null, record.name), React.createElement("small", null, record.detail)))), React.createElement("td", null, record.branch), React.createElement("td", null, formatDate(record.endDate)), React.createElement("td", null, historyButton(record))))))), React.createElement("div", {
    className: "mobile-records"
  }, result.records.map(record => React.createElement("article", {
    className: "record-card",
    key: record.id
  }, React.createElement("h3", null, record.name), React.createElement("p", null, record.detail), React.createElement("p", null, record.branch, " \xB7 \u0E2A\u0E34\u0E49\u0E19\u0E2A\u0E38\u0E14 ", formatDate(record.endDate)), React.createElement("div", {
    className: "record-card-actions"
  }, historyButton(record)))))), result && (request.offset > 0 || result.nextOffset !== null) && React.createElement("div", {
    className: "table-footer"
  }, React.createElement("button", {
    className: "button secondary",
    disabled: !request.offset,
    onClick: () => setRequest({
      ...request,
      offset: request.offset - 50
    })
  }, "\u0E01\u0E48\u0E2D\u0E19\u0E2B\u0E19\u0E49\u0E32"), React.createElement("button", {
    className: "button secondary",
    disabled: result.nextOffset === null,
    onClick: () => setRequest({
      ...request,
      offset: result.nextOffset
    })
  }, "\u0E16\u0E31\u0E14\u0E44\u0E1B")));
}
function HistoryDialog({
  record,
  onClose
}) {
  const ref = useRef(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let active = true;
    if (!IS_LIVE) {
      setResult({
        records: [record],
        audit: []
      });
      return () => {
        active = false;
      };
    }
    getDocumentHistory({
      id: record.id
    }).then(data => {
      if (active) setResult(data);
    }).catch(reason => {
      if (active) setError(reason.message);
    });
    return () => {
      active = false;
    };
  }, [record]);
  const lifecycleLabel = value => ({
    active: 'รอบปัจจุบัน',
    renewed: 'ต่ออายุแล้ว',
    archived: 'ปิดแล้ว'
  })[value] || value || '—';
  const auditActionLabel = value => ({
    create: 'เพิ่มรายการ',
    update: 'แก้ไขรายการ',
    close: 'ปิดรายการ',
    renew: 'ต่ออายุเอกสาร'
  })[value] || value || 'กิจกรรม';
  const notificationLabel = status => ({
    accepted: 'ส่งอีเมลแล้ว',
    superseded: 'ข้ามรอบเก่า',
    cancelled: 'ยกเลิก',
    pending: 'รอส่ง',
    sending: 'กำลังส่ง',
    retry: 'รอลองใหม่',
    needs_review: 'ต้องตรวจสอบ',
    needs_fix: 'ต้องแก้ไข'
  })[status] || status;
  const formatAuditAt = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('th-TH-u-ca-gregory', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(date);
  };
  return React.createElement("dialog", {
    ref: ref,
    className: "record-dialog history-dialog",
    "aria-labelledby": "history-title",
    onCancel: onClose
  }, React.createElement("div", {
    className: "dialog-header"
  }, React.createElement("div", null, React.createElement("span", {
    className: "eyebrow"
  }, "DOCUMENT HISTORY"), React.createElement("h2", {
    id: "history-title"
  }, "\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23"), React.createElement("p", null, record.name, " \xB7 ", record.branch)), React.createElement("button", {
    className: "icon-button",
    "aria-label": "\u0E1B\u0E34\u0E14\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34",
    onClick: onClose
  }, React.createElement(Icon, {
    icon: X
  }))), React.createElement("div", {
    className: "dialog-body"
  }, !result && !error && React.createElement("p", {
    role: "status"
  }, "\u0E01\u0E33\u0E25\u0E31\u0E07\u0E42\u0E2B\u0E25\u0E14\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34\u2026"), error && React.createElement("div", {
    role: "alert",
    className: "form-error"
  }, React.createElement(Icon, {
    icon: TriangleAlert,
    size: 18
  }), error, React.createElement("button", {
    className: "text-button",
    onClick: () => {
      setError('');
      setResult(null);
      getDocumentHistory({
        id: record.id
      }).then(setResult).catch(reason => setError(reason.message));
    }
  }, "\u0E25\u0E2D\u0E07\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07")), result && React.createElement(React.Fragment, null, !IS_LIVE && React.createElement("p", {
    className: "muted"
  }, "\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E15\u0E31\u0E27\u0E2D\u0E22\u0E48\u0E32\u0E07\u0E41\u0E2A\u0E14\u0E07\u0E40\u0E09\u0E1E\u0E32\u0E30\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E19\u0E35\u0E49 \u0E44\u0E21\u0E48\u0E21\u0E35\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34\u0E01\u0E32\u0E23\u0E40\u0E1B\u0E25\u0E35\u0E48\u0E22\u0E19\u0E41\u0E1B\u0E25\u0E07"), React.createElement("div", {
    className: "history-list"
  }, result.records.map(item => React.createElement("article", {
    className: "history-item",
    key: item.id
  }, React.createElement("div", null, React.createElement("strong", null, item.name), React.createElement("span", {
    className: "history-lifecycle"
  }, lifecycleLabel(item.lifecycle))), React.createElement("p", null, item.detail, " \xB7 ", item.branch), (item.companyName || item.documentNumber) && React.createElement("small", null, item.companyName || 'ไม่ระบุบริษัท', item.documentNumber ? ` · เลขที่ ${item.documentNumber}` : ''), React.createElement("small", null, formatDate(item.startDate), " \u2013 ", formatDate(item.endDate), " \xB7 revision ", item.revision), result.notifications?.filter(job => job.documentId === item.id).map(job => React.createElement("small", {
    key: job.id
  }, job.recipientName ? `ชื่อผู้รับปัจจุบัน ${job.recipientName}` : "ไม่พบชื่อผู้รับ", " \xB7 \u0E23\u0E2D\u0E1A ", job.milestoneDays, " \u0E27\u0E31\u0E19 (", formatDate(job.dueDate), ") \xB7 ", notificationLabel(job.status)))))), result.audit.length > 0 && React.createElement(React.Fragment, null, React.createElement("h3", {
    className: "history-audit-heading"
  }, "\u0E01\u0E34\u0E08\u0E01\u0E23\u0E23\u0E21"), React.createElement("ul", {
    className: "history-audit"
  }, result.audit.map((item, index) => React.createElement("li", {
    key: `${item.at}-${index}`
  }, React.createElement("strong", null, auditActionLabel(item.action)), React.createElement("span", null, item.actor || 'ผู้ดูแล', " \xB7 ", formatAuditAt(item.at)))))))), React.createElement("div", {
    className: "dialog-footer"
  }, React.createElement("button", {
    className: "button secondary",
    onClick: onClose
  }, "\u0E1B\u0E34\u0E14")));
}
function HelpDialog({
  onClose
}) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  if (IS_LIVE) return React.createElement("dialog", {
    ref: ref,
    className: "help-dialog",
    "aria-labelledby": "live-help-title",
    onCancel: onClose
  }, React.createElement("div", {
    className: "dialog-header"
  }, React.createElement("h2", {
    id: "live-help-title"
  }, "\u0E01\u0E32\u0E23\u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E08\u0E23\u0E34\u0E07"), React.createElement("button", {
    className: "icon-button",
    "aria-label": "\u0E1B\u0E34\u0E14\u0E04\u0E33\u0E41\u0E19\u0E30\u0E19\u0E33",
    onClick: onClose
  }, React.createElement(Icon, {
    icon: X
  }))), React.createElement("div", {
    className: "dialog-body"
  }, React.createElement("p", null, "\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E2D\u0E48\u0E32\u0E19\u0E41\u0E25\u0E30\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E25\u0E07 Google Sheets \u0E15\u0E32\u0E21\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E17\u0E35\u0E48\u0E44\u0E14\u0E49\u0E23\u0E31\u0E1A\u0E2D\u0E19\u0E38\u0E0D\u0E32\u0E15 \u0E43\u0E0A\u0E49\u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E1B\u0E31\u0E08\u0E08\u0E38\u0E1A\u0E31\u0E19\u0E15\u0E32\u0E21\u0E40\u0E27\u0E25\u0E32\u0E44\u0E17\u0E22 \u0E01\u0E32\u0E23\u0E40\u0E1E\u0E34\u0E48\u0E21 \u0E41\u0E01\u0E49\u0E44\u0E02 \u0E41\u0E25\u0E30\u0E1B\u0E34\u0E14\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23\u0E08\u0E30\u0E2D\u0E31\u0E1B\u0E40\u0E14\u0E15\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E08\u0E23\u0E34\u0E07\u0E2B\u0E25\u0E31\u0E07\u0E1A\u0E31\u0E19\u0E17\u0E36\u0E01\u0E2A\u0E33\u0E40\u0E23\u0E47\u0E08"), React.createElement("p", null, "\u0E01\u0E32\u0E23\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E17\u0E32\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E15\u0E49\u0E2D\u0E07\u0E40\u0E1B\u0E34\u0E14\u0E41\u0E08\u0E49\u0E07\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E43\u0E19\u0E40\u0E2D\u0E01\u0E2A\u0E32\u0E23\u0E41\u0E25\u0E30\u0E40\u0E25\u0E37\u0E2D\u0E01\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A\u0E17\u0E35\u0E48\u0E40\u0E1B\u0E34\u0E14\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19 \u0E01\u0E32\u0E23\u0E2A\u0E48\u0E07\u0E15\u0E32\u0E21\u0E01\u0E33\u0E2B\u0E19\u0E14\u0E08\u0E30\u0E2D\u0E2D\u0E01\u0E08\u0E32\u0E01\u0E1A\u0E31\u0E0D\u0E0A\u0E35\u0E40\u0E08\u0E49\u0E32\u0E02\u0E2D\u0E07\u0E0A\u0E35\u0E15\u0E40\u0E2A\u0E21\u0E2D \u0E1B\u0E38\u0E48\u0E21\u0E42\u0E2B\u0E25\u0E14\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E43\u0E2B\u0E21\u0E48\u0E08\u0E30\u0E2D\u0E48\u0E32\u0E19\u0E15\u0E32\u0E23\u0E32\u0E07\u0E2D\u0E35\u0E01\u0E04\u0E23\u0E31\u0E49\u0E07")), React.createElement("div", {
    className: "dialog-footer"
  }, React.createElement("button", {
    className: "button primary",
    onClick: onClose
  }, "\u0E40\u0E02\u0E49\u0E32\u0E43\u0E08\u0E41\u0E25\u0E49\u0E27")));
  return React.createElement("dialog", {
    ref: ref,
    className: "help-dialog",
    "aria-labelledby": "help-title",
    onCancel: onClose,
    onClick: event => {
      if (event.target === event.currentTarget) onClose();
    }
  }, React.createElement("div", {
    className: "dialog-header"
  }, React.createElement("div", null, React.createElement("span", {
    className: "eyebrow"
  }, "PROTOTYPE GUIDE"), React.createElement("h2", {
    id: "help-title"
  }, "\u0E40\u0E01\u0E35\u0E48\u0E22\u0E27\u0E01\u0E31\u0E1A\u0E15\u0E49\u0E19\u0E41\u0E1A\u0E1A")), React.createElement("button", {
    className: "icon-button",
    "aria-label": "\u0E1B\u0E34\u0E14\u0E04\u0E33\u0E41\u0E19\u0E30\u0E19\u0E33",
    onClick: onClose
  }, React.createElement(Icon, {
    icon: X
  }))), React.createElement("div", {
    className: "dialog-body"
  }, React.createElement("p", null, "\u0E40\u0E0B\u0E2A\u0E0A\u0E31\u0E48\u0E19 2 \u0E43\u0E0A\u0E49\u0E15\u0E23\u0E27\u0E08\u0E2B\u0E19\u0E49\u0E32\u0E15\u0E32\u0E41\u0E25\u0E30\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E43\u0E0A\u0E49\u0E07\u0E32\u0E19\u0E14\u0E49\u0E27\u0E22\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E08\u0E33\u0E25\u0E2D\u0E07 12 \u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 \u0E27\u0E31\u0E19\u0E17\u0E35\u0E48\u0E2D\u0E49\u0E32\u0E07\u0E2D\u0E34\u0E07 06/05/2027"), React.createElement("div", {
    className: "help-feature"
  }, React.createElement(Icon, {
    icon: LayoutDashboard
  }), React.createElement("div", null, React.createElement("strong", null, "\u0E17\u0E14\u0E25\u0E2D\u0E07\u0E44\u0E14\u0E49\u0E15\u0E2D\u0E19\u0E19\u0E35\u0E49"), React.createElement("p", null, "\u0E14\u0E39 Dashboard \u0E01\u0E23\u0E2D\u0E07/\u0E04\u0E49\u0E19\u0E2B\u0E32 \u0E40\u0E1E\u0E34\u0E48\u0E21\u0E41\u0E25\u0E30\u0E41\u0E01\u0E49\u0E44\u0E02\u0E23\u0E32\u0E22\u0E01\u0E32\u0E23 \u0E40\u0E25\u0E37\u0E2D\u0E01\u0E23\u0E2D\u0E1A\u0E40\u0E15\u0E37\u0E2D\u0E19\u0E41\u0E25\u0E30\u0E1C\u0E39\u0E49\u0E23\u0E31\u0E1A \u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E23\u0E35\u0E40\u0E0B\u0E47\u0E15\u0E40\u0E21\u0E37\u0E48\u0E2D\u0E42\u0E2B\u0E25\u0E14\u0E43\u0E2B\u0E21\u0E48"))), React.createElement("div", {
    className: "help-feature"
  }, React.createElement(Icon, {
    icon: Users
  }), React.createElement("div", null, React.createElement("strong", null, "\u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E43\u0E0A\u0E48\u0E23\u0E30\u0E1A\u0E1A\u0E08\u0E23\u0E34\u0E07"), React.createElement("p", null, "\u0E0A\u0E37\u0E48\u0E2D\u0E1C\u0E39\u0E49\u0E14\u0E39\u0E41\u0E25\u0E40\u0E1B\u0E47\u0E19\u0E0A\u0E37\u0E48\u0E2D\u0E08\u0E33\u0E25\u0E2D\u0E07 \u0E22\u0E31\u0E07\u0E44\u0E21\u0E48\u0E44\u0E14\u0E49\u0E25\u0E07\u0E0A\u0E37\u0E48\u0E2D\u0E40\u0E02\u0E49\u0E32\u0E43\u0E0A\u0E49 \u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21 Google Sheets \u0E2B\u0E23\u0E37\u0E2D\u0E2A\u0E48\u0E07\u0E2D\u0E35\u0E40\u0E21\u0E25"))), React.createElement("div", {
    className: "help-feature"
  }, React.createElement(Icon, {
    icon: Info
  }), React.createElement("div", null, React.createElement("strong", null, "\u0E02\u0E31\u0E49\u0E19\u0E15\u0E2D\u0E19\u0E16\u0E31\u0E14\u0E44\u0E1B"), React.createElement("p", null, "\u0E40\u0E0A\u0E37\u0E48\u0E2D\u0E21\u0E23\u0E30\u0E1A\u0E1A\u0E41\u0E25\u0E30\u0E2A\u0E34\u0E17\u0E18\u0E34\u0E4C\u0E43\u0E19\u0E40\u0E0B\u0E2A\u0E0A\u0E31\u0E48\u0E19 3 \u0E08\u0E31\u0E14\u0E01\u0E32\u0E23\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25\u0E08\u0E23\u0E34\u0E07\u0E43\u0E19\u0E40\u0E0B\u0E2A\u0E0A\u0E31\u0E48\u0E19 4 \u0E15\u0E48\u0E2D\u0E2D\u0E32\u0E22\u0E38\u0E43\u0E19\u0E40\u0E0B\u0E2A\u0E0A\u0E31\u0E48\u0E19 5 \u0E41\u0E25\u0E30\u0E2D\u0E35\u0E40\u0E21\u0E25\u0E43\u0E19\u0E40\u0E0B\u0E2A\u0E0A\u0E31\u0E48\u0E19 6\u20137")))), React.createElement("div", {
    className: "dialog-footer"
  }, React.createElement("button", {
    className: "button primary",
    onClick: onClose
  }, "\u0E40\u0E02\u0E49\u0E32\u0E43\u0E08\u0E41\u0E25\u0E49\u0E27")));
}
createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode, null, React.createElement(App, null)));