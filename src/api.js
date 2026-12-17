import { DEMO_RECORDS } from './model.js';

// This adapter deliberately never falls back to demo data after a live failure.
export const IS_LIVE = globalThis.DOCDUE_MODE === 'live';

export const ATTACHMENT_TYPES = Object.freeze({
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});

const ATTACHMENT_TYPE_SET = new Set(Object.values(ATTACHMENT_TYPES));

export function sanitizeAttachmentName(name) {
  return typeof name === 'string' ? name.replace(/[\\/\u0000-\u001f\u007f]/g, '') : '';
}

export function isAllowedAttachment(name, mimeType) {
  const safeName = sanitizeAttachmentName(name);
  if (!safeName || safeName.length > 200) return false;
  const pdf = /\.pdf$/i.test(safeName);
  const docx = /\.docx$/i.test(safeName);
  if (!pdf && !docx) return false;
  if (mimeType === '' || mimeType === undefined || mimeType === null) return true;
  if (!ATTACHMENT_TYPE_SET.has(mimeType)) return false;
  return mimeType === ATTACHMENT_TYPES.pdf ? pdf : docx;
}

function attachmentError() {
  const error = new Error(WRITE_ERRORS.ATTACHMENT_INVALID);
  error.code = 'ATTACHMENT_INVALID';
  return error;
}

export function safeAppUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch (_) {
    return '';
  }
}

const WRITE_ERRORS = {
  DATA_LIMIT: 'พื้นที่บันทึกข้อมูลเต็ม กรุณาติดต่อผู้ดูแล',
  CONFLICT: 'ข้อมูลรายการเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุดก่อนแก้ไข',
  NOT_FOUND: 'ไม่พบรายการนี้แล้ว กรุณาโหลดข้อมูลล่าสุด',
  VALIDATION_FAILED: 'ข้อมูลไม่ผ่านการตรวจสอบ กรุณาตรวจสอบช่องที่กรอก',
  DOCUMENT_RECOVERY_CONFLICT: 'ข้อมูลเอกสารขัดแย้ง กรุณาให้เจ้าของชีตตรวจการบันทึกที่ค้าง',
  RECIPIENT_RECOVERY_CONFLICT: 'ข้อมูลผู้รับขัดแย้ง กรุณาให้เจ้าของชีตตรวจสอบและแก้ไขรายการผู้รับที่บันทึกค้าง',
  RECIPIENT_WRITE_DISCARDED: 'เจ้าของชีตเลือกเก็บข้อมูลผู้รับเดิมไว้แล้ว กรุณาโหลดข้อมูลล่าสุด',
  DUPLICATE_DOCUMENT_NUMBER: 'เลขที่เอกสารนี้ถูกใช้แล้ว กรุณาระบุเลขอื่น',
  DUPLICATE_RECIPIENT_EMAIL: 'อีเมลนี้ถูกใช้กับผู้รับคนอื่นแล้ว กรุณาใช้อีเมลอื่น',
  REQUEST_REUSED: 'คำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว กรุณาโหลดข้อมูลล่าสุด',
  BUSY: 'ระบบกำลังบันทึกข้อมูลอื่น กรุณาลองอีกครั้ง',
  WRITE_FAILED: 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองอีกครั้ง',
  ACCESS_DENIED: 'บัญชีนี้ไม่มีสิทธิ์บันทึกข้อมูล',
  CONFIG_REQUIRED: 'ผู้ดูแลต้องตั้งค่าการเชื่อมต่อก่อนใช้งาน',
  DEPLOYMENT_INVALID: 'การตั้งค่า Web App ไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
  SCHEMA_INVALID: 'โครงสร้างตารางไม่ตรงกับระบบ กรุณาติดต่อผู้ดูแล',
  TIMEZONE_INVALID: 'เขตเวลาฐานข้อมูลไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
  DATA_INVALID: 'พบข้อมูลที่ไม่ถูกต้องในตาราง กรุณาติดต่อผู้ดูแล',
  ATTACHMENT_INVALID: 'กรุณาเลือกไฟล์ PDF หรือ DOCX ที่ถูกต้อง ขนาดไม่เกิน 5 MiB',
  ATTACHMENT_CONFIG_REQUIRED: 'ผู้ดูแลยังไม่ได้ตั้งค่าบริการไฟล์แนบ',
  ATTACHMENT_UNAVAILABLE: 'ยังยืนยันผลจากบริการไฟล์แนบไม่ได้ กรุณาลองคำขอเดิม',
  MAIL_CONFIG_REQUIRED: 'บัญชีเจ้าของชีตยังไม่ได้อนุญาตสิทธิ์ส่งอีเมล',
  MAIL_QUOTA_EXCEEDED: 'โควตาการส่งอีเมลของบัญชีเจ้าของชีตหมดสำหรับวันนี้',
  MAIL_TEST_QUEUE_UNAVAILABLE: 'คิวทดสอบยังไม่พร้อม กรุณาให้เจ้าของชีตตรวจ Trigger',
  MAIL_TEST_ALREADY_QUEUED: 'ผู้รับนี้มีคำขอทดสอบรอส่งอยู่',
  MAIL_TEST_OWNER_REVIEW: 'ให้เจ้าของชีตตรวจผลคำขอก่อนหน้าก่อนส่งทดสอบอีกครั้ง',
  MAIL_TEST_REJECTED: 'ระบบหยุดคำขอก่อนส่งอีเมล กรุณาให้เจ้าของชีตตรวจคิว',
  RECIPIENT_UNAVAILABLE: 'ผู้รับนี้ไม่มีอยู่หรือปิดใช้งานแล้ว',
  RECIPIENT_CHANGED: 'ข้อมูลผู้รับเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่และเลือกผู้รับอีกครั้ง',
  MAIL_RESULT_UNKNOWN: 'ยังยืนยันผลส่งอีเมลทดสอบไม่ได้ กรุณาตรวจกล่องจดหมายก่อนส่งใหม่',
  MAIL_SEND_FAILED: 'ส่งอีเมลทดสอบไม่สำเร็จ กรุณาให้เจ้าของชีตตรวจการตั้งค่า',
};

