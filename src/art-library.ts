/**
 * Little notes for whoever opens the case. Each picture changes with its punchline. The two
 * are drawn with the same pen, in lettering units (six to a capital, y down), then fitted
 * together to the unit box the board art shares with imported SVGs.
 */
import type { ArtGeometry, ArtShape } from './art';
import { letter, letterable, measure } from './lettering';

/** The number of illustrated captions each design carries. */
export const MOTIF_VARIATIONS = 4;
/** A note long enough for two lines at a readable cap height. */
export const MOTIF_MESSAGE_MAX = 24;

/** The library in picker order. The ids travel with a drawing, so a new design can go anywhere. */
export const MOTIFS = [
  { id: 'smoke', name: 'Magic smoke', draw: smoke, captions: ['KEEP SMOKE INSIDE', 'MAGIC SMOKE', 'SMOKE TEST FAILED', 'THAT WAS 3V3'] },
  { id: 'bug', name: 'Resident bug', draw: bug, captions: ["IT'S A FEATURE", 'DO NOT DEBUG', 'LAST KNOWN BUG', 'BUG NO. 004'] },
  { id: 'ground', name: 'Ground wire', draw: ground, captions: ['STAY GROUNDED', 'GOOD EARTH', 'HOME GROWN PCB', 'ORGANIC GND'] },
  { id: 'resistor', name: 'Heavy load', draw: resistor, captions: ['RESISTANCE TRAINING', 'ONE MORE OHM', 'HEAVY LOAD', 'LEG DAY AT R1'] },
  { id: 'scope', name: 'Scope check', draw: scope, captions: ['STILL ALIVE', 'SINE OF LIFE', 'A BIT SQUARE', 'MIND THE TEETH'] },
  { id: 'cat', name: 'Chip cat', draw: cat, captions: ['WARMEST CHIP', 'CAT5 INSIDE', 'HEAT SINK', 'DO NOT PET'] },
  { id: 'coffee', name: 'Coffee supply', draw: coffee, captions: ['JAVA REQUIRED', '5V / 2 CUPS', 'CAFFEINE POWERED', 'DECAF FAULT'] },
  { id: 'warranty', name: 'Warranty seal', draw: warranty, captions: ['NICE SCREWDRIVER', 'WARRANTY VOID', 'YOU FOUND ME', 'WELCOME INSIDE'] },
  { id: 'led', name: 'Blinky', draw: led, captions: ['EMOTIONAL SUPPORT LED', 'I BLINK THEREFORE I AM', 'HELLO BLINKY', "I'M ON BREAK"] },
  { id: 'radio', name: 'First contact', draw: radio, captions: ['SEND SNACKS', 'TAKE ME TO YOUR MCU', 'PHONE HOME', 'LOCAL ALIEN'] },
  { id: 'binary', name: 'DIP switch', draw: binary, captions: ['THE ANSWER', 'JUST A NIBBLE', 'ONE BIT SHY', 'FEELING ODD'] },
  { id: 'battery', name: 'Battery life', draw: battery, captions: ['FEED ME', 'LOW ENERGY', 'POWER NAP', 'FULL OF IT'] },
  { id: 'bus', name: 'Data bus', draw: bus, captions: ['ALL BITS ABOARD', 'MISSED THE DATA BUS', 'ON TOUR WITH I2C', 'LAST BUS TO GND'] },
  { id: 'bread', name: 'Breadboard', draw: bread, captions: ['BREADBOARD', 'FRESHLY SOLDERED', 'EXTRA CRISPY', "IT'S TOAST"] },
  { id: 'fan', name: 'Cooling fan', draw: fan, captions: ['YOUR BIGGEST FAN', 'KEEP YOUR COOL', 'BLOWN AWAY', 'HEAVY METAL FAN'] },
  { id: 'volume', name: 'Guitar amp', draw: volume, captions: ['ONE LOUDER', 'BEDROOM LEVEL', 'SOUND CHECK', 'NEIGHBOUR MODE'] },
  { id: 'snail', name: 'Serial snail', draw: snail, captions: ['ONE BIT AT A TIME', 'BAUD TO THE BONE', 'BUFFERING...', 'TURBO MODE'] },
  { id: 'ghost', name: 'Ghost signal', draw: ghost, captions: ['FLOATING INPUT', 'PHANTOM POWER', 'HIGH Z', 'GHOST IN THE BUS'] },
  { id: 'duck', name: 'Debug duck', draw: duck, captions: ['TALK ME THROUGH IT', 'RUBBER DUCK DEBUG', 'QUACK OVERFLOW', 'LOG LEVEL QUACK'] },
  { id: 'watchdog', name: 'Watchdog', draw: watchdog, captions: ['FEED WATCHDOG', 'GOOD BOOT', 'NO PETS. RESET.', 'BARK THEN REBOOT'] },
  { id: 'display', name: 'Status code', draw: display, captions: ['SCREW NOT FOUND', 'SEND MORE FLUX', 'NOW TURN ME BACK ON', 'ALL LIGHTS NO CLUE'] },
  { id: 'heart', name: 'Copper heart', draw: heart, captions: ['LOVE HERTZ', 'PERFECTLY COUPLED', "CAN'T RESIST YOU", 'OPEN TO CONNECTIONS'] },
  { id: 'floppy', name: 'Floppy disk', draw: floppy, captions: ['SAVE YOURSELF', 'BEFORE THE CLOUD', 'READ ONLY MEMORIES', '1.44 MB OF REGRET'] },
  { id: 'crystal', name: 'Clock crystal', draw: crystal, captions: ['ROCK SOLID CLOCK', 'GOOD VIBRATIONS', 'PRECIOUS TIMING', '16 MHZ OF ZEN'] },
  { id: 'ram', name: 'Memory RAM', draw: ram, captions: ['VOLATILE MEMORY', 'I FORGOT', 'MORE RAM PLEASE', 'ONE BYTE LEFT'] },
  { id: 'bee', name: 'Piezo bee', draw: bee, captions: ['BUZZER ON BOARD', 'BEE QUIET', 'HIVE VOLTAGE', 'POLLEN ALERT'] },
  { id: 'fish', name: 'Electric fish', draw: fish, captions: ['ALTERNATING CURRENT', 'DIRECT CURRENT', 'REVERSE CURRENT', 'RIPPLE IN THE SUPPLY'] },
  { id: 'mouse', name: 'Wired mouse', draw: mouse, captions: ['LEFT CLICK ONLY', 'ALWAYS RIGHT', 'DOUBLE CLICK', 'SILENT SWITCH'] },
  { id: 'tombstone', name: 'Last rites', draw: tombstone, captions: ['RESISTED TO THE END', 'BRIGHT BUT BRIEF', 'F1 TOOK THE HIT', 'SIX VIAS UNDER'] },
  { id: 'cap', name: 'Fancy cap', draw: cap, captions: ['MASTER OF CHARGE', 'SIR FARAD', 'SAFETY CAP', 'THE LONE CHARGER'] },
  { id: 'storm', name: 'Local weather', draw: storm, captions: ['STATIC FORECAST', 'CHANCE OF SHORTS', 'ALTERNATING WEATHER', 'GROUNDED AT LAST'] },
  { id: 'plug', name: 'USB ritual', draw: plug, captions: ['WRONG WAY', 'STILL WRONG', 'THIRD TRY', 'SHOULD HAVE USED C'] },
  { id: 'gate', name: 'Gatekeeper', draw: gate, captions: ['IT TAKES TWO', 'EITHER WILL DO', 'EXCLUSIVE CLUB', 'I BEG TO DIFFER'] },
  { id: 'trail', name: 'Scenic route', draw: trail, captions: ['TOOK THE SCENIC ROUTE', 'NIGHT SHIFT', 'JUST ONE MORE BEND', 'PEAK PERFORMANCE'] },
  { id: 'tape', name: 'Mixtape', draw: tape, captions: ['MIXED SIGNALS', 'FLIP FOR SIDE B', 'ANALOGUE MEMORY', 'PLEASE REWIND'] },
  { id: 'iron', name: 'Soldering iron', draw: iron, captions: ['MADE BY HAND', 'HOLD THE COLD END', 'JUST ADD FLUX', 'AT LEAST IT STUCK'] },
  { id: 'ship', name: 'Solder boat', draw: ship, captions: ['WAVE SOLDERED', 'SQUARE WAVES AHEAD', 'DEAD CALM AT 0V', 'SHIP IT ANYWAY'] },
  { id: 'octopus', name: 'GPIO octopus', draw: octopus, captions: ['NEED MORE PINS', 'EIGHT BIT GRIP', 'ALL PORTS BUSY', 'BUS HUNG'] },
  { id: 'owl', name: 'Night owl', draw: owl, captions: ['WHO ROUTED THIS?', 'UP ALL NIGHT', 'SLEEP MODE', '3 AM FIX'] },
  { id: 'dino', name: 'Legacy chip', draw: dino, captions: ['LEGACY SUPPORT', 'EXTINCT INTERFACE', 'PAST END OF LIFE', 'LONG BUS RUN'] },
  { id: 'tv', name: 'Rabbit ears', draw: tv, captions: ['NO SIGNAL', 'PLEASE STAND BY', 'ONE DEAD PIXEL', 'LIVE FROM PIN 3'] },
  { id: 'meter', name: 'Voltmeter', draw: meter, captions: ['GOOD ENOUGH', 'IN SPEC-ISH', 'ZERO EFFORT', 'OFF THE SCALE'] },
  { id: 'speaker', name: 'Loudspeaker', draw: speaker, captions: ['SOUND ADVICE', 'SILENCE IS GOLDEN', 'MAINS HUM SOLO', 'ONE NOTE WONDER'] },
  { id: 'button', name: 'Push button', draw: button, captions: ['DO NOT PRESS', 'YOU PRESSED IT', 'FACTORY REGRETS', 'NO DEBOUNCE'] },
  { id: 'satellite', name: 'Orbit link', draw: satellite, captions: ['NO EARTH CONNECTION', 'ONE BAR IN ORBIT', 'PING FROM SPACE', 'FULL BARS NO DATA'] },
  { id: 'patch', name: 'Trace repair', draw: patch, captions: ['PERMANENT TEMP FIX', 'FIXED IN REV B', 'FIRST AID FOR R1', 'PATCH NOTES INSIDE'] },
  { id: 'shorts', name: 'Short circuit', draw: shorts, captions: ['SHORT CIRCUIT', 'KEEP IT BRIEF', 'SHORTS DETECTED', 'FUSED AT THE HIP'] },
  { id: 'egg', name: 'Easter egg', draw: egg, captions: ['YOU FOUND THE EGG', 'CRACKING THE CODE', 'HELLO HUMAN', 'THANKS FOR LOOKING'] },
] as const;

