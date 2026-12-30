// Motion figures from a browser test log to data.json:
//   gh run view <run> --log | node docs/echoview-v2.views/motion-budget/collect.mjs K1 "CI run <run>"
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
const [step, source] = process.argv.slice(2);
const log = readFileSync(0, 'utf8');
const bench = (name) => {
  const line = log.split('\n').findLast((l) => l.includes(`${name} {`));
  if (!line) throw new Error(`no "${name}" line in the log`);
  return JSON.parse(line.slice(line.indexOf('{')));
};
const ts = readFileSync(new URL('../../../src/slice/budget.ts', import.meta.url), 'utf8');
const budget = Object.fromEntries([...ts.matchAll(/^ {2}(\w+): ([\d_]+),/gm)].map(([, k, v]) => [k, Number(v.replaceAll('_', ''))]));
const file = new URL('data.json', import.meta.url);
let runs = [];
try {
  runs = JSON.parse(readFileSync(file, 'utf8')).runs.filter((r) => r.source !== source);
} catch { /* first run */ }
runs.push({ step, source, date: new Date().toISOString().slice(0, 10), playback: bench('playback bench'), loop: bench('loop bench'), moving: bench('moving probe bench') });
writeFileSync(file, `${JSON.stringify({ budget, runs }, null, 1)}\n`);
