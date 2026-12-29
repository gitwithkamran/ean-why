'use strict';

// ---------- CSV ----------

function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  let best = ',';
  let bestCount = -1;
  for (const d of [',', ';', '\t', '|']) {
    let count = 0;
    let quoted = false;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (ch === d && !quoted) count++;
    }
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}

function parseCsv(text, delimiter) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const d = delimiter || detectDelimiter(text);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell === '') { quoted = true; i++; continue; }
    if (ch === d) { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += ch; i++;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return { rows: rows.filter((r) => !(r.length === 1 && r[0] === '')), delimiter: d };
}

function toCsv(rows, delimiter) {
  const quote = (v) => (/["\r\n]/.test(v) || v.includes(delimiter) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return rows.map((r) => r.map(quote).join(delimiter)).join('\n') + '\n';
}

// ---------- barcodes ----------

const HEADER_NAMES = /^(ean|ean[-_ ]?13|ean[-_ ]?8|gtin|gtin[-_ ]?1[234]|upc|upc[-_ ]?a|barcode|bar[-_ ]?code|c[oó]digo[-_ ]de[-_ ]barras|codigo[-_ ]?ean|external[-_ ]product[-_ ]id|product[-_ ]id)$/i;

function findColumn(header, wanted) {
  if (wanted !== undefined && wanted !== null && wanted !== '') {
    const idx = header.findIndex((h) => h.trim().toLowerCase() === String(wanted).trim().toLowerCase());
    return idx;
  }
  return header.findIndex((h) => HEADER_NAMES.test(h.trim()));
}

// The last digit of every GTIN is calculated from the others.
function checkDigit(body) {
  let sum = 0;
  for (let i = body.length - 1, weight = 3; i >= 0; i--, weight = 4 - weight) {
    sum += (body.charCodeAt(i) - 48) * weight;
  }
  return String((10 - (sum % 10)) % 10);
}

function isValidGtin(code) {
  return /^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(code) && checkDigit(code.slice(0, -1)) === code.slice(-1);
}

// "8.437E+12" -> the digits the spreadsheet kept, or null when it is not that notation.
function expandScientific(raw) {
  const m = /^(\d)(?:[.,](\d+))?E\+?(\d+)$/i.exec(raw);
  if (!m) return null;
  const digits = m[1] + (m[2] || '');
  const exponent = Number(m[3]);
  const length = exponent + 1;
  if (length > 14) return { digits: null, lost: 0 };
  const kept = digits.length;
  if (kept > length) return { digits: null, lost: 0 };
  return { digits: digits + '0'.repeat(length - kept), lost: length - kept };
}

// Returns { rule, level, message, fix, fixed } or null when the code is fine.
function checkCode(raw) {
  const value = String(raw === undefined || raw === null ? '' : raw).trim();
  if (value === '') {
    return { rule: 'empty', level: 'warning', message: 'no barcode', fix: 'add the GTIN from the product label, or ask the marketplace for an exemption' };
  }

  const sci = expandScientific(value);
  if (sci) {
    if (sci.digits && sci.lost === 0 && isValidGtin(sci.digits)) {
      return { rule: 'excel-scientific', level: 'error', message: `"${value}" is a number in scientific notation, not a barcode`, fix: `write "${sci.digits}" and format the column as text`, fixed: sci.digits };
    }
    return { rule: 'excel-scientific', level: 'error', message: `"${value}" is a rounded number: the spreadsheet dropped the last ${sci.lost || 'few'} digits`, fix: 'the digits are gone from this file; copy the code again from the source and format the column as text before pasting' };
  }

  let code = value;
  const steps = [];
  if (/^\d+[.,]0+$/.test(code)) { code = code.replace(/[.,]0+$/, ''); steps.push('decimal-tail'); }
  if (/^[\d\s\-.']+$/.test(code) && /[\s\-.']/.test(code)) { code = code.replace(/[\s\-.']/g, ''); steps.push('separators'); }

  if (!/^\d+$/.test(code)) {
    return { rule: 'not-digits', level: 'error', message: `"${value}" has characters that are not digits`, fix: 'a GTIN has only digits: 8, 12, 13 or 14 of them' };
  }

  if (![8, 12, 13, 14].includes(code.length)) {
    if (code.length >= 9 && code.length <= 11) {
      const padded = code.padStart(12, '0');
      if (isValidGtin(padded)) {
        return { rule: 'lost-leading-zeros', level: 'error', message: `"${value}" has ${code.length} digits: the zeros at the start were dropped`, fix: `write "${padded}" and format the column as text`, fixed: padded };
      }
    }
    return { rule: 'bad-length', level: 'error', message: `"${value}" has ${code.length} digits`, fix: 'a GTIN has 8, 12, 13 or 14 digits; compare it with the product label' };
  }

  if (!isValidGtin(code)) {
    const expected = checkDigit(code.slice(0, -1));
    return { rule: 'bad-check-digit', level: 'error', message: `"${value}" fails the check digit: it ends in ${code.slice(-1)}, the other digits give ${expected}`, fix: 'one digit is wrong or two are swapped; compare it with the product label' };
  }

  if (steps.length > 0) {
    const what = steps.includes('separators') ? 'has spaces, dots or hyphens' : 'ends in ".0"';
    return { rule: steps[steps.length - 1], level: 'error', message: `"${value}" ${what}`, fix: `write "${code}"`, fixed: code };
  }

  const ean13 = code.length === 14 ? code.slice(1) : code.padStart(13, '0');
  if (code.length !== 8 && ean13[0] === '2') {
    return { rule: 'in-store-prefix', level: 'warning', message: `"${value}" starts with 2: that range is for codes a shop prints for itself`, fix: 'marketplaces usually reject it; use the GTIN from the brand owner' };
  }
  return null;
}

function normalise(raw) {
  const result = checkCode(raw);
  const value = String(raw === undefined || raw === null ? '' : raw).trim();
  if (result === null || result.rule === 'in-store-prefix') return value;
  return result.fixed || null;
}

// ---------- whole file ----------

function audit(text, options) {
  const opts = options || {};
  const { rows, delimiter } = parseCsv(text, opts.delimiter);
  if (rows.length === 0) throw new Error('the file is empty');
  const header = rows[0];
  const column = findColumn(header, opts.column);
  if (column === -1) {
    throw new Error(opts.column
      ? `no column named "${opts.column}"; the columns are: ${header.join(', ')}`
      : `no barcode column found; say which one with --column. The columns are: ${header.join(', ')}`);
  }
  const problems = [];
  const seen = new Map();
  const fixedRows = [header.slice()];
  let checked = 0;
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const raw = row[column] === undefined ? '' : row[column];
    const line = r + 1;
    checked++;
    const result = checkCode(raw);
    const out = row.slice();
    if (result) {
      problems.push({ line, value: String(raw).trim(), rule: result.rule, level: result.level, message: result.message, fix: result.fix });
      if (result.fixed) { while (out.length <= column) out.push(''); out[column] = result.fixed; }
    }
    fixedRows.push(out);
    const key = normalise(raw);
    if (key) {
      const gtin14 = key.padStart(14, '0');
      if (seen.has(gtin14)) seen.get(gtin14).push(line); else seen.set(gtin14, [line]);
    }
  }
  for (const [gtin14, lines] of seen) {
    if (lines.length > 1) {
      const shown = gtin14.replace(/^0+(?=\d{8})/, (z) => (gtin14.length - z.length >= 12 ? '' : z));
      for (const line of lines.slice(1)) {
        problems.push({ line, value: shown, rule: 'duplicate', level: 'error', message: `the same barcode is already on line ${lines[0]}`, fix: 'one GTIN is one product; each variant (size, colour, pack) needs its own' });
      }
    }
  }
  problems.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
  const errors = problems.filter((p) => p.level === 'error').length;
  const warnings = problems.length - errors;
  const fixable = fixedRows.reduce((n, row, i) => n + (i > 0 && row[column] !== (rows[i][column] === undefined ? '' : rows[i][column]) ? 1 : 0), 0);
  return { column: header[column], rows: checked, problems, errors, warnings, fixable, fixedCsv: toCsv(fixedRows, delimiter) };
}

function formatText(report, file) {
  const lines = [`${report.rows} rows, barcode column "${report.column}"${file ? ', ' + file : ''}`, ''];
  for (const p of report.problems) {
    lines.push(`${p.level === 'error' ? 'ERROR  ' : 'WARNING'} line ${p.line}  [${p.rule}]`);
    lines.push(`        ${p.message}`);
    lines.push(`        Fix: ${p.fix}`);
    lines.push('');
  }
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  lines.push(report.problems.length === 0 ? 'All barcodes pass.' : `${plural(report.errors, 'error')}, ${plural(report.warnings, 'warning')}`);
  if (report.fixable > 0) lines.push(`${plural(report.fixable, 'row')} can be repaired without guessing: add --write fixed.csv`);
  return lines.join('\n');
}

module.exports = { parseCsv, toCsv, detectDelimiter, findColumn, checkDigit, isValidGtin, expandScientific, checkCode, audit, formatText };
