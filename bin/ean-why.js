#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { audit, formatText } = require('../lib/ean-why.js');

const HELP = `ean-why <catalogue.csv> [--column name] [--write fixed.csv] [--strict] [--json]

Checks the barcode column (EAN, UPC, GTIN) of a catalogue CSV and says why each
code will be rejected and what to write instead.

  --column name     the barcode column, when it is not found by its name
  --write file      save a copy with the repairs that need no guessing
  --strict          warnings also make it fail
  --json            print the result as JSON

Exit code: 0 no errors, 1 problems found, 2 it could not run.`;

function main(argv) {
  const args = argv.slice(2);
  const opts = { strict: false, json: false };
  let file = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--help' || a === '-h') { console.log(HELP); return 0; }
    else if (a === '--strict') opts.strict = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--column' || a === '--write') {
      if (args[i + 1] === undefined) { console.error(`${a} needs a value`); return 2; }
      opts[a.slice(2)] = args[++i];
    } else if (a.startsWith('--')) { console.error(`unknown option ${a}\n\n${HELP}`); return 2; }
    else if (file === null) file = a;
    else { console.error('give one file'); return 2; }
  }
  if (file === null) { console.error(HELP); return 2; }
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { console.error(`cannot read ${file}: ${err.code || err.message}`); return 2; }
  let report;
  try { report = audit(text, { column: opts.column }); } catch (err) { console.error(err.message); return 2; }
  if (opts.write) {
    try { fs.writeFileSync(opts.write, report.fixedCsv); } catch (err) { console.error(`cannot write ${opts.write}: ${err.code || err.message}`); return 2; }
  }
  if (opts.json) {
    const { fixedCsv, ...rest } = report;
    console.log(JSON.stringify(rest, null, 2));
  } else {
    console.log(formatText(report, file));
    if (opts.write) console.log(`Saved ${opts.write} with ${report.fixable} repaired row${report.fixable === 1 ? '' : 's'}; the other problems are still in it.`);
  }
  if (report.errors > 0) return 1;
  if (opts.strict && report.warnings > 0) return 1;
  return 0;
}

process.exitCode = main(process.argv);
