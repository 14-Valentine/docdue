// This adapter deliberately never falls back to demo data after a live failure.
export const IS_LIVE = globalThis.DOCDUE_MODE === 'live';

const WRITE_ERRORS = {
  CONFLICT: 'ข้อมูลรายการเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนแก้ไข',
  NOT_FOUND: 'ไม่พบรายการนี้แล้ว กรุณาโหลดข้อมูลล่าสุด',
  VALIDATION_FAILED: 'ข้อมูลไม่ผ่านการตรวจสอบ กรุณาตรวจสอบช่องที่กรอก',
  REQUEST_REUSED: 'คำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว กรุณาโหลดข้อมูลล่าสุด',
  BUSY: 'ระบบกำลังบันทึกข้อมูลอื่น กรุณาลองอีกครั้ง',
  WRITE_FAILED: 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง',
  ACCESS_DENIED: 'บัญชีนี้ไม่มีสิทธิ์บันทึกข้อมูล',
  LINE_CONFIG_REQUIRED: 'ผู้ดูแลยังไม่ได้ตั้งค่า LINE channel access token',
  RECIPIENT_UNAVAILABLE: 'ผู้รับนี้ไม่มีอยู่หรือปิดใช้งานแล้ว',
  RECIPIENT_CHANGED: 'ข้อมูลผู้รับเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่และเลือกผู้รับอีกครั้ง',
  LINE_REQUEST_REJECTED: 'LINE ปฏิเสธคำขอ ตรวจสอบ LINE user ID และสถานะเพื่อนกับ OA',
  LINE_AUTH_FAILED: 'LINE ปฏิเสธ channel access token กรุณาให้ผู้ดูแลตรวจการตั้งค่า',
  LINE_PERMISSION_DENIED: 'ช่องทาง LINE ไม่มีสิทธิ์ส่งถึงผู้รับนี้',
  LINE_QUOTA_EXCEEDED: 'โควตา LINE ไม่พอหรือถึงขีดจำกัด กรุณาตรวจสอบก่อนลองอีกครั้ง',
  LINE_RESULT_UNKNOWN: 'ยังยืนยันผลส่งทดสอบไม่ได้ กรุณาตรวจแชต LINE ก่อนส่งใหม่',
  LINE_SEND_FAILED: 'ส่งข้อความทดสอบไม่สำเร็จ กรุณาให้ผู้ดูแลตรวจการตั้งค่า LINE',
};