/** A stable name for one of the illustrated notes. */
export type MotifId = (typeof MOTIFS)[number]['id'];

const sides = [-1, 1];

/** The angles run clockwise from the right, in degrees. */
function arc(x: number, y: number, r: number, from = 0, to = 360): number[] {
  const pts: number[] = [];
  const n = Math.ceil(Math.abs(to - from) / 15);
  for (let i = 0; i <= n; i++) {
    const t = ((from + (to - from) * i / n) * Math.PI) / 180;
    pts.push(x + r * Math.cos(t), y + r * Math.sin(t));
  }
  return pts;
}

function box(l: number, t: number, r: number, b: number, cut = 1): number[] {
  return [l + cut, t, r - cut, t, r, t + cut, r, b - cut, r - cut, b, l + cut, b, l, b - cut, l, t + cut, l + cut, t];
}

/** Turn the drawing clockwise in degrees, keeping the direction for any leads. */
function tiltIcon(paths: number[][], degrees: number, dy = 0): [number, number] {
  const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  for (const p of paths) for (let i = 0; i < p.length; i += 2) {
    const x = p[i], y = p[i + 1];
    p[i] = x * c - y * s;
    p[i + 1] = x * s + y * c + dy;
  }
  return [c, s];
}

/** Crosses, sleepy lids, open eyes or a grin. */
function face(x: number, y: number, mood: number): number[][] {
  const out: number[][] = [];
  for (const s of sides) {
    const a = x + s * 5;
    if (mood === 0) out.push([a - 1.5, y - 1.5, a + 1.5, y + 1.5], [a + 1.5, y - 1.5, a - 1.5, y + 1.5]);
    else if (mood === 1) out.push([a - 2, y, a, y + 1, a + 2, y]);
    else if (mood === 2) out.push([a, y - 1.5, a, y + 1]);
    else out.push([a - 2, y + 1, a, y - 1, a + 2, y + 1]);
  }
  out.push([x - 2, y + 4, x, y + (mood === 0 ? 3 : mood === 1 ? 4 : 5.5), x + 2, y + 4]);
  return out;
}

function vapour(n: number): number[][] {
  return Array.from({ length: n }, (_, i) => {
    const pts: number[] = [];
    const x = (i - (n - 1) / 2) * 6;
    const height = 12 - Math.abs(x) / 2;
    for (let k = 0; k <= 12; k++) pts.push(x + 1.5 * Math.sin(k * Math.PI / 6), -3 - height * k / 12);
    return pts;
  });
}

function smoke(v: number): number[][] {
  const out = [box(-15, 0, 15, 15, 2), arc(-11, 4, 1.3), ...face(0, 5, [1, 2, 0, 0][v]), ...vapour(v + 1)];
  for (const s of sides)
    for (let y = 3; y <= 12; y += 4.5) out.push([s * 15, y, s * 20, y]);
  return out;
}

function bug(v: number): number[][] {
  const out = [arc(0, 4, 11), arc(0, -5, 6, 182, 358), [0, -7, 0, 15]];
  for (const s of sides) {
    out.push([s * 3, -10, s * 7, -15, s * 10, -15], arc(s * 12, -15, 2));
    for (let j = -1; j <= 1; j++) {
      const y = 4 + j * 6;
      out.push([s * Math.sqrt(121 - j * j * 36), y, s * 15, y, s * 19, y + 4 * j]);
    }
    for (let j = 0; j <= v; j++) out.push(arc(s * (4 + j % 2), 4 + (j - v / 2) * 4.3, 1.4));
  }
  return out;
}

function ground(v: number): number[][] {
  const out = [[0, -4, 0, 8], [-14, 8, 14, 8], [-9, 12, 9, 12], [-4, 16, 4, 16]];
  for (const s of sides) {
    const tall = s === (v % 2 ? -1 : 1);
    const x = s * (tall ? 13 : 17), y = tall ? -16 : -7, base = tall ? -4 : 3;
    out.push([0, base, s * 2, y + 4, x - s * 6, y, x, y, x - s, base - 4, x - s * 5, base, 0, base]);
    out.push([0, base, x * 0.65, base + (y - base) * 0.6]);
    if (v >= 2 && tall) out.push([-s * 14, -14, -s * 8, -14], [-s * 11, -17, -s * 11, -11]);
  }
  return out;
}

function resistor(v: number): number[][] {
  // A little weightlifter with an axial resistor for a barbell.
  const out = [box(-10, -15, 10, -7, 2), arc(0, 0, 3.5), [0, 3.5, 0, 10], [-7, 16, 0, 10, 7, 16]];
  for (const s of sides) {
    const plates = [2, 1, 3, 2][v], x = 18 + 3 * plates;
    out.push([s * 10, -11, s * (x + 3), -11], [0, 5, s * (10 + v), 1, s * 14, -11]);
    out.push([s * 6, -15, s * 6, -7], [s * 2, -15, s * 2, -7]);
    for (let i = 0; i < plates; i++) out.push([s * (18 + i * 3), -19 + 2 * i, s * (18 + i * 3), -3 - 2 * i]);
  }
  return out;
}

