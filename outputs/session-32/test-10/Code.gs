// TEST PROJECT ONLY — 10:00–11:00 Asia/Bangkok
// DocDue storage and notifications. Private Apps Script functions end in _.
var DOCDUE_TIMEZONE_ = 'Asia/Bangkok';
var DOCDUE_ROW_LIMIT_ = 10000;
var DOCDUE_DAY_MS_ = 24 * 60 * 60 * 1000;
// Leave time for Apps Script to persist a durable outcome before its execution limit.
var DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 5 * 60 * 1000;
var DOCDUE_TRIGGER_PROPERTY_ = 'DOCDUE_NOTIFICATION_TRIGGER_UID';
var DOCDUE_TRIGGER_HANDLER_ = 'runNotificationTrigger_';
var DOCDUE_TRIGGER_HOUR_ = 10;
var DOCDUE_NOTIFICATION_INTERVAL_ = 5;
var DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ = false;
var DOCDUE_NOTIFICATION_FINISHED_ = 'DOCDUE_NOTIFICATION_RUN_FINISHED';
var DOCDUE_NOTIFICATION_STARTED_ = 'DOCDUE_NOTIFICATION_RUN_STARTED';
var DOCDUE_NOTIFICATION_READY_ = 'DOCDUE_NOTIFICATION_RUN_READY';
var DOCDUE_NOTIFICATION_QUEUE_ = 'NotificationRunQueue';
var DOCDUE_NOTIFICATION_QUEUE_COLUMNS_ = ['day', 'documentId', 'recipientId', 'scheduleRevision', 'milestoneDays', 'state'];
var DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_ = 'DOCDUE_EMAIL_TEST_TRIGGER_UID';
var DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ = 'DOCDUE_EMAIL_TEST_QUEUE_';
var DOCDUE_SCHEMA_ = {
  Documents: ['id', 'seriesId', 'previousId', 'name', 'detail', 'branchId', 'startDate', 'endDate', 'notify', 'reminderDays', 'recipientIds', 'lifecycle', 'revision', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'companyName', 'documentNumber', 'scheduleRevision', 'expiryMode', 'attachment', 'documentType', 'location', 'budget', 'closeNote'],
  Branches: ['id', 'name', 'active', 'createdAt', 'updatedAt'],
  // Keep the historical third column intact so existing Sheets remain readable.
  // It is no longer exposed, validated, or used for notification delivery.
  Recipients: ['id', 'name', 'lineUserId', 'active', 'createdAt', 'updatedAt', 'email'],
  NotificationJobs: ['id', 'documentId', 'scheduleRevision', 'milestoneDays', 'recipientId', 'dueDate', 'status', 'retryKey', 'attemptCount', 'lastAttemptAt', 'acceptedAt', 'lastError', 'retryStartedAt', 'requestHash', 'keyAttemptCount', 'channel'],
  NotificationAttempts: ['jobId', 'attemptAt', 'result', 'errorCode', 'attemptNumber', 'completedAt'],
  AuditLog: ['id', 'documentId', 'action', 'before', 'after', 'actor', 'at']
};
var DOCDUE_PARTS_SHEET_ = 'DocumentPayloadParts';
var DOCDUE_PARTS_HEADER_ = ['payloadKey', 'partIndex', 'data'];
var DOCDUE_PART_SIZE_ = 45000;
var DOCDUE_PART_FIELDS_ = { Documents: ['recipientIds'], AuditLog: ['before', 'after'] };
// History is held by prior Documents rows linked by seriesId/previousId.

function fail_(code, message) {
  var error = new Error(message);
  error.safeCode = code;
  throw error;
}

function failMailPending_(requestId) {
  var error = new Error('ยังยืนยันผลส่งอีเมลทดสอบไม่ได้ กรุณาตรวจกล่องจดหมายก่อนส่งใหม่');
  error.safeCode = 'MAIL_RESULT_UNKNOWN';
  error.pendingRequestId = requestId;
  throw error;
}

function authorize_() {
  var properties = PropertiesService.getScriptProperties();
  var email = (Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) fail_('ACCESS_DENIED', 'กรุณาลงชื่อเข้าใช้บัญชี Google ที่มีสิทธิ์ Editor ของชีตข้อมูล');
  // Fail closed when deployed as owner instead of USER_ACCESSING.
  var effective = (Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  if (!effective || effective !== email) fail_('DEPLOYMENT_INVALID', 'ต้อง Deploy ให้ทำงานด้วยบัญชีผู้ใช้ที่เข้าถึงเว็บ');
  var book;
  try { book = openDatabase_(properties); }
  catch (error) {
    if (error.safeCode) throw error;
    fail_('ACCESS_DENIED', 'ไม่สามารถตรวจสิทธิ์ชีตข้อมูลได้ กรุณาตรวจบัญชี Google และการแชร์ชีต');
  }
  var owner;
  var editors;
  try {
    owner = book.getOwner();
    editors = book.getEditors();
  } catch (_) { fail_('ACCESS_DENIED', 'ไม่สามารถตรวจสิทธิ์ Editor ของชีตข้อมูลได้'); }
  var ownerEmail = owner ? (owner.getEmail() || '').trim().toLowerCase() : '';
  if (email !== ownerEmail && !editors.some(function (user) { return (user.getEmail() || '').trim().toLowerCase() === email; })) {
    fail_('ACCESS_DENIED', 'บัญชีนี้ต้องเป็นเจ้าของหรือ Editor ที่แชร์ไว้ในชีตข้อมูล DocDue');
  }
  return { email: email, owner: ownerEmail, properties: properties, book: book };
}

function doGet(e) {
  // The privacy notice is static and contains no user or spreadsheet data.
  // It can be exposed publicly while every application operation stays authorized.
  if (e && e.parameter && e.parameter.privacy === '1') {
    return HtmlService.createHtmlOutputFromFile('PrivacyPolicy').setTitle('นโยบายความเป็นส่วนตัว — DocDue').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  try {
    authorize_();
    var page = HtmlService.createHtmlOutputFromFile('Index');
    if (e && e.parameter && e.parameter.attachment !== undefined) {
      var id = validDocumentId_(e.parameter.attachment);
      var route = '<script>globalThis.DOCDUE_ATTACHMENT_ID=' + JSON.stringify(id).replace(/</g, '\\u003c') + ';</script>';
      page.setContent(page.getContent().replace('</head>', function () { return route + '</head>'; }));
    }
    return page.setTitle('DocDue — ติดตามเอกสาร').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  } catch (error) {
    // Only fixed, public-safe messages appear here; never interpolate service errors or account lists.
    var messages = {
      CONFIG_REQUIRED: 'การตั้งค่าฐานข้อมูลยังไม่ครบ กรุณาให้ผู้ดูแลตรวจ SPREADSHEET_ID ใน Script Properties',
      ACCESS_DENIED: 'กรุณาใช้บัญชี Google ที่เป็นเจ้าของหรือ Editor ที่แชร์ไว้ในชีตข้อมูล DocDue และอนุญาตสิทธิ์ Google ที่จำเป็น',
      DEPLOYMENT_INVALID: 'การตั้งค่า Web App ไม่ตรงกับบัญชีผู้เข้าชม กรุณาให้ผู้ดูแลตรวจ Execute as ให้เป็น User accessing the web app'
    };
    var message = messages[error.safeCode] || 'ตรวจสอบการเข้าใช้งานไม่สำเร็จ กรุณาติดต่อผู้ดูแลระบบ';
    return HtmlService.createHtmlOutput('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DocDue</title><body style="font-family:Tahoma,sans-serif;background:#f5f7fb;color:#183862;padding:40px;line-height:1.9"><h1>ยังไม่สามารถเปิด DocDue ได้</h1><p>' + message + '</p></body></html>').setTitle('DocDue — ตรวจสอบสิทธิ์');
  }
}

function getBootstrap() {
  return withDatabase_(function (auth, book) { return bootstrap_(auth, book); }, 'READ_FAILED');
}

function bootstrap_(auth, book) {
  try {
    if (book.getSpreadsheetTimeZone() !== DOCDUE_TIMEZONE_) fail_('TIMEZONE_INVALID', 'เขตเวลาฐานข้อมูลต้องเป็น Asia/Bangkok');
    var branchRows = readTable_(book, 'Branches');
    var allBranches = branchRows.map(function (row) { return { id: text_(row.id), name: text_(row.name), active: boolean_(row.active) }; });
    uniqueIds_(allBranches);
    var branches = allBranches.filter(function (row) { return row.active; });
    if (branches.length !== 3 || ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี'].some(function (name) { return !branches.some(function (row) { return row.name === name; }); })) fail_('CONFIG_REQUIRED', 'ต้องมีสาขาที่เปิดใช้งานครบทั้ง นวนคร สุวรรณภูมิ และชลบุรี');
    var recipientRows = readTable_(book, 'Recipients');
    uniqueRecipientEmails_(recipientRows);
    var allRecipients = recipientRows.map(function (row) {
      var email = String(row.email || '').trim();
      return { id: text_(row.id), name: text_(row.name), active: boolean_(row.active), emailConfigured: Boolean(email), version: digestText_(JSON.stringify(recipientRowImage_(row))) };
    });
    var knownRecipientIds = new Set(allRecipients.map(function (row) { return row.id; }));
    uniqueIds_(allRecipients);
    // Only fully configured recipients can be newly selected for email delivery.
    // Existing documents keep their IDs so an Editor can repair their settings.
    var blockedRecipients = pendingRecipientIds_(auth.properties);
    var recipients = allRecipients.filter(function (row) { return row.active && row.emailConfigured && !blockedRecipients.has(row.id); });
    var documentRows = readTable_(book, 'Documents');
    var documentTypes = Array.from(new Map(documentRows.map(function (row) {
      var type = optionalText_(row.documentType, 100);
      return [type.toLowerCase(), type];
    }).filter(function (entry) { return entry[0]; })).values()).sort(function (a, b) { return a.localeCompare(b, 'th'); });
    var records = documentRows.map(function (row) {
      if (['active', 'renewed', 'archived'].indexOf(row.lifecycle) === -1) fail_('DATA_INVALID', 'พบสถานะรอบเอกสารไม่ถูกต้องในฐานข้อมูล');
      if (row.lifecycle !== 'active') return null;
      var branch = allBranches.find(function (item) { return item.id === row.branchId; });
      if (!branch) fail_('DATA_INVALID', 'พบรายการอ้างอิงสาขาที่ไม่มีอยู่');
      var reminderDays = array_(row.reminderDays);
      var recipientIds = array_(row.recipientIds);
      var notify = boolean_(row.notify);
      var dates = documentDates_(row);
      if ((dates.endDate && dates.endDate < dates.startDate) || (dates.expiryMode === 'undated' && notify) || reminderDays.some(function (value) { return !Number.isSafeInteger(value) || value < 0; }) || recipientIds.some(function (id) { return typeof id !== 'string' || !knownRecipientIds.has(id); }) || (notify && (!reminderDays.length || !recipientIds.length))) {
        fail_('DATA_INVALID', 'พบวันหรือการตั้งค่าแจ้งเตือนที่ไม่ถูกต้องในฐานข้อมูล');
      }
      if (!Number.isSafeInteger(row.revision) || row.revision < 1) fail_('DATA_INVALID', 'พบ revision ที่ไม่ถูกต้อง');
      return Object.assign({ id: row.id, revision: row.revision, companyName: optionalText_(row.companyName, 200), documentNumber: optionalText_(row.documentNumber, 150), name: text_(row.name), detail: text_(row.detail), branch: branch.name, branchId: branch.id, notify: notify, reminderDays: reminderDays, recipientIds: recipientIds, attachment: publicAttachment_(row) }, documentReportFields_(row), dates);
    }).filter(function (row) { return row !== null; });
    uniqueIds_(records);
    var serverNow = new Date();
    return { ok: true, data: { mode: 'live', serverTime: serverNow.getTime(), today: Utilities.formatDate(serverNow, DOCDUE_TIMEZONE_, 'yyyy-MM-dd'), notificationHour: DOCDUE_TRIGGER_HOUR_, user: { email: auth.email, name: auth.email.split('@')[0] }, isOwner: auth.email === auth.owner, branches: branches.map(function (row) { return row.name; }), recipients: recipients.map(function (row) { return { id: row.id, name: row.name }; }), recipientSettings: allRecipients, documentTypes: documentTypes, records: records, readOnly: false } };
  } catch (error) {
    return { ok: false, error: { code: error.safeCode || 'READ_FAILED', message: error.safeCode ? error.message : 'อ่านฐานข้อมูลไม่สำเร็จ กรุณาให้ผู้ดูแลตรวจสิทธิ์และการตั้งค่า Google Sheets' } };
  }
}

function openDatabase_(properties) {
  var id = properties.getProperty('SPREADSHEET_ID');
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) fail_('CONFIG_REQUIRED', 'ผู้ดูแลต้องตั้ง SPREADSHEET_ID ก่อนใช้งาน');
  return SpreadsheetApp.openById(id);
}

// All web reads/writes share the same script lock. AuditLog journals document
// writes; pending recipient writes are held in Script Properties. Both recover
// before operations when capacity permits; new rows defer at the cap.
// Sheets is not a transactional database; a failed operation may have committed.
// Retrying the same request ID completes it without applying a second change.
function withDatabase_(operation, fallbackCode) {
  try {
    var auth = authorize_(); // Authorize before acquiring/accessing database state.
    return withDatabaseLock_(auth, operation);
  } catch (error) {
    var safeError = { code: error.safeCode || fallbackCode, message: error.safeCode ? error.message : 'ยังยืนยันผลการทำงานไม่ได้ กรุณาลองคำขอเดิมอีกครั้งหรือตรวจข้อมูลล่าสุด' };
    if (typeof error.pendingRequestId === 'string' && /^[0-9a-f-]{36}$/i.test(error.pendingRequestId)) safeError.pendingRequestId = error.pendingRequestId;
    return { ok: false, error: safeError };
  }
}

function withDatabaseLock_(auth, operation, waitMs, options) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(waitMs === undefined ? 10000 : waitMs)) fail_('BUSY', 'มีรายการกำลังบันทึก กรุณาลองอีกครั้ง');
  try {
    var book = auth.book;
    if (book.getSpreadsheetTimeZone() !== DOCDUE_TIMEZONE_) fail_('TIMEZONE_INVALID', 'เขตเวลาฐานข้อมูลต้องเป็น Asia/Bangkok');
    if (!(options && options.skipSchemaMigration)) ensureNotificationSchema_(book);
    var recoveredConflicts = recoverWrites_(book);
    recoverRecipientWrites_(book, auth.properties);
    return operation(auth, book, recoveredConflicts);
  } finally {
    lock.releaseLock();
  }
}

function saveDocument(request) {
  return withDatabase_(function (auth, book) { return mutateDocument_(auth, book, request, 'save'); }, 'WRITE_FAILED');
}

function openDocumentAttachment(request) {
  return withDatabase_(function (auth, book) {
    var id = validDocumentId_(request && request.id);
    var row = readTable_(book, 'Documents').find(function (item) { return item.id === id; });
    var attachment = row && storedAttachment_(row);
    if (!attachment) fail_('NOT_FOUND', 'ไม่พบไฟล์แนบ');
    var result = attachmentService_(auth, { operation: 'read', fileId: attachment.fileId });
    authorize_();
    if (typeof result.base64 !== 'string' || result.base64.length !== 4 * Math.ceil(attachment.size / 3)) {
      fail_('ATTACHMENT_UNAVAILABLE', 'อ่านไฟล์แนบไม่สำเร็จ');
    }
    return { ok: true, data: { name: attachment.name, mimeType: attachment.mimeType, base64: result.base64 } };
  }, 'ATTACHMENT_UNAVAILABLE');
}

