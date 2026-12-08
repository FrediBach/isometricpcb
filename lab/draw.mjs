#!/usr/bin/env node
/**
 * Draw lab: makes boards from pictures with the real pipeline and writes the SVG, a PNG of the
 * sheet at true pen width, close-ups and a line of numbers per drawing to lab/out/<name>/.
 *
 *   npm run draw                                     the lab pictures with the defaults
 *   npm run draw -- --images astronaut --set zoom=4,bearing=0
 *   npm run draw -- --closeups 210,150,60            close-ups: centre x, y and width, mm
 */
import { mkdirSync, writeFileSync, readdirSync } from 'node:fs';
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
const name = opt('name', 'latest');
const outDir = path.join(here, 'out', name);
mkdirSync(outDir, { recursive: true });
const parse = (v) => (v === 'true' ? true : v === 'false' ? false : Number.isFinite(Number(v)) && v !== '' ? Number(v) : v);
const more = Object.fromEntries((opt('set', '') || '').split(',').filter(Boolean).map((kv) => kv.split('=')).map(([k, v]) => [k, parse(v)]));
const closeups = (opt('closeups', '') || '').split(';').filter(Boolean).map((c) => c.split(',').map(Number));
const dir = opt('dir', path.join(here, 'images'));
const images = (opt('images', '') || readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).join(',')).split(',');

const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, resolve: { alias: { '@': path.join(root, 'src') } } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const lab = await runner.import(path.join(here, 'lab.ts'));
for (const image of images) {
  const pic = lab.pictureFile(path.join(dir, `${image}.png`), image);
  const r = lab.drawPicture(pic, more, closeups);
  writeFileSync(path.join(outDir, `${image}.svg`), r.svg);
  writeFileSync(path.join(outDir, `${image}.png`), r.sheet);
  writeFileSync(path.join(outDir, `${image}-plan.png`), r.plan);
  writeFileSync(path.join(outDir, `${image}-squint.png`), r.squint);
  r.closeups.forEach((b, i) => writeFileSync(path.join(outDir, `${image}-close-${i + 1}.png`), b));
  const ink = Object.entries(r.ink).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
  console.log(`${image}: ${Math.round(r.ms)} ms, likeness ${(r.likeness * 100).toFixed(1)}, ssim ${r.ssim.toFixed(3)}, ${JSON.stringify(r.counts)}, board ${(r.scene.board.hw * 2).toFixed(0)}×${(r.scene.board.hh * 2).toFixed(0)} mm\n  ink: ${ink}`);
}
await runner.close();
await server.close();
