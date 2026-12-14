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
// Pass { updateFormulas: true } to upgrade existing DocDue Report tabs to the latest formulas.
function setupDocDueReports_(webAppUrl, options) {
  if (typeof webAppUrl !== 'string' || !/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(webAppUrl)) {
    throw new Error('ระบุ URL /exec ของ DocDue ในสภาพแวดล้อมนี้');
  }
  var updateFormulas = Boolean(options && options.updateFormulas === true);
  var book = notificationOwner_().book;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('มีคำสั่งอื่นกำลังทำงาน กรุณาลองอีกครั้ง');
  try {
    checkedTableSheet_(book, 'Documents');
    checkedTableSheet_(book, 'Branches');
    var first = book.getSheetByName('Sheet1');
    if (!first && typeof book.getSheets === 'function') {
      var systemTabs = Object.keys(DOCDUE_SCHEMA_).concat([DOCDUE_PARTS_SHEET_, 'NotificationRunQueue', 'Report', 'Report - ปิดแล้ว']);
      first = book.getSheets().find(function (candidate) {
        return systemTabs.indexOf(candidate.getName()) === -1 && candidate.getLastRow() === 0;
      }) || null;
    }
    var marker = 'DocDueReport';
    var reports = ['Report', 'Report - ปิดแล้ว'].map(function (name, index) {
      var sheet = book.getSheetByName(name);
      var lifecycle = index === 0 ? 'active' : 'archived';
      var headers = ['ปี', 'สาขา', 'ประเภท', 'เลขที่', 'บริษัท', 'ชื่อเอกสาร', 'สถานที่', 'วันที่เริ่มต้น', 'วันที่สิ้นสุด', 'ค่าใช้จ่าย/งบประมาณ', 'ไฟล์เอกสาร'];
      var filterNotes = [
        'พิมพ์ปี พ.ศ. เพื่อกรอง เช่น 2569 (เว้นว่าง = ทุกปี)',
        'เลือกสาขาหรือพิมพ์บางส่วนเพื่อกรอง (เว้นว่าง = ทุกสาขา)',
        'พิมพ์ประเภทเอกสารบางส่วน เช่น สัญญา, ประกันภัย',
        'พิมพ์เลขที่เอกสารบางส่วน เช่น DOC-001',
        'พิมพ์ชื่อบริษัทบางส่วน',
        'พิมพ์ชื่อเอกสารบางส่วน เช่น พ.ร.บ.',
        'พิมพ์สถานที่เก็บ/ใช้งานบางส่วน',
        'พิมพ์วันที่เริ่มต้นหรือเดือน เช่น 2026-05',
        'พิมพ์วันที่สิ้นสุดหรือเดือน เช่น 2027-05',
        'พิมพ์ตัวเลขงบประมาณบางส่วน',
        'พิมพ์ชื่อไฟล์แนบหรือนามสกุล เช่น pdf'
      ];
      if (index === 1) {
        headers.push('หมายเหตุ');
        filterNotes.push('พิมพ์หมายเหตุการปิดรายการบางส่วน');
      }
      if (sheet && !sheet.getDeveloperMetadata().some(function (entry) {
        return entry.getKey() === marker && entry.getValue() === lifecycle;
      })) throw new Error('พบแท็บชื่อ ' + name + ' ที่ไม่ได้สร้างโดย DocDue');
      var formulas = docDueReportFormulas_(lifecycle, webAppUrl);
      var needsUpgrade = false;
      var legacyRow2Formulas = false;
      if (sheet && sheet.getLastRow() > 0) {
        if (sheet.getLastColumn() !== headers.length ||
            JSON.stringify(sheet.getRange(1, 1, 1, headers.length).getValues()[0]) !== JSON.stringify(headers)) {
          throw new Error('พบหัวตารางหรือสูตรที่เปลี่ยนไปใน ' + name);
        }
        var isFormula = function (value) { return typeof value === 'string' && value.charAt(0) === '='; };
        var row2Formulas = sheet.getLastRow() >= 2 ? sheet.getRange(2, 1, 1, headers.length).getFormulas()[0] : [];
        var row3Formulas = sheet.getLastRow() >= 3 ? sheet.getRange(3, 1, 1, headers.length).getFormulas()[0] : [];
        legacyRow2Formulas = row2Formulas.some(isFormula) && !row3Formulas.some(isFormula);
        var matchesCurrent = !legacyRow2Formulas && JSON.stringify(row3Formulas) === JSON.stringify(formulas);
        if (!matchesCurrent) {
          if (!updateFormulas) throw new Error('พบหัวตารางหรือสูตรที่เปลี่ยนไปใน ' + name);
          needsUpgrade = true;
        }
      }
      return { name: name, lifecycle: lifecycle, headers: headers, filterNotes: filterNotes, formulas: formulas, sheet: sheet, needsUpgrade: needsUpgrade, legacyRow2Formulas: legacyRow2Formulas };
    });
    if (!reports[0].sheet && first && first.getLastRow() !== 0) throw new Error('พบข้อมูลใน Sheet1 กรุณาตรวจสอบก่อนสร้าง Report');
    reports.forEach(function (report, index) {
      var sheet = report.sheet;
      if (!sheet) {
        sheet = index === 0 && first ? first.setName(report.name) : book.insertSheet(report.name);
        sheet.addDeveloperMetadata(marker, report.lifecycle);
      }
      var rows = DOCDUE_ROW_LIMIT_ + 2;
      if (sheet.getMaxRows() < rows && typeof sheet.insertRowsAfter === 'function') sheet.insertRowsAfter(sheet.getMaxRows(), rows - sheet.getMaxRows());
      if (sheet.getMaxColumns() < report.headers.length && typeof sheet.insertColumnsAfter === 'function') sheet.insertColumnsAfter(sheet.getMaxColumns(), report.headers.length - sheet.getMaxColumns());
      var emptyFilterRow = report.headers.map(function () { return ''; });
      if (sheet.getLastRow() === 0) {
        sheet.getRange(1, 1, 3, report.headers.length).setValues([report.headers, emptyFilterRow, report.formulas]);
      } else if (report.needsUpgrade) {
        if (report.legacyRow2Formulas) {
          sheet.getRange(2, 1, 1, report.headers.length).setValues([emptyFilterRow]);
        }
        sheet.getRange(3, 1, 1, report.headers.length).setValues([report.formulas]);
      }
      sheet.setFrozenRows(2);
      var headerRange = sheet.getRange(1, 1, 1, report.headers.length);
      if (typeof headerRange.setFontWeight === 'function') headerRange.setFontWeight('bold');
      if (typeof headerRange.setBackground === 'function') headerRange.setBackground('#0f2942');
      if (typeof headerRange.setFontColor === 'function') headerRange.setFontColor('#ffffff');
      var filterRange = sheet.getRange(2, 1, 1, report.headers.length);
      if (typeof filterRange.setNumberFormat === 'function') filterRange.setNumberFormat('@');
      if (typeof filterRange.setBackground === 'function') filterRange.setBackground('#eef5ff');
      if (typeof filterRange.setNotes === 'function') filterRange.setNotes([report.filterNotes]);
      var branchCell = sheet.getRange(2, 2, 1, 1);
      if (typeof SpreadsheetApp.newDataValidation === 'function' && typeof branchCell.setDataValidation === 'function') {
        var branchSheet = book.getSheetByName('Branches');
        if (branchSheet) {
          var rule = SpreadsheetApp.newDataValidation()
            .requireValueInRange(branchSheet.getRange('B2:B'), true)
            .setAllowInvalid(true)
            .build();
          branchCell.setDataValidation(rule);
        }
      }
      sheet.getRange(3, 8, DOCDUE_ROW_LIMIT_, 2).setNumberFormat('yyyy-mm-dd');
      sheet.getRange(3, 10, DOCDUE_ROW_LIMIT_, 1).setNumberFormat('#,##0.00');
      sheet.getRange(3, 11, DOCDUE_ROW_LIMIT_, 1).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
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
  var allRows = 'ROW(' + column('id') + ')>0';
  var startDateCol = column('startDate');
  var endDateCol = column('endDate');
  var branchLookup = 'ARRAYFORMULA(IFERROR(VLOOKUP(' + column('branchId') + ',Branches!A2:B,2,FALSE),""))';
  function textMatch(cellRef, colName) {
    return 'IF(TRIM(TO_TEXT(' + cellRef + '))="",' + allRows + ',ARRAYFORMULA(ISNUMBER(SEARCH(TRIM(TO_TEXT(' + cellRef + ')),TO_TEXT(' + column(colName) + ')))))';
  }
  function dateMatch(cellRef, colExpr) {
    var needle = 'IF(AND(ISNUMBER(' + cellRef + '),' + cellRef + '>=10000),TEXT(' + cellRef + ',"yyyy-mm-dd"),TRIM(TO_TEXT(' + cellRef + ')))';
    var haystack = 'ARRAYFORMULA(IF(ISNUMBER(' + colExpr + '),TEXT(' + colExpr + ',"yyyy-mm-dd"),TO_TEXT(' + colExpr + ')))';
    return 'IF(TRIM(TO_TEXT(' + cellRef + '))="",' + allRows + ',ARRAYFORMULA(ISNUMBER(SEARCH(' + needle + ',' + haystack + '))))';
  }
  var yearCond = 'IF(TRIM(TO_TEXT($A$2))="",' + allRows + ',MAP(' + startDateCol + ',LAMBDA(d,IF(d="","",LET(y,IF(ISNUMBER(d),YEAR(d),VALUE(REGEXEXTRACT(TO_TEXT(d),"^[+-]?[0-9]+"))),IF(y<2400,TO_TEXT(y+543),"")))))=TO_TEXT(TRIM($A$2)))';
  var branchCond = 'IF(TRIM(TO_TEXT($B$2))="",' + allRows + ',ARRAYFORMULA(ISNUMBER(SEARCH(TRIM(TO_TEXT($B$2)),' + branchLookup + '))))';
  var normalizeBudget = function (text) {
    return 'REGEXREPLACE(REGEXREPLACE(SUBSTITUTE(' + text + ',",",""),"(\\.[0-9]*[1-9])0+$","$1"),"\\.0+$","")';
  };
  var budgetNeedle = normalizeBudget('TRIM(TO_TEXT($J$2))');
  var budgetHaystack = 'ARRAYFORMULA(' + normalizeBudget('TO_TEXT(' + column('budget') + ')') + ')';
  var budgetCond = 'IF(TRIM(TO_TEXT($J$2))="",' + allRows + ',ARRAYFORMULA(ISNUMBER(SEARCH(' + budgetNeedle + ',' + budgetHaystack + '))))';
  var fileNamePattern = '"name":"((?:[^"\\\\]|\\\\.)*)"';
  var fileNameJson = 'REGEXEXTRACT(TO_TEXT(' + column('attachment') + '),"' + fileNamePattern.replace(/"/g, '""') + '")';
  // Attachment names cannot contain backslashes or control characters. JSON only escapes their quotes.
  var fileName = 'IFERROR(SUBSTITUTE(' + fileNameJson + ',CHAR(92)&CHAR(34),CHAR(34)),"")';
  var fileCond = 'IF(TRIM(TO_TEXT($K$2))="",' + allRows + ',ARRAYFORMULA(ISNUMBER(SEARCH(TRIM(TO_TEXT($K$2)),' + fileName + '))))';
  var conditions = [
    column('lifecycle') + '="' + lifecycle + '"',
    yearCond,
    branchCond,
    textMatch('$C$2', 'documentType'),
    textMatch('$D$2', 'documentNumber'),
    textMatch('$E$2', 'companyName'),
    textMatch('$F$2', 'name'),
    textMatch('$G$2', 'location'),
    dateMatch('$H$2', startDateCol),
    dateMatch('$I$2', endDateCol),
    budgetCond,
    fileCond
  ];
  if (lifecycle === 'archived') conditions.push(textMatch('$L$2', 'closeNote'));
  var condList = conditions.join(',');
  function filter(expression) { return 'FILTER(' + expression + ',' + condList + ')'; }
  function report(expression) { return '=IFNA(' + expression + ',"")'; }
  function values(name) {
    var range = column(name);
    return report(filter('ARRAYFORMULA(IF(ISBLANK(' + range + '),"",' + range + '))'));
  }
  var date = filter(startDateCol);
  var formulas = [
    report('MAP(' + date + ',LAMBDA(d,IF(d="","",LET(y,IF(ISNUMBER(d),YEAR(d),VALUE(REGEXEXTRACT(TO_TEXT(d),"^[+-]?[0-9]+"))),IF(y<2400,y+543,"")))))'),
    report(filter(branchLookup)),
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