function attachmentMime_(name) {
  if (/\.pdf$/i.test(name)) return 'application/pdf';
  if (/\.docx$/i.test(name)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return '';
}

function validAttachment_(value) {
  return value && typeof value.fileId === 'string' && /^[A-Za-z0-9_-]{1,150}$/.test(value.fileId) &&
    typeof value.name === 'string' && value.name.length <= 200 && !/[\\/\u0000-\u001f\u007f]/.test(value.name) &&
    Boolean(attachmentMime_(value.name)) && attachmentMime_(value.name) === value.mimeType &&
    Number.isSafeInteger(value.size) && value.size > 0 && value.size <= 5 * 1024 * 1024;
}

function storedAttachment_(row) {
  if (!row.attachment) return null;
  var value;
  try { value = JSON.parse(row.attachment); } catch (_) { value = null; }
  if (!validAttachment_(value)) fail_('DATA_INVALID', 'ข้อมูลไฟล์แนบไม่ถูกต้อง');
  return value;
}

function publicAttachment_(row) {
  var value = storedAttachment_(row);
  return value ? { name: value.name, mimeType: value.mimeType, size: value.size } : null;
}

function attachmentInput_(value, editing) {
  if (value === undefined) return null;
  if (value && value.action === 'remove' && editing) return { signature: { action: 'remove' } };
  if (value && value.action === 'replace' && typeof value.name === 'string' && typeof value.base64 === 'string') {
    var name = value.name.trim();
    var mimeType = attachmentMime_(name);
    var size = value.base64.length / 4 * 3 - (value.base64.endsWith('==') ? 2 : value.base64.endsWith('=') ? 1 : 0);
    if (value.base64.length % 4 === 0 && validAttachment_({ fileId: 'pending', name: name, mimeType: mimeType, size: size }) && /^[A-Za-z0-9+/]+={0,2}$/.test(value.base64)) {
      return { signature: { action: 'replace', name: name, mimeType: mimeType, size: size, digest: digestText_(value.base64) }, base64: value.base64 };
    }
  }
  fail_('ATTACHMENT_INVALID', 'กรุณาเลือกไฟล์ PDF หรือ DOCX ขนาดไม่เกิน 5 MiB');
}

function storeAttachment_(auth, requestId, signature, attachment) {
  var expected = attachment.signature;
  var result = attachmentService_(auth, { operation: 'store', requestId: requestId, fingerprint: digestText_(signature), name: expected.name, mimeType: expected.mimeType, size: expected.size, base64: attachment.base64 });
  if (!validAttachment_(result) || result.name !== expected.name || result.mimeType !== expected.mimeType || result.size !== expected.size) {
    fail_('ATTACHMENT_UNAVAILABLE', 'ยังยืนยันการจัดเก็บไฟล์ไม่ได้ กรุณาลองคำขอเดิม');
  }
  return { fileId: result.fileId, name: result.name, mimeType: result.mimeType, size: result.size };
}

function attachmentService_(auth, payload) {
  var url = auth.properties.getProperty('DOCDUE_ATTACHMENT_SERVICE_URL');
  var secret = auth.properties.getProperty('DOCDUE_ATTACHMENT_SERVICE_SECRET');
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url || '') || !/^[0-9a-f]{64}$/.test(secret || '')) {
    fail_('ATTACHMENT_CONFIG_REQUIRED', 'ผู้ดูแลยังไม่ได้ตั้งค่าบริการไฟล์แนบ');
  }
  var body = JSON.stringify(Object.assign({ actor: auth.email, issuedAt: Date.now() }, payload));
  var mac = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret));
  var response;
  try {
    var result = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ body: body, mac: mac }), muteHttpExceptions: true });
    response = JSON.parse(result.getContentText());
  } catch (_) {
    fail_('ATTACHMENT_UNAVAILABLE', 'ยังยืนยันผลจากบริการไฟล์แนบไม่ได้ กรุณาลองคำขอเดิม');
  }
  if (response && response.ok === true && response.data) return response.data;
  var errors = {
    ACCESS_DENIED: 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงไฟล์แนบ',
    ATTACHMENT_INVALID: 'เนื้อไฟล์ไม่ตรงกับชนิด PDF หรือ DOCX ที่รองรับ',
    NOT_FOUND: 'ไม่พบไฟล์แนบ',
    REQUEST_REUSED: 'รหัสคำขอถูกใช้กับไฟล์หรือข้อมูลอื่นแล้ว'
  };
  var code = response && response.code;
  if (code === 'CONFIG_REQUIRED') fail_('ATTACHMENT_CONFIG_REQUIRED', 'ผู้ดูแลต้องตรวจการตั้งค่าบริการไฟล์แนบ');
  if (Object.prototype.hasOwnProperty.call(errors, code)) fail_(code, errors[code]);
  fail_('ATTACHMENT_UNAVAILABLE', 'บริการไฟล์แนบไม่พร้อม กรุณาลองคำขอเดิม');
}

function renewDocument(request) {
  return withDatabase_(function (auth, book) {
    if (!request || !request.record) fail_('VALIDATION_FAILED', 'ข้อมูลต่ออายุไม่ครบ');
    var requestId = validRequestId_(request.requestId);
    var id = validDocumentId_(request.id);
    if (!Number.isSafeInteger(request.revision) || request.revision < 1) fail_('VALIDATION_FAILED', 'revision ไม่ถูกต้อง');
    var input = documentInput_(Object.assign({}, request.record, { id: undefined, revision: undefined }));
    if (input.expiryMode === 'undated' || request.attachment) fail_('VALIDATION_FAILED', 'รอบต่ออายุต้องมีวันสิ้นสุดและเพิ่มไฟล์ได้หลังบันทึก');
    var signature = JSON.stringify({ operation: 'renew', id: id, revision: request.revision, input: input });
    var audits = readTable_(book, 'AuditLog');
    uniqueIds_(audits);
    var repeat = audits.find(function (row) { return row.id === requestId; });
    if (repeat) {
      var previous = JSON.parse(repeat.after);
      if (repeat.actor !== auth.email || previous.request !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ใช้กับข้อมูลอื่นแล้ว');
      assertRecoveryRequestAvailable_(repeat);
      return bootstrap_(auth, book);
    }
    var data = bootstrap_(auth, book);
    if (!data.ok) fail_(data.error.code, data.error.message);
    var documents = readTable_(book, 'Documents');
    uniqueIds_(documents);
    var original = documents.find(function (row) { return row.id === id; });
    if (!original) fail_('NOT_FOUND', 'ไม่พบรายการเดิม');
    assertDocumentRecoveryAvailable_(original, documentConflicts_(audits));
    if (original.lifecycle !== 'active' || original.revision !== request.revision) fail_('CONFLICT', 'รายการเดิมเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด');
    if (original.expiryMode === 'undated') fail_('VALIDATION_FAILED', 'เอกสารที่ไม่มีวันหมดอายุใช้การแก้ไขรายการ');
    if (input.endDate <= date_(original.endDate)) fail_('VALIDATION_FAILED', 'วันสิ้นสุดรอบใหม่ต้องช้ากว่าวันสิ้นสุดรอบเดิม');
    var branch = readTable_(book, 'Branches').find(function (row) { return row.name === input.branch && boolean_(row.active); });
    var recipients = readTable_(book, 'Recipients');
    var recipientById = new Map(recipients.map(function (row) { return [row.id, row]; }));
    assertNewRecipientSelections_(auth.properties, input.recipientIds, original, input.notify);
    if (!branch || input.recipientIds.some(function (recipientId) {
      var recipient = recipientById.get(recipientId);
      if (input.notify) return !recipient || !boolean_(recipient.active) || !String(recipient.email || '').trim();
      return !recipient || !(boolean_(recipient.active) || array_(original.recipientIds).indexOf(recipientId) !== -1);
    })) fail_('VALIDATION_FAILED', 'สาขาหรือผู้รับที่มีอีเมลพร้อมส่งไม่ถูกต้อง');
    assertUniqueDocumentNumber_(input.documentNumber, original.seriesId || original.id, documents, audits);
    var capacity = renewalCapacity_(book);
    for (var table of ['Documents', 'AuditLog']) {
      if (capacity[table].used >= capacity[table].limit) {
        return documentCapacityError_(table);
      }
    }
    var stamp = new Date().toISOString();
    var old = rowImage_(original);
    var renewed = Object.assign({}, old, { lifecycle: 'renewed', revision: old.revision + 1, updatedAt: stamp, updatedBy: auth.email });
    var next = Object.assign({}, old, { id: Utilities.getUuid(), previousId: id, companyName: input.companyName, documentNumber: input.documentNumber, name: input.name, detail: input.detail, branchId: branch.id, startDate: input.startDate, endDate: input.endDate, expiryMode: '', attachment: '', notify: input.notify, reminderDays: JSON.stringify(input.reminderDays), recipientIds: JSON.stringify(input.recipientIds), lifecycle: 'active', revision: 1, scheduleRevision: 1, createdAt: stamp, createdBy: auth.email, updatedAt: stamp, updatedBy: auth.email });
    Object.assign(next, documentReportFields_(Object.assign({}, old, input)), { closeNote: '' });
    var changes = [{ table: 'Documents', before: old, after: renewed }, { table: 'Documents', before: null, after: next }];
    // Keep accepted jobs intact. Any other old-round job can no longer send.
    var audit = { id: requestId, documentId: id, action: 'pending:renew', before: JSON.stringify(old), after: JSON.stringify({ request: signature, changes: changes }), actor: auth.email, at: stamp };
    preflightDocumentParts_(book, audit, [renewed, next]);
    var sheet = book.getSheetByName('AuditLog');
    writeObject_(sheet, sheet.getLastRow() + 1, 'AuditLog', audit);
    SpreadsheetApp.flush();
    recoverDocumentAudit_(book, audit);
    assertRecoveryRequestAvailable_(audit);
    return bootstrap_(auth, book);
  }, 'WRITE_FAILED');
}

function recoverRenewal_(book, audit) {
  var envelope;
  try { envelope = JSON.parse(audit.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติต่ออายุไม่ถูกต้อง'); }
  if (!Array.isArray(envelope.changes) || envelope.changes.length < 2) fail_('DATA_INVALID', 'ประวัติต่ออายุไม่ครบ');
  var writes = envelope.changes.map(function (change) {
    if (['Documents', 'NotificationJobs'].indexOf(change.table) === -1 || !change.after || !change.after.id) fail_('DATA_INVALID', 'ประวัติต่ออายุไม่ครบ');
    var rows = readTable_(book, change.table);
    uniqueIds_(rows);
    var current = rows.find(function (row) { return row.id === change.after.id; });
    var normalize = change.table === 'Documents' ? rowImage_ : notificationJobImage_;
    var image = current && normalize(current);
    var after = normalize(change.after);
    var before = change.before ? normalize(change.before) : null;
    if (JSON.stringify(image || null) === JSON.stringify(after)) return null;
    if (JSON.stringify(image || null) !== JSON.stringify(before)) fail_('DOCUMENT_RECOVERY_CONFLICT', 'ข้อมูลเปลี่ยนระหว่างต่ออายุที่ค้าง');
    return { table: change.table, after: after, normalize: normalize };
  }).filter(Boolean);
  var documentSheet = book.getSheetByName('Documents');
  var newTerms = writes.filter(function (write) { return write.table === 'Documents' && !physicalRow_(documentSheet, write.after.id); });
  if (newTerms.length && documentSheet.getLastRow() + newTerms.length > DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'ชีต Documents เต็ม');
  writes.forEach(function (write) {
    var sheet = book.getSheetByName(write.table);
    writeObject_(sheet, physicalRow_(sheet, write.after.id) || sheet.getLastRow() + 1, write.table, write.after);
    SpreadsheetApp.flush();
    var stored = readTable_(book, write.table).find(function (row) { return row.id === write.after.id; });
    if (!stored || JSON.stringify(write.normalize(stored)) !== JSON.stringify(write.after)) fail_('WRITE_FAILED', 'ยังยืนยันการต่ออายุไม่ได้ กรุณาลองคำขอเดิม');
  });
  retireNotificationJobs_(book, 'superseded', function (job) { return job.documentId === audit.documentId; });
  audit.action = 'renew';
  writeObject_(book.getSheetByName('AuditLog'), physicalRow_(book.getSheetByName('AuditLog'), audit.id), 'AuditLog', audit);
  SpreadsheetApp.flush();
}

function listArchivedDocuments(request) {
  return withDatabase_(function (_, book) {
    var search = request && request.search;
    var offset = request && request.offset;
    if (typeof search !== 'string' || search.length > 500 || !Number.isSafeInteger(offset) || offset < 0 || offset > DOCDUE_ROW_LIMIT_) {
      fail_('VALIDATION_FAILED', 'คำค้นหาหรือหน้ารายการไม่ถูกต้อง');
    }
    var query = search.trim().toLocaleLowerCase('th');
    var rows = readTable_(book, 'Documents');
    uniqueIds_(rows);
    var branches = new Map(readTable_(book, 'Branches').map(function (row) { return [row.id, row.name]; }));
    var matches = rows.filter(function (row) {
      return row.lifecycle === 'archived';
    }).map(function (row) {
      return { row: row, companyName: optionalText_(row.companyName, 200), documentNumber: optionalText_(row.documentNumber, 150), name: text_(row.name), detail: text_(row.detail) };
    }).filter(function (item) {
      return [item.companyName, item.documentNumber, item.name, item.detail].join(' ').toLocaleLowerCase('th').indexOf(query) !== -1;
    }).map(function (item) {
      var branch = branches.get(item.row.branchId);
      if (!branch) fail_('DATA_INVALID', 'ไม่พบสาขาของเอกสารที่ปิดแล้ว');
      return Object.assign({ id: item.row.id, name: item.name, detail: item.detail, companyName: item.companyName, documentNumber: item.documentNumber, branch: branch, attachment: publicAttachment_(item.row), closeNote: optionalText_(item.row.closeNote, 500) }, documentDates_(item.row));
    }).sort(function (a, b) {
      return b.endDate.localeCompare(a.endDate) || a.id.localeCompare(b.id);
    });
    var nextOffset = offset + 50;
    return { ok: true, data: { records: matches.slice(offset, nextOffset), nextOffset: nextOffset < matches.length ? nextOffset : null } };
  }, 'READ_FAILED');
}

function getDocumentHistory(request) {
  return withDatabase_(function (auth, book) {
    var id = validDocumentId_(request && request.id);
    var rows = readTable_(book, 'Documents');
    uniqueIds_(rows);
    var target = rows.find(function (row) { return row.id === id; });
    if (!target) fail_('NOT_FOUND', 'ไม่พบรายการ');
    var branches = readTable_(book, 'Branches');
    var series = rows.filter(function (row) { return row.seriesId === target.seriesId; });
    var records = series.map(function (row) {
      var branch = branches.find(function (item) { return item.id === row.branchId; });
      if (!branch) fail_('DATA_INVALID', 'ไม่พบสาขาของประวัติ');
      return Object.assign({ id: row.id, seriesId: row.seriesId, previousId: row.previousId, companyName: optionalText_(row.companyName, 200), documentNumber: optionalText_(row.documentNumber, 150), name: text_(row.name), detail: text_(row.detail), branch: branch.name, attachment: publicAttachment_(row), closeNote: optionalText_(row.closeNote, 500), lifecycle: row.lifecycle, revision: row.revision, notify: boolean_(row.notify), reminderDays: array_(row.reminderDays), recipientIds: array_(row.recipientIds), createdAt: rowImage_(row).createdAt }, documentDates_(row));
    }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id); });
    var ids = series.map(function (row) { return row.id; });
    var audit = readTable_(book, 'AuditLog').filter(function (row) { return ids.indexOf(row.documentId) !== -1; }).map(function (row) { return { action: row.action, at: row.at instanceof Date ? row.at.toISOString() : String(row.at), actor: row.actor }; }).sort(function (a, b) { return b.at.localeCompare(a.at); });
    var recipientNames = new Map(readTable_(book, 'Recipients').map(function (row) { return [row.id, row.name]; }));
    var notifications = readTable_(book, 'NotificationJobs').filter(function (job) { return ids.indexOf(job.documentId) !== -1; }).map(function (job) {
      return { id: job.id, documentId: job.documentId, recipientName: recipientNames.get(job.recipientId) || '', milestoneDays: Number(job.milestoneDays), dueDate: storedNotificationDueDate_(job.dueDate), status: job.status };
    }).sort(function (a, b) {
      return Number(b.dueDate.slice(0, -6)) - Number(a.dueDate.slice(0, -6)) || b.dueDate.slice(-6).localeCompare(a.dueDate.slice(-6));
    });
    return { ok: true, data: { records: records, audit: audit, notifications: notifications } };
  }, 'READ_FAILED');
}

function closeDocument(request) {
  return withDatabase_(function (auth, book) { return mutateDocument_(auth, book, request, 'close'); }, 'WRITE_FAILED');
}

function validRequestId_(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) fail_('VALIDATION_FAILED', 'รหัสคำขอไม่ถูกต้อง');
  return value.toLowerCase();
}

