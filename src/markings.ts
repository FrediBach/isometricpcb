/**
 * What is printed on a chip: a part number, a date code, a lot code and the maker's logo, made
 * up the way real packages carry them but from invented makers. A part's marking follows from its
 * kind, size and seed, so it is decided at drawing time and moves nothing on the board.
 *
 * On a real board most chips of one package come from a few reels: a board here has a small
 * catalogue per package, so like packages mostly share a part number and, from the same reel, a
 * date and lot code. Date codes run up to the board's own year, as its revision gives it.
 */
import type { Part } from './board';
import { letter } from './lettering';
import { hash, sequence } from './rng';

/**
 * A marking: its lines, the most telling first, each with its spellings from longest to shortest
 * (a part number without its maker's prefix, say), and the maker's logo, if it prints one, as
 * strokes in a unit square with y down.
 */
export type Marking = { lines: string[][]; logo: number[][] | null };

/** The year on a board's revision, from its seed. */
export const boardYear = (seed: number) => 2020 + (seed % 7);

// Salts for each decision, so no decision reshuffles another.
const CATALOGUE_SALT = 8803, SLOT_SALT = 8807, REEL_SALT = 8819, MAKER_SALT = 8821, LOGO_SALT = 8831;

/** Invented makers' prefixes. */
const MAKERS = ['AQ', 'BXN', 'CRV', 'DLN', 'EKT', 'FXQ', 'GRM', 'HVZ', 'JXR', 'KVN', 'MRL', 'NQX', 'PVT', 'QSR', 'TRX', 'VLK', 'XNE', 'ZQT'];
const COUNTRIES = ['CHN', 'MYS', 'PHL', 'TWN', 'KOR', 'THA', 'JPN', 'VNM', 'IDN', 'MEX'];
/** How many makers one board buys from. */
const MAKERS_PER_BOARD = 4;

type Role = 'mcu' | 'soc' | 'memory' | 'retro' | 'logic' | 'interface' | 'analog' | 'sensor' | 'topmark' | 'ldo' | 'power' | 'transistor';
const ROLES: Role[] = ['mcu', 'soc', 'memory', 'retro', 'logic', 'interface', 'analog', 'sensor', 'topmark', 'ldo', 'power', 'transistor'];
/** How many different part numbers one board has of a role in one package. */
const SLOTS: Record<Role, number> = { mcu: 1, soc: 1, memory: 2, retro: 2, logic: 3, interface: 2, analog: 3, sensor: 3, topmark: 4, ldo: 1, power: 2, transistor: 2 };

/** What a package holds, from its kind and size; null for parts that carry no marking of this sort. */
function roleOf(kind: string, size: readonly number[]): Role | null {
  switch (kind) {
    case 'gull': return size[6] === 4 ? 'mcu' : size[4] === 4 ? 'analog' : size[4] >= 14 ? 'interface' : 'logic';
    case 'qfn': return size[0] >= 7 ? 'mcu' : 'sensor';
    case 'bga': return size[3] ? null : size[1] >= 13 ? 'soc' : 'memory';
    case 'dip': return size[0] >= 28 ? 'retro' : size[0] === 8 ? 'analog' : 'logic';
    case 'zif': return size[1] ? 'retro' : null;
    case 'sot': return 'topmark';
    case 'sot223': return 'ldo';
    case 'dpak':
    case 'to220': return 'power';
    case 'to92': return size[0] === 1 ? null : 'transistor';
    default: return null;
  }
}

/** Pins of a package, as its part number's pin-count letter reads them. */
function pinsOf(kind: string, size: readonly number[]): number {
  if (kind === 'gull') return size[4] * size[6];
  if (kind === 'dip' || kind === 'zif') return size[0];
  if (kind === 'qfn') return size[3] * 4;
  return 0;
}

type Chooser = { <T>(list: readonly T[]): T; (list: string): string };

