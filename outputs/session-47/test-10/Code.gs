// TEST PROJECT ONLY — 10:00–11:00 Asia/Bangkok
// DocDue storage and notifications. Private Apps Script functions end in _.
var DOCDUE_TIMEZONE_ = 'Asia/Bangkok';
var DOCDUE_ROW_LIMIT_ = 10000;
var DOCDUE_ARCHIVE_RETENTION_DAYS_ = 365;
var DOCDUE_ARCHIVE_PRESSURE_RATIO_ = 0.75;
var DOCDUE_ARCHIVE_PRESSURE_RETENTION_DAYS_ = 90;
var DOCDUE_ARCHIVE_WARN_PERCENT_ = 75;
var DOCDUE_ARCHIVE_ALERT_PERCENT_ = 90;
var DOCDUE_ARCHIVE_BATCH_LIMIT_ = 500;
var DOCDUE_ARCHIVE_BOOK_PREFIX_ = 'DOCDUE_ARCHIVE_BOOK_';
var DOCDUE_ARCHIVE_LAST_CHECK_ = 'DOCDUE_ARCHIVE_LAST_CHECK';
var DOCDUE_ARCHIVE_LAST_RESULT_ = 'DOCDUE_ARCHIVE_LAST_RESULT';
var DOCDUE_STORAGE_COUNTS_KEY_ = 'DOCDUE_STORAGE_COUNTS_V1';
var DOCDUE_BUDGET_MAX_ = 999999999999.99;
var DOCDUE_TYPED_COLUMNS_ = {
  Documents: { notify: true, revision: true, scheduleRevision: true, budget: true },
  Branches: { active: true },
  Recipients: { active: true },
  NotificationJobs: { scheduleRevision: true, milestoneDays: true, attemptCount: true, keyAttemptCount: true },
  NotificationAttempts: { attemptNumber: true },
  AuditLog: {}
};
var DOCDUE_DAY_MS_ = 24 * 60 * 60 * 1000;
// Leave time for Apps Script to persist a durable outcome before its execution limit.
var DOCDUE_NOTIFICATION_RUN_MAX_MS_ = 5 * 60 * 1000;
var DOCDUE_TRIGGER_PROPERTY_ = 'DOCDUE_NOTIFICATION_TRIGGER_UID';
var DOCDUE_SCHEMA_READY_KEY_ = 'DOCDUE_SCHEMA_READY_V1';
var DOCDUE_ACTIVE_CACHE_ = null;
var DOCDUE_TRIGGER_HANDLER_ = 'runNotificationTrigger_';
var DOCDUE_TRIGGER_HOUR_ = 10;
var DOCDUE_NOTIFICATION_INTERVAL_ = 5;
var DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ = false;
var DOCDUE_NOTIFICATION_FINISHED_ = 'DOCDUE_NOTIFICATION_RUN_FINISHED';
var DOCDUE_NOTIFICATION_STARTED_ = 'DOCDUE_NOTIFICATION_RUN_STARTED';
var DOCDUE_NOTIFICATION_LAST_STATUS_ = 'DOCDUE_NOTIFICATION_LAST_STATUS';
var DOCDUE_NOTIFICATION_READY_ = 'DOCDUE_NOTIFICATION_RUN_READY';
var DOCDUE_NOTIFICATION_QUEUE_ = 'NotificationRunQueue';
var DOCDUE_NOTIFICATION_QUEUE_COLUMNS_ = ['day', 'documentId', 'recipientId', 'scheduleRevision', 'milestoneDays', 'state'];
var DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_ = 'DOCDUE_EMAIL_TEST_TRIGGER_UID';
var DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT_PROPERTY_ = 'DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT';
var DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT_TTL_MS_ = 30 * 60 * 1000;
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
var DOCDUE_HEALTH_CACHE_PREFIX_ = 'DOCDUE_NOTIFICATION_HEALTH_V1_';
var DOCDUE_HEALTH_CACHE_SECONDS_ = 120;
var DOCDUE_STORAGE_CACHE_PREFIX_ = 'DOCDUE_STORAGE_HEALTH_V1_';
var DOCDUE_STORAGE_CACHE_SECONDS_ = 90;
var DOCDUE_RECOVERY_PENDING_MARKER_ = 'DOCDUE_RECOVERY_PENDING_V1';
var DOCDUE_RECOVERY_CONFLICT_MARKER_ = 'DOCDUE_RECOVERY_CONFLICT_V1';
var DOCDUE_RECOVERY_CLEAN_ = 'DOCDUE_RECOVERY_CLEAN_V1';
var DOCDUE_RECIPIENT_PENDING_MARKER_ = 'DOCDUE_RECIPIENT_PENDING_V1';
var DOCDUE_RECIPIENT_CLEAN_ = 'DOCDUE_RECIPIENT_CLEAN_V1';
var DOCDUE_EMAIL_TEST_QUEUE_TTL_MS_ = 60 * 60 * 1000;
var DOCDUE_ARCHIVE_MIN_BUDGET_MS_ = 30 * 1000;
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

function verifyDatabaseTimezone_(auth, book) {
  if (auth && auth._timeZone !== undefined) {
    if (auth._timeZone !== DOCDUE_TIMEZONE_) fail_('TIMEZONE_INVALID', 'เขตเวลาฐานข้อมูลต้องเป็น Asia/Bangkok');
    return auth._timeZone;
  }
  var zone = book.getSpreadsheetTimeZone();
  if (auth) auth._timeZone = zone;
  if (zone !== DOCDUE_TIMEZONE_) fail_('TIMEZONE_INVALID', 'เขตเวลาฐานข้อมูลต้องเป็น Asia/Bangkok');
  return zone;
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

function inlineJson_(value) {
  return JSON.stringify(value).replace(/[<\u2028\u2029]/g, function (character) {
    if (character === '<') return '\\u003c';
    if (character === '\u2028') return '\\u2028';
    return '\\u2029';
  });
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
      var appUrl = '';
      try { appUrl = ScriptApp.getService().getUrl() || ''; } catch (_) {}
      var route = '<script>globalThis.DOCDUE_ATTACHMENT_ID=' + inlineJson_(id) + ';globalThis.DOCDUE_APP_URL=' + inlineJson_(appUrl) + ';</script>';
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

function getSystemHealth() {
  try {
    var auth = authorize_();
    var now = new Date();
    var today = Utilities.formatDate(now, DOCDUE_TIMEZONE_, 'yyyy-MM-dd');
    var result = withDatabaseLock_(auth, function (lockedAuth, book) {
      verifyDatabaseTimezone_(lockedAuth, book);
      return {
        notificationHealth: notificationHealth_(lockedAuth, book, today),
        storageHealth: storageHealth_(lockedAuth, book)
      };
    });
    return {
      ok: true,
      data: {
        mode: 'live',
        notificationHealth: result.notificationHealth,
        storageHealth: result.storageHealth,
        serverTime: now.getTime(),
        today: today
      }
    };
  } catch (error) {
    return errorResponse_(error, 'READ_FAILED');
  }
}

function publicDocumentRecord_(row, branchById, knownRecipientIds) {
  if (['active', 'renewed', 'archived'].indexOf(row.lifecycle) === -1) fail_('DATA_INVALID', 'พบสถานะรอบเอกสารไม่ถูกต้องในฐานข้อมูล');
  if (row.lifecycle !== 'active') return null;
  var branch = branchById.get(row.branchId);
  if (!branch) fail_('DATA_INVALID', 'พบรายการอ้างอิงสาขาที่ไม่มีอยู่');
  var notify = boolean_(row.notify);
  var dates = documentDates_(row);
  var undated = dates.expiryMode === 'undated';
  var reminderDays = undated && !notify ? [] : array_(row.reminderDays);
  var recipientIds = undated && !notify ? [] : array_(row.recipientIds);
  if ((dates.endDate && dates.endDate < dates.startDate) || (undated && notify) || reminderDays.some(function (value) { return !Number.isSafeInteger(value) || value < 0; }) || recipientIds.some(function (id) { return typeof id !== 'string' || !knownRecipientIds.has(id); }) || (notify && (!reminderDays.length || !recipientIds.length))) {
    fail_('DATA_INVALID', 'พบวันหรือการตั้งค่าแจ้งเตือนที่ไม่ถูกต้องในฐานข้อมูล');
  }
  if (!Number.isSafeInteger(row.revision) || row.revision < 1) fail_('DATA_INVALID', 'พบ revision ที่ไม่ถูกต้อง');
  return Object.assign({ id: row.id, revision: row.revision, companyName: optionalText_(row.companyName, 200), documentNumber: optionalText_(row.documentNumber, 150), name: text_(row.name), detail: text_(row.detail, true), branch: branch.name, branchId: branch.id, notify: notify, reminderDays: reminderDays, recipientIds: recipientIds, attachment: publicAttachment_(row) }, documentReportFields_(row), dates);
}

function bootstrap_(auth, book, options) {
  try {
    verifyDatabaseTimezone_(auth, book);
    var branchRows = readTable_(book, 'Branches');
    var allBranches = branchRows.map(function (row) { return { id: text_(row.id), name: text_(row.name), active: boolean_(row.active) }; });
    uniqueIds_(allBranches);
    var branchById = new Map(allBranches.map(function (row) { return [row.id, row]; }));
    var branches = allBranches.filter(function (row) { return row.active; });
    if (!branches.length || new Set(branches.map(function (row) { return row.name.toLowerCase(); })).size !== branches.length) {
      fail_('CONFIG_REQUIRED', 'ต้องมีสาขาที่เปิดใช้งานอย่างน้อย 1 สาขาและชื่อสาขาต้องไม่ซ้ำกัน');
    }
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
      return publicDocumentRecord_(row, branchById, knownRecipientIds);
    }).filter(function (row) { return row !== null; });
    uniqueIds_(records);
    var serverNow = new Date();
    var today = Utilities.formatDate(serverNow, DOCDUE_TIMEZONE_, 'yyyy-MM-dd');
    var notificationHealth = options && options.skipHealth ? null : notificationHealth_(auth, book, today);
    var storageHealth = options && options.skipHealth ? null : storageHealth_(auth, book);
    return { ok: true, data: { mode: 'live', serverTime: serverNow.getTime(), today: today, notificationHour: DOCDUE_TRIGGER_HOUR_, notificationHealth: notificationHealth, storageHealth: storageHealth, user: { email: auth.email, name: auth.email.split('@')[0] }, isOwner: auth.email === auth.owner, branches: branches.map(function (row) { return row.name; }), recipients: recipients.map(function (row) { return { id: row.id, name: row.name }; }), recipientSettings: allRecipients, documentTypes: documentTypes, records: records, readOnly: false } };
  } catch (error) {
    return { ok: false, error: { code: error.safeCode || 'READ_FAILED', message: error.safeCode ? error.message : 'อ่านฐานข้อมูลไม่สำเร็จ กรุณาให้ผู้ดูแลตรวจสิทธิ์และการตั้งค่า Google Sheets' } };
  }
}

function notificationTriggerConfigured_(properties, auth) {
  var uid = String(properties.getProperty(DOCDUE_TRIGGER_PROPERTY_) || '').trim();
  if (!uid) return false;
  if (auth && auth.email && auth.owner && auth.email === auth.owner) {
    try {
      var triggers = ScriptApp.getProjectTriggers() || [];
      var found = triggers.some(function (trigger) {
        return trigger.getUniqueId() === uid &&
          trigger.getHandlerFunction() === DOCDUE_TRIGGER_HANDLER_ &&
          trigger.getEventType() === ScriptApp.EventType.CLOCK;
      });
      if (!found) {
        try { properties.deleteProperty(DOCDUE_TRIGGER_PROPERTY_); } catch (_) {}
      }
      return found;
    } catch (_) {
      return false;
    }
  }
  return true;
}

function notificationHealth_(auth, book, today) {
  var started = auth.properties.getProperty(DOCDUE_NOTIFICATION_STARTED_);
  var finished = auth.properties.getProperty(DOCDUE_NOTIFICATION_FINISHED_);
  var lastStatus = auth.properties.getProperty(DOCDUE_NOTIFICATION_LAST_STATUS_);
  var runState = finished === today
    ? 'finished'
    : started === today
      ? (lastStatus === today + ':failed' ? 'failed' : lastStatus === today + ':partial_failure' ? 'partial_failure' : 'in_progress')
      : 'waiting';
  var health = {
    available: true,
    today: today,
    runState: runState,
    triggerConfigured: notificationTriggerConfigured_(auth.properties, auth),
    sentToday: 0,
    needsReview: 0,
    needsFix: 0,
    pending: 0
  };
  var cached = cachedNotificationHealth_(book, today);
  if (cached) {
    health.sentToday = cached.sentToday;
    health.needsReview = cached.needsReview;
    health.needsFix = cached.needsFix;
    health.pending = cached.pending;
    return health;
  }
  try {
    var jobs = readTable_(book, 'NotificationJobs').map(notificationJobImage_);
    jobs.forEach(function (job) {
      if (job.status === 'needs_review' || job.status === 'sending') {
        health.needsReview += 1;
      } else if (job.status === 'needs_fix') {
        health.needsFix += 1;
      } else if ((job.status === 'pending' || job.status === 'retry') && notificationChannel_(job) === 'email') {
        health.pending += 1;
      } else if (job.status === 'accepted' && notificationChannel_(job) === 'email' && job.acceptedAt) {
        var acceptedDate = new Date(job.acceptedAt);
        if (!Number.isNaN(acceptedDate.getTime()) && notificationDay_(acceptedDate) === today) {
          health.sentToday += 1;
        }
      }
    });
    storeNotificationHealth_(book, today, health);
  } catch (_) {
    health.available = false;
  }
  return health;
}

function archiveSummaryFromProperties_(properties) {
  var checkedDay = String(properties.getProperty(DOCDUE_ARCHIVE_LAST_CHECK_) || '').trim();
  var parsed = {};
  var raw = properties.getProperty(DOCDUE_ARCHIVE_LAST_RESULT_);
  if (raw) {
    try { parsed = JSON.parse(raw) || {}; } catch (_) { parsed = {}; }
  }
  var status = ['idle', 'archived', 'deferred', 'error'].indexOf(parsed.status) !== -1 ? parsed.status : 'idle';
  var runDay = typeof parsed.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.day) ? parsed.day : '';
  if (!runDay && typeof parsed.at === 'string' && parsed.at) {
    var runDate = new Date(parsed.at);
    if (!Number.isNaN(runDate.getTime())) runDay = Utilities.formatDate(runDate, DOCDUE_TIMEZONE_, 'yyyy-MM-dd');
  }
  return {
    enabled: true,
    retentionDays: DOCDUE_ARCHIVE_RETENTION_DAYS_,
    pressurePercent: DOCDUE_ARCHIVE_WARN_PERCENT_,
    pressureRetentionDays: DOCDUE_ARCHIVE_PRESSURE_RETENTION_DAYS_,
    lastCheckedDay: /^\d{4}-\d{2}-\d{2}$/.test(checkedDay) ? checkedDay : '',
    lastRunDay: runDay,
    lastRunAt: typeof parsed.at === 'string' ? parsed.at : '',
    lastArchivedTotal: Number.isSafeInteger(parsed.archivedTotal) && parsed.archivedTotal >= 0 ? parsed.archivedTotal : 0,
    lastPrunedParts: Number.isSafeInteger(parsed.prunedParts) && parsed.prunedParts >= 0 ? parsed.prunedParts : 0,
    lastArchiveName: typeof parsed.archiveBookName === 'string' ? parsed.archiveBookName : '',
    lastStatus: status,
    lastErrorCode: typeof parsed.errorCode === 'string' ? parsed.errorCode : '',
    remaining: Number.isSafeInteger(parsed.remaining) && parsed.remaining >= 0 ? parsed.remaining : 0
  };
}

