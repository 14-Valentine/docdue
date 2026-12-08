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
    var sheet = book.getSheetByName('Documents');
    if (!sheet) throw new Error('Missing Documents schema.');
    var count = sheet.getLastColumn();
    var supportedLengths = [header.indexOf('expiryMode'), header.indexOf('documentType'), header.length];
    if (supportedLengths.indexOf(count) === -1 ||
        JSON.stringify(sheet.getRange(1, 1, 1, count).getValues()[0]) !== JSON.stringify(header.slice(0, count))) {
      throw new Error('Unexpected Documents header. Review the spreadsheet before migrating.');
    }
    if (count === header.length) return;
    if (sheet.getMaxColumns() < header.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), header.length - sheet.getMaxColumns());
    sheet.getRange(1, count + 1, 1, header.length - count).setValues([header.slice(count)]);
    SpreadsheetApp.flush();
    checkedTableSheet_(book, 'Documents');
  } finally {
    lock.releaseLock();
  }
}

// Run after migrating Documents, using the URL of this environment's Web App.
function setupDocDueReports_(webAppUrl) {
  if (typeof webAppUrl !== 'string' || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(webAppUrl)) {
    throw new Error('ระบุ URL /exec ของ DocDue ในสภาพแวดล้อมนี้');
  }
  var book = notificationOwner_().book;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('มีคำสั่งอื่นกำลังทำงาน กรุณาลองอีกครั้ง');
  try {
    checkedTableSheet_(book, 'Documents');
    checkedTableSheet_(book, 'Branches');
    var first = book.getSheetByName('Sheet1');
    var marker = 'DocDueReport';
    var reports = ['Report', 'Report - ปิดแล้ว'].map(function (name, index) {
      var sheet = book.getSheetByName(name);
      var lifecycle = index === 0 ? 'active' : 'archived';
      var headers = ['ปี', 'สาขา', 'ประเภท', 'เลขที่', 'บริษัท', 'ชื่อเอกสาร', 'สถานที่', 'วันที่เริ่มต้น', 'วันที่สิ้นสุด', 'ค่าใช้จ่าย/งบประมาณ', 'ไฟล์เอกสาร'];
      if (index === 1) headers.push('หมายเหตุ');
      if (sheet && !sheet.getDeveloperMetadata().some(function (entry) {
        return entry.getKey() === marker && entry.getValue() === lifecycle;
      })) throw new Error('พบแท็บชื่อ ' + name + ' ที่ไม่ได้สร้างโดย DocDue');
      var formulas = docDueReportFormulas_(lifecycle, webAppUrl);
      if (sheet && sheet.getLastRow() > 0 &&
          (JSON.stringify(sheet.getRange(1, 1, 1, headers.length).getValues()[0]) !== JSON.stringify(headers) ||
           JSON.stringify(sheet.getRange(2, 1, 1, headers.length).getFormulas()[0]) !== JSON.stringify(formulas) ||
           sheet.getLastColumn() !== headers.length)) {
        throw new Error('พบหัวตารางหรือสูตรที่เปลี่ยนไปใน ' + name);
      }
      return { name: name, lifecycle: lifecycle, headers: headers, formulas: formulas, sheet: sheet };
    });
    if (!reports[0].sheet && first && first.getLastRow() !== 0) throw new Error('พบข้อมูลใน Sheet1 กรุณาตรวจสอบก่อนสร้าง Report');
    reports.forEach(function (report, index) {
      var sheet = report.sheet;
      if (!sheet) {
        sheet = index === 0 && first ? first.setName(report.name) : book.insertSheet(report.name);
        sheet.addDeveloperMetadata(marker, report.lifecycle);
      }
      var rows = DOCDUE_ROW_LIMIT_ + 1;
      if (sheet.getMaxRows() < rows) sheet.insertRowsAfter(sheet.getMaxRows(), rows - sheet.getMaxRows());
      if (sheet.getMaxColumns() < report.headers.length) sheet.insertColumnsAfter(sheet.getMaxColumns(), report.headers.length - sheet.getMaxColumns());
      if (sheet.getLastRow() === 0) {
        sheet.getRange(1, 1, 2, report.headers.length).setValues([report.headers, report.formulas]);
      }
      sheet.setFrozenRows(1);
      sheet.getRange(2, 8, DOCDUE_ROW_LIMIT_, 2).setNumberFormat('yyyy-mm-dd');
      sheet.getRange(2, 10, DOCDUE_ROW_LIMIT_, 1).setNumberFormat('#,##0.00');
      sheet.getRange(2, 11, DOCDUE_ROW_LIMIT_, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

function docDueColumnLetter_(index) {
  if (!Number.isSafeInteger(index) || index < 0) throw new Error('ไม่พบคอลัมน์ในโครงสร้าง Documents');
  var letter = '';
  for (var n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letter = String.fromCharCode(65 + ((n - 1) % 26)) + letter;
  }
  return letter;
}

function docDueReportFormulas_(lifecycle, webAppUrl) {
  function column(name) {
    var letter = docDueColumnLetter_(DOCDUE_SCHEMA_.Documents.indexOf(name));
    return 'Documents!' + letter + '2:' + letter;
  }
  var match = column('lifecycle') + '="' + lifecycle + '"';
  function filter(expression) { return 'FILTER(' + expression + ',' + match + ')'; }
  function report(expression) { return '=IFNA(' + expression + ',"")'; }
  function values(name) {
    var range = column(name);
    return report(filter('ARRAYFORMULA(IF(ISBLANK(' + range + '),"",' + range + '))'));
  }
  var date = filter(column('startDate'));
  var formulas = [
    report('MAP(' + date + ',LAMBDA(d,IF(d="","",LET(y,IF(ISNUMBER(d),YEAR(d),VALUE(REGEXEXTRACT(TO_TEXT(d),"^[+-]?[0-9]+"))),IF(y<2400,y+543,"")))))'),
    report(filter('ARRAYFORMULA(VLOOKUP(' + column('branchId') + ',Branches!A2:B,2,FALSE))')),
    values('documentType'), values('documentNumber'), values('companyName'), values('name'), values('location'),
    values('startDate'), values('endDate'), values('budget'),
    report('MAP(' + filter(column('id')) + ',' + filter(column('attachment')) +
      ',LAMBDA(id,file,IF(file="","",HYPERLINK("' + webAppUrl + '?attachment="&ENCODEURL(id)))))')
  ];
  if (lifecycle === 'archived') formulas.push(values('closeNote'));
  return formulas;
}

function setupDocDueTrigger() {
  notificationOwner_();
  // Verify the owner has granted MailApp access. A zero quota is valid and
  // should not prevent installing tomorrow's daily trigger.
  remainingMailQuota_();
  installNotificationTrigger_();
}