/** Helpers for drawing names from a stream. */
function speller(rnd: () => number) {
  const pick = ((list: string | readonly unknown[]) => list[Math.floor(rnd() * list.length)]) as Chooser;
  const run = (set: string, n: number) => Array.from({ length: n }, () => pick(set)).join('');
  return {
    rnd,
    pick,
    letters: (n: number) => run('ABCDEFGHJKLMNPQRSTUVWXYZ', n),
    digits: (n: number) => run('0123456789', n),
    // Lot codes leave out I and O, as makers do, so they don't read as 1 and 0, and start with a letter, so they don't read as a date.
    code: (n: number) => run('ABCDEFGHJKLMNPQRSTUVWXYZ', 1) + run('ABCDEFGHJKLMNPQRSTUVWXYZ0123456789', n - 1),
  };
}
type Speller = ReturnType<typeof speller>;

/** A year and week as YYWW. */
const dateCode = (year: number, week: number) => `${String(year % 100).padStart(2, '0')}${String(week).padStart(2, '0')}`;

/**
 * The marking on a part, or null if its kind carries none. `boardSeed` is the board's seed; a part
 * with a seed of its own from a seed pin takes everything from that.
 */
export function markingOf(p: Pick<Part, 'kind' | 'size' | 'seed' | 'own'>, boardSeed: number): Marking | null {
  const { kind, size, seed } = p;
  const role = roleOf(kind, size);
  if (!role) return null;
  if (p.own) boardSeed = seed;
  // Which of the board's part numbers for this role and package it is.
  const pkg = Math.round(size[0] * 10) * 31 + Math.round((size[1] ?? 0) * 10) * 7 + (size[4] ?? 0) + kind.length * 1009;
  const slot = Math.floor(hash(seed, SLOT_SALT) * SLOTS[role]);
  const id = Math.floor(hash(boardSeed, ROLES.indexOf(role), pkg, slot, CATALOGUE_SALT) * 1e9);
  const s = speller(sequence(id));
  // The board buys from a few makers; the part number decides which.
  const maker = Math.floor(hash(boardSeed, Math.floor(s.rnd() * MAKERS_PER_BOARD), MAKER_SALT) * MAKERS.length);
  const prefix = MAKERS[maker];
  // Most parts of one number come off one reel; now and then one from another.
  const reel = hash(seed, REEL_SALT) < 0.8 ? 0 : 1 + Math.floor(hash(seed, REEL_SALT + 1) * 3);
  const lot = speller(sequence(id + 7919 * (reel + 1)));
  const year = boardYear(boardSeed) - Math.floor(lot.rnd() * lot.rnd() * (role === 'retro' ? 6 : 3)) - (lot.rnd() < 0.3 ? 1 : 0);
  const date = dateCode(year, 1 + Math.floor(lot.rnd() * 52));
  const country = COUNTRIES[Math.floor(hash(maker, MAKER_SALT + 1) * COUNTRIES.length)];
  const lines = write(role, kind, size, s, lot, prefix, date, country);
  // Tiny packages carry a code and nothing else; the rest the maker's logo.
  const logo = role === 'topmark' || role === 'transistor' ? null : logoOf(maker);
  return { lines, logo };
}