function readAuxStorageCounts_(properties) {
  var raw = properties.getProperty(DOCDUE_STORAGE_COUNTS_KEY_);
  if (!raw) return {};
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function recordAuxStorageCounts_(properties, updates) {
  try {
    var current = readAuxStorageCounts_(properties);
    Object.keys(updates).forEach(function (name) {
      var count = updates[name];
      if (Number.isSafeInteger(count) && count >= 0) current[name] = count;
    });
    properties.setProperty(DOCDUE_STORAGE_COUNTS_KEY_, JSON.stringify(current));
  } catch (_) {}
}

function storageCacheKey_(book) {
  var id = book && typeof book.getId === 'function' ? String(book.getId() || '') : '';
  return DOCDUE_STORAGE_CACHE_PREFIX_ + (id || 'default');
}

function cachedStorageCounts_(book) {
  var cache = scriptCache_();
  if (!cache) return null;
  try {
    var parsed = JSON.parse(cache.get(storageCacheKey_(book)) || 'null');
    if (!parsed || !parsed.counts || !Number.isFinite(parsed.at) || Date.now() - parsed.at > DOCDUE_STORAGE_CACHE_SECONDS_ * 1000) return null;
    return parsed.counts;
  } catch (_) {
    return null;
  }
}

function storeStorageCounts_(book, counts) {
  var cache = scriptCache_();
  if (!cache) return;
  try { cache.put(storageCacheKey_(book), JSON.stringify({ at: Date.now(), counts: counts }), DOCDUE_STORAGE_CACHE_SECONDS_); } catch (_) { /* cache is an optimization only */ }
}

function invalidateStorageHealth_(book) {
  var cache = scriptCache_();
  if (!cache) return;
  try {
    cache.remove(storageCacheKey_(book));
    cache.remove(DOCDUE_STORAGE_CACHE_PREFIX_ + 'default');
  } catch (_) { /* cache is an optimization only */ }
}

function storageHealth_(auth, book, fullScan) {
  var liveTables = ['Documents', 'AuditLog', 'NotificationJobs'];
  var auxTables = ['NotificationAttempts', DOCDUE_PARTS_SHEET_];
  var storage = {
    available: true,
    limit: DOCDUE_ROW_LIMIT_,
    warnPercent: DOCDUE_ARCHIVE_WARN_PERCENT_,
    alertPercent: DOCDUE_ARCHIVE_ALERT_PERCENT_,
    maxPercent: 0,
    maxTable: 'Documents',
    tables: {},
    autoArchive: archiveSummaryFromProperties_(auth.properties)
  };
  try {
    var cachedCounts = fullScan ? null : cachedStorageCounts_(book);
    var counts = cachedCounts || {};
    var cache = activeCache_(book);
    var auxCached = readAuxStorageCounts_(auth.properties);
    var auxUpdates = {};
    var auxUpdated = false;
    var changed = false;
    liveTables.concat(auxTables).forEach(function (name) {
      var isAux = auxTables.indexOf(name) !== -1;
      var hasAuxCached = isAux && Number.isSafeInteger(auxCached[name]) && auxCached[name] >= 0;
      var used;
      if (cachedCounts && Number.isSafeInteger(counts[name]) && counts[name] >= 0) {
        used = counts[name];
      } else {
        var sheet = (cache && cache.sheets.get(name)) || (!isAux || fullScan || !hasAuxCached ? book.getSheetByName(name) : null);
        if (sheet) {
          used = Math.max(0, sheetLastRow_(sheet, name) - 1);
          if (isAux) { auxUpdates[name] = used; auxUpdated = true; }
        } else if (hasAuxCached) {
          used = auxCached[name];
        } else {
          used = 0;
          if (isAux) { auxUpdates[name] = 0; auxUpdated = true; }
        }
        counts[name] = used;
        changed = true;
      }
      var percent = Math.min(100, Math.round((used * 100) / DOCDUE_ROW_LIMIT_));
      storage.tables[name] = { used: used, limit: DOCDUE_ROW_LIMIT_, percent: percent };
      if (percent > storage.maxPercent || (percent === storage.maxPercent && used > (storage.tables[storage.maxTable] ? storage.tables[storage.maxTable].used : -1))) {
        storage.maxPercent = percent;
        storage.maxTable = name;
      }
    });
    if (auxUpdated) recordAuxStorageCounts_(auth.properties, auxUpdates);
    if (changed && storage.available) storeStorageCounts_(book, counts);
  } catch (_) {
    storage.available = false;
  }
  return storage;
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
function errorResponse_(error, fallbackCode) {
  var safeError = { code: error.safeCode || fallbackCode, message: error.safeCode ? error.message : 'ยังยืนยันผลการทำงานไม่ได้ กรุณาลองคำขอเดิมอีกครั้งหรือตรวจข้อมูลล่าสุด' };
  if (typeof error.pendingRequestId === 'string' && /^[0-9a-f-]{36}$/i.test(error.pendingRequestId)) safeError.pendingRequestId = error.pendingRequestId;
  return { ok: false, error: safeError };
}

function withDatabase_(operation, fallbackCode) {
  try {
    var auth = authorize_(); // Authorize before acquiring/accessing database state.
    return withDatabaseLock_(auth, operation);
  } catch (error) {
    return errorResponse_(error, fallbackCode);
  }
}

function withUploadDatabase_(auth, prepared, uploaded, operation, fallbackCode) {
  try {
    var commit = {
      committed: false,
      journalAttempted: false,
      markCommitted: function () { this.committed = true; },
      beginJournal: function () { this.journalAttempted = true; }
    };
    var result;
    try {
      result = withDatabaseLock_(auth, function (lockedAuth, book, conflicts) {
        // Re-check current spreadsheet access under the lock before an upload commit.
        var fresh = authorize_();
        if (!fresh || fresh.email !== lockedAuth.email) fail_('ACCESS_DENIED', 'บัญชีนี้ไม่มีสิทธิ์บันทึกเอกสารแล้ว');
        return operation(lockedAuth, book, uploaded, commit, conflicts);
      });
    } catch (error) {
      if (uploaded && !commit.committed && !commit.journalAttempted) safeRollbackAttachment_(auth, prepared.requestId, prepared.signature, uploaded.fileId);
      throw error;
    }
    if (result && result.ok === false && uploaded && !commit.committed && !commit.journalAttempted) {
      safeRollbackAttachment_(auth, prepared.requestId, prepared.signature, uploaded.fileId);
    }
    return result;
  } catch (error) {
    return errorResponse_(error, fallbackCode);
  }
}

function jsonContainsValue_(value, target, depth) {
  if (depth > 12) return false;
  if (typeof value === 'string') return value === target;
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(function (item) { return jsonContainsValue_(item, target, depth + 1); });
  return Object.keys(value).some(function (key) { return jsonContainsValue_(value[key], target, depth + 1); });
}

function auditReferencesFileId_(audit, fileId) {
  if (!audit || !fileId) return false;
  if (audit.id === fileId) return true;
  var fields = [audit.before, audit.after];
  for (var i = 0; i < fields.length; i++) {
    var raw = fields[i];
    if (typeof raw !== 'string' || !raw) continue;
    if (raw.indexOf(fileId) === -1) continue;
    try {
      if (jsonContainsValue_(JSON.parse(raw), fileId, 0)) return true;
    } catch (_) {
      return true;
    }
  }
  return false;
}

function safeRollbackAttachment_(auth, requestId, signature, fileId) {
  if (!fileId) return;
  var rollback = false;
  try {
    withDatabaseLock_(auth, function (_, book) {
      var audits = readTable_(book, 'AuditLog');
      var referenced = audits.some(function (audit) {
        return audit.id === requestId || auditReferencesFileId_(audit, fileId);
      });
      rollback = !referenced;
    }, undefined, { skipRecovery: true });
  } catch (_) {
    // If the journal cannot be inspected safely, preserve the uploaded file.
    return;
  }
  if (!rollback) return;
  try {
    attachmentService_(auth, { operation: 'rollback', requestId: requestId, fingerprint: digestText_(signature) });
  } catch (_) {
    // Cleanup is best effort; the original write error must remain authoritative.
  }
}

function rollbackAttachment_(auth, requestId, signature) {
  try {
    attachmentService_(auth, { operation: 'rollback', requestId: requestId, fingerprint: digestText_(signature) });
  } catch (_) {
    // Cleanup is best effort; the original write error must remain authoritative.
  }
}

function activeCache_(book) {
  if (!DOCDUE_ACTIVE_CACHE_ || !book) return null;
  if (DOCDUE_ACTIVE_CACHE_.book === book) return DOCDUE_ACTIVE_CACHE_;
  if (DOCDUE_ACTIVE_CACHE_.bookId && typeof book.getId === 'function' && String(book.getId() || '') === DOCDUE_ACTIVE_CACHE_.bookId) {
    return DOCDUE_ACTIVE_CACHE_;
  }
  return null;
}

function invalidateCache_(book, table, clearParts) {
  var cache = activeCache_(book);
  if (!cache) return;
  if (table) {
    cache.tables.delete(table);
    cache.rowIds.delete(table);
    cache.rowPositions.delete(table);
    cache.rawRows.delete(table);
    cache.sheetStats.delete(table);
  } else {
    cache.sheets.clear();
    cache.validated.clear();
    cache.tables.clear();
    cache.rawRows.clear();
    cache.rowIds.clear();
    cache.rowPositions.clear();
    cache.sheetStats.clear();
    cache.parts = null;
    cache.partsGroups.clear();
  }
  if (clearParts || table === DOCDUE_PARTS_SHEET_) {
    cache.parts = null;
    cache.partsGroups.clear();
    if (table) {
      cache.rawRows.delete(DOCDUE_PARTS_SHEET_);
      cache.sheetStats.delete(DOCDUE_PARTS_SHEET_);
    }
  }
}

function invalidateStorageHealthForTable_(book, table) {
  if (!book) return;
  if (['Documents', 'AuditLog', 'NotificationJobs', 'NotificationAttempts', DOCDUE_PARTS_SHEET_].indexOf(table) !== -1) invalidateStorageHealth_(book);
}

function scriptCache_() {
  try {
    if (typeof CacheService === 'undefined' || !CacheService || typeof CacheService.getScriptCache !== 'function') return null;
    return CacheService.getScriptCache() || null;
  } catch (_) {
    return null;
  }
}

function notificationHealthCacheKey_(book) {
  var id = book && typeof book.getId === 'function' ? String(book.getId() || '') : '';
  return DOCDUE_HEALTH_CACHE_PREFIX_ + (id || 'default');
}

function cachedNotificationHealth_(book, today) {
  var cache = scriptCache_();
  if (!cache) return null;
  try {
    var parsed = JSON.parse(cache.get(notificationHealthCacheKey_(book)) || 'null');
    if (!parsed || parsed.today !== today || parsed.available !== true) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function storeNotificationHealth_(book, today, health) {
  if (!health || health.available !== true) return;
  var cache = scriptCache_();
  if (!cache) return;
  try {
    cache.put(notificationHealthCacheKey_(book), JSON.stringify({
      today: today,
      available: true,
      sentToday: health.sentToday,
      needsReview: health.needsReview,
      needsFix: health.needsFix,
      pending: health.pending
    }), DOCDUE_HEALTH_CACHE_SECONDS_);
  } catch (_) { /* A cache is an optimization only. */ }
}

function invalidateNotificationHealth_(book) {
  var cache = scriptCache_();
  if (!cache) return;
  try {
    cache.remove(notificationHealthCacheKey_(book));
    cache.remove(DOCDUE_HEALTH_CACHE_PREFIX_ + 'default');
  } catch (_) { /* A cache is an optimization only. */ }
}

function schemaReadySignature_(auth) {
  var id = auth && auth.properties ? auth.properties.getProperty('SPREADSHEET_ID') || '' : '';
  return id + ':' + ['Documents', 'Recipients', 'NotificationJobs', 'NotificationAttempts'].map(function (name) {
    return name + '=' + DOCDUE_SCHEMA_[name].length;
  }).join(',');
}

function withDatabaseLock_(auth, operation, waitMs, options) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(waitMs === undefined ? 10000 : waitMs)) fail_('BUSY', 'มีรายการกำลังบันทึก กรุณาลองอีกครั้ง');
  var prevCache = DOCDUE_ACTIVE_CACHE_;
  try {
    var book = auth.book;
    var bookId = book && typeof book.getId === 'function' ? String(book.getId() || '') : '';
    DOCDUE_ACTIVE_CACHE_ = {
      book: book, bookId: bookId, sheets: new Map(), validated: new Set(), rawRows: new Map(),
      tables: new Map(), rowIds: new Map(), rowPositions: new Map(), sheetStats: new Map(),
      parts: null, partsGroups: new Map(), partsSheetValidated: false,
      allowOverLimit: Boolean(options && options.allowOverLimit)
    };
    verifyDatabaseTimezone_(auth, book);
    var schemaSig = schemaReadySignature_(auth);
    if (!(options && options.skipSchemaMigration) && auth.properties.getProperty(DOCDUE_SCHEMA_READY_KEY_) !== schemaSig) {
      if (ensureNotificationSchema_(book)) auth.properties.setProperty(DOCDUE_SCHEMA_READY_KEY_, schemaSig);
    }
    var recoveredConflicts = null;
    if (!(options && options.skipRecovery)) {
      recoveredConflicts = recoverWrites_(book, auth.properties);
      recoverRecipientWrites_(book, auth.properties);
    }
    return operation(auth, book, recoveredConflicts);
  } finally {
    DOCDUE_ACTIVE_CACHE_ = prevCache;
    lock.releaseLock();
  }
}

function writeDeltaResponse_(delta) {
  var now = new Date();
  var data = {
    mode: 'live',
    operation: delta.operation,
    serverTime: now.getTime(),
    today: Utilities.formatDate(now, DOCDUE_TIMEZONE_, 'yyyy-MM-dd')
  };
  Object.keys(delta).forEach(function (key) {
    if (key !== 'operation') data[key] = delta[key];
  });
  return { ok: true, data: data };
}

function finalizeWriteOutcome_(outcome) {
  if (outcome && outcome.delta) return writeDeltaResponse_(outcome.delta);
  return outcome;
}

function buildDeltaRecord_(book, id) {
  if (!id) return null;
  var documents = readTable_(book, 'Documents');
  var row = documents.find(function (item) { return item.id === id; });
  if (!row || row.lifecycle !== 'active') return null;
  var branches = readTable_(book, 'Branches');
  var branchById = new Map(branches.map(function (branch) { return [branch.id, { id: branch.id, name: text_(branch.name), active: boolean_(branch.active) }]; }));
  var recipients = readTable_(book, 'Recipients');
  var knownRecipientIds = new Set(recipients.map(function (recipient) { return recipient.id; }));
  return publicDocumentRecord_(row, branchById, knownRecipientIds);
}

function saveDocument(request) {
  try {
    var auth = authorize_();
    var prepared = prepareDocumentMutation_(request, 'save');
    if (prepared.attachment && prepared.attachment.signature.action === 'replace') {
      var uploaded = storeAttachment_(auth, prepared.requestId, prepared.signature, prepared.attachment);
      var uploadedResult = withUploadDatabase_(auth, prepared, uploaded, function (lockedAuth, book, uploadedAttachment, commit, conflicts) {
        return mutateDocumentLocked_(lockedAuth, book, prepared, 'save', uploadedAttachment, commit, conflicts);
      }, 'WRITE_FAILED');
      return finalizeWriteOutcome_(uploadedResult);
    }
    var outcome = withDatabaseLock_(auth, function (lockedAuth, book, conflicts) {
      return mutateDocumentLocked_(lockedAuth, book, prepared, 'save', null, null, conflicts);
    });
    return finalizeWriteOutcome_(outcome);
  } catch (error) {
    return errorResponse_(error, 'WRITE_FAILED');
  }
}

function openDocumentAttachment(request) {
  try {
    var auth = authorize_();
    var id = validDocumentId_(request && request.id);
    var attachment = withDatabaseLock_(auth, function (_, book) {
      return readDocumentAttachmentForId_(book, id);
    });
    if (!attachment) fail_('NOT_FOUND', 'ไม่พบไฟล์แนบ');
    var result = attachmentService_(auth, { operation: 'read', fileId: attachment.fileId });
    if (typeof result.base64 !== 'string' || result.base64.length !== 4 * Math.ceil(attachment.size / 3)) {
      fail_('ATTACHMENT_UNAVAILABLE', 'อ่านไฟล์แนบไม่สำเร็จ');
    }
    return { ok: true, data: { name: attachment.name, mimeType: attachment.mimeType, base64: result.base64 } };
  } catch (error) {
    return errorResponse_(error, 'ATTACHMENT_UNAVAILABLE');
  }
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
  var body = JSON.stringify(Object.assign({}, payload, { actor: auth.email, issuedAt: Date.now(), jti: Utilities.getUuid() }));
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

function prepareRenewalRequest_(request) {
  if (!request || !request.record) fail_('VALIDATION_FAILED', 'ข้อมูลต่ออายุไม่ครบ');
  var requestId = validRequestId_(request.requestId);
  var id = validDocumentId_(request.id);
  if (!Number.isSafeInteger(request.revision) || request.revision < 1) fail_('VALIDATION_FAILED', 'revision ไม่ถูกต้อง');
  var input = documentInput_(Object.assign({}, request.record, { id: undefined, revision: undefined }));
  if (input.expiryMode === 'undated') fail_('VALIDATION_FAILED', 'รอบต่ออายุต้องมีวันสิ้นสุด');
  var attachment = attachmentInput_(request.attachment, false);
  var signatureObj = { operation: 'renew', id: id, revision: request.revision, input: input };
  if (attachment) signatureObj.attachment = attachment.signature;
  return { requestId: requestId, id: id, revision: request.revision, input: input, attachment: attachment, signature: JSON.stringify(signatureObj) };
}

function renewDocument(request) {
  try {
    var auth = authorize_();
    var prepared = prepareRenewalRequest_(request);
    if (prepared.attachment) {
      var uploaded = storeAttachment_(auth, prepared.requestId, prepared.signature, prepared.attachment);
      var uploadedResult = withUploadDatabase_(auth, prepared, uploaded, function (lockedAuth, book, uploadedAttachment, commit, conflicts) {
        return renewDocumentLocked_(lockedAuth, book, prepared, uploadedAttachment, commit, conflicts);
      }, 'WRITE_FAILED');
      return finalizeWriteOutcome_(uploadedResult);
    }
    var outcome = withDatabaseLock_(auth, function (lockedAuth, book, conflicts) {
      return renewDocumentLocked_(lockedAuth, book, prepared, null, null, conflicts);
    });
    return finalizeWriteOutcome_(outcome);
  } catch (error) {
    return errorResponse_(error, 'WRITE_FAILED');
  }
}

function renewDocumentLocked_(auth, book, prepared, uploadedAttachment, commit) {
  var requestId = prepared.requestId;
  var id = prepared.id;
  var input = prepared.input;
  var attachment = prepared.attachment;
  var signature = prepared.signature;
  var audits = readTable_(book, 'AuditLog');
  uniqueIds_(audits);
  var repeat = audits.find(function (row) { return row.id === requestId; });
  if (repeat) {
    var previous = JSON.parse(repeat.after);
    if (repeat.actor !== auth.email || previous.request !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ใช้กับข้อมูลอื่นแล้ว');
    if (commit) commit.markCommitted();
    assertRecoveryRequestAvailable_(repeat);
    var successorId = '';
    if (Array.isArray(previous.changes)) {
      var successor = previous.changes.find(function (change) { return change && change.after && change.after.id !== id; });
      if (successor) successorId = successor.after.id;
      else if (previous.changes.length) successorId = previous.changes[previous.changes.length - 1].after.id;
    }
    var repeatedRecord = successorId ? buildDeltaRecord_(book, successorId) : null;
    return { delta: { operation: 'renew', previousId: id, record: repeatedRecord, records: repeatedRecord ? [repeatedRecord] : [], revision: repeatedRecord ? repeatedRecord.revision : 0 } };
  }
  var documents = readTable_(book, 'Documents');
  uniqueIds_(documents);
  var original = documents.find(function (row) { return row.id === id; });
  if (!original) fail_('NOT_FOUND', 'ไม่พบรายการเดิม');
  assertDocumentRecoveryAvailable_(original, documentConflicts_(audits));
  if (original.lifecycle !== 'active' || original.revision !== prepared.revision) fail_('CONFLICT', 'รายการเดิมเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด');
  if (original.expiryMode === 'undated') fail_('VALIDATION_FAILED', 'เอกสารที่ไม่มีวันหมดอายุใช้การแก้ไขรายการ');
  if (input.endDate <= date_(original.endDate)) fail_('VALIDATION_FAILED', 'วันสิ้นสุดรอบใหม่ต้องช้ากว่าวันสิ้นสุดรอบเดิม');
  var branch = readTable_(book, 'Branches').find(function (row) { return text_(row.name) === input.branch && boolean_(row.active); });
  var recipients = readTable_(book, 'Recipients');
  uniqueIds_(recipients);
  uniqueRecipientEmails_(recipients);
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
  var seriesId = original.seriesId || original.id;
  var renewed = Object.assign({}, old, { seriesId: seriesId, lifecycle: 'renewed', revision: old.revision + 1, updatedAt: stamp, updatedBy: auth.email });
  var next = Object.assign({}, old, { id: Utilities.getUuid(), seriesId: seriesId, previousId: id, companyName: input.companyName, documentNumber: input.documentNumber, name: input.name, detail: input.detail === undefined ? old.detail : input.detail, branchId: branch.id, startDate: input.startDate, endDate: input.endDate, expiryMode: '', attachment: '', notify: input.notify, reminderDays: JSON.stringify(input.reminderDays), recipientIds: JSON.stringify(input.recipientIds), lifecycle: 'active', revision: 1, scheduleRevision: 1, createdAt: stamp, createdBy: auth.email, updatedAt: stamp, updatedBy: auth.email });
  Object.assign(next, documentReportFields_(Object.assign({}, old, input)), { closeNote: '' });
  if (attachment) {
    var meta = attachment.signature;
    next.attachment = uploadedAttachment
      ? JSON.stringify(uploadedAttachment)
      : JSON.stringify({ fileId: 'x'.repeat(150), name: meta.name, mimeType: meta.mimeType, size: meta.size });
  }
  var changes = [{ table: 'Documents', before: old, after: renewed }, { table: 'Documents', before: null, after: next }];
  // Keep accepted jobs intact. Any other old-round job can no longer send.
  var audit = { id: requestId, documentId: id, action: 'pending:renew', before: JSON.stringify(old), after: JSON.stringify({ request: signature, changes: changes }), actor: auth.email, at: stamp };
  preflightDocumentParts_(book, audit, [renewed, next]);
  if (attachment && !uploadedAttachment) {
    return { pendingUpload: { requestId: requestId, signature: signature, attachment: attachment } };
  }
  var sheet = checkedTableSheet_(book, 'AuditLog');
  var auditIndex = sheetLastRow_(sheet, 'AuditLog') + 1;
  if (commit && commit.beginJournal) commit.beginJournal();
  setPendingWriteMarker_(auth.properties, requestId, audit.action);
  writeObject_(sheet, auditIndex, 'AuditLog', audit);
  try {
    SpreadsheetApp.flush();
  } catch (flushError) {
    if (commit) commit.markCommitted();
    throw flushError;
  }
  if (commit) commit.markCommitted();
  recoverDocumentAudit_(book, audit, auditIndex);
  finishWriteRecoveryMarkers_(auth.properties, audit);
  assertRecoveryRequestAvailable_(audit);
  var record = buildDeltaRecord_(book, next.id);
  return { delta: { operation: 'renew', previousId: id, record: record, records: record ? [record] : [], revision: record ? record.revision : next.revision } };
}

function recoverRenewal_(book, audit, auditRowIndex) {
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
  var documentSheet = checkedTableSheet_(book, 'Documents');
  var newTerms = writes.filter(function (write) { return write.table === 'Documents' && !physicalRow_(documentSheet, write.after.id, 'Documents'); });
  if (newTerms.length && sheetLastRow_(documentSheet, 'Documents') + newTerms.length > DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'ชีต Documents เต็ม');
  writes.forEach(function (write) {
    var sheet = checkedTableSheet_(book, write.table);
    var cache = activeCache_(book);
    var cachedRows = cache && cache.tables.get(write.table);
    var cachedIds = cache && cache.rowIds.get(write.table);
    var rowIndex = physicalRow_(sheet, write.after.id, write.table) || sheetLastRow_(sheet, write.table) + 1;
    writeObject_(sheet, rowIndex, write.table, write.after);
    SpreadsheetApp.flush();
    var stored = readSingleRow_(book, write.table, rowIndex);
    if (!stored || stored.id !== write.after.id || JSON.stringify(write.normalize(stored)) !== JSON.stringify(write.after)) fail_('WRITE_FAILED', 'ยังยืนยันการต่ออายุไม่ได้ กรุณาลองคำขอเดิม');
    restoreVerifiedRow_(book, write.table, rowIndex, stored, cachedRows, cachedIds);
  });
  retireNotificationJobs_(book, 'superseded', function (job) { return job.documentId === audit.documentId; }, notificationJobsForColumn_(book, 'documentId', audit.documentId));
  audit.action = 'renew';
  var auditSheet = checkedTableSheet_(book, 'AuditLog');
  writeObject_(auditSheet, auditRowIndex || physicalRow_(auditSheet, audit.id, 'AuditLog'), 'AuditLog', audit);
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
    var rows = readTableRaw_(book, 'Documents');
    uniqueIds_(rows);
    var branches = new Map(readTableRaw_(book, 'Branches').map(function (row) { return [row.id, text_(row.name)]; }));
    var matches = rows.filter(function (row) {
      return row.lifecycle === 'archived';
    }).map(function (row) {
      return { row: row, companyName: optionalText_(row.companyName, 200), documentNumber: optionalText_(row.documentNumber, 150), name: text_(row.name), detail: text_(row.detail, true), closeNote: optionalText_(row.closeNote, 500) };
    }).filter(function (item) {
      return [item.companyName, item.documentNumber, item.name, item.detail, item.closeNote].join(' ').toLocaleLowerCase('th').indexOf(query) !== -1;
    });
    var prepared = matches.map(function (item) {
      var branch = branches.get(item.row.branchId);
      if (!branch) fail_('DATA_INVALID', 'ไม่พบสาขาของเอกสารที่ปิดแล้ว');
      return { item: item, branch: branch, dates: documentDates_(item.row) };
    });
    prepared.sort(function (a, b) {
      return b.dates.endDate.localeCompare(a.dates.endDate) || a.item.row.id.localeCompare(b.item.row.id);
    });
    var nextOffset = offset + 50;
    var records = prepared.slice(offset, nextOffset).map(function (entry) {
      var item = entry.item;
      return Object.assign({ id: item.row.id, name: item.name, detail: item.detail, companyName: item.companyName, documentNumber: item.documentNumber, branch: entry.branch, attachment: publicAttachment_(item.row), closeNote: item.closeNote, closedAt: rowImage_(item.row).updatedAt }, entry.dates);
    });
    return { ok: true, data: { records: records, nextOffset: nextOffset < prepared.length ? nextOffset : null, total: prepared.length } };
  }, 'READ_FAILED');
}

function getDocumentHistory(request) {
  return withDatabase_(function (auth, book) {
    var id = validDocumentId_(request && request.id);
    var target = lookupRowRawById_(book, 'Documents', id);
    if (!target || target.id !== id) fail_('NOT_FOUND', 'ไม่พบรายการ');
    var series = rowsByColumnValues_(book, 'Documents', 'seriesId', new Set([target.seriesId || target.id]));
    uniqueIds_(series);
    if (!series.some(function (row) { return row.id === id; })) series.push(target);
    resolveRowPayloadFields_(book, 'Documents', series);
    var branchIds = new Set(series.map(function (row) { return row.branchId; }));
    var branchById = new Map(rowsByColumnValues_(book, 'Branches', 'id', branchIds).map(function (row) { return [row.id, row]; }));
    var records = series.map(function (row) {
      var branch = branchById.get(row.branchId);
      if (!branch) fail_('DATA_INVALID', 'ไม่พบสาขาของประวัติ');
      return Object.assign({ id: row.id, seriesId: row.seriesId || row.id, previousId: row.previousId, companyName: optionalText_(row.companyName, 200), documentNumber: optionalText_(row.documentNumber, 150), name: text_(row.name), detail: text_(row.detail, true), branch: text_(branch.name), attachment: publicAttachment_(row), closeNote: optionalText_(row.closeNote, 500), lifecycle: row.lifecycle, revision: row.revision, notify: boolean_(row.notify), reminderDays: array_(row.reminderDays), recipientIds: array_(row.recipientIds), createdAt: rowImage_(row).createdAt }, documentReportFields_(row), documentDates_(row));
    }).sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id); });
    var ids = new Set(series.map(function (row) { return row.id; }));
    var audit = rowsByColumnValues_(book, 'AuditLog', 'documentId', ids).map(function (row) { return { action: row.action, at: row.at instanceof Date ? row.at.toISOString() : String(row.at), actor: row.actor }; }).sort(function (a, b) { return b.at.localeCompare(a.at); });
    var jobs = rowsByColumnValues_(book, 'NotificationJobs', 'documentId', ids);
    var recipientIds = new Set(jobs.map(function (job) { return job.recipientId; }));
    var recipientNames = new Map(recipientIds.size ? rowsByColumnValues_(book, 'Recipients', 'id', recipientIds).map(function (row) { return [row.id, row.name]; }) : []);
    var notifications = jobs.map(function (job) {
      return { id: job.id, documentId: job.documentId, recipientName: recipientNames.get(job.recipientId) || '', milestoneDays: Number(job.milestoneDays), dueDate: storedNotificationDueDate_(job.dueDate), status: job.status };
    }).sort(function (a, b) {
      return Number(b.dueDate.slice(0, -6)) - Number(a.dueDate.slice(0, -6)) || b.dueDate.slice(-6).localeCompare(a.dueDate.slice(-6));
    });
    return { ok: true, data: { records: records, audit: audit, notifications: notifications } };
  }, 'READ_FAILED');
}