function validDocumentId_(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 150) fail_('VALIDATION_FAILED', 'รหัสเอกสารไม่ถูกต้อง');
  return value; // Match the stored ID exactly, including case and whitespace.
}

function inputText_(value, maximum) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximum) fail_('VALIDATION_FAILED', 'กรุณาระบุชื่อและรายละเอียดให้ครบตามจำนวนตัวอักษรที่กำหนด');
  return value.trim();
}

function inputOptionalText_(value, maximum) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.trim().length > maximum) fail_('VALIDATION_FAILED', 'ข้อมูลชื่อบริษัทหรือเลขที่เอกสารยาวหรือไม่ถูกต้อง');
  return value.trim();
}

function optionalText_(value, maximum) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.trim().length > maximum) fail_('DATA_INVALID', 'ข้อมูลชื่อบริษัทหรือเลขที่เอกสารไม่ถูกต้อง');
  return value.trim();
}

function inputDate_(value) {
  var parsed;
  try { parsed = date_(value); } catch (_) { fail_('VALIDATION_FAILED', 'กรุณาระบุวันที่ที่มีอยู่จริง'); }
  if (Number(parsed.slice(0, 4)) >= 2400) fail_('VALIDATION_FAILED', 'กรุณาระบุปี ค.ศ. (เช่น 2026 ไม่ใช่ พ.ศ. 2569)');
  return parsed;
}

function documentDates_(row) {
  if (row.expiryMode === 'undated') {
    if (row.endDate !== '') fail_('DATA_INVALID', 'เอกสารที่ไม่มีวันหมดอายุต้องเว้นวันสิ้นสุด');
    return { expiryMode: 'undated', startDate: row.startDate === '' ? '' : date_(row.startDate), endDate: '' };
  }
  if (row.expiryMode && row.expiryMode !== 'dated') fail_('DATA_INVALID', 'รูปแบบวันหมดอายุไม่ถูกต้อง');
  return { expiryMode: 'dated', startDate: date_(row.startDate), endDate: date_(row.endDate) };
}

function documentInput_(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail_('VALIDATION_FAILED', 'ข้อมูลรายการไม่ถูกต้อง');
  if (input.expiryMode !== undefined && input.expiryMode !== 'dated' && input.expiryMode !== 'undated') fail_('VALIDATION_FAILED', 'รูปแบบวันหมดอายุไม่ถูกต้อง');
  var undated = input.expiryMode === 'undated';
  var normalized = {
    id: input.id === undefined ? null : validDocumentId_(input.id),
    revision: input.id === undefined ? null : input.revision,
    companyName: inputOptionalText_(input.companyName, 200), documentNumber: inputOptionalText_(input.documentNumber, 150),
    name: inputText_(input.name, 150), detail: inputText_(input.detail, 500),
    branch: inputText_(input.branch, 100), startDate: undated && (input.startDate === '' || input.startDate === undefined) ? '' : inputDate_(input.startDate), endDate: undated ? '' : inputDate_(input.endDate),
    notify: undated ? false : input.notify, reminderDays: undated ? [] : input.reminderDays, recipientIds: undated ? [] : input.recipientIds
  };
  if (undated) normalized.expiryMode = 'undated';
  // Omitted fields keep the signature of requests issued before the upgrade.
  if (input.documentType !== undefined) normalized.documentType = inputOptionalText_(input.documentType, 100);
  if (input.location !== undefined) normalized.location = inputOptionalText_(input.location, 250);
  if (input.budget !== undefined) {
    var budget = input.budget;
    if (budget !== '' && (typeof budget !== 'number' || !Number.isFinite(budget) || !/^\d+(\.\d{1,2})?$/.test(String(budget)))) {
      fail_('VALIDATION_FAILED', 'ค่าใช้จ่าย/งบประมาณต้องเป็นตัวเลขตั้งแต่ศูนย์ขึ้นไปและมีทศนิยมไม่เกินสองตำแหน่ง');
    }
    normalized.budget = budget;
  }
  if (normalized.id && (!Number.isSafeInteger(normalized.revision) || normalized.revision < 1)) fail_('VALIDATION_FAILED', 'revision ของรายการไม่ถูกต้อง');
  if ((!undated && normalized.endDate < normalized.startDate) || typeof normalized.notify !== 'boolean' || !Array.isArray(normalized.reminderDays) || normalized.reminderDays.length > 100 || normalized.reminderDays.some(function (day) { return !Number.isSafeInteger(day) || day < 0; }) || !Array.isArray(normalized.recipientIds) || normalized.recipientIds.length > DOCDUE_ROW_LIMIT_ || normalized.recipientIds.some(function (id) { return typeof id !== 'string' || !id.trim(); })) fail_('VALIDATION_FAILED', 'วันสิ้นสุด รอบเตือน หรือผู้รับไม่ถูกต้อง');
  normalized.reminderDays = Array.from(new Set(normalized.reminderDays)).sort(function (a, b) { return b - a; });
  normalized.recipientIds = Array.from(new Set(normalized.recipientIds)).sort();
  if (normalized.notify && (!normalized.reminderDays.length || !normalized.recipientIds.length)) fail_('VALIDATION_FAILED', 'เมื่อเปิดเตือนต้องเลือกรอบเตือนและผู้รับที่เปิดใช้งาน');
  return normalized;
}

function documentReportFields_(row) {
  return {
    documentType: optionalText_(row.documentType, 100),
    location: optionalText_(row.location, 250),
    budget: row.budget === undefined || row.budget === null ? '' : row.budget
  };
}

function documentNumberKey_(value) {
  return String(value || '').trim().toLowerCase();
}

function assertUniqueDocumentNumber_(number, seriesId, documents, audits) {
  var key = documentNumberKey_(number);
  if (!key) return;
  var pendingCreates = audits.filter(function (audit) {
    return audit.action === 'pending:create' || audit.action === 'conflict:create';
  }).map(function (audit) {
    return JSON.parse(audit.after).document;
  });
  if (documents.concat(pendingCreates).some(function (row) {
    return (row.seriesId || row.id) !== seriesId && documentNumberKey_(row.documentNumber) === key;
  })) fail_('DUPLICATE_DOCUMENT_NUMBER', 'เลขที่เอกสารนี้ถูกใช้แล้ว กรุณาระบุเลขอื่น');
}

