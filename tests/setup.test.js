import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const code = ['../apps-script/Code.gs', '../tools/Setup.gs']
  .map(path => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');

function setupEnvironment(startingRows = {}, { owner = true, zone = 'Asia/Bangkok' } = {}) {
  const tables = new Map(Object.entries(startingRows));
  const metadata = new Map();
  const frozen = new Map();
  const validations = new Map();
  const numberFormats = new Map();
  let insertions = 0;
  const book = {
    getSpreadsheetTimeZone: () => zone,
    getOwner: () => ({ getEmail: () => 'owner@example.com' }),
    getSheets: () => Array.from(tables.keys()).map(name => book.getSheetByName(name)),
    getSheetByName(name) {
      const rows = tables.get(name);
      if (!rows) return null;
      return {
        getName: () => name,
        getLastRow: () => rows.length,
        getLastColumn: () => Math.max(0, ...rows.map(row => row.findLastIndex(value => value !== '' && value !== undefined) + 1)),
        getMaxColumns: () => 26,
        getMaxRows: () => 10002,
        insertRowsAfter() {},
        insertColumnsAfter() {},
        setName(newName) {
          tables.set(newName, rows);
          tables.delete(name);
          return book.getSheetByName(newName);
        },
        getDeveloperMetadata: () => metadata.get(name) || [],
        addDeveloperMetadata(key, value) { metadata.set(name, [{ getKey: () => key, getValue: () => value }]); },
        getRange(row, column, height, width) {
          if (typeof row === 'string') return { a1: `${name}!${row}` };
          return {
            getValues: () => rows.slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width)),
            getFormulas: () => rows.slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width).map(v => typeof v === 'string' && v.startsWith('=') ? v : '')),
            setNumberFormat(fmt) { numberFormats.set(`${name}!R${row}C${column}:${height}x${width}`, fmt); },
            setWrapStrategy() {},
            setFontWeight() {},
            setBackground() {},
            setFontColor() {},
            setNotes() {},
            clearFormat() { return this; },
            clearNote() { return this; },
            setDataValidation(rule) { validations.set(`${name}!R${row}C${column}`, rule); },
            setValues(values) {
              values.forEach((source, index) => {
                const target = rows[row - 1 + index] ||= [];
                source.forEach((value, offset) => { target[column - 1 + offset] = structuredClone(value); });
              });
            },
          };
        },
        setFrozenRows(count) { frozen.set(name, count); },
      };
    },
    insertSheet(name) { insertions += 1; tables.set(name, []); return this.getSheetByName(name); },
  };
  const getUser = () => ({ getEmail: () => owner ? 'owner@example.com' : 'editor@example.com' });
  const context = createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'sample-sheet' }) },
    Session: { getActiveUser: getUser, getEffectiveUser: getUser },
    SpreadsheetApp: {
      openById: () => book,
      flush() {},
      WrapStrategy: { CLIP: 'CLIP' },
      newDataValidation: () => {
        const rule = {};
        return {
          requireValueInRange(range, showDropdown) { rule.range = range; rule.showDropdown = showDropdown; return this; },
          setAllowInvalid(allow) { rule.allowInvalid = allow; return this; },
          build: () => rule,
        };
      },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    console: { log() {} },
  });
  runInContext(code, context);
  return { context, tables, frozen, validations, numberFormats, inserted: () => insertions };
}

test('owner can initialize a blank spreadsheet, and rerunning preserves headers and seeds', () => {
  const { context, tables, inserted } = setupEnvironment({ Sheet1: [] });
  context.setupDocDueDatabase();
  const snapshot = structuredClone(tables);
  context.setupDocDueDatabase();
  assert.deepEqual(tables, snapshot);
  assert.equal(inserted(), 7);
  for (const [name, header] of Object.entries(context.DOCDUE_SCHEMA_)) {
    assert.deepEqual(tables.get(name)[0], Array.from(header));
  }
  assert.deepEqual(tables.get('DocumentPayloadParts')[0], ['payloadKey', 'partIndex', 'data']);
  assert.deepEqual(tables.get('Branches').slice(1).map(row => row[1]), ['นวนคร', 'สุวรรณภูมิ', 'ชลบุรี']);
  assert.deepEqual(tables.get('Sheet1'), []);
});