function closeDocument(request) {
  try {
    var auth = authorize_();
    var prepared = prepareDocumentMutation_(request, 'close');
    var outcome = withDatabaseLock_(auth, function (lockedAuth, book, conflicts) {
      return mutateDocumentLocked_(lockedAuth, book, prepared, 'close', null, null, conflicts);
    });
    return finalizeWriteOutcome_(outcome);
  } catch (error) {
    return errorResponse_(error, 'WRITE_FAILED');
  }
}

function validRequestId_(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) fail_('VALIDATION_FAILED', 'รหัสคำขอไม่ถูกต้อง');
  return value.toLowerCase();
}

function validDocumentId_(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 150) fail_('VALIDATION_FAILED', 'รหัสเอกสารไม่ถูกต้อง');
  return value; // Match the stored ID exactly, including case and whitespace.
}

function controlCharacterPattern_(multiline) {
  return multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/;
}

function assertNoControlCharacters_(value, multiline, message) {
  if (typeof value === 'string' && controlCharacterPattern_(multiline).test(value)) fail_('VALIDATION_FAILED', message || 'ข้อมูลต้องไม่มีอักขระควบคุม');
}

function inputText_(value, maximum, multiline) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximum) fail_('VALIDATION_FAILED', 'กรุณากรอกข้อมูลที่จำเป็นให้ครบตามจำนวนตัวอักษรที่กำหนด');
  assertNoControlCharacters_(value, multiline, 'กรุณากรอกข้อมูลโดยไม่ใช้อักขระควบคุม');
  return value.trim();
}

