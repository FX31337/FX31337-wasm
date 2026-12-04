#!/usr/bin/env node
/**
 * Verifies the exported `*.bars-output.csv` files against an independent
 * recalculation of the indicator from the matching `*.bars-input.csv` bars.
 *
 * This is the executable form of the instructions written in every
 * `*.bars-prompt.md` file: for each `Indi_<name>` that has a sibling
 * `Indi_<name>.test.cpp`, read the prompt metadata, recompute the indicator
 * from the OHLC bars, and compare row by row with the exported values.
 *
 * The reference implementations live in `scripts/verifyReferences.mjs` and are
 * written from the MetaTrader algorithm definitions, *not* from
 * `scripts/indicatorReferences.mjs` (which produced the expected headers in the
 * first place - reusing it would be circular).
 *
 * Usage:
 *   node scripts/verifyBarsPrompts.mjs                 # verify everything
 *   node scripts/verifyBarsPrompts.mjs Indi_RSI        # only matching names
 *   node scripts/verifyBarsPrompts.mjs --json out.json # also write a report
 *   node scripts/verifyBarsPrompts.mjs --verbose       # list every mismatch
 *
 * Companion scripts:
 *   - `generateFinalThoughts.mjs <report.json>` writes the per-indicator
 *     `<Indi>.test.final-thoughts.md` conclusions from a `--json` report.
 *   - `calibrateBars.mjs <Indi>...` prints the first valid CSV rows next to the
 *     recalculated values, which is the quickest way to see the shape of a
 *     mismatch.
 *   - `summariseBarsReport.mjs <report.json>` and `showBarsStatus.mjs` are
 *     small report readers.
 */

