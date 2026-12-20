/**
 * Compiles and runs the C++ indicator test scenarios.
 *
 * A test scenario is a `<indicator_name>.test.cpp` file that has a matching
 * `<indicator_name>.test.expected.h` file next to it. Such tests feed the tick
 * data from `src/classes/Indicators/tests/Indicators.test.input-ticks.csv`
 * through the `Tester` class and compare the indicator's output against the
 * expected results, so they are the only ones that actually verify behaviour
 * (the remaining `*.test.cpp` files only check that the code compiles).
 *
 * The script does not touch the main Emscripten build: every test is compiled
 * into a temporary directory and executed right away.
 *
 * Usage:
 *   node scripts/test.mjs                     # compile and run all test scenarios
 *   node scripts/test.mjs Indi_RSI            # only tests whose path matches the filter
 *   node scripts/test.mjs --comprehensive     # also export the per-scenario
 *                                             # `Indi_<name>.test.scenario-*` files
 *
 * The `--comprehensive` flag is forwarded to every test binary, which then
 * writes the `*.bars-input.csv`, `*.bars-output.csv` and `*.bars-prompt.md`
 * files next to the test source. Without it, the tests only compare the values
 * and leave no generated files behind.
 *
 * Note that `npm run test --comprehensive` does not forward the flag to this
 * script (npm treats unknown flags as its own configuration), so use
 * `npm run test -- --comprehensive` instead. The flag is also picked up from
 * the `npm_config_comprehensive` environment variable, so both spellings work.
 */
import { spawnSync } from 'child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const buildDir = join(root, '.test-build');

const CXX = process.env.CXX || 'g++';
const CXXFLAGS = ['-std=c++17', '-w', '-O0'];

// Arguments passed to the script. `--comprehensive` may also arrive through the
// environment when npm is invoked as `npm run test --comprehensive`.
const args = process.argv.slice(2);
const comprehensive =
  args.includes('--comprehensive') || process.env.npm_config_comprehensive === 'true';

// Everything which is not a flag is treated as a path filter.
const filter = args.find(arg => !arg.startsWith('--')) || '';

/** Recursively collects files matching the given predicate. */
function walk(dir, predicate, out = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      walk(path, predicate, out);
    } else if (predicate(path)) {
      out.push(path);
    }
  }
  return out;
}

/** Returns the test scenarios: `*.test.cpp` files with matching expected headers. */
function findScenarios() {
  return walk(src, path => path.endsWith('.test.cpp'))
    .filter(path => {
      const base = path.replace(/\.test\.cpp$/, '');
      // A scenario either has a single `<name>.test.expected.h` or one header
      // per scenario (`<name>.test.scenario-<n>.expected.h`).
      return existsSync(`${base}.test.expected.h`) || existsSync(`${base}.test.scenario-1.expected.h`);
    })
    .filter(path => !filter || relative(root, path).includes(filter))
    .sort();
}

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', ...options });
}

const scenarios = findScenarios();

if (scenarios.length === 0) {
  console.error(filter ? `No test scenarios matched "${filter}".` : 'No test scenarios found.');
  process.exit(1);
}

rmSync(buildDir, { recursive: true, force: true });
mkdirSync(buildDir, { recursive: true });

console.log(`Running ${scenarios.length} indicator test scenario(s) with ${CXX}.`);

if (comprehensive) {
  console.log('Comprehensive mode: the per-scenario export files will be written.');
}

console.log('');

const failures = [];

for (const source of scenarios) {
  const name = relative(src, source).replace(/\.test\.cpp$/, '');
  const binary = join(buildDir, name.replace(/[\\/]/g, '_'));

  process.stdout.write(`  ${name} ... `);

  const compile = run(CXX, [...CXXFLAGS, source, '-o', binary], { cwd: dirname(source) });

  if (compile.status !== 0) {
    console.log('COMPILE FAILED');
    console.log((compile.stderr || compile.stdout || '').trim());
    failures.push({ name, reason: 'compile' });
    continue;
  }

  const execute = run(binary, [], {
    cwd: dirname(source),
    env: comprehensive ? { ...process.env, INDI_TEST_COMPREHENSIVE: '1' } : process.env,
  });

  if (execute.status !== 0) {
    console.log('FAILED');
    console.log((execute.stdout || '').trim());
    console.log((execute.stderr || '').trim());
    failures.push({ name, reason: 'run' });
    continue;
  }

  console.log('OK');
}

rmSync(buildDir, { recursive: true, force: true });

console.log('');

if (failures.length > 0) {
  console.error(`${failures.length} of ${scenarios.length} test scenario(s) failed:`);
  for (const failure of failures) {
    console.error(`  - ${failure.name} (${failure.reason})`);
  }
  process.exit(1);
}

console.log(`All ${scenarios.length} test scenario(s) passed.`);
