import { SettingsHistory } from './app/settings-history';
import { loadLocks, randomFields, randomize, saveLocks, type RandomField } from './app/randomize';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { viewMap } from './camera';
import { mainCamera, type DeckSpec } from './stack';
import { Workspace } from './components/workspace';
import { defaultsAt, loadSettings, persist, selectPicture, slug } from './app/model';
import { Renderer, scoreLook, type RenderResult, type RenderStatus } from './app/renderer';
import { SettingsContext, type Change } from './app/settings-context';
import { usePicture, type PictureState } from './app/use-picture';
import { useArtwork } from './app/use-artwork';
import { AboutDialog } from './components/about-dialog';
import { ArtworkSection, ImageSection, MasksSection, PensSection, PinsSection, ResetSettings, SheetSection, ToneSection } from './components/sections';
import { BoardViewSection, ComponentsSection, CopperSection, LineworkSection } from './components/board-sections';
import { StackSection } from './components/stack-panel';
import type { BoardTypeValues } from './board-types';
import { SettingsActions } from './components/settings-actions';
import { SettingsGroup } from './components/fields';
import { Preview, Stats, Toolbar, type Overlay, type Zoom } from './components/stage';
import { useViews } from './app/use-views';
import { TitleBlock } from './components/title-block';
import { fitImage } from './image-fit';
import { boardAspect, boardSize } from './board';
import { recolor } from './plot';
import { layout, panelCount, panelLabel, panelSvg } from './panels';
import { boardName, DEFAULT_SETTINGS, type Settings } from './settings';
import { zip } from './app/zip';
import { pictureMap, type PictureMap } from './image-map';
import { useEditing } from './app/use-editing';
import { useSnapshots } from './app/use-snapshots';
import { savePicture } from './app/image-store';
import { saveArt } from './app/art-store';
import type { Design } from './app/design-file';
import { Filmstrip } from './components/snapshots';

// The plot dialog loads only when first opened, then stays mounted so a plot and its connection outlive closing it.
const PlotDialog = lazy(() => import('./components/plot-dialog').then((m) => ({ default: m.PlotDialog })));

/**
 * What the picture lies on, in mm: the board (centred on 0, y down as in the picture), or the
 * drawing area when the board runs past it; and the image over the preview, where it lies.
 */
function placement(set: Settings, picture: PictureState): { rect: [number, number, number, number]; overlay: Overlay | null; map: PictureMap | null; area: [number, number, number, number] } {
  const { cam, rise } = mainCamera(set);
  const pic = picture.picture;
  const area = cam.rect;
  if (!pic) return { rect: area, overlay: null, map: null, area };
  // Where masks and pins land: the same map the worker lays the board out with.
  const map = pictureMap(cam, set, pic, boardSize(cam, set, set.boardEdge ? boardAspect(pic) : undefined, rise));
  if (!set.boardEdge) {
    const rect = cam.rect;
    return { rect, overlay: picture.url ? { url: picture.url, placed: fitImage(rect, pic.w, pic.h, set.imageFit, set.imageFocus), rect } : null, map, area };
  }
  const [hw, hh] = boardSize(cam, set, boardAspect(pic), rise);
  const rect: [number, number, number, number] = [-hw, -hh, hw, hh];
  if (!picture.url) return { rect, overlay: null, map, area };
  // The picture's corners on the board, as Fill or Fit put it, onto the sheet.
  const p = fitImage(rect, pic.w, pic.h, set.imageFit, set.imageFocus);
  const on = (x: number, y: number): [number, number] => [cam.sx(x, -y), cam.sy(x, -y, 0)];
  return { rect, overlay: { url: picture.url, corners: [on(p.x, p.y), on(p.x + p.w, p.y), on(p.x + p.w, p.y + p.h), on(p.x, p.y + p.h)] }, map, area };
}

