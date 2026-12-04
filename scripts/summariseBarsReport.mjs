#!/usr/bin/env node
/** Summarises a report produced by `verifyBarsPrompts.mjs --json`. */
import { readFileSync } from 'fs';

const report = JSON.parse(readFileSync(process.argv[2], 'utf8'));

for (const [name, entry] of Object.entries(report.indicators)) {
  let value = 0;
  let validity = 0;
  let failed = 0;

  for (const scenario of entry.scenarios) {
    if (scenario.status !== 'fail') {
      continue;
    }

    failed++;

    for (const mismatch of scenario.mismatches) {
      if (mismatch.kind === 'value') {
        value++;
      } else {
        validity++;
      }
    }
  }

  if (value || validity) {
    console.log(`${name.padEnd(24)} failed=${failed} value=${value} validity=${validity}`);
  }
}