function scope(v: number): number[][] {
  const trace = [
    [-17, 0, -12, 0, -9, -3, -6, 4, -2, -7, 0, 6, 3, 0, 7, 0],
    Array.from({ length: 25 }, (_, i) => [i - 17, -5 * Math.sin(i * Math.PI / 6)]).flat(),
    [-17, 5, -14, 5, -14, -5, -8, -5, -8, 5, -2, 5, -2, -5, 4, -5, 4, 5, 7, 5],
    [-17, 5, -9, -5, -9, 5, -1, -5, -1, 5, 7, -5, 7, 5],
  ];
  const out = [box(-23, -14, 23, 14, 2), box(-20, -10, 10, 10, 3), trace[v]];
  const knob = (v - 1) * Math.PI / 4;
  for (const s of sides) {
    out.push(arc(16, 5 * s, 3.5), [16, 5 * s, 16 + 3.5 * Math.sin(knob), 5 * s - 3.5 * Math.cos(knob)]);
    out.push([s * 13, 14, s * 13, 17, s * 18, 17, s * 18, 14]);
  }
  return out;
}

function cat(v: number): number[][] {
  const out = [
    [-14, -6, -13, -17, -6, -11, 6, -11, 13, -17, 14, -6, 14, 2, 9, 7, -9, 7, -14, 2, -14, -6],
    ...face(0, -3, [1, 3, 2, 0][v]), [-9, 7, -17, 7, -17, 13, 17, 13, 17, 7, 9, 7],
  ];
  for (const s of sides) out.push([s * 10, -1, s * 20, -3], [s * 10, 2, s * 20, 4]);
  for (let x = -14; x <= 14; x += 4) out.push([x, 13, x, 17]);
  return out;
}

function coffee(v: number): number[][] {
  return [
    ...vapour([1, 2, 3, 0][v]), [-10, 18, -15, 13, -15, 0, 12, 0, 12, 13, 7, 18],
    [12, 3, 18, 3, 21, 6, 21, 9, 17, 13, 12, 13], [-20, 18, 17, 18],
    ...(v === 3 ? [arc(-2, 9, 6), [-6, 5, 2, 13]] : [[-1, 3, -6, 10, 1, 10, -3, 15]]),
  ];
}

function warranty(v: number): number[][] {
  const drives = [
    [-3, -9, 3, -9, 3, -3, 9, -3, 9, 3, 3, 3, 3, 9, -3, 9, -3, 3, -9, 3, -9, -3, -3, -3, -3, -9],
    [-10, -3, 10, -3, 10, 3, -10, 3, -10, -3],
    [-8, 0, -4, -7, 4, -7, 8, 0, 4, 7, -4, 7, -8, 0],
    [-7, -7, 7, -7, 7, 7, -7, 7, -7, -7],
  ];
  const out = [arc(0, 0, 14), drives[v]];
  for (let i = 0; i < 360; i += 30) out.push(arc(0, 0, 18, i, i + 18));
  return out;
}

function led(v: number): number[][] {
  const out = [
    [-10, 6, ...arc(0, -4, 10, 180, 360), 10, 6], box(-12, 6, 12, 10),
    [-5, 10, -5, 18], [5, 10, 5, 15], ...face(0, -5, [2, 3, 2, 1][v]),
  ];
  const n = [5, 3, 7, 0][v];
  for (let i = 0; i < n; i++) {
    const a = i * Math.PI / (n - 1), x = Math.cos(a), y = Math.sin(a);
    out.push([x * 14, -4 - y * 14, x * 19, -4 - y * 19]);
  }
  return out;
}

function radio(v: number): number[][] {
  const out = [
    arc(0, 2, 12, 180, 360), ...face(0, -5, [2, 3, 1, 0][v]),
    [-18, 2, 18, 2, 24, 7, 16, 12, -16, 12, -24, 7, -18, 2],
  ];
  for (const s of sides) {
    out.push([s * 10, 12, s * 15, 17, s * 19, 17]);
    for (let i = 0; i <= v; i++) out.push(arc(s * 14, -7, 4 + 4 * i, s === 1 ? -75 : 180, s === 1 ? 0 : 255));
  }
  for (let x = -14; x <= 14; x += 7) out.push(arc(x, 7, 1.8));
  return out;
}

function binary(v: number): number[][] {
  // Read the switches from the most significant bit on the left. Up is on.
  const value = [42, 15, 254, 1][v];
  const out = [box(-26, -9, 26, 9, 2)];
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * 6, y = value & (128 >> i) ? -3 : 3;
    out.push([x, -9, x, -13], [x, 9, x, 13], box(x - 2, -6, x + 2, 6, 0.7), [x - 2, y, x + 2, y]);
  }
  return out;
}

function battery(v: number): number[][] {
  const out = [
    box(-22, -11, 20, 11, 2), [20, -5, 24, -5, 24, 5, 20, 5],
    ...face(9, -2, [0, 2, 1, 3][v]),
  ];
  for (let i = 0; i <= v; i++) {
    const x = -18 + i * 5;
    out.push(box(x, -7, x + 2.5, 7, 0.6));
  }
  return out;
}

function bus(v: number): number[][] {
  // The passengers in the windows are bits. The last bus carries just one high bit.
  const out = [
    [-19, 9, -24, 9, -24, -11, -21, -14, 17, -14, 20, -11, 24, 0, 24, 9, 19, 9],
    [-9, 9, 9, 9], [12, -10, 17, -10, 20, -1, 12, -1, 12, -10], [-24, 3, 24, 3],
  ];
  for (const s of sides) out.push(arc(14 * s, 9, 5), arc(14 * s, 9, 2));
  const seats = ['1011', '0000', '1010', '0001'][v];
  out.push(box(-21, -10, 9, -1));
  for (let i = 0; i < seats.length; i++) {
    const x = -17.25 + 7.5 * i;
    out.push(...letter(seats[i], x, -3, { h: 5, align: 'center' }), [x, -14, x, -18]);
  }
  for (let i = 0; i < [1, 3, 2, 0][v]; i++) out.push([-27, -7 + 5 * i, -33 + i, -7 + 5 * i]);
  return out;
}

function bread(v: number): number[][] {
  const top = [-14, -19, -11, -8][v], lever = 15 + top / 2;
  const dial = (180 + v * 60) * Math.PI / 180;
  const out = [
    box(-19, 3, 19, 17, 3), [-11, 3, ...arc(-11, top + 4.5, 4.5, 90, 270),
      ...arc(11, top + 4.5, 4.5, 270, 450), 11, 3],
    ...face(0, top + 5, [2, 3, 1, 0][v]), [19, lever + 3, 25, lever + 3, 25, lever, 19, lever],
    arc(12, 10, 3), [12, 10, 12 + 3 * Math.cos(dial), 10 + 3 * Math.sin(dial)],
  ];
  for (let x = -13; x <= 3; x += 4) out.push([x, 7, x, 13]);
  for (const s of sides) out.push([10 * s, 17, 10 * s, 20, 15 * s, 20, 15 * s, 17]);
  return out;
}

function fan(v: number): number[][] {
  const out = [box(-19, -19, 19, 19, 3), arc(0, 0, 5)];
  for (const x of sides) for (const y of sides) out.push(arc(x * 14.5, y * 14.5, 1.6));
  const n = [4, 3, 5, 7][v], pitch = 360 / n;
  const point = (r: number, t: number) => [r * Math.cos(t * Math.PI / 180), r * Math.sin(t * Math.PI / 180)];
  for (let i = 0; i < n; i++) {
    const a = pitch * i + 15 * v;
    out.push([
      ...point(5, a), ...point(10, a + pitch * 0.08), ...point(14, a + pitch * 0.25),
      ...arc(0, 0, 16, a + pitch * 0.44, a + pitch * 0.9),
      ...point(13, a + pitch * 0.72), ...point(9, a + pitch * 0.6), ...point(5, a + pitch * 0.54),
    ]);
  }
  return out;
}

function volume(v: number): number[][] {
  const level = [11, 8, 4, 0][v];
  const out = [arc(0, 0, 12), ...letter(String(level), 0, 3, { h: 6, align: 'center' })];
  for (let i = 0; i <= 11; i++) {
    const a = (138 + 24 * i) * Math.PI / 180, x = Math.cos(a), y = Math.sin(a);
    out.push([x * 15, y * 15, x * 18, y * 18]);
    if (i === level) out.push([x * 7, y * 7, x * 12, y * 12]);
    if (i === 0 || i === 11) out.push(...letter(String(i), 24 * x, 24 * y + 3, { h: 6, align: 'center' }));
  }
  return out;
}