/** The drawing as an SVG; a set of sheets as a ZIP of one SVG per sheet, named by row and column, or by view. */
async function download(result: RenderResult, set: Settings): Promise<void> {
  const name = `floating-input-${slug(boardName(set))}-${set.seed}`;
  const l = result.layout;
  const n = panelCount(l);
  const file = n === 1
    ? new Blob([result.svg], { type: 'image/svg+xml' })
    : await zip(Array.from({ length: n }, (_, i) => ({ name: `${name}${panelLabel(l, i).file}.svg`, text: panelSvg(result.svg, l, i) })));
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = n === 1 ? `${name}.svg` : `${name}-${l.mode === 'views' ? `${n}-views` : `${l.cols}x${l.rows}`}.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Escape leaves full size. */
function useEscape(on: boolean, leave: () => void): void {
  const onEscape = useEffectEvent(leave);
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onEscape();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [on]);
}

/** Whether only pens and paper differ, which restyle the drawing without drawing it again. */
const coloursOnly = (a: Settings, b: Settings) =>
  (Object.keys(b) as (keyof Settings)[]).every((key) => a[key] === b[key] || key === 'pens' || key === 'background' || key === 'customBackground');

export function App() {
  const [set, setSet] = useState(loadSettings);
  // The renderer reads the latest settings without waiting for a React render.
  const live = useRef(set);
  const renderer = useRef<Renderer | null>(null);

  const [status, setStatus] = useState<RenderStatus>({ text: '', state: 'idle' });
  const [result, setResult] = useState<RenderResult | null>(null);
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [full, setFull] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [plotOpen, setPlotOpen] = useState(false);
  const [plotSeen, setPlotSeen] = useState(false);
  const { views, setView, solo, setSolo } = useViews();
  // Bumped by a reset, so sections that keep their own drafts and undo history start afresh.
  const [resets, setResets] = useState(0);

  const [history] = useState(() => new SettingsHistory());
  const [locks, setLocks] = useState(loadLocks);
  useEffect(() => saveLocks(locks), [locks]);
  const toggleLock = useCallback((field: RandomField) => {
    setLocks((previous) => {
      const next = new Set(previous);
      if (next.has(field)) next.delete(field);
      else next.add(field);
      return next;
    });
  }, []);

  const commit = useCallback((next: Settings, group?: keyof Settings) => {
    if (Object.keys(next).every((k) => next[k as keyof Settings] === live.current[k as keyof Settings])) return;
    history.record(live.current, group);
    live.current = next;
    setSet(next);
  }, [history]);

  const schedule = useCallback((delay: number) => {
    persist(live.current);
    renderer.current?.schedule(delay);
  }, []);

  // The picture the board is drawn from; a stored one is loaded when its id turns up, then drawn.
  const picture = usePicture(set.image, result?.tinted, () => schedule(0));
  const currentPicture = picture.current;
  // The board art, loaded as the picture is.
  const artwork = useArtwork(set.art, () => schedule(0));
  const currentArt = artwork.current;

  const snaps = useSnapshots();

  /** Score the drawing on show again for new pens or paper; it needn't be drawn again. */
  const rescore = useCallback(() => {
    void renderer.current?.score(live.current).then((likeness) => {
      if (likeness) setResult((r) => r && { ...r, likeness });
    });
  }, []);

  /** Apply one control change, with the same side effects for every control. */
  const change = useCallback<Change>(
    (key, value, fromSlider = false) => {
      commit({ ...live.current, [key]: value }, fromSlider ? key : undefined);
      if (key === 'background' || key === 'customBackground') {
        persist(live.current);
        setResult((r) => r && recolor(r, live.current));
        rescore();
        return;
      }
      schedule(fromSlider ? 220 : 0);
    },
    [commit, rescore, schedule],
  );

  const settings = useMemo(() => ({ set, change, locks, toggleLock }), [set, change, locks, toggleLock]);

  // A shared link pasted into an open tab only changes the hash; start again from it.
  useEffect(() => {
    const reload = () => location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);

  /** Read an image file, keep it, and draw from it. */
  async function chooseImage(file: File): Promise<void> {
    const p = await picture.choose(file);
    if (!p) return;
    if (p.id !== live.current.image) setResult(null);
    commit(selectPicture(live.current, p));
    schedule(0);
  }

  /** Read an SVG file, keep it, and lay the board out round it. */
  async function chooseArt(file: File): Promise<void> {
    const a = await artwork.choose(file);
    if (!a) return;
    commit({ ...live.current, art: a.id, artName: a.name });
    schedule(0);
  }

  function removeArt(): void {
    commit({ ...live.current, art: '', artName: '' });
    schedule(0);
  }

  function setTitleMode(mode: Settings['titleMode']) {
    const current = live.current;
    let next = { ...current, titleMode: mode };
    editing.editTitle(mode === 'manual');
    if (mode === 'manual') {
      // The first move starts on the visible lettering. Subsequent visits keep the manual position.
      const title = result?.title;
      if (current.titleMode === 'auto' && result?.titleMode === 'auto' && result.titleVisible && title &&
          current.titleX === DEFAULT_SETTINGS.titleX && current.titleY === DEFAULT_SETTINGS.titleY && current.titleHeight === DEFAULT_SETTINGS.titleHeight) {
        next = { ...next, titleX: 0.5 + title.cx / result.size[0], titleY: 0.5 - title.cy / result.size[1], titleHeight: Math.max(1.6, title.h) };
      }
    }
    commit(next);
    schedule(0);
  }

  function moveTitle(x: number, y: number) {
    editing.editTitle(false);
    commit({ ...live.current, titleX: x, titleY: y });
    schedule(0);
  }

  function setSeed(seed: number): void {
    commit({ ...live.current, seed });
    schedule(0);
  }

  /** A board type's settings, all in one change that Undo steps back. */
  function setBoardType(values: BoardTypeValues): void {
    commit({ ...live.current, ...values });
    schedule(0);
  }

  /** Auto's decks copied to Custom, in one step, so one can be changed while the others stay. */
  function makeEditable(decks: DeckSpec[]): void {
    commit({ ...live.current, stacking: 'custom', decks });
    schedule(0);
  }

  function openPlot(): void {
    setPlotSeen(true);
    setPlotOpen(true);
  }

  /** Close the plot dialog and follow the running pen on the sheet. */
  function followPlot(): void {
    setPlotOpen(false);
    setView('rehearse', true);
  }

  /** Every setting back to its default, keeping the image. */
  function resetAll(): void {
    editing.clear();
    commit(defaultsAt(live.current));
    setResets((n) => n + 1);
    schedule(0);
  }

  /** Pen colours only restyle the finished drawing, so they never send it back to the worker. */
  function recolorPens(): void {
    persist(live.current);
    setResult((r) => r && recolor(r, live.current));
    rescore();
  }

  function setPens(pens: Settings['pens']): void {
    commit({ ...live.current, pens });
    recolorPens();
  }

  function setPen(i: number, color: string): void {
    const pens = [...live.current.pens] as Settings['pens'];
    pens[i] = color;
    commit({ ...live.current, pens });
  }

  useEscape(full, () => setFull(false));

  useEffect(() => {
    const r = new Renderer(() => live.current, currentPicture, currentArt, setStatus, setResult);
    renderer.current = r;
    schedule(0);
    return () => {
      renderer.current = null;
      r.dispose();
    };
  }, [currentPicture, currentArt, schedule]);

  const { rect, overlay: imageOverlay, map, area } = placement(set, picture);
  // In views mode the image, plan and editors lie on the first sheet, as its view shows the board.
  const firstView = set.panelMode === 'views' ? viewMap(mainCamera(set).cam, set.views[0]) : null;

  const editing = useEditing(set, change, map, area, result?.pins);

  /** After settings were swapped whole: a new picture clears the drawing, and only pens and paper skip the worker. */
  function swapped(previous: Settings, next: Settings): void {
    if (previous.image !== next.image) setResult(null);
    editing.clear();
    if (coloursOnly(previous, next)) recolorPens();
    else schedule(0);
  }

  function restore(direction: 'undo' | 'redo') {
    const previous = live.current;
    const next = history.step(previous, direction);
    if (!next) return;
    live.current = next;
    setSet(next);
    swapped(previous, next);
  }

  /** Bring back a design's settings, picture and artwork as one change that Undo steps back. */
  function adopt(d: Design | null): void {
    if (!d) return;
    // Into the stores first, where the picture and artwork are looked up by id once the settings name them.
    if (d.picture) void savePicture(d.picture);
    if (d.art) void saveArt(d.art);
    const previous = live.current;
    commit(d.set);
    swapped(previous, d.set);
  }

  const sidebar = (
    <SettingsContext value={settings}>
      <TitleBlock onPalette={setPens} />
      <SettingsActions history={history} restore={restore} lockedCount={locks.size}
        onLockAll={(locked) => setLocks(new Set(locked ? randomFields : []))}
        onRandomize={() => {
          commit(randomize(live.current, locks));
          schedule(0);
        }} />
      <SettingsGroup title="Source">
        <ImageSection picture={picture} onFile={(f) => void chooseImage(f)} rect={rect} />
        <ToneSection />
      </SettingsGroup>
      <SettingsGroup title="Board layout">
        <BoardViewSection />
        <ComponentsSection onSeed={setSeed} onBoardType={setBoardType} resets={resets} />
        <StackSection stack={result?.stack} onEditable={makeEditable} />
        <CopperSection />
      </SettingsGroup>
      <SettingsGroup title="Local edits">
        <MasksSection map={map} selected={editing.maskId} onSelect={editing.selectMask} />
        <PinsSection selected={editing.pinId} onSelect={editing.selectPin} onAdd={editing.addPin} outcomes={result?.pins} />
        <ArtworkSection artwork={artwork} picture={picture} rect={rect} map={map}
          automatic={result?.drawn.motif.mode === 'auto' ? result.motif ?? null : undefined}
          onFile={(f) => void chooseArt(f)} onRemove={removeArt} />
      </SettingsGroup>
      <SettingsGroup title="Drawing & output">
        <LineworkSection onTitleMode={setTitleMode} movingTitle={editing.movingTitle} onEditTitle={editing.editTitle} titleUnavailable={result?.titleMode === 'manual' && !result.titleVisible && status.state !== 'working'} />
        <SheetSection />
        <PensSection key={resets} onPalette={setPens} onPen={setPen} onPenCommit={recolorPens} />
      </SettingsGroup>
      <ResetSettings onReset={resetAll} />
    </SettingsContext>
  );

  return (
    <>
      <Workspace full={full} sidebar={sidebar}>
        <Toolbar
          zoom={zoom}
          onZoom={setZoom}
          full={full}
          onFull={setFull}
          status={status}
          canDownload={!!result}
          sheets={result ? panelCount(result.layout) : 1}
          onDownload={() => result && void download(result, live.current)}
          onAbout={() => setAboutOpen(true)}
          look={{ views, onView: setView }}
        />
        <Preview
          result={result}
          sheet={result?.sheet ?? layout(set).wall}
          layout={result?.layout ?? layout(set)}
          zoom={zoom}
          pens={set.pens}
          mono={set.mono}
          status={status}
          overlay={views.overlay ? imageOverlay : null}
          squint={views.squint}
          plan={views.plan && result ? result.plan : null}
          masking={editing.masking}
          pinning={editing.pinning}
          titlePosition={editing.movingTitle ? [set.titleX, set.titleY] : undefined}
          onTitleMove={moveTitle}
          firstView={firstView}
          rehearse={views.rehearse} solo={solo} penWidth={set.penWidth}
          compare={views.snapshots ? snaps.compare : null}
          below={views.snapshots && (
            <Filmstrip snaps={snaps} result={result} set={set} onRestore={(id) => void snaps.take(id).then(adopt)} onImport={(f) => void snaps.importFile(f).then(adopt)}
              onKeep={() => result && void snaps.keep(result, live.current, picture.current(), artwork.current())} />
          )}
        />
        {!full && <Stats result={result} pens={set.pens} mono={set.mono} look={scoreLook(set)} onPlot={openPlot} solo={solo} onSolo={setSolo} />}
      </Workspace>

      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
      {plotSeen && (
        <Suspense fallback={null}>
          <PlotDialog open={plotOpen} onOpenChange={setPlotOpen} result={result} place={boardName(set)} seed={set.seed} onFollow={followPlot} />
        </Suspense>
      )}
    </>
  );
}