function mutateDocument_(auth, book, request, operation) {
  if (!request || typeof request !== 'object') fail_('VALIDATION_FAILED', 'คำขอไม่ถูกต้อง');
  var requestId = validRequestId_(request.requestId);
  var input = operation === 'save' ? documentInput_(request.record) : { id: validDocumentId_(request.id), revision: request.revision };
  if (operation === 'close' && (!Number.isSafeInteger(input.revision) || input.revision < 1)) fail_('VALIDATION_FAILED', 'revision ของรายการไม่ถูกต้อง');
  if (operation === 'close' && request.closeNote !== undefined) {
    if (typeof request.closeNote !== 'string' || !request.closeNote.trim() || request.closeNote.trim().length > 500) {
      fail_('VALIDATION_FAILED', 'กรุณาระบุหมายเหตุการปิดเอกสารไม่เกิน 500 ตัวอักษร');
    }
    input.closeNote = request.closeNote.trim();
  }
  var attachment = operation === 'save' ? attachmentInput_(request.attachment, Boolean(input.id)) : null;
  var signature = JSON.stringify({ operation: operation, input: input, attachment: attachment ? attachment.signature : undefined });
  var audits = readTable_(book, 'AuditLog');
  uniqueIds_(audits);
  var repeated = audits.find(function (row) { return row.id === requestId; });
  if (repeated) {
    var prior;
    try { prior = JSON.parse(repeated.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติคำขอไม่ถูกต้อง'); }
    if (repeated.actor !== auth.email || prior.request !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว กรุณาเปิดฟอร์มใหม่');
    assertRecoveryRequestAvailable_(repeated);
    if (repeated.action === 'pending:create') return documentCapacityError_('Documents', true);
    return bootstrap_(auth, book);
  }
  if (operation === 'close' && input.closeNote === undefined) fail_('VALIDATION_FAILED', 'กรุณาระบุหมายเหตุการปิดเอกสาร');
  var bootstrap = bootstrap_(auth, book);
  if (!bootstrap.ok) fail_(bootstrap.error.code, bootstrap.error.message);
  var documents = readTable_(book, 'Documents');
  uniqueIds_(documents);
  var before = input.id ? documents.find(function (row) { return row.id === input.id; }) : null;
  if (input.id && !before) fail_('NOT_FOUND', 'ไม่พบรายการนี้ กรุณาโหลดข้อมูลใหม่');
  if (before) assertDocumentRecoveryAvailable_(before, documentConflicts_(audits));
  if (before && (before.lifecycle !== 'active' || before.revision !== input.revision)) fail_('CONFLICT', 'รายการนี้ถูกแก้ไขหรือปิดไปแล้ว กรุณาโหลดข้อมูลล่าสุด');
  var stamp = new Date().toISOString();
  var after;
  if (operation === 'close') {
    after = Object.assign({}, rowImage_(before), { lifecycle: 'archived', closeNote: input.closeNote, revision: before.revision + 1, updatedAt: stamp, updatedBy: auth.email });
  } else {
    var branch = readTable_(book, 'Branches').find(function (row) { return row.name === input.branch && boolean_(row.active); });
    if (!branch) fail_('VALIDATION_FAILED', 'กรุณาเลือกสาขาที่เปิดใช้งาน');
    var recipients = readTable_(book, 'Recipients');
    var recipientById = new Map(recipients.map(function (row) { return [row.id, row]; }));
    assertNewRecipientSelections_(auth.properties, input.recipientIds, before, input.notify);
    if (input.recipientIds.some(function (id) {
      var recipient = recipientById.get(id);
      if (input.notify) return !recipient || !boolean_(recipient.active) || !String(recipient.email || '').trim();
      return !recipient || !(boolean_(recipient.active) || (before && array_(before.recipientIds).indexOf(id) !== -1));
    })) fail_('VALIDATION_FAILED', 'ผู้รับบางรายไม่มีอยู่ ปิดใช้งาน หรือยังไม่มีอีเมลพร้อมส่ง');
    if (!before || documentNumberKey_(before.documentNumber) !== documentNumberKey_(input.documentNumber)) {
      assertUniqueDocumentNumber_(input.documentNumber, before ? before.seriesId || before.id : null, documents, audits);
    }
    var id = before ? before.id : Utilities.getUuid();
    after = {
      id: id, seriesId: before ? before.seriesId : id, previousId: before ? before.previousId : '',
      name: input.name, detail: input.detail, branchId: branch.id, startDate: input.startDate, endDate: input.endDate,
      notify: input.notify, reminderDays: JSON.stringify(input.reminderDays), recipientIds: JSON.stringify(input.recipientIds),
      lifecycle: 'active', revision: before ? before.revision + 1 : 1,
      createdAt: before ? rowImage_(before).createdAt : stamp, createdBy: before ? before.createdBy : auth.email, updatedAt: stamp, updatedBy: auth.email,
      companyName: input.companyName, documentNumber: input.documentNumber,
      scheduleRevision: before ? scheduleRevision_(before) + Number(documentDates_(before).endDate !== input.endDate) : 1,
      expiryMode: input.expiryMode || '', attachment: before ? before.attachment || '' : ''
    };
    Object.assign(after, documentReportFields_(Object.assign({}, before, input)), { closeNote: '' });
  }
  var auditSheet = book.getSheetByName('AuditLog');
  if (!before && !canAppendRow_(book.getSheetByName('Documents'))) return documentCapacityError_('Documents');
  if (!canAppendRow_(auditSheet)) return documentCapacityError_('AuditLog');
  if (attachment) {
    var meta = attachment.signature;
    // The service can return an ID up to 150 ASCII characters. Reserve the
    // largest possible journal before asking it to persist a file.
    after.attachment = meta.action === 'remove' ? '' : JSON.stringify({ fileId: 'x'.repeat(150), name: meta.name, mimeType: meta.mimeType, size: meta.size });
  }
  var audit = { id: requestId, documentId: after.id, action: 'pending:' + (operation === 'close' ? 'close' : before ? 'update' : 'create'), before: JSON.stringify(before ? rowImage_(before) : null), after: JSON.stringify({ request: signature, document: after }), actor: auth.email, at: stamp };
  preflightDocumentParts_(book, audit, [after]);
  if (attachment) {
    if (meta.action === 'replace') {
      after.attachment = JSON.stringify(storeAttachment_(auth, requestId, signature, attachment));
      audit.after = JSON.stringify({ request: signature, document: after });
    }
    authorize_();
  }
  writeObject_(auditSheet, auditSheet.getLastRow() + 1, 'AuditLog', audit);
  SpreadsheetApp.flush(); // Persist intent first, allowing interrupted requests to recover.
  recoverDocumentAudit_(book, audit);
  assertRecoveryRequestAvailable_(audit);
  return bootstrap_(auth, book);
}

function saveRecipient(request) {
  return withDatabase_(function (auth, book) {
    if (!request || typeof request !== 'object' || Array.isArray(request)) fail_('VALIDATION_FAILED', 'คำขอผู้รับไม่ถูกต้อง');
    var requestId = validRequestId_(request.requestId);
    var id = request.id === undefined || request.id === null || request.id === '' ? null : text_(request.id);
    if (id && id.length > 150) fail_('VALIDATION_FAILED', 'รหัสผู้รับไม่ถูกต้อง');
    var version = id ? request.version : null;
    if (id && (typeof version !== 'string' || !/^[0-9a-f]{64}$/.test(version))) fail_('VALIDATION_FAILED', 'version ผู้รับไม่ถูกต้อง กรุณาโหลดข้อมูลล่าสุด');
    var name = inputText_(request.name, 80);
    if (typeof request.active !== 'boolean') fail_('VALIDATION_FAILED', 'สถานะผู้รับไม่ถูกต้อง');
    var emailAction = request.emailAction === undefined ? 'keep' : request.emailAction;
    if (['keep', 'set', 'clear'].indexOf(emailAction) === -1) fail_('VALIDATION_FAILED', 'การแก้ไขอีเมลผู้รับไม่ถูกต้อง');
    var suppliedEmail = emailAction === 'set' ? validEmailAddress_(request.email) : '';
    var signatureData = { id: id, version: version, name: name, active: request.active, emailAction: emailAction, email: suppliedEmail };
    var signature = digestText_(JSON.stringify(signatureData));
    var auditSheet = book.getSheetByName('AuditLog');
    var audits = readTable_(book, 'AuditLog');
    uniqueIds_(audits);
    var repeated = audits.find(function (row) { return row.id === requestId; });
    if (repeated) {
      var prior;
      try { prior = JSON.parse(repeated.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติผู้รับไม่ถูกต้อง'); }
      if (repeated.actor !== auth.email || prior.request !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว');
      if (repeated.action === 'recipient:kept-current') fail_('RECIPIENT_WRITE_DISCARDED', 'เจ้าของชีตเลือกเก็บข้อมูลผู้รับปัจจุบัน');
      return bootstrap_(auth, book);
    }
    var pendingKey = 'PENDING_RECIPIENT_' + requestId;
    var pendingValue = auth.properties.getProperty(pendingKey);
    if (pendingValue) {
      var pending = JSON.parse(pendingValue);
      if (pending.actor !== auth.email || pending.signature !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว');
      if (pending.conflict) failRecipientConflict_();
      return documentCapacityError_(canAppendRow_(auditSheet) ? 'Recipients' : 'AuditLog', true);
    }
    if (id && pendingRecipientIds_(auth.properties).has(id)) failRecipientConflict_();
    if (!canAppendRow_(auditSheet)) return documentCapacityError_('AuditLog');
    var recipients = readTable_(book, 'Recipients');
    uniqueIds_(recipients);
    uniqueRecipientEmails_(recipients);
    var before = id ? recipients.find(function (row) { return row.id === id; }) : null;
    if (id && !before) fail_('NOT_FOUND', 'ไม่พบผู้รับนี้แล้ว กรุณาโหลดข้อมูลล่าสุด');
    if (before && version !== digestText_(JSON.stringify(recipientRowImage_(before)))) fail_('CONFLICT', 'ผู้รับนี้เปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด');
    var legacyRecipientValue = before ? String(before.lineUserId || '') : '';
    var email = emailAction === 'set' ? suppliedEmail : emailAction === 'clear' ? '' : before ? String(before.email || '') : '';
    if (request.active) {
      if (!email) fail_('VALIDATION_FAILED', 'ผู้รับที่เปิดใช้งานต้องมีอีเมล');
      email = validEmailAddress_(email);
    }
    if (email && recipients.some(function (row) { return row.id !== id && String(row.email || '').trim().toLowerCase() === email.toLowerCase(); })) fail_('DUPLICATE_RECIPIENT_EMAIL', 'อีเมลนี้ถูกใช้กับผู้รับอื่นแล้ว');
    var stamp = new Date().toISOString();
    var after = { id: id || Utilities.getUuid(), name: name, lineUserId: legacyRecipientValue, active: request.active, createdAt: before ? before.createdAt : stamp, updatedAt: stamp, email: email };
    if (!before && !canAppendRow_(book.getSheetByName('Recipients'))) return documentCapacityError_('Recipients');
    var summary = recipientAuditImage_(after);
    var audit = { id: requestId, documentId: '', action: before ? 'recipient:update' : 'recipient:create', before: JSON.stringify(recipientAuditImage_(before)), after: JSON.stringify({ request: signature, recipient: summary }), actor: auth.email, at: stamp };
    auth.properties.setProperty(pendingKey, JSON.stringify({ requestId: requestId, signature: signature, actor: auth.email, before: before ? recipientRowImage_(before) : null, after: recipientRowImage_(after), audit: audit }));
    SpreadsheetApp.flush();
    recoverRecipientWrites_(book, auth.properties);
    if (auth.properties.getProperty(pendingKey)) {
      if (JSON.parse(auth.properties.getProperty(pendingKey)).conflict) failRecipientConflict_();
      return documentCapacityError_(canAppendRow_(auditSheet) ? 'Recipients' : 'AuditLog', true);
    }
    return bootstrap_(auth, book);
  }, 'WRITE_FAILED');
}

function ensureNotificationSchema_(book) {
  var legacyWidths = { Documents: [19], Recipients: [6], NotificationJobs: [12, 15], NotificationAttempts: [4] };
  Object.keys(legacyWidths).forEach(function (name) {
    var sheet = book.getSheetByName(name);
    var columns = DOCDUE_SCHEMA_[name];
    if (!sheet) return;
    var width = sheet.getLastColumn();
    if (width === columns.length) {
      var currentHeader = sheet.getRange(1, 1, 1, width).getValues()[0];
      if (currentHeader.some(function (column, index) { return column !== columns[index]; })) return;
      if (name === 'NotificationJobs') backfillNotificationChannels_(sheet, columns);
      return;
    }
    if (legacyWidths[name].indexOf(width) === -1) return;
    var header = sheet.getRange(1, 1, 1, width).getValues()[0];
    if (header.some(function (column, index) { return column !== columns[index]; })) return;
    if (sheet.getMaxColumns() < columns.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), columns.length - sheet.getMaxColumns());
    var newColumns = columns.slice(width);
    sheet.getRange(1, width + 1, 1, newColumns.length).setValues([newColumns]);
    if (name === 'NotificationJobs') backfillNotificationChannels_(sheet, columns);
    SpreadsheetApp.flush();
  });
}

function backfillNotificationChannels_(sheet, columns) {
  var dataRows = sheet.getLastRow() - 1;
  if (dataRows < 1) return;
  var channelIndex = columns.indexOf('channel');
  var channelValues = sheet.getRange(2, channelIndex + 1, dataRows, 1).getValues();
  if (channelValues.every(function (row) { return Boolean(row[0]); })) return;
  var rows = sheet.getRange(2, 1, dataRows, columns.length).getValues();
  var channels = rows.map(function (row) {
    var hasJob = row.some(function (value, index) { return index !== channelIndex && value !== ''; });
    return [row[channelIndex] || (hasJob ? 'line' : '')];
  });
  if (channels.some(function (row, index) { return row[0] !== rows[index][channelIndex]; })) {
    sheet.getRange(2, channelIndex + 1, dataRows, 1).setValues(channels);
    SpreadsheetApp.flush();
  }
}

function scheduleRevision_(row) {
  var revision = row.scheduleRevision;
  if (revision === undefined || revision === null || revision === '') return 1;
  if (!Number.isSafeInteger(revision) || revision < 1) fail_('DATA_INVALID', 'พบ scheduleRevision ไม่ถูกต้อง');
  return revision;
}

function notificationJobImage_(row) {
  var image = {};
  DOCDUE_SCHEMA_.NotificationJobs.forEach(function (key) {
    var value = row[key];
    image[key] = value instanceof Date ? (key === 'dueDate' ? date_(value) : value.toISOString()) : value === undefined || value === null ? '' : value;
  });
  if (!image.channel) image.channel = 'email';
  if (['line', 'email'].indexOf(image.channel) === -1) fail_('DATA_INVALID', 'พบช่องทางงานแจ้งเตือนไม่ถูกต้อง');
  return image;
}

function notificationJobs_(book) {
  var jobs = readTable_(book, 'NotificationJobs').map(notificationJobImage_);
  uniqueIds_(jobs);
  var sending = jobs.filter(function (job) { return job.status === 'sending'; });
  if (!sending.length) return jobs;
  // A recorded delivery result is authoritative after interruption between the
  // attempt result and its job update. Check it before cancelling or retrying.
  var completed = readTable_(book, 'NotificationAttempts').filter(function (attempt) {
    return ['accepted', 'retry', 'needs_review', 'needs_fix'].indexOf(attempt.result) !== -1;
  });
  sending.forEach(function (job) {
    var matches = completed.filter(function (attempt) { return attempt.jobId === job.id && attempt.attemptNumber === job.attemptCount; });
    if (matches.length > 1) fail_('DATA_INVALID', 'พบผลการส่งแจ้งเตือนซ้ำ');
    if (!matches.length) return;
    applyNotificationResult_(job, matches[0]);
    writeNotificationJob_(book, job);
    SpreadsheetApp.flush();
  });
  return jobs;
}

function writeNotificationJob_(book, job) {
  var sheet = book.getSheetByName('NotificationJobs');
  var index = physicalRow_(sheet, job.id);
  if (!index && sheet.getLastRow() >= 10001) fail_('DATA_LIMIT', 'คิวแจ้งเตือนเต็ม');
  writeObject_(sheet, index || sheet.getLastRow() + 1, 'NotificationJobs', job);
}

function notificationUncertain_(job) {
  return ['sending', 'retry', 'needs_review'].indexOf(job.status) !== -1 || job.lastError === 'MAIL_RESULT_UNKNOWN' || (notificationChannel_(job) !== 'email' && Boolean(job.lastError));
}

function notificationChannel_(job) {
  var channel = String(job && job.channel || 'email');
  if (['line', 'email'].indexOf(channel) === -1) fail_('DATA_INVALID', 'พบช่องทางงานแจ้งเตือนไม่ถูกต้อง');
  return channel;
}

function notificationUnknownResultCode_(job) {
  return notificationChannel_(job) === 'email' ? 'MAIL_RESULT_UNKNOWN' : 'LEGACY_RESULT_UNKNOWN';
}

function retireNotificationJobs_(book, status, predicate) {
  var changed = false;
  notificationJobs_(book).forEach(function (job) {
    if (!predicate(job) || ['accepted', 'cancelled', 'superseded'].indexOf(job.status) !== -1) return;
    if (notificationUncertain_(job)) job.lastError = notificationUnknownResultCode_(job);
    job.status = status;
    writeNotificationJob_(book, job);
    changed = true;
  });
  if (changed) SpreadsheetApp.flush();
}

function cancelChangedDocumentJobs_(book, before, after) {
  if (after.lifecycle !== 'active' || (boolean_(before.notify) && !boolean_(after.notify)) || before.scheduleRevision !== after.scheduleRevision) {
    retireNotificationJobs_(book, 'cancelled', function (job) { return job.documentId === after.id; });
  } else if (before.reminderDays !== after.reminderDays || before.recipientIds !== after.recipientIds) {
    var milestones = array_(after.reminderDays);
    var recipients = array_(after.recipientIds);
    retireNotificationJobs_(book, 'cancelled', function (job) {
      return job.documentId === after.id && (milestones.indexOf(job.milestoneDays) === -1 || recipients.indexOf(job.recipientId) === -1);
    });
  }
}

function notificationOwner_(event, triggerProperty) {
  var properties = PropertiesService.getScriptProperties();
  var email = (Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) fail_('ACCESS_DENIED', 'ต้องใช้บัญชีเจ้าของชีต');
  if (event) verifyNotificationTrigger_(properties, event, triggerProperty);
  else if ((Session.getActiveUser().getEmail() || '').trim().toLowerCase() !== email) fail_('ACCESS_DENIED', 'ต้องใช้บัญชีเจ้าของชีต');
  var book = openDatabase_(properties);
  var owner = book.getOwner();
  if (!owner || (owner.getEmail() || '').trim().toLowerCase() !== email) fail_('ACCESS_DENIED', 'ต้องใช้บัญชีเจ้าของชีต');
  return { email: email, properties: properties, book: book };
}

function verifyNotificationTrigger_(properties, event, triggerProperty) {
  if (!event || !event.triggerUid || String(event.triggerUid) !== properties.getProperty(triggerProperty || DOCDUE_TRIGGER_PROPERTY_)) {
    fail_('TRIGGER_NOT_REGISTERED', 'รอบตรวจต้องมาจาก Trigger ที่ลงทะเบียนไว้');
  }
}

function notificationCommand_(operation) {
  try {
    var result = operation();
    console.log(JSON.stringify(result));
    return result;
  } catch (error) {
    // Service errors can contain private provider request data.
    fail_(error.safeCode || 'NOTIFICATION_FAILED', error.safeCode ? error.message : 'ยังยืนยันผลรอบแจ้งเตือนไม่ได้');
  }
}

function installNotificationTrigger_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth, book) {
      Object.keys(DOCDUE_SCHEMA_).forEach(function (name) { readTable_(book, name); });
      remainingMailQuota_();
      notificationQueueSheet_(book);
      // A separate property distinguishes the interval schedule from the legacy daily trigger.
      var scheduleKey = 'DOCDUE_NOTIFICATION_INTERVAL_UID';
      var uid = auth.properties.getProperty(DOCDUE_TRIGGER_PROPERTY_);
      var triggers = ScriptApp.getProjectTriggers().filter(function (trigger) {
        return trigger.getHandlerFunction() === DOCDUE_TRIGGER_HANDLER_;
      });
      var current = uid === auth.properties.getProperty(scheduleKey) && triggers.find(function (trigger) {
        return trigger.getUniqueId() === uid && trigger.getEventType() === ScriptApp.EventType.CLOCK;
      });
      var reused = Boolean(current);
      if (!current) {
        current = ScriptApp.newTrigger(DOCDUE_TRIGGER_HANDLER_).timeBased().everyMinutes(DOCDUE_NOTIFICATION_INTERVAL_).create();
        auth.properties.setProperty(scheduleKey, current.getUniqueId());
        auth.properties.setProperty(DOCDUE_TRIGGER_PROPERTY_, current.getUniqueId());
      }
      triggers.forEach(function (trigger) {
        if (trigger.getUniqueId() !== current.getUniqueId()) ScriptApp.deleteTrigger(trigger);
      });
      return { triggerUid: current.getUniqueId(), reused: reused, timeZone: DOCDUE_TIMEZONE_, hour: DOCDUE_TRIGGER_HOUR_, everyMinutes: DOCDUE_NOTIFICATION_INTERVAL_ };
    });
  });
}

function notificationDay_(time) {
  return Utilities.formatDate(time, DOCDUE_TIMEZONE_, 'yyyy-MM-dd');
}

function notificationOrdinal_(day) {
  return Date.parse(day + 'T00:00:00Z') / DOCDUE_DAY_MS_;
}

function notificationDueDate_(endDate, milestone) {
  // Split the subtraction into Gregorian cycles to keep the date and integer arithmetic in range.
  var daysPerCycle = 146097;
  var milestoneRemainder = milestone % daysPerCycle;
  var milestoneCycles = (milestone - milestoneRemainder) / daysPerCycle;
  var ordinal = notificationOrdinal_(endDate) - milestoneRemainder;
  var cycles = Math.floor(ordinal / daysPerCycle);
  var withinCycle = ordinal - cycles * daysPerCycle;
  var base = new Date(withinCycle * DOCDUE_DAY_MS_).toISOString().slice(0, 10);
  var year = Number(base.slice(0, 4)) + (cycles - milestoneCycles) * 400;
  if (year >= 0 && year <= 9999) return String(year).padStart(4, '0') + base.slice(4);
  return (year < 0 ? '-' : '+') + String(Math.abs(year)).padStart(6, '0') + base.slice(4);
}

function storedNotificationDueDate_(value) {
  var extended = typeof value === 'string' && /^([+-]\d{6,})(-\d{2}-\d{2})$/.exec(value);
  if (!extended) return date_(value);
  var year = Number(extended[1]);
  if (!Number.isSafeInteger(year) || (year >= 0 && year <= 9999) || extended[1].slice(1) !== String(Math.abs(year)).padStart(6, '0')) {
    fail_('DATA_INVALID', 'ปีของวันที่แจ้งเตือนไม่ถูกต้อง');
  }
  // Gregorian calendar rules repeat every 400 years, even beyond the range of Date.
  var calendarYear = 2000 + (year % 400 + 400) % 400;
  date_(String(calendarYear) + extended[2]);
  return value;
}

function notificationMilestones_(document, today) {
  var days = array_(document.reminderDays);
  if (!days.length || days.some(function (day) { return !Number.isSafeInteger(day) || day < 0; })) fail_('DATA_INVALID', 'พบรอบแจ้งเตือนไม่ถูกต้อง');
  var remaining = notificationOrdinal_(date_(document.endDate)) - notificationOrdinal_(today);
  return Array.from(new Set(days)).filter(function (day) { return day >= remaining; }).sort(function (a, b) { return a - b; });
}

function notificationGroup_(book, documentId, recipientId, today, conflicts, cache) {
  var documents = (cache && cache.documents) || readTable_(book, 'Documents');
  if (cache && !cache.documents) {
    uniqueIds_(documents);
    cache.documents = documents;
  } else if (!cache) {
    uniqueIds_(documents);
  }
  var document = documents.find(function (row) { return row.id === documentId; });
  if (!document || document.lifecycle !== 'active' || document.expiryMode === 'undated' || !boolean_(document.notify) || array_(document.recipientIds).indexOf(recipientId) === -1) return null;
  if (documentRecoveryBlocked_(document, conflicts || documentConflicts_(readTable_(book, 'AuditLog')))) return null;
  var due = notificationMilestones_(document, today);
  if (!due.length) return null;
  var recipients = (cache && cache.recipients) || readTable_(book, 'Recipients');
  if (cache && !cache.recipients) {
    uniqueIds_(recipients);
    cache.recipients = recipients;
  } else if (!cache) {
    uniqueIds_(recipients);
  }
  var recipient = recipients.find(function (row) { return row.id === recipientId; });
  var pendingIds = (cache && cache.pendingRecipientIds) || pendingRecipientIds_(PropertiesService.getScriptProperties());
  if (cache && !cache.pendingRecipientIds) cache.pendingRecipientIds = pendingIds;
  if (pendingIds.has(recipientId)) return null;
  if (!recipient || !boolean_(recipient.active)) return null;
  var target = String(recipient.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) || target.length > 254 || recipients.some(function (row) {
    return row.id !== recipientId && String(row.email || '').trim().toLowerCase() === target.toLowerCase();
  })) target = '';
  return { document: document, recipientId: recipientId, target: target, due: due, channel: 'email' };
}