function inputOptionalText_(value, maximum) {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.trim().length > maximum) fail_('VALIDATION_FAILED', 'ข้อมูลชื่อบริษัทหรือเลขที่เอกสารยาวหรือไม่ถูกต้อง');
  assertNoControlCharacters_(value, false, 'ข้อมูลชื่อบริษัทหรือเลขที่เอกสารมีอักขระควบคุม');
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
    name: inputText_(input.name, 150), detail: input.detail === undefined ? undefined : inputText_(input.detail, 500, true),
    branch: inputText_(input.branch, 100), startDate: undated && (input.startDate === '' || input.startDate === undefined) ? '' : inputDate_(input.startDate), endDate: undated ? '' : inputDate_(input.endDate),
    notify: undated ? false : input.notify, reminderDays: undated ? [] : input.reminderDays, recipientIds: undated ? [] : input.recipientIds
  };
  if (undated) normalized.expiryMode = 'undated';
  // Omitted fields keep the signature of requests issued before the upgrade.
  if (input.documentType !== undefined) normalized.documentType = inputOptionalText_(input.documentType, 100);
  if (input.location !== undefined) normalized.location = inputOptionalText_(input.location, 250);
  if (input.budget !== undefined) {
    var budget = input.budget;
    if (budget !== '' && (typeof budget !== 'number' || !Number.isFinite(budget) || budget < 0 || budget > DOCDUE_BUDGET_MAX_ || !/^\d{1,12}(\.\d{1,2})?$/.test(String(budget)))) {
      fail_('VALIDATION_FAILED', 'ค่าใช้จ่าย/งบประมาณต้องเป็นตัวเลขตั้งแต่ 0 ถึง 999,999,999,999.99 และมีทศนิยมไม่เกินสองตำแหน่ง');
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
  var pendingRows = [];
  audits.forEach(function (audit) {
    if (['pending:create', 'conflict:create', 'conflict:update', 'conflict:renew'].indexOf(audit.action) === -1) return;
    var parsed;
    try { parsed = JSON.parse(audit.after); } catch (_) { return; }
    if (parsed && parsed.document) pendingRows.push(parsed.document);
    if (parsed && Array.isArray(parsed.changes)) {
      parsed.changes.forEach(function (change) {
        if (change && change.table === 'Documents' && change.after) pendingRows.push(change.after);
      });
    }
  });
  if (documents.concat(pendingRows).some(function (row) {
    return (row.seriesId || row.id) !== seriesId && documentNumberKey_(row.documentNumber) === key;
  })) fail_('DUPLICATE_DOCUMENT_NUMBER', 'เลขที่เอกสารนี้ถูกใช้แล้ว กรุณาระบุเลขอื่น');
}

function prepareDocumentMutation_(request, operation) {
  if (!request || typeof request !== 'object') fail_('VALIDATION_FAILED', 'คำขอไม่ถูกต้อง');
  var requestId = validRequestId_(request.requestId);
  var input = operation === 'save' ? documentInput_(request.record) : { id: validDocumentId_(request.id), revision: request.revision };
  if (operation === 'close' && (!Number.isSafeInteger(input.revision) || input.revision < 1)) fail_('VALIDATION_FAILED', 'revision ของรายการไม่ถูกต้อง');
  if (operation === 'close' && request.closeNote !== undefined) {
    if (typeof request.closeNote !== 'string' || !request.closeNote.trim() || request.closeNote.trim().length > 500) {
      fail_('VALIDATION_FAILED', 'กรุณาระบุหมายเหตุการปิดเอกสารไม่เกิน 500 ตัวอักษร');
    }
    assertNoControlCharacters_(request.closeNote, true, 'หมายเหตุการปิดเอกสารมีอักขระควบคุม');
    input.closeNote = request.closeNote.trim();
  }
  var attachment = operation === 'save' ? attachmentInput_(request.attachment, Boolean(input.id)) : null;
  var signature = JSON.stringify({ operation: operation, input: input, attachment: attachment ? attachment.signature : undefined });
  return { requestId: requestId, input: input, attachment: attachment, signature: signature };
}

function mutateDocumentLocked_(auth, book, prepared, operation, uploadedAttachment, commit) {
  var requestId = prepared.requestId;
  var input = prepared.input;
  var attachment = prepared.attachment;
  var signature = prepared.signature;
  var audits = readTable_(book, 'AuditLog');
  uniqueIds_(audits);
  var repeated = audits.find(function (row) { return row.id === requestId; });
  if (repeated) {
    var prior;
    try { prior = JSON.parse(repeated.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติคำขอไม่ถูกต้อง'); }
    if (repeated.actor !== auth.email || prior.request !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ใช้กับข้อมูลอื่นแล้ว กรุณาเปิดฟอร์มใหม่');
    if (commit) commit.markCommitted();
    assertRecoveryRequestAvailable_(repeated);
    if (repeated.action === 'pending:create') return documentCapacityError_('Documents', true);
    if (operation === 'close') {
      var closedRevision = 0;
      try {
        var beforeImage = JSON.parse(repeated.before);
        if (beforeImage && Number.isSafeInteger(beforeImage.revision)) closedRevision = beforeImage.revision + 1;
      } catch (_) {}
      return { delta: { operation: 'close', record: null, records: [], removedId: repeated.documentId || input.id, revision: closedRevision } };
    }
    var repeatedRecord = buildDeltaRecord_(book, input.id || repeated.documentId);
    var repeatedOperation = input.id ? 'update' : 'create';
    return { delta: { operation: repeatedOperation, record: repeatedRecord, records: repeatedRecord ? [repeatedRecord] : [], revision: repeatedRecord ? repeatedRecord.revision : 0 } };
  }
  if (operation === 'close' && input.closeNote === undefined) fail_('VALIDATION_FAILED', 'กรุณาระบุหมายเหตุการปิดเอกสาร');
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
    var branch = readTable_(book, 'Branches').find(function (row) { return text_(row.name) === input.branch && boolean_(row.active); });
    if (!branch) fail_('VALIDATION_FAILED', 'กรุณาเลือกสาขาที่เปิดใช้งาน');
    var recipients = readTable_(book, 'Recipients');
    uniqueIds_(recipients);
    uniqueRecipientEmails_(recipients);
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
      id: id, seriesId: before ? (before.seriesId || before.id) : id, previousId: before ? before.previousId : '',
      name: input.name, detail: input.detail === undefined ? (before ? before.detail : '') : input.detail,
      branchId: branch.id, startDate: input.startDate, endDate: input.endDate,
      notify: input.notify, reminderDays: JSON.stringify(input.reminderDays), recipientIds: JSON.stringify(input.recipientIds),
      lifecycle: 'active', revision: before ? before.revision + 1 : 1,
      createdAt: before ? rowImage_(before).createdAt : stamp, createdBy: before ? before.createdBy : auth.email, updatedAt: stamp, updatedBy: auth.email,
      companyName: input.companyName, documentNumber: input.documentNumber,
      scheduleRevision: before ? scheduleRevision_(before) + Number(documentDates_(before).endDate !== input.endDate) : 1,
      expiryMode: input.expiryMode || '', attachment: before ? before.attachment || '' : ''
    };
    Object.assign(after, documentReportFields_(Object.assign({}, before, input)), { closeNote: '' });
  }
  var auditSheet = checkedTableSheet_(book, 'AuditLog');
  if (!before && !canAppendRow_(checkedTableSheet_(book, 'Documents'), 'Documents')) return documentCapacityError_('Documents');
  if (!canAppendRow_(auditSheet, 'AuditLog')) return documentCapacityError_('AuditLog');
  if (attachment) {
    var meta = attachment.signature;
    // The service can return an ID up to 150 ASCII characters. Reserve the
    // largest possible journal before asking it to persist a file.
    after.attachment = meta.action === 'remove' ? '' : uploadedAttachment
      ? JSON.stringify(uploadedAttachment)
      : JSON.stringify({ fileId: 'x'.repeat(150), name: meta.name, mimeType: meta.mimeType, size: meta.size });
  }
  var audit = { id: requestId, documentId: after.id, action: 'pending:' + (operation === 'close' ? 'close' : before ? 'update' : 'create'), before: JSON.stringify(before ? rowImage_(before) : null), after: JSON.stringify({ request: signature, document: after }), actor: auth.email, at: stamp };
  preflightDocumentParts_(book, audit, [after]);
  if (attachment && attachment.signature.action === 'replace' && !uploadedAttachment) {
    return { pendingUpload: { requestId: requestId, signature: signature, attachment: attachment } };
  }
  if (commit && commit.beginJournal) commit.beginJournal();
  setPendingWriteMarker_(auth.properties, requestId, audit.action);
  var auditIndex = sheetLastRow_(auditSheet, 'AuditLog') + 1;
  writeObject_(auditSheet, auditIndex, 'AuditLog', audit);
  try {
    SpreadsheetApp.flush(); // Persist intent first, allowing interrupted requests to recover.
  } catch (flushError) {
    if (commit) commit.markCommitted();
    throw flushError;
  }
  if (commit) commit.markCommitted();
  recoverDocumentAudit_(book, audit, auditIndex);
  finishWriteRecoveryMarkers_(auth.properties, audit);
  assertRecoveryRequestAvailable_(audit);
  if (operation === 'close') {
    return { delta: { operation: 'close', record: null, records: [], removedId: after.id, revision: after.revision } };
  }
  var record = buildDeltaRecord_(book, after.id);
  return { delta: { operation: before ? 'update' : 'create', record: record, records: record ? [record] : [], revision: record ? record.revision : after.revision } };
}

function publicRecipientSetting_(row) {
  return {
    id: text_(row.id),
    name: text_(row.name),
    active: boolean_(row.active),
    emailConfigured: Boolean(String(row.email || '').trim()),
    version: digestText_(JSON.stringify(recipientRowImage_(row)))
  };
}

function saveRecipient(request) {
  try {
    var auth = authorize_();
    var outcome = withDatabaseLock_(auth, function (lockedAuth, book) {
      return saveRecipientLocked_(lockedAuth, book, request);
    });
    return finalizeWriteOutcome_(outcome);
  } catch (error) {
    return errorResponse_(error, 'WRITE_FAILED');
  }
}

function saveRecipientLocked_(auth, book, request) {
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
  var auditSheet = checkedTableSheet_(book, 'AuditLog');
  var audits = readTable_(book, 'AuditLog');
  uniqueIds_(audits);
  var repeated = audits.find(function (row) { return row.id === requestId; });
  if (repeated) {
    var prior;
    try { prior = JSON.parse(repeated.after); } catch (_) { fail_('DATA_INVALID', 'ประวัติผู้รับไม่ถูกต้อง'); }
    if (repeated.actor !== auth.email || prior.request !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ใช้กับข้อมูลอื่นแล้ว');
    if (repeated.action === 'recipient:kept-current') fail_('RECIPIENT_WRITE_DISCARDED', 'เจ้าของชีตเลือกเก็บข้อมูลผู้รับปัจจุบัน');
    var repeatedId = prior.recipient && prior.recipient.id;
    var repeatedRow = repeatedId ? lookupRowRawById_(book, 'Recipients', repeatedId) : null;
    if (!repeatedRow || repeatedRow.id !== repeatedId) fail_('RECIPIENT_CHANGED', 'ข้อมูลผู้รับเปลี่ยนหรือไม่มีอยู่แล้ว กรุณาโหลดข้อมูลล่าสุด');
    var repeatedRecipient = publicRecipientSetting_(repeatedRow);
    return { delta: { operation: repeated.action === 'recipient:create' ? 'recipient-create' : 'recipient-update', recipient: repeatedRecipient } };
  }
  var pendingKey = 'PENDING_RECIPIENT_' + requestId;
  var pendingValue = auth.properties.getProperty(pendingKey);
  if (pendingValue) {
    var pending = JSON.parse(pendingValue);
    if (pending.actor !== auth.email || pending.signature !== signature) fail_('REQUEST_REUSED', 'รหัสคำขอนี้ใช้กับข้อมูลอื่นแล้ว');
    if (pending.conflict) failRecipientConflict_();
    return documentCapacityError_(canAppendRow_(auditSheet, 'AuditLog') ? 'Recipients' : 'AuditLog', true);
  }
  if (id && pendingRecipientIds_(auth.properties).has(id)) failRecipientConflict_();
  if (!canAppendRow_(auditSheet, 'AuditLog')) return documentCapacityError_('AuditLog');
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
  if (!before && !canAppendRow_(checkedTableSheet_(book, 'Recipients'), 'Recipients')) return documentCapacityError_('Recipients');
  var summary = recipientAuditImage_(after);
  var audit = { id: requestId, documentId: '', action: before ? 'recipient:update' : 'recipient:create', before: JSON.stringify(recipientAuditImage_(before)), after: JSON.stringify({ request: signature, recipient: summary }), actor: auth.email, at: stamp };
  try {
    auth.properties.setProperty(DOCDUE_RECIPIENT_PENDING_MARKER_, '1');
    auth.properties.deleteProperty(DOCDUE_RECIPIENT_CLEAN_);
  } catch (_) {}
  auth.properties.setProperty(pendingKey, JSON.stringify({ requestId: requestId, signature: signature, actor: auth.email, before: before ? recipientRowImage_(before) : null, after: recipientRowImage_(after), audit: audit }));
  recoverRecipientWrites_(book, auth.properties);
  if (auth.properties.getProperty(pendingKey)) {
    if (JSON.parse(auth.properties.getProperty(pendingKey)).conflict) failRecipientConflict_();
    return documentCapacityError_(canAppendRow_(auditSheet, 'AuditLog') ? 'Recipients' : 'AuditLog', true);
  }
  var recipient = publicRecipientSetting_(after);
  return { delta: { operation: before ? 'recipient-update' : 'recipient-create', recipient: recipient } };
}
function ensureNotificationSchema_(book) {
  var legacyWidths = { Documents: [19], Recipients: [6], NotificationJobs: [12, 15], NotificationAttempts: [4] };
  var allReady = true;
  Object.keys(legacyWidths).forEach(function (name) {
    var sheet = book.getSheetByName(name);
    var columns = DOCDUE_SCHEMA_[name];
    if (!sheet) { allReady = false; return; }
    var width = sheet.getLastColumn();
    if (width === columns.length) {
      var currentHeader = sheet.getRange(1, 1, 1, width).getValues()[0];
      if (currentHeader.some(function (column, index) { return column !== columns[index]; })) { allReady = false; return; }
      if (name === 'NotificationJobs') backfillNotificationChannels_(sheet, columns, book);
      return;
    }
    if (legacyWidths[name].indexOf(width) === -1) { allReady = false; return; }
    var header = sheet.getRange(1, 1, 1, width).getValues()[0];
    if (header.some(function (column, index) { return column !== columns[index]; })) { allReady = false; return; }
    if (sheet.getMaxColumns() < columns.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), columns.length - sheet.getMaxColumns());
    var newColumns = columns.slice(width);
    sheet.getRange(1, width + 1, 1, newColumns.length).setValues([newColumns]);
    if (name === 'NotificationJobs') backfillNotificationChannels_(sheet, columns, book);
    SpreadsheetApp.flush();
    invalidateCache_(book, name);
  });
  return allReady;
}

function backfillNotificationChannels_(sheet, columns, book) {
  var dataRows = sheetLastRow_(sheet, 'NotificationJobs') - 1;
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
    if (book) invalidateCache_(book, 'NotificationJobs');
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

function reconcileSendingNotificationJobs_(book, jobs) {
  var sending = jobs.filter(function (job) { return job.status === 'sending'; });
  if (!sending.length) return jobs;
  // A recorded delivery result is authoritative after interruption between the
  // attempt result and its job update. Check it before cancelling or retrying.
  var sendingIds = new Set(sending.map(function (job) { return job.id; }));
  var attempts = rowsByColumnValues_(book, 'NotificationAttempts', 'jobId', sendingIds);
  var completedByJob = new Map();
  attempts.forEach(function (attempt) {
    if (['accepted', 'retry', 'needs_review', 'needs_fix'].indexOf(attempt.result) === -1) return;
    var key = attempt.jobId + '|' + attempt.attemptNumber;
    var matches = completedByJob.get(key) || [];
    matches.push(attempt);
    completedByJob.set(key, matches);
  });
  var recovered = [];
  sending.forEach(function (job) {
    var matches = completedByJob.get(job.id + '|' + job.attemptCount) || [];
    if (matches.length > 1) fail_('DATA_INVALID', 'พบผลการส่งแจ้งเตือนซ้ำ');
    if (!matches.length) return;
    applyNotificationResult_(job, matches[0]);
    recovered.push(job);
  });
  if (recovered.length) {
    writeNotificationJobs_(book, recovered);
    SpreadsheetApp.flush();
  }
  return jobs;
}

function notificationJobs_(book) {
  var jobs = readTable_(book, 'NotificationJobs').map(notificationJobImage_);
  uniqueIds_(jobs);
  return reconcileSendingNotificationJobs_(book, jobs);
}

function notificationJobsForColumn_(book, columnName, value) {
  var rows = rowsByColumnValues_(book, 'NotificationJobs', columnName, new Set([value]));
  var jobs = rows.map(notificationJobImage_);
  uniqueIds_(jobs);
  return reconcileSendingNotificationJobs_(book, jobs);
}

function writeNotificationJob_(book, job) {
  var sheet = checkedTableSheet_(book, 'NotificationJobs');
  var index = physicalRow_(sheet, job.id, 'NotificationJobs');
  if (!index && sheetLastRow_(sheet, 'NotificationJobs') >= DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'คิวแจ้งเตือนเต็ม');
  writeObject_(sheet, index || sheetLastRow_(sheet, 'NotificationJobs') + 1, 'NotificationJobs', job);
}

function writeNotificationJobs_(book, jobs) {
  if (!jobs.length) return;
  var sheet = checkedTableSheet_(book, 'NotificationJobs');
  var columns = DOCDUE_SCHEMA_.NotificationJobs;
  var typed = DOCDUE_TYPED_COLUMNS_.NotificationJobs;
  var byIndex = [];
  var appended = [];
  jobs.forEach(function (job) {
    var index = physicalRow_(sheet, job.id, 'NotificationJobs');
    if (index) byIndex.push({ index: index, job: job });
    else appended.push(job);
  });
  byIndex.sort(function (a, b) { return a.index - b.index; });
  var run = [];
  function writeRun() {
    if (!run.length) return;
    var values = run.map(function (entry) {
      return columns.map(function (key) { return sheetValue_(entry.job[key], !typed[key]); });
    });
    sheet.getRange(run[0].index, 1, run.length, columns.length).setValues(values);
    run.forEach(function (entry) { cacheRowWrite_(book, 'NotificationJobs', entry.index, entry.job); });
    run = [];
  }
  byIndex.forEach(function (entry) {
    if (run.length && entry.index !== run[run.length - 1].index + 1) writeRun();
    run.push(entry);
  });
  writeRun();
  appended.forEach(function (job) {
    if (sheetLastRow_(sheet, 'NotificationJobs') >= DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'คิวแจ้งเตือนเต็ม');
    writeObject_(sheet, sheetLastRow_(sheet, 'NotificationJobs') + 1, 'NotificationJobs', job);
  });
  if (byIndex.length) invalidateStorageHealthForTable_(book, 'NotificationJobs');
  invalidateNotificationHealth_(book);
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

function retireNotificationJobs_(book, status, predicate, jobs) {
  var changed = [];
  (jobs || notificationJobs_(book)).forEach(function (job) {
    if (!predicate(job) || ['accepted', 'cancelled', 'superseded'].indexOf(job.status) !== -1) return;
    if (notificationUncertain_(job)) job.lastError = notificationUnknownResultCode_(job);
    job.status = status;
    changed.push(job);
  });
  if (changed.length) {
    writeNotificationJobs_(book, changed);
    SpreadsheetApp.flush();
  }
}

function cancelChangedDocumentJobs_(book, before, after) {
  if (after.lifecycle !== 'active' || (boolean_(before.notify) && !boolean_(after.notify)) || before.scheduleRevision !== after.scheduleRevision) {
    var allJobs = notificationJobsForColumn_(book, 'documentId', after.id);
    retireNotificationJobs_(book, 'cancelled', function (job) { return job.documentId === after.id; }, allJobs);
  } else if (before.reminderDays !== after.reminderDays || before.recipientIds !== after.recipientIds) {
    var milestones = array_(after.reminderDays);
    var recipients = array_(after.recipientIds);
    var docJobs = notificationJobsForColumn_(book, 'documentId', after.id);
    retireNotificationJobs_(book, 'cancelled', function (job) {
      return job.documentId === after.id && (milestones.indexOf(job.milestoneDays) === -1 || recipients.indexOf(job.recipientId) === -1);
    }, docJobs);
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
  if (!validEmailText_(target) || recipients.some(function (row) {
    return row.id !== recipientId && String(row.email || '').trim().toLowerCase() === target.toLowerCase();
  })) target = '';
  return { document: document, recipientId: recipientId, target: target, due: due, channel: 'email' };
}

function notificationJobKey_(documentId, revision, milestone, recipientId, channel) {
  return [documentId, revision, milestone, recipientId, channel].join('|');
}

function notificationJobIndex_(jobs) {
  var byKey = new Map();
  var ids = new Set();
  jobs.forEach(function (job) {
    ids.add(job.id);
    var channel = notificationChannel_(job);
    var key = notificationJobKey_(job.documentId, scheduleRevision_(job), job.milestoneDays, job.recipientId, channel === 'email' ? 'email' : 'legacy');
    var matches = byKey.get(key) || [];
    matches.push(job);
    byKey.set(key, matches);
  });
  return { byKey: byKey, ids: ids };
}

function notificationJobFor_(group, jobs, milestone, index) {
  var document = group.document;
  var revision = scheduleRevision_(document);
  var channel = group.channel || 'email';
  var lookup = index || notificationJobIndex_(jobs);
  var existing = lookup.byKey.get(notificationJobKey_(document.id, revision, milestone, group.recipientId, channel === 'email' ? 'email' : 'legacy')) || [];
  if (existing.length > 1) fail_('DATA_INVALID', 'พบงานแจ้งเตือนซ้ำ');
  if (existing.length) return existing[0];
  var id = digestText_(JSON.stringify([document.id, revision, milestone, group.recipientId, channel]));
  if (lookup.ids.has(id)) fail_('DATA_INVALID', 'พบรหัสงานแจ้งเตือนที่ข้อมูลไม่ตรงกัน');
  return notificationJobImage_({
    id: id, documentId: document.id,
    scheduleRevision: revision, milestoneDays: milestone, recipientId: group.recipientId, channel: channel,
    dueDate: notificationDueDate_(date_(document.endDate), milestone), status: 'pending', attemptCount: 0, keyAttemptCount: 0
  });
}

function legacyChannelJob_(jobs, group, milestone, index) {
  if (notificationChannel_(group) !== 'email') return null;
  var revision = scheduleRevision_(group.document);
  var lookup = index || notificationJobIndex_(jobs);
  var matches = lookup.byKey.get(notificationJobKey_(group.document.id, revision, milestone, group.recipientId, 'legacy')) || [];
  if (matches.length > 1) fail_('DATA_INVALID', 'พบงานแจ้งเตือนเดิมซ้ำ');
  return matches[0] || null;
}

function reconcileLegacyChannelJob_(book, jobs, group, milestone, index) {
  var legacy = legacyChannelJob_(jobs, group, milestone, index);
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

function prepareNotificationJob_(book, group, cache) {
  var jobs = notificationJobs_(book);
  var index = cache && cache.jobIndex;
  if (!index) {
    index = notificationJobIndex_(jobs);
    if (cache) cache.jobIndex = index;
  }
  // Validate the latest identity before writing any skipped milestones.
  var latest = reconcileLegacyChannelJob_(book, jobs, group, group.due[0], index) || notificationJobFor_(group, jobs, group.due[0], index);
  var skippedJobs = [];
  group.due.slice(1).forEach(function (milestone) {
    if (reconcileLegacyChannelJob_(book, jobs, group, milestone, index)) return;
    var older = notificationJobFor_(group, jobs, milestone, index);
    if (older.status === 'accepted' || older.status === 'superseded') return;
    if (notificationUncertain_(older)) older.lastError = notificationUnknownResultCode_(older);
    older.status = 'superseded';
    skippedJobs.push(older);
  });
  if (skippedJobs.length) {
    writeNotificationJobs_(book, skippedJobs);
    SpreadsheetApp.flush();
  }
  return { latest: latest, skipped: skippedJobs.length };
}

function notificationQueueSheet_(book) {
  var sheet = book.getSheetByName(DOCDUE_NOTIFICATION_QUEUE_);
  if (!sheet) sheet = book.insertSheet(DOCDUE_NOTIFICATION_QUEUE_);
  var columns = DOCDUE_NOTIFICATION_QUEUE_COLUMNS_;
  if (!sheetLastRow_(sheet, DOCDUE_NOTIFICATION_QUEUE_)) {
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
    updateSheetStats_(DOCDUE_NOTIFICATION_QUEUE_, { lastRow: 1 });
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
  var rebuilt = false;
  if (auth.properties.getProperty(DOCDUE_NOTIFICATION_READY_) !== day) {
    rebuilt = true;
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
    var last = sheetLastRow_(sheet, DOCDUE_NOTIFICATION_QUEUE_);
    if (last > 1) sheet.getRange(2, 1, last - 1, width).clearContent();
    var currentMax = sheetMaxRows_(sheet, DOCDUE_NOTIFICATION_QUEUE_);
    var missingRows = pairs.length + 1 - currentMax;
    if (missingRows > 0) {
      sheet.insertRowsAfter(currentMax, missingRows);
      updateSheetStats_(DOCDUE_NOTIFICATION_QUEUE_, { maxRows: currentMax + missingRows });
    }
    if (pairs.length) sheet.getRange(2, 1, pairs.length, width).setValues(pairs);
    updateSheetStats_(DOCDUE_NOTIFICATION_QUEUE_, { lastRow: Math.max(1, pairs.length + 1) });
    SpreadsheetApp.flush();
    // Publish only after the complete snapshot is durable. A partial publish never sends.
    auth.properties.setProperty(DOCDUE_NOTIFICATION_READY_, day);
  }
  var count = sheetLastRow_(sheet, DOCDUE_NOTIFICATION_QUEUE_) - 1;
  if (!count) return { indices: [], rebuilt: rebuilt };
  return {
    indices: sheet.getRange(2, 1, count, width).getValues().flatMap(function (row, index) {
      return row[0] === day && row[5] === 'pending' ? [index + 2] : [];
    }),
    rebuilt: rebuilt
  };
}

function processNotificationRunRow_(auth, book, day, index, report, conflicts, cache) {
  var now = new Date();
  if (notificationDay_(now) !== day || (!DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ && Number(Utilities.formatDate(now, DOCDUE_TIMEZONE_, 'HH')) !== DOCDUE_TRIGGER_HOUR_) || auth.properties.getProperty(DOCDUE_NOTIFICATION_READY_) !== day) return { state: 'deferred', persist: false };
  var sheet = notificationQueueSheet_(book);
  if (index > sheetLastRow_(sheet, DOCDUE_NOTIFICATION_QUEUE_)) return { state: 'skipped', persist: false };
  var row = sheet.getRange(index, 1, 1, DOCDUE_NOTIFICATION_QUEUE_COLUMNS_.length).getValues()[0];
  if (row[0] !== day || row[5] !== 'pending') return { state: 'skipped', persist: false };
  try {
    var group = notificationGroup_(book, row[1], row[2], day, conflicts, cache);
    if (!group || scheduleRevision_(group.document) !== row[3] || group.due[0] !== row[4]) {
      return { state: 'ineligible', persist: true };
    }
    var prepared = prepareNotificationJob_(book, group, cache);
    report.superseded += prepared.skipped;
    var status = processNotificationJob_(auth, book, group, prepared.latest, now, false, cache);
    // NotificationJobs holds the durable send result before this queue checkpoint.
    return { state: status, persist: status !== 'deferred' };
  } catch (error) {
    var code = error.safeCode || 'NOTIFICATION_FAILED';
    if (['DATA_INVALID', 'DATA_LIMIT', 'NOTIFICATION_FAILED'].indexOf(code) === -1) throw error;
    report.failures[code] = (report.failures[code] || 0) + 1;
    return { state: 'failed', persist: code === 'DATA_INVALID' };
  }
}

function writeNotificationRunStatuses_(book, updates) {
  if (!updates.length) return;
  var sheet = notificationQueueSheet_(book);
  updates.sort(function (a, b) { return a.index - b.index; });
  var run = [];
  function writeRun() {
    if (!run.length) return;
    sheet.getRange(run[0].index, DOCDUE_NOTIFICATION_QUEUE_COLUMNS_.length, run.length, 1).setValues(run.map(function (entry) { return [entry.status]; }));
    run = [];
  }
  updates.forEach(function (entry) {
    if (run.length && entry.index !== run[run.length - 1].index + 1) writeRun();
    run.push(entry);
  });
  writeRun();
  SpreadsheetApp.flush();
}

function processNotificationRunBatch_(auth, book, day, indices, report, conflicts, deadline) {
  var outcomes = {};
  var updates = [];
  var cache = {};
  for (var position = 0; position < indices.length; position++) {
    if (new Date().getTime() >= deadline || notificationDay_(new Date()) !== day) {
      outcomes.deferred = (outcomes.deferred || 0) + indices.length - position;
      break;
    }
    var result = processNotificationRunRow_(auth, book, day, indices[position], report, conflicts, cache);
    outcomes[result.state] = (outcomes[result.state] || 0) + 1;
    if (result.persist) updates.push({ index: indices[position], status: result.state });
  }
  writeNotificationRunStatuses_(book, updates);
  return outcomes;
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
    var deadline = start.getTime() + DOCDUE_NOTIFICATION_RUN_MAX_MS_;
    if (!inWindow && (hour < DOCDUE_TRIGGER_HOUR_ || !DOCDUE_NOTIFICATION_CONTINUE_ALL_DAY_ || properties.getProperty(DOCDUE_NOTIFICATION_STARTED_) !== today)) return report;
    if (properties.getProperty(DOCDUE_NOTIFICATION_FINISHED_) === today) {
      maybeRunAutoArchive_(properties, event, today, deadline);
      if (inWindow) report.status = 'checked';
      return report;
    }
    var auth = notificationOwner_(event);
    // Keep this separate from the snapshot marker so a failed lock can be retried after 09:00.
    if (properties.getProperty(DOCDUE_NOTIFICATION_STARTED_) !== today) properties.setProperty(DOCDUE_NOTIFICATION_STARTED_, today);
    var expectedCount = 0;
    report.failures = {};
    try {
      withDatabaseLock_(auth, function (_, book, conflicts) {
        verifyNotificationTrigger_(auth.properties, event);
        if (notificationDay_(new Date()) !== today) return null;
        var prepared = prepareNotificationRun_(auth, book, today, report, conflicts);
        expectedCount = prepared.indices.length;
        if (!expectedCount) return null;
        if (prepared.rebuilt) invalidateCache_(book, 'Documents');
        var outcomes = processNotificationRunBatch_(auth, book, today, prepared.indices, report, conflicts, deadline);
        Object.keys(outcomes).forEach(function (key) {
          report.outcomes[key] = (report.outcomes[key] || 0) + outcomes[key];
        });
        return null;
      }, 250);
    } catch (error) {
      if (error.safeCode === 'BUSY') {
        report.status = 'deferred';
        report.outcomes.busy = 1;
        maybeRunAutoArchive_(properties, event, today, deadline);
        return report;
      }
      if (error.safeCode === 'DATA_LIMIT') {
        properties.setProperty(DOCDUE_NOTIFICATION_LAST_STATUS_, today + ':failed');
        maybeRunAutoArchive_(properties, event, today, deadline);
      }
      throw error;
    }
    report.status = 'checked';
    if (!report.outcomes.failed) delete report.failures;
    if (expectedCount && report.outcomes.failed === expectedCount) {
      report.status = 'failed';
      properties.setProperty(DOCDUE_NOTIFICATION_LAST_STATUS_, today + ':failed');
      maybeRunAutoArchive_(properties, event, today, deadline);
      console.log(JSON.stringify(report));
      fail_('NOTIFICATION_FAILED', 'ยังยืนยันผลรอบแจ้งเตือนไม่ได้');
    }
    if (report.outcomes.failed) {
      report.status = 'partial_failure';
      properties.setProperty(DOCDUE_NOTIFICATION_LAST_STATUS_, today + ':partial_failure');
      maybeRunAutoArchive_(properties, event, today, deadline);
    } else if (report.outcomes.busy || report.outcomes.deferred) {
      report.status = 'deferred';
      properties.setProperty(DOCDUE_NOTIFICATION_LAST_STATUS_, today + ':deferred');
      maybeRunAutoArchive_(properties, event, today, deadline);
    } else if (notificationDay_(new Date()) === today) {
      properties.setProperty(DOCDUE_NOTIFICATION_FINISHED_, today);
      properties.setProperty(DOCDUE_NOTIFICATION_LAST_STATUS_, today + ':finished');
    }
    return report;
  });
}

function notificationTitle_(document) {
  var company = optionalText_(document.companyName, 200);
  var name = text_(document.name);
  return company && name ? company + ' — ' + name : name || company;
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
  var title = notificationTitle_(document);
  var documentNumber = optionalText_(document.documentNumber, 150);
  var documentType = optionalText_(document.documentType, 100);
  var location = optionalText_(document.location, 250);
  var lines = ['แจ้งเตือนเอกสาร DocDue', title];
  if (documentNumber) lines.push('เลขที่เอกสาร ' + documentNumber);
  var detail = text_(document.detail, true);
  if (detail) lines.push(detail);
  if (documentType) lines.push('ประเภท ' + documentType);
  lines.push('สาขา ' + text_(branch.name));
  if (location) lines.push('สถานที่ ' + location);
  lines.push('วันสิ้นสุด ' + endDate.split('-').reverse().join('/'));
  lines.push(remaining);
  return { title: title, text: lines.join('\n'), remaining: remaining };
}

function emailNotificationPayload_(book, group, day, cache) {
  var message = notificationMessage_(book, group, day, cache);
  return { to: group.target, subject: singleLineText_('DocDue: ' + message.title + ' — ' + message.remaining), body: message.text };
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
    if (manual) return setNotificationStatus_(book, job, 'needs_fix', 'MAIL_QUOTA_EXCEEDED');
    setNotificationStatus_(book, job, 'pending', 'MAIL_QUOTA_EXCEEDED');
    return 'deferred';
  }
  return sendEmailNotificationJob_(auth, book, job, now, emailNotificationPayload_(book, group, notificationDay_(now), cache), uncertain, manual);
}

function sendEmailNotificationJob_(auth, book, job, now, payload, uncertain, manual) {
  var attempts = checkedTableSheet_(book, 'NotificationAttempts');
  var index = sheetLastRow_(attempts, 'NotificationAttempts') + 1;
  if (index > DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'ประวัติการส่งแจ้งเตือนเต็ม');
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
  recordAuxStorageCounts_(auth.properties, { NotificationAttempts: Math.max(0, sheetLastRow_(attempts, 'NotificationAttempts') - 1) });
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

function recordEmailTestTriggerHeartbeat_(properties, uid) {
  if (!uid) return;
  try {
    properties.setProperty(DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT_PROPERTY_, JSON.stringify({ uid: uid, at: new Date().toISOString() }));
  } catch (_) {}
}

function emailTestTriggerReady_(properties, auth) {
  try {
    var uid = properties.getProperty(DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_);
    if (!uid) return false;
    if (auth && auth.email && auth.owner && auth.email === auth.owner) {
      var triggers = ScriptApp.getProjectTriggers() || [];
      var found = triggers.some(function (trigger) {
        return trigger.getUniqueId() === uid && trigger.getHandlerFunction() === 'runEmailTestTrigger_' && trigger.getEventType() === ScriptApp.EventType.CLOCK;
      });
      if (!found) {
        try { properties.deleteProperty(DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_); } catch (_) {}
        try { properties.deleteProperty(DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT_PROPERTY_); } catch (_) {}
        return false;
      }
      return true;
    }
    var raw = properties.getProperty(DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT_PROPERTY_);
    if (!raw) return true;
    var parsed;
    try { parsed = JSON.parse(raw); } catch (_) { return false; }
    return Boolean(parsed && parsed.uid === uid && Number.isFinite(Date.parse(parsed.at || '')) && (Date.now() - Date.parse(parsed.at)) <= DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT_TTL_MS_);
  } catch (_) {
    return false;
  }
}

function mailTestQueueEntryExpired_(entry, nowMs) {
  var at = Date.parse(entry && entry.at || '');
  return !Number.isFinite(at) || nowMs - at > DOCDUE_EMAIL_TEST_QUEUE_TTL_MS_;
}

function failQueuedMailTestAudit_(book, audits, requestId, data, errorCode) {
  var audit = audits.find(function (row) { return row.id === requestId && row.action === 'email-test-queued'; });
  if (!audit) return false;
  var prior = {};
  try { prior = JSON.parse(audit.after) || {}; } catch (_) { prior = {}; }
  var fallback = data || {};
  var normalized = {
    request: fallback.request !== undefined ? fallback.request : prior.request,
    recipientId: fallback.recipientId !== undefined ? fallback.recipientId : prior.recipientId,
    channel: fallback.channel || prior.channel || 'email'
  };
  var sheet = checkedTableSheet_(book, 'AuditLog');
  var row = physicalRow_(sheet, audit.id, 'AuditLog');
  if (!row) return false;
  writeMailTestState_(sheet, row, audit, normalized, 'failed', errorCode);
  return true;
}

function pruneStaleMailTestQueue_(properties, book, audits, nowMs) {
  var removed = [];
  var entries = mailTestQueue_(properties);
  var queueIds = new Set();
  entries.forEach(function (entry) { queueIds.add(entry.id); });
  entries.forEach(function (entry) {
    var key = DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + entry.id;
    var queuedAudit = audits.some(function (row) { return row.id === entry.id && row.action === 'email-test-queued'; });
    if (!queuedAudit || mailTestQueueEntryExpired_(entry, nowMs)) {
      try { properties.deleteProperty(key); } catch (_) {}
      if (queuedAudit) failQueuedMailTestAudit_(book, audits, entry.id, entry, 'MAIL_TEST_QUEUE_UNAVAILABLE');
      removed.push(entry.id);
    }
  });
  audits.forEach(function (row) {
    if (row.action !== 'email-test-queued' || queueIds.has(row.id)) return;
    failQueuedMailTestAudit_(book, audits, row.id, null, 'MAIL_TEST_QUEUE_UNAVAILABLE');
  });
  return removed;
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
      var queuedEntryRaw = prior.state === 'queued' ? auth.properties.getProperty(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + requestId) : null;
      if (prior.state === 'queued' && queuedEntryRaw) {
        var queuedEntry = null;
        try { queuedEntry = JSON.parse(queuedEntryRaw); } catch (_) { queuedEntry = null; }
        if (!queuedEntry || mailTestQueueEntryExpired_(queuedEntry, Date.now()) || !emailTestTriggerReady_(auth.properties, auth)) {
          auth.properties.deleteProperty(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + requestId);
          failQueuedMailTestAudit_(book, audits, requestId, prior, 'MAIL_TEST_QUEUE_UNAVAILABLE');
          fail_('MAIL_TEST_QUEUE_UNAVAILABLE', mailErrorMessage_('MAIL_TEST_QUEUE_UNAVAILABLE'));
        }
        return { ok: true, data: { queued: true, requestId: requestId } };
      }
      if (prior.state === 'queued') {
        failQueuedMailTestAudit_(book, audits, requestId, prior, 'MAIL_TEST_QUEUE_UNAVAILABLE');
        fail_('MAIL_TEST_QUEUE_UNAVAILABLE', mailErrorMessage_('MAIL_TEST_QUEUE_UNAVAILABLE'));
      }
      if (prior.state === 'failed') fail_(prior.errorCode || 'MAIL_SEND_FAILED', mailErrorMessage_(prior.errorCode));
      failMailPending_(repeated.id);
    }
    if (request.statusOnly === true) fail_('NOT_FOUND', 'ไม่พบคำขอทดสอบอีเมล');
    var nowMs = Date.now();
    pruneStaleMailTestQueue_(auth.properties, book, audits, nowMs);
    var queued = mailTestQueue_(auth.properties).find(function (entry) { return entry.recipientId === request.recipientId; });
    if (queued) {
      if (!emailTestTriggerReady_(auth.properties, auth)) {
        auth.properties.deleteProperty(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + queued.id);
        failQueuedMailTestAudit_(book, audits, queued.id, queued, 'MAIL_TEST_QUEUE_UNAVAILABLE');
        if (auth.email !== auth.owner) fail_('MAIL_TEST_QUEUE_UNAVAILABLE', mailErrorMessage_('MAIL_TEST_QUEUE_UNAVAILABLE'));
      } else {
        if (queued.actor === auth.email && queued.request === signature) return { ok: true, data: { queued: true, requestId: queued.id } };
        fail_('MAIL_TEST_ALREADY_QUEUED', mailErrorMessage_('MAIL_TEST_ALREADY_QUEUED'));
      }
    }
    var target = mailTestTarget_(book, request);
    var uncertain = mailTestUncertain_(audits, request.recipientId, acknowledgeUncertainRequestId, auth.email, auth.owner);
    var auditSheet = checkedTableSheet_(book, 'AuditLog');
    if (sheetLastRow_(auditSheet, 'AuditLog') >= DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'ประวัติเกินขอบเขตรุ่นนี้ กรุณาติดต่อผู้ดูแล');
    var audit = { id: requestId, documentId: '', before: '', actor: auth.email, at: new Date().toISOString() };
    var data = { request: signature, recipientId: request.recipientId, channel: 'email' };
    var row = sheetLastRow_(auditSheet, 'AuditLog') + 1;
    if (auth.email !== auth.owner) {
      if (!emailTestTriggerReady_(auth.properties, auth)) fail_('MAIL_TEST_QUEUE_UNAVAILABLE', mailErrorMessage_('MAIL_TEST_QUEUE_UNAVAILABLE'));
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
  if (!validEmailText_(target) || recipients.some(function (row) {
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
    writeObject_(sheet, physicalRow_(sheet, pending.row.id, 'AuditLog'), 'AuditLog', pending.row);
  });
  if (uncertain.length) SpreadsheetApp.flush();
  var configuredOrg = String(PropertiesService.getScriptProperties().getProperty('DOCDUE_ORG_NAME') || '').trim();
  var orgName = configuredOrg && configuredOrg.length <= 200 ? configuredOrg : 'EPE Packaging (Thailand) Co.,Ltd';
  var errorCode = '';
  try {
    MailApp.sendEmail({ to: target, subject: '[ทดสอบ] DocDue', body: 'ข้อความทดสอบจากระบบ DocDue โดย ' + orgName });
  } catch (_) {
    errorCode = 'MAIL_RESULT_UNKNOWN';
  }
  writeMailTestState_(sheet, row, audit, data, errorCode ? 'unknown' : 'accepted', errorCode);
  return errorCode;
}

function mailTestQueue_(properties) {
  var entries = properties.getProperties();
  var result = [];
  Object.keys(entries).forEach(function (key) {
    if (key.indexOf(DOCDUE_EMAIL_TEST_QUEUE_PREFIX_) !== 0) return;
    try {
      var parsed = JSON.parse(entries[key]);
      if (parsed && typeof parsed === 'object' && typeof parsed.id === 'string' && typeof parsed.at === 'string' &&
          typeof parsed.actor === 'string' && parsed.actor.trim()) result.push(parsed);
    } catch (_) { /* Ignore malformed queue entries so valid items remain processable. */ }
  });
  return result;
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
        try {
          current = ScriptApp.newTrigger('runEmailTestTrigger_').timeBased().everyMinutes(5).create();
          auth.properties.setProperty(key, current.getUniqueId());
        } catch (error) {
          try { auth.properties.deleteProperty(key); } catch (_) {}
          try { auth.properties.deleteProperty(DOCDUE_EMAIL_TEST_TRIGGER_HEARTBEAT_PROPERTY_); } catch (_) {}
          if (current) {
            try { ScriptApp.deleteTrigger(current); } catch (_) {}
            current = null;
          }
          throw error;
        }
      }
      recordEmailTestTriggerHeartbeat_(auth.properties, current.getUniqueId());
      return { reused: current.getUniqueId() === uid, intervalMinutes: 5 };
    });
  });
}

function runEmailTestTrigger_(event) {
  return notificationCommand_(function () {
    var properties = PropertiesService.getScriptProperties();
    verifyNotificationTrigger_(properties, event, DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_);
    recordEmailTestTriggerHeartbeat_(properties, properties.getProperty(DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_));
    if (!mailTestQueue_(properties).length) return { processed: 0 };
    return withDatabaseLock_(notificationOwner_(event, DOCDUE_EMAIL_TEST_TRIGGER_PROPERTY_), function (auth, book) {
      var audits = readTable_(book, 'AuditLog');
      uniqueIds_(audits);
      var editors = book.getEditors().map(function (user) { return (user.getEmail() || '').trim().toLowerCase(); });
      var sheet = book.getSheetByName('AuditLog');
      var nowMs = Date.now();
      var entries = mailTestQueue_(properties).sort(function (a, b) { return a.at.localeCompare(b.at); }).slice(0, 5);
      entries.forEach(function (entry) {
        var key = DOCDUE_EMAIL_TEST_QUEUE_PREFIX_ + entry.id;
        var audit = audits.find(function (row) {
          var rowAt = row.at instanceof Date ? row.at.toISOString() : String(row.at);
          return row.id === entry.id && row.actor === entry.actor && rowAt === entry.at && row.action === 'email-test-queued';
        });
        var data = { request: entry.request, recipientId: entry.recipientId, channel: 'email' };
        var expectedAfter = JSON.stringify(Object.assign({}, data, { state: 'queued', errorCode: '' }));
        if (mailTestQueueEntryExpired_(entry, nowMs)) {
          failQueuedMailTestAudit_(book, audits, entry.id, data, 'MAIL_TEST_QUEUE_UNAVAILABLE');
          properties.deleteProperty(key);
          return;
        }
        if (!audit || audit.after !== expectedAfter) {
          failQueuedMailTestAudit_(book, audits, entry.id, data, 'MAIL_TEST_QUEUE_UNAVAILABLE');
          properties.deleteProperty(key);
          return;
        }
        var row = physicalRow_(sheet, audit.id, 'AuditLog');
        var request = JSON.parse(entry.request);
        var target;
        var uncertain;
        try {
          if (!entry.actor || (editors.indexOf(entry.actor) === -1 && entry.actor !== auth.email)) fail_('ACCESS_DENIED', 'ผู้ขอส่งไม่มีสิทธิ์เข้าถึงแล้ว');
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

function validEmailText_(value) {
  if (typeof value !== 'string') return false;
  var email = value.trim();
  return email.length > 0 && email.length <= 254 && !/[\u0000-\u001f\u007f<>,";]/.test(email) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validEmailAddress_(value) {
  if (!validEmailText_(value)) fail_('VALIDATION_FAILED', 'กรุณาระบุอีเมลผู้รับให้ถูกต้อง');
  return value.trim();
}

function singleLineText_(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function uniqueRecipientEmails_(rows) {
  var emails = new Set();
  rows.forEach(function (row) {
    var email = String(row.email || '').trim();
    if (!email) return;
    var normalized = email.toLowerCase();
    if (!validEmailText_(email) || emails.has(normalized)) {
      fail_('DATA_INVALID', 'พบอีเมลผู้รับที่ไม่ถูกต้องหรือซ้ำกันในฐานข้อมูล');
    }
    emails.add(normalized);
  });
  return emails;
}

function pendingRecipientTransactions_(properties) {
  var marker = properties.getProperty(DOCDUE_RECIPIENT_PENDING_MARKER_);
  var cleanBaseline = properties.getProperty(DOCDUE_RECIPIENT_CLEAN_);
  if (!marker && cleanBaseline === '1') return [];
  var propertyMap = properties.getProperties();
  var transactions = Object.keys(propertyMap).filter(function (key) { return /^PENDING_RECIPIENT_[0-9a-f-]{36}$/i.test(key); }).map(function (key) {
    var transaction;
    try { transaction = JSON.parse(propertyMap[key]); } catch (_) { fail_('DATA_INVALID', 'ข้อมูลกู้คืนผู้รับที่ค้างไม่ถูกต้อง'); }
    if (!transaction || key !== 'PENDING_RECIPIENT_' + transaction.requestId || !transaction.after || !transaction.after.id) fail_('DATA_INVALID', 'ข้อมูลกู้คืนผู้รับที่ค้างไม่สมบูรณ์');
    return transaction;
  });
  if (!transactions.length) {
    try {
      properties.deleteProperty(DOCDUE_RECIPIENT_PENDING_MARKER_);
      properties.setProperty(DOCDUE_RECIPIENT_CLEAN_, '1');
    } catch (_) {}
  }
  return transactions;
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
      if (!canAppendRow_(checkedTableSheet_(book, 'AuditLog'), 'AuditLog') || (decision === 'apply-pending' && !current && !canAppendRow_(checkedTableSheet_(book, 'Recipients'), 'Recipients'))) fail_('DATA_LIMIT', 'ยังไม่มีพื้นที่สำหรับกู้คืนผู้รับ');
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
  var auditSheet = null;
  pendingRecipientTransactions_(properties).forEach(function (transaction) {
    if (transaction.conflict) return;
    if (!auditSheet) auditSheet = checkedTableSheet_(book, 'AuditLog');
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
      try {
        properties.setProperty(DOCDUE_RECIPIENT_PENDING_MARKER_, '1');
        properties.deleteProperty(DOCDUE_RECIPIENT_CLEAN_);
      } catch (_) {}
      return;
    }
    if (!canAppendRow_(auditSheet, 'AuditLog')) return;
    if (!keep && !matchesAfter) {
      var sheet = checkedTableSheet_(book, 'Recipients');
      if (!current && !canAppendRow_(sheet, 'Recipients')) return;
      var cache = activeCache_(book);
      var cachedRows = cache && cache.tables.get('Recipients');
      var cachedIds = cache && cache.rowIds.get('Recipients');
      var rowIndex = physicalRow_(sheet, after.id, 'Recipients') || sheetLastRow_(sheet, 'Recipients') + 1;
      writeObject_(sheet, rowIndex, 'Recipients', after);
      SpreadsheetApp.flush();
      var stored = readSingleRow_(book, 'Recipients', rowIndex);
      if (!stored || stored.id !== after.id || JSON.stringify(recipientRowImage_(stored)) !== JSON.stringify(after)) fail_('WRITE_FAILED', 'ยังยืนยันข้อมูลผู้รับไม่ได้ กรุณาลองคำขอเดิมอีกครั้ง');
      restoreVerifiedRow_(book, 'Recipients', rowIndex, stored, cachedRows, cachedIds);
    }
    if (keep) {
      audit.action = 'recipient:kept-current';
      audit.after = JSON.stringify({ request: transaction.signature, recipient: recipientAuditImage_(current) });
    }
    if (resolution || (before && (String(before.email || '').trim().toLowerCase() !== String(after.email || '').trim().toLowerCase() || (boolean_(before.active) && !boolean_(after.active))))) {
      var recipientJobs = notificationJobsForColumn_(book, 'recipientId', after.id);
      retireNotificationJobs_(book, 'cancelled', function (job) { return job.recipientId === after.id; }, recipientJobs);
    }
    writeObject_(auditSheet, sheetLastRow_(auditSheet, 'AuditLog') + 1, 'AuditLog', audit);
    SpreadsheetApp.flush();
    properties.deleteProperty(key);
  });
  var remaining = pendingRecipientTransactions_(properties);
  if (!remaining.length) {
    try {
      properties.deleteProperty(DOCDUE_RECIPIENT_PENDING_MARKER_);
      properties.setProperty(DOCDUE_RECIPIENT_CLEAN_, '1');
    } catch (_) {}
  }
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

function sheetValue_(value, forceText) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || !value) return value;
  // Prefix text columns and formula-like strings so Sheets never coerces values like "00123", "1/2026", or "TRUE".
  return forceText || /^[\s'=+\-@]/.test(value) ? "'" + value : value;
}

function payloadPartsSheet_(book) {
  var sheet = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  if (!sheet) sheet = book.insertSheet(DOCDUE_PARTS_SHEET_);
  if (!sheetLastRow_(sheet, DOCDUE_PARTS_SHEET_)) {
    sheet.getRange(1, 1, 1, DOCDUE_PARTS_HEADER_.length).setValues([DOCDUE_PARTS_HEADER_]);
    if (typeof sheet.setFrozenRows === 'function') sheet.setFrozenRows(1);
    updateSheetStats_(DOCDUE_PARTS_SHEET_, { lastRow: 1 });
    SpreadsheetApp.flush();
  }
  if (sheet.getLastColumn() !== DOCDUE_PARTS_HEADER_.length ||
      JSON.stringify(sheet.getRange(1, 1, 1, DOCDUE_PARTS_HEADER_.length).getValues()[0]) !== JSON.stringify(DOCDUE_PARTS_HEADER_)) {
    fail_('SCHEMA_INVALID', 'กรุณาให้เจ้าของชีตตรวจแท็บ DocumentPayloadParts');
  }
  var cache = activeCache_(book);
  if (cache) {
    cache.sheets.set(DOCDUE_PARTS_SHEET_, sheet);
    cache.validated.add(DOCDUE_PARTS_SHEET_);
    cache.partsSheetValidated = true;
  }
  return sheet;
}

function payloadPartsSheetForRead_(book) {
  var cache = activeCache_(book);
  if (cache && cache.partsSheetValidated) {
    var cachedSheet = cache.sheets.get(DOCDUE_PARTS_SHEET_);
    if (cachedSheet) return cachedSheet;
  }
  if (cache && cache.sheets.has(DOCDUE_PARTS_SHEET_)) {
    var existing = cache.sheets.get(DOCDUE_PARTS_SHEET_);
    validatePayloadPartsSheetHeader_(existing, cache);
    return existing;
  }
  var sheet = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  if (!sheet) invalidPayloadParts_();
  if (cache) cache.sheets.set(DOCDUE_PARTS_SHEET_, sheet);
  validatePayloadPartsSheetHeader_(sheet, cache);
  return sheet;
}

function validatePayloadPartsSheetHeader_(sheet, cache) {
  if (cache && cache.partsSheetValidated) return;
  if (sheet.getLastColumn() !== DOCDUE_PARTS_HEADER_.length ||
      JSON.stringify(sheet.getRange(1, 1, 1, DOCDUE_PARTS_HEADER_.length).getValues()[0]) !== JSON.stringify(DOCDUE_PARTS_HEADER_)) {
    fail_('SCHEMA_INVALID', 'กรุณาให้เจ้าของชีตตรวจแท็บ DocumentPayloadParts');
  }
  if (cache) cache.partsSheetValidated = true;
}

function payloadPartsIndex_(book) {
  var cache = activeCache_(book);
  if (cache && cache.parts) return cache.parts;
  var sheet = payloadPartsSheet_(book);
  var last = sheetLastRow_(sheet, DOCDUE_PARTS_SHEET_);
  if (last > DOCDUE_ROW_LIMIT_ + 1 && !(cache && cache.allowOverLimit)) fail_('DATA_LIMIT', 'ชีต DocumentPayloadParts เต็ม');
  var groups = new Map();
  var data = new Map();
  if (last > 1) sheet.getRange(2, 1, last - 1, DOCDUE_PARTS_HEADER_.length).getValues().forEach(function (row, offset) {
    if (!row[0] && row[1] === '') return;
    var parts = groups.get(row[0]) || new Map();
    if (!Number.isSafeInteger(row[1]) || row[1] < 0 || parts.has(row[1])) invalidPayloadParts_();
    parts.set(row[1], offset + 2);
    groups.set(row[0], parts);
    var chunks = data.get(row[0]) || [];
    chunks[row[1]] = row[2];
    data.set(row[0], chunks);
  });
  var index = { sheet: sheet, groups: groups, data: data };
  if (cache) cache.parts = index;
  return index;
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
  var end = sheetLastRow_(index.sheet, DOCDUE_PARTS_SHEET_) + missing;
  if (end > DOCDUE_ROW_LIMIT_ + 1) fail_('DATA_LIMIT', 'ชีต DocumentPayloadParts เต็ม');
  var grid = sheetMaxRows_(index.sheet, DOCDUE_PARTS_SHEET_);
  if (end > grid) {
    index.sheet.insertRowsAfter(grid, end - grid);
    updateSheetStats_(DOCDUE_PARTS_SHEET_, { maxRows: end });
  }
}

function preflightDocumentParts_(book, audit, documents) {
  var specs = DOCDUE_PART_FIELDS_.AuditLog.map(function (field) { return payloadPartsSpec_('AuditLog', field, audit); });
  documents.forEach(function (doc) { specs.push(payloadPartsSpec_('Documents', 'recipientIds', doc)); });
  specs = specs.filter(Boolean);
  if (specs.length) reservePayloadRows_(payloadPartsIndex_(book), specs);
}

// The index reads all three payload columns together, so logical order comes
// from partIndex even when an interrupted batch resumed at the sheet end.
function readPayloadChunks_(index, key, count) {
  var rows = index.groups.get(key);
  var values = index.data.get(key);
  if (!rows || rows.size < count || !values) invalidPayloadParts_();
  var chunks = [];
  for (var i = 0; i < count; i++) {
    if (!rows.has(i)) invalidPayloadParts_();
    var chunk = values[i];
    if (typeof chunk !== 'string' || !chunk.startsWith('~')) invalidPayloadParts_();
    chunks.push(chunk.slice(1));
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
  if (rows.size && !unpublishedJournal) {
    if (rows.size < spec.chunks.length || digestText_(readPayloadChunks_(index, spec.key, spec.chunks.length)) !== spec.hash) invalidPayloadParts_();
  } else {
    var updates = [];
    var append = [];
    spec.chunks.forEach(function (chunk, i) {
      if (rows.has(i)) updates.push({ row: rows.get(i), index: i, chunk: chunk });
      else append.push([spec.key, i, chunk]);
    });
    updates.sort(function (a, b) { return a.row - b.row; });
    var run = [];
    function writeRun() {
      if (!run.length) return;
      index.sheet.getRange(run[0].row, 1, run.length, DOCDUE_PARTS_HEADER_.length).setValues(run.map(function (entry) {
        return [spec.key, entry.index, entry.chunk];
      }));
      run = [];
    }
    updates.forEach(function (entry) {
      if (run.length && entry.row !== run[run.length - 1].row + 1) writeRun();
      run.push(entry);
    });
    writeRun();
    var values = index.data.get(spec.key) || [];
    var parts = index.groups.get(spec.key) || new Map();
    updates.forEach(function (entry) { values[entry.index] = entry.chunk; });
    if (append.length) {
      var startRow = sheetLastRow_(index.sheet, DOCDUE_PARTS_SHEET_) + 1;
      index.sheet.getRange(startRow, 1, append.length, DOCDUE_PARTS_HEADER_.length).setValues(append);
      append.forEach(function (row, offset) {
        values[row[1]] = row[2];
        if (!parts.has(row[1])) parts.set(row[1], startRow + offset);
      });
      updateSheetStats_(DOCDUE_PARTS_SHEET_, { lastRow: startRow + append.length - 1 });
      recordAuxStorageCounts_(PropertiesService.getScriptProperties(), { DocumentPayloadParts: Math.max(0, startRow + append.length - 2) });
      invalidateStorageHealthForTable_(typeof index.sheet.getParent === 'function' ? index.sheet.getParent() : null, DOCDUE_PARTS_SHEET_);
    }
    index.data.set(spec.key, values);
    index.groups.set(spec.key, parts);
    SpreadsheetApp.flush();
  }
  return 'docdue-parts:v1:' + spec.chunks.length + ':' + spec.hash + ':' + spec.key;
}

function writeObject_(sheet, index, table, object) {
  var book = typeof sheet.getParent === 'function' ? sheet.getParent() : null;
  var encoded = {};
  var specs = [];
  (DOCDUE_PART_FIELDS_[table] || []).forEach(function (field) {
    var spec = payloadPartsSpec_(table, field, object);
    if (spec) { spec.field = field; specs.push(spec); }
  });
  if (specs.length) {
    var parts = payloadPartsIndex_(book);
    reservePayloadRows_(parts, specs);
    specs.forEach(function (spec) {
      encoded[spec.field] = storePayloadParts_(parts, spec, spec.key.startsWith('a-') && index > sheetLastRow_(sheet, table));
    });
    invalidateCache_(book, DOCDUE_PARTS_SHEET_, true);
  }
  var typed = DOCDUE_TYPED_COLUMNS_[table] || {};
  var values = DOCDUE_SCHEMA_[table].map(function (key) { return sheetValue_(encoded[key] || object[key], !typed[key]); });
  if (index > sheetMaxRows_(sheet, table)) {
    var previousMax = sheetMaxRows_(sheet, table);
    sheet.insertRowsAfter(previousMax, index - previousMax);
    updateSheetStats_(table, { maxRows: index });
  }
  var priorLastRow = sheetLastRow_(sheet, table);
  sheet.getRange(index, 1, 1, values.length).setValues([values]);
  updateSheetStats_(table, { lastRow: Math.max(priorLastRow, index) });
  if (book) {
    cacheRowWrite_(book, table, index, object);
    invalidateStorageHealthForTable_(book, table);
  }
}

function cacheRowWrite_(book, table, index, object) {
  var cache = activeCache_(book);
  if (!cache) return;
  cache.rawRows.delete(table);
  if (!object || object.id === undefined || object.id === null || object.id === '') return;
  var rows = cache.tables.get(table);
  if (!rows) return;
  var ids = cache.rowIds.get(table);
  if (!ids) {
    ids = new Map();
    cache.rowIds.set(table, ids);
  }
  ids.set(object.id, index);
  if (table === 'NotificationJobs') invalidateNotificationHealth_(book);
  var positions = cache.rowPositions.get(table);
  if (!positions) {
    positions = new Map();
    cache.rowPositions.set(table, positions);
  }
  var position = positions.has(object.id) ? positions.get(object.id) : -1;
  var copy = Object.assign({}, object);
  if (position >= 0 && position < rows.length && rows[position] && rows[position].id === object.id) {
    rows[position] = copy;
  } else {
    rows.push(copy);
    positions.set(object.id, rows.length - 1);
  }
}

function restoreVerifiedRow_(book, table, rowIndex, stored, cachedRows, cachedIds) {
  var cache = activeCache_(book);
  if (!cache || !cachedRows || !cachedIds) return;
  var nextRows = cachedRows.slice();
  var found = -1;
  for (var i = 0; i < nextRows.length; i++) {
    if (nextRows[i].id === stored.id) { found = i; break; }
  }
  if (found >= 0) nextRows[found] = Object.assign({}, stored);
  else nextRows.push(Object.assign({}, stored));
  var nextIds = new Map(cachedIds);
  nextIds.set(stored.id, rowIndex);
  cache.tables.set(table, nextRows);
  cache.rowIds.set(table, nextIds);
  var positions = cache.rowPositions.get(table);
  if (!positions) {
    positions = new Map();
    cache.rowPositions.set(table, positions);
  }
  positions.set(stored.id, found >= 0 ? found : nextRows.length - 1);
}

function physicalRow_(sheet, id, table) {
  var book = typeof sheet.getParent === 'function' ? sheet.getParent() : null;
  var cache = book && table ? activeCache_(book) : null;
  if (cache && cache.rowIds.has(table)) {
    var hit = cache.rowIds.get(table).get(id);
    if (hit === -1) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำ');
    return hit || null;
  }
  if (sheetLastRow_(sheet, table) < 2) return null;
  return locateRowIndex_(book, sheet, table, id);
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
      keys.add(row.seriesId || row.id);
    });
  });
  return keys;
}

function documentRecoveryBlocked_(row, conflicts) {
  return conflicts.has(row.id) || conflicts.has(row.seriesId || row.id);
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
      if (audit.action.indexOf('conflict:') === 0) {
        try {
          auth.properties.setProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_, '1');
          auth.properties.deleteProperty(DOCDUE_RECOVERY_CLEAN_);
        } catch (_) {}
      }
      assertRecoveryRequestAvailable_(audit);
      if (audit.action.indexOf('pending:') === 0) fail_('DATA_LIMIT', 'ยังไม่มีพื้นที่สำหรับกู้คืนเอกสาร');
      var remainingConflicts = audits.some(function (row) { return row.action.indexOf('conflict:') === 0; });
      try {
        if (remainingConflicts) auth.properties.setProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_, '1');
        else {
          auth.properties.deleteProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_);
          auth.properties.setProperty(DOCDUE_RECOVERY_CLEAN_, '1');
        }
        auth.properties.deleteProperty(DOCDUE_RECOVERY_PENDING_MARKER_);
      } catch (_) {}
      auth.properties.deleteProperty('DOCDUE_DOCUMENT_RECOVERY_REQUEST_ID');
      return { requestId: requestId, action: audit.action };
    });
  });
}