function snail(v: number): number[][] {
  // A spiral inductor for a shell, winding out from a via.
  const coil: number[] = [];
  for (let i = 0; i <= 60; i++) {
    const a = i / 60 * Math.PI * (2.5 + v * 0.5), r = 1.6 + i / 8;
    coil.push(-5 + r * Math.cos(a), -2 + r * Math.sin(a));
  }
  const out = [
    arc(-5, -2, 12), arc(-5, -2, 1.6), coil,
    [-25, 15, -17, 10, 6, 10, 10, 5, 10, -3, 13, -6, 20, -6, 23, -3, 23, 5, 18, 12, 11, 15, -25, 15],
    [15, 1, 17, 3, 20, 1],
  ];
  for (const s of sides) {
    const x = 16.5 + s * (6 + v), y = -15 + v;
    out.push([16.5 + s * 3, -6, x, y + 2], arc(x, y, 2));
  }
  for (let i = 0; i <= v; i++) out.push([-29, 3 - 4 * i, -20 - i % 2 * 3, 3 - 4 * i]);
  return out;
}

function ghost(v: number): number[][] {
  const out = [[-12, 1, ...arc(0, -5, 12, 180, 360), 12, 1, 16, 14, 8, 10, 4, 15, 0, 11, -6, 15, -9, 10, -16, 14, -12, 1], ...face(0, -7, [2, 3, 1, 0][v])];
  if (v === 0) for (const s of sides) out.push([s * 29, -3, s * 23, -3], arc(s * 21, -3, 2));
  if (v === 1) out.push([-27, -3, -17, -3], [-22, -8, -22, 2], [17, -3, 27, -3]);
  if (v === 2) out.push([17, -7, 22, -7, 17, -2, 22, -2], [24, -17, 31, -17, 24, -10, 31, -10]);
  if (v === 3) for (const s of sides) for (let j = -1; j <= 1; j++) {
    const y = j * 5 - 2;
    out.push([s * 17, y, s * 21, y, s * 25, y + j * 4, s * 29, y + j * 4]);
  }
  return out;
}

function duck(v: number): number[][] {
  const out = [
    [...arc(-9, -7, 10, 180, 405), 9, 0, 16, 3, 25, -3, 23, 7, 18, 13, 11, 16, -10, 16, -16, 13, -19, 8, -18, 3, -15, 0, -19, -7],
    [-19, -7, -26, -6, -23, -2, -15, 0],
    v === 1 ? [-15, -9, -13, -11, -11, -9] : arc(-13, -10, 1.6),
    [-7, 5, -2, 10, 7, 10, 13, 5, 0, 5],
  ];
  if (v === 0) out.push(arc(9, -6, 1.5), arc(15, -11, 2), arc(23, -16, 3));
  if (v === 1) out.push([-25, 20, -12, 20], [-8, 20, 16, 20], [20, 20, 26, 20]);
  for (let i = 0; i < v - 1; i++) out.push(arc(-27, -5, 3 + i * 3, 105, 255));
  return out;
}

function watchdog(v: number): number[][] {
  // The clock on the collar ticks a quarter turn at a time.
  const a = (v + 0.5) * Math.PI / 2;
  const out = [
    [-14, -10, -8, -16, 8, -16, 14, -10, 14, 1, 8, 8, -8, 8, -14, 1, -14, -10],
    [-3, -3, 3, -3, 0, 0, -3, -3], [0, 0, 0, 2],
    [-5, 2, -3, 4, 0, 2, 3, 4, 5, 2],
    arc(0, 15, 7), [0, 10, 0, 15, 4 * Math.cos(a), 15 + 4 * Math.sin(a)],
  ];
  for (const s of sides) {
    const x = s * 6, tip = [2, 0, 4, -9][v];
    out.push(v === 1 ? [s * 10, -14, s * 17, -21, s * 19, -11, s * 14, -6]
      : [s * 10, -14, s * 16, -16, s * 23, tip, s * 18, tip + 3, s * 14, -7]);
    out.push(v === 2 ? [x - 2, -7, x, -6, x + 2, -7] : [x, -10, x, -7]);
    out.push([s * 8, 8, s * 10, 12, s * 6.3, 12]);
    if (v === 3) out.push([s * 18, 1, s * 24, 4], [s * 17, 5, s * 21, 10]);
  }
  return out;
}

function display(v: number): number[][] {
  // Seven segments, in order from the top clockwise, then the bar across the middle.
  const zero = [0, 1, 2, 3, 4, 5];
  const lit: Record<string, number[]> = {
    '4': [1, 2, 5, 6], '0': zero, O: zero, S: [0, 2, 3, 5, 6], F: [0, 4, 5, 6], '8': [...zero, 6],
  };
  const code = ['404', 'SOS', 'OFF', '888'][v];
  const out = [box(-23, -12, 23, 12, 2)];
  for (let i = 0; i < code.length; i++) {
    const x = (i - 1) * 13;
    const segments = [
      [x - 3, -8, x + 3, -8], [x + 4, -7, x + 4, -1], [x + 4, 1, x + 4, 7],
      [x - 3, 8, x + 3, 8], [x - 4, 7, x - 4, 1], [x - 4, -1, x - 4, -7],
      [x - 3, 0, x + 3, 0],
    ];
    for (const bar of lit[code[i]]) out.push(segments[bar]);
  }
  for (let x = -18; x <= 18; x += 6) for (const s of sides) out.push([x, 12 * s, x, 16 * s]);
  return out;
}

function heart(v: number): number[][] {
  const out = [
    [0, 16, -18, -2, -18, -10, -12, -16, -6, -16, 0, -10, 6, -16, 12, -16, 18, -10, 18, -2, 0, 16],
  ];
  // The two pads bring a different signal or part through the heart of the board.
  const gap = [8, 2, 10, 7][v];
  for (const s of sides) out.push(arc(s * 25, -2, 3), [s * 22, -2, s * gap, -2]);
  if (v === 0) out.push([-8, -2, -5, -2, -2, -7, 1, 5, 4, -5, 6, -2, 8, -2]);
  if (v === 1) for (const s of sides) out.push([s * 2, -8, s * 2, 4]);
  if (v === 2) out.push([-10, -2, -8, -5, -4, 1, 0, -5, 4, 1, 8, -5, 10, -2]);
  if (v === 3) out.push(arc(-5, -2, 2), arc(5, -2, 2), [-3.4, -3.2, 4.6, -9.2]);
  return out;
}

function floppy(v: number): number[][] {
  const out = [
    [-17, -18, 12, -18, 17, -13, 17, 18, -17, 18, -17, -18],
    [-11, -18, -11, -6, 9, -6, 9, -18], box(2, -15, 6, -9, 0.5),
    [-12, 18, -12, -2, 12, -2, 12, 18],
  ];
  for (const s of sides) out.push([s * 14.5, 12, s * 14.5, 15]);
  if (v === 0) out.push([0, 1, 0, 10], [-5, 5, 0, 10, 5, 5], [-7, 10, -7, 14, 7, 14, 7, 10]);
  if (v === 1) out.push([...arc(-5, 9, 4, 90, 270), ...arc(0, 6, 5, 192, 348), ...arc(5, 9, 4, 270, 450), -5, 13]);
  if (v === 2) out.push(box(-6, 6, 6, 14), [-3, 6, ...arc(0, 4, 3, 180, 360), 3, 6], [0, 9, 0, 11]);
  if (v === 3) out.push([0, 1, 8, 14, -8, 14, 0, 1], [0, 6, 0, 9], [0, 11, 0, 12]);
  return out;
}