/** The lines of a marking, by what the part is. */
function write(role: Role, kind: string, size: readonly number[], s: Speller, lot: Speller, prefix: string, date: string, country: string): string[][] {
  const { pick, letters, digits, code } = s;
  const pins = pinsOf(kind, size);
  switch (role) {
    case 'mcu': {
      // A microcontroller's number split over two lines, as on a QFP: family, then pins, memory, package and grade.
      const family = `${prefix}${pick(['32', '32', '8', '16', '51'])}${pick('FLGHUC')}${digits(3)}`;
      const pinLetter = ({ 32: 'K', 48: 'C', 64: 'R', 100: 'V', 144: 'Z' } as Record<number, string>)[pins] ?? pick('CK');
      const tail = `${pinLetter}${pick('68BCEG')}${kind === 'qfn' ? 'U' : 'T'}${pick('673')}`;
      return [[family, family.slice(prefix.length)], [tail], [`${lot.code(5)} ${lot.digits(2)}`, lot.code(5)], [`${country} ${date}`, date]];
    }
    case 'soc': {
      const part = `${prefix}${digits(1)}${letters(1)}${digits(pick([2, 3]))}${letters(1)}`;
      const balls = Math.round(size[0] * size[0] * 0.65 / 4) * 4;
      return [[part, part.slice(prefix.length)], [`${pick(['FG', 'FB', 'CS', 'SB'])}${letters(1)}${balls}`], [`${lot.code(4)}${lot.digits(4)}`, lot.code(4)], [`${digits(1)}${pick('CEI')} ${date}`, date]];
    }
    case 'memory': {
      const part = `${prefix}${pick(['25Q', '29F', '4C', '8L', '26F'])}${pick(['64', '128', '256', '512'])}${letters(1)}`;
      return [[part, part.slice(prefix.length)], [`${letters(2)}${digits(1)}${letters(1)}`], [`${date}${lot.code(2)}`, date]];
    }
    case 'retro': {
      // A DIP processor or peripheral of the old school: a long number and a date code, often a mask code too.
      const part = `${prefix}${pick(['68', '65', '80', '85', '88', '82'])}${pick(['', 'B', 'C', 'A'])}${digits(2)}${pick(['P', 'N', 'P', 'PL'])}`;
      return [[part, part.slice(prefix.length)], [`${lot.letters(2)} ${date}`, date], [`${country} ${lot.code(4)}`, lot.code(4)]];
    }
    case 'logic': {
      // A 74-series or 4000-series part, its package letter at the end.
      const pkg = kind === 'dip' ? 'N' : size[3] < 1 ? (size[1] > 5 ? 'DB' : 'PW') : 'D';
      const n = pins || 14;
      const family = kind === 'dip' ? pick(['LS', 'HC', 'HCT', 'F', 'ALS']) : pick(['HC', 'HC', 'HCT', 'LVC', 'AHC', 'AC']);
      const num = s.rnd() < 0.2
        ? `40${pick(['11', '13', '17', '40', '46', '60', '66', '93'])}B`
        : `74${family}${pick(n <= 14 ? ['00', '02', '04', '08', '14', '32', '74', '86', '125', '132'] : n <= 16 ? ['138', '139', '157', '161', '164', '165', '595', '4051', '4052'] : ['244', '245', '273', '373', '374', '541', '573', '574'])}`;
      const short = num.replace(/^74/, '');
      return [[`${prefix}${num}${pkg}`, `${num}${pkg}`, short], [`${date}${lot.letters(1)}`, date], [lot.code(4)]];
    }
    case 'interface': {
      const part = `${prefix}${pick(['3232', '232', '485', '2102', '1284', '6502', '7705', '340'])}${pick(['E', 'C', 'A', ''])}${pick(['SS', 'DB', 'AI'])}`;
      return [[part, part.slice(prefix.length)], [`${date} ${lot.code(3)}`, date], [lot.code(5)]];
    }
    case 'analog': {
      // An op-amp, comparator or timer, or a small serial memory or driver.
      const r = s.rnd();
      const pkg = kind === 'dip' ? 'N' : size[3] < 1 ? 'PW' : 'D';
      const part = r < 0.5 ? `${pick(['358', '324', '393', '555', '741', '2904', '6002', '8605', '4558', '1458'])}${pick(['', 'A', 'B'])}${pkg}`
        : r < 0.7 ? `24C${pick(['02', '04', '08', '16', '32', '64', '256'])}`
          : r < 0.85 ? `25Q${pick(['16', '32', '64', '128'])}${pick(['JV', 'FV', 'BV'])}`
            : `${digits(4)}${letters(1)}`;
      return [[`${prefix}${part}`, part], [`${date}${lot.letters(1)}`, date], [lot.code(4)]];
    }
    case 'sensor':
      // A small QFN: a short code of its own, a lot and a date.
      return [[`${prefix.slice(0, 1)}${digits(4)}`, digits(4)], [`${lot.code(4)}`], [date]];
    case 'topmark':
      // SOT-23 parts are too small for a number: a two- or three-character code, a week letter.
      return [[size[0] === 3 ? `${code(2)}${lot.letters(1)}` : `${letters(2)}${code(2)}`, code(2)]];
    case 'ldo':
      return [[`${prefix}${pick(['1117', '1084', '2950', '1086', '3940', '2937'])}`], [`${pick(['1.8', '2.5', '3.3', '3.3', '5.0', 'ADJ'])} ${date}`, pick(['3.3', '5.0'])], [lot.code(4)]];
    case 'power': {
      // A regulator or a MOSFET.
      const part = s.rnd() < 0.55
        ? `${prefix}${kind === 'dpak' ? '78M' : pick(['78', '78', '79'])}${pick(['05', '09', '12', '15', '33'])}${kind === 'dpak' ? '' : pick(['CT', 'ACT', 'T', ''])}`
        : kind === 'to220' && s.rnd() < 0.3 ? `${prefix}317T`
          : `${prefix}${pick('PFB')}${digits(2)}N${pick(['F', 'E', ''])}${digits(2)}`;
      return [[part, part.slice(prefix.length)], [`${lot.letters(2)} ${date}`, date], [`${country} ${lot.code(3)}`]];
    }
    case 'transistor':
      return [[`${pick(['BC', '2N', 'BS', 'MP', 'J'])}${digits(3)}${pick(['', 'A', 'B', 'C'])}`], [`${lot.letters(1)}${date.slice(1)}`]];
  }
}