function notificationJobFor_(group, jobs, milestone) {
  var document = group.document;
  var revision = scheduleRevision_(document);
  var channel = group.channel || 'email';
  var existing = jobs.filter(function (job) {
    return job.documentId === document.id && scheduleRevision_(job) === revision && job.milestoneDays === milestone && job.recipientId === group.recipientId && notificationChannel_(job) === channel;
  });
  if (existing.length > 1) fail_('DATA_INVALID', 'พบงานแจ้งเตือนซ้ำ');
  if (existing.length) return existing[0];
  var id = digestText_(JSON.stringify([document.id, revision, milestone, group.recipientId, channel]));
  if (jobs.some(function (job) { return job.id === id; })) fail_('DATA_INVALID', 'พบรหัสงานแจ้งเตือนที่ข้อมูลไม่ตรงกัน');
  return notificationJobImage_({
    id: id, documentId: document.id,
    scheduleRevision: revision, milestoneDays: milestone, recipientId: group.recipientId, channel: channel,
    dueDate: notificationDueDate_(date_(document.endDate), milestone), status: 'pending', attemptCount: 0, keyAttemptCount: 0
  });
}

function legacyChannelJob_(jobs, group, milestone) {
  if (notificationChannel_(group) !== 'email') return null;
  var revision = scheduleRevision_(group.document);
  var matches = jobs.filter(function (job) {
    return job.documentId === group.document.id && scheduleRevision_(job) === revision && job.milestoneDays === milestone && job.recipientId === group.recipientId && notificationChannel_(job) !== 'email';
  });
  if (matches.length > 1) fail_('DATA_INVALID', 'พบงานแจ้งเตือนเดิมซ้ำ');
  return matches[0] || null;
}

function reconcileLegacyChannelJob_(book, jobs, group, milestone) {
  var legacy = legacyChannelJob_(jobs, group, milestone);
  if (!legacy) return null;
  // Historical records can prove a prior delivery attempt. Do not create a
  // retrospective email for accepted or ambiguous records during the migration.
  if (legacy.status === 'accepted') return legacy;
  if (notificationUncertain_(legacy)) {
    setNotificationStatus_(book, legacy, 'needs_review', 'LEGACY_RESULT_UNKNOWN');
    return legacy;
  }
  if (['pending', 'needs_fix'].indexOf(legacy.status) !== -1) {
    legacy.status = 'cancelled';
    legacy.lastError = '';
    writeNotificationJob_(book, legacy);
    SpreadsheetApp.flush();
  }
  return null;
}

function prepareNotificationJob_(book, group) {
  var jobs = notificationJobs_(book);
  // Validate the latest identity before writing any skipped milestones.
  var latest = reconcileLegacyChannelJob_(book, jobs, group, group.due[0]) || notificationJobFor_(group, jobs, group.due[0]);
  var skipped = 0;
  group.due.slice(1).forEach(function (milestone) {
    if (reconcileLegacyChannelJob_(book, jobs, group, milestone)) return;
    var older = notificationJobFor_(group, jobs, milestone);
    if (older.status === 'accepted' || older.status === 'superseded') return;
    if (notificationUncertain_(older)) older.lastError = notificationUnknownResultCode_(older);
    older.status = 'superseded';
    writeNotificationJob_(book, older);
    skipped++;
  });
  if (skipped) SpreadsheetApp.flush();
  return { latest: latest, skipped: skipped };
}

function notificationQueueSheet_(book) {
  var sheet = book.getSheetByName(DOCDUE_NOTIFICATION_QUEUE_);
  if (!sheet) sheet = book.insertSheet(DOCDUE_NOTIFICATION_QUEUE_);
  var columns = DOCDUE_NOTIFICATION_QUEUE_COLUMNS_;
  if (!sheet.getLastRow()) {
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
    SpreadsheetApp.flush();
  }
  var header = sheet.getRange(1, 1, 1, columns.length).getValues()[0];
  if (sheet.getLastColumn() !== columns.length || columns.some(function (column, index) { return header[index] !== column; })) {
    fail_('SCHEMA_INVALID', 'หัวตารางของแท็บ NotificationRunQueue ไม่ตรงกับระบบ');
  }
  return sheet;
}

function prepareNotificationRun_(auth, book, day, report, recoveredConflicts) {
  var sheet = notificationQueueSheet_(book);
  var width = DOCDUE_NOTIFICATION_QUEUE_COLUMNS_.length;
  checkedTableSheet_(book, 'NotificationJobs');
  checkedTableSheet_(book, 'NotificationAttempts');
  if (auth.properties.getProperty(DOCDUE_NOTIFICATION_READY_) !== day) {
    var documents = readTable_(book, 'Documents');
    uniqueIds_(documents);
    var conflicts = recoveredConflicts || documentConflicts_(readTable_(book, 'AuditLog'));
    var pairs = documents.flatMap(function (document) {
      try {
        if (document.lifecycle !== 'active' || document.expiryMode === 'undated' || !boolean_(document.notify) || documentRecoveryBlocked_(document, conflicts)) return [];
        var dates = documentDates_(document);
        if (dates.startDate > dates.endDate) fail_('DATA_INVALID', 'วันสิ้นสุดก่อนวันเริ่มต้น');
        var due = notificationMilestones_(document, day);
        var ids = array_(document.recipientIds);
        if (!ids.length || ids.some(function (id) { return typeof id !== 'string' || !id.trim(); })) fail_('DATA_INVALID', 'รายชื่อผู้รับไม่ถูกต้อง');
        if (!due.length) return [];
        return Array.from(new Set(ids)).map(function (recipientId) {
          return ["'" + day, "'" + document.id, "'" + recipientId, scheduleRevision_(document), due[0], 'pending'];
        });
      } catch (error) {
        if (error.safeCode !== 'DATA_INVALID') throw error;
        console.log(JSON.stringify({ day: day, documentId: document.id, reason: error.message }));
        if (report) report.invalidDocuments = (report.invalidDocuments || 0) + 1;
        return [];
      }
    });
    var last = sheet.getLastRow();
    if (last > 1) sheet.getRange(2, 1, last - 1, width).clearContent();
    var missingRows = pairs.length + 1 - sheet.getMaxRows();
    if (missingRows > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missingRows);
    if (pairs.length) sheet.getRange(2, 1, pairs.length, width).setValues(pairs);
    SpreadsheetApp.flush();
    // Publish only after the complete snapshot is durable. A partial publish never sends.
    auth.properties.setProperty(DOCDUE_NOTIFICATION_READY_, day);
  }
  var count = sheet.getLastRow() - 1;
  if (!count) return [];
  return sheet.getRange(2, 1, count, width).getValues().flatMap(function (row, index) {
    return row[0] === day && row[5] === 'pending' ? [index + 2] : [];
  });
}

function processNotificationRunRow_(auth, book, day, index, report, conflicts) {
  var now = new Date();
  if (notificationDay_(now) !== day || (!DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ && Number(Utilities.formatDate(now, DOCDUE_TIMEZONE_, 'HH')) !== DOCDUE_TRIGGER_HOUR_) || auth.properties.getProperty(DOCDUE_NOTIFICATION_READY_) !== day) return 'deferred';
  var sheet = notificationQueueSheet_(book);
  if (index > sheet.getLastRow()) return 'skipped';
  var row = sheet.getRange(index, 1, 1, DOCDUE_NOTIFICATION_QUEUE_COLUMNS_.length).getValues()[0];
  if (row[0] !== day || row[5] !== 'pending') return 'skipped';
  var status;
  try {
    var cache = {};
    var group = notificationGroup_(book, row[1], row[2], day, conflicts, cache);
    if (!group || scheduleRevision_(group.document) !== row[3] || group.due[0] !== row[4]) {
      status = 'ineligible';
    } else {
      var prepared = prepareNotificationJob_(book, group);
      report.superseded += prepared.skipped;
      status = processNotificationJob_(auth, book, group, prepared.latest, now, false, cache);
    }
    // NotificationJobs holds the durable send result before this queue checkpoint.
    sheet.getRange(index, DOCDUE_NOTIFICATION_QUEUE_COLUMNS_.length, 1, 1).setValues([[status]]);
    SpreadsheetApp.flush();
    return status;
  } catch (error) {
    var code = error.safeCode || 'NOTIFICATION_FAILED';
    if (['DATA_INVALID', 'DATA_LIMIT', 'NOTIFICATION_FAILED'].indexOf(code) === -1) throw error;
    report.failures[code] = (report.failures[code] || 0) + 1;
    return 'failed';
  }
}

function runNotificationTrigger_(event) {
  return notificationCommand_(function () {
    if (!event) fail_('TRIGGER_NOT_REGISTERED', 'รอบตรวจต้องมาจาก Trigger ที่ลงทะเบียนไว้');
    var properties = PropertiesService.getScriptProperties();
    verifyNotificationTrigger_(properties, event);
    var start = new Date();
    var today = notificationDay_(start);
    var hour = Number(Utilities.formatDate(start, DOCDUE_TIMEZONE_, 'HH'));
    var report = { checkDate: today, status: 'outside_window', outcomes: {}, superseded: 0 };
    var inWindow = hour === DOCDUE_TRIGGER_HOUR_;
    if (!inWindow && (hour < DOCDUE_TRIGGER_HOUR_ || !DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ || properties.getProperty(DOCDUE_NOTIFICATION_STARTED_) !== today)) return report;
    if (properties.getProperty(DOCDUE_NOTIFICATION_FINISHED_) === today) {
      if (inWindow) report.status = 'checked';
      return report;
    }
    var auth = notificationOwner_(event);
    // Keep this separate from the snapshot marker so a failed lock can be retried after 09:00.
    if (properties.getProperty(DOCDUE_NOTIFICATION_STARTED_) !== today) properties.setProperty(DOCDUE_NOTIFICATION_STARTED_, today);
    var deadline = start.getTime() + DOCDUE_NOTIFICATION_RUN_MAX_MS_;
    var indices;
    try {
      indices = withDatabaseLock_(auth, function (_, book, conflicts) {
        verifyNotificationTrigger_(auth.properties, event);
        if (notificationDay_(new Date()) !== today) return [];
        return prepareNotificationRun_(auth, book, today, report, conflicts);
      }, 250);
    } catch (error) {
      if (error.safeCode !== 'BUSY') throw error;
      report.status = 'deferred';
      report.outcomes.busy = 1;
      return report;
    }
    report.status = 'checked';
    report.failures = {};
    for (var index = 0; index < indices.length; index++) {
      if (new Date().getTime() >= deadline || notificationDay_(new Date()) !== today) {
        report.outcomes.deferred = indices.length - index;
        break;
      }
      var outcome;
      try {
        outcome = withDatabaseLock_(auth, function (_, book, conflicts) {
          verifyNotificationTrigger_(auth.properties, event);
          if (new Date().getTime() >= deadline) return 'deferred';
          return processNotificationRunRow_(auth, book, today, indices[index], report, conflicts);
        }, 250, { skipSchemaMigration: true });
      } catch (error) {
        if (error.safeCode !== 'BUSY') throw error;
        outcome = 'busy';
      }
      report.outcomes[outcome] = (report.outcomes[outcome] || 0) + 1;
    }
    if (!report.outcomes.failed) delete report.failures;
    if (indices.length && report.outcomes.failed === indices.length) {
      report.status = 'failed';
      console.log(JSON.stringify(report));
      fail_('NOTIFICATION_FAILED', 'ยังยืนยันผลรอบแจ้งเตือนไม่ได้');
    }
    if (report.outcomes.failed) report.status = 'partial_failure';
    else if (report.outcomes.busy || report.outcomes.deferred) report.status = 'deferred';
    else if (notificationDay_(new Date()) === today) properties.setProperty(DOCDUE_NOTIFICATION_FINISHED_, today);
    return report;
  });
}

function notificationMessage_(book, group, day, cache) {
  var document = group.document;
  var branches = (cache && cache.branches) || readTable_(book, 'Branches');
  if (cache && !cache.branches) cache.branches = branches;
  var branch = branches.find(function (row) { return row.id === document.branchId; });
  if (!branch) fail_('DATA_INVALID', 'ไม่พบสาขาของเอกสารที่จะส่งแจ้งเตือน');
  var endDate = date_(document.endDate);
  var days = notificationOrdinal_(endDate) - notificationOrdinal_(day);
  var remaining = days < 0 ? 'เกินกำหนด ' + -days + ' วัน' : days === 0 ? 'ครบกำหนดวันนี้' : 'เหลือ ' + days + ' วัน';
  var text = ['แจ้งเตือนเอกสาร DocDue', text_(document.name), text_(document.detail), 'สาขา ' + text_(branch.name), 'วันสิ้นสุด ' + endDate.split('-').reverse().join('/'), remaining].join('\n');
  return { text: text, remaining: remaining };
}

function emailNotificationPayload_(book, group, day, cache) {
  var message = notificationMessage_(book, group, day, cache);
  return { to: group.target, subject: 'DocDue: ' + text_(group.document.name) + ' — ' + message.remaining, body: message.text };
}

function remainingMailQuota_() {
  try {
    var quota = MailApp.getRemainingDailyQuota();
    if (!Number.isSafeInteger(quota) || quota < 0) fail_('MAIL_CONFIG_REQUIRED', 'ตรวจโควตาอีเมลของบัญชีเจ้าของระบบไม่ได้');
    return quota;
  } catch (error) {
    if (error.safeCode) throw error;
    fail_('MAIL_CONFIG_REQUIRED', 'บัญชีเจ้าของระบบต้องอนุญาตสิทธิ์ส่งอีเมลก่อนติดตั้งหรือรันการแจ้งเตือน');
  }
}

function setNotificationStatus_(book, job, status, code) {
  if (job.status !== status || job.lastError !== code) {
    job.status = status;
    job.lastError = code;
    writeNotificationJob_(book, job);
    SpreadsheetApp.flush();
  }
  return status;
}

function notificationConfirmation_(job, group) {
  return digestText_(JSON.stringify([job.id, job.retryKey, job.attemptCount, job.lastAttemptAt, group.document.revision, group.target]));
}

function processNotificationJob_(auth, book, group, job, now, manual, cache) {
  if (job.status === 'accepted') return 'already_accepted';
  if (job.status === 'superseded') return job.status;
  if (notificationChannel_(job) !== 'email') {
    return setNotificationStatus_(book, job, 'needs_review', 'LEGACY_RESULT_UNKNOWN');
  }
  return processEmailNotificationJob_(auth, book, group, job, now, manual, cache);
}

function processEmailNotificationJob_(auth, book, group, job, now, manual, cache) {
  var uncertain = notificationUncertain_(job);
  if (job.status === 'cancelled' && uncertain) {
    return setNotificationStatus_(book, job, 'needs_review', 'MAIL_RESULT_UNKNOWN');
  }
  if (!manual && (job.status === 'needs_fix' || job.status === 'needs_review')) return job.status;
  if (['pending', 'cancelled', 'sending', 'retry', 'needs_fix', 'needs_review'].indexOf(job.status) === -1) {
    return setNotificationStatus_(book, job, 'needs_review', 'MAIL_RESULT_UNKNOWN');
  }
  if (!group.target) return setNotificationStatus_(book, job, uncertain ? 'needs_review' : 'needs_fix', uncertain ? 'MAIL_RESULT_UNKNOWN' : 'RECIPIENT_UNAVAILABLE');
  if (uncertain && !manual) return setNotificationStatus_(book, job, 'needs_review', 'MAIL_RESULT_UNKNOWN');
  if (uncertain && auth.properties.getProperty('DOCDUE_NOTIFICATION_RETRY_CONFIRMATION') !== notificationConfirmation_(job, group)) {
    fail_('CONFIRMATION_REQUIRED', 'กรุณาตรวจกล่องจดหมายและยืนยันงานจากรายงานล่าสุดก่อนลองส่งอีเมลใหม่');
  }
  var quota;
  try {
    quota = remainingMailQuota_();
  } catch (error) {
    if (error.safeCode && !uncertain) return setNotificationStatus_(book, job, 'needs_fix', error.safeCode);
    throw error;
  }
  if (quota < 1) {
    if (uncertain) fail_('MAIL_QUOTA_EXCEEDED', 'บัญชีเจ้าของชีตใช้โควตาส่งอีเมลครบแล้ว');
    return setNotificationStatus_(book, job, 'needs_fix', 'MAIL_QUOTA_EXCEEDED');
  }
  return sendEmailNotificationJob_(auth, book, job, now, emailNotificationPayload_(book, group, notificationDay_(now), cache), uncertain, manual);
}

