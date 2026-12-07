import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const code = ['../apps-script/Code.gs', '../tools/Setup.gs']
  .map(path => readFileSync(new URL(path, import.meta.url), 'utf8')).join('\n');

function setupEnvironment(startingRows = {}, { owner = true, zone = 'Asia/Bangkok' } = {}) {
  const tables = new Map(Object.entries(startingRows));
  let insertions = 0;
  const book = {
    getSpreadsheetTimeZone: () => zone,
    getOwner: () => ({ getEmail: () => 'owner@example.com' }),
    getSheetByName(name) {
      const rows = tables.get(name);
      if (!rows) return null;
      return {
        getLastRow: () => rows.length,
        getLastColumn: () => Math.max(0, ...rows.map(row => row.length)),
        getMaxColumns: () => 26,
        getRange(row, column, height, width) {
          return {
            getValues: () => rows.slice(row - 1, row - 1 + height).map(values => values.slice(column - 1, column - 1 + width)),
            setValues(values) {
              values.forEach((source, index) => {
                const target = rows[row - 1 + index] ||= [];
                source.forEach((value, offset) => { target[column - 1 + offset] = structuredClone(value); });
              });
            },
          };
        },
        setFrozenRows(count) { assert.equal(count, 1); },
      };
    },
    insertSheet(name) { insertions += 1; tables.set(name, []); return this.getSheetByName(name); },
  };
  const getUser = () => ({ getEmail: () => owner ? 'owner@example.com' : 'editor@example.com' });
  const context = createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'sample-sheet' }) },
    Session: { getActiveUser: getUser, getEffectiveUser: getUser },
    SpreadsheetApp: { openById: () => book, flush() {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    console: { log() {} },
  });
  runInContext(code, context);
  return { context, tables, inserted: () => insertions };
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