/**
 * A maker's logo, the same on every board: an outline (a ring, a diamond, a hexagon, a rounded
 * square or a triangle, or none) round its initials or an emblem, as strokes in a unit square, y down.
 */
function logoOf(maker: number): number[][] {
  const rnd = sequence(Math.floor(hash(maker, LOGO_SALT) * 1e9));
  const outline = Math.floor(rnd() * 6), inner = Math.floor(rnd() * 5);
  const out: number[][] = [];
  const poly = (n: number, r: number, turn: number) => {
    const pts: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = turn + (i / n) * Math.PI * 2;
      pts.push(0.5 + Math.cos(t) * r, 0.5 + Math.sin(t) * r);
    }
    return pts;
  };
  if (outline === 0) out.push(poly(20, 0.5, 0));
  else if (outline === 1) out.push(poly(4, 0.5, 0));
  else if (outline === 2) out.push(poly(6, 0.5, Math.PI / 6));
  else if (outline === 3) out.push([0.15, 0, 0.85, 0, 1, 0.15, 1, 0.85, 0.85, 1, 0.15, 1, 0, 0.85, 0, 0.15, 0.15, 0]);
  else if (outline === 4) out.push([0.5, 0, 1, 0.9, 0, 0.9, 0.5, 0]);
  // Room inside the outline: a diamond and a triangle leave less.
  const room = outline === 1 || outline === 4 ? 0.36 : outline === 5 ? 0.62 : 0.48;
  const cy = outline === 4 ? 0.6 : 0.5;
  const initials = MAKERS[maker].slice(0, outline === 5 || inner === 1 ? 2 : 1);
  if (inner <= 1 || outline === 5) {
    // Its initials, with a swoosh under them when there is no outline.
    const h = room * (initials.length > 1 ? 0.8 : 1);
    for (const st of letter(initials, 0.5, cy + h / 2, { h, align: 'center', track: 0.2 })) out.push(st);
    if (outline === 5) out.push([0.05, 0.92, 0.35, 1, 0.7, 0.98, 0.98, 0.86]);
  } else if (inner === 2) {
    // A wave across.
    const pts: number[] = [];
    for (let i = 0; i <= 12; i++) pts.push(0.5 - room / 2 + (i / 12) * room, cy + Math.sin((i / 12) * Math.PI * 2) * room * 0.28);
    out.push(pts);
  } else if (inner === 3) {
    // Three bars of falling length.
    for (let i = 0; i < 3; i++) out.push([0.5 - room / 2, cy - room * 0.35 + i * room * 0.35, 0.5 + room / 2 - i * room * 0.25, cy - room * 0.35 + i * room * 0.35]);
  } else {
    // A chevron over a dot.
    out.push([0.5 - room / 2, cy + room * 0.1, 0.5, cy - room * 0.4, 0.5 + room / 2, cy + room * 0.1]);
    out.push(poly(8, room * 0.12, 0).map((v, i) => (i % 2 ? v - 0.5 + cy + room * 0.32 : v)));
  }
  return out;
}
