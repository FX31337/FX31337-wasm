#!/usr/bin/env node
/**
 * Generates `scripts/verifyPatterns.generated.mjs` from the framework's own
 * pattern definitions.
 *
 * `Indi_Pattern` and `Indi_Candle` report a bit mask of the candlestick patterns
 * that match a bar, and the rules live in `Pattern.struct.h` as one `switch`
 * case per pattern. Re-typing 199 rules by hand would be both slow and
 * error-prone, so this script reads the C++ source and emits the equivalent
 * JavaScript.
 *
 * The translation is deliberately literal: it only rewrites the handful of
 * constructs the rules use (`_c[N].Method()`, `fabs`/`fmax`/`fmin`, and the
 * nested `CheckPattern()` calls), so the generated code stays a faithful copy of
 * the framework's logic.
 *
 * Usage: node scripts/generatePatternReferences.mjs
 */

import { readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'src/classes/Platform/Chart/Pattern.struct.h');
const ENUMS = join(ROOT, 'src/classes/Platform/Chart/Pattern.enum.h');
const OUTPUT = join(ROOT, 'scripts/verifyPatterns.generated.mjs');

/** Extracts the body of `struct PatternCandle<N> { ... };`. */
function structBody(text, count) {
  const start = text.indexOf(`struct PatternCandle${count} : PatternCandle {`);

  if (start === -1) {
    throw new Error(`PatternCandle${count} not found`);
  }

  const end = text.indexOf('\n};', start);

  return text.slice(start, end);
}

/**
 * Extracts `{ name: 'expression' }` for every `case PATTERN_<N>CANDLE_<NAME>:`
 * that ends in a `return`.
 *
 * A case without a `return` falls through to the next one in C++, so the
 * expression of the following case is reused - that is exactly what the
 * compiler does, and it keeps the generated table faithful.
 */
function extractRules(body, count) {
  const rules = {};
  const casePattern = new RegExp(`case PATTERN_${count}CANDLE_([A-Z0-9_]+):`, 'g');
  const matches = [...body.matchAll(casePattern)];

  for (let i = 0; i < matches.length; i++) {
    const name = matches[i][1];
    const from = matches[i].index + matches[i][0].length;
    const to = i + 1 < matches.length ? matches[i + 1].index : body.length;
    const chunk = body.slice(from, to);
    const returned = chunk.match(/return\s+([^;]+);/);

    if (!returned) {
      // Falls through to the next case; resolved in the second pass below.
      rules[name] = null;
      continue;
    }

    rules[name] = returned[1].replace(/\s+/g, ' ').trim();
  }

  // Resolve fall-through cases to the expression of the next case that returns.
  const names = Object.keys(rules);

  for (let i = names.length - 1; i >= 0; i--) {
    if (rules[names[i]] === null) {
      rules[names[i]] = i + 1 < names.length ? rules[names[i + 1]] : 'false';
    }
  }

  return rules;
}

/**
 * Maps a `BarOHLC` accessor to the JavaScript equivalent.
 *
 * Plain fields stay properties (`GetClose()` -> `.close`), everything else
 * becomes a method call on the wrapper object defined in
 * `scripts/verifyReferences.mjs`.
 */
const ACCESSORS = {
  GetClose: 'close',
  GetOpen: 'open',
  GetHigh: 'high',
  GetLow: 'low',
  GetTime: 'time',
  GetBody: 'body()',
  GetBodyAbs: 'bodyAbs()',
  GetBodyInPct: 'bodyInPct()',
  GetChangeInPct: 'changeInPct()',
  GetMaxOC: 'maxOC()',
  GetMedian: 'median()',
  GetMinOC: 'minOC()',
  GetPivot: 'pivot()',
  GetPivotDeMark: 'pivotDeMark()',
  GetPivotWithOpen: 'pivotWithOpen()',
  GetTypical: 'typical()',
  GetType: 'type()',
  GetWeighted: 'weighted()',
  GetWickLower: 'wickLower()',
  GetWickLowerInPct: 'wickLowerInPct()',
  GetWickUpper: 'wickUpper()',
  GetWickUpperInPct: 'wickUpperInPct()',
  GetWickSum: 'wickSum()',
  GetRange: 'range()',
  IsBear: 'isBear()',
  IsBull: 'isBull()',
};