function sendEmailNotificationJob_(auth, book, job, now, payload, uncertain, manual) {
  var attempts = checkedTableSheet_(book, 'NotificationAttempts');
  var index = attempts.getLastRow() + 1;
  if (index > 10001) fail_('DATA_LIMIT', 'ประวัติการส่งแจ้งเตือนเต็ม');
  var stamp = now.toISOString();
  job.status = 'sending';
  job.retryKey = validRequestId_(Utilities.getUuid());
  job.retryStartedAt = stamp;
  job.requestHash = digestText_(JSON.stringify([payload.to, payload.subject, payload.body]));
  job.attemptCount = Number(job.attemptCount || 0) + 1;
  job.keyAttemptCount = 1;
  job.lastAttemptAt = stamp;
  job.lastError = '';
  var attempt = { jobId: job.id, attemptAt: stamp, result: 'sending', errorCode: '', attemptNumber: job.attemptCount, completedAt: '' };
  writeNotificationJob_(book, job);
  writeObject_(attempts, index, 'NotificationAttempts', attempt);
  SpreadsheetApp.flush();
  if (manual && uncertain) auth.properties.deleteProperty('DOCDUE_NOTIFICATION_RETRY_CONFIRMATION');
  try {
    MailApp.sendEmail({ to: payload.to, subject: payload.subject, body: payload.body });
    attempt.result = 'accepted';
  } catch (_) {
    // Apps Script does not expose a delivery receipt. A thrown send may have
    // reached Google, so require an owner review before any later resend.
    attempt.result = 'needs_review';
    attempt.errorCode = 'MAIL_RESULT_UNKNOWN';
  }
  attempt.completedAt = new Date().toISOString();
  writeObject_(attempts, index, 'NotificationAttempts', attempt);
  SpreadsheetApp.flush();
  applyNotificationResult_(job, attempt);
  writeNotificationJob_(book, job);
  SpreadsheetApp.flush();
  return job.status;
}

function applyNotificationResult_(job, attempt) {
  job.status = attempt.result;
  job.lastError = job.status === 'needs_review' ? notificationUnknownResultCode_(job) : attempt.errorCode;
  if (job.status === 'accepted') job.acceptedAt = new Date(attempt.completedAt).toISOString();
}

function notificationRetryGroup_(book, job, now) {
  // Historical jobs are evidence only and must never be retried implicitly.
  if (notificationChannel_(job) !== 'email') return null;
  var group = notificationGroup_(book, job.documentId, job.recipientId, notificationDay_(now));
  return group && scheduleRevision_(group.document) === scheduleRevision_(job) && group.due[0] === job.milestoneDays ? group : null;
}

function reviewNotificationJobs_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (_, book) {
      var now = new Date();
      return notificationJobs_(book).filter(function (job) {
        if (job.status === 'sending') setNotificationStatus_(book, job, 'needs_review', notificationUnknownResultCode_(job));
        return ['needs_fix', 'sending', 'retry', 'needs_review'].indexOf(job.status) !== -1;
      }).map(function (job) {
        var group = job.status === 'needs_review' && notificationRetryGroup_(book, job, now);
        return { jobId: job.id, status: job.status, lastError: job.lastError, attempts: job.attemptCount,
          confirmation: group && group.target ? notificationConfirmation_(job, group) : '' };
      });
    });
  });
}

function retryNotificationJobs_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth, book) {
      var selected = auth.properties.getProperty('DOCDUE_NOTIFICATION_RETRY_JOB_ID');
      var jobs = notificationJobs_(book);
      var job = jobs.find(function (row) { return row.id === selected; });
      if (!job || ['needs_fix', 'needs_review'].indexOf(job.status) === -1) fail_('NOT_RETRYABLE', 'เลือกงานรอแก้ไขหรือต้องตรวจสอบจากรายงานล่าสุด');
      var now = new Date();
      var group = notificationRetryGroup_(book, job, now);
      if (!group || notificationJobFor_(group, jobs, group.due[0]).id !== job.id) fail_('NOT_RETRYABLE', 'งานนี้ไม่ตรงกับรอบที่ถึงกำหนดล่าสุด');
      var status = processNotificationJob_(auth, book, group, job, now, true);
      return { jobId: job.id, status: status };
    });
  });
}

function sendEmailTest(request) {
  return withDatabase_(function (auth, book) {
    if (!request || typeof request !== 'object' || Array.isArray(request) || typeof request.recipientId !== 'string' || !request.recipientId.trim() || request.recipientId.length > 150) fail_('VALIDATION_FAILED', 'กรุณาเลือกผู้รับที่ถูกต้อง');
    var requestId = validRequestId_(request.requestId);
    var acknowledgeUncertainRequestId = request.acknowledgeUncertainRequestId ? validRequestId_(request.acknowledgeUncertainRequestId) : '';
    var signature = JSON.stringify({ recipientId: request.recipientId, acknowledgeUncertainRequestId: acknowledgeUncertainRequestId, recipientVersion: request.recipientVersion });
    var audits = readTable_(book, 'AuditLog');
    uniqueIds_(audits);
    var repeated = audits.find(function (row) { return row.id === requestId; });
    if (repeated) {
      var prior;
      try { prior = JSON.parse(repeated.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติการทดสอบอีเมลไม่ถูกต้อง'); }
      if (repeated.actor !== auth.email || prior.request !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว');
      if (prior.state === 'accepted') return { ok: true, data: { accepted: true } };
      if (prior.state === 'queued' && auth.properties.getProperty(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + requestId)) {
        return { ok: true, data: { queued: true, requestId: requestId } };
      }
      if (prior.state === 'queued') fail_('MAIL_TEST_QUEUE_UNAVAILABLE', mailErrorMessage_('MAIL_TEST_QUEUE_UNAVAILABLE'));
      if (prior.state === 'failed') fail_(prior.errorCode || 'MAIL_SEND_FAILED', mailErrorMessage_(prior.errorCode));
      failMailPending_(repeated.id);
    }
    if (request.statusOnly === true) fail_('NOT_FOUND', 'ไม่พบคำขอทดสอบอีเมล');
    var queued = mailTestQueue_(auth.properties).find(function (entry) { return entry.recipientId === request.recipientId; });
    if (queued && audits.some(function (row) { return row.id === queued.id && row.action === 'email-test-queued'; })) {
      if (queued.actor === auth.email && queued.request === signature) return { ok: true, data: { queued: true, requestId: queued.id } };
      fail_('MAIL_TEST_ALREADY_QUEUED', mailErrorMessage_('MAIL_TEST_ALREADY_QUEUED'));
    }
    if (queued) auth.properties.deleteProperty(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + queued.id);
    var target = mailTestTarget_(book, request);
    var uncertain = mailTestUncertain_(audits, request.recipientId, acknowledgeUncertainRequestId, auth.email, auth.owner);
    var auditSheet = book.getSheetByName('AuditLog');
    if (auditSheet.getLastRow() >= 10001) fail_('DATA_LIMIT', 'ประวัติเกินขอบเขตรุ่นนี้ กรุณาติดต่อผู้ดูแล');
    var audit = { id: requestId, documentId: '', before: '', actor: auth.email, at: new Date().toISOString() };
    var data = { request: signature, recipientId: request.recipientId, channel: 'email' };
    var row = auditSheet.getLastRow() + 1;
    if (auth.email !== auth.owner) {
      if (!auth.properties.getProperty(DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_)) fail_('MAIL_TEST_QUEUE_UNAVAILABLE', mailErrorMessage_('MAIL_TEST_QUEUE_UNAVAILABLE'));
      auth.properties.setProperty(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + requestId, JSON.stringify(Object.assign({ id: requestId, actor: auth.email, at: audit.at }, data)));
      writeMailTestState_(auditSheet, row, audit, data, 'queued');
      return { ok: true, data: { queued: true, requestId: requestId } };
    }
    checkMailTestQuota_();
    var errorCode = deliverMailTest_(auditSheet, row, audit, data, target, uncertain);
    if (errorCode) fail_(errorCode, mailErrorMessage_(errorCode));
    return { ok: true, data: { accepted: true } };
  }, 'MAIL_SEND_FAILED');
}

function mailTestTarget_(book, request) {
  if (pendingRecipientIds_(PropertiesService.getScriptProperties()).has(request.recipientId)) failRecipientConflict_();
  var recipients = readTable_(book, 'Recipients');
  uniqueIds_(recipients);
  var recipient = recipients.find(function (row) { return row.id === request.recipientId; });
  if (!recipient || !boolean_(recipient.active)) fail_('RECIPIENT_UNAVAILABLE', 'ผู้รับนี้ไม่มีอยู่หรือปิดใช้งานแล้ว');
  if (request.recipientVersion !== digestText_(JSON.stringify(recipientRowImage_(recipient)))) fail_('RECIPIENT_CHANGED', 'ข้อมูลผู้รับเปลี่ยนแล้ว กรุณาโหลดหน้าใหม่และเลือกผู้รับอีกครั้ง');
  var target = String(recipient.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) || target.length > 254 || recipients.some(function (row) {
    return row.id !== recipient.id && String(row.email || '').trim().toLowerCase() === target.toLowerCase();
  })) fail_('RECIPIENT_UNAVAILABLE', 'ผู้รับนี้ยังไม่มีอีเมลที่พร้อมส่ง');
  return target;
}

function mailTestUncertain_(audits, recipientId, acknowledgement, requester, owner) {
  var uncertain = [];
  audits.forEach(function (row) {
    if (row.action !== 'email-test-sending' && row.action !== 'email-test-unknown') return;
    var result;
    try { result = JSON.parse(row.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติการทดสอบอีเมลไม่ถูกต้อง'); }
    if (result.recipientId === recipientId && (result.state === 'sending' || result.state === 'unknown')) uncertain.push({ row: row, result: result });
  });
  var latest = uncertain.length ? uncertain[uncertain.length - 1].row : null;
  if (latest && requester !== owner && uncertain.some(function (item) { return item.row.actor !== requester; })) {
    fail_('MAIL_TEST_OWNER_REVIEW', mailErrorMessage_('MAIL_TEST_OWNER_REVIEW'));
  }
  if (latest && acknowledgement !== latest.id) failMailPending_(latest.id);
  if (acknowledgement && !latest) {
    // Allow retry when a client-side timeout never reached AuditLog.
    // Only reject if the acknowledged request already completed as accepted for this recipient.
    var priorAck = audits.find(function (row) { return row.id === acknowledgement; });
    if (priorAck) {
      var priorData = null;
      try { priorData = JSON.parse(priorAck.after); } catch (_) { priorData = null; }
      if (priorAck.action === 'email-test-accepted' && priorData && priorData.recipientId === recipientId) {
        fail_('VALIDATION_FAILED', 'คำขอทดสอบเดิมส่งสำเร็จแล้ว ไม่พบผลส่งที่ต้องตรวจสอบ');
      }
    }
  }
  return uncertain;
}

function checkMailTestQuota_() {
  if (remainingMailQuota_() < 1) fail_('MAIL_QUOTA_EXCEEDED', mailErrorMessage_('MAIL_QUOTA_EXCEEDED'));
}

function writeMailTestState_(sheet, row, audit, data, state, errorCode) {
  audit.action = 'email-test-' + state;
  audit.after = JSON.stringify(Object.assign({}, data, { state: state, errorCode: errorCode || '' }));
  writeObject_(sheet, row, 'AuditLog', audit);
  SpreadsheetApp.flush();
}

function deliverMailTest_(sheet, row, audit, data, target, uncertain, queueProperties) {
  writeMailTestState_(sheet, row, audit, data, 'sending');
  // The queue entry is consumed before delivery. An interrupted send is reviewed, never retried automatically.
  if (queueProperties) queueProperties.deleteProperty(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + audit.id);
  uncertain.forEach(function (pending) {
    pending.row.action = 'email-test-checked';
    pending.row.after = JSON.stringify(Object.assign({}, pending.result, { state: 'checked-no-message', errorCode: 'MAIL_RESULT_UNKNOWN' }));
    writeObject_(sheet, physicalRow_(sheet, pending.row.id), 'AuditLog', pending.row);
  });
  if (uncertain.length) SpreadsheetApp.flush();
  var errorCode = '';
  try {
    MailApp.sendEmail({ to: target, subject: '[ทดสอบ] DocDue', body: 'ข้อความทดสอบจากระบบ DocDue โดย EPE Packaging (Thailand) Co.,Ltd' });
  } catch (_) {
    errorCode = 'MAIL_RESULT_UNKNOWN';
  }
  writeMailTestState_(sheet, row, audit, data, errorCode ? 'unknown' : 'accepted', errorCode);
  return errorCode;
}

function mailTestQueue_(properties) {
  var entries = properties.getProperties();
  return Object.keys(entries).filter(function (key) {
    return key.indexOf(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_) === 0;
  }).map(function (key) { return JSON.parse(entries[key]); });
}

function installEmailTestTrigger_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth) {
      remainingMailQuota_();
      var key = DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_;
      var uid = auth.properties.getProperty(key);
      var current = null;
      ScriptApp.getProjectTriggers().forEach(function (trigger) {
        if (trigger.getHandlerFunction() !== 'runEmailTestTrigger_') return;
        if (trigger.getUniqueId() === uid && trigger.getEventType() === ScriptApp.EventType.CLOCK) current = trigger;
        else ScriptApp.deleteTrigger(trigger);
      });
      if (!current) {
        current = ScriptApp.newTrigger('runEmailTestTrigger_').timeBased().everyMinutes(5).create();
        auth.properties.setProperty(key, current.getUniqueId());
      }
      return { reused: current.getUniqueId() === uid, intervalMinutes: 5 };
    });
  });
}

function runEmailTestTrigger_(event) {
  return notificationCommand_(function () {
    var properties = PropertiesService.getScriptProperties();
    verifyNotificationTrigger_(properties, event, DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_);
    if (!mailTestQueue_(properties).length) return { processed: 0 };
    return withDatabaseLock_(notificationOwner_(event, DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_), function (auth, book) {
      var audits = readTable_(book, 'AuditLog');
      uniqueIds_(audits);
      var editors = book.getEditors().map(function (user) { return (user.getEmail() || '').trim().toLowerCase(); });
      var sheet = book.getSheetByName('AuditLog');
      var entries = mailTestQueue_(properties).sort(function (a, b) { return a.at.localeCompare(b.at); }).slice(0, 5);
      entries.forEach(function (entry) {
        var key = DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + entry.id;
        var audit = audits.find(function (row) { return row.id === entry.id && row.actor === entry.actor && row.at === entry.at && row.action === 'email-test-queued'; });
        var data = { request: entry.request, recipientId: entry.recipientId, channel: 'email' };
        if (!audit || audit.after !== JSON.stringify(Object.assign({}, data, { state: 'queued', errorCode: '' }))) {
          properties.deleteProperty(key);
          return;
        }
        var row = physicalRow_(sheet, audit.id);
        var request = JSON.parse(entry.request);
        var target;
        var uncertain;
        try {
          if (editors.indexOf(entry.actor) === -1 && entry.actor !== auth.email) fail_('ACCESS_DENIED', 'ผู้ขอส่งไม่มีสิทธิ์เข้าถึงแล้ว');
          target = mailTestTarget_(book, request);
          uncertain = mailTestUncertain_(audits, entry.recipientId, request.acknowledgeUncertainRequestId, entry.actor, auth.email);
          checkMailTestQuota_();
        } catch (error) {
          var code = error.safeCode === 'MAIL_RESULT_UNKNOWN' ? 'MAIL_TEST_OWNER_REVIEW' : error.safeCode;
          var knownRejection = ['ACCESS_DENIED', 'RECIPIENT_RECOVERY_CONFLICT', 'RECIPIENT_CHANGED', 'RECIPIENT_UNAVAILABLE', 'VALIDATION_FAILED', 'MAIL_CONFIG_REQUIRED', 'MAIL_QUOTA_EXCEEDED', 'MAIL_TEST_OWNER_REVIEW'].indexOf(code) !== -1;
          writeMailTestState_(sheet, row, audit, data, 'failed', knownRejection ? code : 'MAIL_TEST_REJECTED');
          properties.deleteProperty(key);
          return;
        }
        deliverMailTest_(sheet, row, audit, data, target, uncertain, properties);
      });
      return { processed: entries.length };
    });
  });
}