function defaultTimeoutMs(fallback = 30000) {
  const override = globalThis.DOCDUE_TIMEOUT_MS;
  return Number.isSafeInteger(override) && override > 0 ? override : fallback;
}

function callServer(method, payload, { run = globalThis.google?.script?.run, timeoutMs = defaultTimeoutMs(30000), timeoutMessage, failureMessage } = {}) {
  if (!run) return Promise.reject(new Error('ไม่พบการเชื่อมต่อ Apps Script'));
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (handler, value) => { if (settled) return; settled = true; clearTimeout(timer); handler(value); };
    const timer = setTimeout(() => {
      const error = new Error(timeoutMessage || 'การเชื่อมต่อล่าช้า อาจบันทึกข้อมูลแล้ว ให้ลองส่งคำขอเดิมอีกครั้ง หรือออกจากฟอร์มเพื่อโหลดข้อมูลใหม่');
      error.uncertain = true;
      finish(reject, error);
    }, timeoutMs);
    try {
      run.withSuccessHandler(value => finish(resolve, value))
        .withFailureHandler(() => {
          const error = new Error(failureMessage || 'ติดต่อ Apps Script ไม่สำเร็จ อาจบันทึกข้อมูลแล้ว ให้ลองส่งคำขอเดิมอีกครั้ง หรือออกจากฟอร์มเพื่อโหลดข้อมูลใหม่');
          error.uncertain = true;
          finish(reject, error);
        })[method](payload);
    } catch (_) {
      const error = new Error('เริ่มคำขอ Apps Script ไม่สำเร็จ');
      finish(reject, error);
    }
  });
}