function setPendingWriteMarker_(properties, requestId, action) {
  try {
    properties.setProperty(DOCDUE_RECOVERY_PENDING_MARKER_, JSON.stringify({ requestId: requestId, action: action, at: new Date().toISOString() }));
    properties.deleteProperty(DOCDUE_RECOVERY_CLEAN_);
  } catch (_) {
    try { properties.deleteProperty(DOCDUE_RECOVERY_CLEAN_); } catch (_) {}
  }
}

function clearPendingWriteMarker_(properties) {
  try { properties.deleteProperty(DOCDUE_RECOVERY_PENDING_MARKER_); } catch (_) {}
}

function setConflictMarker_(properties) {
  try {
    properties.setProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_, '1');
    properties.deleteProperty(DOCDUE_RECOVERY_CLEAN_);
  } catch (_) {}
}

function finishWriteRecoveryMarkers_(properties, audit) {
  try {
    if (audit && String(audit.action || '').indexOf('conflict:') === 0) {
      properties.setProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_, '1');
      properties.deleteProperty(DOCDUE_RECOVERY_CLEAN_);
    } else if (!properties.getProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_)) {
      properties.setProperty(DOCDUE_RECOVERY_CLEAN_, '1');
    }
    properties.deleteProperty(DOCDUE_RECOVERY_PENDING_MARKER_);
  } catch (_) {}
}