function crystal(v: number): number[][] {
  // A faceted quartz crystal in a two-pin can, with its own oscillation.
  const tip = [-4, 5, 0, -2][v];
  const out = [
    [-10, 9, -10, -9, 0, -18, 10, -9, 10, 9],
    [-10, -9, tip, -4, 10, -9], [0, -18, tip, -4, tip, 9],
    box(-14, 9, 14, 14, 1.5),
  ];
  for (const s of sides) {
    out.push([s * 6, 14, s * 6, 20]);
    const waves = [1, 3, 0, 2][v];
    for (let i = 0; i < waves; i++) {
      const a = s > 0 ? 0 : 180;
      out.push(arc(0, -1, 16 + i * 4, a - 28, a + 28));
    }
    if (v === 2) {
      const x = s * 19, y = -5 + s * 4;
      out.push([x, y - 6, x + 1.5, y - 1.5, x + 5, y, x + 1.5, y + 1.5, x, y + 6, x - 1.5, y + 1.5, x - 5, y, x - 1.5, y - 1.5, x, y - 6]);
    }
  }
  return out;
}

function ram(v: number): number[][] {
  const out = [
    [-10, -7, -10, 0, -6, 8, 6, 8, 10, 0, 10, -7],
    [...arc(-6, -7, 4, 180, 285), ...arc(0, -9, 5, 195, 345), ...arc(6, -7, 4, 255, 360)],
    ...face(0, -3, [0, 1, 3, 2][v]),
    [-6, 8, -16, 8, -16, 15, 16, 15, 16, 8, 6, 8],
  ];
  for (const s of sides) {
    const horn: number[] = [s * 8.5, -10];
    for (let i = 0; i <= 36; i++) {
      const a = Math.PI * (1.2 + i / 12), r = 10 - i / 5;
      horn.push(s * (18 + r * Math.cos(a)), -5 + r * Math.sin(a));
    }
    out.push(horn);
  }
  const pins = [6, 4, 9, 1][v];
  for (let i = 0; i < pins; i++) {
    const x = (i - (pins - 1) / 2) * [5, 6, 3.5, 0][v];
    out.push([x, 15, x, 20]);
  }
  return out;
}

function bee(v: number): number[][] {
  // A buzzer with two legs. More sound brings the wings up.
  const waves = [1, 0, 2, 3][v], tip = -13 - 2 * waves;
  const out = [
    [...arc(-8, 4, 9, 90, 270), ...arc(7, 4, 9, 270, 450), -8, 13],
    [-17, 2, -22, 4, -17, 6], [-8, -5, -8, 13], [-3, -5, -3, 13],
    [-8, -5, ...arc(-14, tip + 3, 4, 140, 310), 0, -5],
    [0, -5, ...arc(1, tip, 4, 195, 360), 4, -5],
    v === 1 ? [5, 1, 7, 2, 9, 1] : arc(7, 1, 1.6),
    v === 1 ? [5, 7, 10, 7] : arc(8, 7, 2),
  ];
  for (const s of sides) out.push([s * 6, 13, s * 6, 19]);
  for (let i = 0; i < waves; i++) out.push(arc(11, 4, 9 + i * 4, -38, 38));
  return out;
}

function fish(v: number): number[][] {
  // The trace through the fish carries the current in the caption.
  const out = [
    [-14, 0, -23, -8, -23, 8, -14, 0, -7, -7, 0, -10, 10, -10, 17, -7, 22, 0, 17, 7, 10, 10, 0, 10, -7, 7, -14, 0],
    [9, -7, 7, 0, 9, 7], arc(14, -2, 2), [17, 2, 20, 2],
  ];
  if (v === 0 || v === 3) {
    const trace = [];
    for (let i = 0; i <= 24; i++) trace.push(-9 + i * 0.6, -Math.sin(i * Math.PI / 12) * (v === 0 ? 4 : 1.7) + (v === 0 ? 0 : 2));
    out.push(trace);
    if (v === 3) out.push([-5, -3, 4, -3]);
  } else out.push([-9, 0, 4, 0], [-6, 4, -3, 4], [0, 4, 3, 4]);
  for (let i = 0; i <= v; i++) out.push(arc(26 + (i % 2) * 4.5, -3 - i * 5, 1.5 + i * 0.25));
  return v === 2 ? out.map((p) => p.map((a, i) => i % 2 ? a : -a)) : out;
}

function mouse(v: number): number[][] {
  const out = [
    [...arc(0, 0, 12, 180, 360), ...arc(0, 8, 12, 0, 180), -12, 0],
    [-12, 1, 12, 1], [0, -12, 0, 1], ...face(0, 7, [2, 3, 0, 1][v]),
    [0, -12, ...arc(5, -16, 5, 180, 270), 18, -21],
  ];
  for (const s of sides) {
    const ear = [7.5, -9.35, ...arc(13, -9, 6, 208, 443), 11.6, -3];
    out.push(ear.map((a, i) => i % 2 ? a : a * s));
    out.push([8 * s, 10, 18 * s, 7], [8 * s, 13, 18 * s, 15]);
    if (v === 2 || (s < 0 ? v === 0 : v === 1)) {
      out.push([s * 22, -9, s * 28, -9], [s * 21, -14, s * 25, -17], [s * 21, -4, s * 25, -1]);
    }
  }
  return out;
}

function tombstone(v: number): number[][] {
  const out = [
    [-15, 13, ...arc(0, -5, 15, 180, 360), 15, 13], box(-19, 13, 19, 18),
    ...letter('RIP', 0, -4, { h: 7, align: 'center', track: 1 }),
  ];
  // A resistor, an LED, a blown fuse or six vias engraved in the stone.
  if (v === 0) out.push([-11, 4, -8, 4, -6, 0, -2, 8, 2, 0, 6, 8, 8, 4, 11, 4]);
  if (v === 1) {
    out.push([-11, 6, -5, 6], [-5, 2, 3, 6, -5, 10, -5, 2], [3, 2, 3, 10], [3, 6, 11, 6]);
    for (const x of [-1, 5]) out.push([x, 2, x + 3, -1], [x + 1, -1, x + 3, -1, x + 3, 1]);
  }
  if (v === 2) out.push(box(-9, 0, 9, 8), [-12, 4, -9, 4, -5, 4, -2, 2], [2, 6, 5, 4, 12, 4]);
  if (v === 3) for (const x of [-7, 0, 7]) for (const y of [1, 8]) out.push(arc(x, y, 2));
  for (const s of sides) out.push([s * 19, 16, s * 24, 11, s * 24, 6], arc(s * 24, 4, 2));
  return out;
}

function cap(v: number): number[][] {
  // The short leg goes under the stripe of minus signs.
  const out = [
    [-13, -5, -13, 12, -11, 14, 11, 14, 13, 12, 13, -5], [-16, -5, 16, -5],
    [-6, 14, -6, 22], [6, 14, 6, 19], [7, -5, 7, 14], ...face(-3, 2, [3, 2, 1, 3][v]),
  ];
  for (let y = -1; y <= 9; y += 5) out.push([9, y, 11, y]);
  if (v === 0) out.push(
    [-20, -15, 0, -22, 20, -15, 0, -8, -20, -15], [20, -15, 20, 0], [18, 4, 20, 0, 22, 4],
    [-12, -12.2, -12, -5], [12, -12.2, 12, -5],
  );
  if (v === 1) out.push([-10, -5, -12, -21, 12, -21, 10, -5], [-10.5, -9, 10.5, -9], arc(2, 2, 3.2), [4.3, 4.3, 4.3, 10]);
  if (v === 2) out.push(arc(0, -5, 14, 180, 360), [-4, -12, 4, -12], [0, -16, 0, -8]);
  if (v === 3) out.push(
    [-16, -5, -23, -12, -12, -9, -9, -20, -5, -20, 0, -17, 5, -20, 9, -20, 12, -9, 23, -12, 16, -5],
    [-12, -9, 12, -9],
  );
  return out;
}