import { existsSync, readFileSync, writeFileSync } from 'fs';
import { execSync } from 'child_process';
import { basename, dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

import { resolveReference } from './verifyReferences.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Absolute tolerance from the prompt files. */
const ABS_TOL = 1e-6;
/** Relative tolerance from the prompt files. */
const REL_TOL = 1e-6;
/** How many mismatches to keep per scenario in the report. */
const MAX_KEPT_MISMATCHES = 25;

/* ------------------------------------------------------------------ */
/* Discovery                                                           */
/* ------------------------------------------------------------------ */

/**
 * Finds every prompt file that has a sibling `<Indi>.test.cpp`.
 *
 * A handful of prompt files sit in `src/classes/Indicators/` next to no test at
 * all (stale duplicates of tests that moved into a sub-directory); those are
 * skipped because there is nothing to verify them against.
 */
function discoverPrompts() {
  const listing = execSync("find src -name '*.bars-prompt.md' -type f", {
    cwd: ROOT,
    encoding: 'utf8',
  });

  const prompts = [];

  for (const relative of listing.split('\n').map(line => line.trim()).filter(Boolean)) {
    const absolute = join(ROOT, relative);
    const dir = dirname(absolute);
    const name = basename(absolute);
    const indicator = name.replace(/\.test\..*$/, '');
    const testSource = join(dir, `${indicator}.test.cpp`);

    if (!existsSync(testSource)) {
      continue;
    }

    prompts.push({ path: absolute, dir, name, indicator, testSource });
  }

  prompts.sort((a, b) => a.path.localeCompare(b.path));

  return prompts;
}

/* ------------------------------------------------------------------ */
/* Prompt parsing                                                      */
/* ------------------------------------------------------------------ */

/** Reads a single `- Label: value` line out of the prompt markdown. */
function promptField(text, label) {
  const match = text.match(new RegExp(`^- ${label}: (.*)$`, 'm'));

  return match ? match[1].trim() : null;
}

/**
 * Parses the metadata block of a `*.bars-prompt.md` file.
 *
 * The prompt is the contract: whatever it says the indicator was run with is
 * what the recalculation has to use.
 */
function parsePrompt(path) {
  const text = readFileSync(path, 'utf8');

  const frameworkClass = promptField(text, 'Framework class');
  const mtIndicator = promptField(text, 'MetaTrader indicator');
  const mtFunction = promptField(text, 'MetaTrader function');
  const scenario = promptField(text, 'Scenario');
  const symbolTf = promptField(text, 'Symbol and time-frame');
  const params = promptField(text, 'Parameters used in this test');
  const outputLines = promptField(text, 'Output lines');
  const warmup = promptField(text, 'Warm-up bars without a value');
  const barsExported = promptField(text, 'Bars exported');
  const valuesPerBar = promptField(text, 'Values per bar');

  return {
    frameworkClass: frameworkClass ? frameworkClass.replace(/`/g, '') : null,
    mtIndicator,
    mtFunction: mtFunction ? mtFunction.replace(/`/g, '') : null,
    scenario,
    symbolTf,
    params,
    outputLines,
    warmup: warmup === null ? null : Number(warmup),
    barsExported: barsExported === null ? null : Number(barsExported),
    valuesPerBar: valuesPerBar === null ? null : Number(valuesPerBar),
  };
}

/**
 * Turns `Indi_MA.test.scenario-1.sma` into `1 of 4 (MODE_SMA)`.
 *
 * Only used for prompts that carry no `Scenario:` line - `Indi_MA` runs four
 * scenarios times four MA methods, so the file name is the only place that
 * records which combination a file belongs to.
 */
function describeScenarioFromFileName(base) {
  const match = base.match(/\.test\.scenario-(\d+)(?:\.([a-z]+))?$/);

  if (!match) {
    return base;
  }

  const method = match[2] ? ` (MODE_${match[2].toUpperCase()})` : '';

  return `${match[1]} of 4${method}`;
}

/**
 * Turns `period = 14, applied price = PRICE_OPEN, shift = 0` into
 * `{ period: 14, 'applied price': 'PRICE_OPEN', shift: 0 }`.
 *
 * Values that look like numbers become numbers, everything else stays a string
 * so the reference implementations can switch on enum names. A value such as
 * `0 (open)` keeps its leading number, because the parenthesised part is only a
 * human-readable hint.
 */
function parseParams(text) {
  const params = {};

  if (!text) {
    return params;
  }

  for (const chunk of text.split(',')) {
    const trimmed = chunk.trim();

    if (!trimmed) {
      continue;
    }

    const eq = trimmed.indexOf('=');

    if (eq === -1) {
      continue;
    }

    const key = trimmed.slice(0, eq).trim();
    const raw = trimmed.slice(eq + 1).trim();
    const numeric = Number(raw);

    if (raw !== '' && Number.isFinite(numeric)) {
      params[key] = numeric;
      continue;
    }

    // A value such as `0 (open)` carries a human-readable hint after the
    // number; only that form is reduced to its number. Anything else (e.g.
    // `13/8`) stays a string so the reference can parse it itself.
    const hinted = raw.match(/^(-?\d+(?:\.\d+)?)\s*\(/);

    params[key] = hinted ? Number(hinted[1]) : raw;
  }

  return params;
}

/* ------------------------------------------------------------------ */
/* CSV reading                                                         */
/* ------------------------------------------------------------------ */

/** Splits a CSV line, tolerating the trailing empty value columns. */
function splitCsvLine(line) {
  return line.split(',');
}

/**
 * Reads `*.bars-input.csv`.
 *
 * Prices are rounded to float32 because that is how the framework stores candle
 * prices; without it every comparison would carry a ~1e-8 relative error that
 * has nothing to do with the indicator.
 */
function readInputCsv(path) {
  const lines = readFileSync(path, 'utf8').split('\n').filter(line => line.trim() !== '');
  const header = splitCsvLine(lines[0]);
  const index = Object.fromEntries(header.map((column, i) => [column.trim(), i]));

  const bars = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);

    bars.push({
      barIndex: Number(cells[index.bar_index]),
      timestamp: Number(cells[index.timestamp]),
      open: Math.fround(Number(cells[index.open])),
      high: Math.fround(Number(cells[index.high])),
      low: Math.fround(Number(cells[index.low])),
      close: Math.fround(Number(cells[index.close])),
      volume: Number(cells[index.volume]),
      tickVolume: Number(cells[index.tick_volume]),
    });
  }

  return bars;
}