function recoverWrites_(book, properties) {
  var pendingMarker = properties ? properties.getProperty(DOCDUE_RECOVERY_PENDING_MARKER_) : null;
  var conflictMarker = properties ? properties.getProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_) : null;
  var cleanBaseline = properties ? properties.getProperty(DOCDUE_RECOVERY_CLEAN_) : null;
  if (!pendingMarker && !conflictMarker && cleanBaseline === '1') return new Set();
  var audits = readTable_(book, 'AuditLog');
  var pending = audits.filter(function (row) { return /^pending:(create|update|close|renew)$/.test(row.action); });
  pending.forEach(function (audit) { recoverDocumentAudit_(book, audit); });
  var conflicts = documentConflicts_(audits);
  var remainingPending = audits.some(function (row) { return /^pending:(create|update|close|renew)$/.test(row.action); });
  if (properties) {
    try {
      if (remainingPending) {
        properties.setProperty(DOCDUE_RECOVERY_PENDING_MARKER_, pendingMarker || 'pending');
        properties.deleteProperty(DOCDUE_RECOVERY_CLEAN_);
      } else {
        properties.deleteProperty(DOCDUE_RECOVERY_PENDING_MARKER_);
        if (conflicts.size) {
          properties.setProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_, '1');
          properties.deleteProperty(DOCDUE_RECOVERY_CLEAN_);
        } else {
          properties.deleteProperty(DOCDUE_RECOVERY_CONFLICT_MARKER_);
          properties.setProperty(DOCDUE_RECOVERY_CLEAN_, '1');
        }
      }
    } catch (_) {}
  }
  return conflicts;
}

function recoverDocumentAudit_(book, audit, auditRowIndex) {
  try {
    if (audit.action === 'pending:renew') recoverRenewal_(book, audit, auditRowIndex);
    else recoverSingleDocument_(book, audit, auditRowIndex);
  } catch (error) {
    if (error.safeCode !== 'DOCUMENT_RECOVERY_CONFLICT') throw error;
    audit.action = audit.action.replace('pending:', 'conflict:');
    var sheet = checkedTableSheet_(book, 'AuditLog');
    writeObject_(sheet, auditRowIndex || physicalRow_(sheet, audit.id, 'AuditLog'), 'AuditLog', audit);
    SpreadsheetApp.flush();
  }
}

function recoverSingleDocument_(book, audit, auditRowIndex) {
  var auditSheet = checkedTableSheet_(book, 'AuditLog');
  var docSheet = checkedTableSheet_(book, 'Documents');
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
    if (audit.action === 'pending:create' && !canAppendRow_(docSheet, 'Documents')) return;
    var cache = activeCache_(book);
    var cachedRows = cache && cache.tables.get('Documents');
    var cachedIds = cache && cache.rowIds.get('Documents');
    var index = physicalRow_(docSheet, after.id, 'Documents') || sheetLastRow_(docSheet, 'Documents') + 1;
    writeObject_(docSheet, index, 'Documents', after);
    SpreadsheetApp.flush();
    // Verify single-row readback before marking the journal committed.
    var stored = readSingleRow_(book, 'Documents', index);
    if (!stored || stored.id !== after.id || JSON.stringify(rowImage_(stored)) !== JSON.stringify(after)) fail_('WRITE_FAILED', 'ยังยืนยันข้อมูลที่บันทึกไม่ได้ กรุณาลองคำขอเดิมอีกครั้ง');
    restoreVerifiedRow_(book, 'Documents', index, stored, cachedRows, cachedIds);
  }
  if (before) cancelChangedDocumentJobs_(book, before, after);
  audit.action = audit.action.slice('pending:'.length);
  writeObject_(auditSheet, auditRowIndex || physicalRow_(auditSheet, audit.id, 'AuditLog'), 'AuditLog', audit);
  SpreadsheetApp.flush();
}

function tableColumns_(name) {
  return name === DOCDUE_PARTS_SHEET_ ? DOCDUE_PARTS_HEADER_ : DOCDUE_SCHEMA_[name];
}

function rowHasContent_(values) {
  if (!values) return false;
  for (var i = 0; i < values.length; i++) {
    if (values[i] !== '' && values[i] !== undefined && values[i] !== null) return true;
  }
  return false;
}

function tableRowFromValues_(name, values) {
  var columns = tableColumns_(name);
  var row = {};
  columns.forEach(function (column, index) { row[column] = values[index]; });
  return row;
}

function updateSheetStats_(name, updates) {
  var cache = DOCDUE_ACTIVE_CACHE_;
  if (!cache || !name) return;
  var stats = cache.sheetStats.get(name) || {};
  Object.keys(updates).forEach(function (key) {
    if (Number.isSafeInteger(updates[key]) && updates[key] >= 0) stats[key] = updates[key];
  });
  cache.sheetStats.set(name, stats);
}

function sheetLastRow_(sheet, name) {
  var cache = DOCDUE_ACTIVE_CACHE_;
  if (cache && name) {
    var stats = cache.sheetStats.get(name);
    if (stats && Number.isSafeInteger(stats.lastRow)) return stats.lastRow;
  }
  var value = sheet.getLastRow();
  if (cache && name) {
    var next = cache.sheetStats.get(name) || {};
    next.lastRow = value;
    cache.sheetStats.set(name, next);
  }
  return value;
}

function sheetMaxRows_(sheet, name) {
  var cache = DOCDUE_ACTIVE_CACHE_;
  if (cache && name) {
    var stats = cache.sheetStats.get(name);
    if (stats && Number.isSafeInteger(stats.maxRows)) return stats.maxRows;
  }
  var value = sheet.getMaxRows();
  if (cache && name) {
    var next = cache.sheetStats.get(name) || {};
    next.maxRows = value;
    cache.sheetStats.set(name, next);
  }
  return value;
}

function bookSheetForRead_(book, name) {
  var cache = activeCache_(book);
  if (cache && cache.sheets.has(name)) return cache.sheets.get(name);
  var sheet = book.getSheetByName(name);
  if (!sheet) fail_('SCHEMA_INVALID', 'ฐานข้อมูลขาดแท็บ ' + name);
  if (cache) cache.sheets.set(name, sheet);
  return sheet;
}

function headerMatchesTable_(name, header) {
  var columns = tableColumns_(name);
  if (!header || header.length !== columns.length) return false;
  for (var i = 0; i < columns.length; i++) {
    if (header[i] !== columns[i]) return false;
  }
  return true;
}

function validateTableHeaderLight_(sheet, name) {
  var columns = tableColumns_(name);
  var width = typeof sheet.getLastColumn === 'function' ? sheet.getLastColumn() : columns.length;
  var header = sheet.getRange(1, 1, 1, columns.length).getValues()[0] || [];
  if (width !== columns.length || !headerMatchesTable_(name, header)) {
    fail_('SCHEMA_INVALID', 'หัวตารางของแท็บ ' + name + ' ไม่ตรงกับระบบ');
  }
}

function loadSheetRaw_(book, name) {
  var cache = activeCache_(book);
  if (cache && cache.rawRows.has(name)) return cache.rawRows.get(name);
  var sheet = bookSheetForRead_(book, name);
  var columns = tableColumns_(name);
  var dataRows;
  if (typeof sheet.getDataRange === 'function') {
    var values = sheet.getDataRange().getValues() || [];
    if (!values.length) {
      validateTableHeaderLight_(sheet, name);
      dataRows = [];
    } else {
      if (!headerMatchesTable_(name, values[0])) fail_('SCHEMA_INVALID', 'หัวตารางของแท็บ ' + name + ' ไม่ตรงกับระบบ');
      dataRows = values.slice(1).map(function (row) {
        return row && row.length >= columns.length ? row : Array.from({ length: columns.length }, function (_, i) { return row && row[i] !== undefined ? row[i] : ''; });
      });
    }
  } else {
    validateTableHeaderLight_(sheet, name);
    var last = sheet.getLastRow();
    dataRows = last > 1 ? sheet.getRange(2, 1, last - 1, columns.length).getValues() : [];
  }
  var lastContent = 1;
  dataRows.forEach(function (row, offset) {
    if (rowHasContent_(row)) lastContent = offset + 2;
  });
  if (cache) {
    cache.rawRows.set(name, dataRows);
    cache.validated.add(name);
    updateSheetStats_(name, { lastRow: lastContent });
  }
  return dataRows;
}

function targetedTableSheet_(book, name) {
  var cache = activeCache_(book);
  var sheet = bookSheetForRead_(book, name);
  if (!cache) {
    validateTableHeaderLight_(sheet, name);
    return sheet;
  }
  if (!cache.validated.has(name)) {
    validateTableHeaderLight_(sheet, name);
    cache.validated.add(name);
  }
  return sheet;
}

function checkedTableSheet_(book, name) {
  var cache = activeCache_(book);
  var sheet = bookSheetForRead_(book, name);
  if (cache && cache.validated.has(name)) return sheet;
  loadSheetRaw_(book, name);
  return sheet;
}

function readSingleRowRaw_(book, name, index) {
  var sheet = targetedTableSheet_(book, name);
  var columns = tableColumns_(name);
  if (!Number.isSafeInteger(index) || index < 2) return null;
  if (index > sheetLastRow_(sheet, name)) return null;
  var values = sheet.getRange(index, 1, 1, columns.length).getValues()[0] || [];
  if (!rowHasContent_(values)) return null;
  return tableRowFromValues_(name, values);
}

function readSingleRow_(book, name, index) {
  var row = readSingleRowRaw_(book, name, index);
  if (!row) return null;
  resolveRowPayloadFields_(book, name, [row]);
  return row;
}

function readTableRaw_(book, name) {
  var cache = activeCache_(book);
  var rawArrays = loadSheetRaw_(book, name);
  var lastContent = 1;
  var rows = [];
  rawArrays.forEach(function (values, offset) {
    if (!rowHasContent_(values)) return;
    lastContent = offset + 2;
    rows.push(tableRowFromValues_(name, values));
  });
  if (lastContent > DOCDUE_ROW_LIMIT_ + 1 && !(cache && cache.allowOverLimit)) fail_('DATA_LIMIT', 'แท็บ ' + name + ' มีข้อมูลเกินขอบเขตรุ่นนี้ กรุณาให้ผู้ดูแลตรวจสอบ');
  return rows;
}

function readTable_(book, name) {
  var cache = activeCache_(book);
  if (cache && cache.tables.has(name)) {
    return cache.tables.get(name).map(function (row) { return Object.assign({}, row); });
  }
  var rawArrays = loadSheetRaw_(book, name);
  var idMap = new Map();
  var positions = new Map();
  var rows = [];
  var lastContent = 1;
  rawArrays.forEach(function (values, offset) {
    if (!rowHasContent_(values)) return;
    lastContent = offset + 2;
    var row = tableRowFromValues_(name, values);
    if (row.id !== undefined && row.id !== '') {
      idMap.set(row.id, idMap.has(row.id) ? -1 : offset + 2);
      positions.set(row.id, rows.length);
    }
    rows.push(row);
  });
  if (lastContent > DOCDUE_ROW_LIMIT_ + 1 && !(cache && cache.allowOverLimit)) fail_('DATA_LIMIT', 'แท็บ ' + name + ' มีข้อมูลเกินขอบเขตรุ่นนี้ กรุณาให้ผู้ดูแลตรวจสอบ');
  resolveRowPayloadFields_(book, name, rows);
  if (cache) {
    cache.tables.set(name, rows);
    cache.rowIds.set(name, idMap);
    cache.rowPositions.set(name, positions);
    return rows.map(function (row) { return Object.assign({}, row); });
  }
  return rows;
}

function parsePayloadMarker_(marker) {
  var match = /^docdue-parts:v1:([1-9]\d*):([a-f0-9]{64}):([\w-]+)$/.exec(marker);
  if (!match || Number(match[1]) > DOCDUE_ROW_LIMIT_) invalidPayloadParts_();
  return { count: Number(match[1]), hash: match[2], key: match[3] };
}