function mailErrorMessage_(code) {
  var messages = {
    RECIPIENT_RECOVERY_CONFLICT: 'ข้อมูลผู้รับขัดแย้ง กรุณาให้เจ้าของชีตตรวจคำขอที่ค้าง',
    MAIL_CONFIG_REQUIRED: 'บัญชีเจ้าของระบบยังไม่ได้อนุญาตสิทธิ์ส่งอีเมล',
    MAIL_QUOTA_EXCEEDED: 'โควตาอีเมลของบัญชีเจ้าของระบบหมดสำหรับวันนี้',
    MAIL_TEST_QUEUE_UNAVAILABLE: 'คิวทดสอบยังไม่พร้อม กรุณาให้เจ้าของชีตตรวจ Trigger',
    MAIL_TEST_ALREADY_QUEUED: 'ผู้รับนี้มีคำขอทดสอบรอส่งอยู่',
    MAIL_TEST_OWNER_REVIEW: 'ให้เจ้าของชีตตรวจผลคำขอก่อนหน้าก่อนส่งทดสอบอีกครั้ง',
    MAIL_TEST_REJECTED: 'ระบบหยุดคำขอก่อนส่งอีเมล กรุณาให้เจ้าของชีตตรวจคิว',
    MAIL_RESULT_UNKNOWN: 'ยังยืนยันผลส่งอีเมลไม่ได้ กรุณาตรวจกล่องจดหมายก่อนส่งใหม่',
    MAIL_SEND_FAILED: 'ส่งอีเมลทดสอบไม่สำเร็จ กรุณาให้ผู้ดูแลตรวจการตั้งค่าอีเมล'
  };
  return messages[code] || messages.MAIL_SEND_FAILED;
}

function validEmailAddress_(value) {
  if (typeof value !== 'string') fail_('VALIDATION_FAILED', 'กรุณาระบุอีเมลผู้รับให้ถูกต้อง');
  var email = value.trim();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail_('VALIDATION_FAILED', 'กรุณาระบุอีเมลผู้รับให้ถูกต้อง');
  return email;
}

function uniqueRecipientEmails_(rows) {
  var emails = new Set();
  rows.forEach(function (row) {
    var email = String(row.email || '').trim();
    if (!email) return;
    var normalized = email.toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || emails.has(normalized)) {
      fail_('DATA_INVALID', 'พบอีเมลผู้รับที่ไม่ถูกต้องหรือซ้ำกันในฐานข้อมูล');
    }
    emails.add(normalized);
  });
  return emails;
}

function pendingRecipientTransactions_(properties) {
  var propertyMap = properties.getProperties();
  return Object.keys(propertyMap).filter(function (key) { return /^PENDING_RECIPIENT_[0-9a-f-]{36}$/i.test(key); }).map(function (key) {
    var transaction;
    try { transaction = JSON.parse(propertyMap[key]); } catch (_) { fail_('DATA_INVALID', 'ข้อมูลกู้คืนผู้รับที่ค้างไม่ถูกต้อง'); }
    if (!transaction || key !== 'PENDING_RECIPIENT_' + transaction.requestId || !transaction.after || !transaction.after.id) fail_('DATA_INVALID', 'ข้อมูลกู้คืนผู้รับที่ค้างไม่สมบูรณ์');
    return transaction;
  });
}

function pendingRecipientIds_(properties) {
  return new Set(pendingRecipientTransactions_(properties).map(function (transaction) { return transaction.after.id; }));
}

function assertNewRecipientSelections_(properties, ids, original, notify) {
  if (!ids.length) return;
  var existing = new Set(original && (!notify || boolean_(original.notify)) ? array_(original.recipientIds) : []);
  var blocked = pendingRecipientIds_(properties);
  if (ids.some(function (id) { return !existing.has(id) && blocked.has(id); })) failRecipientConflict_();
}

function failRecipientConflict_() {
  fail_('RECIPIENT_RECOVERY_CONFLICT', mailErrorMessage_('RECIPIENT_RECOVERY_CONFLICT'));
}

function recipientVersion_(row) {
  return row ? digestText_(JSON.stringify(recipientRowImage_(row))) : 'missing';
}

function reviewRecipientConflicts_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth, book) {
      var rows = readTable_(book, 'Recipients');
      return pendingRecipientTransactions_(auth.properties).filter(function (transaction) { return transaction.conflict; }).map(function (transaction) {
        var current = rows.find(function (row) { return row.id === transaction.after.id; });
        return { requestId: transaction.requestId, recipientId: transaction.after.id, currentVersion: recipientVersion_(current), action: transaction.audit.action };
      });
    });
  });
}

function retryRecipientConflict_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth, book) {
      var properties = auth.properties;
      var requestId = validRequestId_(properties.getProperty('DOCDUE_RECIPIENT_RECOVERY_REQUEST_ID'));
      var decision = properties.getProperty('DOCDUE_RECIPIENT_RECOVERY_DECISION');
      var expected = properties.getProperty('DOCDUE_RECIPIENT_RECOVERY_VERSION');
      if (decision !== 'keep-current' && decision !== 'apply-pending') fail_('VALIDATION_FAILED', 'กรุณาเลือกวิธีกู้คืนผู้รับ');
      var key = 'PENDING_RECIPIENT_' + requestId;
      var transaction = JSON.parse(properties.getProperty(key) || 'null');
      if (!transaction || !transaction.conflict) fail_('NOT_FOUND', 'ไม่พบคำขอผู้รับที่ขัดแย้ง');
      var rows = readTable_(book, 'Recipients');
      uniqueIds_(rows);
      var current = rows.find(function (row) { return row.id === transaction.after.id; });
      if (recipientVersion_(current) !== expected) fail_('CONFLICT', 'ข้อมูลผู้รับเปลี่ยนไป กรุณาตรวจเวอร์ชันล่าสุด');
      if (!canAppendRow_(book.getSheetByName('AuditLog')) || (decision === 'apply-pending' && !current && !canAppendRow_(book.getSheetByName('Recipients')))) fail_('DATA_LIMIT', 'ยังไม่มีพื้นที่สำหรับกู้คืนผู้รับ');
      // Persist the reviewed choice before changing the row so interruption can replay it safely.
      transaction.resolution = { decision: decision, version: expected };
      delete transaction.conflict;
      properties.setProperty(key, JSON.stringify(transaction));
      recoverRecipientWrites_(book, properties);
      if (properties.getProperty(key)) failRecipientConflict_();
      ['REQUEST_ID', 'DECISION', 'VERSION'].forEach(function (suffix) { properties.deleteProperty('DOCDUE_RECIPIENT_RECOVERY_' + suffix); });
      return { requestId: requestId, recipientId: transaction.after.id, decision: decision };
    });
  });
}

function recoverRecipientWrites_(book, properties) {
  var auditSheet = book.getSheetByName('AuditLog');
  pendingRecipientTransactions_(properties).forEach(function (transaction) {
    if (transaction.conflict) return;
    var key = 'PENDING_RECIPIENT_' + transaction.requestId;
    var audit = transaction.audit;
    var after = recipientRowImage_(transaction.after);
    var before = transaction.before ? recipientRowImage_(transaction.before) : null;
    if (!audit || audit.id !== transaction.requestId || !after || !after.id || transaction.signature !== JSON.parse(audit.after).request) fail_('DATA_INVALID', 'ข้อมูลกู้คืนผู้รับที่ค้างไม่สมบูรณ์');
    var auditRows = readTable_(book, 'AuditLog');
    uniqueIds_(auditRows);
    var existingAudit = auditRows.find(function (row) { return row.id === audit.id; });
    if (existingAudit) {
      var prior;
      try { prior = JSON.parse(existingAudit.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติผู้รับไม่ถูกต้อง'); }
      if (existingAudit.actor !== transaction.actor || prior.request !== transaction.signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว');
      properties.deleteProperty(key);
      return;
    }
    // Keep reads available when an old or interrupted transaction reaches the
    // audit limit. Leave it pending so it can be completed after the log is
    // archived; never mutate the recipient row without room for its audit.
    var rows = readTable_(book, 'Recipients');
    uniqueIds_(rows);
    var current = rows.find(function (row) { return row.id === after.id; });
    var matchesAfter = current && JSON.stringify(recipientRowImage_(current)) === JSON.stringify(after);
    var resolution = transaction.resolution;
    var keep = resolution && resolution.decision === 'keep-current';
    var matchesBase = resolution ? resolution.version === recipientVersion_(current) :
      before ? current && JSON.stringify(recipientRowImage_(current)) === JSON.stringify(before) : !current;
    var email = String(after.email || '').trim().toLowerCase();
    var emailTaken = !keep && email && rows.some(function (row) { return row.id !== after.id && String(row.email || '').trim().toLowerCase() === email; });
    if ((!matchesBase && (keep || !matchesAfter)) || emailTaken) {
      transaction.conflict = true;
      delete transaction.resolution;
      properties.setProperty(key, JSON.stringify(transaction));
      return;
    }
    if (!canAppendRow_(auditSheet)) return;
    if (!keep && !matchesAfter) {
      var sheet = book.getSheetByName('Recipients');
      if (!current && !canAppendRow_(sheet)) return;
      writeObject_(sheet, physicalRow_(sheet, after.id) || sheet.getLastRow() + 1, 'Recipients', after);
      SpreadsheetApp.flush();
      var stored = readTable_(book, 'Recipients').find(function (row) { return row.id === after.id; });
      if (!stored || JSON.stringify(recipientRowImage_(stored)) !== JSON.stringify(after)) fail_('WRITE_FAILED', 'ยังยืนยันข้อมูลผู้รับไม่ได้ กรุณาลองคำขอเดิมอีกครั้ง');
    }
    if (keep) {
      audit.action = 'recipient:kept-current';
      audit.after = JSON.stringify({ request: transaction.signature, recipient: recipientAuditImage_(current) });
    }
    if (resolution || (before && (String(before.email || '').trim().toLowerCase() !== String(after.email || '').trim().toLowerCase() || (boolean_(before.active) && !boolean_(after.active))))) {
      retireNotificationJobs_(book, 'cancelled', function (job) { return job.recipientId === after.id; });
    }
    writeObject_(auditSheet, auditSheet.getLastRow() + 1, 'AuditLog', audit);
    SpreadsheetApp.flush();
    properties.deleteProperty(key);
  });
}

function recipientRowImage_(row) {
  var image = {};
  DOCDUE_SCHEMA_.Recipients.forEach(function (key) {
    var value = row[key];
    image[key] = value instanceof Date ? value.toISOString() : value === undefined || value === null ? '' : value;
  });
  return image;
}

function recipientAuditImage_(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, active: boolean_(row.active), emailConfigured: Boolean(String(row.email || '').trim()) };
}

function digestText_(value) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8).map(function (byte) {
    return ('0' + (byte & 255).toString(16)).slice(-2);
  }).join('');
}

function rowImage_(row) {
  var image = {};
  DOCDUE_SCHEMA_.Documents.forEach(function (key) {
    var value = row[key];
    if (['companyName', 'documentNumber', 'expiryMode', 'attachment', 'documentType', 'location', 'budget', 'closeNote'].indexOf(key) !== -1 && (value === undefined || value === null)) value = '';
    if (key === 'scheduleRevision') value = scheduleRevision_(row);
    image[key] = value instanceof Date ? (key === 'startDate' || key === 'endDate' ? date_(value) : value.toISOString()) : value;
  });
  return image;
}

function sheetValue_(value) {
  if (value === undefined || value === null) return '';
  // Prefix formula-like strings, including literal leading quotes, as text.
  return typeof value === 'string' && /^['=+\-@]/.test(value) ? "'" + value : value;
}

function payloadPartsSheet_(book) {
  var sheet = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  if (!sheet) sheet = book.insertSheet(DOCDUE_PARTS_SHEET_);
  if (!sheet.getLastRow()) {
    sheet.getRange(1, 1, 1, DOCDUE_PARTS_HEADER_.length).setValues([DOCDUE_PARTS_HEADER_]);
    if (typeof sheet.setFrozenRows === 'function') sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  }
  if (sheet.getLastColumn() !== DOCDUE_PARTS_HEADER_.length ||
      JSON.stringify(sheet.getRange(1, 1, 1, DOCDUE_PARTS_HEADER_.length).getValues()[0]) !== JSON.stringify(DOCDUE_PARTS_HEADER_)) {
    fail_('SCHEMA_INVALID', 'กรุณาให้เจ้าของชีตตรวจแท็บ DocumentPayloadParts');
  }
  return sheet;
}

function payloadPartsIndex_(book) {
  var sheet = payloadPartsSheet_(book);
  var last = sheet.getLastRow();
  if (last > DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'ชีต DocumentPayloadParts เต็ม');
  var groups = new Map();
  if (last > 1) sheet.getRange(2, 1, last - 1, 2).getValues().forEach(function (row, offset) {
    if (!row[0] && row[1] === '') return;
    var parts = groups.get(row[0]) || new Map();
    if (!Number.isSafeInteger(row[1]) || row[1] < 0 || parts.has(row[1])) invalidPayloadParts_();
    parts.set(row[1], offset + 2);
    groups.set(row[0], parts);
  });
  return { sheet: sheet, groups: groups };
}

function invalidPayloadParts_() {
  fail_('DATA_INVALID', 'ข้อมูลใน DocumentPayloadParts ไม่ครบหรือ checksum ไม่ตรง');
}

function payloadPartsSpec_(table, field, object) {
  var value = object[field];
  if (typeof value !== 'string' || value.length <= DOCDUE_PART_SIZE_) return null;
  var hash = digestText_(value);
  // A pending journal may be retried with a new timestamp and document UUID
  // before the journal itself exists. Its request ID gives staging a stable key.
  var journal = table === 'AuditLog' && /^(?:(?:pending|conflict):)?(?:create|update|close|renew)$/.test(object.action);
  var key = journal ? 'a-' + object.id + '-' + field : 'h-' + hash;
  var chunks = [];
  for (var start = 0; start < value.length;) {
    var end = Math.min(start + DOCDUE_PART_SIZE_ - 1, value.length);
    if (end < value.length && /[\uD800-\uDBFF]/.test(value.charAt(end - 1))) end--;
    // A text prefix prevents formula, number and date coercion in Sheets.
    chunks.push('~' + value.slice(start, end));
    start = end;
  }
  return { key: key, hash: hash, chunks: chunks };
}

function reservePayloadRows_(index, specs) {
  var missing = 0;
  var seen = new Set();
  specs.forEach(function (spec) {
    if (seen.has(spec.key)) return;
    seen.add(spec.key);
    var rows = index.groups.get(spec.key);
    spec.chunks.forEach(function (_, i) { if (!rows || !rows.has(i)) missing++; });
  });
  var end = index.sheet.getLastRow() + missing;
  if (end > DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'ชีต DocumentPayloadParts เต็ม');
  var grid = index.sheet.getMaxRows();
  if (end > grid) index.sheet.insertRowsAfter(grid, end - grid);
}

function preflightDocumentParts_(book, audit, documents) {
  var specs = DOCDUE_PART_FIELDS_.AuditLog.map(function (field) { return payloadPartsSpec_('AuditLog', field, audit); });
  documents.forEach(function (doc) { specs.push(payloadPartsSpec_('Documents', 'recipientIds', doc)); });
  specs = specs.filter(Boolean);
  if (specs.length) reservePayloadRows_(payloadPartsIndex_(book), specs);
}

// Read consecutive physical rows together. An interrupted batch may have
// resumed at the end of the sheet, so logical order comes from partIndex.
function readPayloadChunks_(index, key, count) {
  var rows = index.groups.get(key);
  if (!rows || rows.size < count) invalidPayloadParts_();
  var chunks = [];
  for (var i = 0; i < count;) {
    var first = rows.get(i);
    if (!first) invalidPayloadParts_();
    var n = 1;
    while (i + n < count && rows.get(i + n) === first + n) n++;
    index.sheet.getRange(first, 3, n, 1).getValues().forEach(function (row) {
      if (typeof row[0] !== 'string' || !row[0].startsWith('~')) invalidPayloadParts_();
      chunks.push(row[0].slice(1));
    });
    i += n;
  }
  return chunks.join('');
}

function decodePayload_(index, marker, field, object) {
  var match = /^docdue-parts:v1:([1-9]\d*):([a-f0-9]{64}):([\w-]+)$/.exec(marker);
  if (!match || Number(match[1]) > DOCDUE_ROW_LIMIT_ ||
      (match[3] !== 'a-' + object.id + '-' + field && match[3] !== 'h-' + match[2])) invalidPayloadParts_();
  var value = readPayloadChunks_(index, match[3], Number(match[1]));
  if (digestText_(value) !== match[2]) invalidPayloadParts_();
  return value;
}

function storePayloadParts_(index, spec, unpublishedJournal) {
  var rows = index.groups.get(spec.key) || new Map();
  var append = [];
  if (rows.size && !unpublishedJournal) {
    if (rows.size < spec.chunks.length || digestText_(readPayloadChunks_(index, spec.key, spec.chunks.length)) !== spec.hash) invalidPayloadParts_();
  } else {
    spec.chunks.forEach(function (chunk, i) {
      if (rows.has(i)) index.sheet.getRange(rows.get(i), 3, 1, 1).setValues([[chunk]]);
      else append.push([spec.key, i, chunk]);
    });
    if (append.length) index.sheet.getRange(index.sheet.getLastRow() + 1, 1, append.length, 3).setValues(append);
    SpreadsheetApp.flush();
  }
  return 'docdue-parts:v1:' + spec.chunks.length + ':' + spec.hash + ':' + spec.key;
}

function writeObject_(sheet, index, table, object) {
  var encoded = {};
  var specs = [];
  (DOCDUE_PART_FIELDS_[table] || []).forEach(function (field) {
    var spec = payloadPartsSpec_(table, field, object);
    if (spec) { spec.field = field; specs.push(spec); }
  });
  if (specs.length) {
    var parts = payloadPartsIndex_(sheet.getParent());
    reservePayloadRows_(parts, specs);
    specs.forEach(function (spec) {
      encoded[spec.field] = storePayloadParts_(parts, spec, spec.key.startsWith('a-') && index > sheet.getLastRow());
    });
  }
  var values = DOCDUE_SCHEMA_[table].map(function (key) { return sheetValue_(encoded[key] || object[key]); });
  if (index > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), index - sheet.getMaxRows());
  sheet.getRange(index, 1, 1, values.length).setValues([values]);
}