test('setup refuses an Editor, the wrong time zone, and a conflicting table before writing', () => {
  const cases = [
    [setupEnvironment({}, { owner: false }), /เจ้าของชีต/],
    [setupEnvironment({}, { zone: 'UTC' }), /Asia\/Bangkok/],
    [setupEnvironment({ Recipients: [['unrelated-header']] }), /หัวตาราง/],
  ];
  for (const [{ context, inserted }, error] of cases) {
    assert.throws(() => context.setupDocDueDatabase(), error);
    assert.equal(inserted(), 0);
  }
});

test('the owner can extend an existing Documents table without changing rows or migrating twice', () => {
  const baseline = setupEnvironment();
  const header = Array.from(baseline.context.DOCDUE_SCHEMA_.Documents);
  const original = header.slice(0, 20).map(key => key + '-value');
  const { context, tables } = setupEnvironment({ Documents: [header.slice(0, 20), [...original]] });
  context.migrateDocDueDocuments_();
  context.migrateDocDueDocuments_();
  assert.deepEqual(tables.get('Documents'), [header, original]);
  const denied = setupEnvironment({ Documents: [header.slice(0, 20)] }, { owner: false });
  assert.throws(() => denied.context.migrateDocDueDocuments_(), /เจ้าของชีต/);
  assert.equal(denied.tables.get('Documents')[0].length, 20);
  const mismatched = [...header.slice(0, 19), 'unexpected'];
  const malformed = setupEnvironment({ Documents: [mismatched] });
  assert.throws(() => malformed.context.migrateDocDueDocuments_(), /Unexpected Documents header/);
  assert.deepEqual(malformed.tables.get('Documents')[0], mismatched);
});

test('report file filters search complete attachment names and upgrades preserve existing criteria', () => {
  const webApp = 'https://script.google.com/macros/s/test-deployment/exec';
  const { context, tables } = setupEnvironment();
  context.setupDocDueDatabase();
  context.setupDocDueReports_(webApp);

  for (const sheet of ['Report', 'Report - ปิดแล้ว']) {
    const [, filters, formulas] = tables.get(sheet);
    const linkFormula = formulas[sheet === 'Report' ? 8 : 10].replace(/"(?:[^"]|"")*"/g, '');
    assert.equal(linkFormula.split('(').length, linkFormula.split(')').length);
    const patternMatch = formulas[0].match(/REGEXEXTRACT\(TO_TEXT\(Documents!V2:V\),"((?:""|[^"])*)"\)/);
    assert.ok(patternMatch, 'Use the attachment JSON filename pattern');
    assert.ok(formulas.every(formula => formula.includes('CHAR(92)&CHAR(34),CHAR(34)')));
    const pattern = new RegExp(patternMatch[1].replaceAll('""', '"'));
    for (const name of ['Agreement "Q4" signed.pdf', 'แบบฟอร์ม.pdf', '"" quotes.docx']) {
      const captured = pattern.exec(JSON.stringify({ fileId: 'sample', name }))?.[1];
      assert.equal(captured?.replaceAll('\\"', '"'), name);
    }
    assert.equal(pattern.exec(''), null);
    filters[sheet === 'Report' ? 8 : 10] = '"Q4"';
    formulas[0] = '=IFNA(FILTER(Documents!A2:A,Documents!L2:L="active"),"")';
  }

  context.setupDocDueReports_(webApp, { updateFormulas: true });
  for (const sheet of ['Report', 'Report - ปิดแล้ว']) {
    assert.equal(tables.get(sheet)[1][sheet === 'Report' ? 8 : 10], '"Q4"');
    assert.match(tables.get(sheet)[2][0], /CHAR\(92\)&CHAR\(34\),CHAR\(34\)/);
  }
});