/** Reads `*.bars-output.csv`. */
function readOutputCsv(path) {
  const lines = readFileSync(path, 'utf8').split('\n').filter(line => line.trim() !== '');
  const header = splitCsvLine(lines[0]).map(column => column.trim());
  const index = Object.fromEntries(header.map((column, i) => [column, i]));
  const valueColumns = header.filter(column => column.startsWith('value_'));

  const rows = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const valid = Number(cells[index.valid]) === 1;
    const values = valueColumns.map(column => {
      const raw = cells[index[column]];

      return raw === undefined || raw.trim() === '' ? null : Number(raw);
    });

    rows.push({
      barIndex: Number(cells[index.bar_index]),
      timestamp: Number(cells[index.timestamp]),
      valid,
      values,
    });
  }

  return { rows, valueColumns };
}

/* ------------------------------------------------------------------ */
/* Comparison                                                          */
/* ------------------------------------------------------------------ */

/** `true` when the two numbers agree within the prompt's tolerance. */
function valuesMatch(actual, expected) {
  if (actual === null || expected === null) {
    return actual === expected;
  }

  if (!Number.isFinite(actual) || !Number.isFinite(expected)) {
    return actual === expected;
  }

  const diff = Math.abs(actual - expected);

  if (diff <= ABS_TOL) {
    return true;
  }

  const scale = Math.max(Math.abs(actual), Math.abs(expected));

  return scale > 0 && diff / scale <= REL_TOL;
}

/**
 * Reinterprets a value printed from an unsigned 32-bit bit mask.
 *
 * `IndicatorDataEntryValue::Get<double>()` prints the raw bits as a signed
 * double, so a mask with bit 31 set shows up as a large negative number.
 */
function asUnsigned32(value) {
  if (value === null) {
    return null;
  }

  return value < 0 ? value + 4294967296 : value;
}

/** `true` when every value of the row is zero (or absent). */
function allZero(values) {
  return values.every(value => value === null || value === undefined || value === 0);
}

/**
 * Compares the exported rows with the recalculated series.
 *
 * `computed[i]` is the array of mode values for bar `i`, or `null` when the
 * indicator has no value for that bar yet.
 *
 * Two framework conventions are treated as observations rather than failures,
 * because they are how the framework reports warm-up bars and they do not
 * contradict the recalculated values:
 *
 *   - `zero-fill`: the framework's calculation buffers are zero-initialised, so
 *     a bar inside the warm-up window is exported as `valid = 1` with a value
 *     of `0` where MetaTrader would leave the bar empty.
 *   - `zero-invalid`: the opposite - an indicator whose `IsValidEntry()` rejects
 *     a zero value marks such a bar `valid = 0` even though the recalculated
 *     value is a legitimate `0`.
 *
 * Anything else is a real mismatch.
 */
