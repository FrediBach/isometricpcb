#!/usr/bin/env node
/**
 * Paint a finished SVG (as the app downloads it, or as the tests write to test/out) into a PNG at
 * true pen width, to look at outside the browser: npm run view -- test/out/astronaut.svg [px per mm]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, createServerModuleRunner } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const [file, ppmArg] = process.argv.slice(2);
if (!file) throw new Error('Name an SVG file');
const svg = readFileSync(file, 'utf8');
const [, w, h] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
const pens = [], colours = [];
let nib = 0.35;
for (const m of svg.matchAll(/<g [^>]*stroke="(#[0-9a-f]{6})" stroke-width="([\d.]+)"[^>]*>([\s\S]*?)<\/g>/gi)) {
  colours.push(m[1]);
  nib = Number(m[2]);
  const lines = [];
  for (const d of m[3].matchAll(/ d="([^"]+)"/g)) {
    const t = /transform="translate\(([-\d.]+) ([-\d.]+)\)"/.exec(d.input.slice(Math.max(0, d.index - 120), d.index));
    void t;
    for (const sub of d[1].split('M').filter(Boolean)) lines.push(sub.split('L').flatMap((p) => p.trim().split(/\s+/).map(Number)));
  }
  pens.push(lines);
}
const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, resolve: { alias: { '@': path.join(root, 'src') } } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const { paint } = await runner.import(path.join(here, 'png.ts'));
const out = file.replace(/\.svg$/, '.png');
writeFileSync(out, paint(pens, colours, nib, Number(ppmArg ?? 4), [0, 0, Number(w), Number(h)]));
console.log(out);
await runner.close();
await server.close();
