/**
 * Generates the C++ test data from the tick CSV files.
 *
 * Produces:
 *   - src/classes/Indicators/tests/Indicators.test.input-ticks.csv
 *       The ticks joined from `tests/data/*_ticks.csv` (sorted by name) and
 *       ordered by their timestamp. This single file is the input for every
 *       indicator test scenario (see `IndicatorTestTicks.h`).
 *   - src/classes/Indicators/<group>/tests/<indicator>.test.expected.h
 *       The expected values per bar for every indicator covered by a test
 *       scenario (see `INDICATOR_SPECS` in `indicatorReferences.mjs`).
 *
 * The expected values follow the algorithms MetaTrader uses for the matching
 * indicators, so they describe what MetaTrader would produce for the test bars.
 * See `indicatorReferences.mjs` for the implementations.
 *
 * Usage:
 *   node scripts/generateTestData.mjs
 */
import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

import { computeMaSeries, INDICATOR_SPECS, MA_METHODS, MA_SCENARIOS, shiftSeries, toFloat32 } from './indicatorReferences.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = join(root, 'tests', 'data');
const ticksCsv = join(root, 'src', 'classes', 'Indicators', 'tests', 'Indicators.test.input-ticks.csv');

const LICENSE = `//+------------------------------------------------------------------+
//|                                                EA31337 framework |
//|                                 Copyright 2016-2026, EA31337 Ltd |
//|                                        https://ea31337.github.io |
//+------------------------------------------------------------------+

/*
 *  This file is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU General Public License as published by
 *  the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU General Public License for more details.
 *
 *  You should have received a copy of the GNU General Public License
 *  along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
`;

/**
 * Parses a MetaTrader date ("YYYY.MM.DD HH:MM:SS.mmm", UTC) into milliseconds.
 */
function parseTickTime(value) {
  const match = /^(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})$/.exec(value.trim());

  if (!match) {
    return null;
  }

  const [, year, month, day, hour, minute, second, millis] = match.map(Number);

  return Date.UTC(year, month - 1, day, hour, minute, second, millis);
}

/** Reads all tick CSV files (sorted by name) and returns the ticks ordered by time. */
function readTicks() {
  const files = readdirSync(dataDir)
    .filter(name => name.endsWith('_ticks.csv'))
    .sort();

  const ticks = [];

  for (const file of files) {
    const content = readFileSync(join(dataDir, file), 'utf8');

    for (const line of content.split('\n')) {
      const trimmed = line.trim();

      if (!trimmed) {
        continue;
      }

      const parts = trimmed.split(',');

      if (parts.length < 5) {
        continue;
      }

      const timeMs = parseTickTime(parts[0]);

      if (timeMs === null) {
        continue;
      }

      // CSV columns: Date,Bid,Ask,Volume,Spread.
      ticks.push({
        timeMs,
        date: parts[0].trim(),
        bid: Number(parts[1]),
        ask: Number(parts[2]),
        volume: parts[3].trim(),
        spread: parts[4].trim(),
      });
    }
  }

  ticks.sort((a, b) => a.timeMs - b.timeMs);

  return { files, ticks };
}

/**
 * Aggregates ticks into M1 bars.
 *
 * Mirrors the framework's candle provider: the tick time is truncated to
 * seconds and the open/close follow the first/last tick of the minute. Prices
 * are kept in double precision, so the bars (and the RSI calculated from them)
 * match what MetaTrader would produce.
 */
function aggregateBars(ticks) {
  const bars = new Map();

  for (const tick of ticks) {
    const timeSec = Math.floor(tick.timeMs / 1000);
    const price = tick.bid;
    const start = Math.floor(timeSec / 60) * 60;

    let bar = bars.get(start);

    if (!bar) {
      bar = {
        timestamp: start,
        open: price,
        high: price,
        low: price,
        close: price,
        openTime: timeSec,
        closeTime: timeSec,
        volume: 1,
      };
      bars.set(start, bar);
      continue;
    }

    if (timeSec < bar.openTime) {
      bar.openTime = timeSec;
      bar.open = price;
    }

    if (timeSec > bar.closeTime) {
      bar.closeTime = timeSec;
      bar.close = price;
    }

    bar.high = Math.max(bar.high, price);
    bar.low = Math.min(bar.low, price);
    bar.volume++;
  }

  return [...bars.values()].sort((a, b) => a.timestamp - b.timestamp);
}

/** Formats a price with enough digits to round-trip a float32 value. */
function formatPrice(value) {
  return value.toFixed(5);
}