function ensurePayloadPartsGroups_(book, keys) {
  var cache = activeCache_(book);
  var result = new Map();
  var missing = [];
  keys.forEach(function (key) {
    if (cache && cache.partsGroups.has(key)) result.set(key, cache.partsGroups.get(key));
    else missing.push(key);
  });
  if (!missing.length) return result;
  var sheet = payloadPartsSheetForRead_(book);
  var last = sheetLastRow_(sheet, DOCDUE_PARTS_SHEET_);
  var wanted = new Set(missing);
  var rowNumbers = new Map();
  missing.forEach(function (key) { rowNumbers.set(key, []); });
  if (last > 1) {
    if (wanted.size === 1 && typeof sheet.getRange(2, 1, last - 1, 1).createTextFinder === 'function') {
      var only = missing[0];
      var finder = sheet.getRange(2, 1, last - 1, 1).createTextFinder(only).matchEntireCell(true).matchCase(true);
      var seen = new Set();
      var hit;
      while ((hit = finder.findNext())) {
        var rowNumber = hit.getRow();
        if (seen.has(rowNumber)) break;
        seen.add(rowNumber);
        rowNumbers.get(only).push(rowNumber);
      }
    } else {
      var keyValues = sheet.getRange(2, 1, last - 1, 1).getValues();
      keyValues.forEach(function (row, offset) {
        if (wanted.has(row[0])) rowNumbers.get(row[0]).push(offset + 2);
      });
    }
  }
  missing.forEach(function (key) {
    var parts = new Map();
    var chunks = [];
    rowNumbers.get(key).forEach(function (rowNumber) {
      var values = sheet.getRange(rowNumber, 1, 1, DOCDUE_PARTS_HEADER_.length).getValues()[0] || [];
      if (values[0] !== key) return;
      if (!Number.isSafeInteger(values[1]) || values[1] < 0 || parts.has(values[1])) invalidPayloadParts_();
      parts.set(values[1], rowNumber);
      chunks[values[1]] = values[2];
    });
    var index = { sheet: sheet, groups: new Map([[key, parts]]), data: new Map([[key, chunks]]) };
    if (cache) cache.partsGroups.set(key, index);
    result.set(key, index);
  });
  return result;
}

function resolveRowPayloadFields_(book, name, rows) {
  var fields = DOCDUE_PART_FIELDS_[name];
  if (!fields || !fields.length) return;
  var cache = activeCache_(book);
  if (cache && cache.parts) {
    rows.forEach(function (row) {
      fields.forEach(function (field) {
        if (typeof row[field] === 'string' && row[field].startsWith('docdue-parts:')) {
          row[field] = decodePayload_(cache.parts, row[field], field, row);
        }
      });
    });
    return;
  }
  var keys = new Set();
  rows.forEach(function (row) {
    fields.forEach(function (field) {
      var marker = row[field];
      if (typeof marker !== 'string' || !marker.startsWith('docdue-parts:')) return;
      var parsed = parsePayloadMarker_(marker);
      if (parsed.key !== 'a-' + row.id + '-' + field && parsed.key !== 'h-' + parsed.hash) invalidPayloadParts_();
      keys.add(parsed.key);
    });
  });
  if (!keys.size) return;
  var groups = ensurePayloadPartsGroups_(book, Array.from(keys));
  rows.forEach(function (row) {
    fields.forEach(function (field) {
      var marker = row[field];
      if (typeof marker !== 'string' || !marker.startsWith('docdue-parts:')) return;
      var parsed = parsePayloadMarker_(marker);
      var index = groups.get(parsed.key);
      row[field] = decodePayload_(index, marker, field, row);
    });
  });
}

function locateRowIndex_(book, sheet, table, id) {
  var cache = activeCache_(book);
  if (cache && cache.rowIds.has(table)) {
    var hit = cache.rowIds.get(table).get(id);
    if (hit === -1) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำ');
    return hit || null;
  }
  var last = sheetLastRow_(sheet, table);
  if (last < 2) return null;
  var range = sheet.getRange(2, 1, last - 1, 1);
  if (typeof range.createTextFinder === 'function') {
    var finder = range.createTextFinder(id).matchEntireCell(true).matchCase(true);
    var found = null;
    var seen = new Set();
    var hit;
    while ((hit = finder.findNext())) {
      var hitRow = hit.getRow();
      if (seen.has(hitRow)) break;
      seen.add(hitRow);
      var matchedId = typeof hit.getValue === 'function' ? hit.getValue() : (sheet.getRange(hitRow, 1, 1, 1).getValues()[0] || [])[0];
      if (matchedId !== id) continue;
      if (found !== null) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำ');
      found = hitRow;
    }
    return found;
  }
  var ids = range.getValues();
  var matches = [];
  ids.forEach(function (row, offset) { if (row[0] === id) matches.push(offset + 2); });
  if (matches.length > 1) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำ');
  return matches.length ? matches[0] : null;
}

function lookupRowRawById_(book, table, id) {
  var cache = activeCache_(book);
  if (cache && cache.tables.has(table)) {
    if (cache.rowIds.has(table)) {
      var indexed = cache.rowIds.get(table).get(id);
      if (indexed === -1) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำ');
      if (!indexed) return null;
    }
    var cached = cache.tables.get(table).find(function (row) { return row.id === id; });
    return cached ? Object.assign({}, cached) : null;
  }
  if (cache && cache.rawRows.has(table)) {
    var rawArrays = cache.rawRows.get(table);
    var found = null;
    rawArrays.forEach(function (values, offset) {
      if (!rowHasContent_(values) || values[0] !== id) return;
      if (found !== null) fail_('DATA_INVALID', 'พบรหัสข้อมูลซ้ำ');
      found = offset + 2;
    });
    if (found === null) return null;
    var rawRow = readSingleRowRaw_(book, table, found);
    return rawRow;
  }
  var sheet = targetedTableSheet_(book, table);
  var index = locateRowIndex_(book, sheet, table, id);
  if (!index) return null;
  var located = readSingleRowRaw_(book, table, index);
  return located && located.id === id ? located : null;
}

function rowsByColumnValues_(book, table, columnName, valueSet) {
  var cache = activeCache_(book);
  var columns = tableColumns_(table);
  var columnIndex = columns.indexOf(columnName);
  if (columnIndex < 0) fail_('DATA_INVALID', 'ไม่พบคอลัมน์ ' + columnName);
  if (cache && cache.tables.has(table)) {
    return cache.tables.get(table).filter(function (row) {
      return valueSet.has(row[columnName]);
    }).map(function (row) { return Object.assign({}, row); });
  }
  if (cache && cache.rawRows.has(table)) {
    var result = [];
    cache.rawRows.get(table).forEach(function (values) {
      if (rowHasContent_(values) && valueSet.has(values[columnIndex])) {
        result.push(tableRowFromValues_(table, values));
      }
    });
    return result;
  }
  var sheet = targetedTableSheet_(book, table);
  var last = sheetLastRow_(sheet, table);
  if (last < 2) return [];
  var range = sheet.getRange(2, columnIndex + 1, last - 1, 1);
  var rowNumbers = [];
  var only = valueSet.size === 1 ? valueSet.values().next().value : undefined;
  if (valueSet.size === 1 && only !== undefined && only !== null && typeof range.createTextFinder === 'function') {
    var finder = range.createTextFinder(String(only)).matchEntireCell(true).matchCase(true);
    var seen = new Set();
    var hit;
    while ((hit = finder.findNext())) {
      var rowNumber = hit.getRow();
      if (seen.has(rowNumber)) break;
      seen.add(rowNumber);
      rowNumbers.push(rowNumber);
    }
  } else {
    var values = range.getValues();
    values.forEach(function (row, offset) {
      if (valueSet.has(row[0])) rowNumbers.push(offset + 2);
    });
  }
  rowNumbers.sort(function (a, b) { return a - b; });
  var rows = [];
  rowNumbers.forEach(function (rowNumber) {
    var raw = readSingleRowRaw_(book, table, rowNumber);
    if (raw && valueSet.has(raw[columnName])) rows.push(raw);
  });
  return rows;
}

function readDocumentAttachmentForId_(book, id) {
  var sheet = targetedTableSheet_(book, 'Documents');
  var index = locateRowIndex_(book, sheet, 'Documents', id);
  if (!index) return null;
  var row = readSingleRowRaw_(book, 'Documents', index);
  if (!row || row.id !== id) return null;
  return storedAttachment_(row);
}

function text_(value, allowBlank) {
  if (typeof value !== 'string' || (allowBlank !== true && !value.trim())) fail_('DATA_INVALID', 'พบข้อมูลบังคับที่ว่างหรือชนิดข้อมูลไม่ถูกต้อง');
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

function canAppendRow_(sheet, name) {
  return sheetLastRow_(sheet, name) <= DOCDUE_ROW_LIMIT_;
}

function documentCapacityError_(table, pending) {
  var error = { code: 'DATA_LIMIT', table: table, message: 'ชีต ' + table + ' เต็ม กรุณาติดต่อผู้ดูแล' };
  if (pending) error.pending = true;
  return { ok: false, error: error };
}

function renewalCapacity_(book) {
  var capacity = {};
  ['Documents', 'AuditLog'].forEach(function (name) {
    capacity[name] = { used: sheetLastRow_(checkedTableSheet_(book, name), name) - 1, limit: DOCDUE_ROW_LIMIT_ };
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

function archiveCellKey_(value) {
  if (value instanceof Date) return value.toISOString();
  if (value === null || value === undefined) return '';
  return String(value);
}

function archiveRowKey_(table, row) {
  if (table === 'NotificationAttempts') {
    return [row[0], row[4], row[1]].map(archiveCellKey_).join('|');
  }
  if (table === DOCDUE_PARTS_SHEET_) {
    return [row[0], row[1]].map(archiveCellKey_).join('|');
  }
  return archiveCellKey_(row[0]);
}

function archiveCandidateTimestamp_(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value !== 'string') return null;
  var trimmed = value.trim();
  if (!trimmed) return null;
  var normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed + 'T00:00:00Z' : trimmed;
  var parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function extractPayloadKeyFromCell_(value) {
  if (typeof value !== 'string') return '';
  var match = /^docdue-parts:v1:([1-9]\d*):([a-f0-9]{64}):([\w-]+)$/.exec(value);
  return match ? match[3] : '';
}

function formatRawRowForWrite_(table, header, row) {
  var typed = DOCDUE_TYPED_COLUMNS_[table] || (table === DOCDUE_PARTS_SHEET_ ? { partIndex: true } : {});
  return header.map(function (key, index) {
    var value = row[index];
    if (value instanceof Date) value = table === 'NotificationJobs' && key === 'dueDate' ? date_(value) : value.toISOString();
    return sheetValue_(value, !typed[key]);
  });
}

function archiveSchemaFor_(table) {
  return table === DOCDUE_PARTS_SHEET_ ? DOCDUE_PARTS_HEADER_ : DOCDUE_SCHEMA_[table];
}

function ensureArchiveBookSheets_(archiveBook) {
  var targets = ['AuditLog', 'NotificationJobs', 'NotificationAttempts', DOCDUE_PARTS_SHEET_];
  var blank = archiveBook.getSheetByName('Sheet1');
  if (!blank && typeof archiveBook.getSheets === 'function') {
    var sheets = archiveBook.getSheets();
    if (sheets.length === 1 && sheets[0].getLastRow() === 0 && targets.indexOf(sheets[0].getName()) === -1) {
      blank = sheets[0];
    }
  }
  targets.forEach(function (name, index) {
    var header = archiveSchemaFor_(name);
    var sheet = archiveBook.getSheetByName(name);
    if (!sheet) {
      if (index === 0 && blank && blank.getLastRow() === 0) {
        sheet = blank.setName(name);
      } else {
        sheet = archiveBook.insertSheet(name);
      }
    }
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, header.length).setValues([header]);
      if (typeof sheet.setFrozenRows === 'function') sheet.setFrozenRows(1);
    } else if (sheet.getLastColumn() !== header.length || JSON.stringify(sheet.getRange(1, 1, 1, header.length).getValues()[0]) !== JSON.stringify(header)) {
      fail_('ARCHIVE_SCHEMA_INVALID', 'หัวตารางของไฟล์ Archive (' + name + ') ไม่ตรงกับโครงสร้าง DocDue');
    }
  });
  SpreadsheetApp.flush();
}

function archiveBookHasCapacity_(archiveBook, neededCounts) {
  return Object.keys(neededCounts).every(function (table) {
    var need = neededCounts[table] || 0;
    if (!need) return true;
    var sheet = archiveBook.getSheetByName(table);
    var used = sheet ? Math.max(0, sheet.getLastRow() - 1) : 0;
    return used + need <= DOCDUE_ROW_LIMIT_;
  });
}

function openOrCreateArchiveBook_(properties, year, neededCounts, mainBookId, ownerEmail) {
  var mainId = String(mainBookId || properties.getProperty('SPREADSHEET_ID') || '').trim();
  var manualId = String(properties.getProperty('DOCDUE_ARCHIVE_SPREADSHEET_ID') || '').trim();
  if (manualId) {
    if (!/^[A-Za-z0-9_-]+$/.test(manualId)) fail_('ARCHIVE_CONFIG_INVALID', 'รูปแบบ DOCDUE_ARCHIVE_SPREADSHEET_ID ไม่ถูกต้อง');
    if (mainId && manualId === mainId) fail_('ARCHIVE_CONFIG_INVALID', 'DOCDUE_ARCHIVE_SPREADSHEET_ID ต้องไม่ซ้ำกับชีตหลัก');
    var manualBook = SpreadsheetApp.openById(manualId);
    if (ownerEmail && typeof manualBook.getOwner === 'function') {
      var manualOwner = manualBook.getOwner();
      var manualOwnerEmail = manualOwner ? (manualOwner.getEmail() || '').trim().toLowerCase() : '';
      if (!manualOwnerEmail || manualOwnerEmail !== ownerEmail) {
        fail_('ARCHIVE_CONFIG_INVALID', 'ไฟล์ Archive ที่กำหนดต้องเป็นของเจ้าของชีตหลัก');
      }
    }
    ensureArchiveBookSheets_(manualBook);
    if (archiveBookHasCapacity_(manualBook, neededCounts)) {
      return { book: manualBook, name: typeof manualBook.getName === 'function' ? manualBook.getName() : 'DocDue-Archive', part: 1 };
    }
  }
  var key = DOCDUE_ARCHIVE_BOOK_PREFIX_ + year;
  var stored = null;
  var raw = properties.getProperty(key);
  if (raw) {
    try { stored = JSON.parse(raw); } catch (_) { stored = null; }
  }
  var nextPart = 1;
  if (stored && typeof stored.id === 'string' && /^[A-Za-z0-9_-]+$/.test(stored.id)) {
    if (mainId && stored.id === mainId) fail_('ARCHIVE_CONFIG_INVALID', 'ไฟล์ Archive รายปีต้องไม่ซ้ำกับชีตหลัก');
    nextPart = Number.isSafeInteger(stored.part) && stored.part >= 1 ? stored.part + 1 : 2;
    var existing = null;
    try {
      existing = SpreadsheetApp.openById(stored.id);
    } catch (openError) {
      var msg = String(openError && openError.message || '');
      if (!/not found|missing|inaccessible|no item|deleted|trashed|permission/i.test(msg)) throw openError;
    }
    if (existing) {
      if (ownerEmail && typeof existing.getOwner === 'function') {
        var existingOwner = existing.getOwner();
        var existingOwnerEmail = existingOwner ? (existingOwner.getEmail() || '').trim().toLowerCase() : '';
        if (!existingOwnerEmail || existingOwnerEmail !== ownerEmail) {
          fail_('ARCHIVE_CONFIG_INVALID', 'ไฟล์ Archive รายปีต้องเป็นของเจ้าของชีตหลัก');
        }
      }
      ensureArchiveBookSheets_(existing);
      if (archiveBookHasCapacity_(existing, neededCounts)) {
        return { book: existing, name: stored.name || ('DocDue-Archive-' + year), part: stored.part || 1 };
      }
    }
  }
  var name = nextPart === 1 ? 'DocDue-Archive-' + year : 'DocDue-Archive-' + year + '-' + nextPart;
  var created = SpreadsheetApp.create(name);
  if (typeof created.setSpreadsheetTimeZone === 'function') created.setSpreadsheetTimeZone(DOCDUE_TIMEZONE_);
  ensureArchiveBookSheets_(created);
  properties.setProperty(key, JSON.stringify({ id: created.getId(), part: nextPart, name: name }));
  return { book: created, name: name, part: nextPart };
}

function appendArchiveRowsVerified_(archiveBook, table, rows) {
  if (!rows.length) return { appended: 0, skippedExisting: 0 };
  var header = archiveSchemaFor_(table);
  var sheet = archiveBook.getSheetByName(table);
  if (!sheet) fail_('ARCHIVE_SCHEMA_INVALID', 'ไม่พบแท็บ ' + table + ' ในไฟล์ Archive');
  var last = sheet.getLastRow();
  var existingKeys = new Set();
  if (last > 1) {
    sheet.getRange(2, 1, last - 1, header.length).getValues().forEach(function (existing) {
      existingKeys.add(archiveRowKey_(table, existing));
    });
  }
  var toAppend = [];
  var expectedKeys = [];
  var seenInBatch = new Set();
  var skippedExisting = 0;
  rows.forEach(function (row) {
    var key = archiveRowKey_(table, row);
    if (existingKeys.has(key) || seenInBatch.has(key)) {
      skippedExisting += 1;
      return;
    }
    seenInBatch.add(key);
    toAppend.push(row);
    expectedKeys.push(key);
  });
  if (!toAppend.length) return { appended: 0, skippedExisting: skippedExisting };
  var startRow = last + 1;
  var endRow = startRow + toAppend.length - 1;
  if (endRow > DOCDUE_ROW_LIMIT_ + 1) fail_('ARCHIVE_LIMIT', 'ไฟล์ Archive สำหรับ ' + table + ' เต็ม');
  if (endRow > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), endRow - sheet.getMaxRows());
  var encoded = toAppend.map(function (row) { return formatRawRowForWrite_(table, header, row); });
  sheet.getRange(startRow, 1, encoded.length, header.length).setValues(encoded);
  SpreadsheetApp.flush();
  var verified = sheet.getRange(startRow, 1, encoded.length, header.length).getValues();
  if (verified.length !== expectedKeys.length) fail_('ARCHIVE_VERIFY_FAILED', 'จำนวนแถวที่ยืนยันในไฟล์ Archive ไม่ตรง จึงยังไม่ลบข้อมูลจากชีตหลัก');
  for (var i = 0; i < expectedKeys.length; i++) {
    if (archiveRowKey_(table, verified[i]) !== expectedKeys[i]) {
      fail_('ARCHIVE_VERIFY_FAILED', 'ข้อมูลที่ยืนยันในไฟล์ Archive (' + table + ') ไม่ตรง จึงยังไม่ลบข้อมูลจากชีตหลัก');
    }
  }
  return { appended: toAppend.length, skippedExisting: skippedExisting };
}

function compactSheetRows_(book, sheet, table, keepRows) {
  var header = archiveSchemaFor_(table);
  var oldLast = sheet.getLastRow();
  var encoded = keepRows.map(function (row) { return formatRawRowForWrite_(table, header, row); });
  var totalRows = Math.max(encoded.length, Math.max(0, oldLast - 1));
  if (totalRows > 0) {
    while (encoded.length < totalRows) encoded.push(new Array(header.length).fill(''));
    if (totalRows + 1 > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), totalRows + 1 - sheet.getMaxRows());
    sheet.getRange(2, 1, encoded.length, header.length).setValues(encoded);
  }
  SpreadsheetApp.flush();
  invalidateCache_(book, table, table === DOCDUE_PARTS_SHEET_);
  updateSheetStats_(table, { lastRow: Math.max(1, keepRows.length + 1) });
  invalidateStorageHealthForTable_(book, table);
}

function readRawRows_(sheet, width) {
  var last = sheet ? sheet.getLastRow() : 0;
  return last > 1 ? sheet.getRange(2, 1, last - 1, width).getValues() : [];
}

function collectReferencedPayloadKeys_(book) {
  var referenced = new Set();
  var docHeader = DOCDUE_SCHEMA_.Documents;
  var docRecIdx = docHeader.indexOf('recipientIds');
  var docSheet = checkedTableSheet_(book, 'Documents');
  readRawRows_(docSheet, docHeader.length).forEach(function (row) {
    var key = extractPayloadKeyFromCell_(row[docRecIdx]);
    if (key) referenced.add(key);
  });
  var auditHeader = DOCDUE_SCHEMA_.AuditLog;
  var beforeIdx = auditHeader.indexOf('before');
  var afterIdx = auditHeader.indexOf('after');
  var auditSheet = checkedTableSheet_(book, 'AuditLog');
  readRawRows_(auditSheet, auditHeader.length).forEach(function (row) {
    var k1 = extractPayloadKeyFromCell_(row[beforeIdx]);
    var k2 = extractPayloadKeyFromCell_(row[afterIdx]);
    if (k1) referenced.add(k1);
    if (k2) referenced.add(k2);
  });
  return referenced;
}