/** Rewrites a C++ rule expression into its JavaScript equivalent. */
function toJavaScript(expression, count) {
  let result = expression;

  // Nested pattern checks become calls into the same table.
  result = result.replace(
    new RegExp(`CheckPattern\\(PATTERN_${count}CANDLE_([A-Z0-9_]+), _c\\)`, 'g'),
    (_, name) => `check('${name}', c)`,
  );

  // The 4-candle rules reuse the 3-candle table through a local `_c3` object.
  result = result.replace(
    /_c3\.CheckPattern\(PATTERN_3CANDLE_([A-Z0-9_]+), _c\)/g,
    (_, name) => `check3('${name}', c)`,
  );

  // The single-candle rules take the bar directly (`_c`), the others a window
  // in which `_c[0]` is the newest bar.
  const bar = count === 1 ? '_c' : '_c\\[(\\d+)\\]';

  // `GetPivotWithOpen(_c[N].open)` takes an explicit open price.
  result = result.replace(
    new RegExp(`${bar}\\.GetPivotWithOpen\\(_c\\[(\\d+)\\]\\.open\\)`, 'g'),
    (...args) => {
      const index = count === 1 ? 0 : Number(args[1]);
      const arg = count === 1 ? Number(args[1]) : Number(args[2]);

      return `c[${index}].pivotWithOpen(c[${arg}].open)`;
    },
  );

  // Every other accessor.
  for (const [cpp, js] of Object.entries(ACCESSORS)) {
    result = result.replace(new RegExp(`${bar}\\.${cpp}\\(\\)`, 'g'), (...args) => {
      const index = count === 1 ? 0 : Number(args[1]);

      return `c[${index}].${js}`;
    });
  }

  // Plain field access: `_c[0].close` -> `c[0].close`.
  result = result.replace(/_c\[(\d+)\]\./g, 'c[$1].');

  // Math helpers. `fmax3`/`fmin3` are macros in `Math.define.h`
  // (`fmax3(a, b, c)` is `fmax(fmax(a, b), c)`), so they map to the small
  // helpers emitted at the top of the generated module.
  result = result.replace(/\bfabs\(/g, 'Math.abs(');
  result = result.replace(/\bfmax\(/g, 'Math.max(');
  result = result.replace(/\bfmin\(/g, 'Math.min(');

  return result;
}

/** Reads the bit value of every pattern from the enum header. */
function extractBits(text, count) {
  const bits = {};
  const pattern = new RegExp(`PATTERN_${count}CANDLE_([A-Z0-9_]+) = 1 << (\\d+)`, 'g');

  for (const match of text.matchAll(pattern)) {
    bits[match[1]] = Number(match[2]);
  }

  return bits;
}

const structText = readFileSync(SOURCE, 'utf8');
const enumText = readFileSync(ENUMS, 'utf8');

const sections = [];

for (const count of [1, 2, 3, 4, 5]) {
  const rules = extractRules(structBody(structText, count), count);
  const bits = extractBits(enumText, count);
  const entries = Object.entries(rules)
    .filter(([name]) => name !== 'NONE')
    .map(([name, expression]) => {
      const bit = bits[name];

      if (bit === undefined) {
        throw new Error(`no bit for PATTERN_${count}CANDLE_${name}`);
      }

      return `  ${name}: { bit: ${bit}, test: (c, check, check3) => ${toJavaScript(expression, count)} },`;
    });

  sections.push(`/** ${count}-candle patterns. */\nexport const PATTERNS_${count} = {\n${entries.join('\n')}\n};`);
}

const header = `/**
 * Candlestick pattern rules, generated from the framework's own definitions.
 *
 * DO NOT EDIT BY HAND - run \`node scripts/generatePatternReferences.mjs\`
 * instead. The rules are a literal translation of \`Pattern.struct.h\`, so the
 * verification compares the framework against the same definitions it uses.
 *
 * Every entry maps a pattern name to its bit in the output mask and a predicate
 * over the candle window (\`c[0]\` is the newest bar).
 */

/** \`fmax3()\` from \`Math.define.h\`: \`fmax(fmax(a, b), c)\`. */
const fmax3 = (a, b, c) => Math.max(Math.max(a, b), c);

/** \`fmin3()\` from \`Math.define.h\`: \`fmin(fmin(a, b), c)\`. */
const fmin3 = (a, b, c) => Math.min(Math.min(a, b), c);

`;

writeFileSync(OUTPUT, header + sections.join('\n\n') + '\n');
console.log(`Wrote ${OUTPUT}`);