function compareSeries(rows, computed, options = {}) {
  const { bitwise = false, verbose = false, validity = 'any' } = options;
  const mismatches = [];
  const observations = [];
  let validRows = 0;
  let comparedValues = 0;
  let maxAbsDiff = 0;
  let maxRelDiff = 0;
  let zeroFillBars = 0;
  let zeroInvalidBars = 0;

  // `all` mirrors an indicator whose `IsValidEntry()` rejects a zero line (e.g.
  // `IsGt<double>(0)`); `any` mirrors one that only checks a range, which
  // accepts the zero-filled warm-up of a slower line.
  const hasValueOf = expected =>
    expected !== null &&
    expected !== undefined &&
    (validity === 'all'
      ? expected.every(value => value !== null && value !== undefined)
      : expected.some(value => value !== null && value !== undefined));

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const expected = computed[i] === undefined ? null : computed[i];
    const hasValue = hasValueOf(expected);

    if (row.valid !== hasValue) {
      const csvZero = allZero(row.values);
      const calcZero = hasValue && allZero(expected);

      if (row.valid && !hasValue && csvZero) {
        // Framework zero-filled the warm-up bar instead of leaving it empty.
        zeroFillBars++;
        continue;
      }

      if (!row.valid && hasValue && calcZero) {
        // Framework rejects a legitimate zero value.
        zeroInvalidBars++;
        continue;
      }

      if (mismatches.length < MAX_KEPT_MISMATCHES) {
        mismatches.push({
          barIndex: row.barIndex,
          timestamp: row.timestamp,
          kind: 'validity',
          detail:
            `CSV valid=${row.valid ? 1 : 0} ` +
            `(values ${row.values.map(value => (value === null ? '-' : value)).join(',') || 'none'}), ` +
            `recalculated ${hasValue ? `has a value (${expected.join(',')})` : 'has none'}`,
        });
      }

      continue;
    }

    if (!row.valid) {
      continue;
    }
    validRows++;

    const modeCount = Math.max(row.values.length, expected.length);

    for (let mode = 0; mode < modeCount; mode++) {
      const csvValue = row.values[mode] === undefined ? null : row.values[mode];
      const calcValue = expected[mode] === undefined ? null : expected[mode];

      if (csvValue === 0 && (calcValue === null || calcValue === undefined)) {
        // The framework's buffer for this mode is still zero-filled.
        zeroFillBars++;
        continue;
      }

      const left = bitwise ? asUnsigned32(csvValue) : csvValue;
      const right = bitwise ? asUnsigned32(calcValue) : calcValue;

      comparedValues++;

      if (valuesMatch(left, right)) {
        if (left !== null && right !== null) {
          const diff = Math.abs(left - right);
          const scale = Math.max(Math.abs(left), Math.abs(right));

          maxAbsDiff = Math.max(maxAbsDiff, diff);

          if (scale > 0) {
            maxRelDiff = Math.max(maxRelDiff, diff / scale);
          }
        }

        continue;
      }

      if (mismatches.length < MAX_KEPT_MISMATCHES) {
        mismatches.push({
          barIndex: row.barIndex,
          timestamp: row.timestamp,
          kind: 'value',
          mode,
          csv: csvValue,
          calculated: calcValue,
          absDiff: left !== null && right !== null ? Math.abs(left - right) : null,
        });
      }
    }
  }

  if (zeroFillBars > 0) {
    observations.push(
      `${zeroFillBars} warm-up bar(s) exported as valid with a zero value ` +
        '(framework buffers are zero-initialised; MetaTrader leaves them empty)',
    );
  }

  if (zeroInvalidBars > 0) {
    observations.push(
      `${zeroInvalidBars} bar(s) exported as invalid although the recalculated value is 0 ` +
        '(the indicator rejects a zero value in IsValidEntry())',
    );
  }

  return {
    passed: mismatches.length === 0,
    validRows,
    comparedValues,
    maxAbsDiff,
    maxRelDiff,
    zeroFillBars,
    zeroInvalidBars,
    mismatches,
    observations,
    verbose,
  };
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