test('report setup creates filterable Row 2 criteria, separates lifecycles, supports updateFormulas upgrade, and rejects collisions', () => {
  const webApp = 'https://script.google.com/macros/s/test-deployment/exec';
  const { context, tables, frozen, validations, numberFormats } = setupEnvironment({ Sheet1: [] });
  context.setupDocDueDatabase();
  const documents = tables.get('Documents');
  context.setupDocDueReports_(webApp);
  assert.equal(frozen.get('Report'), 2);
  assert.equal(frozen.get('Report - ปิดแล้ว'), 2);
  assert.equal(numberFormats.get('Report!R2C1:1x9'), '@');
  assert.equal(numberFormats.get('Report!R3C6:10000x2'), 'yyyy-mm-dd');
  assert.equal(numberFormats.get('Report!R3C8:10000x1'), '#,##0.00');
  assert.equal(numberFormats.get('Report - ปิดแล้ว!R2C1:1x12'), '@');
  assert.deepEqual(validations.get('Report!R2C2'), { range: { a1: 'Branches!B2:B' }, showDropdown: true, allowInvalid: true });

  // User types a filter criterion in Row 2 (e.g., พ.ร.บ. under ชื่อเอกสาร); re-running must preserve it!
  tables.get('Report')[1][3] = 'พ.ร.บ.';
  const snapshot = structuredClone(tables);
  context.setupDocDueReports_(webApp);
  assert.deepEqual(tables, snapshot);
  assert.equal(tables.get('Report')[1][3], 'พ.ร.บ.');
  assert.deepEqual(tables.get('Documents'), documents);
  assert.equal(tables.has('Sheet1'), false);

  const [activeHeaders, activeFilters, activeFormulas] = tables.get('Report');
  const [archiveHeaders, archiveFilters, archiveFormulas] = tables.get('Report - ปิดแล้ว');
  assert.deepEqual(activeHeaders, ['ปี', 'สาขา', 'ประเภท', 'ชื่อเอกสาร', 'สถานที่',
    'วันที่เริ่มต้น', 'วันที่สิ้นสุด', 'ค่าใช้จ่าย/งบประมาณ', 'ไฟล์เอกสาร']);
  assert.equal(activeFilters.length, activeHeaders.length);
  assert.deepEqual(archiveHeaders, [...activeHeaders.slice(0, 3), 'เลขที่', 'บริษัท', ...activeHeaders.slice(3), 'หมายเหตุ']);
  assert.equal(archiveFilters.length, archiveHeaders.length);
  assert.ok(activeFormulas.every(formula => formula.includes('="active"') && formula.includes('$D$2') && formula.includes('SEARCH') && !formula.includes('$J$2') && !formula.includes('$K$2')));
  assert.ok(activeFormulas.every(formula => formula.includes('>=10000') && formula.includes('TRIM(TO_TEXT($A$2))=""') && formula.includes('\\.0+$')));
  assert.ok(archiveFormulas.every(formula => formula.includes('="archived"') && formula.includes('$L$2') && formula.includes('SEARCH')));
  const budgetNormalizer = operand => 'REGEXREPLACE(REGEXREPLACE(SUBSTITUTE(' + operand
    + ',",",""),"(\\.[0-9]*[1-9])0+$","$1"),"\\.0+$","")';
  for (const [formulas, cell] of [[activeFormulas, '$H$2'], [archiveFormulas, '$J$2']]) {
    const budgetSearch = 'SEARCH(' + budgetNormalizer(`TRIM(TO_TEXT(${cell}))`)
      + ',ARRAYFORMULA(' + budgetNormalizer('TO_TEXT(Documents!Y2:Y)') + '))';
    assert.ok(formulas.every(formula => formula.includes(budgetSearch)), 'Normalize trailing decimal zeros on both sides of the budget search');
  }
  assert.match(activeFormulas[0], /\+543/);
  assert.match(activeFormulas[0], /<2400/);
  assert.ok(activeFormulas[8].includes(webApp + '?attachment="&ENCODEURL(id),name'));
  assert.equal(context.docDueColumnLetter_(0), 'A');
  assert.equal(context.docDueColumnLetter_(25), 'Z');
  assert.equal(context.docDueColumnLetter_(26), 'AA');
  assert.throws(() => context.docDueColumnLetter_(-1), /ไม่พบคอลัมน์/);

  // Upgrading legacy Row-2-formula Report sheets fails closed by default, succeeds with { updateFormulas: true }
  const legacyEnv = setupEnvironment({ Sheet1: [] });
  legacyEnv.context.setupDocDueDatabase();
  legacyEnv.context.setupDocDueReports_(webApp);
  // Simulate legacy v25 layout (formulas in Row 2, no Row 3)
  legacyEnv.tables.set('Report', [activeHeaders, activeHeaders.map(() => '=IFNA(FILTER(Documents!A2:A,Documents!L2:L="active"),"")')]);
  assert.throws(() => legacyEnv.context.setupDocDueReports_(webApp), /พบหัวตารางหรือสูตรที่เปลี่ยนไป/);
  legacyEnv.context.setupDocDueReports_(webApp, { updateFormulas: true });
  assert.equal(legacyEnv.tables.get('Report')[1].every(v => v === ''), true);
  assert.equal(legacyEnv.numberFormats.get('Report!R2C1:1x9'), '@');
  assert.deepEqual(legacyEnv.tables.get('Report')[2], activeFormulas);

  // Thai-locale blank initial sheet (แผ่นงาน1) is repurposed cleanly
  const thaiEnv = setupEnvironment({ 'แผ่นงาน1': [] });
  thaiEnv.context.setupDocDueDatabase();
  thaiEnv.context.setupDocDueReports_(webApp);
  assert.equal(thaiEnv.tables.has('แผ่นงาน1'), false);
  assert.equal(thaiEnv.tables.has('Report'), true);

  for (const sheets of [{ Sheet1: [['existing']] }, { 'Report - ปิดแล้ว': [] }]) {
    const other = setupEnvironment(sheets);
    other.context.setupDocDueDatabase();
    assert.throws(() => other.context.setupDocDueReports_(webApp), /พบ/);
    assert.equal(other.tables.has('Report'), false);
  }
});