function storm(v: number): number[][] {
  const out = [
    [...arc(-13, -6, 7, 90, 270), ...arc(0, -8, 13, 201, 339), ...arc(13, -6, 7, 270, 450), -13, 1],
    ...face(0, -12, [2, 0, 1, 3][v]),
  ];
  const bolt = [0, 4, -5, 10, 1, 10, -2, 16];
  if (v === 0) out.push([0, 4, -6, 11, 2, 11, -2, 20]);
  if (v === 1) for (const x of [-15, -5, 5, 15]) out.push([x, 5, x - 3, 10], [x + 1, 12, x - 2, 16]);
  if (v === 2) {
    for (const s of sides) out.push(bolt.map((a, i) => i % 2 ? a - 1 : a + s * 10));
    out.push(Array.from({ length: 25 }, (_, i) => [i - 12, 19 - 3 * Math.sin(i * Math.PI / 6)]).flat());
  }
  if (v === 3) out.push([0, 4, -5, 9, 3, 9, 0, 14], [-10, 14, 10, 14], [-6, 18, 6, 18], [-2, 22, 2, 22]);
  if (v < 3) for (const s of sides) out.push(arc(24 * s, 19, 2), [22 * s, 19, [8, 0, 12][v] * s, 19]);
  return out;
}

function plug(v: number): number[][] {
  const out = [
    box(-14, -4, 14, 13, 2), [-8, 13, -8, 17, 8, 17, 8, 13], [-4, 17, -4, 22], [4, 17, 4, 22],
    ...face(0, 2, [2, 0, 3, 1][v]),
  ];
  if (v === 3) out.push(
    [...arc(-7, -13, 5, 90, 270), ...arc(7, -13, 5, 270, 450), -7, -8],
    [-7, -13, 7, -13], [-7, -8, -7, -4], [7, -8, 7, -4],
  );
  else {
    out.push([-11, -4, -11, -19, 11, -19, 11, -4]);
    for (const s of sides) out.push(box(s * 5 - 2, -15, s * 5 + 2, -10, 0.5));
  }
  for (const s of sides) {
    const x = s * 20;
    if (v < 2) {
      const d = v === 0 ? s : -s;
      out.push(arc(x, 0, 9, s > 0 ? -90 : 90, s > 0 ? 90 : 270), [x + s * 4, d * 5, x, d * 9, x + s * 4, d * 13]);
    } else if (v === 2) out.push([x, -7, x + s * 6, -12], [x, -2, x + s * 9, -2], [x, 3, x + s * 6, 8]);
  }
  return out;
}

function gate(v: number): number[][] {
  // AND, OR, XOR and NOT. Each face reacts to the result on its output wire.
  const inputs = ['11', '01', '11', '1'][v];
  const bit = (value: string, x: number, y: number) => letter(value, x, y + 3.5, { h: 7, align: 'center' });
  const out = [...bit(v < 2 ? '1' : '0', 27, 0), [v === 0 ? 12 : 14, 0, 21, 0]];
  if (v === 3) {
    out.push([-12, -13, 9, 0, -12, 13, -12, -13], arc(11.5, 0, 2.5), [-21, 0, -12, 0], ...bit(inputs, -27, 0));
    out.push([-8, -3, -6, -2], [-3, -2, -1, -3], [-8, 3, -6, 1, -4, 2]);
    return out;
  }
  if (v === 0) out.push([-12, -12, ...arc(0, 0, 12, -90, 90), -12, 12, -12, -12]);
  else {
    out.push([-15, -12, -6, -12, 2, -10, 8, -6, 14, 0, 8, 6, 2, 10, -6, 12, -15, 12]);
    for (let i = 0; i < v; i++) out.push(arc(-27 - 4 * i, 0, Math.sqrt(288), -45, 45));
  }
  for (let i = 0; i < 2; i++) {
    const y = i ? 6 : -6;
    out.push(...bit(inputs[i], -27, y), [-21, y, v === 0 ? -12 : -27 + Math.sqrt(288 - y * y), y]);
  }
  return [...out, ...face(-1, -2, [3, 2, 0][v])];
}

function trail(v: number): number[][] {
  // The road through the foothills is a length-tuned trace between two vias.
  const out = [
    [-25, 4, -16, -5, -12, -1], [-17, 4, 3, -16, 23, 4],
    [-4, -9, 0, -7, 3, -10, 6, -7, 10, -9],
    arc(-24, 10, 2.5), arc(24, 10, 2.5),
  ];
  if (v === 1) out.push([...arc(-15, -14, 6, 0, 270), ...arc(-9, -20, 6, 180, 90).slice(2)]);
  else if (v === 3) out.push([3, -16, 3, -23, 12, -21, 3, -19]);
  else out.push(arc(-15, -14, 5));
  const bends = [2, 1, 3, 0][v];
  const road = [-21.5, 10];
  for (let i = 0; i < bends; i++) {
    const x = (i - (bends - 1) / 2) * 14;
    road.push(x - 6, 10, x - 4, 12, x - 4, 16, x - 2, 18, x + 2, 18, x + 4, 16, x + 4, 12, x + 6, 10);
  }
  out.push([...road, 21.5, 10]);
  return v % 2 ? out.map((path) => path.map((a, i) => i % 2 ? a : -a)) : out;
}

function tape(v: number): number[][] {
  const out = [
    box(-25, -16, 25, 16, 2), box(-21, -12, 21, 6, 2),
    [-18, 16, -15, 10, 15, 10, 18, 16],
  ];
  for (const s of sides) {
    const x = s * 12;
    out.push(arc(x, -3, 5.5), arc(s * 10, 13, 1.3));
    for (let i = 0; i < 3; i++) {
      const a = (i * 120 + v * 30) * Math.PI / 180, c = Math.cos(a), t = Math.sin(a);
      out.push([x + 5.5 * c, -3 + 5.5 * t, x + 3 * c, -3 + 3 * t]);
    }
  }
  if (v < 2) out.push(...letter(v === 0 ? 'A' : 'B', 0, 1, { h: 8, align: 'center' }));
  if (v === 2) out.push([-2, -7, -2, 1], [2, -7, 2, 1]);
  if (v === 3) for (const x of [0, 5]) out.push([x, -7, x - 5, -3, x, 1, x, -7]);
  return out;
}

function iron(v: number): number[][] {
  // Turn the iron round the joint. The tip stays on the pad as the handle rises.
  const a = [35, 48, 30, 40][v] * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const out = [
    [0, 0, 6, -2, 18, -2], [0, 0, 6, 2, 18, 2],
    [8, -2, 8, 2], [12, -2, 12, 2], box(18, -6, 22, 6),
    [22, -4, 37, -4, 40, -1, 40, 1, 37, 4, 22, 4], [40, 0, 44, 0],
  ].map((p) => {
    for (let i = 0; i < p.length; i += 2) {
      const x = p[i], y = p[i + 1];
      p[i] = -7 + x * c + y * s;
      p[i + 1] = 11 - x * s + y * c;
    }
    return p;
  });
  const r = [4, 3, 5, 7][v];
  out.push(arc(-7, 11 + r, r, 180, 360), [-24, 11 + r, 17, 11 + r], arc(20, 11 + r, 3));
  out.push([-29, 5, -23, 5, -17, 11, -7, 11]);
  for (const p of vapour([1, 3, 2, 4][v])) out.push(p.map((x, i) => i % 2 ? x + 4 : x - 14));
  return out;
}

function ship(v: number): number[][] {
  const boat = [
    [-21, 2, 21, 2, 13, 10, -15, 10, -21, 2],
    [2, 2, 2, -18],
    v === 2 ? [2, -2, -15, -2, -10, -6, -5, -4, 2, -7] : [2, -18, -15, -2, 2, -2],
    v === 2 ? [6, -5, 17, -2, 6, -2, 6, -5] : [6, -12, 17, -2, 6, -2, 6, -12],
  ];
  for (let x = -10; x <= 10; x += 10) boat.push(arc(x, 6, 1.7));
  if (v === 3) tiltIcon(boat, 20, -3);
  // The waves under the hull are the same as on the oscilloscope.
  const sea: number[] = [];
  if (v === 1) {
    for (let x = -24; x < 24; x += 8) {
      const y = x % 16 ? 19 : 13;
      sea.push(x, y, x + 8, y);
    }
  } else if (v === 2) sea.push(-24, 17, 24, 17);
  else for (let i = 0; i <= 48; i++) sea.push(i - 24, 17 + 3 * Math.sin(i * Math.PI / 8));
  return [...boat, sea];
}