function physicalRow_(sheet, id) {
  if (sheet.getLastRow() < 2) return null;
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  var matches = [];
  ids.forEach(function (row, offset) { if (row[0] === id) matches.push(offset + 2); });
  if (matches.length > 1) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำ');
  return matches.length ? matches[0] : null;
}

function documentConflictRows_(audit) {
  var envelope = JSON.parse(audit.after);
  return audit.action.endsWith(':renew') ? envelope.changes.filter(function (change) {
    return change.table === 'Documents';
  }).map(function (change) { return change.after; }) : [envelope.document];
}

function documentConflicts_(audits) {
  var keys = new Set();
  audits.filter(function (audit) { return /^conflict:(create|update|close|renew)$/.test(audit.action); }).forEach(function (audit) {
    keys.add(audit.documentId);
    documentConflictRows_(audit).forEach(function (row) {
      keys.add(row.id);
      if (row.seriesId) keys.add(row.seriesId);
    });
  });
  return keys;
}

function documentRecoveryBlocked_(row, conflicts) {
  return conflicts.has(row.id) || conflicts.has(row.seriesId);
}

function assertDocumentRecoveryAvailable_(row, conflicts) {
  if (documentRecoveryBlocked_(row, conflicts)) fail_('DOCUMENT_RECOVERY_CONFLICT', 'ข้อมูลเอกสารขัดแย้ง กรุณาให้เจ้าของชีตตรวจการบันทึกที่ค้าง');
}

function assertRecoveryRequestAvailable_(audit) {
  if (audit.action.indexOf('conflict:') === 0) fail_('DOCUMENT_RECOVERY_CONFLICT', 'ข้อมูลเอกสารขัดแย้ง กรุณาให้เจ้าของชีตตรวจการบันทึกที่ค้าง');
}

function reviewDocumentConflicts_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (_, book) {
      return readTable_(book, 'AuditLog').filter(function (audit) {
        return audit.action.indexOf('conflict:') === 0;
      }).map(function (audit) {
        return { requestId: audit.id, documentId: audit.documentId, action: audit.action };
      });
    });
  });
}

function retryDocumentConflict_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth, book) {
      var requestId = validRequestId_(auth.properties.getProperty('DOCDUE_DOCUMENT_RECOVERY_REQUEST_ID'));
      var audits = readTable_(book, 'AuditLog');
      uniqueIds_(audits);
      var audit = audits.find(function (row) { return row.id === requestId && /^conflict:(create|update|close|renew)$/.test(row.action); });
      if (!audit) fail_('NOT_FOUND', 'ไม่พบคำขอกู้คืนที่ขัดแย้ง');
      var documents = readTable_(book, 'Documents');
      var otherAudits = audits.filter(function (row) { return row.id !== requestId; });
      var otherConflicts = documentConflicts_(otherAudits);
      documentConflictRows_(audit).forEach(function (row) {
        assertDocumentRecoveryAvailable_(row, otherConflicts);
        if (row.lifecycle === 'active') assertUniqueDocumentNumber_(row.documentNumber, row.seriesId || row.id, documents, otherAudits);
      });
      audit.action = audit.action.replace('conflict:', 'pending:');
      recoverDocumentAudit_(book, audit);
      assertRecoveryRequestAvailable_(audit);
      if (audit.action.indexOf('pending:') === 0) fail_('DATA_LIMIT', 'ยังไม่มีพื้นที่สำหรับกู้คืนเอกสาร');
      auth.properties.deleteProperty('DOCDUE_DOCUMENT_RECOVERY_REQUEST_ID');
      return { requestId: requestId, action: audit.action };
    });
  });
}

function recoverWrites_(book) {
  var audits = readTable_(book, 'AuditLog');
  var pending = audits.filter(function (row) { return /^pending:(create|update|close|renew)$/.test(row.action); });
  pending.forEach(function (audit) { recoverDocumentAudit_(book, audit); });
  return pending.length ? null : documentConflicts_(audits);
}

function recoverDocumentAudit_(book, audit) {
  try {
    if (audit.action === 'pending:renew') recoverRenewal_(book, audit);
    else recoverSingleDocument_(book, audit);
  } catch (error) {
    if (error.safeCode !== 'DOCUMENT_RECOVERY_CONFLICT') throw error;
    audit.action = audit.action.replace('pending:', 'conflict:');
    var sheet = book.getSheetByName('AuditLog');
    writeObject_(sheet, physicalRow_(sheet, audit.id), 'AuditLog', audit);
    SpreadsheetApp.flush();
  }
}

function recoverSingleDocument_(book, audit) {
  var auditSheet = book.getSheetByName('AuditLog');
  var docSheet = book.getSheetByName('Documents');
  var envelope, before;
  try { envelope = JSON.parse(audit.after); before = JSON.parse(audit.before); } catch (_) { fail_('DATA_INVALID', 'ประวัติการบันทึกที่ค้างไม่ถูกต้อง'); }
  var after = envelope.document;
  if (!after || after.id !== audit.documentId || typeof envelope.request !== 'string' || !Number.isSafeInteger(after.revision)) fail_('DATA_INVALID', 'ประวัติการบันทึกที่ค้างไม่สมบูรณ์');
  after = rowImage_(after);
  if (before) before = rowImage_(before);
  var rows = readTable_(book, 'Documents');
  uniqueIds_(rows);
  var current = rows.find(function (row) { return row.id === after.id; });
  var isAfter = current && JSON.stringify(rowImage_(current)) === JSON.stringify(after);
  if (!isAfter) {
    var isBefore = before ? current && JSON.stringify(rowImage_(current)) === JSON.stringify(before) : !current;
    if (!isBefore) fail_('DOCUMENT_RECOVERY_CONFLICT', 'ข้อมูลเปลี่ยนระหว่างการบันทึกที่ค้าง');
    if (audit.action === 'pending:create' && !canAppendRow_(docSheet)) return;
    var index = physicalRow_(docSheet, after.id) || docSheet.getLastRow() + 1;
    writeObject_(docSheet, index, 'Documents', after);
    SpreadsheetApp.flush();
    // Verify readback before marking the journal committed.
    var stored = readTable_(book, 'Documents').find(function (row) { return row.id === after.id; });
    if (!stored || JSON.stringify(rowImage_(stored)) !== JSON.stringify(after)) fail_('WRITE_FAILED', 'ยังยืนยันข้อมูลที่บันทึกไม่ได้ กรุณาลองคำขอเดิมอีกครั้ง');
  }
  if (before) cancelChangedDocumentJobs_(book, before, after);
  audit.action = audit.action.slice('pending:'.length);
  writeObject_(auditSheet, physicalRow_(auditSheet, audit.id), 'AuditLog', audit);
  SpreadsheetApp.flush();
}

function checkedTableSheet_(book, name) {
  var sheet = book.getSheetByName(name);
  var columns = DOCDUE_SCHEMA_[name];
  if (!sheet) fail_('SCHEMA_INVALID', 'ฐานข้อมูลขาดแท็บ ' + name);
  var header = sheet.getRange(1, 1, 1, columns.length).getValues()[0];
  if (columns.some(function (column, index) { return header[index] !== column; }) || sheet.getLastColumn() !== columns.length) fail_('SCHEMA_INVALID', 'หัวตารางของแท็บ ' + name + ' ไม่ตรงกับระบบ');
  return sheet;
}

function readTable_(book, name) {
  var sheet = checkedTableSheet_(book, name);
  var columns = DOCDUE_SCHEMA_[name];
  var last = sheet.getLastRow();
  if (last > DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'แท็บ ' + name + ' มีข้อมูลเกินขอบเขตรุ่นนี้ กรุณาให้ผู้ดูแลตรวจสอบ');
  if (last < 2) return [];
  var parts;
  return sheet.getRange(2, 1, last - 1, columns.length).getValues().filter(function (values) { return values.some(function (value) { return value !== ''; }); }).map(function (values) {
    var row = {};
    columns.forEach(function (column, index) { row[column] = values[index]; });
    (DOCDUE_PART_FIELDS_[name] || []).forEach(function (field) {
      if (typeof row[field] === 'string' && row[field].startsWith('docdue-parts:')) {
        if (!parts) parts = payloadPartsIndex_(book);
        row[field] = decodePayload_(parts, row[field], field, row);
      }
    });
    return row;
  });
}

function text_(value) {
  if (typeof value !== 'string' || !value.trim()) fail_('DATA_INVALID', 'พบข้อมูลบังคับที่ว่างหรือชนิดข้อมูลไม่ถูกต้อง');
  return value.trim();
}

function boolean_(value) {
  if (value === true || value === 'TRUE') return true;
  if (value === false || value === 'FALSE') return false;
  fail_('DATA_INVALID', 'ค่าเปิดใช้งานในฐานข้อมูลต้องเป็น TRUE หรือ FALSE');
}

function array_(value) {
  try { var parsed = JSON.parse(value); if (Array.isArray(parsed)) return parsed; } catch (_) { /* Fail below, never substitute an empty list. */ }
  fail_('DATA_INVALID', 'ข้อมูลรอบเตือนหรือผู้รับต้องเป็น JSON array');
}

function date_(value) {
  if (value instanceof Date) value = Utilities.formatDate(value, DOCDUE_TIMEZONE_, 'yyyy-MM-dd');
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail_('DATA_INVALID', 'วันที่ในฐานข้อมูลต้องเป็น YYYY-MM-DD หรือวันที่ Google Sheets');
  var timestamp = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) fail_('DATA_INVALID', 'พบวันที่ไม่มีอยู่จริงในฐานข้อมูล');
  return value;
}

function uniqueIds_(rows) {
  var ids = rows.map(function (row) { return text_(row.id); });
  if (new Set(ids).size !== ids.length) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำในฐานข้อมูล');
}

function canAppendRow_(sheet) {
  return sheet.getLastRow() <= DOCDUE_ROW_LIMIT_;
}

function documentCapacityError_(table, pending) {
  var error = { code: 'DATA_LIMIT', table: table, message: 'ชีต ' + table + ' เต็ม กรุณาติดต่อผู้ดูแล' };
  if (pending) error.pending = true;
  return { ok: false, error: error };
}

function renewalCapacity_(book) {
  var capacity = {};
  ['Documents', 'AuditLog'].forEach(function (name) {
    capacity[name] = { used: book.getSheetByName(name).getLastRow() - 1, limit: DOCDUE_ROW_LIMIT_ };
  });
  return capacity;
}

function collectAttachmentFileId_(target, raw) {
  if (!raw) return;
  var value = typeof raw === 'string' ? null : raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch (_) { return; }
  }
  if (value && typeof value.fileId === 'string' && value.fileId) target.add(value.fileId);
}

// Read-only owner helper to inspect unreferenced attachment files in Drive.
// Never deletes files automatically; the owner reviews and deletes manually.
function listUnreferencedAttachments_() {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth, book) {
      var referenced = new Set();
      readTable_(book, 'Documents').forEach(function (row) {
        collectAttachmentFileId_(referenced, row.attachment);
      });
      readTable_(book, 'AuditLog').forEach(function (audit) {
        [audit.before, audit.after].forEach(function (raw) {
          if (!raw) return;
          var parsed;
          try { parsed = JSON.parse(raw); } catch (_) { return; }
          if (!parsed || typeof parsed !== 'object') return;
          collectAttachmentFileId_(referenced, parsed.attachment);
          if (parsed.document) collectAttachmentFileId_(referenced, parsed.document.attachment);
          if (Array.isArray(parsed.changes)) {
            parsed.changes.forEach(function (change) {
              if (change && change.before) collectAttachmentFileId_(referenced, change.before.attachment);
              if (change && change.after) collectAttachmentFileId_(referenced, change.after.attachment);
            });
          }
        });
      });
      var listed = attachmentService_(auth, { operation: 'list' });
      var files = Array.isArray(listed.files) ? listed.files : [];
      var unreferenced = files.filter(function (file) { return !referenced.has(file.fileId); });
      return { referencedCount: referenced.size, totalFiles: files.length, unreferencedCount: unreferenced.length, unreferenced: unreferenced };
    });
  });
}

// Run in the Apps Script editor. Not callable through google.script.run.
function verifySetup_() {
  var auth = authorize_();
  var book = auth.book;
  Object.keys(DOCDUE_SCHEMA_).forEach(function (name) { readTable_(book, name); });
  var result = getBootstrap();
  if (!result.ok) fail_(result.error.code, result.error.message);
  var capacity = renewalCapacity_(book);
  var partsSheet = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  var partsCapacity = partsSheet ? { used: Math.max(0, partsSheet.getLastRow() - 1), limit: DOCDUE_ROW_LIMIT_ } : null;
  console.log(JSON.stringify({ renewalCapacity: capacity, payloadPartsCapacity: partsCapacity }));
  return { ok: true, renewalCapacity: capacity, payloadPartsCapacity: partsCapacity, sheets: Object.keys(DOCDUE_SCHEMA_), documentCount: result.data.records.length, branchCount: result.data.branches.length, timezone: book.getSpreadsheetTimeZone(), user: auth.email };
}
