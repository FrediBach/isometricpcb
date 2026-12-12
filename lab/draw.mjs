#!/usr/bin/env node
/**
 * Draw lab: makes boards from pictures with the real pipeline and writes the SVG, a PNG of the
 * sheet at true pen width, close-ups and a line of numbers per drawing to lab/out/<name>/.
 *
 *   npm run draw                                     the lab pictures with the defaults
 *   npm run draw -- --images astronaut --set zoom=4,bearing=0
 *   npm run draw -- --closeups 210,150,60            close-ups: centre x, y and width, mm
 *   npm run draw -- --motifs                         all the illustrated notes at plot size
 *   npm run draw -- --json '{"motif":{"mode":"auto"}}'    generate and site board art
 *   npm run draw -- --art logo.svg --set artLayer=silk   an SVG laid on the board as art
 *   npm run draw -- --json '{"partRules":[{"type":"chips","chance":3,"least":0,"most":99}]}'   settings as JSON, for lists
 *   npm run draw -- --baseline before               region figures against an earlier run's hatch-only tiles
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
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
const sampleOnly = argv.includes('--samples');
const packages = argv.includes('--packages');
const motifs = argv.includes('--motifs');
const circuits = argv.includes('--circuits');
const reportLinks = argv.includes('--routing-report');
const outDir = path.join(here, 'out', name);
mkdirSync(outDir, { recursive: true });
const parse = (v) => (v === 'true' ? true : v === 'false' ? false : Number.isFinite(Number(v)) && v !== '' ? Number(v) : v);
const more = { ...Object.fromEntries((opt('set', '') || '').split(',').filter(Boolean).map((kv) => kv.split('=')).map(([k, v]) => [k, parse(v)])), ...JSON.parse(opt('json', '{}')) };
const artFile = opt('art', '') ? path.resolve(opt('art', '')) : undefined;
const closeups = (opt('closeups', '') || '').split(';').filter(Boolean).map((c) => c.split(',').map(Number));
const dir = opt('dir', path.join(here, 'images'));
const regionFile = path.join(dir, 'regions.json');
const regionsOf = existsSync(regionFile) ? JSON.parse(readFileSync(regionFile, 'utf8')) : {};
const baseline = opt('baseline', '');
const images = (opt('images', '') || readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)).join(',')).split(',');

const server = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, resolve: { alias: { '@': path.join(root, 'src') } } });
const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
const lab = await runner.import(path.join(here, 'lab.ts'));
if (motifs) writeFileSync(path.join(outDir, 'motifs.png'), lab.motifSheet());
if (packages) {
  const { drawPackages } = await runner.import(path.join(here, 'packages.ts'));
  drawPackages(outDir);
}
if (sampleOnly) {
  const {samples,drawSample} = await runner.import(path.join(here,'samples.ts'));
  const tones=[];
  for(const recipe of samples()) for(const zoom of [1,4.55]) {
    const sample=drawSample(recipe,zoom);
    const file=path.join(outDir,recipe.name.replaceAll(' ','-')+'-'+zoom);
    writeFileSync(file+'.svg',sample.svg);
    writeFileSync(file+'.png',sample.sheet);
    tones.push({recipe:recipe.name,zoom,tone:sample.tone});
  }
  writeFileSync(path.join(outDir,'sample-tones.json'),JSON.stringify(tones,null,2));
}
for (const image of sampleOnly || packages || motifs ? [] : images) {
  const pic = lab.pictureFile(path.join(dir, `${image}.png`), image);
  const preset = image === 'typographic-art' || image === 'lines-wallpaper'
    ? { sheet: 'a3', landscape: true, bearing: 0, tilt: 70, zoom: image === 'typographic-art' ? 4.55 : 1, penWidth: 0.35, imageFit: 'fit', boardName: 'PCB' } : image === 'logo' ? { imagePreserveSpace: true } : {};
  const start = performance.now();
  const scene = lab.pictureScene(pic, { ...preset, ...more }, circuits, artFile, reportLinks);
  const layoutMs = performance.now() - start;
  const runs = scene.board.traces.map(({ pts }) => lab.polylineLength(pts));
  const traceRuns = { longestMm: runs.reduce((max, mm) => Math.max(max, mm), 0), over40mm: runs.filter(mm => mm >= 40).length };
  const board = scene.board;
  if (board.art?.motif) {
    const { frame, settings } = board.art.motif;
    const x = (frame[0] + frame[4]) / 2, y = (frame[1] + frame[5]) / 2;
    console.log(`${image} motif: ${settings.id} ${settings.variation + 1} at ${Math.round(scene.cam.sx(x, y))},${Math.round(scene.cam.sy(x, y, 0))} mm`);
  }
  const terminal = (k) => {
    const part = board.parts[board.pads[k].part];
    return part.ref + '.' + (part.pads.indexOf(k) + 1);
  };
  if (reportLinks) {
    const { completed, longLinks, corridors } = board.routingReport;
    const { attempted, blockedExitChecks, start, end } = longLinks;
    const names = (pair) => pair.map(terminal).sort();
    const corridorPairs = completed.slice(corridors.start, corridors.end).map(names);
    // Where each lane's midpoint lands on the sheet, mm, to aim close-ups at it.
    const corridorsAt = completed.slice(corridors.start, corridors.end).map(([a, b]) => {
      const x = (board.pads[a].x + board.pads[b].x) / 2, y = (board.pads[a].y + board.pads[b].y) / 2;
      return [Math.round(scene.cam.sx(x, y)), Math.round(scene.cam.sy(x, y, 0))];
    });
    const longPairs = completed.slice(start, end).map(names);
    const laterPairs = completed.slice(end).map(names);
    // One cause per try, the strongest of the two parts': no facing row, then no signal pin, then pins taken.
    const strongest = ['noFacingRow', 'noSignalPin', 'pinsTaken'];
    const withoutPins = corridors.withoutPins.map(({ parts, causes }) => ({
      parts: parts.map(k => board.parts[k].ref), kinds: parts.map(k => board.parts[k].kind), causes,
    }));
    const tally = (values) => values.reduce((o, v) => ({ ...o, [v]: (o[v] ?? 0) + 1 }), {});
    const banks = board.routingReport.banks;
    const report = {
      attempted, completed: longPairs.length, blockedExitChecks, longPairs, laterCompleted: laterPairs.length, laterPairs,
      corridors: {
        candidates: corridors.candidates, tries: corridors.tries, attempted: corridors.attempted, completed: corridorPairs.length, pairs: corridorPairs, pairsAt: corridorsAt,
        withoutPinsByCause: tally(withoutPins.map(w => strongest.find(c => w.causes.includes(c)))),
        partsWithoutPins: Object.fromEntries(strongest.map(c => [c, tally(withoutPins.flatMap(w => w.kinds.filter((_, i) => w.causes[i] === c)))])),
        withoutPins, failedPairs: corridors.failedPairs.map(names),
      },
      banks: banks && { cells: tally(banks.cells.map(c => c.stop)), candidates: tally(banks.candidates.map(c => c.outcome)) },
      // Dual-row chips turned to face along their stroke, and those that now end a corridor lane.
      stripTurns: board.routingReport.stripTurns && (() => {
        const refs = board.routingReport.stripTurns.map(k => board.parts[k].ref);
        const inLanes = refs.filter(ref => corridorPairs.some(pair => pair.some(t => t.split('.')[0] === ref)));
        return { refs, inLanes };
      })(),
      multiPartNets: multiPartNets(board),
    };
    writeFileSync(path.join(outDir, image + '-routing.json'), JSON.stringify(report, null, 2));
  }
  if (circuits || reportLinks) {
    const assemblies=board.assemblies.map(g=>({
      kind:g.kind,parts:g.parts.map(k=>board.parts[k].ref),ports:g.ports.map(terminal),
      nets:g.connections.map(c=>({signal:c.signal,from:terminal(c.from),to:terminal(c.to),net:board.pads[c.from].net,bridge:c.bridge}))
    }));
    const unresolved=board.routingReport?.unresolved.map(pair=>pair.map(terminal)) ?? [];
    writeFileSync(path.join(outDir,image+'-connections.json'),JSON.stringify({assemblies,unresolved},null,2));
  }
  const crops = closeups.length ? closeups : [[145, 145, 64], [240, 145, 64]];
  const views = [['', {}], ['-no-pour', { pour: false }], ['-structure', {
    pour: false, shadows: false, shadeWalls: false, topHatch: false, silkscreen: false, marginalia: false, frame: false,
  }]];
  for (const [suffix, settings] of views) {
    const r = lab.drawView({ ...scene, set: { ...scene.set, ...settings } }, crops);
    const file = path.join(outDir, image + suffix);
    writeFileSync(file + '.svg', r.svg);
    writeFileSync(file + '.png', r.sheet);
    if (!suffix) writeFileSync(file + '-plan.png', r.plan);
    writeFileSync(file + '-squint.png', r.squint);
    r.closeups.forEach((b, i) => writeFileSync(file + '-close-' + (i + 1) + '.png', b));
    const { lifts, ink, seconds } = r.stats;
    const before = baseline && path.join(here, 'out', baseline, image + '.json');
    const regions = regionsOf[image] ? lab.regionFigures(r.scene, r.tally, regionsOf[image], before && existsSync(before) ? JSON.parse(readFileSync(before, 'utf8')).regions : undefined) : undefined;
    writeFileSync(file + '.json', JSON.stringify({ layoutMs, groups: scene.board.assemblies?.map(g => ({ kind: g.kind, connections: g.connections.length })), renderMs: r.ms, likeness: r.likeness, counts: r.counts, featureMm: r.ink, traceRuns, lifts, ink, seconds, regions }, null, 2));
    const features = Object.entries(r.ink).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
    console.log(`${image}${suffix}: ${Math.round(r.ms)} ms, likeness ${(r.likeness * 100).toFixed(1)}, ssim ${r.ssim.toFixed(3)}, ${JSON.stringify(r.counts)}, board ${(r.scene.board.hw * 2).toFixed(0)}×${(r.scene.board.hh * 2).toFixed(0)} mm\n  ink: ${features}`);
    for (const [region, f] of Object.entries(regions ?? {}))
      console.log(`  ${region}: hatch ${f.hatchMm} mm, outline ${f.outlineMm} mm, strip trace ${f.stripTraceMm} mm, other trace ${f.otherTraceMm} mm, hatch-only tiles ${f.tiles.hatchOnly}/${f.tiles.hatch}${f.reached ? `, baseline hatch-only tiles reached ${f.reached.count}/${f.reached.of}` : ''}`);
  }
}
await runner.close();
await server.close();

/** Traced nets that join pads of more than one part, by the designators they join. */
function multiPartNets(board) {
  const nets = new Map();
  for (const pad of board.pads) {
    if (!nets.has(pad.net)) nets.set(pad.net, new Set());
    nets.get(pad.net).add(pad.part);
  }
  const traced = new Set(board.traces.map(t => t.net));
  return [...nets].filter(([net, parts]) => parts.size > 1 && traced.has(net)).length;
}
