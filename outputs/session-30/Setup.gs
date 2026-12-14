// Temporary owner commands for a new DocDue database. Remove after setup.
function setupDocDueDatabase() {
  var book = notificationOwner_().book;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('มีคำสั่งอื่นกำลังทำงาน กรุณาลองอีกครั้ง');
  try {
    if (book.getSpreadsheetTimeZone() !== DOCDUE_TIMEZONE_) throw new Error('ตั้งเขตเวลาชีตเป็น Asia/Bangkok ก่อนใช้งาน');
    var schemas = Object.assign({}, DOCDUE_SCHEMA_);
    schemas[DOCDUE_PARTS_SHEET_] = DOCDUE_PARTS_HEADER_;
    var names = Object.keys(schemas);
    var branches = [['nava-nakorn', 'นวนคร', true], ['suvarnabhumi', 'สุวรรณภูมิ', true], ['chonburi', 'ชลบุรี', true]];
    names.forEach(function (name) {
      var sheet = book.getSheetByName(name);
      if (!sheet || sheet.getLastRow() === 0) return;
      var expectedHeader = schemas[name];
      if (sheet.getLastColumn() !== expectedHeader.length || JSON.stringify(sheet.getRange(1, 1, 1, expectedHeader.length).getValues()[0]) !== JSON.stringify(expectedHeader)) {
        throw new Error('หัวตารางของ ' + name + ' ไม่ตรงกับโครงสร้าง DocDue');
      }
      if (sheet.getLastRow() === 1) return;
      var hasSeedBranches = name === 'Branches' && sheet.getLastRow() === 4 && JSON.stringify(sheet.getRange(2, 1, 3, 3).getValues()) === JSON.stringify(branches);
      if (!hasSeedBranches) throw new Error('พบข้อมูลเดิมใน ' + name + ' ให้ใช้ชีตใหม่สำหรับคำสั่งนี้');
    });
    names.forEach(function (name) {
      var sheet = book.getSheetByName(name) || book.insertSheet(name);
      var header = schemas[name];
      if (sheet.getLastRow() === 0) sheet.getRange(1, 1, 1, header.length).setValues([header]);
      sheet.setFrozenRows(1);
    });
    var branchSheet = book.getSheetByName('Branches');
    if (branchSheet.getLastRow() === 1) {
      var now = new Date();
      branchSheet.getRange(2, 1, branches.length, DOCDUE_SCHEMA_.Branches.length).setValues(branches.map(function (branch) { return branch.concat(now, now); }));
    }
    SpreadsheetApp.flush();
    console.log('DocDue: ' + names.length + ' tables and ' + branches.length + ' branches ready.');
  } finally {
    lock.releaseLock();
  }
}

// Run from the Apps Script editor on a verified backup/copy first.
function migrateDocDueDocuments_() {
  var book = notificationOwner_().book;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('DocDue is busy. Retry the migration.');
  try {
    var header = DOCDUE_SCHEMA_.Documents;
    var oldLength = header.indexOf('expiryMode');
    var sheet = book.getSheetByName('Documents');
    if (!sheet || oldLength < 1) throw new Error('Missing Documents schema.');
    var count = sheet.getLastColumn();
    if ((count !== oldLength && count !== header.length) ||
        JSON.stringify(sheet.getRange(1, 1, 1, count).getValues()[0]) !== JSON.stringify(header.slice(0, count))) {
      throw new Error('Unexpected Documents header. Review the spreadsheet before migrating.');
    }
    if (count === header.length) return;
    if (sheet.getMaxColumns() < header.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), header.length - sheet.getMaxColumns());
    sheet.getRange(1, oldLength + 1, 1, header.length - oldLength).setValues([header.slice(oldLength)]);
    SpreadsheetApp.flush();
    checkedTableSheet_(book, 'Documents');
  } finally {
    lock.releaseLock();
  }
}

function setupDocDueTrigger() {
  notificationOwner_();
  // Verify the owner has granted MailApp access. A zero quota is valid and
  // should not prevent installing tomorrow's daily trigger.
  remainingMailQuota_();
  installNotificationTrigger_();
}