const LIVE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function malformedWriteError() {
  const error = new Error('ข้อมูลตอบกลับหลังบันทึกไม่ครบ อาจบันทึกข้อมูลแล้ว ให้ลองส่งคำขอเดิมอีกครั้ง หรือโหลดข้อมูลล่าสุด');
  error.code = 'MALFORMED_RESPONSE';
  error.uncertain = true;
  return error;
}

function isFullBootstrapData(data) {
  return Boolean(data && data.mode === 'live' && data.readOnly === false && Array.isArray(data.records) && Array.isArray(data.branches) && Array.isArray(data.recipients) && typeof data.user?.email === 'string' && LIVE_DATE_PATTERN.test(data.today));
}

function isValidDeltaRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return false;
  if (typeof record.id !== 'string' || !record.id) return false;
  if (!Number.isSafeInteger(record.revision) || record.revision < 1) return false;
  if (record.expiryMode !== undefined && record.expiryMode !== 'dated' && record.expiryMode !== 'undated') return false;
  if (record.expiryMode === 'undated' && record.endDate !== undefined && record.endDate !== '') return false;
  if (record.expiryMode === 'dated' && record.endDate !== undefined && !LIVE_DATE_PATTERN.test(record.endDate)) return false;
  return true;
}

function isValidDeltaData(data, operations) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (data.mode !== 'live' || !LIVE_DATE_PATTERN.test(data.today) || typeof data.serverTime !== 'number' || !Number.isFinite(data.serverTime)) return false;
  if (!operations.includes(data.operation)) return false;
  if (data.operation === 'recipient-create' || data.operation === 'recipient-update') {
    const recipient = data.recipient;
    return Boolean(recipient && typeof recipient === 'object' && !Array.isArray(recipient) &&
      typeof recipient.id === 'string' && recipient.id &&
      typeof recipient.name === 'string' &&
      typeof recipient.active === 'boolean' &&
      typeof recipient.emailConfigured === 'boolean' &&
      typeof recipient.version === 'string' && /^[0-9a-f]{64}$/.test(recipient.version));
  }
  if (!Number.isSafeInteger(data.revision) || data.revision < 0) return false;
  if (!Array.isArray(data.records) || data.records.length > 1 || !data.records.every(isValidDeltaRecord)) return false;
  if (data.operation === 'close') {
    return data.record === null && data.records.length === 0 && typeof data.removedId === 'string' && data.removedId.length > 0;
  }
  if (data.operation === 'renew') {
    return typeof data.previousId === 'string' && data.previousId.length > 0 &&
      ((data.record === null && data.records.length === 0) || isValidDeltaRecord(data.record));
  }
  if (data.operation === 'create' || data.operation === 'update') {
    return data.record === null || isValidDeltaRecord(data.record);
  }
  return false;
}

function readWriteResponse(response, allowedOperations) {
  if (!response?.ok) {
    const code = response?.error?.code || 'WRITE_FAILED';
    const table = response?.error?.table;
    const capacityError = code === 'DATA_LIMIT' && (table === 'Documents' || table === 'AuditLog' || table === 'Recipients');
    const error = new Error(capacityError ? `ชีต ${table} เต็ม กรุณาติดต่อผู้ดูแล` : WRITE_ERRORS[code] || WRITE_ERRORS.WRITE_FAILED);
    error.code = code;
    const definitelyUncommitted = new Set(['CONFLICT', 'NOT_FOUND', 'VALIDATION_FAILED', 'DUPLICATE_DOCUMENT_NUMBER', 'DUPLICATE_RECIPIENT_EMAIL', 'DOCUMENT_RECOVERY_CONFLICT', 'RECIPIENT_RECOVERY_CONFLICT', 'RECIPIENT_WRITE_DISCARDED', 'RECIPIENT_CHANGED', 'REQUEST_REUSED', 'BUSY', 'ACCESS_DENIED', 'CONFIG_REQUIRED', 'DEPLOYMENT_INVALID', 'SCHEMA_INVALID', 'TIMEZONE_INVALID', 'DATA_LIMIT', 'ATTACHMENT_INVALID', 'ATTACHMENT_CONFIG_REQUIRED']);
    if (!definitelyUncommitted.has(code) || (capacityError && response.error.pending === true)) error.uncertain = true;
    throw error;
  }
  const data = response.data;
  if (isFullBootstrapData(data)) return data;
  if (typeof data?.operation === 'string' && isValidDeltaData(data, allowedOperations)) return data;
  throw malformedWriteError();
}

