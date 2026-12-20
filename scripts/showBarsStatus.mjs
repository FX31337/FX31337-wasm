#!/usr/bin/env node
/** Prints the per-scenario status of the indicators named on the command line. */
import { readFileSync } from 'fs';

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));

for (const name of process.argv.slice(3)) {
  const entry = report.indicators[name];

  if (!entry) {
    console.log(`${name}: MISSING`);
    continue;
  }

  console.log(
    `${name}: ` +
      entry.scenarios
        .map(scenario => `${scenario.scenario}=${scenario.status}${scenario.reason ? `(${scenario.reason})` : ''}`)
        .join(' | '),
  );
}