/**
 * Writes the single ticks CSV file used by every indicator test scenario.
 *
 * The file keeps the format of the source files in `tests/data/`
 * (`Date,Bid,Ask,Volume,Spread`, no header row), so it can be inspected and
 * compared with them directly. The ticks are ordered by their timestamp, which
 * is what `Indi_TickProvider::Feed()` expects.
 */
function writeTicksCsv(files, ticks) {
  const lines = [
    '# Ticks used as the input for every indicator test scenario.',
    '#',
    '# Source CSV format (no header row): Date,Bid,Ask,Volume,Spread',
    '# Date format: YYYY.MM.DD HH:MM:SS.mmm (UTC)',
    '#',
    '# Generated by `scripts/generateTestData.mjs` from:',
    ...files.map(file => `#   - tests/data/${file}`),
  ];

  for (const tick of ticks) {
    lines.push(`${tick.date},${formatPrice(tick.bid)},${formatPrice(tick.ask)},${tick.volume},${tick.spread}`);
  }

  writeFileSync(ticksCsv, lines.join('\n') + '\n');
}

/** Formats a single expected value, or `0.0` when the mode has no value yet. */
function formatValue(value) {
  return value === null || !Number.isFinite(value) ? '0.0' : value.toFixed(8);
}

/**
 * Builds a `MakeExpectedEntry()` call, wrapping the values over several lines
 * when the call would not fit the project's 120-column limit.
 */
function formatEntry(timestamp, flags, modes, values) {
  const head = `    MakeExpectedEntry(${timestamp}, ${flags}, ${modes}, `;
  const single = `${head}${values.join(', ')}),`;

  if (single.length <= 120) {
    return single;
  }

  const lines = [`    MakeExpectedEntry(${timestamp}, ${flags}, ${modes},`];

  values.forEach((value, i) => {
    lines.push(`        ${value}${i === values.length - 1 ? '),' : ','}`);
  });

  return lines.join('\n');
}

/**
 * Writes the expected results header for a single indicator scenario.
 *
 * Every bar becomes one `MakeExpectedEntry()` call. Bars before the scenario's
 * warm-up are marked as invalid, which is what MetaTrader does (it leaves those
 * bars empty).
 *
 * Each scenario gets its own header (`<name>.test.scenario-<n>.expected.h`) and
 * its own array, so the test can include all of them and run every parameter
 * set.
 */
function writeExpectedHeader(spec, scenario, scenarioIndex, bars, results) {
  const suffix = `scenario-${scenarioIndex + 1}`;
  const path = join(root, 'src', 'classes', 'Indicators', spec.dir, 'tests',
                    `${spec.name}.test.${suffix}.expected.h`);
  const arrayName = `${spec.name.replace(/^Indi_/, 'indi_').toLowerCase()}_${suffix.replace(/-/g, '_')}_expected_results`;
  // Scenarios in `Indicators/tests/` are one directory shallower than the ones
  // grouped in `Indicators/<group>/tests/`.
  const includePrefix = spec.dir ? '../../../' : '../../';
  const lines = [LICENSE];

  lines.push(`
/**
 * @file
 * Expected results for ${spec.name} indicator tests (scenario ${scenarioIndex + 1}).
 *
 * The values follow MetaTrader's algorithm for this indicator, calculated over
 * the M1 bars aggregated from \`Indicators.test.input-ticks.csv\` with the
 * parameters:
 * ${scenario.params}.
 *
 * The first ${scenario.warmup} bar(s) do not have enough history to produce a value,
 * so they are marked as invalid. Timestamps are the bar open times (Unix
 * timestamp in seconds, UTC).
 *
 * Generated by \`scripts/generateTestData.mjs\`.
 */

#ifndef __MQL__
// Allows the preprocessor to include a header file when it is needed.
#pragma once
#endif

// Includes.
#include "${includePrefix}Indicator/IndicatorTest.h"

// Expected indicator results (PERIOD_M1, ${spec.modes} mode(s)).
IndicatorDataEntry ${arrayName}[] = {`);

  bars.forEach((bar, index) => {
    const values = results[index] || new Array(spec.modes).fill(null);

    if (index < scenario.warmup) {
      lines.push(`    MakeExpectedEntry(${bar.timestamp}, 0, ${spec.modes}, 0.0),  // Invalid: not enough bars yet.`);
      return;
    }

    lines.push(formatEntry(bar.timestamp, 'INDI_ENTRY_FLAG_IS_VALID', spec.modes, values.map(formatValue)));
  });

  lines.push(`};

#ifndef __MQL__
// Number of entries in the expected results array.
const int ${arrayName}_count =
    (int)(sizeof(${arrayName}) / sizeof(${arrayName}[0]));
#endif
`);

  writeFileSync(path, lines.join('\n'));

  return path;
}