function readFileBase64(file) {
  if (typeof FileReader === 'function') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const comma = result.indexOf(',');
        if (comma < 0) { reject(new Error('อ่านไฟล์จากเครื่องไม่สำเร็จ กรุณาเลือกไฟล์อีกครั้ง')); return; }
        resolve(result.slice(comma + 1));
      };
      reader.onerror = reader.onabort = () => reject(new Error('อ่านไฟล์จากเครื่องไม่สำเร็จ กรุณาเลือกไฟล์อีกครั้ง'));
      reader.readAsDataURL(file);
    });
  }
  if (typeof file?.arrayBuffer === 'function') {
    return file.arrayBuffer().then(async buffer => {
      const bytes = new Uint8Array(buffer);
      const chunks = [];
      const chunkSize = 16384;
      for (let start = 0; start < bytes.length; start += chunkSize) {
        const end = Math.min(bytes.length, start + chunkSize);
        let binary = '';
        for (let index = start; index < end; index += 1) binary += String.fromCharCode(bytes[index]);
        chunks.push(binary);
        if (end < bytes.length) await new Promise(resolve => setTimeout(resolve, 0));
      }
      return btoa(chunks.join(''));
    });
  }
  return Promise.reject(new Error('อ่านไฟล์จากเครื่องไม่สำเร็จ กรุณาเลือกไฟล์อีกครั้ง'));
}

