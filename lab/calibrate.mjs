#!/usr/bin/env node
/**
 * Calibration lab: measures the tone each zone lays down at its emptiest and fullest at a run of
 * zooms, averaged over a few seeds, and with --write puts the table into src/materials.ts.
 *
 *   npm run calibrate                        print the table
 *   npm run calibrate -- --zooms 2,3 --seeds 2
 *   npm run calibrate -- --write
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, createServerModuleRunner } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const zooms = opt('zooms', '1,1.5,2,3,4.5,6,9').split(',').map(Number);
const seeds = Number(opt('seeds', '2'));
const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, resolve: { alias: { '@': path.join(root, 'src') } } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const lab = await runner.import(path.join(here, 'calibrate.ts'));
const circuits = argv.includes('--circuits');
const rows = [];
for (const zoom of zooms) {
  const zones = {};
  for (const [z, name] of lab.ZONES.entries()) {
    const at = (fill) => {
      let sum = 0;
      for (let s = 1; s <= seeds; s++) sum += lab.measure(z, fill, zoom, s, circuits ? { pour: false } : {});
      return Math.round((sum / seeds) * 1000) / 1000;
    };
    zones[name] = { light: at(0), dark: at(1) };
  }
  rows.push({ zoom, zones });
  console.log(`zoom ${zoom}: ${Object.entries(zones).map(([k, v]) => `${k} ${v.light.toFixed(2)}–${v.dark.toFixed(2)}`).join(', ')}`);
}
if (argv.includes('--write')) {
  const file = path.join(root, 'src', 'materials.ts');
  const src = readFileSync(file, 'utf8');
  const table = rows.map((r) => `  {\n    zoom: ${r.zoom},\n    zones: {\n${Object.entries(r.zones).map(([k, v]) => `      ${k}: { light: ${v.light}, dark: ${v.dark} },`).join('\n')}\n    },\n  },`).join('\n');
  const key = circuits ? 'STRUCTURE' : 'MATERIALS';
  const pattern = new RegExp('(export const ' + key + '[^=]*= \\[\\n)[\\s\\S]*?(\\n\\];)');
  writeFileSync(file, src.replace(pattern, `$1${table}$2`));
  console.log(`Wrote ${file}`);
}
await runner.close();
await server.close();