function main() {
  const args = process.argv.slice(2);
  const jsonIndex = args.indexOf('--json');
  const jsonPath = jsonIndex !== -1 ? args[jsonIndex + 1] : null;
  const verbose = args.includes('--verbose');

  // Everything that is not a flag (or the value of `--json`) is a name filter.
  const filters = args.filter(
    (arg, index) => !arg.startsWith('--') && (jsonIndex === -1 || index !== jsonIndex + 1),
  );

  const prompts = discoverPrompts().filter(prompt =>
    filters.length === 0 ? true : filters.some(filter => prompt.indicator.includes(filter)),
  );

  const report = {
    generatedAt: new Date().toISOString(),
    tolerance: { absolute: ABS_TOL, relative: REL_TOL },
    indicators: {},
  };

  let totalScenarios = 0;
  let passedScenarios = 0;
  let skippedScenarios = 0;

  for (const prompt of prompts) {
    const meta = parsePrompt(prompt.path);
    const indicator = meta.frameworkClass || prompt.indicator;
    const base = prompt.name.replace(/\.bars-prompt\.md$/, '');
    const inputPath = join(prompt.dir, `${base}.bars-input.csv`);
    const outputPath = join(prompt.dir, `${base}.bars-output.csv`);

    const entry = (report.indicators[indicator] ||= {
      indicator,
      mtIndicator: meta.mtIndicator,
      mtFunction: meta.mtFunction,
      // Whether the output is a bit mask rather than a price-derived number.
      bitwise: false,
      scenarios: [],
    });

    const scenarioRecord = {
      // `Indi_MA` prompts have no `Scenario:` line, so fall back to the file
      // name, which always carries the scenario number and the MA method.
      scenario: meta.scenario || describeScenarioFromFileName(base),
      params: meta.params,
      prompt: prompt.path.slice(ROOT.length + 1),
      status: 'skipped',
      reason: null,
    };

    entry.scenarios.push(scenarioRecord);
    totalScenarios++;

    if (!existsSync(inputPath) || !existsSync(outputPath)) {
      scenarioRecord.reason = 'missing CSV export';
      skippedScenarios++;
      continue;
    }

    const reference = resolveReference(indicator);

    if (!reference) {
      scenarioRecord.reason = 'no independent reference implementation';
      skippedScenarios++;
      continue;
    }

    let bars;
    let output;

    try {
      bars = readInputCsv(inputPath);
      output = readOutputCsv(outputPath);
    } catch (error) {
      scenarioRecord.reason = `CSV read failed: ${error.message}`;
      skippedScenarios++;
      continue;
    }

    const params = parseParams(meta.params);
    let computed;

    try {
      computed = reference.compute(bars, params, meta);
    } catch (error) {
      scenarioRecord.reason = `reference threw: ${error.message}`;
      skippedScenarios++;
      continue;
    }

    if (!Array.isArray(computed)) {
      scenarioRecord.reason = 'reference returned no series';
      skippedScenarios++;
      continue;
    }

    entry.bitwise = Boolean(reference.bitwise);

    const result = compareSeries(output.rows, computed, {
      bitwise: Boolean(reference.bitwise),
      validity: reference.validity,
      verbose,
    });

    scenarioRecord.status = result.passed ? 'pass' : 'fail';
    scenarioRecord.validRows = result.validRows;
    scenarioRecord.comparedValues = result.comparedValues;
    scenarioRecord.maxAbsDiff = result.maxAbsDiff;
    scenarioRecord.maxRelDiff = result.maxRelDiff;
    scenarioRecord.zeroFillBars = result.zeroFillBars;
    scenarioRecord.zeroInvalidBars = result.zeroInvalidBars;
    scenarioRecord.observations = result.observations;
    scenarioRecord.mismatchCount = result.mismatches.length;
    scenarioRecord.mismatches = result.mismatches;

    if (result.passed) {
      passedScenarios++;
    }
  }

  /* Console summary. */

  const lines = [];

  for (const entry of Object.values(report.indicators)) {
    const failed = entry.scenarios.filter(scenario => scenario.status === 'fail');
    const skipped = entry.scenarios.filter(scenario => scenario.status === 'skipped');
    const passed = entry.scenarios.filter(scenario => scenario.status === 'pass');
    const status = failed.length > 0 ? 'FAIL' : skipped.length === entry.scenarios.length ? 'SKIP' : 'PASS';

    lines.push(
      `${status.padEnd(4)} ${entry.indicator.padEnd(24)} ` +
        `${passed.length}/${entry.scenarios.length} scenarios` +
        (skipped.length ? `, ${skipped.length} skipped` : '') +
        (failed.length ? `, ${failed.length} failed` : ''),
    );

    for (const scenario of entry.scenarios) {
      if (scenario.status === 'fail') {
        lines.push(
          `       scenario ${scenario.scenario}: ${scenario.mismatchCount} mismatch(es), ` +
            `max abs ${scenario.maxAbsDiff?.toExponential(2)}, max rel ${scenario.maxRelDiff?.toExponential(2)}`,
        );

        if (verbose) {
          for (const mismatch of scenario.mismatches) {
            if (mismatch.kind === 'validity') {
              lines.push(`         bar ${mismatch.barIndex}: ${mismatch.detail}`);
            } else {
              lines.push(
                `         bar ${mismatch.barIndex} mode ${mismatch.mode}: ` +
                  `csv ${mismatch.csv} vs calc ${mismatch.calculated} (abs ${mismatch.absDiff?.toExponential(2)})`,
              );
            }
          }
        }
      } else if (scenario.status === 'skipped' && verbose) {
        lines.push(`       scenario ${scenario.scenario}: skipped - ${scenario.reason}`);
      }

      if (verbose && scenario.observations) {
        for (const observation of scenario.observations) {
          lines.push(`       scenario ${scenario.scenario}: note - ${observation}`);
        }
      }
    }
  }

  console.log(lines.join('\n'));
  console.log(
    `\n${passedScenarios}/${totalScenarios} scenarios verified, ` +
      `${totalScenarios - passedScenarios - skippedScenarios} failed, ${skippedScenarios} skipped.`,
  );

  if (jsonPath) {
    writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`Report written to ${jsonPath}`);
  }

  process.exitCode = passedScenarios === totalScenarios ? 0 : 1;
}

main();
