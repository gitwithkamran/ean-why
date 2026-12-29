'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const lib = require('../lib/ean-why.js');

const root = path.join(__dirname, '..');
const cli = path.join(root, 'bin', 'ean-why.js');
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', cwd: root });

test('check digit: EAN-13, UPC-A, EAN-8, GTIN-14', () => {
  assert.equal(lib.checkDigit('843700000101'), '0');
  assert.ok(lib.isValidGtin('8437000001010'));
  assert.ok(lib.isValidGtin('012345000010'.slice(0, 11) + lib.checkDigit('01234500001')));
  assert.ok(lib.isValidGtin('8437000' + lib.checkDigit('8437000')));
  assert.ok(lib.isValidGtin('1843700000101' + lib.checkDigit('1843700000101')));
  assert.equal(lib.isValidGtin('8437000001011'), false);
  assert.equal(lib.isValidGtin('843700000101'), false);
});

test('a good code gives no problem', () => {
  assert.equal(lib.checkCode('8437000001010'), null);
  assert.equal(lib.checkCode(' 8437000001010 '), null);
});

test('scientific notation: lost digits cannot be repaired', () => {
  const r = lib.checkCode('8.437E+12');
  assert.equal(r.rule, 'excel-scientific');
  assert.equal(r.fixed, undefined);
  assert.match(r.message, /dropped the last 9 digits/);
});

test('scientific notation with every digit kept is repaired', () => {
  const r = lib.checkCode('8.437000001010E+12');
  assert.equal(r.rule, 'excel-scientific');
  assert.equal(r.fixed, '8437000001010');
  assert.equal(lib.checkCode('8,437000001010E+12').fixed, '8437000001010');
});

test('separators and decimal tail are repaired only when the result is valid', () => {
  assert.equal(lib.checkCode('8437 0000 01041').fixed, '8437000001041');
  assert.equal(lib.checkCode('8437-0000-01041').rule, 'separators');
  assert.equal(lib.checkCode('8437000001058.0').fixed, '8437000001058');
  assert.equal(lib.checkCode('8437000001058.0').rule, 'decimal-tail');
  const bad = lib.checkCode('8437 0000 01042');
  assert.equal(bad.rule, 'bad-check-digit');
  assert.equal(bad.fixed, undefined);
});

test('lost leading zeros', () => {
  const full = '01234500001' + lib.checkDigit('01234500001');
  const r = lib.checkCode(full.slice(1));
  assert.equal(r.rule, 'lost-leading-zeros');
  assert.equal(r.fixed, full);
  assert.equal(lib.checkCode('84370000010').rule, 'bad-length');
});

test('bad check digit names the expected digit and does not guess a fix', () => {
  const r = lib.checkCode('8437000001035');
  assert.equal(r.rule, 'bad-check-digit');
  assert.match(r.message, /ends in 5, the other digits give 4/);
  assert.equal(r.fixed, undefined);
});

test('letters, wrong length, empty, in-store prefix', () => {
  assert.equal(lib.checkCode('84370000O1010').rule, 'not-digits');
  assert.equal(lib.checkCode('B0EXAMPLE1').rule, 'not-digits');
  assert.equal(lib.checkCode('123').rule, 'bad-length');
  assert.equal(lib.checkCode('').level, 'warning');
  const shop = lib.checkCode('2000000000015');
  assert.equal(shop.rule, 'in-store-prefix');
  assert.equal(shop.level, 'warning');
});

test('csv: semicolons, quotes, CRLF and BOM', () => {
  const { rows, delimiter } = lib.parseCsv('\ufeffsku;title;ean\r\nA;"Case; small ""S""";8437000001010\r\n');
  assert.equal(delimiter, ';');
  assert.deepEqual(rows, [['sku', 'title', 'ean'], ['A', 'Case; small "S"', '8437000001010']]);
  assert.equal(lib.toCsv(rows, ';'), 'sku;title;ean\nA;"Case; small ""S""";8437000001010\n');
});

test('column is found by name or given', () => {
  assert.equal(lib.findColumn(['sku', 'EAN-13', 'price']), 1);
  assert.equal(lib.findColumn(['sku', 'Código de barras']), 1);
  assert.equal(lib.findColumn(['sku', 'external_product_id']), 1);
  assert.equal(lib.findColumn(['sku', 'code'], 'CODE'), 1);
  assert.equal(lib.findColumn(['sku', 'code']), -1);
  assert.throws(() => lib.audit('sku,code\nA,1\n'), /--column/);
});

test('audit of the broken example', () => {
  const report = lib.audit(fs.readFileSync(path.join(root, 'examples', 'broken.csv'), 'utf8'));
  assert.equal(report.rows, 10);
  assert.deepEqual(report.problems.map((p) => `${p.line}:${p.rule}`), [
    '3:excel-scientific', '4:bad-check-digit', '5:separators', '6:decimal-tail', '7:duplicate',
    '8:lost-leading-zeros', '9:empty', '10:in-store-prefix', '11:bad-length',
  ]);
  assert.equal(report.errors, 7);
  assert.equal(report.warnings, 2);
  assert.equal(report.fixable, 3);
  const fixed = lib.parseCsv(report.fixedCsv).rows;
  assert.equal(fixed[4][2], '8437000001041');
  assert.equal(fixed[5][2], '8437000001058');
  assert.equal(fixed[7][2], '012345000010'.slice(0, 11) + lib.checkDigit('01234500001'));
  assert.equal(fixed[2][2], '8.437E+12');
  assert.equal(fixed[5][3], '69,90');
});

test('a 12-digit code and the same code with a leading zero are one barcode', () => {
  const upc = '01234500001' + lib.checkDigit('01234500001');
  const report = lib.audit(`sku,ean\nA,${upc}\nB,0${upc}\n`);
  assert.deepEqual(report.problems.map((p) => p.rule), ['duplicate']);
});

test('cli: exit codes, --json, --strict, --write, --column', () => {
  const good = run('examples/good.csv');
  assert.equal(good.status, 0);
  assert.match(good.stdout, /All barcodes pass\./);

  const broken = run('examples/broken.csv');
  assert.equal(broken.status, 1);
  assert.match(broken.stdout, /7 errors, 2 warnings/);
  assert.match(broken.stdout, /3 rows can be repaired without guessing/);

  const json = JSON.parse(run('examples/broken.csv', '--json').stdout);
  assert.equal(json.errors, 7);
  assert.equal(json.fixedCsv, undefined);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ean-why-'));
  const warnOnly = path.join(tmp, 'warn.csv');
  fs.writeFileSync(warnOnly, 'sku,ean\nA,\n');
  assert.equal(run(warnOnly).status, 0);
  assert.equal(run(warnOnly, '--strict').status, 1);

  const out = path.join(tmp, 'fixed.csv');
  assert.equal(run('examples/broken.csv', '--write', out).status, 1);
  const again = lib.audit(fs.readFileSync(out, 'utf8'));
  assert.equal(again.fixable, 0);
  assert.equal(again.errors, 4);

  const other = path.join(tmp, 'other.csv');
  fs.writeFileSync(other, 'sku,code\nA,8437000001010\n');
  assert.equal(run(other).status, 2);
  assert.equal(run(other, '--column', 'code').status, 0);
  assert.equal(run('no-such-file.csv').status, 2);
  assert.equal(run().status, 2);
  assert.equal(run('examples/good.csv', '--nope').status, 2);
  fs.rmSync(tmp, { recursive: true, force: true });
});