function octopus(v: number): number[][] {
  const out = [[-12, 2, ...arc(0, -6, 12, 180, 360), 12, 2, -12, 2], ...face(0, -9, [2, 3, 1, 0][v])];
  // Mirror four arms and put a plated hole just beyond the last bend of each.
  const arms = [
    [[1.5, 2, 1.5, 11, 5, 14.5, 5, 17], [5, 2, 5, 9, 13, 17], [8.5, 2, 8.5, 7, 15, 13.5, 21, 13.5, 26, 8.5, 26, 3], [12, 2, 18, 8, 20, 6, 20, -7]],
    [[1.5, 2, 1.5, 11.5, 4, 14, 4, 17], [5, 2, 5, 8, 11, 14, 11, 17], [8.5, 2, 8.5, 4.5, 18, 14, 18, 17], [12, 2, 25, 15, 25, 17]],
    [[1.5, 2, 1.5, 12, 7, 17, 16, 17], [5, 2, 5, 9, 9, 13, 20, 13, 27, 6, 27, -9], [8.5, 2, 8.5, 5, 13, 9.5, 19, 9.5, 23, 5.5, 23, 1], [12, 2, 15, 5, 18, 2, 18, -14]],
    [[1.5, 2, 1.5, 13, 4, 15.5, 4, 18], [5, 2, 5, 6, 10, 11, 10, 12], [8.5, 2, 8.5, 4, 16, 11.5, 16, 18], [12, 2, 15, 5, 20, 5, 23, 8, 23, 12]],
  ][v];
  for (const s of sides) for (const arm of arms) {
    const x = arm.at(-2)!, y = arm.at(-1)!;
    const a = Math.atan2(y - arm.at(-3)!, x - arm.at(-4)!);
    out.push(arm.map((p, i) => i % 2 ? p : s * p), arc(s * (x + 2 * Math.cos(a)), y + 2 * Math.sin(a), 2));
  }
  return out;
}

function owl(v: number): number[][] {
  const out = [
    [-14, -17, -5, -13, 5, -13, 14, -17, 14, 5, 9, 13, -9, 13, -14, 5, -14, -17],
    [-2.5, 1, 2.5, 1, 0, 5, -2.5, 1], [-9, 13, -4, 6], [9, 13, 4, 6],
    [-21, 17, 21, 17], arc(-23, 17, 2), arc(23, 17, 2),
  ];
  for (const s of sides) {
    const x = s * 6;
    out.push(arc(x, -5, 5), [x, 13, x, 19], [x - s * 3, 13, x - s * 3, 19]);
    if (v === 2) out.push([x - 3, -5, x, -3, x + 3, -5]);
    else out.push(arc(x + [1.5, 0, 0, -1.5][v], v === 1 ? -6.5 : -5, 1.6));
    if (v === 0) out.push([s * 14, 2, s * 20, 2, s * 25, -3, s * 25, -9], arc(s * 25, -11, 2));
    if (v === 3) out.push(arc(s * 23, 4, 2), [s * 23, 6, s * 23, 15]);
  }
  if (v === 1) out.push([...arc(24, -10, 6, 55, 305), ...arc(30, -10, 5.5, 242, 118)]);
  if (v === 2) out.push(...letter('Z', 18, 0, { h: 5 }), ...letter('Z', 25, -7, { h: 9 }));
  if (v === 3) out.push([-23, 2, -23, -16, -18, -21, 18, -21, 23, -16, 23, 2]);
  return out;
}

function dino(v: number): number[][] {
  const top = [-17, -12, -9, -21][v], tail = [-8, 1, 9, -1][v];
  const out = [
    [-30, tail, -21, 1, -12, -4, 4, -4, 10, -1, 13, top + 3, 16, top, 24, top, 28, top + 4, 28, top + 10, 20, top + 10,
      17, 9, 12, 13, 12, 18, 5, 18, 5, 12, -7, 12, -7, 18, -14, 18, -14, 10, -21, 7, -30, tail],
    [28, top + 7, 24, top + 7, 22, top + 5],
  ];
  for (const x of [-13, -8, 6, 11]) out.push([x, 18, x, 22]);
  if (v === 2) out.push([16, top + 3, 19, top + 6], [16, top + 6, 19, top + 3]);
  else out.push(arc(18, top + 4, 1.4));
  if (v === 3) {
    for (let y = 0; y < 8; y += 3) out.push([-12, y, -6, y, -3, y - 2, 4, y - 2]);
  } else {
    const n = [3, 2, 1][v];
    for (let i = 0; i < n; i++) out.push(arc((i - (n - 1) / 2) * 8 - 2, 4, 2.5));
  }
  return out;
}

function tv(v: number): number[][] {
  const out = [
    box(-23, -10, 23, 17, 3), box(-20, -7, 10, 14, 4), arc(16.5, -2, 3.5),
    [16.5, -2, 16.5 + 3.5 * Math.sin(v), -2 - 3.5 * Math.cos(v)],
  ];
  for (const s of sides) {
    const x = s * (10 + v * 2);
    out.push([0, -10, x, -19], arc(x, -20.5, 1.5), [s * 13, 17, s * 16, 21, s * 19, 21, s * 19, 17]);
  }
  for (let y = 5; y <= 12; y += 3) out.push([14, y, 19, y]);
  if (v === 0) out.push(...face(-5, 1, 0));
  if (v === 1) {
    for (let x = -15; x <= 5; x += 5) out.push([x, -7, x, 5]);
    out.push([-20, 5, 10, 5], [-12, 5, -12, 14], [2, 5, 2, 14]);
  }
  if (v === 2) out.push(box(1, -3, 5, 1, 0.5));
  if (v === 3) {
    out.push(...letter('3', -5, 9, { h: 11, align: 'center' }));
    for (const s of sides) for (const r of [8, 12]) {
      const a = s > 0 ? 0 : 180;
      out.push(arc(-5, 3.5, r, a - 28, a + 28));
    }
  }
  return out;
}

function meter(v: number): number[][] {
  // A narrow pass band. On overload the needle bends against the stop.
  const point = (a: number, r: number) => [r * Math.sin(a * Math.PI / 180), 10 - r * Math.cos(a * Math.PI / 180)];
  const needle = [0, 22, -50, 58][v];
  const out = [
    box(-25, -18, 25, 16, 3), arc(0, 10, 20, 220, 320), arc(0, 10, 2.5),
    [...point(needle, 2.5), ...point(needle, 19)], arc(0, 10, 25, 258, 282),
    [-20, 10, -14, 10], [14, 10, 20, 10], [17, 7, 17, 13],
  ];
  for (let i = -5; i <= 5; i++) out.push([...point(i * 10, 20), ...point(i * 10, i % 5 ? 22 : 24)]);
  for (const s of sides) out.push([s * 10, 16, s * 10, 21, s * 15, 21, s * 15, 16]);
  if (v === 3) out.push([...point(needle, 19), 21, 4], [28, -3, 32, -6], [28, 2, 33, 2], [28, 7, 32, 10]);
  return out;
}

function speaker(v: number): number[][] {
  const out = [
    box(-24, -8, -14, 8, 1.5), [-14, -6, 4, -17, 4, 17, -14, 6],
    arc(4, 0, 7, -90, 90), [-21, 8, -21, 14, -26, 19],
    [-17, 8, -17, 16, -22, 21],
  ];
  if (v === 0) for (const r of [12, 17, 22]) out.push(arc(4, 0, r, -42, 42));
  if (v === 1) out.push([16, -7, 30, 7], [16, 7, 30, -7]);
  if (v === 2) {
    const wave: number[] = [];
    for (let i = 0; i <= 32; i++) wave.push(14 + i * 0.58, 6 * Math.sin(i * Math.PI / 8));
    out.push(wave);
  }
  if (v === 3) out.push(arc(19, 6, 4), [23, 6, 23, -12, 30, -7, 30, -3]);
  return out;
}