export async function decodeBase64(base64) {
  if (typeof globalThis.fetch === 'function') {
    try {
      const response = await globalThis.fetch(`data:application/octet-stream;base64,${base64}`);
      if (response?.ok) return new Uint8Array(await response.arrayBuffer());
    } catch (_) {}
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  const chunkSize = 65536;
  for (let start = 0; start < binary.length; start += chunkSize) {
    const end = Math.min(binary.length, start + chunkSize);
    for (let index = start; index < end; index += 1) bytes[index] = binary.charCodeAt(index);
    if (end < binary.length) await new Promise(resolve => setTimeout(resolve, 0));
  }
  return bytes;
}

export async function encodeAttachment(attachment) {
  if (!attachment) return undefined;
  if (attachment.action === 'remove') return { action: 'remove' };
  if (attachment.action === 'replace') {
    if (typeof attachment.base64 === 'string' && typeof attachment.name === 'string') {
      const name = isAllowedAttachment(attachment.name, '') ? sanitizeAttachmentName(attachment.name) : '';
      if (!name) throw attachmentError();
      return { action: 'replace', name, base64: attachment.base64 };
    }
    const file = attachment.file;
    const name = isAllowedAttachment(file?.name, file?.type) ? sanitizeAttachmentName(file.name) : '';
    if (!name) throw attachmentError();
    const base64 = await readFileBase64(file);
    return { action: 'replace', name, base64 };
  }
  return undefined;
}

export async function saveDocument({ requestId, record, attachment }, options = {}) {
  const change = await encodeAttachment(attachment);
  const serverOptions = change?.action === 'replace' && options.timeoutMs === undefined
    ? { ...options, timeoutMs: defaultTimeoutMs(90000) }
    : options;
  return readWriteResponse(await callServer('saveDocument', { requestId, record, ...(change ? { attachment: change } : {}) }, serverOptions), ['create', 'update']);
}

export async function openDocumentAttachment(id, options = {}) {
  const serverOptions = options.timeoutMs === undefined ? { ...options, timeoutMs: defaultTimeoutMs(90000) } : options;
  let response;
  try {
    response = await callServer('openDocumentAttachment', { id }, serverOptions);
  } catch (_) {
    throw new Error('เปิดไฟล์แนบไม่สำเร็จ กรุณาลองอีกครั้ง');
  }
  if (response?.error?.code === 'ACCESS_DENIED') throw new Error('บัญชีนี้ไม่มีสิทธิ์เปิดไฟล์แนบ');
  if (response?.error?.code === 'NOT_FOUND') throw new Error('ไม่พบไฟล์แนบนี้หรือรายการถูกนำออกแล้ว');
  const file = response?.data;
  if (!response?.ok || typeof file?.name !== 'string' || typeof file.base64 !== 'string' || file.base64.length > 6990508 ||
      file.base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(file.base64) ||
      !['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(file.mimeType)) {
    throw new Error('เปิดไฟล์แนบไม่สำเร็จ กรุณาตรวจสอบว่าไฟล์ยังอยู่หรือแจ้งผู้ดูแล');
  }
  try {
    const bytes = await decodeBase64(file.base64);
    return { name: file.name, blob: new Blob([bytes], { type: file.mimeType }) };
  } catch (_) {
    throw new Error('เปิดไฟล์แนบไม่สำเร็จ กรุณาตรวจสอบว่าไฟล์ยังอยู่หรือแจ้งผู้ดูแล');
  }
}

export async function closeDocument({ requestId, id, revision, closeNote }, options = {}) {
  return readWriteResponse(await callServer('closeDocument', { requestId, id, revision, ...(closeNote === undefined ? {} : { closeNote }) }, options), ['close']);
}

export async function renewDocument({ requestId, id, revision, record, attachment }, options = {}) {
  const change = await encodeAttachment(attachment);
  const serverOptions = change?.action === 'replace' && options.timeoutMs === undefined
    ? { ...options, timeoutMs: defaultTimeoutMs(90000) }
    : options;
  return readWriteResponse(await callServer('renewDocument', { requestId, id, revision, record, ...(change ? { attachment: change } : {}) }, serverOptions), ['renew']);
}

export async function listArchivedDocuments({ search, offset }, options = {}) {
  const failureMessage = 'โหลดรายการที่ปิดแล้วไม่สำเร็จ กรุณาลองใหม่';
  const response = await callServer('listArchivedDocuments', { search, offset }, options)
    .catch(() => { throw new Error(failureMessage); });
  if (!response?.ok) {
    const code = response?.error?.code;
    throw new Error(code === 'ACCESS_DENIED' ? 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงรายการที่ปิดแล้ว' : failureMessage);
  }
  const data = response.data;
  const validOffset = data?.nextOffset === null || (Number.isSafeInteger(data?.nextOffset) && data.nextOffset === offset + 50);
  const validTotal = data?.total === undefined || (Number.isSafeInteger(data.total) && data.total >= 0);
  if (!validOffset || !validTotal || !Array.isArray(data?.records) || data.records.length > 50 || data.records.some(record =>
    !record || ['id', 'name', 'branch'].some(key => typeof record[key] !== 'string' || !record[key]) || typeof record.detail !== 'string' ||
    (record.expiryMode === 'undated' ? record.endDate !== '' : typeof record.endDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(record.endDate)) ||
    ['companyName', 'documentNumber', 'closeNote', 'closedAt'].some(key => record[key] !== undefined && typeof record[key] !== 'string')
  )) throw new Error(failureMessage);
  return data;
}

export async function getDocumentHistory({ id }, { run = globalThis.google?.script?.run, timeoutMs = defaultTimeoutMs(30000) } = {}) {
  let response;
  try {
    response = await callServer('getDocumentHistory', { id }, { run, timeoutMs });
  } catch (cause) {
    const error = new Error('อ่านประวัติเอกสารไม่สำเร็จ กรุณาลองใหม่');
    if (cause?.code) error.code = cause.code;
    throw error;
  }
  if (!response?.ok) {
    const error = new Error(response?.error?.code === 'ACCESS_DENIED' ? 'บัญชีนี้ไม่มีสิทธิ์อ่านประวัติเอกสาร' : 'อ่านประวัติเอกสารไม่สำเร็จ กรุณาลองใหม่');
    error.code = response?.error?.code || 'READ_FAILED';
    throw error;
  }
  const data = response.data;
  if (!Array.isArray(data?.records) || !Array.isArray(data?.audit)) throw new Error('ข้อมูลประวัติที่ได้รับไม่ครบถ้วน');
  return data;
}

export async function saveRecipient(request, options = {}) {
  return readWriteResponse(await callServer('saveRecipient', request, options), ['recipient-create', 'recipient-update']);
}

export async function sendEmailTest({ requestId, recipientId, recipientVersion, acknowledgeUncertainRequestId, statusOnly }, options = {}) {
  const request = { requestId, recipientId, recipientVersion, ...(acknowledgeUncertainRequestId ? { acknowledgeUncertainRequestId } : {}), ...(statusOnly ? { statusOnly: true } : {}) };
  const serverOptions = statusOnly
    ? { ...options, timeoutMessage: 'ตรวจสถานะการส่งอีเมลล่าช้า กรุณากดตรวจสถานะอีกครั้ง', failureMessage: 'ติดต่อ Apps Script เพื่อตรวจสถานะไม่สำเร็จ กรุณากดตรวจสถานะอีกครั้ง' }
    : options;
  const response = await callServer('sendEmailTest', request, serverOptions);
  if (!response?.ok) {
    const code = response?.error?.code || 'MAIL_SEND_FAILED';
    const error = new Error(WRITE_ERRORS[code] || WRITE_ERRORS.MAIL_SEND_FAILED);
    error.code = code;
    if (/^[0-9a-f-]{36}$/i.test(response?.error?.pendingRequestId || '')) error.pendingRequestId = response.error.pendingRequestId;
    const definitelyRejected = new Set(['VALIDATION_FAILED', 'ACCESS_DENIED', 'CONFIG_REQUIRED', 'DEPLOYMENT_INVALID', 'SCHEMA_INVALID', 'TIMEZONE_INVALID', 'BUSY', 'DATA_LIMIT', 'REQUEST_REUSED', 'MAIL_CONFIG_REQUIRED', 'MAIL_QUOTA_EXCEEDED', 'RECIPIENT_UNAVAILABLE', 'RECIPIENT_CHANGED', 'RECIPIENT_RECOVERY_CONFLICT', 'MAIL_TEST_QUEUE_UNAVAILABLE', 'MAIL_TEST_ALREADY_QUEUED', 'MAIL_TEST_OWNER_REVIEW', 'MAIL_TEST_REJECTED', 'NOT_FOUND']);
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

export async function loadBootstrap({ mode = IS_LIVE ? 'live' : 'demo', run = globalThis.google?.script?.run, timeoutMs = defaultTimeoutMs(30000) } = {}) {
  if (mode === 'demo') {
    return { mode: 'demo', today: '2027-05-06', user: { name: 'ผู้ดูแล A', email: '' }, isOwner: true, branches: ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'], recipients: [{ id: 'a', name: 'ผู้ดูแล A' }, { id: 'b', name: 'ผู้ดูแล B' }], recipientSettings: [], records: structuredClone(DEMO_RECORDS), readOnly: false };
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
  if (data?.mode !== 'live' || !Array.isArray(data.records) || !Array.isArray(data.branches) || !Array.isArray(data.recipients) || typeof data.user?.email !== 'string' || typeof data.isOwner !== 'boolean' || !LIVE_DATE_PATTERN.test(data.today) || typeof data.readOnly !== 'boolean') throw new Error('ข้อมูลตอบกลับไม่ครบถ้วน กรุณาติดต่อผู้ดูแล');
  return data;
}

export async function getSystemHealth({ mode, run = globalThis.google?.script?.run, timeoutMs = defaultTimeoutMs(30000) } = {}) {
  const resolvedMode = mode || ((IS_LIVE || run) ? 'live' : 'demo');
  if (resolvedMode === 'demo') {
    const today = '2027-05-06';
    return {
      mode: 'demo', serverTime: Date.now(), today,
      notificationHealth: { available: true, today, runState: 'finished', triggerConfigured: false, sentToday: 0, needsReview: 0, needsFix: 0, pending: 0 },
      storageHealth: {
        available: true, limit: 10000, warnPercent: 75, alertPercent: 90, maxPercent: 0, maxTable: 'Documents',
        tables: { Documents: { used: 0, limit: 10000, percent: 0 }, AuditLog: { used: 0, limit: 10000, percent: 0 }, NotificationJobs: { used: 0, limit: 10000, percent: 0 } },
        autoArchive: { enabled: true, retentionDays: 365, pressurePercent: 75, pressureRetentionDays: 90, lastCheckedDay: '', lastRunDay: '', lastRunAt: '', lastArchivedTotal: 0, lastPrunedParts: 0, lastArchiveName: '', lastStatus: 'idle', lastErrorCode: '', remaining: 0 },
      },
    };
  }
  if (resolvedMode !== 'live' || !run) throw new Error('ต้องเปิดผ่าน URL ของ Apps Script Web App เพื่ออ่านสถานะระบบ');
  let response;
  try {
    response = await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => finish(reject, new Error('การเชื่อมต่อใช้เวลานาน กรุณาลองโหลดสถานะระบบอีกครั้ง')), timeoutMs);
      const finish = (handler, value) => { if (settled) return; settled = true; clearTimeout(timer); handler(value); };
      try {
        run.withSuccessHandler(value => finish(resolve, value))
          .withFailureHandler(() => finish(reject, new Error('ติดต่อ Apps Script เพื่ออ่านสถานะระบบไม่สำเร็จ กรุณาลองอีกครั้ง')))
          .getSystemHealth();
      } catch (_) {
        clearTimeout(timer);
        finish(reject, new Error('เริ่มการเชื่อมต่อ Apps Script ไม่สำเร็จ'));
      }
    });
  } catch (cause) {
    throw cause instanceof Error ? cause : new Error('อ่านสถานะระบบไม่สำเร็จ');
  }
  if (!response?.ok) {
    const code = response?.error?.code;
    const messages = {
      ACCESS_DENIED: 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงสถานะระบบ กรุณาใช้บัญชี Google ที่ผู้ดูแลอนุญาต',
      CONFIG_REQUIRED: 'ผู้ดูแลต้องตั้งค่าการเชื่อมต่อก่อนใช้งาน',
      DEPLOYMENT_INVALID: 'การตั้งค่า Web App ไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
      SCHEMA_INVALID: 'โครงสร้างตารางไม่ตรงกับระบบ กรุณาติดต่อผู้ดูแล',
      TIMEZONE_INVALID: 'เขตเวลาฐานข้อมูลไม่ถูกต้อง กรุณาติดต่อผู้ดูแล',
      DATA_INVALID: 'พบข้อมูลที่ไม่ถูกต้องในตาราง กรุณาติดต่อผู้ดูแล',
    };
    const error = new Error(messages[code] || 'อ่านสถานะระบบไม่สำเร็จ กรุณาลองใหม่หรือติดต่อผู้ดูแล');
    error.code = code || 'READ_FAILED';
    throw error;
  }
  const data = response.data;
  if (!data || data.mode !== 'live' || !LIVE_DATE_PATTERN.test(data.today) || typeof data.serverTime !== 'number' || !Number.isFinite(data.serverTime) ||
      !data.notificationHealth || typeof data.notificationHealth !== 'object' || Array.isArray(data.notificationHealth) ||
      !data.storageHealth || typeof data.storageHealth !== 'object' || Array.isArray(data.storageHealth) ||
      typeof data.notificationHealth.available !== 'boolean' || typeof data.storageHealth.available !== 'boolean') {
    throw new Error('ข้อมูลสถานะระบบตอบกลับไม่ครบถ้วน กรุณาลองใหม่');
  }
  return data;
}
