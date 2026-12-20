#!/usr/bin/env node
/**
 * Ad-hoc calibration helper: prints the first few valid CSV rows next to the
 * recalculated values, so the shape of a mismatch is obvious at a glance.
 */
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import { resolveReference } from './verifyReferences.mjs';

const root = '/home/mx/ea/fx/FX31337-wasm';
const indicators = process.argv.slice(2);

for (const indicator of indicators) {
  const prompts = execSync(`find src -name '${indicator}.test.scenario-1*.bars-prompt.md'`, {
    cwd: root,
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .filter(Boolean);

  for (const promptPath of prompts) {
    const text = readFileSync(`${root}/${promptPath}`, 'utf8');
    const field = label => {
      const m = text.match(new RegExp(`^- ${label}: (.*)$`, 'm'));
      return m ? m[1].trim() : null;
    };

    const params = {};
    for (const chunk of (field('Parameters used in this test') || '').split(',')) {
      const eq = chunk.indexOf('=');
      if (eq === -1) continue;
      const key = chunk.slice(0, eq).trim();
      const raw = chunk.slice(eq + 1).trim();
      const num = Number(raw);
      params[key] = raw !== '' && Number.isFinite(num) ? num : raw;
    }

    const base = promptPath.replace(/\.bars-prompt\.md$/, '');
    const inLines = readFileSync(`${root}/${base}.bars-input.csv`, 'utf8').trim().split('\n');
    const outLines = readFileSync(`${root}/${base}.bars-output.csv`, 'utf8').trim().split('\n');

    const bars = inLines.slice(1).map(line => {
      const c = line.split(',');
      return {
        open: Math.fround(+c[3]), high: Math.fround(+c[4]), low: Math.fround(+c[5]),
        close: Math.fround(+c[6]), volume: +c[7], tickVolume: +c[8],
      };
    });
    const rows = outLines.slice(1).map(line => {
      const c = line.split(',');
      return { valid: +c[3] === 1, values: c.slice(4).map(v => (v.trim() === '' ? null : +v)) };
    });

    const computed = resolveReference(indicator).compute(bars, params, {});
    const firstValid = rows.findIndex(r => r.valid);

    console.log(`\n=== ${indicator} :: ${base.split('/').pop()} ===`);
    console.log(`params: ${field('Parameters used in this test')}`);
    console.log(`first valid CSV bar: ${firstValid}`);

    let shown = 0;
    for (let i = firstValid; i < rows.length && shown < 4; i++) {
      if (!rows[i].valid) continue;
      console.log(`  bar ${String(i).padStart(3)} csv=${JSON.stringify(rows[i].values)}`);
      console.log(`          calc=${JSON.stringify(computed[i])}`);
      shown++;
    }
  }
}