function selectArchivableRows_(book, now, today, retentionDays, batchLimit) {
  var cutoffMs = now.getTime() - retentionDays * DOCDUE_DAY_MS_;
  var docHeader = DOCDUE_SCHEMA_.Documents;
  var docIdIdx = docHeader.indexOf('id');
  var docLifecycleIdx = docHeader.indexOf('lifecycle');
  var docRecIdx = docHeader.indexOf('recipientIds');
  var docScheduleIdx = docHeader.indexOf('scheduleRevision');
  var docSheet = checkedTableSheet_(book, 'Documents');
  var docRaw = readRawRows_(docSheet, docHeader.length);
  var activeDocSchedule = new Map();
  docRaw.forEach(function (row) {
    if (String(row[docLifecycleIdx] || '') !== 'active') return;
    activeDocSchedule.set(String(row[docIdIdx] || ''), scheduleRevision_({ scheduleRevision: row[docScheduleIdx] }));
  });

  // 1. NotificationJobs
  var jobHeader = DOCDUE_SCHEMA_.NotificationJobs;
  var jobSheet = checkedTableSheet_(book, 'NotificationJobs');
  var jobRaw = readRawRows_(jobSheet, jobHeader.length);
  var jobIdIdx = jobHeader.indexOf('id');
  var jobDocIdx = jobHeader.indexOf('documentId');
  var jobRevIdx = jobHeader.indexOf('scheduleRevision');
  var jobDueIdx = jobHeader.indexOf('dueDate');
  var jobStatusIdx = jobHeader.indexOf('status');
  var jobLastAttemptIdx = jobHeader.indexOf('lastAttemptAt');
  var jobAcceptedIdx = jobHeader.indexOf('acceptedAt');
  var jobEligible = [];
  jobRaw.forEach(function (row, index) {
    var status = String(row[jobStatusIdx] || '').trim();
    if (['accepted', 'cancelled', 'superseded'].indexOf(status) === -1) return;
    var docId = String(row[jobDocIdx] || '');
    var rawRev = row[jobRevIdx];
    var rev = rawRev === '' || rawRev === null || rawRev === undefined ? 1 : Number(rawRev);
    if (activeDocSchedule.has(docId) && activeDocSchedule.get(docId) === rev) return;
    var ts = archiveCandidateTimestamp_(row[jobAcceptedIdx]) || archiveCandidateTimestamp_(row[jobLastAttemptIdx]) || archiveCandidateTimestamp_(row[jobDueIdx]);
    if (!ts || ts.getTime() >= cutoffMs || notificationDay_(ts) === today) return;
    jobEligible.push({ index: index, time: ts.getTime(), row: row, id: String(row[jobIdIdx] || '') });
  });
  jobEligible.sort(function (a, b) { return a.time - b.time; });
  var jobSelected = jobEligible.slice(0, batchLimit);
  var jobSelectedIndices = new Set(jobSelected.map(function (item) { return item.index; }));
  var jobKeep = [];
  var remainingJobIds = new Set();
  jobRaw.forEach(function (row, index) {
    if (!jobSelectedIndices.has(index)) {
      jobKeep.push(row);
      remainingJobIds.add(String(row[jobIdIdx] || ''));
    }
  });

  // 2. NotificationAttempts (only attempts whose parent job is NOT remaining in live NotificationJobs)
  var attHeader = DOCDUE_SCHEMA_.NotificationAttempts;
  var attSheet = checkedTableSheet_(book, 'NotificationAttempts');
  var attRaw = readRawRows_(attSheet, attHeader.length);
  var attJobIdx = attHeader.indexOf('jobId');
  var attAtIdx = attHeader.indexOf('attemptAt');
  var attResIdx = attHeader.indexOf('result');
  var attCompIdx = attHeader.indexOf('completedAt');
  var attEligible = [];
  attRaw.forEach(function (row, index) {
    if (String(row[attResIdx] || '').trim() === 'sending') return;
    if (remainingJobIds.has(String(row[attJobIdx] || ''))) return;
    var ts = archiveCandidateTimestamp_(row[attCompIdx]) || archiveCandidateTimestamp_(row[attAtIdx]);
    if (!ts || ts.getTime() >= cutoffMs || notificationDay_(ts) === today) return;
    attEligible.push({ index: index, time: ts.getTime(), row: row });
  });
  attEligible.sort(function (a, b) { return a.time - b.time; });
  var attSelected = attEligible.slice(0, batchLimit);
  var attSelectedIndices = new Set(attSelected.map(function (item) { return item.index; }));
  var attKeep = attRaw.filter(function (_, index) { return !attSelectedIndices.has(index); });

  // 3. AuditLog (never touch pending:* or uncertain/queued/sending email tests)
  var auditHeader = DOCDUE_SCHEMA_.AuditLog;
  var auditSheet = checkedTableSheet_(book, 'AuditLog');
  var auditRaw = readRawRows_(auditSheet, auditHeader.length);
  var auditActionIdx = auditHeader.indexOf('action');
  var auditBeforeIdx = auditHeader.indexOf('before');
  var auditAfterIdx = auditHeader.indexOf('after');
  var auditAtIdx = auditHeader.indexOf('at');
  var auditEligible = [];
  auditRaw.forEach(function (row, index) {
    var action = String(row[auditActionIdx] || '').trim();
    if (!action || action.indexOf('pending:') === 0 || action.indexOf('conflict:') === 0) return;
    if (['email-test-queued', 'email-test-sending', 'email-test-unknown'].indexOf(action) !== -1) return;
    var ts = archiveCandidateTimestamp_(row[auditAtIdx]);
    if (!ts || ts.getTime() >= cutoffMs || notificationDay_(ts) === today) return;
    auditEligible.push({ index: index, time: ts.getTime(), row: row });
  });
  auditEligible.sort(function (a, b) { return a.time - b.time; });
  var auditSelected = auditEligible.slice(0, batchLimit);
  var auditSelectedIndices = new Set(auditSelected.map(function (item) { return item.index; }));
  var auditKeep = auditRaw.filter(function (_, index) { return !auditSelectedIndices.has(index); });

  // 4. Referenced DocumentPayloadParts for archived AuditLog rows + orphan check
  var archivedPartKeys = new Set();
  auditSelected.forEach(function (item) {
    var k1 = extractPayloadKeyFromCell_(item.row[auditBeforeIdx]);
    var k2 = extractPayloadKeyFromCell_(item.row[auditAfterIdx]);
    if (k1) archivedPartKeys.add(k1);
    if (k2) archivedPartKeys.add(k2);
  });
  var partsSheet = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  var partsToArchive = [];
  var orphanPartsCount = 0;
  var partsRaw = [];
  var livePartKeys = null;
  if (partsSheet && partsSheet.getLastRow() > 1) {
    partsSheet = payloadPartsSheet_(book);
    partsRaw = readRawRows_(partsSheet, DOCDUE_PARTS_HEADER_.length);
    var liveKeys = new Set();
    docRaw.forEach(function (row) {
      var key = extractPayloadKeyFromCell_(row[docRecIdx]);
      if (key) liveKeys.add(key);
    });
    auditKeep.forEach(function (row) {
      var k1 = extractPayloadKeyFromCell_(row[auditBeforeIdx]);
      var k2 = extractPayloadKeyFromCell_(row[auditAfterIdx]);
      if (k1) liveKeys.add(k1);
      if (k2) liveKeys.add(k2);
    });
    partsRaw.forEach(function (row) {
      var key = String(row[0] || '');
      if (!key) return;
      if (archivedPartKeys.has(key)) partsToArchive.push(row);
      if (!liveKeys.has(key)) orphanPartsCount += 1;
    });
    livePartKeys = liveKeys;
  }

  var remaining = (jobEligible.length - jobSelected.length) + (attEligible.length - attSelected.length) + (auditEligible.length - auditSelected.length);
  return {
    jobs: { sheet: jobSheet, selected: jobSelected.map(function (i) { return i.row; }), keep: jobKeep },
    attempts: { sheet: attSheet, selected: attSelected.map(function (i) { return i.row; }), keep: attKeep },
    audits: { sheet: auditSheet, selected: auditSelected.map(function (i) { return i.row; }), keep: auditKeep },
    partsToArchive: partsToArchive,
    orphanPartsCount: orphanPartsCount,
    partsRaw: partsRaw,
    livePartKeys: livePartKeys,
    totalRows: jobSelected.length + attSelected.length + auditSelected.length,
    remaining: remaining
  };
}

function pruneOrphanPayloadParts_(book, loadedRaw, referenced) {
  var sheet = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  if (!sheet || sheet.getLastRow() <= 1) return 0;
  sheet = payloadPartsSheet_(book);
  var raw = loadedRaw || readRawRows_(sheet, DOCDUE_PARTS_HEADER_.length);
  var live = referenced || collectReferencedPayloadKeys_(book);
  var keep = raw.filter(function (row) { return live.has(String(row[0] || '')); });
  var removed = raw.length - keep.length;
  if (removed > 0) compactSheetRows_(book, sheet, DOCDUE_PARTS_SHEET_, keep);
  return removed;
}

function saveArchiveResult_(properties, summary, markCheckedToday) {
  var runDay = typeof summary.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(summary.day) ? summary.day : '';
  if (!runDay && typeof summary.at === 'string' && summary.at) {
    var parsedAt = new Date(summary.at);
    if (!Number.isNaN(parsedAt.getTime())) runDay = Utilities.formatDate(parsedAt, DOCDUE_TIMEZONE_, 'yyyy-MM-dd');
  }
  properties.setProperty(DOCDUE_ARCHIVE_LAST_RESULT_, JSON.stringify({
    at: summary.at,
    day: runDay,
    archivedTotal: summary.archivedTotal,
    prunedParts: summary.prunedParts || 0,
    byTable: summary.byTable,
    archiveBookName: summary.archiveBookName || '',
    remaining: summary.remaining || 0,
    status: summary.status,
    errorCode: summary.errorCode || ''
  }));
  if (markCheckedToday && runDay) properties.setProperty(DOCDUE_ARCHIVE_LAST_CHECK_, runDay);
}

function archiveBudgetExhausted_(deadline) {
  return Boolean(deadline) && Date.now() >= deadline;
}

function runArchivePass_(auth, book, now, today, options) {
  var opts = options || {};
  var pressureThreshold = Math.floor(DOCDUE_ROW_LIMIT_ * DOCDUE_ARCHIVE_PRESSURE_RATIO_);
  var underPressure = ['NotificationJobs', 'NotificationAttempts', 'AuditLog', DOCDUE_PARTS_SHEET_].some(function (name) {
    var sheet = book.getSheetByName(name);
    return sheet && Math.max(0, sheet.getLastRow() - 1) >= pressureThreshold;
  });
  var retentionDays = Number.isSafeInteger(opts.retentionDays) && opts.retentionDays >= 0
    ? opts.retentionDays
    : (underPressure ? DOCDUE_ARCHIVE_PRESSURE_RETENTION_DAYS_ : DOCDUE_ARCHIVE_RETENTION_DAYS_);
  var batchLimit = Number.isSafeInteger(opts.batchLimit) && opts.batchLimit > 0
    ? Math.min(opts.batchLimit, DOCDUE_ARCHIVE_BATCH_LIMIT_)
    : DOCDUE_ARCHIVE_BATCH_LIMIT_;
  var selection = selectArchivableRows_(book, now, today, retentionDays, batchLimit);
  var byTable = {
    NotificationJobs: selection.jobs.selected.length,
    NotificationAttempts: selection.attempts.selected.length,
    AuditLog: selection.audits.selected.length,
    DocumentPayloadParts: selection.orphanPartsCount
  };
  if (opts.dryRun === true) {
    return { ok: true, dryRun: true, underPressure: underPressure, retentionDays: retentionDays, archivedTotal: selection.totalRows, byTable: byTable, remaining: selection.remaining };
  }
  var prev = archiveSummaryFromProperties_(auth.properties);
  var stamp = now.toISOString();
  if (selection.totalRows === 0 && selection.orphanPartsCount === 0) {
    var attSheetIdle = book.getSheetByName('NotificationAttempts');
    var partsSheetIdle = book.getSheetByName(DOCDUE_PARTS_SHEET_);
    recordAuxStorageCounts_(auth.properties, {
      NotificationAttempts: attSheetIdle ? Math.max(0, attSheetIdle.getLastRow() - 1) : 0,
      DocumentPayloadParts: partsSheetIdle ? Math.max(0, partsSheetIdle.getLastRow() - 1) : 0
    });
    var idleSummary = { at: stamp, day: today, archivedTotal: 0, byTable: byTable, archiveBookName: prev.lastArchiveName, remaining: 0, status: 'idle', errorCode: '' };
    saveArchiveResult_(auth.properties, idleSummary, true);
    return Object.assign({ ok: true, underPressure: underPressure, retentionDays: retentionDays }, idleSummary);
  }
  var archiveBookName = prev.lastArchiveName;
  if (selection.totalRows > 0) {
    var neededCounts = {
      NotificationJobs: selection.jobs.selected.length,
      NotificationAttempts: selection.attempts.selected.length,
      AuditLog: selection.audits.selected.length
    };
    neededCounts[DOCDUE_PARTS_SHEET_] = selection.partsToArchive.length;
    var mainBookId = typeof book.getId === 'function' ? book.getId() : String(auth.properties.getProperty('SPREADSHEET_ID') || '').trim();
    var target = openOrCreateArchiveBook_(auth.properties, today.slice(0, 4), neededCounts, mainBookId, auth.email);
    archiveBookName = target.name;
    // Phase 1: Copy + readback verify EVERY table into archive book before touching the main sheet.
    appendArchiveRowsVerified_(target.book, DOCDUE_PARTS_SHEET_, selection.partsToArchive);
    appendArchiveRowsVerified_(target.book, 'NotificationJobs', selection.jobs.selected);
    appendArchiveRowsVerified_(target.book, 'NotificationAttempts', selection.attempts.selected);
    appendArchiveRowsVerified_(target.book, 'AuditLog', selection.audits.selected);
    // Phase 2: Prune main sheet only after every archive write verified cleanly.
    // A nearly exhausted execution returns a deferred result instead of overrunning.
    if (archiveBudgetExhausted_(opts.deadline)) {
      var deferred = { at: stamp, day: today, archivedTotal: 0, prunedParts: 0, byTable: byTable, archiveBookName: archiveBookName, remaining: selection.remaining, status: 'deferred', errorCode: 'ARCHIVE_DEFERRED' };
      saveArchiveResult_(auth.properties, deferred, false);
      return Object.assign({ ok: true, underPressure: underPressure, retentionDays: retentionDays, deferred: true }, deferred);
    }
    if (selection.attempts.selected.length) compactSheetRows_(book, selection.attempts.sheet, 'NotificationAttempts', selection.attempts.keep);
    if (selection.jobs.selected.length && !archiveBudgetExhausted_(opts.deadline)) compactSheetRows_(book, selection.jobs.sheet, 'NotificationJobs', selection.jobs.keep);
    if (selection.audits.selected.length && !archiveBudgetExhausted_(opts.deadline)) compactSheetRows_(book, selection.audits.sheet, 'AuditLog', selection.audits.keep);
  }
  if (archiveBudgetExhausted_(opts.deadline)) {
    var deferredAfterCompact = { at: stamp, day: today, archivedTotal: 0, prunedParts: 0, byTable: byTable, archiveBookName: archiveBookName, remaining: selection.remaining, status: 'deferred', errorCode: 'ARCHIVE_DEFERRED' };
    saveArchiveResult_(auth.properties, deferredAfterCompact, false);
    return Object.assign({ ok: true, underPressure: underPressure, retentionDays: retentionDays, deferred: true }, deferredAfterCompact);
  }
  var prunedParts = pruneOrphanPayloadParts_(book, selection.partsRaw, selection.livePartKeys);
  byTable.DocumentPayloadParts = prunedParts;
  var attSheetNow = book.getSheetByName('NotificationAttempts');
  var partsSheetNow = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  recordAuxStorageCounts_(auth.properties, {
    NotificationAttempts: attSheetNow ? Math.max(0, attSheetNow.getLastRow() - 1) : 0,
    DocumentPayloadParts: partsSheetNow ? Math.max(0, partsSheetNow.getLastRow() - 1) : 0
  });
  var summary = {
    at: stamp,
    day: today,
    archivedTotal: selection.totalRows,
    prunedParts: prunedParts,
    byTable: byTable,
    archiveBookName: archiveBookName,
    remaining: selection.remaining,
    status: selection.totalRows > 0 || prunedParts > 0 ? 'archived' : 'idle',
    errorCode: ''
  };
  saveArchiveResult_(auth.properties, summary, selection.remaining === 0);
  return Object.assign({ ok: true, underPressure: underPressure, retentionDays: retentionDays }, summary);
}

function maybeRunAutoArchive_(properties, event, today, deadline) {
  if (properties.getProperty(DOCDUE_ARCHIVE_LAST_CHECK_) === today) return null;
  if (deadline && Date.now() + DOCDUE_ARCHIVE_MIN_BUDGET_MS_ >= deadline) return null;
  var startedAt = Date.now();
  try {
    var auth = notificationOwner_(event);
    return withDatabaseLock_(auth, function (lockedAuth, book) {
      try {
        verifyNotificationTrigger_(lockedAuth.properties, event);
        if (lockedAuth.properties.getProperty(DOCDUE_ARCHIVE_LAST_CHECK_) === today) return null;
        return runArchivePass_(lockedAuth, book, new Date(), today, { deadline: deadline });
      } catch (error) {
        var code = error && error.safeCode ? error.safeCode : 'ARCHIVE_FAILED';
        var prev = archiveSummaryFromProperties_(lockedAuth.properties);
        var stamp = new Date().toISOString();
        if (code === 'BUSY') {
          saveArchiveResult_(lockedAuth.properties, { at: stamp, day: today, archivedTotal: 0, prunedParts: 0, byTable: {}, archiveBookName: prev.lastArchiveName, remaining: prev.remaining, status: 'deferred', errorCode: 'BUSY' }, false);
          return null;
        }
        var permanentError = ['ARCHIVE_CONFIG_INVALID', 'ARCHIVE_SCHEMA_INVALID'].indexOf(code) !== -1;
        saveArchiveResult_(lockedAuth.properties, { at: stamp, day: today, archivedTotal: 0, prunedParts: 0, byTable: {}, archiveBookName: prev.lastArchiveName, remaining: prev.remaining, status: 'error', errorCode: code }, permanentError);
        return null;
      }
    }, 250, { allowOverLimit: true });
  } catch (error) {
    var code = error && error.safeCode ? error.safeCode : 'ARCHIVE_FAILED';
    if (code === 'BUSY') return null;
    var current = null;
    try { current = JSON.parse(properties.getProperty(DOCDUE_ARCHIVE_LAST_RESULT_) || 'null'); } catch (_) { current = null; }
    if (current && typeof current.at === 'string' && Number.isFinite(Date.parse(current.at)) && Date.parse(current.at) > startedAt) return null;
    var prev = archiveSummaryFromProperties_(properties);
    var stamp = new Date().toISOString();
    var permanentError = ['ARCHIVE_CONFIG_INVALID', 'ARCHIVE_SCHEMA_INVALID'].indexOf(code) !== -1;
    saveArchiveResult_(properties, { at: stamp, day: today, archivedTotal: 0, prunedParts: 0, byTable: {}, archiveBookName: prev.lastArchiveName, remaining: prev.remaining, status: 'error', errorCode: code }, permanentError);
    return null;
  }
}

// Run in the Apps Script editor by the spreadsheet owner. Not callable via google.script.run.
function archiveOldLogs_(options) {
  return notificationCommand_(function () {
    return withDatabaseLock_(notificationOwner_(), function (auth, book) {
      var now = new Date();
      return runArchivePass_(auth, book, now, notificationDay_(now), options || {});
    }, undefined, { allowOverLimit: true });
  });
}

// Run in the Apps Script editor. Not callable through google.script.run.
function verifySetup_() {
  var auth = authorize_();
  var book = auth.book;
  var result = getBootstrap();
  if (!result.ok) fail_(result.error.code, result.error.message);
  Object.keys(DOCDUE_SCHEMA_).forEach(function (name) { readTable_(book, name); });
  var capacity = renewalCapacity_(book);
  var partsSheet = book.getSheetByName(DOCDUE_PARTS_SHEET_);
  var partsCapacity = partsSheet ? { used: Math.max(0, partsSheet.getLastRow() - 1), limit: DOCDUE_ROW_LIMIT_ } : null;
  var storage = storageHealth_(auth, book, true);
  console.log(JSON.stringify({ renewalCapacity: capacity, payloadPartsCapacity: partsCapacity, storageHealth: storage }));
  return { ok: true, renewalCapacity: capacity, payloadPartsCapacity: partsCapacity, storageHealth: storage, sheets: Object.keys(DOCDUE_SCHEMA_), documentCount: result.data.records.length, branchCount: result.data.branches.length, timezone: book.getSpreadsheetTimeZone(), user: auth.email };
}
