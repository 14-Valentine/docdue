// Temporary owner commands for a new DocDue database. Remove after setup.
function setupDocDueDatabase() {
  var book = notificationOwner_().book;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('มีคำสั่งอื่นกำลังทำงาน กรุณาลองอีกครั้ง');
  try {
    if (book.getSpreadsheetTimeZone() !== DOCDUE_TIMEZONE_) throw new Error('ตั้งเขตเวลาชีตเป็น Asia/Bangkok ก่อนใช้งาน');
    var names = Object.keys(DOCDUE_SCHEMA_);
    var branches = [['nava-nakorn', 'นวนคร', true], ['suvarnabhumi', 'สุวรรณภูมิ', true], ['chonburi', 'ชลบุรี', true]];
    names.forEach(function (name) {
      var sheet = book.getSheetByName(name);
      if (!sheet || sheet.getLastRow() === 0) return;
      var expectedHeader = DOCDUE_SCHEMA_[name];
      if (sheet.getLastColumn() !== expectedHeader.length || JSON.stringify(sheet.getRange(1, 1, 1, expectedHeader.length).getValues()[0]) !== JSON.stringify(expectedHeader)) {
        throw new Error('หัวตารางของ ' + name + ' ไม่ตรงกับโครงสร้าง DocDue');
      }
      if (sheet.getLastRow() === 1) return;
      var hasSeedBranches = name === 'Branches' && sheet.getLastRow() === 4 && JSON.stringify(sheet.getRange(2, 1, 3, 3).getValues()) === JSON.stringify(branches);
      if (!hasSeedBranches) throw new Error('พบข้อมูลเดิมใน ' + name + ' ให้ใช้ชีตใหม่สำหรับคำสั่งนี้');
    });
    names.forEach(function (name) {
      var sheet = book.getSheetByName(name) || book.insertSheet(name);
      var header = DOCDUE_SCHEMA_[name];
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

function setupDocDueTrigger() {
  var auth = notificationOwner_();
  if (!(auth.properties.getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim()) throw new Error('ตั้งค่า LINE_CHANNEL_ACCESS_TOKEN ก่อนติดตั้ง Trigger');
  installNotificationTrigger_();
}
