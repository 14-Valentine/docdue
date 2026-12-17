// Deploy separately as the spreadsheet owner. Only signed DocDue requests may use this service.
var ATTACHMENT_LIMIT_ = 5 * 1024 * 1024;
var ATTACHMENT_LEDGER_HEADER_ = ['requestId', 'actor', 'fingerprint', 'fileId', 'createdAt'];
var ATTACHMENT_ISSUED_WINDOW_MS_ = 60 * 1000;
var ATTACHMENT_NONCE_PREFIX_ = 'DOCDUE_ATTACHMENT_NONCE_';
var ATTACHMENT_NONCE_TTL_SECONDS_ = 120;

function doPost(event) {
  try {
    var content = event && event.postData && event.postData.contents;
    if (typeof content !== 'string' || content.length > 4 * Math.ceil(ATTACHMENT_LIMIT_ / 3) + 4096) {
      rejectAttachment_('ATTACHMENT_INVALID');
    }
    var settings = PropertiesService.getScriptProperties();
    var secret = settings.getProperty('DOCDUE_ATTACHMENT_SERVICE_SECRET');
    if (!/^[0-9a-f]{64}$/.test(secret || '')) rejectAttachment_('CONFIG_REQUIRED');
    var envelope = JSON.parse(content);
    if (typeof envelope.body !== 'string' || typeof envelope.mac !== 'string') rejectAttachment_('ACCESS_DENIED');
    var expected = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(envelope.body, secret));
    if (!sameMac_(expected, envelope.mac)) rejectAttachment_('ACCESS_DENIED');
    var request = JSON.parse(envelope.body);
    if (!Number.isSafeInteger(request.issuedAt) || Math.abs(Date.now() - request.issuedAt) > ATTACHMENT_ISSUED_WINDOW_MS_) rejectAttachment_('ACCESS_DENIED');
    if (!/^[0-9a-f-]{36}$/i.test(request.jti || '') || !claimAttachmentNonce_(request.jti)) rejectAttachment_('ACCESS_DENIED');
    var access = openAttachmentBook_(settings);
    request.actor = authorizeAttachmentActor_(access, request.actor, request.operation === 'list');
    var folderId = settings.getProperty('DOCDUE_ATTACHMENT_FOLDER_ID');
    if (!validDriveId_(folderId)) rejectAttachment_('CONFIG_REQUIRED');
    var folder = Drive.Files.get(folderId, { fields: 'mimeType,ownedByMe,shared,trashed' });
    if (folder.mimeType !== 'application/vnd.google-apps.folder' || folder.ownedByMe !== true || folder.shared !== false || folder.trashed) {
      rejectAttachment_('CONFIG_REQUIRED');
    }
    var data;
    if (request.operation === 'store') data = saveAttachmentFile_(settings, folderId, request);
    else if (request.operation === 'read') data = readAttachmentFile_(folderId, request.fileId);
    else if (request.operation === 'list') data = listAttachmentFiles_(folderId);
    else if (request.operation === 'rollback') data = rollbackAttachment_(settings, folderId, request);
    else rejectAttachment_('ACCESS_DENIED');
    // Refresh the editor list after the operation so a mid-request revocation wins.
    authorizeAttachmentActor_(access, request.actor, request.operation === 'list', true);
    return attachmentResponse_({ ok: true, data: data });
  } catch (error) {
    return attachmentResponse_({ ok: false, code: error.safeCode || 'ATTACHMENT_UNAVAILABLE' });
  }
}

function claimAttachmentNonce_(jti) {
  // Only an isolated unit-test context with no CacheService at all may bypass nonce storage.
  if (typeof CacheService === 'undefined') return true;
  var cache;
  try {
    if (!CacheService || typeof CacheService.getScriptCache !== 'function') rejectAttachment_('ATTACHMENT_UNAVAILABLE');
    cache = CacheService.getScriptCache();
  } catch (error) {
    if (error && error.safeCode) throw error;
    rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  }
  if (!cache) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  var key = ATTACHMENT_NONCE_PREFIX_ + jti;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  try {
    if (cache.get(key)) return false;
    cache.put(key, '1', ATTACHMENT_NONCE_TTL_SECONDS_);
    return true;
  } catch (error) {
    if (error && error.safeCode) throw error;
    rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  } finally {
    lock.releaseLock();
  }
}