/**
 * Writes the expected results header for one Indi_MA scenario.
 *
 * The indicator exposes a single value per bar, so there is one array per
 * averaging method. Every scenario gets its own header, so the test can include
 * all of them and run every parameter set.
 */
function writeMaExpectedHeader(scenario, scenarioIndex, bars, maResults) {
  const suffix = `scenario-${scenarioIndex + 1}`;
  const path = join(root, 'src', 'classes', 'Indicators', 'Price', 'tests',
                    `Indi_MA.test.${suffix}.expected.h`);
  const lines = [LICENSE];

  lines.push(`
/**
 * @file
 * Expected results for Indi_MA indicator tests (scenario ${scenarioIndex + 1}).
 *
 * The values follow MetaTrader's iMA() calculated over the M1 bars aggregated
 * from \`Indicators.test.input-ticks.csv\` with the parameters:
 * ${scenario.params}.
 *
 * There is one array per averaging method, because the indicator exposes a
 * single value per bar. The first \`period - 1\` bars do not have enough history
 * to produce a value, so they are marked as invalid. Timestamps are the bar open
 * times (Unix timestamp in seconds, UTC).
 *
 * Generated by \`scripts/generateTestData.mjs\`.
 */

#ifndef __MQL__
// Allows the preprocessor to include a header file when it is needed.
#pragma once
#endif

// Includes.
#include "../../../Indicator/IndicatorTest.h"
`);

  for (const method of MA_METHODS) {
    const methodSuffix = method.replace(/^MODE_/, '').toLowerCase();
    const values = maResults[method];

    lines.push(`
// Expected indicator results for ${method} (PERIOD_M1, period = ${scenario.period}).
IndicatorDataEntry indi_ma_${suffix.replace(/-/g, '_')}_${methodSuffix}_expected_results[] = {`);

    bars.forEach((bar, index) => {
      const value = values[index] ? values[index][0] : null;

      if (value === null) {
        lines.push(`    MakeExpectedEntry(${bar.timestamp}, 0, 1, 0.0),  // Invalid: not enough bars yet.`);
      } else {
        lines.push(formatEntry(bar.timestamp, 'INDI_ENTRY_FLAG_IS_VALID', 1, [formatValue(value)]));
      }
    });

    lines.push(`};

#ifndef __MQL__
// Number of entries in the expected results array.
const int indi_ma_${suffix.replace(/-/g, '_')}_${methodSuffix}_expected_results_count =
    (int)(sizeof(indi_ma_${suffix.replace(/-/g, '_')}_${methodSuffix}_expected_results) /
          sizeof(indi_ma_${suffix.replace(/-/g, '_')}_${methodSuffix}_expected_results[0]));
#endif
`);
  }

  writeFileSync(path, lines.join('\n'));

  return path;
}

const { files, ticks } = readTicks();
const bars = aggregateBars(ticks);

// The framework keeps candle prices as float32, so the references must work on
// the same values to match the framework's output exactly.
const floatBars = bars.map(bar => ({
  o: toFloat32(bar.open),
  h: toFloat32(bar.high),
  l: toFloat32(bar.low),
  c: toFloat32(bar.close),
}));
const volume = bars.map(bar => bar.volume);

writeTicksCsv(files, ticks);

const written = [];

for (const spec of INDICATOR_SPECS) {
  spec.scenarios.forEach((scenario, scenarioIndex) => {
    const results = shiftSeries(scenario.compute(floatBars, volume), scenario.shift);
    written.push(writeExpectedHeader(spec, scenario, scenarioIndex, bars, results));
  });
}

for (const [scenarioIndex, scenario] of MA_SCENARIOS.entries()) {
  // The indicator's shift delays the output, so the reference series is moved
  // by the same number of bars.
  const results = Object.fromEntries(
      Object.entries(computeMaSeries(floatBars, scenario)).map(([method, series]) => [method, shiftSeries(series, scenario.shift)]));
  written.push(writeMaExpectedHeader(scenario, scenarioIndex, bars, results));
}

console.log(`Read ${files.length} CSV file(s): ${files.join(', ')}`);
console.log(`Ticks: ${ticks.length}, M1 bars: ${bars.length}.`);
console.log(`Wrote ${ticksCsv}`);
for (const path of written) {
  console.log(`Wrote ${path}`);
}