function button(v: number): number[][] {
  const top = [-12, -4, -5, -18][v];
  const out = [box(-21, 5, 21, 15, 2), box(-15, top, 15, top + 7, 2)];
  for (const s of sides) {
    out.push([s * 9, 15, s * 9, 21]);
    if (v !== 3) out.push([s * 10, top + 7, s * 10, 5]);
    if (v === 0) out.push([s * 19, -9, s * 26, -9], [s * 18, -14, s * 22, -18]);
    if (v === 3) out.push([s * 19, -12, s * 19, -5], [s * 24, -8, s * 24, -2]);
  }
  if (v === 0) out.push([0, -23, 0, -16], [-4, -20, 0, -16, 4, -20]);
  if (v === 1) out.push([-7, -17, -2, -11, 8, -22]);
  if (v === 2) out.push(...vapour(3).map((l) => l.map((a, i) => i % 2 ? a - 5 : a)));
  if (v === 3) out.push([0, -11, -8, -8, 8, -4, -8, 0, 8, 4, 8, 5]);
  return out;
}

function satellite(v: number): number[][] {
  // Solar arrays either side of the receiver. Signal strength and the tilt change together.
  const out = [
    box(-9, -5, 9, 11, 2), ...face(0, 1, [0, 1, 3, 2][v]),
    [-7, -13, 7, -13], arc(0, -13, 7, 0, 180), [0, -6, 0, -5],
    [-5, 11, -7, 16, 7, 16, 5, 11],
  ];
  for (const s of sides) {
    out.push([s * 9, 3, s * 14, 3], box(22 * s - 8, -4, 22 * s + 8, 10));
    for (const x of [19, 25]) out.push([s * x, -4, s * x, 10]);
    out.push([s * 14, 3, s * 30, 3]);
  }
  for (let i = 0; i < v; i++) out.push(arc(0, -12, 4 + 3 * i, 225, 315));
  tiltIcon(out, [-22, -12, 0, 18][v]);
  return out;
}

function patch(v: number): number[][] {
  // Route a trace between the two pads, with a sticking plaster over the join.
  const out = [
    [...arc(-13, 0, 7, 90, 270), ...arc(13, 0, 7, 270, 450), -13, 7],
    [-7, -7, -7, 7], [7, -7, 7, 7],
  ];
  for (const s of sides) {
    for (const y of [-3, 3]) out.push(arc(s * 11, y, 1));
    out.push(arc(s * 15, 0, 1));
  }
  if (v === 0) out.push([-4, 0, 4, 0], [0, -4, 0, 4]);
  if (v === 1) out.push(...letter('B', 0, 4, { h: 8, align: 'center' }));
  if (v === 2) out.push([-7, 0, -5, 0, -3, -3, 0, 3, 3, -3, 5, 0, 7, 0]);
  if (v === 3) for (const y of [-3, 0, 3]) out.push([-4, y, y === 3 ? 1 : 4, y]);
  const [c, s] = tiltIcon(out, [-30, 18, -15, 30][v]);
  for (const side of sides) {
    const x = side * 20 * c, y = side * 20 * s;
    out.push([x, y, side * 23, y, side * 28, y + side * 5], arc(side * 30, y + side * 7, Math.sqrt(8)));
  }
  return out;
}

function shorts(v: number): number[][] {
  // Both ends are connected through the waistband.
  const hem = [15, 9, 13, 16][v];
  const out = [[-14, -11, -14, -17, 14, -17, 14, -11, -14, -11]];
  for (const s of sides) {
    out.push(
      [14 * s, -11, 19 * s, hem - 3, 4 * s, hem, 0, 1],
      [s * 14, -14, s * 24, -14], arc(s * 27, -14, 3),
      [s * 4, -11, s * 2, -7, s * 3, -4],
    );
    const x = s * 10;
    if (v === 0) out.push([x + 2, -5, x - 3, 2, x + 2, 2, x - 2, 9]);
    if (v === 1) out.push([s * 17.8, hem - 7, s * 2, hem - 4]);
    if (v === 2) for (let i = 0; i < 3; i++) out.push(arc(x + s * (i === 1 ? 2 : -1), i * 6 - 5, 1.6));
    if (v === 3) out.push([x, -5, x, 0], box(x - 2.5, 0, x + 2.5, 8), [x, 8, x, 12]);
  }
  return out;
}

function egg(v: number): number[][] {
  // A plated shell opens to reveal a code, then a chick with an aerial.
  const out = [arc(0, 2, 15, 0, 180), [-15, 2, -10, 6, -5, 2, 0, 6, 5, 2, 10, 6, 15, 2]];
  if (v < 2) {
    const y = v === 0 ? 2 : -8, top = v === 0 ? -9 : -14;
    out.push([-15, y, -13, top + 3, -10, top - 2, ...arc(0, top, 9, 210, 330), 10, top - 2, 13, top + 3, 15, y]);
    if (v === 0) {
      out.push([-14, -2, 14, -2], [-11, -9, -6, -9, -3, -6, 1, -6], arc(3, -6, 2));
    } else {
      out.push([-15, y, -10, y - 3, -5, y, 0, y - 3, 5, y, 10, y - 3, 15, y]);
      out.push(...letter('101', 0, 0, { h: 5.5, align: 'center' }));
    }
  } else {
    out.push([-11, 5.2, ...arc(0, -4, 11, 180, 360), 11, 5.2], [0, -15, 0, -19], arc(0, -21, 2));
    out.push([-3, -2, 3, -2, 0, 1, -3, -2]);
    for (const s of sides) {
      const x = s * 5;
      out.push(v === 2 ? [x, -8, x, -5] : [x - 2, -5, x, -7, x + 2, -5]);
      if (v === 3) out.push([s * 18, -6, s * 23, -9, s * 23, -13, s * 20, -13, s * 18, -11, s * 16, -13, s * 13, -13, s * 13, -9, s * 18, -6]);
    }
  }
  out.push([-11.2, 12, -6, 12, -3, 9, 1, 9], arc(3, 9, 2));
  return out;
}

/** Balance long notes on two lines, breaking at a word space where possible. */
function wrap(text: string): string[] {
  if (measure(text, 6) <= 62) return [text];
  let best = Math.ceil(text.length / 2), width = 80;
  for (let i = 1; i < text.length; i++) {
    if (text[i] !== ' ') continue;
    const w = Math.max(measure(text.slice(0, i), 6), measure(text.slice(i + 1), 6));
    if (w < width) { width = w; best = i; }
  }
  return [text.slice(0, best).trimEnd(), text.slice(best).trimStart()];
}

/** Use the generated caption for a blank message or one the pen cannot spell. */
export function motifMessage(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.slice(0, MOTIF_MESSAGE_MAX).trim() : '';
  return letterable(text) ? text : '';
}

/** Make the illustrated note for a variation, with the designer's own caption when it can be drawn. */
export function makeMotif(id: MotifId, variation: number, message = ''): { geometry: ArtGeometry; caption: string; capHeight: number } {
  const motif = MOTIFS.find((item) => item.id === id)!;
  const v = Math.abs(Math.trunc(variation)) % MOTIF_VARIATIONS;
  const caption = motifMessage(message) || motif.captions[v];
  const icon = motif.draw(v);
  const base = Math.max(...icon.flat().filter((_, i) => i % 2)) + 11;
  const lines = wrap(caption).flatMap((s, i) => letter(s, 0, base + 10 * i, { h: 6, align: 'center', track: 0.35 }));

  // Centre both parts together, including the weight of the pen at the outer edges.
  const all = [...icon, ...lines].flat();
  const xs = all.filter((_, i) => i % 2 === 0), ys = all.filter((_, i) => i % 2);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  const width = 0.007, scale = (1 - width) / Math.max(w, h);
  const stroke = (paths: number[][]): ArtShape => {
    for (const p of paths) for (let i = 0; i < p.length; i += 2) {
      p[i] = (p[i] - x0 - w / 2) * scale;
      p[i + 1] = (p[i + 1] - y0 - h / 2) * scale;
    }
    return { paths, closed: paths.map(() => false), fill: null, stroke: 'dark', width };
  };
  return { geometry: { shapes: [stroke(icon), stroke(lines)], w: w * scale + width, h: h * scale + width }, caption, capHeight: 6 * scale };
}