function setupAttachmentStorage_() {
  var settings = PropertiesService.getScriptProperties();
  openAttachmentBook_(settings);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  try {
    var createdFolder = false;
    var folderId = settings.getProperty('DOCDUE_ATTACHMENT_FOLDER_ID');
    var folder = null;
    if (validDriveId_(folderId)) {
      try {
        folder = Drive.Files.get(folderId, { fields: 'mimeType,ownedByMe,shared,trashed' });
      } catch (_) {
        folder = null;
      }
    }
    if (!folder || folder.mimeType !== 'application/vnd.google-apps.folder' || folder.ownedByMe !== true || folder.shared !== false || folder.trashed) {
      folderId = Drive.Files.create({ name: 'DocDue Attachments', mimeType: 'application/vnd.google-apps.folder' }, null, { fields: 'id' }).id;
      if (!validDriveId_(folderId)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
      settings.setProperty('DOCDUE_ATTACHMENT_FOLDER_ID', folderId);
      createdFolder = true;
    }

    var createdLedger = false;
    var ledgerId = settings.getProperty('DOCDUE_ATTACHMENT_LEDGER_ID');
    var ledger = null;
    if (validDriveId_(ledgerId)) {
      try {
        ledger = Drive.Files.get(ledgerId, { fields: 'mimeType,ownedByMe,shared,trashed' });
        if (ledger.mimeType !== 'application/vnd.google-apps.spreadsheet' || ledger.ownedByMe !== true || ledger.shared !== false || ledger.trashed) {
          ledger = null;
        } else {
          var existingSheet = SpreadsheetApp.openById(ledgerId).getSheetByName('Attachments');
          if (!existingSheet || JSON.stringify(existingSheet.getRange(1, 1, 1, ATTACHMENT_LEDGER_HEADER_.length).getValues()[0]) !== JSON.stringify(ATTACHMENT_LEDGER_HEADER_)) {
            ledger = null;
          }
        }
      } catch (_) {
        ledger = null;
      }
    }
    if (!ledger) {
      ledgerId = Drive.Files.create({ name: 'DocDue Attachment Ledger', mimeType: 'application/vnd.google-apps.spreadsheet' }, null, { fields: 'id' }).id;
      if (!validDriveId_(ledgerId)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
      var ledgerBook = SpreadsheetApp.openById(ledgerId);
      var sheet = ledgerBook.getSheetByName('Attachments');
      if (!sheet) {
        var sheets = ledgerBook.getSheets();
        sheet = sheets && sheets.length ? sheets[0].setName('Attachments') : ledgerBook.insertSheet('Attachments');
      }
      sheet.getRange(1, 1, 1, ATTACHMENT_LEDGER_HEADER_.length).setValues([ATTACHMENT_LEDGER_HEADER_]);
      SpreadsheetApp.flush();
      settings.setProperty('DOCDUE_ATTACHMENT_LEDGER_ID', ledgerId);
      createdLedger = true;
    }

    var result = { ok: true, folderId: folderId, ledgerId: ledgerId, createdFolder: createdFolder, createdLedger: createdLedger };
    console.log(JSON.stringify(result));
    return result;
  } finally {
    lock.releaseLock();
  }
}

function sameMac_(expected, supplied) {
  if (supplied.length !== expected.length) return false;
  var diff = 0;
  for (var index = 0; index < expected.length; index++) diff |= expected.charCodeAt(index) ^ supplied.charCodeAt(index);
  return diff === 0;
}

function openAttachmentBook_(settings) {
  var spreadsheetId = settings.getProperty('SPREADSHEET_ID');
  if (!validDriveId_(spreadsheetId)) rejectAttachment_('CONFIG_REQUIRED');
  var book = SpreadsheetApp.openById(spreadsheetId);
  var ownerEmail = attachmentEmail_(book.getOwner());
  if (!ownerEmail || ownerEmail !== attachmentEmail_(Session.getEffectiveUser())) rejectAttachment_('CONFIG_REQUIRED');
  return { book: book, ownerEmail: ownerEmail, editorEmails: null };
}

function attachmentEmail_(user) {
  try { return String(user && typeof user.getEmail === 'function' ? user.getEmail() || '' : '').trim().toLowerCase(); } catch (_) { return ''; }
}

function attachmentEditors_(access, refresh) {
  if (refresh) access.editorEmails = null;
  if (!access.editorEmails) {
    var emails = new Set();
    try {
      access.book.getEditors().forEach(function (user) {
        var email = attachmentEmail_(user);
        if (email) emails.add(email);
      });
    } catch (_) { /* An editor list failure denies non-owners below. */ }
    access.editorEmails = emails;
  }
  return access.editorEmails;
}

function authorizeAttachmentActor_(access, actor, ownerOnly, refresh) {
  var email = typeof actor === 'string' ? actor.trim().toLowerCase() : '';
  if (!email) rejectAttachment_('ACCESS_DENIED');
  if (email === access.ownerEmail) return email;
  if (ownerOnly || !attachmentEditors_(access, refresh).has(email)) rejectAttachment_('ACCESS_DENIED');
  return email;
}

function saveAttachmentFile_(settings, folderId, request) {
  if (!/^[0-9a-f-]{36}$/i.test(request.requestId || '') || !/^[0-9a-f]{64}$/.test(request.fingerprint || '')) rejectAttachment_('ATTACHMENT_INVALID');
  var bytes = validatedAttachmentBytes_(request);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  try {
    var ledger = attachmentLedgerSheet_(settings);
    var sheet = ledger.sheet;
    var lastRow = ledger.lastRow;
    var match = null;
    if (lastRow > 1) {
      var finder = sheet.getRange(2, 1, lastRow - 1, 1).createTextFinder(request.requestId).matchEntireCell(true).matchCase(true);
      var seen = new Set();
      var candidate;
      while ((candidate = finder.findNext())) {
        var candidateRow = candidate.getRow();
        if (seen.has(candidateRow)) break;
        seen.add(candidateRow);
        var candidateId = sheet.getRange(candidateRow, 1, 1, 1).getValues()[0] || [];
        if (candidateId[0] === request.requestId) { match = candidate; break; }
      }
    }
    var fileId;
    if (match) {
      var entry = sheet.getRange(match.getRow(), 1, 1, 5).getValues()[0];
      if (String(entry[0]) !== request.requestId || entry[1] !== request.actor || entry[2] !== request.fingerprint) rejectAttachment_('REQUEST_REUSED');
      if (!validDriveId_(String(entry[3] || ''))) rejectAttachment_('REQUEST_REUSED');
      fileId = entry[3];
    } else {
      fileId = Drive.Files.generateIds({ count: 1, space: 'drive', type: 'files' }).ids[0];
      if (!validDriveId_(fileId)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
      sheet.appendRow([safeLedgerText_(request.requestId), safeLedgerText_(request.actor), safeLedgerText_(request.fingerprint), safeLedgerText_(fileId), new Date()]);
      SpreadsheetApp.flush();
    }
    var file = lookupAttachmentFile_(fileId);
    if (!file) {
      // Use the recorded Drive ID even if an earlier create timed out.
      var blob = Utilities.newBlob(bytes, request.mimeType, request.name);
      try {
        Drive.Files.create({ id: fileId, name: request.name, mimeType: request.mimeType, parents: [folderId], appProperties: { fingerprint: request.fingerprint } }, blob, { fields: 'id' });
      } catch (_) {
        // A retry can encounter a successfully committed create.
      }
      file = lookupAttachmentFile_(fileId);
    }
    if (!privateAttachmentFile_(file, folderId) || !file.appProperties || file.appProperties.fingerprint !== request.fingerprint ||
        file.name !== request.name || file.mimeType !== request.mimeType || Number(file.size) !== request.size) {
      rejectAttachment_('ATTACHMENT_UNAVAILABLE');
    }
    return { fileId: file.id, name: file.name, mimeType: file.mimeType, size: Number(file.size) };
  } finally {
    lock.releaseLock();
  }
}

function rollbackAttachment_(settings, folderId, request) {
  if (!/^[0-9a-f-]{36}$/i.test(request.requestId || '') || !/^[0-9a-f]{64}$/.test(request.fingerprint || '')) rejectAttachment_('ATTACHMENT_INVALID');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  try {
    var ledger = attachmentLedgerSheet_(settings);
    var sheet = ledger.sheet;
    var match = null;
    if (ledger.lastRow > 1) {
      var finder = sheet.getRange(2, 1, ledger.lastRow - 1, 1).createTextFinder(request.requestId).matchEntireCell(true).matchCase(true);
      var seen = new Set();
      var candidate;
      while ((candidate = finder.findNext())) {
        var candidateRow = candidate.getRow();
        if (seen.has(candidateRow)) break;
        seen.add(candidateRow);
        var candidateId = sheet.getRange(candidateRow, 1, 1, 1).getValues()[0] || [];
        if (candidateId[0] === request.requestId) { match = candidate; break; }
      }
    }
    if (!match) return { removed: false };
    var rowNumber = match.getRow();
    var entry = sheet.getRange(rowNumber, 1, 1, ATTACHMENT_LEDGER_HEADER_.length).getValues()[0];
    if (String(entry[0]) !== request.requestId || String(entry[1]) !== request.actor || String(entry[2]) !== request.fingerprint) rejectAttachment_('REQUEST_REUSED');
    var fileId = String(entry[3] || '');
    // A tombstoned row keeps its request ID and fingerprint, so repeated rollback is idempotent.
    if (!validDriveId_(fileId)) return { removed: false };
    try {
      if (typeof Drive.Files.update === 'function') Drive.Files.update({ trashed: true }, fileId, null, { fields: 'id,trashed' });
      else if (typeof Drive.Files.remove === 'function') Drive.Files.remove(fileId);
      else rejectAttachment_('ATTACHMENT_UNAVAILABLE');
    } catch (error) {
      if (error && error.safeCode) throw error;
      // A file already missing from Drive still needs its ledger row tombstoned below.
      var existing = null;
      try { existing = Drive.Files.get(fileId, { fields: 'id,trashed' }); } catch (_) { existing = null; }
      if (existing && !existing.trashed) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
    }
    var tombstone = [safeLedgerText_(entry[0]), safeLedgerText_(entry[1]), safeLedgerText_(entry[2]), '', entry[4] || new Date()];
    var ledgerRange = sheet.getRange(rowNumber, 1, 1, ATTACHMENT_LEDGER_HEADER_.length);
    if (typeof ledgerRange.setValues === 'function') ledgerRange.setValues([tombstone]);
    else if (typeof sheet.deleteRow === 'function') sheet.deleteRow(rowNumber);
    SpreadsheetApp.flush();
    return { removed: true, fileId: fileId };
  } finally {
    lock.releaseLock();
  }
}

function attachmentLedgerSheet_(settings) {
  var ledgerId = settings.getProperty('DOCDUE_ATTACHMENT_LEDGER_ID');
  if (!validDriveId_(ledgerId)) rejectAttachment_('CONFIG_REQUIRED');
  var ledger = Drive.Files.get(ledgerId, { fields: 'mimeType,ownedByMe,shared,trashed' });
  if (ledger.mimeType !== 'application/vnd.google-apps.spreadsheet' || ledger.ownedByMe !== true || ledger.shared !== false || ledger.trashed) {
    rejectAttachment_('CONFIG_REQUIRED');
  }
  var sheet = SpreadsheetApp.openById(ledgerId).getSheetByName('Attachments');
  var lastRow = sheet && sheet.getLastRow();
  if (!lastRow || JSON.stringify(sheet.getRange(1, 1, 1, ATTACHMENT_LEDGER_HEADER_.length).getValues()[0]) !== JSON.stringify(ATTACHMENT_LEDGER_HEADER_)) {
    rejectAttachment_('CONFIG_REQUIRED');
  }
  return { sheet: sheet, lastRow: lastRow };
}

function readAttachmentFile_(folderId, fileId) {
  if (!validDriveId_(fileId)) rejectAttachment_('NOT_FOUND');
  var file = lookupAttachmentFile_(fileId);
  if (!privateAttachmentFile_(file, folderId)) rejectAttachment_('NOT_FOUND');
  var size = Number(file.size);
  if (!Number.isSafeInteger(size) || size < 1 || size > ATTACHMENT_LIMIT_) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  var response = UrlFetchApp.fetch(
    'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media',
    {
      method: 'get',
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    }
  );
  if (response.getResponseCode() !== 200) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  var bytes = response.getContent();
  if (bytes.length !== size) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  return { base64: Utilities.base64Encode(bytes) };
}

function listAttachmentFiles_(folderId) {
  var files = [];
  var pageToken = '';
  do {
    var options = {
      q: "'" + folderId + "' in parents and trashed = false",
      fields: 'nextPageToken,files(id,name,mimeType,size,createdTime,parents,ownedByMe,shared,trashed,appProperties)',
      pageSize: 1000
    };
    if (pageToken) options.pageToken = pageToken;
    var response = Drive.Files.list(options);
    (response && response.files || []).forEach(function (file) {
      if (!privateAttachmentFile_(file, folderId)) return;
      files.push({
        fileId: file.id,
        name: file.name,
        mimeType: file.mimeType,
        size: Number(file.size),
        createdTime: file.createdTime || ''
      });
    });
    pageToken = response && response.nextPageToken || '';
  } while (pageToken);
  return { files: files };
}

function lookupAttachmentFile_(id) {
  if (!validDriveId_(id)) rejectAttachment_('ATTACHMENT_UNAVAILABLE');
  try {
    return Drive.Files.get(id, { fields: 'id,name,mimeType,size,parents,ownedByMe,shared,trashed,appProperties' });
  } catch (_) {
    return null;
  }
}

function privateAttachmentFile_(file, folderId) {
  return file && !file.trashed && file.ownedByMe === true && file.shared === false &&
    file.parents && file.parents.length === 1 && file.parents[0] === folderId && file.appProperties &&
    /^[0-9a-f]{64}$/.test(file.appProperties.fingerprint || '');
}

function validDriveId_(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,150}$/.test(id);
}

function validatedAttachmentBytes_(request) {
  var name = request.name;
  if (typeof name !== 'string' || name.length > 200 || /[\\/\u0000-\u001f\u007f]/.test(name) ||
      !Number.isSafeInteger(request.size) || request.size < 1 || request.size > ATTACHMENT_LIMIT_ ||
      typeof request.base64 !== 'string' || request.base64.length !== 4 * Math.ceil(request.size / 3) ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(request.base64)) rejectAttachment_('ATTACHMENT_INVALID');
  var bytes = Utilities.base64Decode(request.base64);
  if (bytes.length !== request.size) rejectAttachment_('ATTACHMENT_INVALID');
  var pdf = /\.pdf$/i.test(name) && request.mimeType === 'application/pdf' && [37, 80, 68, 70, 45].every(function (byte, index) {
    return bytes[index] === byte;
  });
  var word = /\.docx$/i.test(name) && request.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' && hasWordEntries_(bytes);
  if (!pdf && !word) rejectAttachment_('ATTACHMENT_INVALID');
  return bytes;
}

// Inspect ZIP metadata only. The service never inflates document entries.
function hasWordEntries_(bytes) {
  function numberAt(offset, width) {
    var value = 0;
    for (var index = width - 1; index >= 0; index--) value = value * 256 + (bytes[offset + index] & 255);
    return value;
  }
  if (bytes.length < 22 || numberAt(0, 4) !== 0x04034b50) return false;
  for (var end = bytes.length - 22; end >= Math.max(0, bytes.length - 65557); end--) {
    if (numberAt(end, 4) !== 0x06054b50 || end + 22 + numberAt(end + 20, 2) !== bytes.length) continue;
    var offset = numberAt(end + 16, 4);
    var count = numberAt(end + 10, 2);
    if (numberAt(end + 4, 4) !== 0 || numberAt(end + 8, 2) !== count || offset + numberAt(end + 12, 4) !== end) return false;
    var types = false;
    var document = false;
    for (var entry = 0; entry < count; entry++) {
      if (offset + 46 > end || numberAt(offset, 4) !== 0x02014b50) return false;
      var nameLength = numberAt(offset + 28, 2);
      var next = offset + 46 + nameLength + numberAt(offset + 30, 2) + numberAt(offset + 32, 2);
      if (next > end) return false;
      if (nameLength === 19 || nameLength === 17) {
        var name = String.fromCharCode.apply(null, bytes.slice(offset + 46, offset + 46 + nameLength));
        types = types || name === '[Content_Types].xml';
        document = document || name === 'word/document.xml';
      }
      offset = next;
    }
    return offset === end && types && document;
  }
  return false;
}

function safeLedgerText_(value) {
  var text = String(value);
  return /^[\s'=+\-@]|^(?:true|false|\d+(?:\.\d+)?(?:e[+-]?\d+)?%?|\d{1,4}[\/-]\d{1,2}(?:[\/-]\d{1,4})?|\d{1,2}:\d{2}(?::\d{2})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\/-]+\d+)$/i.test(text) ? "'" + text : text;
}

function rejectAttachment_(code) {
  var error = new Error(code);
  error.safeCode = code;
  throw error;
}

function attachmentResponse_(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