function callServer(method, payload, { run = globalThis.google?.script?.run, timeoutMs = 30000 } = {}) {
  if (!run) return Promise.reject(new Error('ไม่พบการเชื่อมต่อ Apps Script'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (handler, value) => { if (settled) return; settled = true; clearTimeout(timer); handler(value); };
    const timer = setTimeout(() => {
      const error = new Error('การเชื่อมต่อล่าช้า อาจบันทึกข้อมูลแล้ว ให้ลองส่งคำขอเดิมอีกครั้ง หรือออกจากฟอร์มเพื่อโหลดข้อมูลใหม่');
      error.uncertain = true;
      finish(reject, error);
    }, timeoutMs);
    try {
      run.withSuccessHandler(value => finish(resolve, value))
        .withFailureHandler(() => {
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
    const error = new Error(WRITE_ERRORS[code] || WRITE_ERRORS.WRITE_FAILED);
    error.code = code;
    const definitelyUncommitted = new Set(['CONFLICT', 'NOT_FOUND', 'VALIDATION_FAILED', 'REQUEST_REUSED', 'ACCESS_DENIED', 'CONFIG_REQUIRED', 'DEPLOYMENT_INVALID', 'DATA_LIMIT']);
    if (!definitelyUncommitted.has(code)) error.uncertain = true;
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

export async function saveDocument({ requestId, record }, options = {}) {
  return readWriteResponse(await callServer('saveDocument', { requestId, record }, options));
}

export async function closeDocument({ requestId, id, revision }, options = {}) {
  return readWriteResponse(await callServer('closeDocument', { requestId, id, revision }, options));
}

export async function renewDocument({ requestId, id, revision, record }, options = {}) {
  return readWriteResponse(await callServer('renewDocument', { requestId, id, revision, record }, options));
}

export async function getDocumentHistory({ id }, { run = globalThis.google?.script?.run, timeoutMs = 30000 } = {}) {
  let response;
  try {
    response = await callServer('getDocumentHistory', { id }, { run, timeoutMs });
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

export async function saveRecipient(request, options = {}) {
  return readWriteResponse(await callServer('saveRecipient', request, options));
}

export async function sendLineTest({ requestId, recipientId, recipientVersion, acknowledgeUncertainRequestId }, options = {}) {
  const request = { requestId, recipientId, recipientVersion, ...(acknowledgeUncertainRequestId ? { acknowledgeUncertainRequestId } : {}) };
  const response = await callServer('sendLineTest', request, options);
  if (!response?.ok) {
    const code = response?.error?.code || 'LINE_SEND_FAILED';
    const error = new Error(WRITE_ERRORS[code] || WRITE_ERRORS.LINE_SEND_FAILED);
    error.code = code;
    if (/^[0-9a-f-]{36}$/i.test(response?.error?.pendingRequestId || '')) error.pendingRequestId = response.error.pendingRequestId;
    const definitelyRejected = new Set(['VALIDATION_FAILED', 'ACCESS_DENIED', 'CONFIG_REQUIRED', 'DEPLOYMENT_INVALID', 'LINE_CONFIG_REQUIRED', 'RECIPIENT_UNAVAILABLE', 'RECIPIENT_CHANGED', 'LINE_REQUEST_REJECTED', 'LINE_AUTH_FAILED', 'LINE_PERMISSION_DENIED', 'LINE_QUOTA_EXCEEDED']);
    if (!definitelyRejected.has(code)) error.uncertain = true;
    throw error;
  }
  if (response.data?.accepted !== true) {
    const error = new Error('ข้อมูลยืนยันผลส่งทดสอบไม่ครบ กรุณาตรวจแชต LINE ก่อนส่งใหม่');
    error.code = 'MALFORMED_RESPONSE';
    error.uncertain = true;
    throw error;
  }
  return response.data;
}

export async function loadBootstrap({ mode = IS_LIVE ? 'live' : 'demo', run = globalThis.google?.script?.run, timeoutMs = 30000 } = {}) {
  if (mode === 'demo') {
    const { DEMO_RECORDS } = await import('./model.js');
    return { mode: 'demo', today: '2027-05-06', user: { name: 'ผู้ดูแล A', email: '' }, branches: ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'], recipients: [{ id: 'a', name: 'ผู้ดูแล A' }, { id: 'b', name: 'ผู้ดูแล B' }], recipientSettings: [], records: structuredClone(DEMO_RECORDS), readOnly: false, lineEnabled: false };
  }
  if (mode !== 'live' || !run) throw new Error('ต้องเปิดผ่าน URL ของ Apps Script Web App เพื่ออ่านข้อมูลจริง');
  const response = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('การเชื่อมต่อใช้เวลานาน กรุณาลองโหลดข้อมูลอีกครั้ง')), timeoutMs);
    const finish = handler => value => { clearTimeout(timer); handler(value); };
    try {
      run.withSuccessHandler(finish(resolve)).withFailureHandler(finish(() => reject(new Error('ติดต่อ Apps Script ไม่สำเร็จ กรุณาตรวจบัญชีและสิทธิ์แล้วลองอีกครั้ง')))).getBootstrap();
    } catch (_) { clearTimeout(timer); reject(new Error('เริ่มการเชื่อมต่อ Apps Script ไม่สำเร็จ')); }
  });
  if (!response?.ok) {
    const messages = {
      ACCESS_DENIED: 'บัญชีนี้ไม่มีสิทธิ์เข้าถึง กรุณาใช้บัญชี Google ที่ผู้ดูแลอนุญาต',
      CONFIG_REQUIRED: 'ผู้ดูแลต้องตั้งค่าการเชื่อมต่อก่อนใช้งาน',
      DEPLOYMENT_INVALID: 'การตั้งค่า Web App ไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
      SCHEMA_INVALID: 'โครงสร้างตารางไม่ตรงกับระบบ กรุณาติดต่อผู้ดูแล',
      TIMEZONE_INVALID: 'เขตเวลาฐานข้อมูลไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
      DATA_INVALID: 'พบข้อมูลที่ไม่ถูกต้องในตาราง กรุณาติดต่อผู้ดูแล',
    };
    throw new Error(messages[response?.error?.code] || 'อ่านข้อมูล Google Sheets ไม่สำเร็จ กรุณาลองใหม่หรือติดต่อผู้ดูแล');
  }
  const data = response.data;
  if (data?.mode !== 'live' || !Array.isArray(data.records) || !Array.isArray(data.branches) || !Array.isArray(data.recipients) || typeof data.user?.email !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.today) || typeof data.readOnly !== 'boolean') throw new Error('ข้อมูลตอบกลับไม่ครบถ้วน กรุณาติดต่อผู้ดูแล');
  return data;
}