test('legacy Report migration escapes leading whitespace and formula-like filter text', () => {
  const webApp = 'https://script.google.com/macros/s/test-deployment/exec';
  const { context, tables } = setupEnvironment();
  context.setupDocDueDatabase();
  context.setupDocDueReports_(webApp);
  const legacyHeaders = ['ปี', 'สาขา', 'ประเภท', 'เลขที่', 'บริษัท', 'ชื่อเอกสาร', 'สถานที่', 'วันที่เริ่มต้น', 'วันที่สิ้นสุด', 'ค่าใช้จ่าย/งบประมาณ', 'ไฟล์เอกสาร'];
  const filters = legacyHeaders.map(() => '');
  filters[0] = ' -2569';
  filters[2] = '-danger';
  const formulas = legacyHeaders.map((_, index) => '=LEGACY(' + index + ')');
  tables.set('Report', [legacyHeaders, filters, formulas]);
  context.setupDocDueReports_(webApp, { updateFormulas: true });
  const migrated = tables.get('Report')[1];
  assert.equal(migrated[0], "' -2569");
  assert.equal(migrated[2], "'-danger");
  assert.equal(migrated[5], '');
});

test('the original 11-column Report migrates only retained filters and clears old anchors', () => {
  const webApp = 'https://script.google.com/macros/s/test-deployment/exec';
  const { context, tables } = setupEnvironment();
  context.setupDocDueDatabase();
  context.setupDocDueReports_(webApp);
  const [headers, , expectedFormulas] = structuredClone(tables.get('Report'));
  const archived = structuredClone(tables.get('Report - ปิดแล้ว'));
  const oldHeaders = archived[0].slice(0, -1);
  const oldFilters = ['2569', 'ชลบุรี', 'สัญญา', '00054', 'บริษัทเดิม', 'สัญญาเช่า', 'อาคาร A', '2026-01', '2026-12', '0', '"Q4"'];
  const oldFormulas = oldHeaders.map(() => '=FILTER(Documents!A2:A,Documents!L2:L="active")');
  tables.set('Report', [oldHeaders, [...oldFilters], oldFormulas]);

  assert.throws(() => context.setupDocDueReports_(webApp), /พบหัวตารางหรือสูตรที่เปลี่ยนไป/);
  context.setupDocDueReports_(webApp, { updateFormulas: true });
  assert.deepEqual(tables.get('Report'), [
    [...headers, '', ''],
    [...oldFilters.slice(0, 3), ...oldFilters.slice(5), '', ''],
    [...expectedFormulas, '', ''],
  ]);
  assert.deepEqual(tables.get('Report - ปิดแล้ว'), archived);
  const snapshot = structuredClone(tables);
  context.setupDocDueReports_(webApp);
  assert.deepEqual(tables, snapshot);
});
