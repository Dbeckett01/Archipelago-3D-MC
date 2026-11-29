var AR = {};
AR.VERSION = "4.8.1";
AR.MC = true;
(function(AR) {
/* ---- sim/util ---- */

/* Archipelago — shared utilities: seeded RNG, gradient noise, maths and colour helpers. */
(function (AR) {
  'use strict';

  // ---------------------------------------------------------------- RNG (mulberry32, savable state)
  function RNG(seed) {
    this.s = (seed >>> 0) || 1;
    this.spare = NaN;
  }
  RNG.prototype.next = function () {
    var t = (this.s = (this.s + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  RNG.prototype.range = function (a, b) { return a + (b - a) * this.next(); };
  RNG.prototype.int = function (n) { return Math.floor(this.next() * n); };
  RNG.prototype.chance = function (p) { return this.next() < p; };
  RNG.prototype.pick = function (arr) { return arr[Math.floor(this.next() * arr.length)]; };
  RNG.prototype.gauss = function () {
    if (this.spare === this.spare) { var v = this.spare; this.spare = NaN; return v; }
    var u, w, x;
    do {
      u = this.next() * 2 - 1;
      w = this.next() * 2 - 1;
      x = u * u + w * w;
    } while (x >= 1 || x === 0);
    var m = Math.sqrt(-2 * Math.log(x) / x);
    this.spare = w * m;
    return u * m;
  };
  RNG.prototype.getState = function () { return [this.s, this.spare === this.spare ? this.spare : null]; };
  RNG.prototype.setState = function (st) { this.s = st[0] >>> 0; this.spare = st[1] === null ? NaN : st[1]; };
  AR.RNG = RNG;

  // ---------------------------------------------------------------- gradient noise
  function Noise(seed) {
    var rng = new RNG(seed * 7919 + 13);
    var p = new Uint8Array(256);
    for (var i = 0; i < 256; i++) p[i] = i;
    for (i = 255; i > 0; i--) {
      var j = rng.int(i + 1);
      var t = p[i]; p[i] = p[j]; p[j] = t;
    }
    this.perm = new Uint8Array(512);
    for (i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    this.gx = new Float32Array(16);
    this.gy = new Float32Array(16);
    for (i = 0; i < 16; i++) {
      var a = i / 16 * Math.PI * 2;
      this.gx[i] = Math.cos(a);
      this.gy[i] = Math.sin(a);
    }
  }
  Noise.prototype.n = function (x, y) {
    var xf = Math.floor(x), yf = Math.floor(y);
    var fx = x - xf, fy = y - yf;
    var xi = xf & 255, yi = yf & 255;
    var perm = this.perm, gx = this.gx, gy = this.gy;
    var h00 = perm[perm[xi] + yi] & 15, h10 = perm[perm[xi + 1] + yi] & 15;
    var h01 = perm[perm[xi] + yi + 1] & 15, h11 = perm[perm[xi + 1] + yi + 1] & 15;
    var n00 = gx[h00] * fx + gy[h00] * fy;
    var n10 = gx[h10] * (fx - 1) + gy[h10] * fy;
    var n01 = gx[h01] * fx + gy[h01] * (fy - 1);
    var n11 = gx[h11] * (fx - 1) + gy[h11] * (fy - 1);
    var u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    var v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    var a = n00 + u * (n10 - n00), b = n01 + u * (n11 - n01);
    return (a + v * (b - a)) * 1.41;
  };
  Noise.prototype.fbm = function (x, y, oct) {
    var t = 0, amp = 1, f = 1, norm = 0;
    for (var i = 0; i < oct; i++) {
      t += amp * this.n(x * f + i * 17.31, y * f + i * 9.17);
      norm += amp; amp *= 0.5; f *= 2;
    }
    return t / norm;
  };
  Noise.prototype.ridged = function (x, y, oct) {
    var t = 0, amp = 1, f = 1, norm = 0;
    for (var i = 0; i < oct; i++) {
      var r = 1 - Math.abs(this.n(x * f + i * 31.7, y * f - i * 13.3));
      t += amp * r * r;
      norm += amp; amp *= 0.5; f *= 2;
    }
    return t / norm;
  };
  AR.Noise = Noise;

  // ---------------------------------------------------------------- maths
  var M = AR.M = {};
  M.clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  M.lerp = function (a, b, t) { return a + (b - a) * t; };
  M.smooth = function (e0, e1, x) {
    var t = (x - e0) / (e1 - e0);
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return t * t * (3 - 2 * t);
  };
  M.wrap01 = function (v) { return v - Math.floor(v); };
  M.hueDist = function (a, b) { var d = Math.abs(a - b) % 1; return d > 0.5 ? 1 - d : d; };
  M.circMean = function (a, b) {
    var d = b - a;
    if (d > 0.5) d -= 1; else if (d < -0.5) d += 1;
    return M.wrap01(a + d * 0.5);
  };

  // ---------------------------------------------------------------- colour (OKLab <-> sRGB)
  var C = AR.Color = {};
  function toLin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function fromLin(c) {
    c = c <= 0 ? 0 : c;
    var s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    s = s * 255;
    return s < 0 ? 0 : (s > 255 ? 255 : s);
  }
  C.rgb2lab = function (r, g, b, out) {
    r = toLin(r); g = toLin(g); b = toLin(b);
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    out = out || [0, 0, 0];
    out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return out;
  };
  C.lab2rgb = function (L, a, b, out) {
    var l = L + 0.3963377774 * a + 0.2158037573 * b;
    var m = L - 0.1055613458 * a - 0.0638541728 * b;
    var s = L - 0.0894841775 * a - 1.2914855480 * b;
    l = l * l * l; m = m * m * m; s = s * s * s;
    out = out || [0, 0, 0];
    out[0] = fromLin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    out[1] = fromLin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    out[2] = fromLin(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
    return out;
  };
  C.hex = function (h) {
    h = h.replace('#', '');
    return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)];
  };
  C.css = function (r, g, b, a) {
    if (a === undefined) return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
    return 'rgba(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ',' + a + ')';
  };
  C.labCss = function (L, a, b, alpha) {
    var o = C.lab2rgb(L, a, b);
    return C.css(o[0], o[1], o[2], alpha);
  };
  // OKLCh hue (0..1) -> css colour at given lightness/chroma (used for display crests and species palettes)
  C.hueCss = function (h, L, c, alpha) {
    var ang = h * Math.PI * 2;
    return C.labCss(L, c * Math.cos(ang), c * Math.sin(ang), alpha);
  };
  C.hueRgb = function (h, L, c) {
    var ang = h * Math.PI * 2;
    return C.lab2rgb(L, c * Math.cos(ang), c * Math.sin(ang));
  };

  // ---------------------------------------------------------------- formatting
  AR.fmt = function (n) {
    n = Math.round(n);
    var s = String(Math.abs(n)), out = '';
    while (s.length > 3) { out = ',' + s.slice(-3) + out; s = s.slice(0, -3); }
    return (n < 0 ? '-' : '') + s + out;
  };
})(typeof AR !== 'undefined' ? AR : (globalThis.AR = {}));


/* ---- sim/options ---- */

/* Archipelago — the choices made when a world is created: the world itself, and how its animals live. */
(function (AR) {
  'use strict';

  // key, group, label, hint, choices [value, label], default
  var LIST = [
    { k: 'size', g: 'world', label: 'World size', hint: 'Bigger worlds hold more islands and more animals, and run a little slower.',
      ch: [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['huge', 'Huge']], d: 'medium' },
    { k: 'water', g: 'world', label: 'Sea', hint: 'Less sea means bigger islands that join more easily.',
      ch: [['low', 'Less'], ['medium', 'Medium'], ['high', 'More']], d: 'medium' },
    { k: 'temp', g: 'world', label: 'Temperature', hint: 'Cold worlds have more ice and tundra; hot ones more desert and rainforest.',
      ch: [['cold', 'Cold'], ['mild', 'Mild'], ['hot', 'Hot']], d: 'mild' },
    { k: 'rain', g: 'world', label: 'Rainfall', hint: 'Dry worlds have wide deserts; wet ones are green almost everywhere.',
      ch: [['dry', 'Dry'], ['normal', 'Normal'], ['wet', 'Wet']], d: 'normal' },
    { k: 'year', g: 'world', label: 'Seasons', hint: 'How long each year lasts. Long years mean long winters.',
      ch: [['short', 'Short'], ['medium', 'Medium'], ['long', 'Long']], d: 'medium' },
    { k: 'ice', g: 'world', label: 'Ice ages', hint: 'How quickly the climate swings between warm spells and ice ages. Slow cycles give life time to adapt.',
      ch: [['off', 'Off'], ['slow', 'Slow'], ['medium', 'Medium'], ['fast', 'Fast']], d: 'medium' },
    { k: 'volcano', g: 'world', label: 'Volcanoes', hint: 'How often new volcanic islands rise from the sea.',
      ch: [['none', 'None'], ['rare', 'Rare'], ['normal', 'Normal'], ['often', 'Often']], d: 'normal' },
    { k: 'bloom', g: 'world', label: 'Desert blooms', hint: 'How often, on average, a wet season makes the desert flower and set seed: about every 25, 12 or 5 years. You can change this for a world as it runs, from the menu.',
      ch: [['never', 'Never'], ['rare', 'Rare'], ['sometimes', 'Sometimes'], ['often', 'Often']], d: 'sometimes' },
    { k: 'food', g: 'life', label: 'Food needs', hint: 'How much energy animals burn just staying alive.',
      ch: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High']], d: 'normal' },
    { k: 'life', g: 'life', label: 'Lifespan', hint: 'How long animals can live before old age takes them.',
      ch: [['short', 'Short'], ['normal', 'Normal'], ['long', 'Long']], d: 'normal' },
    { k: 'breed', g: 'life', label: 'Breeding', hint: 'How soon the young grow up and how often mothers can breed again.',
      ch: [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']], d: 'normal' },
    { k: 'mut', g: 'life', label: 'Mutation rate', hint: 'The founders’ starting mutation rate. It still evolves.',
      ch: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High']], d: 'normal' },
    { k: 'mate', g: 'life', label: 'Mate choice', hint: 'How fussy females are. Choosy females split species faster.',
      ch: [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['choosy', 'Choosy']], d: 'normal' },
    { k: 'hunt', g: 'life', label: 'Hunting', hint: 'How easily a hunter brings down the prey it catches.',
      ch: [['hard', 'Hard'], ['normal', 'Normal'], ['easy', 'Easy']], d: 'normal' }
  ];

  var NUM = {
    size: { small: 1.0, medium: 1.35, large: 1.7, huge: 2.05 },
    water: { low: -1, medium: 0, high: 1 },
    temp: { cold: -3, mild: 0, hot: 3 },
    rain: { dry: 0.78, normal: 1, wet: 1.22 },
    year: { short: 120, medium: 240, long: 480 },
    ice: { off: Infinity, slow: 240000, medium: 120000, fast: 48000 },
    volcano: { none: 0, rare: 0.05, normal: 0.15, often: 0.45 },
    bloom: { never: 0, rare: 25, sometimes: 12, often: 5 },   // average years between desert blooms
    first: { plants: 0 },
    food: { low: 0.84, normal: 1, high: 1.2 },
    life: { short: 0.65, normal: 1, long: 1.5 },
    breed: { slow: 1.35, normal: 1, fast: 0.75 },
    mut: { low: -2.0, normal: -1.55, high: -1.15 },
    mate: { relaxed: 0.45, normal: 1, choosy: 1.7 },
    hunt: { hard: 0.75, normal: 1, easy: 1.3 }
  };
  var CHOOSY = { relaxed: 0.3, normal: 0.45, choosy: 0.62 };

  var O = AR.Options = { LIST: LIST };
  O.defaults = function () {
    var o = {};
    LIST.forEach(function (e) { o[e.k] = e.d; });
    return o;
  };
  // fill in anything missing or unknown with the default
  O.normalize = function (o) {
    var out = { first: 'plants' };
    LIST.forEach(function (e) {
      var v = o && o[e.k];
      out[e.k] = NUM[e.k].hasOwnProperty(v) ? v : e.d;
    });
    return out;
  };
  O.values = function (o) {
    o = O.normalize(o);
    var v = {};
    LIST.forEach(function (e) { v[e.k] = NUM[e.k][o[e.k]]; });
    v.first = 0;
    v.choosy = CHOOSY[o.mate];
    return v;
  };
  // make the global tunables match this world's choices
  O.apply = function (o) {
    var v = O.values(o), C = AR.CFG;
    C.YEAR = v.year;
    C.costMul = v.food;
    C.lifeMul = v.life;
    C.breedMul = v.breed;
    C.assort = v.mate;
    C.huntMul = v.hunt;
    return v;
  };
  O.isDefault = function (o) {
    o = O.normalize(o);
    return LIST.every(function (e) { return o[e.k] === e.d; });
  };
  O.label = function (k, v) {
    var e = LIST.filter(function (x) { return x.k === k; })[0];
    if (!e) return v;
    var c = e.ch.filter(function (x) { return x[0] === v; })[0];
    return c ? c[1] : v;
  };
  // one-line summary of the choices that differ from the defaults
  O.describe = function (o) {
    o = O.normalize(o);
    var parts = [O.label('size', o.size) + ' world'];
    LIST.forEach(function (e) {
      if (e.k === 'size' || o[e.k] === e.d) return;
      var lbl = O.label(e.k, o[e.k]);
      var txt = {
        water: lbl === 'Less' ? 'less sea' : 'more sea', temp: lbl.toLowerCase(), rain: lbl.toLowerCase(),
        year: lbl.toLowerCase() + ' years', ice: e.k === 'ice' && o.ice === 'off' ? 'no ice ages' : lbl.toLowerCase() + ' ice ages',
        volcano: o.volcano === 'none' ? 'no volcanoes' : (o.volcano === 'often' ? 'frequent volcanoes' : 'rare volcanoes'),
        bloom: o.bloom === 'never' ? 'no desert blooms' : (o.bloom === 'often' ? 'frequent desert blooms' : 'rare desert blooms'),
        first: 'plant-eaters only', food: lbl.toLowerCase() + ' food needs', life: lbl.toLowerCase() + ' lives', breed: lbl.toLowerCase() + ' breeding',
        mut: lbl.toLowerCase() + ' mutation', mate: lbl.toLowerCase() + ' mate choice', hunt: lbl.toLowerCase() + ' hunting'
      }[e.k];
      parts.push(txt);
    });
    return parts.join(' · ');
  };
})(AR);


/* ---- sim/genetics ---- */

/* Archipelago — genome layout, phenotype derivation, recombination and mutation. */
(function (AR) {
  'use strict';
  var M = AR.M;

  // Each locus has two alleles (diploid). Quantitative loci are additive (phenotype = mean of alleles);
  // Mendelian loci use dominance. MUT is the heritable mutation-rate gene (log10 per-locus probability).
  var LOCI = [
    // id, label, min, max, sigma, kind
    ['SIZE', 'Body size', -5.0, 3.0, 0.12, 'q'],
    ['SPEED', 'Leg power', 0, 1, 0.05, 'q'],
    ['SENSE', 'Senses', 0, 1, 0.05, 'q'],
    ['FUR', 'Fur or blubber', 0, 1, 0.04, 'q'],
    ['ARMOR', 'Armour', 0, 1, 0.05, 'q'],
    ['DIET', 'Diet', 0, 1, 0.05, 'q'],
    ['BROWSE', 'Grass or leaves', 0, 1, 0.035, 'q'],
    ['SWIM', 'Swimming', 0, 1, 0.03, 'q'],
    ['ECON', 'Water economy', 0, 1, 0.035, 'q'],
    ['HEAT', 'Heat tolerance', 0, 1, 0.035, 'q'],
    ['STORE', 'Water storage', 0, 1, 0.035, 'q'],
    ['POISON', 'Poison', 0, 1, 0.035, 'q'],
    ['RESIST', 'Toxin resistance', 0, 1, 0.035, 'q'],
    ['COATL', 'Coat lightness', 0.14, 0.96, 0.025, 'q'],
    ['COATA', 'Coat red–green', -0.24, 0.24, 0.012, 'q'],
    ['COATB', 'Coat yellow–blue', -0.24, 0.26, 0.012, 'q'],
    ['DISP', 'Crest colour', 0, 1, 0.045, 'c'],
    ['PREF', 'Preferred crest', 0, 1, 0.045, 'c'],
    ['CHOOSY', 'Choosiness', 0, 1, 0.04, 'q'],
    ['CREST', 'Crest size', 0, 1, 0.04, 'q'],
    ['BROOD', 'Litter size', 0, 1, 0.04, 'q'],
    ['AGGR', 'Aggression', 0, 1, 0.04, 'q'],
    ['FEAR', 'Caution', 0, 1, 0.04, 'q'],
    ['SOCIAL', 'Herding', 0, 1, 0.04, 'q'],
    ['WARY', 'Wariness of bright prey', 0, 1, 0.04, 'q'],
    ['MUT', 'Mutation rate', -2.6, -0.9, 0.15, 'q'],
    ['N0', 'Marker 1', -50, 50, 0.10, 'n'],
    ['N1', 'Marker 2', -50, 50, 0.10, 'n'],
    ['N2', 'Marker 3', -50, 50, 0.10, 'n'],
    ['N3', 'Marker 4', -50, 50, 0.10, 'n'],
    ['PATTERN', 'Pattern', 0, 2, 0, 'm'],
    ['ALBINO', 'Albino', 0, 1, 0, 'm']
  ];
  var G = AR.G = {};
  G.LOCI = LOCI;
  G.N = LOCI.length;
  G.LEN = G.N * 2; // two alleles per locus
  LOCI.forEach(function (l, i) { G[l[0]] = i; });

  // Phenotype slots (Float32 per animal)
  var P = [
    'MASS', 'SPEED', 'SENSE', 'FUR', 'ARMOR', 'DIET', 'BROWSE', 'SWIM', 'ECON', 'HEAT', 'STORE', 'POISON', 'RESIST', 'CL', 'CA', 'CB', 'DISP', 'PREF',
    'CHOOSY', 'CREST', 'BROOD', 'AGGR', 'FEAR', 'SOCIAL', 'WARY', 'MU', 'PATTERN', 'ALBINO',
    // derived
    'LEN', 'VMAX', 'VSWIM', 'DMAX', 'RANGE', 'EMAX', 'COST', 'TLO', 'THI', 'ATK', 'DEF', 'EPLANT', 'EMEAT',
    'EGRASS', 'EBROWSE', 'EKELP', 'EPLANK', 'ESEED', 'EFRUIT', 'AQUA', 'LIFE', 'MATURE', 'NBROOD', 'VIS', 'CR', 'CG', 'CBL'
  ];
  G.P = {};
  P.forEach(function (k, i) { G.P[k] = i; });
  G.NP = P.length;

  // tunable constants (world options adjust YEAR and the *Mul factors; see options.js)
  var CFG = AR.CFG = {
    T: 60,                   // life-history time unit (ticks): lifespans and maturity are measured in these
    YEAR: 240,               // ticks per year (seasons)
    baseCost: 0.0105,        // energy per tick for mass 1 at rest
    armorSlow: 0.25, armorGrow: 0.1,   // armour slows an animal down and makes it grow up later
    armorShun: 0.6, armorHurt: 0.12,     // how much hunters shy away from armoured prey; how much a failed strike on armour hurts
    costSpeed: 0.5, costSense: 0.06, costArmor: 0.3, costPoison: 0.3, costResist: 0.22, costFur: 0.14, costCrest: 0.10,
    costSwim: 0.2, costOmni: 0,
    costEcon: 0.12, costHeat: 0.06, costStore: 0.16,   // thrifty kidneys, heat tolerance and a water store are not free
    landSwim: 0.22,          // how much worse swimmers are at handling land food (x swim squared)
    dietCorner: 0,           // >0: below this diet an animal lives on plants alone; above it each step trades plant digestion for meat digestion one for one
    pExp: 0, pLow: 0, plantA: 0.25, plantB: 1.1, meatExp: 1, meatOff: 0.22,  // a little meat ability is cheap; a hunter's gut is poor at plants
    deadMeat: 0.9,           // meat left on an animal that died of old age, hunger or cold (thin, and found late)
    huntMin: 0.45,
    snap: 0.25, snapKin: 0,   // snapKin: small young of its own kind (not its own family) can be snapped up too
    nurse: 0.9, nurseMin: 0.4,    // share of a youngster's needs its mother covers while it is at her side; she keeps this much for herself
    primeEscape: 0.8,            // most attacks a healthy grown animal in its prime can slip (with escBuild: if it is fleet and keen-sensed)
    socR: 7, senseCalm: 0.5,   // how near company, rivals and alarm calls count; how much keen senses cut needless flight
    fleeFar: 4, senseLook: 12, youngWeak: 0.2,   // farthest a hunter not after it frightens an animal; patches a keen nose checks; how weak the young are
    escBuild: 1, escSense: 0.35, // 1: that share depends on its legs against the hunter's and on its senses (escSense: how much the senses count)
    slowBreed: 0,  
    huntDrive: 0.5,          // how keen an animal is to hunt at all (the rest comes from its aggression)
    oddsK: 3,                // how steeply the odds of a kill rise with strength over defence
    atkDiet: 0.45,            // how much of an animal's fighting strength comes from a meat-eater's teeth and claws
    rSel: 0,                 // how much faster the smallest animals live (0: no faster than size alone gives)
    mutLoad: 0.05,           // chance that each new mutation in the body or behaviour is fatal before birth
    ecoW: 1.6, neutralW: 0.6, fertEco: 0.6,   // weight of ecological traits and of neutral markers in how far apart two genomes are            // how much longer meat-eaters wait between litters
    terr: 3,                 // grown meat-eaters of the same kind and sex close by before they move off (and females stop breeding)
    huntHunger: 0.25, gorge: 1.0, rot: 0.004,   // hunt only when this hungry; extra stomach of meat-eaters; carcass rot per tick              // chance per encounter of snapping up a much smaller animal within reach (meat-eaters only)
    moveCost: 0.010,         // * mass * (v/0.3)^2
    emaxPerMass: 10,
    biteP: 0.13, biteM: 0.5,
    thermalK: 0.075,
    // water: every animal loses water as it lives, faster in heat and dry air and the harder it works, and gets it back
    // by drinking fresh water, from what it eats (fresh plants, fruit and flesh are mostly water; dry seeds are not)
    // and from burning its food
    wNeed: 0.65,             // water lost per unit of energy spent, in mild damp air
    wMet: 0.15,              // water made by burning food, per unit of energy spent
    wHeat: 0.05, wT0: 20,    // extra loss per degree above wT0 (panting and sweating)
    wCap: 2.0,               // water an animal can lose before it is dehydrated, per unit of mass
    drink: 0.35,             // share of that refilled per tick of drinking
    thirstAt: 0.55,          // below this it starts to look for water
    dryHurt: 2.5,            // energy lost to dehydration (times resting cost, when it is as dry as it can get and live)
    restK: 1.0,              // base running cost while resting by its own kill
    callR: 60, callN: 300,    // females of kinds rarer than callN call males from up to callR cells away (0: off)
    carnLo: 0.35, carnHi: 0.7, terrDiet: 0.5,   // diets over which an animal takes up a hunter's habits (lying by its kill, going after food in big lumps) and keeps a territory
    splitMin: 0.04,          // smallest share of a species that can split off as a new one
    morphSp: 1,              // 1: a youngster of parents from two species joins the one whose diet it shares
    dietDom: 1,              // 0: diet alleles add up; 1: the more meat-eating allele is dominant
    plast: 0,                // how far an animal's gut shifts towards what it actually eats (0: not at all; its young start out like their mother)
    cubs: 0.6,                 // young meat-eaters smaller than this share of grown size follow their mother and eat at her kills (0: off)
    sameGap: 0.3,              // a meat-eater treats its own kind as game when their diets differ by more than this (0: never)
    meatPerMass: 2.4,        // energy in a body's flesh per unit of mass: a little less than it cost to grow (growthCost * 0.96)
    fatK: 0.6,               // share of a body's stored energy that an eater gets back
    toxinPerMass: 7.0,
    reach: 0.65,
    plantMax: 2.6, kelpMax: 1.4, plankMax: 0.6,
    seedK: 0.5, seedRate: 0.005, seedLoss: 0.0015,   // seed bank (share of grass), seed set per unit grass, loss per tick
    fruitK: 0.4, fruitRate: 0.004, fruitRot: 0.01,    // fallen fruit (share of leaves), fruit drop per unit leaves, rot per tick
    plankGrow: 0.012,
    seedPick: 0.035, fruitPick: 0.07,  // seeds and fruit are picked up one by one: most a mouth can gather per tick
    growthCost: 2.5,
    breedAt: 0.5,
    weakPrey: 0.6, oldWeak: 0.6,    // how much hunger and old age weaken an animal's defence
    assort: 1, assortDiet: 0.3,   // how much females favour males like themselves (and how much diet counts in that)
    patchMem: 1, momDef: 0.85, imgBase: 0.8,
    founderDiet: 0.25, founderSize: -1.5, founderSwim: 0.4,   // the first animals: jack of all trades, master of none
    forA: 0.4, forK: 1.15,   // grazing vs browsing: a muzzle halfway between gets two thirds of either food
    jbLo: -5, jbHi: 1.5,     // body sizes over which coarse grass and leaves go from poor fare to good
    costMul: 1, lifeMul: 1, breedMul: 1, huntMul: 1.3
  };

  function clampLocus(i, v) {
    var l = LOCI[i];
    if (l[5] === 'c') return M.wrap01(v);
    if (l[5] === 'm') return v;
    return v < l[2] ? l[2] : (v > l[3] ? l[3] : v);
  }
  G.clampLocus = clampLocus;

  // value of locus i for genome g (offset o): additive mean, circular mean or dominance
  G.locusValue = function (g, o, i) {
    var a = g[o + i * 2], b = g[o + i * 2 + 1];
    var kind = LOCI[i][5];
    if (kind === 'c') return M.circMean(a, b);
    // a meat-eater's jaws and gut can be dominant: one copy of a meat-eating allele is enough to make one
    if (i === G.DIET && CFG.dietDom) { var mx = a > b ? a : b, mn = (a + b) * 0.5; return mn + CFG.dietDom * (mx - mn); }
    return (a + b) * 0.5;
  };

  var sm = M.smooth;
  // digestion: plants and meat trade off. Neither comes free: every step towards meat costs plant digestion,
  // and the omnivore in between gets less from each food than a specialist and pays for both kinds of gut.
  G.ePlant = function (d) {
    var c = CFG.dietCorner;
    if (c > 0) return d <= c ? 1 : 1 - (d - c) / (1 - c);
    if (CFG.pExp > 0) { var v = 1 - d; return v <= 0 ? 0 : Math.pow(v, CFG.pExp); }
    return 1 - CFG.pLow * sm(0, 0.2, d) - (1 - CFG.pLow) * sm(CFG.plantA, CFG.plantB, d);
  };
  G.eMeat = function (d) {
    var c = CFG.dietCorner;
    if (c > 0) return d <= c ? 0 : (d - c) / (1 - c);
    var m0 = CFG.meatOff; return d <= m0 ? 0 : Math.pow((d - m0) / (1 - m0), CFG.meatExp);
  };
  G.omniCost = function (d) { var a = CFG.plantA; return sm(a - 0.03, a + 0.2, d) * (1 - sm(a + 0.2, a + 0.47, d)); };
  // Jarman-Bell: big bodies burn less per kilo and have long guts, so they can live on coarse grass and leaves;
  // small ones need rich food (seeds, fruit, plankton, meat)
  G.jb = function (size) { return sm(CFG.jbLo, CFG.jbHi, size); };
  // grazers have broad grinding muzzles, browsers narrow mouths and long reach: each is poor at the other's food
  G.eForage = function (x) { return CFG.forA + (1 - CFG.forA) * Math.pow(x, CFG.forK); };

  // how well a body uses each plant food, for a gut that gets ep of the most from plants;
  // written to out[o..o+5] in the order grass, leaves, kelp, plankton, seeds, fruit
  G.plantEff = function (size, browse, swim, ep, out, o) {
    var jb = G.jb(size), landK = 1 - CFG.landSwim * swim * swim;   // (flippers handle land food a little clumsily)
    out[o] = ep * (0.3 + 0.7 * jb) * G.eForage(1 - browse) * landK;
    out[o + 1] = ep * (0.5 + 0.5 * jb) * G.eForage(browse) * landK;
    // seaweed at the water's edge is there for anyone (if poorly handled); the rich kelp beds further out need swimmers
    out[o + 2] = ep * (0.55 + 0.45 * jb) * (0.35 + 0.65 * Math.pow(M.smooth(0, 0.45, swim), 0.7));
    // plankton is strained from open water: only for true swimmers
    out[o + 3] = ep * (0.2 + 0.8 * M.smooth(0.2, 0.8, swim));
    // seeds and fallen fruit: rich food at any size, but picked up one by one (see seedPick and fruitPick)
    out[o + 4] = ep * landK;
    out[o + 5] = ep * landK;
  };

  // Compute phenotype from genome g at offset go into ph at offset po.
  G.express = function (g, go, ph, po) {
    var Pk = G.P, val = G.locusValue;
    var size = val(g, go, G.SIZE);
    var mass = Math.pow(2, size);
    ph[po + Pk.MASS] = mass;
    var speed = val(g, go, G.SPEED), sense = val(g, go, G.SENSE), fur = val(g, go, G.FUR), armor = val(g, go, G.ARMOR);
    var diet = val(g, go, G.DIET), browse = val(g, go, G.BROWSE), swim = val(g, go, G.SWIM);
    var econ = val(g, go, G.ECON), heat = val(g, go, G.HEAT), store = val(g, go, G.STORE);
    var poison = val(g, go, G.POISON), resist = val(g, go, G.RESIST);
    ph[po + Pk.SPEED] = speed; ph[po + Pk.SENSE] = sense; ph[po + Pk.FUR] = fur; ph[po + Pk.ARMOR] = armor;
    ph[po + Pk.DIET] = diet; ph[po + Pk.BROWSE] = browse; ph[po + Pk.SWIM] = swim;
    ph[po + Pk.ECON] = econ; ph[po + Pk.HEAT] = heat; ph[po + Pk.STORE] = store;
    ph[po + Pk.POISON] = poison; ph[po + Pk.RESIST] = resist;
    // pattern: spotted(2) dominant over striped(1) dominant over plain(0)
    var pa = g[go + G.PATTERN * 2], pb = g[go + G.PATTERN * 2 + 1];
    ph[po + Pk.PATTERN] = Math.max(pa, pb);
    var albino = (g[go + G.ALBINO * 2] === 1 && g[go + G.ALBINO * 2 + 1] === 1) ? 1 : 0;
    ph[po + Pk.ALBINO] = albino;
    var cl = val(g, go, G.COATL), ca = val(g, go, G.COATA), cb = val(g, go, G.COATB);
    if (albino) { cl = 0.95; ca = 0.004; cb = 0.012; }
    ph[po + Pk.CL] = cl; ph[po + Pk.CA] = ca; ph[po + Pk.CB] = cb;
    var rgb = AR.Color.lab2rgb(cl, ca, cb);
    ph[po + Pk.CR] = rgb[0]; ph[po + Pk.CG] = rgb[1]; ph[po + Pk.CBL] = rgb[2];
    ph[po + Pk.DISP] = val(g, go, G.DISP);
    ph[po + Pk.PREF] = val(g, go, G.PREF);
    ph[po + Pk.CHOOSY] = val(g, go, G.CHOOSY);
    var crest = val(g, go, G.CREST);
    ph[po + Pk.CREST] = crest;
    var brood = val(g, go, G.BROOD);
    ph[po + Pk.BROOD] = brood;
    ph[po + Pk.AGGR] = val(g, go, G.AGGR);
    ph[po + Pk.FEAR] = val(g, go, G.FEAR);
    ph[po + Pk.SOCIAL] = val(g, go, G.SOCIAL);
    ph[po + Pk.WARY] = val(g, go, G.WARY);
    ph[po + Pk.MU] = Math.pow(10, val(g, go, G.MUT));

    // ---- derived
    var m34 = Math.pow(mass, 0.75), m10 = Math.pow(mass, 0.10);
    ph[po + Pk.LEN] = 1.05 * Math.cbrt(mass) * (1 + 0.1 * swim);
    // flippers are poor legs and armour is heavy: swimmers and armoured animals are slow on land
    // (a little webbing costs almost nothing; true flippers cost a lot, and full fins cannot walk at all.
    // In between are amphibious bodies, half fin and half leg, that can haul out onto the shore like mudskippers)
    var aqua = M.smooth(0.8, 1, swim);
    ph[po + Pk.AQUA] = aqua;
    // (half-fins still crawl at a fair pace on the beach; full fins cannot move on land at all)
    // (a store of water is heavy to carry)
    ph[po + Pk.VMAX] = (0.16 + 0.44 * speed) * m10 * (1 - CFG.armorSlow * armor) * (1 - 0.6 * swim * swim) * (aqua >= 0.97 ? 0 : Math.max(1 - aqua, 0.3)) * (1 - 0.18 * store);
    // in the water: weak swimmers paddle, strong ones are fast; armour drags
    ph[po + Pk.VSWIM] = (0.04 + 0.5 * swim) * m10 * (1 - 0.6 * armor) * (0.85 + 0.15 * speed);
    // how deep the water may be: anyone can wade at the water's edge, good swimmers use the whole shelf,
    // true swimmers (fins) go anywhere in the sea
    ph[po + Pk.DMAX] = (0.003 + 0.45 * Math.pow(swim, 1.4)) * (1 - 0.5 * armor) + 5 * aqua;
    ph[po + Pk.RANGE] = 4 + 18 * sense;
    // meat-eaters gorge and fast: they can store more
    ph[po + Pk.EMAX] = CFG.emaxPerMass * mass * (1 + CFG.gorge * M.smooth(0.4, 0.9, diet));
    ph[po + Pk.COST] = CFG.baseCost * CFG.costMul * m34 * (1 + CFG.costSpeed * speed * speed + CFG.costSense * sense * sense +
      CFG.costArmor * armor * Math.sqrt(armor) + CFG.costPoison * poison + CFG.costResist * resist + CFG.costFur * fur * fur +
      CFG.costCrest * crest * crest + CFG.costSwim * swim * swim + CFG.costOmni * G.omniCost(diet) +
      CFG.costEcon * econ + CFG.costHeat * heat + CFG.costStore * store * store);
    // comfortable temperatures: fur (or blubber) and bulk protect against cold but overheat in the heat;
    // heat tolerance (big ears, a lean build, a body that can run hot) pushes the upper limit up, and feels the cold more
    ph[po + Pk.TLO] = 12 - 32 * fur * (0.55 + 0.45 * Math.min(1.8, Math.cbrt(mass))) - (size > 0 ? 3 : 1.5) * size + 6 * heat;
    ph[po + Pk.THI] = 30 - 21 * fur - 2.5 * Math.max(0, size) + 9 * heat;
    ph[po + Pk.ATK] = Math.pow(mass, 0.85) * (1 - CFG.atkDiet + CFG.atkDiet * diet) * (0.7 + 0.6 * ph[po + Pk.AGGR]);
    ph[po + Pk.DEF] = Math.pow(mass, 0.85) * (0.75 + 1.3 * armor);
    var ep = G.ePlant(diet), em = G.eMeat(diet);
    ph[po + Pk.EPLANT] = ep;
    ph[po + Pk.EMEAT] = em;
    G.plantEff(size, browse, swim, ep, ph, po + Pk.EGRASS);
    // small animals live fast, like insects and mice: they grow up, breed and die young
    var fast = 1 - CFG.rSel * (1 - M.smooth(-4.5, -1, size));
    ph[po + Pk.LIFE] = CFG.T * 12 * Math.pow(mass, 0.2) * CFG.lifeMul * fast;
    ph[po + Pk.MATURE] = CFG.T * 2.0 * Math.pow(mass, 0.25) * (1 + CFG.armorGrow * armor) * CFG.breedMul * fast;
    ph[po + Pk.NBROOD] = 1 + Math.floor(brood * 4.999);
    // conspicuousness of the crest (bright, saturated display) adds to visibility
    ph[po + Pk.VIS] = crest;
  };

  // ---- a genome saved with an older list of genes (names in order), rewritten in today's layout.
  // Desert adaptation (before 4.7) splits into water economy, heat tolerance and a little water storage.
  G.V5_LOCI = ['SIZE', 'SPEED', 'SENSE', 'FUR', 'ARMOR', 'DIET', 'BROWSE', 'SWIM', 'XERIC', 'POISON', 'RESIST', 'COATL', 'COATA', 'COATB', 'DISP', 'PREF',
    'CHOOSY', 'CREST', 'BROOD', 'AGGR', 'FEAR', 'SOCIAL', 'WARY', 'MUT', 'N0', 'N1', 'N2', 'N3', 'PATTERN', 'ALBINO'];
  G.migrate = function (src, names, n, Out) {
    var oL = names.length * 2, out = new (Out || Float32Array)(n * G.LEN), at = {};
    names.forEach(function (k, i) { at[k] = i; });
    for (var a = 0; a < n; a++) {
      var so = a * oL, oo = a * G.LEN;
      for (var i = 0; i < G.N; i++) {
        var k = LOCI[i][0], j = at[k];
        for (var c = 0; c < 2; c++) {
          var v;
          if (j !== undefined) v = src[so + j * 2 + c];
          else if (at.XERIC !== undefined && (k === 'ECON' || k === 'HEAT' || k === 'STORE')) {
            var x = src[so + at.XERIC * 2 + c];
            v = k === 'ECON' ? x : (k === 'HEAT' ? 0.8 * x : 0.03 + 0.25 * x);
          } else v = LOCI[i][5] === 'm' || LOCI[i][5] === 'n' ? 0 : (LOCI[i][2] + LOCI[i][3]) / 2;
          out[oo + i * 2 + c] = v;
        }
      }
    }
    return out;
  };

  // ---- make a founder genome around a template phenotype (values per locus), with variation sd
  G.founder = function (rng, tmpl, g, o, sd) {
    for (var i = 0; i < G.N; i++) {
      var l = LOCI[i], kind = l[5];
      for (var k = 0; k < 2; k++) {
        var v;
        if (kind === 'm') {
          v = 0;
          if (i === G.PATTERN) v = tmpl.pattern !== undefined ? (rng.chance(0.85) ? tmpl.pattern : rng.int(3)) : 0;
          if (i === G.ALBINO) v = rng.chance(0.04) ? 1 : 0; // a few hidden carriers
        } else if (kind === 'n') {
          v = rng.gauss() * 0.15;
        } else {
          var base = tmpl[l[0]];
          if (base === undefined) base = (l[2] + l[3]) / 2;
          var spread = (l[3] - l[2]) * sd;
          if (l[0] === 'MUT') spread = 0.1;
          if (tmpl.sd && tmpl.sd[l[0]] !== undefined) spread = tmpl.sd[l[0]];
          v = clampLocus(i, base + rng.gauss() * spread);
        }
        g[o + i * 2 + k] = v;
      }
    }
  };

  // ---- child genome from two parents, with mutation; returns number of mutations
  G.inherit = function (rng, gm, om, gf, of, gc, oc, muM, muF) {
    var muts = 0, harm = 0;
    for (var i = 0; i < G.N; i++) {
      var a = gm[om + i * 2 + (rng.next() < 0.5 ? 0 : 1)];
      var b = gf[of + i * 2 + (rng.next() < 0.5 ? 0 : 1)];
      var l = LOCI[i], kind = l[5];
      // mother's allele mutates at her rate, father's at his
      for (var k = 0; k < 2; k++) {
        var v = k === 0 ? a : b;
        var mu = k === 0 ? muM : muF;
        if (kind === 'n') mu = 0.04; // fixed molecular clock for neutral markers
        else if (kind === 'm') mu = mu * 0.15;
        else if (i === G.MUT && mu < 0.04) mu = 0.04;   // the mutation-rate gene keeps varying, so the rate can follow conditions
        if (rng.next() < mu) {
          muts++;
          if (kind !== 'n' && i !== G.MUT) harm++;
          if (kind === 'm') {
            if (i === G.ALBINO) v = v ? 0 : (rng.next() < 0.3 ? 1 : 0);
            else v = rng.int(3);
          } else {
            var s = l[4];
            if (rng.next() < 0.04) s *= 5; // rare large-effect mutation
            v = clampLocus(i, v + rng.gauss() * s);
          }
        }
        gc[oc + i * 2 + k] = v;
      }
    }
    G.harm = harm;   // mutations that change the body or behaviour (most of them for the worse)
    return muts;
  };

  // weights for genetic compatibility distance (normalised by locus range); markers carry slow drift
  var CW = new Float32Array(G.N), CWF = new Float32Array(G.N);
  (function () {
    var w = { SIZE: 0.55, SPEED: 1.1, SENSE: 1.1, FUR: 1.3, ARMOR: 1.1, DIET: 1.6, BROWSE: 1.2, SWIM: 1.4, ECON: 1.0, HEAT: 0.8, STORE: 0.8, POISON: 1.0, RESIST: 0.6,
      COATL: 1.4, COATA: 2.6, COATB: 2.6, DISP: 2.2, PREF: 1.2, CHOOSY: 0.4, CREST: 0.6, BROOD: 0.5,
      AGGR: 0.6, FEAR: 0.4, SOCIAL: 0.4, WARY: 0.4, N0: 1, N1: 1, N2: 1, N3: 1 };
    // how a species lives (size, jaws, mouth, swimming) counts for more; the slow neutral clock for less
    var eco = { SIZE: 1, DIET: 1, BROWSE: 1, SWIM: 1, ECON: 1, HEAT: 1 }, neutral = { N0: 1, N1: 1, N2: 1, N3: 1 };
    G.setCW = function () {
      for (var i = 0; i < G.N; i++) {
        var k = LOCI[i][0];
        CW[i] = (w[k] || 0) * (eco[k] ? CFG.ecoW : 1) * (neutral[k] ? CFG.neutralW : 1);
        // fertility: how a body lives counts for less than in telling species apart, so that a family can
        // drift towards a new way of life without its young being sterile hybrids from the start
        CWF[i] = (w[k] || 0) * (eco[k] ? CFG.fertEco : 1) * (neutral[k] ? CFG.neutralW : 1);
      }
    };
  })();
  G.CW = CW; G.CWF = CWF;
  // genetic distance that decides how fertile a pairing is
  G.fertDist = function (va, vb) {
    var s = 0;
    for (var i = 0; i < G.N; i++) {
      var w = CWF[i];
      if (!w) continue;
      var d;
      if (LOCI[i][5] === 'c') d = M.hueDist(va[i], vb[i]);
      else d = va[i] - vb[i];
      s += w * w * d * d;
    }
    return Math.sqrt(s);
  };

  // write compatibility vector (weighted locus values) of genome g@o into v (length G.N)
  G.compatVec = function (g, o, v) {
    for (var i = 0; i < G.N; i++) {
      if (!CW[i] && !CWF[i]) { v[i] = 0; continue; }
      var kind = LOCI[i][5];
      if (kind === 'c') v[i] = M.circMean(g[o + i * 2], g[o + i * 2 + 1]);
      else if (i === G.DIET && CFG.dietDom) v[i] = G.locusValue(g, o, i);   // told apart by the jaws they show
      else v[i] = (g[o + i * 2] + g[o + i * 2 + 1]) * 0.5;
    }
    return v;
  };
  G.compatDist = function (va, vb) {
    var s = 0;
    for (var i = 0; i < G.N; i++) {
      var w = CW[i];
      if (!w) continue;
      var d;
      if (LOCI[i][5] === 'c') d = M.hueDist(va[i], vb[i]);
      else d = va[i] - vb[i];
      s += w * w * d * d;
    }
    return Math.sqrt(s);
  };
})(AR);


/* ---- sim/world ---- */

/* Archipelago — world generation, climate (ice ages, seasons, shifting deserts) and the growth of plants: grass and the
   seeds it sets, trees and the fruit they drop, kelp, and plankton in the open sea. Every animal evolves; plants are given. */
(function (AR) {
  'use strict';
  var M = AR.M, RNG = AR.RNG, Noise = AR.Noise, sm = M.smooth;

  var SYL1 = ['Ke', 'Or', 'Ma', 'Ta', 'Ny', 'Lu', 'Ha', 'Ve', 'Sol', 'Ar', 'Bel', 'Cor', 'Del', 'Es', 'Fen', 'Gal', 'Isk', 'Jor', 'Kal', 'Mor', 'Nal', 'Ost', 'Pel', 'Quen', 'Ros', 'Sar', 'Tor', 'Ul', 'Var', 'Wen', 'Yr', 'Zan', 'Ith', 'Ober', 'Tam', 'Rhu'];
  var SYL2 = ['ssa', 'rin', 'ru', 'lve', 'ra', 'mi', 'kan', 'do', 'via', 'tos', 'len', 'mar', 'is', 'ora', 'eth', 'und', 'ari', 'ona', 'ek', 'ul', 'ane', 'ith', 'ova', 'ar', 'eny', 'oth'];

  // biome ids: 0 sea, 1 ice sheet, 2 alpine, 3 tundra, 4 desert, 5 rainforest, 6 boreal forest, 7 temperate forest,
  // 8 savanna, 9 grassland, 10 dry scrub
  var BIOME_HEX = ['#1F5574', '#E9EEF1', '#8C877C', '#9C9C80', '#DCC18A', '#2B6436', '#355741', '#4B7A3B', '#B7AD62', '#8FA556', '#B49C6A'];
  var BIOME_NAME = ['Sea', 'Ice sheet', 'Alpine', 'Tundra', 'Desert', 'Rainforest', 'Boreal forest', 'Temperate forest', 'Savanna', 'Grassland', 'Dry scrub'];
  var BIOME_MOVE = [1, 1.35, 1.7, 1.15, 1.1, 1.45, 1.3, 1.3, 1.0, 1.0, 1.05];

  function World(seed, opts) {
    this.opts = AR.Options.normalize(opts);
    var v = this.v = AR.Options.values(this.opts);
    this.seed = seed >>> 0;
    this.wseed = seed >>> 0;   // (this.seed is soon taken by the seed bank: the world's own seed number lives on here)
    this.k = v.size;
    var W = this.W = Math.round(288 * this.k), H = this.H = Math.round(200 * this.k);
    this.N = W * H;
    this.waterK = v.water;
    this.waterOff = v.water < 0 ? 0.03 : (v.water > 0 ? -0.03 : 0);
    this.P0 = v.ice;
    var rng = this.rng = new RNG(this.seed ^ 0x9E3779B9);
    this.noise = new Noise(this.seed);
    this.noise2 = new Noise(this.seed + 101);
    this.noise3 = new Noise(this.seed + 202);
    this.cones = [];          // volcanic cones {x, y, h, r}
    this.genIslands(rng);
    this.genSills(rng);
    this.allocFields();
    this.computeElevation();
    this.computeRain();
    this.nameIslands(rng);
    this.genSprings();
    this.computeDrainage();
    this.climateInit(rng);
    this.sc = -Math.cos(this.seasonPhase(0) * 6.2832);
    this.updateClimate(0, true);
    // start with mature vegetation and stocked seas
    for (var i = 0; i < this.N; i++) {
      this.grass[i] = this.gmax[i] * 0.85; this.browse[i] = this.bmax[i] * 0.85;
      this.kelp[i] = this.kmax[i] * 0.85; this.plank[i] = this.pmax[i] * 0.85; this.seed[i] = this.smax[i] * 0.5; this.fruit[i] = 0;
    }
    this.updateClimate(0, true);   // again, so the ground colours see the plant cover
  }
  AR.World = World;
  World.BIOME_HEX = BIOME_HEX;
  World.BIOME_NAME = BIOME_NAME;

  World.prototype.genIslands = function (rng) {
    var W = this.W, H = this.H, k = this.k, wk = this.waterK;
    var isl = [];
    var n = Math.round((5 + rng.int(2)) * Math.pow(k, 1.25) * (wk < 0 ? 0.9 : (wk > 0 ? 1.15 : 1)));
    var rS = Math.pow(k, 0.4) * (wk < 0 ? 1.3 : (wk > 0 ? 0.92 : 1.12));
    var nBig = Math.max(2, Math.round(n * 0.35));
    // the first islands are spread down the map so that every climate band, from the polar north to the
    // tropical south, has some land
    var nb = Math.min(n, Math.max(4, Math.round(2.6 + 2.2 * k)));
    var bands = [];
    for (var b = 0; b < nb; b++) bands.push(0.1 + 0.8 * (b + 0.5) / nb);
    for (b = bands.length - 1; b > 0; b--) { var j = rng.int(b + 1), tb = bands[b]; bands[b] = bands[j]; bands[j] = tb; }
    var tries = 0, fails = 0;
    while (isl.length < n && tries < 6000) {
      tries++;
      var big = isl.length < nBig;
      var rx = (big ? rng.range(36, 52) : rng.range(20, 36)) * rS;
      var ry = rx * rng.range(0.5, 0.85);
      // some islands run north–south, so a single island spans several climates
      var rot = rng.chance(0.35) ? (rng.chance(0.5) ? 1 : -1) * Math.PI / 2 + rng.range(-0.45, 0.45) : rng.range(-0.8, 0.8);
      var x = rng.range(0.12, 0.88) * W, y;
      var banded = isl.length < nb && fails < 300;
      if (banded) y = H * (bands[isl.length] + rng.range(-0.04, 0.04));
      else y = rng.range(0.08, 0.92) * H;
      var ok = true;
      for (var q = 0; q < isl.length; q++) {
        var o = isl[q];
        var dx = (x - o.x), dy = (y - o.y);
        var need = (Math.max(rx, ry) + Math.max(o.rx, o.ry)) * 0.92 + 10;
        if (dx * dx + dy * dy < need * need) { ok = false; break; }
      }
      if (!ok) { if (banded) fails++; continue; }
      fails = 0;
      isl.push({ x: x, y: y, rx: rx, ry: ry, rot: rot, amp: big ? 1.0 : rng.range(0.8, 0.98) });
    }
    // islets
    var m = Math.round((3 + rng.int(4)) * Math.pow(k, 1.4) * (wk > 0 ? 1.4 : (wk < 0 ? 0.8 : 1)));
    for (var s = 0; s < m; s++) {
      var r = rng.range(5, 10) * Math.pow(k, 0.15);
      isl.push({ x: rng.range(0.08, 0.92) * W, y: rng.range(0.08, 0.92) * H, rx: r, ry: r * rng.range(0.6, 1), rot: rng.range(-1, 1), amp: rng.range(0.55, 0.75), islet: true });
    }
    this.islands = isl;
    // mountain spines along each major island's long axis
    this.spines = [];
    for (s = 0; s < isl.length; s++) {
      var I = isl[s];
      if (I.islet) continue;
      var c = Math.cos(I.rot), sn = Math.sin(I.rot);
      var off = rng.range(-0.35, 0.35) * I.ry;
      var len = I.rx * rng.range(0.5, 0.85);
      var cx = I.x - sn * off, cy = I.y + c * off;
      this.spines.push({ ax: cx - c * len, ay: cy - sn * len, bx: cx + c * len, by: cy + sn * len, w: I.ry * rng.range(0.38, 0.6), k: rng.range(0.7, 1.15) });
    }
  };

  // land bridges: minimum spanning tree between major islands with random sill depths, plus a few extras
  World.prototype.genSills = function (rng) {
    var maj = this.islands.filter(function (i) { return !i.islet; });
    var n = maj.length, inTree = [0], edges = [], k = this.k;
    function d(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
    while (inTree.length < n) {
      var best = null;
      for (var i = 0; i < inTree.length; i++) {
        for (var j = 0; j < n; j++) {
          if (inTree.indexOf(j) >= 0) continue;
          var dd = d(maj[inTree[i]], maj[j]);
          if (!best || dd < best.d) best = { a: inTree[i], b: j, d: dd };
        }
      }
      inTree.push(best.b);
      edges.push(best);
    }
    // a few extra (deeper) connections
    var extra = Math.round(2 * k);
    for (var e = 0; e < extra; e++) {
      var a = rng.int(n), b = rng.int(n);
      if (a === b) continue;
      var dup = edges.some(function (q) { return (q.a === a && q.b === b) || (q.a === b && q.b === a); });
      if (!dup && d(maj[a], maj[b]) < 150 * k) edges.push({ a: a, b: b, d: d(maj[a], maj[b]), extra: true });
    }
    this.sills = edges.map(function (q) {
      var A = maj[q.a], B = maj[q.b];
      // crest depth: shallow sills open in most ice ages, deep ones only in the coldest
      var u = rng.next();
      var crest = q.extra ? rng.range(-0.115, -0.08) : (u < 0.45 ? rng.range(-0.055, -0.022) : (u < 0.8 ? rng.range(-0.085, -0.06) : rng.range(-0.12, -0.095)));
      return { ax: A.x, ay: A.y, bx: B.x, by: B.y, crest: crest, w: rng.range(5, 9), bend: rng.range(-0.25, 0.25) };
    });
    // every world keeps at least one island that is rarely joined to the rest
    var deepest = 0;
    for (var s = 1; s < this.sills.length; s++) if (this.sills[s].crest < this.sills[deepest].crest) deepest = s;
    if (this.sills.length && this.sills[deepest].crest > -0.095) this.sills[deepest].crest = rng.range(-0.12, -0.098);
  };

  World.prototype.allocFields = function () {
    var N = this.N, f32 = function () { return new Float32Array(N); };
    this.elev = f32();
    this.rainLoc = f32();                 // rain from winds and mountains, before the latitude belts
    this.rain = f32();                    // current rainfall (0..~1.2)
    this.arid = f32();                    // water stress for animals (0..1): hot and dry
    this.tmean = f32();                   // annual mean temperature (deg C); sea cells: air over the sea
    this.tamp = f32();                    // seasonal swing (deg C)
    this.grass = f32(); this.gmax = f32(); this.ggrow = f32();
    this.browse = f32(); this.bmax = f32(); this.bgrow = f32();
    this.tox = f32();                     // share of leaves and fruit that are toxic
    this.kelp = f32(); this.kmax = f32();
    this.plank = f32(); this.pmax = f32();   // plankton: drifting algae, richest over cold shelves
    this.seed = f32(); this.smax = f32();    // seeds shed by grass: they lie on the ground through the winter
    this.fruit = f32(); this.frmax = f32();  // fruit dropped by trees: rots within weeks
    this.cover = f32();                   // tree cover: hides animals from one another
    this.soil = f32().fill(1);
    this.toxN = f32();
    this.land = new Uint8Array(N);
    this.ice = new Uint8Array(N);
    this.moveCost = f32();
    this.ground = new Float32Array(N * 3); // OKLab ground colour (camouflage background)
    this.islandOf = new Int16Array(N).fill(-1);
    this.biome = new Uint8Array(N);
    this.active = new Int32Array(N); this.nActive = 0;
    this.shoreN = new Int32Array(N).fill(-1);   // nearest shallow water (for land cells near the coast)
    this.shoreD = new Uint8Array(N); this.shoreQ = new Int32Array(N);
    // fresh water: drainage worked out from the relief, then rivers, lakes and springs from each climate pass
    this.dRecv = new Int32Array(N);       // the cell this cell's water runs on to
    this.dDown = new Int32Array(N);       // ...the same, but straight downhill inside hollows (how rivers are drawn)
    this.dOrd = new Int32Array(N);        // cells in drainage order: outlets first
    this.dFill = new Float32Array(N);     // elevation with every hollow filled to the level where it would spill
    this.ordBasin = new Int32Array(N);    // hollow (lake basin) of each place in that order, or -1
    this.basinOf = new Int32Array(N);
    this.bCells = new Int32Array(N);      // each hollow's cells, lowest first
    this.flow = f32();                    // water running through each cell (in rain units)
    this.wloss = f32();                   // what a dry cell takes from a stream passing through
    this.wtype = new Uint8Array(N);       // 1 river, 2 lake, 4 desert spring (oasis), 8 dry lake bed
    this.lakeLv = f32();                  // lake surface (elevation) on lake cells
    this.drink = new Uint8Array(N);       // fresh water to drink here
    this.fwN = new Int32Array(N).fill(-1); this.fwD = new Uint8Array(N).fill(255);   // nearest drinking water and how far
    this.bank = f32();                    // moisture for plants along rivers and around lakes and springs
    this.moist = f32();                   // how fresh and juicy the plants are (0 parched .. 1 lush)
    this.dryA = f32();                    // how dry the air is (0 humid .. 1 desert): thirsty work
    this.bloomK = f32();                  // share of a cell's rain brought by a desert bloom
    this.bloomP = f32();                  // where a bloom's rain falls heaviest
    this.sprod = f32().fill(1);           // seed set, relative to grass (deserts and blooms set more)
    this.hydroV = 0;
    this.rowT = new Float32Array(this.H); this.rowAmp = new Float32Array(this.H); this.rowBelt = new Float32Array(this.H);
    this.sc = -1;                         // seasonal coefficient: -1 midwinter .. +1 midsummer
  };

  function segDist(px, py, ax, ay, bx, by) {
    var vx = bx - ax, vy = by - ay;
    var t = ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy);
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    var dx = px - (ax + t * vx), dy = py - (ay + t * vy);
    return [Math.sqrt(dx * dx + dy * dy), t];
  }

  // continuous elevation function (cell units); used for cells and the hi-res render texture
  World.prototype.elevAt = function (x, y, detail) {
    var nz = this.noise, n2 = this.noise2;
    var wx = 14 * nz.fbm(x / 62 + 3.1, y / 62 + 1.7, 3);
    var wy = 14 * nz.fbm(x / 62 - 5.2, y / 62 + 8.3, 3);
    var X = x + wx, Y = y + wy;
    var mass = 0, isl = this.islands;
    for (var i = 0; i < isl.length; i++) {
      var I = isl[i];
      var dx = X - I.x, dy = Y - I.y;
      var c = Math.cos(I.rot), s = Math.sin(I.rot);
      var u = (dx * c + dy * s) / I.rx, v = (-dx * s + dy * c) / I.ry;
      var b = I.amp * Math.exp(-(u * u + v * v) * 1.6);
      if (b > mass) mass = b;
    }
    var h = mass * 0.56 - 0.31 + 0.22 * nz.fbm(X / 66, Y / 66, detail ? 6 : 5) + 0.045 * n2.fbm(X / 15, Y / 15, 3) + this.waterOff;
    // continental shelves: the first stretch below sea level is flattened into wide shallows
    if (h < 0) { var dpt = -h; h = -(dpt < 0.1 ? dpt * 0.6 : 0.06 + (dpt - 0.1) * 1.4); }
    // mountains
    var landish = sm(-0.05, 0.12, h);
    if (landish > 0) {
      var mtn = 0, sp = this.spines;
      for (var k = 0; k < sp.length; k++) {
        var S = sp[k];
        var r = segDist(X, Y, S.ax, S.ay, S.bx, S.by);
        var m = Math.exp(-(r[0] / S.w) * (r[0] / S.w)) * (0.35 + 0.65 * Math.sqrt(Math.sin(Math.PI * r[1]))) * S.k;
        if (m > mtn) mtn = m;
      }
      if (mtn > 0.01) {
        var rid = n2.ridged(X / 30 + 9, Y / 30 - 5, detail ? 6 : 5);
        h += mtn * landish * (0.62 * Math.pow(rid, 1.5) + 0.14);
      }
    }
    // sills (land bridges), slightly bent
    var sl = this.sills;
    for (var q = 0; q < sl.length; q++) {
      var L = sl[q];
      var mx = (L.ax + L.bx) / 2 + (L.by - L.ay) * L.bend, my = (L.ay + L.by) / 2 - (L.bx - L.ax) * L.bend;
      var r1 = segDist(x, y, L.ax, L.ay, mx, my), r2 = segDist(x, y, mx, my, L.bx, L.by);
      var dd = Math.min(r1[0], r2[0]);
      var wv = L.w * (1 + 0.35 * nz.n(x / 9 + q * 7, y / 9));
      if (dd < wv * 2.2) {
        var sill = L.crest - 0.09 * (dd / wv) * (dd / wv) + 0.012 * n2.fbm(x / 7, y / 7, 2);
        if (sill > h) h = sill;
      }
    }
    // volcanic cones
    var cn = this.cones;
    for (var z = 0; z < cn.length; z++) {
      var C = cn[z];
      var ddx = x - C.x, ddy = y - C.y, dv = Math.sqrt(ddx * ddx + ddy * ddy);
      if (dv < C.r * 3) {
        var cone = C.h * Math.exp(-Math.pow(dv / C.r, 1.15)) - 0.12 * C.h * Math.exp(-(dv / (C.r * 0.22)) * (dv / (C.r * 0.22)));
        cone += 0.03 * n2.fbm(x / 4 + z, y / 4, 2) * Math.exp(-dv / C.r);
        var base = h + cone * sm(C.r * 3, C.r * 0.8, dv);
        if (base > h) h = base;
      }
    }
    return h;
  };

  World.prototype.computeElevation = function (x0, y0, x1, y1) {
    var W = this.W, H = this.H;
    x0 = x0 || 0; y0 = y0 || 0; x1 = x1 === undefined ? W : x1; y1 = y1 === undefined ? H : y1;
    for (var y = y0; y < y1; y++) {
      for (var x = x0; x < x1; x++) {
        this.elev[y * W + x] = this.elevAt(x + 0.5, y + 0.5, false);
      }
    }
  };

  // moisture carried by the winds: westerlies in the north, trade winds from the east in the south.
  // Air picks up water over the sea and drops it on land, most of all on windward slopes, leaving
  // rain shadows behind mountains. The latitude belts (wet tropics, dry subtropics) are applied later.
  World.prototype.computeRain = function () {
    var W = this.W, H = this.H, e = this.elev, R = this.rainLoc;
    for (var y = 0; y < H; y++) {
      var lat = y / H, east = lat > 0.6;
      var m = 1.0, prev = 0;
      for (var s = 0; s < W; s++) {
        var x = east ? W - 1 - s : s;
        var i = y * W + x;
        var h = Math.max(0, e[i]);
        if (e[i] <= 0) {
          m += (1 - m) * 0.08;
          R[i] = 0.9;
        } else {
          var up = Math.max(0, h - prev);
          var p = m * (0.012 + 3.0 * up);
          if (p > m) p = m;
          m -= p;
          R[i] = M.clamp(0.25 + m * 0.55 + p * 9, 0, 1.1);
        }
        prev = h;
      }
    }
    var tmp = new Float32Array(this.N);
    for (var pass = 0; pass < 3; pass++) {
      for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
        var sum = 0, c = 0;
        for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
          var xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          sum += R[yy * W + xx]; c++;
        }
        tmp[y * W + x] = sum / c;
      }
      R.set(tmp);
    }
    for (var k = 0; k < this.N; k++) {
      var kx = k % W, ky = (k / W) | 0;
      R[k] = M.clamp(R[k] + 0.08 * this.noise3.fbm(kx / 40, ky / 40, 3), 0, 1.1);
      // patches of toxic plants (some places more than others)
      this.toxN[k] = M.clamp(0.5 + 0.9 * this.noise3.fbm(kx / 17 + 31, ky / 17 - 7, 3), 0, 1);
      // a desert bloom's storms are patchy
      this.bloomP[k] = M.clamp(0.5 + 1.1 * this.noise3.fbm(kx / 23 - 57, ky / 23 + 13, 2), 0, 1);
    }
  };

  // islands named by connected components of land at present-day sea level
  World.prototype.nameIslands = function (rng) {
    var N = this.N, W = this.W, H = this.H, e = this.elev, comp = new Int32Array(N).fill(-1), comps = [];
    var stack = new Int32Array(N);
    for (var i = 0; i < N; i++) {
      if (e[i] <= 0 || comp[i] >= 0) continue;
      var id = comps.length, sp = 0, area = 0, sx = 0, sy = 0, peak = -1, peakI = i;
      stack[sp++] = i; comp[i] = id;
      while (sp) {
        var c = stack[--sp];
        area++; sx += c % W; sy += (c / W) | 0;
        if (e[c] > peak) { peak = e[c]; peakI = c; }
        var cx = c % W, cy = (c / W) | 0;
        if (cx > 0 && e[c - 1] > 0 && comp[c - 1] < 0) { comp[c - 1] = id; stack[sp++] = c - 1; }
        if (cx < W - 1 && e[c + 1] > 0 && comp[c + 1] < 0) { comp[c + 1] = id; stack[sp++] = c + 1; }
        if (cy > 0 && e[c - W] > 0 && comp[c - W] < 0) { comp[c - W] = id; stack[sp++] = c - W; }
        if (cy < H - 1 && e[c + W] > 0 && comp[c + W] < 0) { comp[c + W] = id; stack[sp++] = c + W; }
      }
      comps.push({ id: id, area: area, cx: sx / area, cy: sy / area, peak: peakI });
    }
    var used = {};
    var named = comps.filter(function (c) { return c.area >= 120; }).sort(function (a, b) { return b.area - a.area; });
    this.isles = named.map(function (c, k) {
      var name, tries = 0;
      do { name = rng.pick(SYL1) + rng.pick(SYL2); tries++; } while ((used[name] || name.length > 8) && tries < 400);
      used[name] = 1;
      return { id: k, name: name, cx: c.cx, cy: c.cy, core: c.peak, area: c.area, comp: c.id };
    });
    // assign every cell to its nearest named island (multi-source BFS over all cells)
    var dist = new Int32Array(N).fill(1e9), q = new Int32Array(N), qh = 0, qt = 0;
    var compToIsle = {};
    this.isles.forEach(function (I) { compToIsle[I.comp] = I.id; });
    for (i = 0; i < N; i++) {
      if (comp[i] >= 0 && compToIsle[comp[i]] !== undefined) { this.islandOf[i] = compToIsle[comp[i]]; dist[i] = 0; q[qt++] = i; }
    }
    while (qh < qt) {
      var c2 = q[qh++], x2 = c2 % W, y2 = (c2 / W) | 0;
      var nb = [x2 > 0 ? c2 - 1 : -1, x2 < W - 1 ? c2 + 1 : -1, y2 > 0 ? c2 - W : -1, y2 < H - 1 ? c2 + W : -1];
      for (var k2 = 0; k2 < 4; k2++) {
        var nn = nb[k2];
        if (nn < 0 || dist[nn] <= dist[c2] + 1) continue;
        dist[nn] = dist[c2] + 1;
        this.islandOf[nn] = this.islandOf[c2];
        q[qt++] = nn;
      }
    }
  };

  World.prototype.isleName = function (id) { return id >= 0 && this.isles[id] ? this.isles[id].name : 'the open sea'; };

  // ---------------------------------------------------------------- climate
  // ice-age cycles: a slow sawtooth (long cooling, quick warming) of random length and depth;
  // deserts swell and shrink on their own slower rhythm, and more so in the cold, dry ice ages
  World.prototype.climateInit = function (rng) {
    this.crng = new RNG(this.wseed ^ 0x51ED270B);
    var r = this.crng, PA = isFinite(this.P0) ? this.P0 : 120000;
    this.clim = {
      t0: 0, len: 0, amp: 0, cool: 0.78, ph: r.range(0, 6.28), plateau: 0,
      gi: 0.4, sea: 0.02 - 0.14 * 0.4, nudge: 0,
      A: 0.4, aNudge: 0,
      pa: 0.43 * PA * r.range(0.85, 1.15), pb: 0.71 * PA * r.range(0.85, 1.15), fa: r.range(0, 6.28), fb: r.range(0, 6.28)
    };
    if (isFinite(this.P0)) {
      // begin partway into a cooling phase so bridges open early on
      this.newCycle(-rng.range(0.25, 0.4) * this.P0, 0.75);
    }
    this.clim.gi = this.giTarget(0);
    this.clim.sea = 0.02 - 0.14 * this.clim.gi;
    this.clim.A = this.aTarget(0);
    this.clim.bloomOn = false; this.clim.bloomEnd = 0; this.clim.bloomN = 0; this.clim.bloomNext = -1;
    this.scheduleBloom(0);
  };

  // ---------------------------------------------------------------- desert blooms
  // Now and then a wet season reaches the desert belt: the desert flowers, grows fast and sets a seed bank that
  // lasts for years. The world options set how often on average (the gaps vary).
  function hash01(a, b) {
    var h = Math.imul((a ^ 0x5BD1E995) >>> 0, 0x27D4EB2D) ^ Math.imul((b + 0x165667B1) >>> 0, 0x9E3779B1);
    h = Math.imul(h ^ (h >>> 15), 0x85EBCA77); h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE3D); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  World.prototype.scheduleBloom = function (t) {
    var c = this.clim, yrs = this.v.bloom;
    if (!(yrs > 0)) { c.bloomNext = -1; return; }
    var u = hash01(this.wseed, c.bloomN || 0);
    c.bloomNext = t + Math.max(AR.CFG.YEAR, Math.round(yrs * AR.CFG.YEAR * (0.35 + 1.3 * u)));
  };
  // (the world options were changed: the next bloom comes on the new rhythm)
  World.prototype.setBloomYears = function (yrs, t) {
    this.v.bloom = yrs;
    if (!this.clim.bloomOn) this.scheduleBloom(t);
  };
  World.prototype.startBloom = function (t) {
    var c = this.clim;
    c.bloomOn = true; c.bloomEnd = t + Math.round(AR.CFG.YEAR * 0.4); c.bloomN = (c.bloomN || 0) + 1;
    this.scheduleBloom(c.bloomEnd);
    this.climDue = true;
  };
  World.prototype.stepBloom = function (t) {
    var c = this.clim;
    if (c.bloomNext === undefined || c.bloomNext === null) { c.bloomOn = false; c.bloomN = c.bloomN || 0; this.scheduleBloom(t); }
    if (c.bloomOn) {
      if (t >= c.bloomEnd) { c.bloomOn = false; this.climDue = true; }
      else if (t === c.bloomEnd - Math.round(AR.CFG.YEAR * 0.2)) this.climDue = true;   // (half way: plants catch up)
    } else if (c.bloomNext >= 0 && t >= c.bloomNext) this.startBloom(t);
  };
  World.prototype.newCycle = function (t0, ampForce) {
    var r = this.crng, c = this.clim, P0 = this.P0;
    c.t0 = t0;
    c.plateau = r.range(0.12, 0.4) * P0;
    c.len = r.range(0.7, 1.35) * P0;
    c.amp = ampForce || (r.chance(0.25) ? r.range(0.9, 1.0) : r.range(0.45, 0.85));
    c.cool = r.range(0.7, 0.85);
    c.ph = r.range(0, 6.28);
  };
  World.prototype.giTarget = function (t) {
    var c = this.clim;
    if (!isFinite(this.P0)) return 0.22 + 0.04 * Math.sin(t / 9000 + c.ph);
    var tt = t - c.t0;
    if (tt < c.plateau) return 0.04 + 0.03 * Math.sin(tt / 2500 + c.ph);
    var u = (tt - c.plateau) / c.len;
    if (u >= 1) { this.newCycle(c.t0 + c.plateau + c.len); return this.giTarget(t); }
    var g;
    if (u < c.cool) g = c.amp * Math.pow(u / c.cool, 1.25);
    else g = c.amp * Math.pow(1 - (u - c.cool) / (1 - c.cool), 1.6);
    g += 0.07 * c.amp * Math.sin(u * Math.PI * 2 * 3 + c.ph) * Math.sin(u * Math.PI);
    return M.clamp(g + 0.04, 0, 1);
  };
  World.prototype.aTarget = function (t) {
    var c = this.clim;
    var osc = 0.6 * Math.sin(6.2832 * t / c.pa + c.fa) + 0.4 * Math.sin(6.2832 * t / c.pb + c.fb);
    return M.clamp(0.3 + 0.42 * (c.gi - 0.3) + 0.32 * osc + c.aNudge, 0, 1);
  };
  // called every tick (cheap)
  World.prototype.stepClimate = function (t) {
    var c = this.clim;
    var target = M.clamp(this.giTarget(t) + c.nudge, 0, 1);
    if (c.nudge !== 0) { c.nudge *= 0.99985; if (Math.abs(c.nudge) < 0.005) c.nudge = 0; }
    if (c.aNudge !== 0) { c.aNudge *= 0.99985; if (Math.abs(c.aNudge) < 0.005) c.aNudge = 0; }
    c.gi += (target - c.gi) * 0.004;
    var seaT = 0.02 - 0.14 * c.gi;
    c.sea += (seaT - c.sea) * 0.0016;
    c.A += (this.aTarget(t) - c.A) * 0.002;
    this.sc = -Math.cos(this.seasonPhase(t) * 6.2832);
    this.stepBloom(t);
  };
  World.prototype.tempOffset = function () { return 1.5 - 9 * this.clim.gi + this.v.temp; };
  // 0 midwinter .. 0.5 midsummer; every world begins in early spring
  World.prototype.seasonPhase = function (t) { var Y = AR.CFG.YEAR; return ((t + 0.22 * Y) % Y) / Y; };
  // temperature of cell i right now, including the season
  World.prototype.tempAt = function (i) { return this.tmean[i] + this.tamp[i] * this.sc; };

  // mean temperature at sea level by latitude (0 = far north, 1 = the equator in the south)
  function tLat(lat) { return -14 + 41 * Math.pow(Math.cos((78 * (1 - lat)) * Math.PI / 180), 1.4); }
  World.tLat = tLat;
  // rainfall belts: a dry polar north, wet westerlies, a desert belt in the subtropics that swells in arid
  // times (A near 1) and breaks up in wet ones, and the wet tropics in the far south
  function beltAt(lat, A) {
    var polar = 1 - 0.3 * Math.exp(-(lat / 0.11) * (lat / 0.11));
    var c = 0.69 + 0.035 * A, w = 0.05 + 0.06 * A, D = 0.6 + 0.35 * A;
    var z = (lat - c) / w, z2 = z * z;
    var dry = D * Math.exp(-z2 * z2 * 0.7);
    var trop = 0.3 * sm(0.8, 0.96, lat) * (1 - 0.55 * A);
    var westerlies = 0.12 * Math.exp(-((lat - 0.35) / 0.12) * ((lat - 0.35) / 0.12));
    return Math.max(0.04, 0.88 * polar - dry + trop + westerlies);
  }
  World.beltAt = beltAt;

  var BIOME_LAB = null, SEA_SHALLOW = null, SEA_DEEP = null, BARE = null, LAKE_LAB = null;
  function initLab() {
    if (BIOME_LAB) return;
    BIOME_LAB = BIOME_HEX.map(function (h) { var c = AR.Color.hex(h); return AR.Color.rgb2lab(c[0], c[1], c[2]); });
    SEA_SHALLOW = AR.Color.rgb2lab(56, 138, 156);
    SEA_DEEP = AR.Color.rgb2lab(17, 45, 76);
    BARE = AR.Color.rgb2lab(150, 128, 92);
    LAKE_LAB = AR.Color.rgb2lab(58, 120, 146);
  }

  // ---------------------------------------------------------------- rivers, lakes and springs
  // Evaporation and what plants give back to the air, by temperature (rain units): rain beyond it runs off
  function evapAt(tm) { return 0.1 + 0.014 * (tm > 0 ? tm : 0); }
  var LOSSK = 1.2;          // how much of a dry cell's shortfall it takes from a stream crossing it
  var QRIVER = 9;           // water (rain units) that makes a river worth drawing
  var QDRINK = 1.2;         // ...a stream worth drinking from
  var QBANK = 2.5;          // ...a stream that greens its banks
  var WET_R = 0.5;          // rain enough for puddles and brooks everywhere
  var FW_R = 40;            // how far (cells) animals know their way to water
  World.QRIVER = QRIVER;

  var N8X = [1, -1, 0, 0, 1, 1, -1, -1], N8Y = [0, 0, 1, -1, 1, -1, 1, -1];
  // Drainage, worked out once from the relief (and again after a volcano). A priority flood from the edges of the map
  // fills every hollow to the level where it would spill: that gives each cell the cell its water runs on to, and an
  // order in which to add up the water from upstream. The cells of each hollow come as one run in that order, right
  // after the cell on its rim where it would spill over, so its lake can be worked out in one go.
  World.prototype.computeDrainage = function () {
    var W = this.W, H = this.H, N = this.N, e = this.elev;
    var recv = this.dRecv, ord = this.dOrd, fill = this.dFill, down = this.dDown, ordB = this.ordBasin, bOf = this.basinOf;
    var done = new Uint8Array(N), pit = new Int32Array(N), ph = 0, pt = 0;
    var hk = new Float32Array(N + 1), hv = new Int32Array(N + 1), hn = 0;
    function push(v, k) {
      var i = ++hn;
      while (i > 1) { var p = i >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
      hk[i] = k; hv[i] = v;
    }
    function pop() {
      var top = hv[1], k = hk[hn], v = hv[hn], i = 1;
      hn--;
      while (true) {
        var l = i << 1; if (l > hn) break;
        var m = (l + 1 <= hn && hk[l + 1] < hk[l]) ? l + 1 : l;
        if (hk[m] >= k) break;
        hk[i] = hk[m]; hv[i] = hv[m]; i = m;
      }
      hk[i] = k; hv[i] = v;
      return top;
    }
    recv.fill(-1); down.fill(-1); ordB.fill(-1); bOf.fill(-1);
    function seed(c) { if (done[c]) return; done[c] = 1; fill[c] = e[c]; push(c, e[c]); }
    for (var x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
    for (var y = 1; y < H - 1; y++) { seed(y * W); seed(y * W + W - 1); }
    var no = 0, nb = 0, bS = [], bE = [], bRim = [], bLvl = [], cur = -1;
    while (ph < pt || hn > 0) {
      var c, fromPit = ph < pt;
      if (fromPit) c = pit[ph++];
      else { c = pop(); if (cur >= 0) { bE[cur] = no; cur = -1; } }
      var p = no++;
      ord[p] = c;
      if (fromPit) { ordB[p] = cur; bOf[c] = cur; }
      var f = fill[c], cx = c % W, cy = (c / W) | 0;
      for (var k = 0; k < 8; k++) {
        var nx = cx + N8X[k], ny = cy + N8Y[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        var n = ny * W + nx;
        if (done[n]) continue;
        done[n] = 1; recv[n] = c;
        if (e[n] <= f) {
          // below the flood: a hollow, whose cells come next
          fill[n] = f; pit[pt++] = n;
          if (cur < 0) { cur = nb++; bS.push(no); bE.push(no); bRim.push(c); bLvl.push(f); }
        } else { fill[n] = e[n]; push(n, e[n]); }
      }
    }
    if (cur >= 0) bE[cur] = no;
    this.nBasin = nb;
    this.bS = new Int32Array(bS); this.bE = new Int32Array(bE); this.bRim = new Int32Array(bRim); this.bLvl = new Float32Array(bLvl);
    this.bK = new Float32Array(nb);
    // each hollow's cells from the lowest up, which is how a lake fills it
    var bc = this.bCells;
    bc.set(ord);
    for (var b = 0; b < nb; b++) {
      if (this.bE[b] - this.bS[b] > 1) bc.subarray(this.bS[b], this.bE[b]).sort(function (a, z) { return e[a] - e[z]; });
    }
    // water runs on along the flood's paths, except inside a hollow, where it runs straight downhill to the bottom
    for (p = 0; p < N; p++) {
      c = ord[p];
      if (ordB[p] < 0) { down[c] = recv[c]; continue; }
      cx = c % W; cy = (c / W) | 0;
      var best = -1, be = e[c];
      for (k = 0; k < 8; k++) {
        nx = cx + N8X[k]; ny = cy + N8Y[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        n = ny * W + nx;
        if (e[n] < be) { be = e[n]; best = n; }
      }
      down[c] = best;
    }
  };

  // springs: groundwater welling up at fixed places, scattered over the land. In wet country they are just the
  // head of a brook; in the desert each is an oasis, with a pool, green ground and a short stream.
  World.prototype.genSprings = function () {
    var W = this.W, H = this.H, B = 13, out = [], q = [];
    for (var by = 0; by * B < H; by++) for (var bx = 0; bx * B < W; bx++) {
      if (hash01(this.wseed ^ 0x51A1, by * 977 + bx) > 0.55) continue;
      var x = Math.floor((bx + 0.15 + 0.7 * hash01(this.wseed ^ 0x7E11, by * 131 + bx)) * B);
      var y = Math.floor((by + 0.15 + 0.7 * hash01(this.wseed ^ 0x2C3D, by * 733 + bx)) * B);
      if (x >= W || y >= H || this.elev[y * W + x] < -0.06) continue;
      out.push(y * W + x);
      q.push(1.6 + 2.2 * hash01(this.wseed ^ 0x9AB, by * 51 + bx));
    }
    this.springs = new Int32Array(out);
    this.springQ = new Float32Array(q);
  };

  // run the rain off the land: rivers, lakes and their overflow, springs, drinking water and green banks
  World.prototype.computeWater = function (force) {
    var W = this.W, H = this.H, N = this.N, land = this.land, R = this.rain;
    var flow = this.flow, loss = this.wloss, ord = this.dOrd, ordB = this.ordBasin, recv = this.dRecv;
    var wt = this.wtype, lakeLv = this.lakeLv, bank = this.bank, drink = this.drink, bloomK = this.bloomK;
    var spr = this.springs, sq = this.springQ;
    for (var s = 0; s < spr.length; s++) if (land[spr[s]]) flow[spr[s]] += sq[s];
    var wasLake = this.wasLake || (this.wasLake = new Uint8Array(N));
    for (var i = 0; i < N; i++) { wasLake[i] = wt[i] & 2; wt[i] = 0; lakeLv[i] = -9; }
    var bS = this.bS;
    // from the farthest upstream to the outlets
    for (var p = N - 1; p >= 0; p--) {
      var b = ordB[p];
      if (b >= 0) { this.fillBasin(b, wasLake, force); p = bS[b]; continue; }   // (next: the hollow's rim)
      var c = ord[p];
      if (!land[c]) continue;   // the sea takes it
      var out = flow[c] - loss[c];
      if (out > 0 && recv[c] >= 0) flow[recv[c]] += out;
    }
    // rivers, drinking water and the springs that make desert oases
    for (i = 0; i < N; i++) {
      drink[i] = 0;
      if (!land[i]) continue;
      var fl = flow[i];
      if (fl >= QRIVER && !(wt[i] & 2)) wt[i] |= 1;
      if ((wt[i] & 2) || fl >= QDRINK || R[i] >= WET_R || bloomK[i] > 0.3) drink[i] = 1;
    }
    for (s = 0; s < spr.length; s++) { var c2 = spr[s]; if (land[c2] && R[c2] < 0.35 && !(wt[c2] & 2)) { wt[c2] |= 4; drink[c2] = 1; } }
    // green banks: rivers, lakes and springs water the ground beside them
    bank.fill(0);
    for (i = 0; i < N; i++) {
      if (!land[i]) continue;
      var v, rad;
      if (wt[i] & 2) { v = 0.62; rad = 1; }
      else if (wt[i] & 4) { v = 0.62; rad = 2; }
      else if (flow[i] >= QBANK) { fl = flow[i]; v = M.clamp(0.34 + 0.09 * Math.log2(fl / QBANK), 0.34, 0.75); rad = fl < 25 ? 1 : (fl < 120 ? 2 : 3); }
      else continue;
      var x0 = i % W, y0 = (i / W) | 0;
      for (var dy = -rad; dy <= rad; dy++) for (var dx = -rad; dx <= rad; dx++) {
        var xx = x0 + dx, yy = y0 + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        var dd = Math.sqrt(dx * dx + dy * dy);
        if (dd > rad + 0.5) continue;
        var vv = v * (1 - 0.25 * dd / (rad + 0.5)), n = yy * W + xx;
        if (bank[n] < vv) bank[n] = vv;
      }
    }
    this.findWater();
    this.hydroV++;
  };

  // one hollow: its streams run down to the bottom, where a lake fills it until what evaporates matches what runs
  // in. A full lake spills over its rim; a dry hollow leaves a bare lake bed.
  World.prototype.fillBasin = function (b, wasLake, force) {
    var e = this.elev, land = this.land, flow = this.flow, loss = this.wloss, down = this.dDown, bc = this.bCells;
    var s = this.bS[b], en = this.bE[b], n = en - s, pool = 0;
    for (var q = en - 1; q >= s; q--) {
      var c = bc[q];
      if (!land[c]) continue;   // (a hollow that dips below the sea is an arm of the sea: it takes the water)
      var out = flow[c] - (wasLake[c] ? 0 : loss[c]);
      if (out <= 0) continue;
      var d = down[c];
      if (d >= 0) flow[d] += out; else pool += out;
    }
    var lo = bc[s];
    if (!land[lo]) return;
    var lvl = this.bLvl[b], depth = lvl - e[lo];
    // too shallow to hold a lake, or under an ice sheet: the water runs on
    if (depth < 0.004 || this.tmean[lo] < -7.5) { flow[this.bRim[b]] += pool; return; }
    var ev = Math.max(0.05, 1.25 * evapAt(this.tmean[lo]) - this.rain[lo]);
    var k = pool / ev, k0 = this.bK[b];
    if (k > n) k = n;
    if (!force) k = k0 + (k - k0) * 0.35;
    this.bK[b] = k;
    var nk = Math.floor(k + 0.5), full = nk >= n;
    if (full) { nk = n; var over = pool - n * ev; if (over > 0) flow[this.bRim[b]] += over; }
    var wt = this.wtype, R = this.rain;
    if (nk >= 1) {
      var lv = full ? lvl : e[bc[s + nk - 1]] + 0.0005;
      for (q = s; q < s + nk; q++) {
        c = bc[q];
        if (lv - e[c] < 0.0004) continue;
        wt[c] |= 2; this.lakeLv[c] = lv;
      }
    }
    // the dry floor of a shrunken desert lake: salt and clay
    for (q = s + nk; q < en; q++) {
      c = bc[q];
      if (lvl - e[c] > Math.max(0.004, 0.45 * depth) && R[c] < 0.32) wt[c] |= 8;
    }
  };

  // how far each land cell is from drinking water (breadth first, up to FW_R cells), and where that water is
  World.prototype.findWater = function () {
    var W = this.W, H = this.H, N = this.N, land = this.land, drink = this.drink;
    var fN = this.fwN, fD = this.fwD, q = this.shoreQ, qt = 0;
    fN.fill(-1); fD.fill(255);
    for (var c = 0; c < N; c++) if (drink[c]) { fN[c] = c; fD[c] = 0; q[qt++] = c; }
    for (var qh = 0; qh < qt; qh++) {
      var a = q[qh], d = fD[a] + 1;
      if (d > FW_R) continue;
      var ax = a % W, ay = (a / W) | 0, src = fN[a];
      for (var k = 0; k < 4; k++) {
        var nx = ax + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = ay + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        var n = ny * W + nx;
        if (!land[n] || fD[n] !== 255) continue;
        fN[n] = src; fD[n] = d; q[qt++] = n;
      }
    }
  };
  World.BIOME_LAB = function () { initLab(); return BIOME_LAB; };

  // the slow climate pass: temperature, rain, land and sea, ice, biomes, what can grow where and the ground colour.
  // Seasons are added on the fly (tempAt), so this only needs to run every couple of hundred ticks.
  World.prototype.updateClimate = function (t, force) {
    initLab();
    var W = this.W, H = this.H, e = this.elev, cl = this.clim, sea = cl.sea, A = cl.A, gi = cl.gi, vt = this.v.temp, rm = this.v.rain;
    var C = AR.CFG, PM = C.plantMax, KM = C.kelpMax, PLM = C.plankMax;
    for (var y = 0; y < H; y++) {
      var lat = y / H;
      // polar amplification: the north swings much more than the tropics
      this.rowT[y] = tLat(lat) + 1.5 - gi * (13 - 8.5 * lat) + vt;
      this.rowAmp[y] = 2 + 13 * Math.pow(1 - lat, 1.3);
      this.rowBelt[y] = beltAt(lat, A) * rm;
    }
    var lab = this.ground, na = 0;
    if (this.drainDirty) { this.computeDrainage(); this.drainDirty = false; }
    var bloom = cl.bloomOn ? 1 : 0, BLR = 0.52, nBloom = 0;
    var flow = this.flow, wloss = this.wloss, bloomK = this.bloomK, dryA = this.dryA;
    // first: rain, land and sea, temperature, and the water that runs off the land
    for (y = 0; y < H; y++) {
      var Tr = this.rowT[y], Ar = this.rowAmp[y], Br = this.rowBelt[y];
      for (var x = 0; x < W; x++) {
        var i = y * W + x;
        var h = e[i];
        var tm = Tr - 15 * Math.max(0, h);
        var r = this.rainLoc[i] * Br;
        if (r > 1.2) r = 1.2;
        // a desert bloom: storms reach the dry country, patchily
        var bk = 0;
        if (bloom && r < BLR && h > sea) {
          var boost = (BLR - r) * (0.3 + 0.7 * this.bloomP[i]);
          r += boost; bk = boost / r;
          if (bk > 0.3) nBloom++;
        }
        bloomK[i] = bk;
        this.rain[i] = r;
        var isLand = h > sea ? 1 : 0;
        this.land[i] = isLand;
        if (isLand) {
          // hot, dry places: water stress, extra heat and bigger swings
          var arid = M.clamp((0.3 - r) / 0.25, 0, 1) * sm(4, 18, tm);
          this.arid[i] = arid;
          tm += 3.5 * arid;
          this.tmean[i] = tm; this.tamp[i] = Ar + 3 * arid;
          dryA[i] = M.clamp((0.62 - r) / 0.52, 0, 1);
          // what the land does not use or give back to the air runs off; a stream crossing dry ground shrinks
          var q0 = r - evapAt(tm);
          flow[i] = q0 > 0 ? q0 : 0;
          wloss[i] = q0 < 0 ? -q0 * LOSSK : 0;
          continue;
        }
        flow[i] = 0; wloss[i] = 0; dryA[i] = 0;
        {
          this.tmean[i] = tm; this.tamp[i] = Ar; this.arid[i] = 0;
          this.ice[i] = 0; this.gmax[i] = 0; this.bmax[i] = 0; this.ggrow[i] = 0; this.bgrow[i] = 0; this.smax[i] = 0; this.frmax[i] = 0;
          this.moveCost[i] = 1; this.biome[i] = 0; this.cover[i] = 0;
          var d = sea - h, Tw = tm < -1.8 ? -1.8 : tm;
          var shallow = 1 - sm(0.008, 0.07, d);
          var km = KM * shallow * (0.65 + 0.35 * Math.exp(-((Tw - 9) / 11) * ((Tw - 9) / 11)));
          // plankton blooms in cold water and over the shelves, where nutrients well up; warm open ocean is thin
          var fm = PLM * (0.3 + 0.7 * sm(22, 4, Tw)) * (0.12 + 0.88 * (1 - sm(0.03, 0.25, d)));
          this.kmax[i] = km; this.pmax[i] = fm;
          // sea colour: what a swimmer's coat is judged against
          var kd = sm(0, 0.1, d);
          lab[i * 3] = SEA_SHALLOW[0] + (SEA_DEEP[0] - SEA_SHALLOW[0]) * kd;
          lab[i * 3 + 1] = SEA_SHALLOW[1] + (SEA_DEEP[1] - SEA_SHALLOW[1]) * kd;
          lab[i * 3 + 2] = SEA_SHALLOW[2] + (SEA_DEEP[2] - SEA_SHALLOW[2]) * kd;
          if (km + fm > 0.02 || this.kelp[i] > 0.01 || this.plank[i] > 0.01) this.active[na++] = i;
          else { this.kmax[i] = 0; this.pmax[i] = 0; }
          continue;
        }
      }
    }
    this.bloomCells = nBloom;
    // then the water: rivers, lakes, springs and where animals can drink
    this.computeWater(force);
    // then the plants, which grow greener along rivers and around lakes and springs
    var bank = this.bank, wt = this.wtype, moist = this.moist, N = this.N, sprod = this.sprod;
    for (i = 0; i < N; i++) {
      if (!this.land[i]) continue;
      h = e[i]; tm = this.tmean[i]; r = this.rain[i]; arid = this.arid[i];
      var amp = this.tamp[i];
      this.kmax[i] = 0; this.pmax[i] = 0;
      var iced = tm < -7.5 ? 1 : 0;
      this.ice[i] = iced;
      var Ts = tm + amp;
      // what the plants get: rain, or the water of a river, lake or spring close by
      var rp = r, aridP = arid;
      if (bank[i] > r) { rp = bank[i]; aridP = M.clamp((0.3 - rp) / 0.25, 0, 1) * sm(4, 18, tm - 3.5 * arid); }
      moist[i] = sm(0.08, 0.65, rp);
      var lake = wt[i] & 2;
      var fT = sm(-1, 15, Ts) * (1 - 0.45 * sm(29, 38, tm));   // short northern summers still bloom
      var fR = sm(0.03, 0.7, rp);
      var fresh = h < 0 ? 0.75 : 1; // newly exposed sea floor is poorer at first
      var P = iced || lake ? 0 : PM * fT * (0.1 + 0.9 * fR) * this.soil[i] * fresh;
      // tree cover: needs rain and warm summers, thins out up mountains (a desert bloom's rain is too short for trees)
      var bk2 = bloomK[i], rpT = bk2 > 0 ? Math.max(r * (1 - bk2), bank[i]) : rp;
      var tau = iced || lake ? 0 : sm(0.3, 0.68, rpT) * sm(8, 13, Ts) * (1 - sm(0.42, 0.7, h));
      this.cover[i] = tau;
      this.gmax[i] = P * (1 - 0.78 * tau) * (1 - 0.4 * aridP);
      this.bmax[i] = P * (0.14 + 0.9 * tau) * (1 + 0.25 * sm(20, 26, tm) * tau) + P * 0.3 * aridP;
      // (the short-lived plants of a desert bloom grow fast)
      this.ggrow[i] = 0.03 * (0.3 + 0.7 * fR) * (1 + 2 * bk2);
      this.bgrow[i] = 0.0135 * (0.3 + 0.7 * fR);
      // seeds lie where grass grows. Desert plants put much of what little they grow into seed, which lies in the
      // sand for years (a seed bank), and a blooming desert sets far more than usual. Fruit falls under trees.
      this.smax[i] = C.seedK * this.gmax[i] * (1 + 2.5 * aridP) * (1 + 2 * bk2);
      sprod[i] = (1 + 1.2 * aridP) * (1 + 3 * bk2);
      this.frmax[i] = C.fruitK * this.bmax[i] * (0.3 + 0.7 * tau);
      // toxic plants: rich in rainforests, common in desert scrub, scattered elsewhere
      this.tox[i] = M.clamp(0.62 * sm(19, 24.5, tm) * sm(0.45, 0.8, rp) + 0.3 * aridP * sm(10, 20, tm) + 0.03 + 0.12 * this.toxN[i], 0, 0.8);
      // biome
      var b;
      if (iced) b = 1;
      else if (h > 0.5 && tm < 4) b = 2;
      else if (Ts < 9 && tm < 1) b = 3;
      else if (aridP > 0.55) b = 4;
      else if (tm > 20.5 && rp > 0.62) b = 5;
      else if (tau > 0.5) b = tm < 5 ? 6 : 7;
      else if (aridP > 0.22) b = 10;
      else b = tm > 18 ? 8 : 9;
      this.biome[i] = b;
      var mc = BIOME_MOVE[b];
      if (h > 0.4) mc += (h - 0.4) * 1.2;
      // (wading through a lake is slow going; a big river slows a crossing a little)
      if (lake) mc = 2.4; else if (wt[i] & 1) mc += 0.25;
      this.moveCost[i] = mc;
      // ground colour: biome, showing soil where it is grazed bare (open water on a lake)
      var c = lake ? LAKE_LAB : BIOME_LAB[b], L = c[0], Aa = c[1], Bb = c[2];
      if (b >= 3 && b !== 4 && !lake) {
        var cap = this.gmax[i] + this.bmax[i];
        var cover = cap > 0 ? M.clamp((this.grass[i] + this.browse[i]) / (cap + 0.01), 0, 1) : 0;
        var kk = (1 - cover) * 0.55;
        L += (BARE[0] - L) * kk; Aa += (BARE[1] - Aa) * kk; Bb += (BARE[2] - Bb) * kk;
      }
      lab[i * 3] = L; lab[i * 3 + 1] = Aa; lab[i * 3 + 2] = Bb;
      this.active[na++] = i;
    }
    this.nActive = na;
    this.findShore();
    this.climT = t;
    this.climDue = false;
  };

  // the water's edge: every land cell within a few steps of the sea knows where the nearest shallows are,
  // so animals living near the coast can go down to the shore to feed
  var SHORE_R = 9;
  World.prototype.findShore = function () {
    var W = this.W, H = this.H, N = W * H, land = this.land, e = this.elev, sea = this.clim.sea;
    var sh = this.shoreN, sd = this.shoreD, q = this.shoreQ, qt = 0;
    sh.fill(-1);
    for (var c = 0; c < N; c++) {
      if (land[c] || sea - e[c] > 0.03) continue;
      var x = c % W, y = (c / W) | 0;
      if ((x > 0 && land[c - 1]) || (x < W - 1 && land[c + 1]) || (y > 0 && land[c - W]) || (y < H - 1 && land[c + W])) { sh[c] = c; sd[c] = 0; q[qt++] = c; }
    }
    for (var qh = 0; qh < qt; qh++) {
      var a = q[qh], d = sd[a] + 1;
      if (d > SHORE_R) continue;
      var ax = a % W, ay = (a / W) | 0, src = sh[a];
      for (var k = 0; k < 4; k++) {
        var nx = ax + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = ay + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        var n = ny * W + nx;
        if (!land[n] || sh[n] >= 0) continue;
        sh[n] = src; sd[n] = d; q[qt++] = n;
      }
    }
  };

  // plants, kelp and plankton regrow logistically; grass sets seed and trees drop fruit in the warm season.
  // Each tick one eighth of the living cells is updated (dt = 8).
  var GSTEP = 8;
  World.prototype.growPlants = function (t) {
    var act = this.active, n = this.nActive, dt = GSTEP, sc = this.sc, land = this.land;
    var TM = this.tmean, TA = this.tamp;
    var G = this.grass, GM = this.gmax, GG = this.ggrow, B = this.browse, BM = this.bmax, BG = this.bgrow;
    var K = this.kelp, KM = this.kmax, F = this.plank, FM = this.pmax, SD = this.seed, SM = this.smax, FT = this.fruit, FTM = this.frmax;
    var C = AR.CFG, SR = C.seedRate, SL = C.seedLoss, FRR = C.fruitRate, ROT = C.fruitRot, PG = C.plankGrow, SPR = this.sprod;
    for (var j = t % GSTEP; j < n; j += GSTEP) {
      var i = act[j];
      var T = TM[i] + TA[i] * sc;
      if (land[i]) {
        var gm = GM[i], g = G[i];
        if (gm <= 0) { if (g > 0) G[i] = g * 0.9; }
        else if (g > gm) G[i] = g - (g - gm) * 0.02 * dt;
        else if (T < -2) { if (g > 0.25 * gm) G[i] = g - g * 0.0035 * dt; }   // winter die-back: roots survive
        else {
          var rg = GG[i] * sm(-2, 10, T);
          if (rg > 0) G[i] = g + dt * rg * (g + 0.18 * gm) * (1 - g / gm);
        }
        var bm = BM[i], bw = B[i];
        if (bm <= 0) { if (bw > 0) B[i] = bw * 0.9; }
        else if (bw > bm) B[i] = bw - (bw - bm) * 0.02 * dt;
        else if (T > -2) {
          var rb = BG[i] * sm(-2, 10, T);
          if (rb > 0) B[i] = bw + dt * rb * (bw + 0.18 * bm) * (1 - bw / bm);
        }
        // seeds: set by grass in the growing season, eaten, sprouting or rotting slowly, so a seed bank lasts the winter.
        // The flowers of a desert bloom set seed by the million, and a seed bank left by a good year runs down only slowly.
        var sv = SD[i], sm0 = SM[i];
        if (sm0 <= 0.005) { if (sv > 0) SD[i] = sv * 0.9; }
        else if (sv > sm0) SD[i] = sv - dt * SL * sv;
        else {
          sv += dt * (SR * (0.3 * GM[i] + 0.7 * G[i]) * sm(6, 16, T) * SPR[i] - SL * sv);
          SD[i] = sv > sm0 ? sm0 : (sv < 0 ? 0 : sv);
        }
        // fruit: ripens on the trees and falls, in summer (all year round in the tropics), and rots within weeks
        var fv0 = FT[i], fm0 = FTM[i];
        if (fm0 <= 0.005) { if (fv0 > 0) FT[i] = fv0 * 0.9; }
        else {
          fv0 += dt * (FRR * (0.3 * BM[i] + 0.7 * B[i]) * sm(11, 21, T) - ROT * fv0);
          FT[i] = fv0 > fm0 ? fm0 : (fv0 < 0 ? 0 : fv0);
        }
      } else {
        var km = KM[i], kv = K[i];
        if (km <= 0) { if (kv > 0) K[i] = kv * 0.9; }
        else if (kv > km) K[i] = kv - (kv - km) * 0.02 * dt;
        else if (T < -5) { if (kv > 0.4 * km) K[i] = kv - kv * 0.002 * dt; }   // dark, frozen winter seas
        else K[i] = kv + dt * 0.016 * (kv + 0.15 * km) * (1 - kv / km);
        var fm = FM[i], fv = F[i];
        if (fm <= 0) { if (fv > 0) F[i] = fv * 0.9; }
        else if (fv > fm) F[i] = fv - (fv - fm) * 0.02 * dt;
        else F[i] = fv + dt * PG * (T < -3 ? 0.3 : 1) * (fv + 0.1 * fm) * (1 - fv / fm);
      }
    }
  };

  // snow buries food: grazing slows in deep cold
  World.prototype.snowFactor = function (c) {
    var t = this.tmean[c] + this.tamp[c] * this.sc;
    return t >= -2 ? 1 : (t <= -12 ? 0.3 : 1 - 0.07 * (-2 - t));
  };
  // frozen sea surface (pack ice) right now
  World.prototype.seaIce = function (c) { return this.tmean[c] + this.tamp[c] * this.sc < -5; };
  World.prototype.depth = function (c) { return this.clim.sea - this.elev[c]; };

  World.prototype.cellAt = function (x, y) {
    var W = this.W, H = this.H, cx = x | 0, cy = y | 0;
    if (cx < 0) cx = 0; else if (cx >= W) cx = W - 1;
    if (cy < 0) cy = 0; else if (cy >= H) cy = H - 1;
    return cy * W + cx;
  };
  World.prototype.isLand = function (x, y) {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return false;
    return this.land[(y | 0) * this.W + (x | 0)] === 1;
  };

  // volcano: add a cone and re-sample elevation around it
  World.prototype.addCone = function (x, y, h, r) {
    var W = this.W, H = this.H;
    this.cones.push({ x: x, y: y, h: h, r: r });
    this.drainDirty = true;   // (rivers find new courses round it)
    var x0 = Math.max(0, Math.floor(x - r * 3)), x1 = Math.min(W, Math.ceil(x + r * 3));
    var y0 = Math.max(0, Math.floor(y - r * 3)), y1 = Math.min(H, Math.ceil(y + r * 3));
    for (var yy = y0; yy < y1; yy++) for (var xx = x0; xx < x1; xx++) {
      var i = yy * W + xx;
      var old = this.elev[i];
      this.elev[i] = this.elevAt(xx + 0.5, yy + 0.5, false);
      if (this.elev[i] > old + 0.01) { this.soil[i] = 0; this.grass[i] = 0; this.browse[i] = 0; this.kelp[i] = 0; this.plank[i] = 0; this.seed[i] = 0; this.fruit[i] = 0; }
    }
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  };
  // soil slowly recovers on fresh lava
  World.prototype.weatherSoil = function (dt) {
    var S = this.soil;
    for (var i = 0; i < this.N; i++) if (S[i] < 1) { S[i] = Math.min(1, S[i] + 0.00004 * dt); }
  };
})(AR);


/* ---- sim/sim ---- */

/* Archipelago — agent simulation: behaviour, energy, foraging on land and at sea, predation, poison, breeding, death. */
(function (AR) {
  'use strict';
  var M = AR.M, G = AR.G, P = AR.G.P, CFG = AR.CFG;

  var CAP = 9000;           // max animals
  var CCAP = 3600;          // max carcasses
  var NP = G.NP, GL = G.LEN;
  var HS = 6;               // spatial hash cell size
  // animals rethink every few ticks: calm grazers less often, anything in danger or on the hunt more often
  var MAXN = 55;            // neighbours checked per decision
  var MAXH = 120;           // ... by a hunter looking for prey
  var MAXD = 40;            // possible predators checked per decision

  // phenotype slot indices as plain locals (hot loops)
  var pMASS = P.MASS, pDIET = P.DIET, pCL = P.CL, pCA = P.CA, pCB = P.CB, pMATURE = P.MATURE, pLEN = P.LEN,
    pDISP = P.DISP, pPREF = P.PREF, pCREST = P.CREST, pARMOR = P.ARMOR, pRESIST = P.RESIST, pPOISON = P.POISON,
    pAGGR = P.AGGR, pFEAR = P.FEAR, pSOCIAL = P.SOCIAL, pWARY = P.WARY, pSENSE = P.SENSE, pSWIM = P.SWIM, pBROWSE = P.BROWSE,
    pCHOOSY = P.CHOOSY, pNBROOD = P.NBROOD, pMU = P.MU, pLIFE = P.LIFE;

  var S = AR.STATE = { ROAM: 0, GRAZE: 1, HUNT: 2, SCAV: 3, FLEE: 4, COURT: 5, THERMO: 6, HERD: 7, EAT: 8, GUARD: 9, DRINK: 10 };
  AR.STATE_NAME = ['Roaming', 'Feeding', 'Hunting', 'Heading to a carcass', 'Fleeing', 'Courting', 'Seeking a better climate', 'Following the herd', 'Eating meat', 'Resting by its kill', 'Going to water'];
  AR.FOOD_NAME = ['grass', 'leaves', 'kelp', 'fish', 'carrion', 'prey', 'insects'];
  var D = AR.DEATH = { STARVE: 1, OLD: 2, PREY: 3, POISON: 4, DROWN: 5, LAVA: 6, COLD: 7, HEAT: 8, THIRST: 9 };
  AR.DEATH_NAME = ['', 'starvation', 'old age', 'predation', 'poison', 'drowning', 'lava', 'cold', 'heat', 'thirst'];
  // water in each kind of food (per unit eaten): fresh plants, fruit and flesh are mostly water, dry seeds are not
  var WF_SEED = 0.05, WF_FRUIT = 1.0, WF_SEA = 0.85, WF_KILL = 0.7, WF_CARRION = 0.45, WF_PREY = 0.75, WF_MILK = 1.0;

  function Sim(seed, opts) {
    opts = opts || {};
    this.seed = seed >>> 0;
    this.opts = AR.Options.normalize(opts.options);
    this.ov = AR.Options.apply(this.opts);
    G.setCW();
    this.t = 0;
    this.rng = new AR.RNG(this.seed ^ 0xA5A5A5A5);
    this.world = new AR.World(this.seed, this.opts);
    this.alloc();
    this.nextId = 1;
    this.species = [];
    this.notes = [];
    this.hist = [];
    this.flags = {};
    this.counters = { births: 0, deaths: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], kills: 0, scav: 0, poisonings: 0, matings: 0, rejections: 0, hybrids: 0, hunts: 0, spat: 0 };
    this.lowPop = false;
    this.watch = -1;
    this.watchU = new Float32Array(12);
    this.noteId = 0;
    if (!opts.empty) this.populate();
    if (!opts.restore) AR.Species.init(this);
  }
  AR.Sim = Sim;
  Sim.CAP = CAP; Sim.CCAP = CCAP; Sim.HS = HS;

  // spiral bucket offsets (nearest buckets first)
  var OFFS = [];
  (function () {
    for (var dy = -5; dy <= 5; dy++) for (var dx = -5; dx <= 5; dx++) OFFS.push([dx, dy, Math.max(0, Math.abs(dx) - 1) * Math.max(0, Math.abs(dx) - 1) + Math.max(0, Math.abs(dy) - 1) * Math.max(0, Math.abs(dy) - 1)]);
    OFFS.sort(function (a, b) { return a[2] - b[2]; });
  })();
  var OFX = new Int32Array(OFFS.map(function (o) { return o[0]; }));
  var OFY = new Int32Array(OFFS.map(function (o) { return o[1]; }));
  var OFD = new Float32Array(OFFS.map(function (o) { return Math.sqrt(o[2]) * HS; })); // lower bound on distance

  Sim.prototype.alloc = function () {
    var f32 = function (n) { return new Float32Array(n); };
    this.alive = new Uint8Array(CAP);
    this.uid = new Int32Array(CAP);
    this.x = f32(CAP); this.y = f32(CAP);
    this.hx = f32(CAP); this.hy = f32(CAP);
    this.spd = f32(CAP);
    this.E = f32(CAP);
    this.age = f32(CAP);
    this.sex = new Uint8Array(CAP);
    this.sp = new Int32Array(CAP);
    this.gen = new Int32Array(CAP);
    this.mom = new Int32Array(CAP); this.dad = new Int32Array(CAP);
    this.momI = new Int32Array(CAP).fill(-1);   // the mother's slot (checked against her uid before use)
    this.dadSp = new Int32Array(CAP);  // father's species (hybrids)
    this.cast = new Uint16Array(CAP);  // ticks left of 'recent castaway' status (for the map)
    this.st = new Uint8Array(CAP);
    this.fk = new Uint8Array(CAP);     // what it is feeding on (index into FOOD_NAME)
    this.inW = new Uint8Array(CAP);    // in the water
    this.tgt = new Int32Array(CAP).fill(-1);
    this.tgtU = new Int32Array(CAP);
    this.tx = f32(CAP); this.ty = f32(CAP);
    this.timer = new Int16Array(CAP);
    this.nd = new Uint8Array(CAP);     // ticks until the next decision
    this.cool = new Int16Array(CAP);
    this.huntCool = new Int16Array(CAP);
    this.mem = f32(CAP * 4);       // learned aversion: L, a, b, strength
    this.img = f32(CAP * 4);       // search image of a hunter: the look of its recent prey
    this.load = f32(CAP);          // toxins stored from toxic plants
    this.mIn = f32(CAP); this.pIn = f32(CAP);   // recent meals of meat and of plants (the gut follows them)
    this.kills = new Int32Array(CAP); this.kids = new Int32Array(CAP);
    this.cm = f32(CAP);            // current mass (juveniles grow)
    this.m75 = f32(CAP);           // cm^0.75
    this.emax = f32(CAP);
    this.atkA = f32(CAP); this.defA = f32(CAP);
    this.vL = f32(CAP); this.vW = f32(CAP); this.dmax = f32(CAP);
    this.range = f32(CAP);
    this.diet = f32(CAP); this.ePl = f32(CAP); this.eMe = f32(CAP);
    this.eG = f32(CAP); this.eB = f32(CAP); this.eK = f32(CAP); this.ePk = f32(CAP); this.eSd = f32(CAP); this.eFr = f32(CAP);
    this.aq = new Uint8Array(CAP);
    this.reach = new Float32Array(CAP);   // how far from the water's edge it can go on land (cells; 1e9: anywhere)
    this.tmpEff = new Float32Array(6);
    this.kc = new Int32Array(CAP).fill(-1);   // the carcass of this animal's own last kill (it comes back to it)
    this.kin = new Uint8Array(CAP);           // grown meat-eaters of its own kind and sex close by (they space themselves out)
    this.tag = new Int8Array(CAP).fill(-1);   // (test probes only)
    this.tlo = f32(CAP); this.thi = f32(CAP); this.res = f32(CAP);
    this.wat = f32(CAP);           // water in the body: 1 full, 0 dehydrated, below 0 dying of thirst
    this.wcap = f32(CAP);          // how much water it can lose before it is dehydrated (its store adds to this)
    this.fwb = f32(CAP);           // water in what it ate this tick (taken up before it drinks)
    this.wk = f32(CAP);            // water lost relative to an animal without thrifty kidneys
    this.hT = f32(CAP); this.hk = f32(CAP);   // heat above which it pants and sweats, and how much
    this.costB = f32(CAP); this.tcost = f32(CAP); this.acost = f32(CAP); this.gcost = f32(CAP);
    this.crowd = f32(CAP).fill(1);  // share of food won against close neighbours (bigger animals win)
    this.vis = f32(CAP);           // visibility against the ground
    this.consp = f32(CAP);         // colour conspicuousness (saturation)
    this.thr = f32(CAP);           // last perceived threat
    this.lastAte = new Uint8Array(CAP);
    this.g = f32(CAP * GL);
    this.ph = f32(CAP * NP);
    this.free = new Int32Array(CAP);
    this.nfree = CAP;
    for (var i = 0; i < CAP; i++) this.free[i] = CAP - 1 - i;
    this.aHi = 0;
    this.count = 0;
    this.list = new Int32Array(CAP);
    this.nlist = 0;
    // carcasses
    this.cAlive = new Uint8Array(CCAP);
    this.cx = f32(CCAP); this.cy = f32(CCAP);
    this.cMeat = f32(CCAP); this.cTox = f32(CCAP); this.cMax = f32(CCAP);
    this.cMass = f32(CCAP);
    this.cLab = f32(CCAP * 3);
    this.cSp = new Int32Array(CCAP);
    this.cKill = new Int32Array(CCAP);
    this.cKind = new Uint8Array(CCAP);   // food slot a hunter's own kill counts as: 5 big game, 8 small game, 9 swimmers
    this.cAge = f32(CCAP);
    this.cEat = new Uint8Array(CCAP);    // animals at or heading to each carcass
    this.cFree = new Int32Array(CCAP); this.cNfree = CCAP;
    for (i = 0; i < CCAP; i++) this.cFree[i] = CCAP - 1 - i;
    this.cHi = 0;
    this.cCount = 0;
    // spatial hashes: everyone, carcasses, and the meat-eaters (so danger is never missed in a crowd)
    this.hw = Math.ceil(this.world.W / HS); this.hh = Math.ceil(this.world.H / HS);
    var nb = this.hw * this.hh;
    this.bStart = new Int32Array(nb + 1); this.bCount = new Int32Array(nb); this.bItems = new Int32Array(CAP);
    this.cbStart = new Int32Array(nb + 1); this.cbCount = new Int32Array(nb); this.cbItems = new Int32Array(CCAP);
    this.pbStart = new Int32Array(nb + 1); this.pbCount = new Int32Array(nb); this.pbItems = new Int32Array(CAP);
    this.heat = new Int32Array(256); this.nHeat = 0;
    this.tmpVec = f32(G.N); this.tmpVec2 = f32(G.N); this.tmpG = f32(GL);
  };

  // ---------------------------------------------------------------- spawning
  Sim.prototype.spawn = function (x, y, sex, sp, gen, mom, dad) {
    if (this.nfree === 0) return -1;
    var i = this.free[--this.nfree];
    if (i + 1 > this.aHi) this.aHi = i + 1;
    this.alive[i] = 1;
    this.uid[i] = this.nextId++;
    this.x[i] = x; this.y[i] = y;
    var a = this.rng.next() * Math.PI * 2;
    this.hx[i] = Math.cos(a); this.hy[i] = Math.sin(a);
    this.spd[i] = 0;
    this.age[i] = 0;
    this.sex[i] = sex;
    this.sp[i] = sp;
    this.gen[i] = gen;
    this.mom[i] = mom; this.dad[i] = dad; this.dadSp[i] = sp; this.cast[i] = 0; this.momI[i] = -1;
    this.st[i] = S.ROAM; this.fk[i] = 0; this.tgt[i] = -1; this.kc[i] = -1; this.kin[i] = 0; this.tag[i] = -1; this.timer[i] = 0; this.cool[i] = 0; this.huntCool[i] = 0;
    this.nd[i] = 1 + (i & 3);
    var mo = i * 4;
    this.mem[mo] = 0; this.mem[mo + 1] = 0; this.mem[mo + 2] = 0; this.mem[mo + 3] = 0;
    this.img[mo] = 0; this.img[mo + 1] = 0; this.img[mo + 2] = 0; this.img[mo + 3] = 0;
    this.load[i] = 0;
    this.kills[i] = 0; this.kids[i] = 0; this.thr[i] = 0; this.lastAte[i] = 0; this.tcost[i] = 0; this.acost[i] = 0; this.wat[i] = 1; this.fwb[i] = 0;
    this.count++;
    return i;
  };
  // express genome and derive cached values (call after the genome is written)
  Sim.prototype.finishSpawn = function (i, energyFrac) {
    this.derive(i);
    this.vis[i] = 0.5;
    var c = this.world.cellAt(this.x[i], this.y[i]);
    this.inW[i] = this.world.land[c] ? 0 : 1;
    if (energyFrac !== undefined) this.E[i] = energyFrac * this.emax[i];
  };
  // phenotype and cached values from the genome (also used when a saved world is restored)
  Sim.prototype.derive = function (i) {
    G.express(this.g, i * GL, this.ph, i * NP);
    var o = i * NP, ph = this.ph;
    this.diet[i] = ph[o + pDIET];
    this.ePl[i] = ph[o + P.EPLANT];
    this.eMe[i] = ph[o + P.EMEAT];
    this.eG[i] = ph[o + P.EGRASS]; this.eB[i] = ph[o + P.EBROWSE]; this.eK[i] = ph[o + P.EKELP];
    this.ePk[i] = ph[o + P.EPLANK]; this.eSd[i] = ph[o + P.ESEED]; this.eFr[i] = ph[o + P.EFRUIT];
    this.aq[i] = ph[o + P.AQUA] > 0.5 ? 1 : 0;
    this.reach[i] = Sim.reachOf(ph[o + P.AQUA]);
    this.dmax[i] = ph[o + P.DMAX];
    this.tlo[i] = ph[o + P.TLO]; this.thi[i] = ph[o + P.THI];
    this.res[i] = ph[o + pRESIST];
    var heat = ph[o + P.HEAT];
    this.wk[i] = 1 - 0.85 * ph[o + P.ECON];
    this.hT[i] = CFG.wT0 + 8 * heat; this.hk[i] = 1 - 0.5 * heat;
    this.range[i] = ph[o + P.RANGE];
    var ca = ph[o + pCA], cb = ph[o + pCB];
    this.consp[i] = M.clamp((Math.sqrt(ca * ca + cb * cb) - 0.055) / 0.13, 0, 1);
    if (CFG.plast) this.adapt(i);
    this.refresh(i);
  };
  // values that change as a juvenile grows
  Sim.prototype.refresh = function (i) {
    var o = i * NP, ph = this.ph;
    var m = ph[o + pMASS], mat = ph[o + pMATURE], a = this.age[i];
    var cm = a >= mat ? m : m * (0.25 + 0.75 * a / mat);
    this.cm[i] = cm;
    var f = cm / m;
    var f75 = Math.pow(f, 0.75), f85 = Math.pow(f, 0.85);
    this.m75[i] = Math.pow(cm, 0.75);
    this.emax[i] = ph[o + P.EMAX] * f;
    this.atkA[i] = ph[o + P.ATK] * f85;
    this.defA[i] = ph[o + P.DEF] * f * Math.pow(f, CFG.youngWeak);   // the young are easy prey (less so in an armoured kind)
    var vk = f < 1 ? 0.75 + 0.25 * f : 1;   // the young are up and running soon after birth
    this.vL[i] = ph[o + P.VMAX] * vk;
    this.vW[i] = ph[o + P.VSWIM] * vk;
    this.costB[i] = ph[o + P.COST] * f75;
    this.wcap[i] = CFG.wCap * cm * (1 + 3 * ph[o + P.STORE]);
    // growing costs energy: juveniles need much more food for their size
    this.gcost[i] = a < mat ? CFG.growthCost * 0.75 * m / mat : 0;
  };

  // the gut follows the food: an animal living on meat gets better at meat and worse at plants, and the other way round
  // (its genes set where it starts; what it eats, starting with its mother's milk, moves it part of the way)
  Sim.prototype.adapt = function (i) {
    var o = i * NP, ph = this.ph, d = ph[o + pDIET], tot = this.mIn[i] + this.pIn[i];
    var de = d;
    if (tot > 1e-4) { de = d + CFG.plast * (this.mIn[i] / tot - d); if (de < 0) de = 0; else if (de > 1) de = 1; }
    this.diet[i] = de;
    this.eMe[i] = G.eMeat(de);
    var ep = G.ePlant(de), t = this.tmpEff;
    this.ePl[i] = ep;
    G.plantEff(Math.log2(ph[o + pMASS]), ph[o + P.BROWSE], ph[o + P.SWIM], ep, t, 0);
    this.eG[i] = t[0]; this.eB[i] = t[1]; this.eK[i] = t[2]; this.ePk[i] = t[3]; this.eSd[i] = t[4]; this.eFr[i] = t[5];
  };

  Sim.prototype.kill = function (i, cause, leaveCarcass, killerUid) {
    if (this.onDeathProbe) this.onDeathProbe(i, cause);
    if (!this.alive[i]) return -1;
    var c = -1;
    if (leaveCarcass) c = this.makeCarcass(i, killerUid || 0);
    this.alive[i] = 0;
    this.count--;
    this.free[this.nfree++] = i;
    this.counters.deaths[cause]++;
    AR.Species.onDeath(this, i, cause);
    return c;
  };

  // how poisonous an animal is: toxins it makes itself plus toxins stored from the plants it eats
  Sim.prototype.peff = function (i) {
    var p = this.ph[i * NP + pPOISON] + this.load[i];
    return p > 1 ? 1 : p;
  };
  // food value of an animal's body: size, condition (fat) and armour (inedible plates)
  Sim.prototype.nutrition = function (i) {
    var o = i * NP;
    return CFG.meatPerMass * this.cm[i] * (1 - 0.35 * this.ph[o + pARMOR]) * (1 - 0.1 * this.ph[o + pDIET]) + CFG.fatK * Math.max(0, this.E[i]);
  };
  Sim.prototype.toxin = function (i) {
    var p = this.peff(i) - 0.05;   // trace amounts are harmless
    return p > 0 ? p / 0.95 * CFG.toxinPerMass * this.cm[i] : 0;
  };

  Sim.prototype.makeCarcass = function (i, killerUid) {
    if (this.cNfree === 0) return -1;
    var c = this.cFree[--this.cNfree];
    if (c + 1 > this.cHi) this.cHi = c + 1;
    var o = i * NP;
    this.cAlive[c] = 1;
    this.cx[c] = this.x[i]; this.cy[c] = this.y[i];
    // animals that die of old age, hunger or exposure are thin, and lie a while before anyone finds them
    var meat = this.nutrition(i) * (killerUid ? 1 : CFG.deadMeat);
    this.cMeat[c] = meat; this.cMax[c] = meat;
    this.cTox[c] = this.toxin(i) / Math.max(0.01, meat);   // toxin per unit of meat
    this.cMass[c] = this.cm[i];
    this.cLab[c * 3] = this.ph[o + pCL]; this.cLab[c * 3 + 1] = this.ph[o + pCA]; this.cLab[c * 3 + 2] = this.ph[o + pCB];
    this.cSp[c] = this.sp[i];
    this.cKill[c] = killerUid || 0;
    this.cKind[c] = 5;
    this.cAge[c] = 0;
    this.cCount++;
    return c;
  };
  Sim.prototype.removeCarcass = function (c) {
    if (!this.cAlive[c]) return;
    this.cAlive[c] = 0;
    this.cFree[this.cNfree++] = c;
    this.cCount--;
  };

  // the most livable island: lots of plant growth on comfortable ground
  Sim.prototype.bestIsland = function () {
    var w = this.world, n = w.isles.length, score = new Float64Array(n), temp = new Float64Array(n), cnt = new Float64Array(n), cells = new Float64Array(n);
    for (var c = 0; c < w.N; c++) {
      var k = w.islandOf[c];
      if (k < 0 || !w.land[c] || w.ice[c]) continue;
      var pm = w.gmax[c] + w.bmax[c];
      if (pm < 0.8 || w.arid[c] > 0.3) continue;
      score[k] += pm; temp[k] += w.tmean[c] * pm; cnt[k] += pm; cells[k]++;
    }
    var best = -1, bs = -1;
    for (k = 0; k < n; k++) {
      if (!cnt[k]) continue;
      var tm = temp[k] / cnt[k];
      // big, green and mild: somewhere a small founding population can grow
      var sc = Math.pow(score[k], 0.75) * (0.15 + Math.exp(-((tm - 14) / 7) * ((tm - 14) / 7))) * (cells[k] < 1500 ? 0.4 : 1);
      if (sc > bs) { bs = sc; best = k; }
    }
    return best >= 0 ? best : 0;
  };
  // pick a random productive cell on an island
  Sim.prototype.spotOn = function (isle, near) {
    var w = this.world, rng = this.rng, I = w.isles[isle];
    for (var t = 0; t < 4000; t++) {
      var x = I.cx + rng.gauss() * (t < 2000 ? 14 : 30), y = I.cy + rng.gauss() * (t < 2000 ? 10 : 22);
      if (near) { x = near[0] + rng.gauss() * 6; y = near[1] + rng.gauss() * 6; }
      if (!w.isLand(x, y)) continue;
      var c = w.cellAt(x, y);
      if (w.islandOf[c] !== isle || w.ice[c] || w.gmax[c] + w.bmax[c] < 0.6 || w.arid[c] > 0.4) continue;
      return [x, y];
    }
    return null;
  };
  // a productive spot on an island's shore, with kelp in the shallows close by: where the first animals live
  Sim.prototype.spotShore = function (isle) {
    var w = this.world, W = w.W, H = w.H;
    for (var t = 0; t < 400; t++) {
      var p = this.spotOn(isle);
      if (!p) return null;
      var x0 = p[0] | 0, y0 = p[1] | 0;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
        var x = x0 + dx, y = y0 + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        var c = y * W + x;
        if (!w.land[c] && w.kmax[c] > 0.3) return p;
      }
    }
    return null;
  };
  // thick fur for cold homes, thin for warm ones
  Sim.furFor = function (tm) { return M.clamp((22 - tm) / 32, 0.04, 0.85); };

  // initial population: one founding species on a large island with a moderate climate
  Sim.prototype.populate = function () {
    var w = this.world, rng = this.rng, ov = this.ov;
    var isleId = this.bestIsland();
    var isle = w.isles[isleId];
    this.foundIsle = isle.id;
    var home = this.spotShore(isleId) || this.spotOn(isleId) || [isle.cx, isle.cy];
    var hc = w.cellAt(home[0], home[1]);
    var tm = w.tmean[hc];
    var tmpl = {
      SIZE: CFG.founderSize, SPEED: 0.35, SENSE: 0.4, FUR: Sim.furFor(tm), ARMOR: 0.06, DIET: CFG.founderDiet, BROWSE: 0.5, SWIM: CFG.founderSwim, ECON: 0.06, HEAT: 0.06, STORE: 0.03,
      POISON: 0.0, RESIST: 0.04, COATL: 0.56, COATA: 0.02, COATB: 0.07, DISP: rng.next(), CHOOSY: ov.choosy, CREST: 0.3, BROOD: 0.35,
      AGGR: 0.25, FEAR: 0.6, SOCIAL: 0.45, WARY: 0.15, MUT: ov.mut, pattern: 0,
      sd: { DIET: 0.06, AGGR: 0.08, SIZE: 0.25, BROWSE: 0.08, SWIM: 0.06 }
    };
    tmpl.PREF = tmpl.DISP;
    var nF = Math.round(100 * Math.sqrt(w.k));
    for (var placed = 0; placed < nF; placed++) {
      var p = this.spotOn(isleId, home) || this.spotOn(isleId) || home;
      var i = this.spawn(p[0], p[1], placed % 2, 0, 0, 0, 0);
      G.founder(rng, tmpl, this.g, i * GL, 0.035);
      this.g[i * GL + G.PREF * 2] = this.g[i * GL + G.DISP * 2];
      this.g[i * GL + G.PREF * 2 + 1] = this.g[i * GL + G.DISP * 2 + 1];
      this.age[i] = rng.range(0.6, 2.5) * CFG.T * 2;
      this.finishSpawn(i, 0.7);
    }
  };

  // ---------------------------------------------------------------- spatial hash + alive list
  Sim.prototype.buildHash = function () {
    var hw = this.hw, nb = hw * this.hh, cnt = this.bCount, start = this.bStart, items = this.bItems;
    var pcnt = this.pbCount, pst = this.pbStart, pit = this.pbItems, diet = this.diet, st = this.st;
    var x = this.x, y = this.y, al = this.alive, list = this.list, n = 0, hi = this.aHi;
    cnt.fill(0); pcnt.fill(0);
    for (var i = 0; i < hi; i++) {
      if (!al[i]) continue;
      list[n++] = i;
      var bb = ((y[i] / HS) | 0) * hw + ((x[i] / HS) | 0);
      cnt[bb]++;
      if (diet[i] > 0.25 || st[i] === S.HUNT) pcnt[bb]++;
    }
    this.nlist = n;
    start[0] = 0; pst[0] = 0;
    for (var k = 0; k < nb; k++) { start[k + 1] = start[k] + cnt[k]; pst[k + 1] = pst[k] + pcnt[k]; }
    cnt.fill(0); pcnt.fill(0);
    for (var q = 0; q < n; q++) {
      i = list[q];
      var b = ((y[i] / HS) | 0) * hw + ((x[i] / HS) | 0);
      items[start[b] + cnt[b]++] = i;
      if (diet[i] > 0.25 || st[i] === S.HUNT) pit[pst[b] + pcnt[b]++] = i;
    }
    var ccnt = this.cbCount, cst = this.cbStart, cit = this.cbItems, chi = this.cHi, ce = this.cEat, tg = this.tgt;
    ce.fill(0, 0, chi);
    for (q = 0; q < n; q++) {
      i = list[q];
      var si = st[i];
      if ((si === S.SCAV || si === S.EAT) && tg[i] >= 0 && ce[tg[i]] < 255) ce[tg[i]]++;
    }
    ccnt.fill(0);
    for (var c = 0; c < chi; c++) if (this.cAlive[c]) ccnt[((this.cy[c] / HS) | 0) * hw + ((this.cx[c] / HS) | 0)]++;
    cst[0] = 0;
    for (k = 0; k < nb; k++) cst[k + 1] = cst[k] + ccnt[k];
    ccnt.fill(0);
    for (c = 0; c < chi; c++) {
      if (!this.cAlive[c]) continue;
      var b3 = ((this.cy[c] / HS) | 0) * hw + ((this.cx[c] / HS) | 0);
      cit[cst[b3] + ccnt[b3]++] = c;
    }
    // females of rare kinds that are ready to breed call (or leave scent): males from far off can find them
    var hn = 0, heat = this.heat, sps = this.species;
    if (CFG.callR > 0) for (q = 0; q < n && hn < 256; q++) {
      i = list[q];
      if (this.sex[i] !== 0) continue;
      var S0 = sps[this.sp[i]];
      if (!S0 || S0.count >= CFG.callN) continue;
      if (this.readyF(i)) heat[hn++] = i;
    }
    this.nHeat = hn;
  };

  // ---------------------------------------------------------------- main step
  Sim.prototype.step = function () {
    var w = this.world;
    this.t++;
    var t = this.t;
    w.stepClimate(t);
    if (t % 120 === 0 || w.climDue) w.updateClimate(t);
    w.growPlants(t);
    if (t % 50 === 0) w.weatherSoil(50);
    this.buildHash();
    this.lowPop = this.count < 40;
    var al = this.alive, list = this.list, n = this.nlist, nd = this.nd;
    for (var q = 0; q < n; q++) {
      var i = list[q];
      if (!al[i]) continue;
      if (nd[i] <= 1) this.decide(i); else nd[i]--;
      this.act(i);
      if (al[i]) this.metabolise(i);
    }
    if (t % 2 === 0) this.decayCarcasses(2);
    AR.Species.tick(this);
    AR.Events.tick(this);
  };

  // How far onto land an animal can go. True fins cannot walk at all; half-fins haul out onto the beach like
  // mudskippers or seals, and every step back towards legs lets it go a little further from the water.
  // (The shore map only reaches 9 cells inland: beyond that an animal needs proper legs.)
  Sim.reachOf = function (aqua) {
    if (aqua >= 0.97) return -1;
    if (aqua <= 0.1) return 1e9;
    return 1 + 8 * Math.pow((0.97 - aqua) / 0.87, 1.5);
  };
  Sim.prototype.landOK = function (i, c) {
    var r = this.reach[i];
    if (r >= 1e9) return true;
    if (r < 0) return false;
    var w = this.world;
    return w.shoreN[c] >= 0 && w.shoreD[c] <= r;
  };
  // can animal i stand or swim in cell c?
  Sim.prototype.canUse = function (i, c) {
    var w = this.world;
    if (w.land[c]) return this.landOK(i, c);
    var dm = this.dmax[i];
    return dm > 0 && w.clim.sea - w.elev[c] <= dm;
  };

  // ---------------------------------------------------------------- perception & decisions
  Sim.prototype.readyF = function (i) {
    return this.sex[i] === 0 && this.cool[i] <= 0 && this.age[i] >= this.ph[i * NP + pMATURE] &&
      this.E[i] >= (this.lowPop ? 0.4 : CFG.breedAt) * this.ebase(i) && (this.kin[i] < CFG.terr || this.diet[i] <= CFG.terrDiet);
  };
  // reserves without a meat-eater's extra room for gorging
  Sim.prototype.ebase = function (i) { return this.emax[i] / (1 + CFG.gorge * M.smooth(0.4, 0.9, this.diet[i])); };
  Sim.prototype.readyM = function (i) {
    return this.sex[i] === 1 && this.cool[i] <= 0 && this.age[i] >= this.ph[i * NP + pMATURE] &&
      this.E[i] >= 0.4 * this.ebase(i);
  };

  // a youngster's mother, if she is alive and within sqrt(r2) cells; -1 otherwise
  // close family: parents, young and litter-mates are never game
  Sim.prototype.notKin = function (i, j) {
    var ui = this.uid[i], uj = this.uid[j];
    return this.mom[j] !== ui && this.dad[j] !== ui && this.mom[i] !== uj && this.dad[i] !== uj && this.mom[i] !== this.mom[j];
  };
  Sim.prototype.momNear = function (j, r2) {
    var m = this.momI[j];
    if (m < 0 || !this.alive[m] || this.uid[m] !== this.mom[j]) return -1;
    var dx = this.x[m] - this.x[j], dy = this.y[m] - this.y[j];
    return dx * dx + dy * dy <= r2 ? m : -1;
  };
  // how hard an animal is to bring down right now: a youngster at its mother's side is defended by her;
  // starving animals are weak
  Sim.prototype.defNow = function (j) {
    var d = this.defA[j];
    if (this.cm[j] < this.ph[j * NP + pMASS]) {
      // a mother at hand defends her young, with her teeth and claws if she has them
      var m = this.momNear(j, 6.25);
      if (m >= 0) { var md = Math.max(this.defA[m], this.atkA[m]) * CFG.momDef; if (md > d) d = md; }
    }
    // the old are slower and weaker
    var lf = this.age[j] / this.ph[j * NP + pLIFE];
    if (lf > 0.75 && CFG.oldWeak) d *= 1 - CFG.oldWeak * (lf - 0.75) * 4 * (lf < 1 ? 1 : 0);
    var wk = CFG.weakPrey;
    if (!wk) return d;
    var c = this.E[j] / (0.35 * this.emax[j]);
    return d * (c >= 1 ? 1 : 1 - wk + wk * (c > 0 ? c : 0));
  };
  // odds that an attack succeeds: steep in the ratio of strength to defence, so a hunter rarely
  // brings down prey much bigger or better armoured than itself, and nearly always wins against the small
  Sim.odds = function (A, D) {
    var a = Math.pow(A, CFG.oddsK), d = Math.pow(D, CFG.oddsK);
    return 0.95 * a / (a + d + 1e-9);
  };
  Sim.prototype.attackOdds = function (i, j) {
    return Sim.odds(this.atkA[i] * CFG.huntMul, this.defNow(j)) * this.prime(j, i);
  };
  // a healthy grown animal in its prime usually gets away: hunters mostly take the young, the old and the weak
  // how it gets away depends on its build: a fleet animal outruns the hunter, a keen-sensed one sees the rush coming
  Sim.prototype.prime = function (j, i) {
    if (!CFG.primeEscape) return 1;
    var o = j * NP;
    if (this.cm[j] < this.ph[o + pMASS] * 0.8) return 1;
    if (this.age[j] > 0.75 * this.ph[o + pLIFE]) return 1;
    var esc = CFG.primeEscape;
    if (CFG.escBuild && i >= 0) {
      var vr = this.vL[j] / (this.vL[i] > 1e-3 ? this.vL[i] : 1e-3);
      esc *= (1 - CFG.escSense) * M.smooth(0.55, 1.25, vr) + CFG.escSense * this.ph[o + pSENSE];
    }
    var c = this.E[j] / (0.35 * this.emax[j]);
    if (c < 1) return 1 - esc * (c > 0 ? c : 0);
    return 1 - esc;
  };

  // learned (memory of being poisoned) and innate (wariness of bright colours) aversion
  Sim.prototype.aversion = function (i, L, a, b, k) {
    var mo = i * 4, s = this.mem[mo + 3], p = 0;
    if (s > 0.01) {
      var dL = L - this.mem[mo], da = a - this.mem[mo + 1], db = b - this.mem[mo + 2];
      var dE = Math.sqrt(dL * dL + da * da + db * db) * 100;
      p = s * Math.exp(-(dE / 13) * (dE / 13));
    }
    if (k > 0) {
      var wary = this.ph[i * NP + pWARY];
      p = 1 - (1 - p) * (1 - wary * k * k);
    }
    return p;
  };
  // search image: hunters get better at spotting prey that looks like what they caught recently,
  // so common prey are found easily and rare-looking ones are overlooked
  Sim.prototype.imageMatch = function (i, L, a, b) {
    var mo = i * 4, s = this.img[mo + 3];
    if (s < 0.02) return 0;
    var dL = L - this.img[mo], da = a - this.img[mo + 1], db = b - this.img[mo + 2];
    var dE = Math.sqrt(dL * dL + da * da + db * db) * 100;
    return s * Math.exp(-(dE / 12) * (dE / 12));
  };
  Sim.prototype.learnImage = function (i, L, a, b) {
    var mo = i * 4, s = this.img[mo + 3], wgt = 0.35 / (s + 0.35);
    this.img[mo] += (L - this.img[mo]) * wgt; this.img[mo + 1] += (a - this.img[mo + 1]) * wgt; this.img[mo + 2] += (b - this.img[mo + 2]) * wgt;
    this.img[mo + 3] = Math.min(1, s + 0.3);
  };

  // value (energy per bite-unit) of the best plant food in cell c for animal i; -1 if out of reach.
  // Seeds and fruit are picked up one by one: a big mouth gathers no more of them per tick than a small one
  Sim.prototype.foodVal = function (i, c) {
    var w = this.world;
    if (w.land[c]) {
      if (!this.landOK(i, c)) return -1;
      var g = w.grass[c], vg = this.eG[i] * g / (g + 0.55);
      var ba = w.browse[c] * (1 - w.tox[c] * (1 - this.res[i])), vb = this.eB[i] * ba / (ba + 0.55);
      if (vb > vg) vg = vb;
      var bp = CFG.biteP * this.m75[i];
      var sd = w.seed[c], vs = this.eSd[i] * Math.min(1, CFG.seedPick / bp) * sd / (sd + 0.25);
      if (vs > vg) vg = vs;
      var fr = w.fruit[c] * (1 - 0.5 * w.tox[c] * (1 - this.res[i])), vf = this.eFr[i] * Math.min(1, CFG.fruitPick / bp) * fr / (fr + 0.25);
      return vf > vg ? vf : vg;
    }
    var dm = this.dmax[i];
    if (dm <= 0 || w.clim.sea - w.elev[c] > dm) return -1;
    var k = w.kelp[c], vk = this.eK[i] * k / (k + 0.5);
    var p = w.plank[c], vp = this.ePk[i] * p / (p + 0.4);
    return vk > vp ? vk : vp;
  };

  var MAXR = 5 * HS;
  // what an animal makes of where it stands before it decides: the young grow a little, it notes whether it is in the
  // water, and how well it shows against the ground. (Part of deciding; when decisions are made on several threads
  // at once, it is done for everyone first, since others look at how visible it is.)
  Sim.prototype.perceive = function (i) {
    var w = this.world, ph = this.ph, o = i * NP;
    var cell = ((this.y[i] | 0) * w.W + (this.x[i] | 0));
    if (this.age[i] < ph[o + pMATURE] + 4) this.refresh(i);
    var inWater = !w.land[cell];
    this.inW[i] = inWater ? 1 : 0;
    var T = w.tmean[cell] + w.tamp[cell] * w.sc;
    var cov = w.cover[cell];
    // camouflage: visibility against the ground (or the water) here; snow whitens cold ground
    var gl = w.ground, L = ph[o + pCL], A = ph[o + pCA], B = ph[o + pCB];
    var gL = gl[cell * 3], gA = gl[cell * 3 + 1], gB = gl[cell * 3 + 2];
    if (!inWater && T < -2) { var sn = M.smooth(-2, -9, T) * 0.85; gL += (0.93 - gL) * sn; gA -= gA * sn; gB += (0.005 - gB) * sn; }
    var dL = L - gL, dA = A - gA, dB = B - gB;
    var contrast = Math.sqrt(dL * dL + dA * dA + dB * dB);
    var cmI = this.cm[i];
    this.vis[i] = M.clamp(0.14 + 2.3 * contrast + 0.18 * ph[o + pCREST], 0.12, 1) * (0.75 + 0.25 * Math.min(1.5, cmI)) * (1 - 0.4 * cov);
    // the young lie low and keep still: much harder to find than adults
    var fg = cmI / ph[o + pMASS];
    if (fg < 1) this.vis[i] *= 0.3 + 0.7 * fg * fg;
  };
  // par: decisions made on several threads at once (see par.js). Each then sees the world as it was at the start of
  // the tick, draws on its own stream of random numbers, writes its state and target to par's buffers, and leaves
  // snapping at a small animal to afterwards. Without par, everything is as it always was.
  Sim.prototype.decide = function (i, par) {
    var w = this.world, ph = this.ph, o = i * NP, rng = par ? par.rng : this.rng;
    var xi = this.x[i], yi = this.y[i];
    var W = w.W;
    var cell = ((yi | 0) * W + (xi | 0));
    if (!par) this.perceive(i);
    var STo = par ? par.st : this.st, TGo = par ? par.tgt : this.tgt, KINo = par ? par.kin : this.kin, KCo = par ? par.kc : this.kc;
    var inWater = !w.land[cell];
    var T = w.tmean[cell] + w.tamp[cell] * w.sc;
    var cov = w.cover[cell];
    var cmI = this.cm[i], dietI = this.diet[i];
    // heat and cold: water draws heat away far faster than air
    var ex;
    if (inWater) {
      var Tw = T < -1.8 ? -1.8 : T, lo = this.tlo[i] - Tw;
      ex = lo > 0 ? lo * 1.8 : Tw - this.thi[i];
    } else ex = Math.max(this.tlo[i] - T, T - this.thi[i]);
    var base = CFG.baseCost * CFG.costMul * this.m75[i];
    this.tcost[i] = ex > 0 ? base * CFG.thermalK * ex * Math.sqrt(Math.sqrt(ex)) : 0;
    // thirst: it heads for the nearest fresh water it knows of (drinking itself happens wherever there is water).
    // It sets off in time to get there: the further the water and the faster it dries out here, the sooner.
    var hyd = this.wat[i], uDrink = 0, wTx = -1, wTy = -1, fwd = w.fwD[cell], thAt = CFG.thirstAt, vLi = this.vL[i];
    if (fwd < 255 && fwd > 1 && !inWater) {
      // (how fast it would dry out walking there: resting cost plus the work of walking)
      var vw = 0.8 * vLi, spendW = this.costB[i] + CFG.moveCost * CFG.costMul * this.m75[i] * vw * vw * 11.1;
      var dA0 = w.dryA[cell], hot0 = T - this.hT[i], need0 = CFG.wNeed * (0.6 + 1.4 * dA0 * dA0) * (hot0 > 0 ? 1 + CFG.wHeat * hot0 * this.hk[i] : 1) * this.wk[i];
      var dRate = spendW * (need0 - CFG.wMet) / this.wcap[i];
      var trip = fwd / (vw / w.moveCost[cell] + 0.01);
      thAt = M.clamp(0.15 + 1.05 * dRate * trip, 0.25, 0.9);
      if (this.st[i] === S.DRINK) thAt = 0.95;   // once on its way, it goes all the way
    }
    if (hyd < thAt && !inWater && fwd > 1) {
      uDrink = 0.55 + 1.0 * (thAt - hyd) / thAt + (hyd < 0.15 ? 0.5 : 0);
      if (fwd < 255) {
        var fwc = w.fwN[cell];
        if (this.canUse(i, fwc)) { wTx = fwc % W + 0.5; wTy = ((fwc / W) | 0) + 0.5; } else uDrink = 0;
      } else uDrink *= 0.7;   // none known: it searches, towards damper country
    }

    var emax = this.emax[i];
    // how full it feels: a meat-eater's extra room for gorging is a bonus, not a need, so it feels full sooner
    var efrac = this.E[i] / this.ebase(i); if (efrac > 1) efrac = 1;
    var hunger = 1 - efrac;
    var range = this.range[i], socR = Math.min(range * 0.7, CFG.socR);
    if (range > MAXR) range = MAXR;
    var r2 = range * range;
    var rsee = range * (1 - 0.35 * cov);       // undergrowth hides everything
    var eMeat = this.eMe[i];
    var aggr = ph[o + pAGGR], fear = ph[o + pFEAR], social = ph[o + pSOCIAL];
    var mySp = this.sp[i], myUid = this.uid[i];
    var myDef = this.defA[i], myAtk = this.atkA[i] * CFG.huntMul;
    var vLi = this.vL[i], vWi = this.vW[i], dmI = this.dmax[i];
    var canHunt = eMeat > CFG.huntMin && aggr > 0.08 && hunger > CFG.huntHunger && this.huntCool[i] <= 0;
    // a young meat-eater stays with its mother and eats at her kills until it is big enough to hunt
    var cub = CFG.cubs > 0 && cmI < CFG.cubs * ph[o + pMASS] && this.momNear(i, 1e9) >= 0;
    if (cub) canHunt = false;
    var starving = efrac < 0.08 && eMeat > 0.4;   // only starving meat-eaters turn on their own kind, and only on the young
    var readyM = this.readyM(i);
    var biteM = CFG.biteM * this.m75[i], biteP = CFG.biteP * this.m75[i];
    var sense = ph[o + pSENSE], seeK = 0.5 * sense * sense;   // keen senses see through camouflage
    var sea = w.clim.sea, elev = w.elev, land = w.land;

    var threat = 0, fx = 0, fy = 0, alarm = 0, press = 0, thrDm = 0;
    var hx = 0, hy = 0, hn = 0;
    var prey = -1, preyV = 0, mate = -1, mateD = 1e9, rivals = 0, nPrey = 0;
    var hw = this.hw, hh = this.hh;
    var bxi = (xi / HS) | 0, byi = (yi / HS) | 0;
    var X = this.x, Y = this.y, items = this.bItems, start = this.bStart, sp = this.sp, st = this.st, vis = this.vis;
    var checks = 0, cap = canHunt ? MAXH : MAXN;
    var Si = this.species[mySp], mateScan = readyM && Si && Si.count < 300;
    var nOff = OFX.length, q, k, ke, j, b, bx, by;
    // snapping: anything with a taste for meat grabs a much smaller animal of another kind that comes within reach
    var meatK = dietI > CFG.terrDiet && cmI >= ph[o + pMASS] * 0.8, kn = 0, kx = 0, ky = 0, sexI = this.sex[i];   // territory: grown meat-eaters keep apart from rivals of their own sex
    var guard = 0.6 * M.smooth(CFG.carnLo, CFG.carnHi, dietI);   // meat-eaters stay by their kill and finish it
    var snapOK = eMeat > 0.1 && efrac < 0.95 && this.st[i] !== S.FLEE, snapR = ph[o + pLEN] + CFG.reach;
    for (q = 0; q < nOff; q++) {
      if (OFD[q] > range) break;
      bx = bxi + OFX[q]; by = byi + OFY[q];
      if (bx < 0 || by < 0 || bx >= hw || by >= hh) continue;
      b = by * hw + bx;
      ke = start[b + 1];
      for (k = start[b]; k < ke; k++) {
        j = items[k];
        if (j === i || !this.alive[j]) continue;
        var dx = X[j] - xi, dy = Y[j] - yi;
        var d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        if (++checks > cap) {   // enough company considered (nearest buckets come first)...
          if (!mateScan) break;
          if (sp[j] !== mySp) continue;   // ...but a male of a rare kind keeps looking for a female of his own
        }
        if (snapOK && d2 < snapR * snapR && (sp[j] !== mySp || (CFG.snapKin && this.mom[j] !== myUid && this.dad[j] !== myUid && this.mom[j] !== this.mom[i] && this.uid[j] !== this.mom[i]) || (CFG.sameGap > 0 && dietI - this.diet[j] > CFG.sameGap && this.notKin(i, j))) && this.cm[j] < 0.3 * cmI &&
            rng.next() < CFG.snap * (1 - 0.6 * ph[j * NP + pSENSE]) * (st[j] === S.FLEE ? 0.3 : 1) * this.attackOdds(i, j)) {
          snapOK = false;
          if (par) {
            // (done afterwards; an unpleasant-looking animal is left alone, a poisonous one is spat out but stays in view)
            var ojs = j * NP;
            if (this.aversion(i, ph[ojs + pCL], ph[ojs + pCA], ph[ojs + pCB], this.consp[j]) <= 0.3) {
              par.snapJ[i] = j;
              if (this.peff(j) <= 0.1) continue;
            }
          } else if (this.snap(i, j)) continue;
        }
        // interference: close neighbours compete for the same patch; size decides who eats
        // (a mother does not push her own young off their food)
        if (d2 < 1.44) { var ddt = this.diet[j] - dietI; if (ddt < 0.3 && ddt > -0.3 && this.mom[i] !== this.uid[j]) { var rm = this.cm[j] / cmI; press += rm * rm; } }
        var d = Math.sqrt(d2) + 1e-4;
        var same = sp[j] === mySp;
        if (same) {
          // company, rivals and alarm calls are about who is near, not how far an animal can see
          if (d < socR) { hx += dx; hy += dy; hn++; if (meatK && this.sex[j] === sexI && this.diet[j] > CFG.terrDiet && this.cm[j] >= ph[j * NP + pMASS] * 0.8) { kn++; kx += dx; ky += dy; } }
          if (st[j] === S.FLEE && d < socR * 0.85) alarm++;
          if (canHunt && st[j] === S.HUNT && d < range * 0.6) rivals++;
        }
        // prey candidate: other species; one's own kind only when starving, and never one's own young
        var gameKin = same && CFG.sameGap > 0 && dietI - this.diet[j] > CFG.sameGap && this.notKin(i, j);
        if (canHunt && nPrey < 40 && (!same || gameKin || (starving && this.age[j] < ph[j * NP + pMATURE] && this.mom[j] !== myUid && this.dad[j] !== myUid)) && this.cm[j] < cmI * 4) {
          var vj = vis[j] + (1 - vis[j]) * seeK;
          var detR = rsee * (0.28 + 0.72 * (vj > 1 ? 1 : vj));
          var oj = j * NP, mt = 0;
          // (a familiar look extends the range by up to half: only work it out when it could matter)
          if (d < detR * 1.5) { mt = this.imageMatch(i, ph[oj + pCL], ph[oj + pCA], ph[oj + pCB]); detR *= 1 + 0.5 * mt; }
          if (d < detR) {
            nPrey++;
            var cj = ((Y[j] | 0) * W + (X[j] | 0));
            var jWet = !land[cj];
            if (!jWet || (dmI > 0 && sea - elev[cj] <= dmI)) {
              var av = this.aversion(i, ph[oj + pCL], ph[oj + pCA], ph[oj + pCB], this.consp[j]);
              if (av < 0.02 || rng.next() > av) {
                var Dj = this.defNow(j);
                var p = Sim.odds(myAtk, Dj) * this.prime(j, i);
                var vr = jWet ? this.vW[j] / (vWi > 0.01 ? vWi : 0.01) : this.vL[j] / vLi;
                var chase = vr < 0.85 ? 1 : (vr < 1.25 ? 1.6 - 0.7 * vr : 0.1);
                var nut = this.nutrition(j);
                // expected energy per tick over the whole hunt: chase + meal
                var meal = Math.min(nut, (emax - this.E[i]) / Math.max(0.05, eMeat) + biteM + guard * nut);
                var tEat = meal / biteM, tGo = d / ((jWet ? vWi : vLi) * 0.9 + 0.01) + 1.5;
                // hunters keep after the kind of prey they know; unfamiliar (and so rare) prey are often passed over
                var val = eMeat * meal * p * chase / (tEat + tGo) * (CFG.imgBase + (1.4 - CFG.imgBase) * mt);
                if (same && !gameKin) val *= 0.35;
                // armour and spines hurt a hunter that fails: armoured prey are left alone unless nothing else offers
                val *= 1 - CFG.armorShun * ph[oj + pARMOR];
                if (val > preyV) { preyV = val; prey = j; }
              }
            }
          }
        }
        // mates: males seek ready females of similar appearance
        if (readyM && d < mateD && this.sex[j] === 0 && this.readyF(j)) {
          if (same || M.hueDist(ph[j * NP + pDISP], ph[o + pDISP]) < 0.12) { mate = j; mateD = d; }
        }
      }
      if (checks > cap) break;
    }
    // a male of a rare kind with no female in sight follows the call of the nearest one ready to breed
    if (readyM && mate < 0 && CFG.callR > 0 && Si && Si.count < CFG.callN && this.nHeat > 0) {
      var hb2 = CFG.callR * CFG.callR, hj = -1, myIs = land[cell] ? w.islandOf[cell] : -1;
      for (var hq = 0; hq < this.nHeat; hq++) {
        var fj = this.heat[hq];
        if (sp[fj] !== mySp || !this.alive[fj] || fj === i) continue;
        var fdx = X[fj] - xi, fdy = Y[fj] - yi, fd2 = fdx * fdx + fdy * fdy;
        if (fd2 >= hb2) continue;
        if (myIs >= 0) { var fc = ((Y[fj] | 0) * W + (X[fj] | 0)); if (land[fc] && w.islandOf[fc] !== myIs) continue; }
        hb2 = fd2; hj = fj;
      }
      if (hj >= 0) { mate = hj; mateD = Math.sqrt(hb2); }
    }
    // danger: every meat-eater in sight is weighed (they are kept in their own list, so none is missed)
    var pst = this.pbStart, pit = this.pbItems, dchk = 0, dscan = 0;
    var meSafe = inWater && dmI > 0;   // deep enough water keeps out anyone who cannot swim as well
    var myDepth = inWater ? sea - elev[cell] : 0;
    for (q = 0; q < nOff; q++) {
      if (OFD[q] > range) break;
      bx = bxi + OFX[q]; by = byi + OFY[q];
      if (bx < 0 || by < 0 || bx >= hw || by >= hh) continue;
      b = by * hw + bx;
      ke = pst[b + 1];
      for (k = pst[b]; k < ke; k++) {
        j = pit[k];
        if (j === i) continue;
        if (++dscan > 70) break;
        var ex2 = X[j] - xi, ey2 = Y[j] - yi;
        var dd2 = ex2 * ex2 + ey2 * ey2;
        if (dd2 > r2) continue;
        var stj = st[j];
        var huntingMe = stj === S.HUNT && this.tgt[j] === i;
        var jDiet = this.diet[j];
        if (!huntingMe && (jDiet <= 0.25 || (sp[j] === mySp && !(CFG.sameGap > 0 && jDiet - dietI > CFG.sameGap)))) continue;
        if (++dchk > MAXD) break;
        var dd = Math.sqrt(dd2) + 1e-4;
        var vp = vis[j] + (1 - vis[j]) * seeK;
        var detP = rsee * (0.28 + 0.72 * (vp > 1 ? 1 : vp));
        if (dd > detP) continue;
        if (meSafe && myDepth > this.dmax[j]) continue;
        var atk = this.atkA[j];
        if (atk > 0.3 * myDef) {
          // a predator chasing me is alarming at any distance I can see it; one hunting something else is
          // avoided at a middle distance; a resting one only when it comes close
          // (keen senses spot a hunter early without taking fright at every distant one)
          var calm = 1 - CFG.senseCalm * sense;
          var fd = huntingMe ? detP + 1 : (stj === S.HUNT ? Math.min(0.55 * detP, CFG.fleeFar) * calm + 1 : Math.min(0.3 * detP, 0.5 * CFG.fleeFar) * calm + 1);
          if (dd < fd) {
            var danger = Sim.odds(atk, myDef) * 1.05 * (1 - dd / fd) * (huntingMe ? 2.2 : (0.3 + jDiet));
            fx -= ex2 / dd * danger; fy -= ey2 / dd * danger;
            threat += danger;
            if (this.dmax[j] > thrDm) thrDm = this.dmax[j];
          }
        }
      }
      if (dchk > MAXD || dscan > 70) break;
    }
    this.thr[i] = threat;
    this.crowd[i] = 1 / (1 + 0.25 * press);

    // carcasses
    var carc = -1, carcV = 0;
    if (eMeat > 0.01 && hunger > 0.1) {
      var cst = this.cbStart, cit = this.cbItems, cl = this.cLab;
      for (q = 0; q < nOff; q++) {
        if (OFD[q] > range) break;
        bx = bxi + OFX[q]; by = byi + OFY[q];
        if (bx < 0 || by < 0 || bx >= hw || by >= hh) continue;
        b = by * hw + bx;
        for (k = cst[b], ke = cst[b + 1]; k < ke; k++) {
          var c = cit[k];
          var cdx = this.cx[c] - xi, cdy = this.cy[c] - yi;
          var cd2 = cdx * cdx + cdy * cdy;
          if (cd2 > r2) continue;
          var cc = ((this.cy[c] | 0) * W + (this.cx[c] | 0));
          if (!land[cc] && !(dmI > 0 && sea - elev[cc] <= dmI)) continue;
          var cav = this.aversion(i, cl[c * 3], cl[c * 3 + 1], cl[c * 3 + 2], 0);
          if (cav > 0.6) continue;
          // a carcass is shared with everyone already at it
          var cMt = this.cMeat[c] / (1 + this.cEat[c]);
          // what it can eat there (no more than its stomach has room for), and the risk that others get there first
          var tE = Math.min(cMt, (emax - this.E[i]) / eMeat + biteM) / biteM, tG = Math.sqrt(cd2) / (vLi * 0.65 + 0.01) + 1;
          var cv = eMeat * Math.min(biteM, cMt) * (1 - cav) * tE / (tE + tG) / (1 + 0.25 * this.cEat[c]) / (1 + tG / 40);
          if (cv > carcV) { carcV = cv; carc = c; }
        }
      }
    }

    // plants, kelp and fish: sample nearby cells; keen senses search more of them
    var plantV = 0, ptx = xi, pty = yi, plantHere = true;
    if (this.ePl[i] > 0.04) {
      plantV = this.foodVal(i, cell);
      if (plantV < 0) plantV = 0;
      var pr = Math.min(range * 0.7, 12), nS = 3 + Math.round(CFG.senseLook * sense), H = w.H;
      // keep heading for the patch chosen last time unless something clearly better turns up
      if (CFG.patchMem && this.st[i] === S.GRAZE) {
        var ox = this.tx[i], oy = this.ty[i], odx = ox - xi, ody = oy - yi, orr = Math.sqrt(odx * odx + ody * ody);
        if (orr > 1 && orr < pr * 1.5 && ox >= 0 && oy >= 0 && ox < W && oy < H) {
          var opv = this.foodVal(i, (oy | 0) * W + (ox | 0));
          if (opv > 0) { opv /= (1 + orr * 0.1); if (opv > plantV * 1.3) { plantV = opv; ptx = ox; pty = oy; plantHere = false; } }
        }
      }
      // fishers and swimmers know where the water's edge is, and try a stretch of it
      if (dmI > 0.02 && !inWater) {
        var shc = w.shoreN[cell];
        if (shc >= 0) {
          var scx = shc % W + ((rng.next() * 7) | 0) - 3, scy = ((shc / W) | 0) + ((rng.next() * 7) | 0) - 3;
          if (scx >= 0 && scy >= 0 && scx < W && scy < H) {
            var sc2 = scy * W + scx;
            if (land[sc2]) sc2 = shc;
            var spx = sc2 % W + 0.5, spy = ((sc2 / W) | 0) + 0.5, sdx = spx - xi, sdy = spy - yi, srr = Math.sqrt(sdx * sdx + sdy * sdy);
            if (srr < pr * 1.5) {
              var spv = this.foodVal(i, sc2);
              if (spv > 0) { spv /= (1 + srr * 0.1); if (spv > plantV * 1.3) { plantV = spv; ptx = spx; pty = spy; plantHere = false; } }
            }
          }
        }
      }
      for (var s = 0; s < nS; s++) {
        var ang = rng.next() * 6.2832, rr = 1 + rng.next() * pr;
        var sx = xi + Math.cos(ang) * rr, sy = yi + Math.sin(ang) * rr;
        if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
        var pv = this.foodVal(i, (sy | 0) * W + (sx | 0));
        if (pv <= 0) continue;
        pv /= (1 + rr * 0.1);
        if (pv > plantV * 1.3) { plantV = pv; ptx = sx; pty = sy; plantHere = false; }
      }
    }

    // ---- choose: compare expected energy per tick of each food option, then other needs
    // crowding only matters for food right here: a better patch elsewhere is not crowded yet
    var gGraze = biteP * plantV * (inWater ? 1 : w.snowFactor(cell)) * (plantHere ? this.crowd[i] : 1);
    var cur = this.st[i];
    if (cur === S.EAT) {
      var ce = this.tgt[i];
      if (ce >= 0 && this.cAlive[ce]) {
        var vHere = eMeat * Math.min(biteM, this.cMeat[ce]) * this.crowd[i];
        if (vHere >= carcV) { carcV = vHere; carc = ce; }
      }
    }
    // its own kill, if any is left: the best meal there is (no chase, no sharing with strangers)
    var kci = this.kc[i], ownK = -1, ownD = 1e9;
    if (kci < 0 && cub) { var mki = this.momI[i], mkc = this.kc[mki]; if (mkc >= 0 && this.cAlive[mkc] && this.cKill[mkc] === this.uid[mki]) kci = mkc; }
    if (kci >= 0) {
      if (this.cAlive[kci] && (this.cKill[kci] === myUid || (cub && this.cKill[kci] === this.mom[i])) && this.cMeat[kci] > 0.05) {
        var kdx = this.cx[kci] - xi, kdy = this.cy[kci] - yi;
        ownD = Math.sqrt(kdx * kdx + kdy * kdy);
        if (ownD < 25) {
          ownK = kci;
          var tEo = this.cMeat[kci] / biteM, tGo2 = ownD / (vLi * 0.65 + 0.01) + 1;
          var vo = eMeat * Math.min(biteM, this.cMeat[kci]) * tEo / (tEo + tGo2) * 1.5;
          if (vo > carcV) { carcV = vo; carc = kci; }
        } else KCo[i] = -1;
      } else KCo[i] = -1;
    }
    var gScav = carc >= 0 ? carcV : 0;
    // other hunters of my kind nearby share (and spoil) the chase
    var gHunt = prey >= 0 ? preyV * (CFG.huntDrive + (1.5 - CFG.huntDrive) * aggr) / (1 + 0.3 * rivals) : 0;
    var gBest = gGraze, food = S.GRAZE;
    if (gScav > gBest) { gBest = gScav; food = S.SCAV; }
    if (gHunt > gBest) { gBest = gHunt; food = S.HUNT; }
    var need = this.costB[i] + this.tcost[i] + this.acost[i] + this.gcost[i];
    var h7 = Math.pow(Math.max(0, hunger), 0.7);
    if (this.garden && this.tag[i] >= 0) { var gq = this.garden[this.tag[i]]; gq.dec++; gq.gH += gHunt; gq.gS += gScav; gq.gG += gGraze; if (prey >= 0) gq.preySeen++; }
    var rate = gBest / (need * 5 + 1e-6);
    // meat comes in big lumps: a hungry hunter goes after food whatever the going rate
    var lumpy = M.smooth(CFG.carnLo, CFG.carnHi, dietI);
    if (gBest > 0 && rate < lumpy) rate = lumpy;
    var uFood = h7 * Math.min(1.2, rate);
    // hungry animals take more risks
    var uFlee = fear * Math.min(2, threat * 2.2 + (alarm > 0 ? 0.2 * social * Math.min(3, alarm) : 0)) * (1 - 0.5 * h7);
    var uCourt = mate >= 0 ? 0.45 + 0.3 * efrac : 0;
    var uThermo = ex > 2 ? Math.min(0.9, (ex - 2) / 12) : 0;
    // herds keep loose company: drift toward the group only when it is getting away
    var uHerd = 0, follow = -1;
    if (hn > 0) {
      var hcx = hx / hn, hcy = hy / hn, hd = Math.sqrt(hcx * hcx + hcy * hcy);
      if (hd > 2.2 + 0.7 * Math.sqrt(hn)) uHerd = social * 0.25;
    }
    // the young keep close to their mother
    if (cmI < ph[o + pMASS] && this.momNear(i, 1e9) >= 0) {
      var mi = this.momI[i], mdx = this.x[mi] - xi, mdy = this.y[mi] - yi;
      if (mdx * mdx + mdy * mdy > 3.2 && uHerd < 0.5) { uHerd = 0.5; follow = mi; }
    }

    KINo[i] = kn > 255 ? 255 : kn;
    var best = S.ROAM, bu = 0.1;
    if (uFood > bu) { bu = uFood; best = food; }
    if (uCourt > bu) { bu = uCourt; best = S.COURT; }
    if (uThermo > bu) { bu = uThermo; best = S.THERMO; }
    if (uDrink > bu) { bu = uDrink; best = S.DRINK; }
    if (uHerd > bu) { bu = uHerd; best = S.HERD; }
    if (uFlee > bu && uFlee > 0.12) { bu = uFlee; best = S.FLEE; }

    if (best === S.SCAV && cur === S.EAT && carc === this.tgt[i]) best = S.EAT;
    if (i === this.watch) {
      var kf = 1 / (need * 5 + 1e-6), U = this.watchU;
      U[0] = h7 * Math.min(1.2, gGraze * kf); U[1] = h7 * Math.min(1.2, gScav * kf); U[2] = h7 * Math.min(1.2, gHunt * kf);
      U[3] = uFlee; U[4] = uCourt; U[5] = uThermo; U[6] = uHerd; U[7] = 0.1; U[8] = uDrink; U[9] = best; U[10] = threat; U[11] = hunger;
    }
    if (cur === S.HUNT && best !== S.FLEE && this.tgt[i] >= 0 && this.alive[this.tgt[i]] && this.uid[this.tgt[i]] === this.tgtU[i] && this.timer[i] > 0) best = S.HUNT;

    if (best === S.ROAM && ownK >= 0) { this.tx[i] = this.cx[ownK]; this.ty[i] = this.cy[ownK]; best = S.GUARD; }
    // too many of its own kind hunting here: move off to find a range of its own
    if (kn >= CFG.terr && (best === S.ROAM || best === S.GUARD || best === S.HERD)) {
      var kl = Math.sqrt(kx * kx + ky * ky);
      if (kl > 1e-3) { this.hx[i] = -kx / kl; this.hy[i] = -ky / kl; }
      best = S.ROAM;
    }
    STo[i] = best;
    this.nd[i] = 4;   // (deciding less often costs grazers dearly: they linger on bare ground)
    switch (best) {
      case S.GRAZE: this.tx[i] = plantHere ? xi : ptx; this.ty[i] = plantHere ? yi : pty; break;
      case S.SCAV: TGo[i] = carc; this.tx[i] = this.cx[carc]; this.ty[i] = this.cy[carc]; break;
      case S.EAT: break;
      case S.HUNT:
        if (cur !== S.HUNT || this.tgt[i] < 0 || !this.alive[this.tgt[i]] || this.uid[this.tgt[i]] !== this.tgtU[i]) {
          if (prey >= 0) {
            TGo[i] = prey; this.tgtU[i] = this.uid[prey];
            this.timer[i] = (25 + 50 * aggr) | 0;
            if (this.garden && this.tag[i] >= 0) this.garden[this.tag[i]].starts++;
            if (par) par.huntF[i] = 1; else this.counters.hunts++;
          } else STo[i] = S.ROAM;
        }
        break;
      case S.FLEE: {
        var fl = Math.sqrt(fx * fx + fy * fy);
        if (fl < 1e-4) { fx = -hx; fy = -hy; fl = Math.sqrt(fx * fx + fy * fy) || 1; }
        var ftx = xi + fx / fl * 10, fty = yi + fy / fl * 10;
        // swimmers bolt for water too deep for their hunter
        if (dmI > thrDm + 0.01) {
          var bestW = -1, bwx = 0, bwy = 0;
          for (var z0 = 0; z0 < 8; z0++) {
            var a0 = z0 / 8 * 6.2832, rr0 = 4 + (z0 % 2) * 3;
            var wx0 = xi + Math.cos(a0) * rr0, wy0 = yi + Math.sin(a0) * rr0;
            if (wx0 < 0 || wy0 < 0 || wx0 >= W || wy0 >= w.H) continue;
            var wc0 = (wy0 | 0) * W + (wx0 | 0);
            if (land[wc0]) continue;
            var dp0 = sea - elev[wc0];
            if (dp0 <= thrDm || dp0 > dmI) continue;
            var sc0 = (Math.cos(a0) * fx + Math.sin(a0) * fy) / fl + 1.5;   // prefer water away from danger
            if (sc0 > bestW) { bestW = sc0; bwx = wx0; bwy = wy0; }
          }
          if (bestW > 0) { ftx = bwx; fty = bwy; }
        }
        this.tx[i] = ftx; this.ty[i] = fty;
        this.timer[i] = 10;
        break;
      }
      case S.COURT: TGo[i] = mate; this.tgtU[i] = this.uid[mate]; break;
      case S.DRINK: {
        if (wTx >= 0) { this.tx[i] = wTx; this.ty[i] = wTy; break; }
        // no water known nearby: try the dampest way
        var bestD = 9, ddx = -1, ddy = -1;
        for (var zd = 0; zd < 8; zd++) {
          var ad = zd / 8 * 6.2832 + rng.next() * 0.5;
          var px2 = xi + Math.cos(ad) * 10, py2 = yi + Math.sin(ad) * 10;
          if (px2 < 0 || py2 < 0 || px2 >= W || py2 >= w.H) continue;
          var pc2 = (py2 | 0) * W + (px2 | 0);
          if (!this.canUse(i, pc2) || !land[pc2]) continue;
          var dq = w.dryA[pc2] + (w.fwD[pc2] < 255 ? -1 : 0);
          if (dq < bestD) { bestD = dq; ddx = px2; ddy = py2; }
        }
        if (ddx >= 0) { this.tx[i] = ddx; this.ty[i] = ddy; } else STo[i] = S.ROAM;
        break;
      }
      case S.THERMO: {
        // look around for somewhere less hot or cold
        var bestT = 1e9, bdx = 0, bdy = 0, tlo = this.tlo[i], thi = this.thi[i];
        for (var z = 0; z < 8; z++) {
          var a2 = z / 8 * 6.2832;
          var qx = xi + Math.cos(a2) * 9, qy = yi + Math.sin(a2) * 9;
          if (qx < 0 || qy < 0 || qx >= W || qy >= w.H) continue;
          var qc = (qy | 0) * W + (qx | 0);
          if (!this.canUse(i, qc)) continue;
          var tq = w.tmean[qc] + w.tamp[qc] * w.sc;
          var eq = Math.max(tlo - tq, tq - thi, 0);
          if (eq < bestT) { bestT = eq; bdx = qx; bdy = qy; }
        }
        if (bestT < 1e9) { this.tx[i] = bdx; this.ty[i] = bdy; } else STo[i] = S.ROAM;
        break;
      }
      case S.HERD:
        if (follow >= 0) { this.tx[i] = this.x[follow]; this.ty[i] = this.y[follow]; }
        else { this.tx[i] = xi + hx / hn; this.ty[i] = yi + hy / hn; }
        break;
    }
  };

  // ---------------------------------------------------------------- acting each tick
  Sim.prototype.moveToward = function (i, tx, ty, frac) {
    var dx = tx - this.x[i], dy = ty - this.y[i];
    var d = Math.sqrt(dx * dx + dy * dy);
    if (d > 1e-3) {
      var hx = this.hx[i] * 0.45 + dx / d * 0.55, hy = this.hy[i] * 0.45 + dy / d * 0.55;
      var hl = Math.sqrt(hx * hx + hy * hy) || 1;
      this.hx[i] = hx / hl; this.hy[i] = hy / hl;
    }
    this.moveBy(i, frac, d);
    return d;
  };
  Sim.prototype.wander = function (i, frac) {
    // a half-finned animal ashore with nothing to do there heads back to the water
    var r = this.reach[i];
    if (r >= 0 && r < 1e9) {
      var w = this.world, c0 = (this.y[i] | 0) * w.W + (this.x[i] | 0);
      if (w.land[c0] && w.shoreN[c0] >= 0) {
        var sc = w.shoreN[c0];
        this.moveToward(i, sc % w.W + 0.5, ((sc / w.W) | 0) + 0.5, frac * 1.5);
        return;
      }
    }
    var a = (this.rng.next() - 0.5) * 0.7;
    var c = Math.cos(a), s = Math.sin(a);
    var hx = this.hx[i], hy = this.hy[i];
    this.hx[i] = hx * c - hy * s; this.hy[i] = hx * s + hy * c;
    this.moveBy(i, frac, 1e9);
  };
  // move along the heading at a fraction of top speed (on land or in water), never further than maxD;
  // slide along coasts and other barriers
  Sim.prototype.moveBy = function (i, frac, maxD) {
    var w = this.world, W = w.W, H = w.H, land = w.land, elev = w.elev, sea = w.clim.sea, dm = this.dmax[i];
    var x = this.x[i], y = this.y[i];
    var c0 = (y | 0) * W + (x | 0);
    var reach = this.reach[i], free = reach >= 1e9, sD = w.shoreD, sN = w.shoreN;
    // half-fins come ashore only on purpose (to feed, hunt, flee or court), never just drifting about
    if (!free && reach >= 0 && !land[c0]) { var st0 = this.st[i]; if (st0 === S.ROAM || st0 === S.HERD || st0 === S.THERMO) reach = -1; }
    // on land: its legs (half-fins crawl slowly; a stranded fish flops); in water: swimming
    var v = land[c0] ? (this.vL[i] > 0 ? this.vL[i] / w.moveCost[c0] : this.vW[i] * 0.15) : this.vW[i];
    if (v <= 0) v = this.vL[i] * 0.3;   // stranded: scramble towards land
    v *= frac;
    if (v > maxD) v = maxD;
    var hx = this.hx[i], hy = this.hy[i];
    var nx = x + hx * v, ny = y + hy * v;
    var ok0 = nx >= 0 && ny >= 0 && nx < W && ny < H;
    if (ok0) { var c1 = (ny | 0) * W + (nx | 0); ok0 = land[c1] === 1 ? (free || (reach >= 0 && sN[c1] >= 0 && sD[c1] <= reach)) : (dm > 0 && sea - elev[c1] <= dm); }
    if (!ok0) {
      var ok = false;
      for (var k = 1; k <= 4 && !ok; k++) {
        for (var sgn = -1; sgn <= 1; sgn += 2) {
          var a = sgn * k * 0.55;
          var c = Math.cos(a), s = Math.sin(a);
          var dx = hx * c - hy * s, dy = hx * s + hy * c;
          var px = x + dx * v, py = y + dy * v;
          if (px < 0 || py < 0 || px >= W || py >= H) continue;
          var c2 = (py | 0) * W + (px | 0);
          if (land[c2] === 1 ? (free || (reach >= 0 && sN[c2] >= 0 && sD[c2] <= reach)) : (dm > 0 && sea - elev[c2] <= dm)) { nx = px; ny = py; this.hx[i] = dx; this.hy[i] = dy; ok = true; break; }
        }
      }
      if (!ok) { this.hx[i] = -hx; this.hy[i] = -hy; this.spd[i] = 0; return; }
    }
    this.x[i] = nx; this.y[i] = ny;
    this.spd[i] = v;
  };

  Sim.prototype.act = function (i) {
    var st = this.st[i];
    if (this.cast[i] > 0) this.cast[i]--;
    if (this.cool[i] > 0) this.cool[i]--;
    if (this.huntCool[i] > 0) this.huntCool[i]--;
    switch (st) {
      case S.ROAM: this.wander(i, 0.28); this.forageHere(i, 0.5); break;
      case S.GUARD: {   // resting by its kill
        var gdx = this.tx[i] - this.x[i], gdy = this.ty[i] - this.y[i];
        if (gdx * gdx + gdy * gdy > 2.25) this.moveToward(i, this.tx[i], this.ty[i], 0.4); else this.spd[i] = 0;
        break;
      }
      case S.GRAZE: {
        // feed on the way; full bites once at the chosen patch
        var d = this.moveToward(i, this.tx[i], this.ty[i], 0.42);
        this.forageHere(i, d < 1.2 ? 1 : 0.55);
        break;
      }
      case S.HERD: this.moveToward(i, this.tx[i], this.ty[i], 0.35); this.forageHere(i, 0.6); break;
      case S.THERMO: this.moveToward(i, this.tx[i], this.ty[i], 0.55); break;
      case S.DRINK: {
        // at the water: stop and drink (it drinks wherever there is water: see waterBalance)
        var w = this.world, c0 = (this.y[i] | 0) * w.W + (this.x[i] | 0);
        if (w.land[c0] && w.fwD[c0] <= 1) { this.spd[i] = 0; if (this.wat[i] > 0.95) this.nd[i] = 1; }
        else { this.moveToward(i, this.tx[i], this.ty[i], this.wat[i] < 0.2 ? 1 : 0.8); this.forageHere(i, 0.25); }   // (a bite on the way)
        break;
      }
      case S.FLEE:
        this.moveToward(i, this.tx[i], this.ty[i], 1.0);
        if (--this.timer[i] <= 0) this.st[i] = S.ROAM;
        break;
      case S.SCAV: case S.EAT: {
        var c = this.tgt[i];
        if (c < 0 || !this.cAlive[c]) { this.st[i] = S.ROAM; break; }
        var dd = this.moveToward(i, this.cx[c], this.cy[c], st === S.EAT ? 0.2 : 0.65);
        if (dd < 0.9) { this.st[i] = S.EAT; this.eatCarcass(i, c); }
        break;
      }
      case S.HUNT: this.hunt(i); break;
      case S.COURT: {
        var j = this.tgt[i];
        if (j < 0 || !this.alive[j] || this.uid[j] !== this.tgtU[i] || !this.readyF(j)) { this.st[i] = S.ROAM; break; }
        var dm = this.moveToward(i, this.x[j], this.y[j], 0.6);
        if (dm < (this.ph[i * NP + pLEN] + this.ph[j * NP + pLEN]) * 0.5 + 0.4) this.court(i, j);
        break;
      }
    }
  };

  // eat whatever pays best right here: grass, leaves, seeds or fallen fruit on land, kelp or plankton in the sea
  Sim.prototype.forageHere = function (i, frac) {
    var emax = this.emax[i], E = this.E[i];
    if (E > emax * 0.97) return;
    var w = this.world, c = (this.y[i] | 0) * w.W + (this.x[i] | 0);
    var bp = CFG.biteP * this.m75[i], bite = bp * frac * this.crowd[i];
    var take, room, e, kind, wf, S0 = this.species[this.sp[i]];
    if (w.land[c]) {
      if (!this.landOK(i, c)) return;
      var kS = CFG.seedPick / bp, kF = CFG.fruitPick / bp;
      if (kS > 1) kS = 1; if (kF > 1) kF = 1;
      var eG = this.eG[i], eB = this.eB[i], eS = this.eSd[i], eF = this.eFr[i];
      var g = w.grass[c], vg = g > 0.01 ? eG * g / (g + 0.55) : 0;
      var res = this.res[i], tx = w.tox[c];
      var bw = w.browse[c], ba = bw * (1 - tx * (1 - res)), vb = ba > 0.01 ? eB * ba / (ba + 0.55) : 0;
      var sd = w.seed[c], vs = sd > 0.005 ? eS * kS * sd / (sd + 0.25) : 0;
      var fr = w.fruit[c], fa = fr * (1 - 0.5 * tx * (1 - res)), vf = fa > 0.005 ? eF * kF * fa / (fa + 0.25) : 0;
      var best = vg; kind = 0;
      if (vb > best) { best = vb; kind = 1; }
      if (vs > best) { best = vs; kind = 6; }
      if (vf > best) { best = vf; kind = 7; }
      if (best <= 0) return;
      if (kind === 0) {
        take = bite * g / (g + 0.55) * w.snowFactor(c);
        room = (emax - E) / eG; if (take > room) take = room; if (take > g) take = g;
        w.grass[c] = g - take; e = take * eG;
        wf = 0.15 + 0.75 * w.moist[c];   // fresh green grass is mostly water; desert grass is dry
      } else if (kind === 1) {
        take = bite * ba / (ba + 0.55);
        room = (emax - E) / eB; if (take > room) take = room; if (take > ba) take = ba;
        w.browse[c] = bw - take; e = take * eB;
        wf = 0.45 + 0.45 * w.moist[c] + 0.35 * w.arid[c];   // (desert shrubs and succulents hoard water)
        if (wf > 1) wf = 1;
        // toxic leaves: a resistant animal stores the toxins and becomes poisonous itself
        if (tx > 0.05 && res > 0.05) { var ld = this.load[i] + take / this.m75[i] * tx * res * 0.05; this.load[i] = ld > 1 ? 1 : ld; }
      } else if (kind === 6) {
        take = bite * kS * sd / (sd + 0.25) * w.snowFactor(c);
        room = (emax - E) / eS; if (take > room) take = room; if (take > sd) take = sd;
        w.seed[c] = sd - take; e = take * eS;
        wf = WF_SEED;
      } else {
        take = bite * kF * fa / (fa + 0.25);
        room = (emax - E) / eF; if (take > room) take = room; if (take > fr) take = fr;
        w.fruit[c] = fr - take; e = take * eF;
        wf = WF_FRUIT;
        if (tx > 0.05 && res > 0.05) { var lf = this.load[i] + take / this.m75[i] * tx * res * 0.025; this.load[i] = lf > 1 ? 1 : lf; }
      }
    } else {
      var dm = this.dmax[i];
      if (dm <= 0 || w.clim.sea - w.elev[c] > dm) return;
      var eK = this.eK[i], eP = this.ePk[i];
      var kv = w.kelp[c], vk = kv > 0.01 ? eK * kv / (kv + 0.5) : 0;
      var pv = w.plank[c], vp = pv > 0.01 ? eP * pv / (pv + 0.4) : 0;
      if (vk <= 0 && vp <= 0) return;
      if (vk >= vp) {
        take = bite * kv / (kv + 0.5);
        room = (emax - E) / eK; if (take > room) take = room; if (take > kv) take = kv;
        w.kelp[c] = kv - take; e = take * eK; kind = 2; wf = WF_SEA;
      } else {
        take = bite * pv / (pv + 0.4);
        room = (emax - E) / eP; if (take > room) take = room; if (take > pv) take = pv;
        w.plank[c] = pv - take; e = take * eP; kind = 3; wf = WF_SEA;
      }
    }
    this.fk[i] = kind;
    this.pIn[i] += e;
    this.foodWater(i, take * wf, S0);
    if (S0) S0.food[kind] += e;
    if (this.garden && this.tag[i] >= 0) this.garden[this.tag[i]].food[kind] += e;
    this.E[i] = E + e;
    this.lastAte[i] = 1;
  };

  // learn to avoid a colour after being poisoned; bright colours are remembered more strongly
  Sim.prototype.learnAversion = function (i, Lc, Ac, Bc, dmg) {
    var mo = i * 4, emax = this.emax[i];
    var chroma = Math.sqrt(Ac * Ac + Bc * Bc);
    var kk = M.clamp((chroma - 0.055) / 0.13, 0, 1);
    var learn = M.clamp(dmg / (0.04 * emax), 0, 1) * (0.35 + 0.65 * kk);
    var s0 = this.mem[mo + 3];
    var wgt = learn / (s0 + learn + 1e-6);
    this.mem[mo] += (Lc - this.mem[mo]) * wgt;
    this.mem[mo + 1] += (Ac - this.mem[mo + 1]) * wgt;
    this.mem[mo + 2] += (Bc - this.mem[mo + 2]) * wgt;
    this.mem[mo + 3] = Math.min(1, s0 + learn);
  };

  Sim.prototype.eatCarcass = function (i, c) {
    var eM = this.eMe[i], emax = this.emax[i];
    var take = Math.min(CFG.biteM * this.m75[i] * this.crowd[i], this.cMeat[c]);
    if (eM > 0) take = Math.min(take, (emax - this.E[i]) / eM + 0.01);
    if (take <= 0) { this.st[i] = S.ROAM; return; }
    this.cMeat[c] -= take;
    this.E[i] += take * eM;
    this.mIn[i] += take * eM;
    this.lastAte[i] = 2;
    var own = this.cKill[c] === this.uid[i];
    // a fresh kill is juicy; carrion that has lain a while is drier
    this.foodWater(i, take * (own || this.cAge[c] < 40 ? WF_KILL : WF_CARRION), this.species[this.sp[i]]);
    if (!own) this.counters.scav++;
    var S0 = this.species[this.sp[i]];
    var slot = own ? this.cKind[c] : 4;
    this.fk[i] = slot;
    if (this.garden && this.tag[i] >= 0) this.garden[this.tag[i]].food[slot] += take * eM;
    if (this.probe && this.diet[i] > 0.6) this.probe.food[slot] += take * eM;
    if (S0) S0.food[slot] += take * eM;
    var tox = take * this.cTox[c];
    if (tox > 0.001) {
      var dmg = tox * (1 - this.res[i]);
      this.E[i] -= dmg;
      if (dmg > 0.02 * emax) {
        var cl = this.cLab;
        this.learnAversion(i, cl[c * 3], cl[c * 3 + 1], cl[c * 3 + 2], dmg);
        this.counters.poisonings++;
        this.st[i] = S.ROAM;
        if (this.E[i] <= 0) { this.kill(i, D.POISON, true); return; }
      }
    }
    if (this.cMeat[c] <= 0.02) { this.removeCarcass(c); this.st[i] = S.ROAM; }
    else if (this.E[i] >= emax * 0.98) this.st[i] = S.ROAM;
  };

  // a small animal caught unawares is eaten on the spot (poisonous ones are spat out, and their colours remembered)
  Sim.prototype.snap = function (i, j) {
    var ph = this.ph, oj = j * NP;
    if (this.aversion(i, ph[oj + pCL], ph[oj + pCA], ph[oj + pCB], this.consp[j]) > 0.3) return false;
    if (this.peff(j) > 0.1) {
      var dose = 0.25 * this.toxin(j) * (1 - this.res[i]);
      this.E[i] -= dose;
      this.learnAversion(i, ph[oj + pCL], ph[oj + pCA], ph[oj + pCB], dose);
      this.counters.poisonings++;
      if (this.E[i] <= 0) this.kill(i, D.POISON, true);
      return false;
    }
    var w = this.world, cj = (this.y[j] | 0) * w.W + (this.x[j] | 0);
    var slot = (this.aq[j] || !w.land[cj]) ? 9 : 8;
    var eM = this.eMe[i], nut = this.nutrition(j);
    this.kills[i]++; this.counters.kills++; this.counters.snaps = (this.counters.snaps || 0) + 1;
    AR.Species.onKill(this, i, j);
    this.kill(j, D.PREY, false);
    var room = (this.emax[i] - this.E[i]) / eM, eat = nut < room ? nut : room;
    if (eat > 0) {
      this.E[i] += eat * eM;
      this.mIn[i] += eat * eM;
      this.foodWater(i, eat * WF_PREY, this.species[this.sp[i]]);
      if (this.garden && this.tag[i] >= 0) this.garden[this.tag[i]].food[slot] += eat * eM;
      if (this.probe && this.diet[i] > 0.6) this.probe.food[slot] += eat * eM;
      var S0 = this.species[this.sp[i]];
      if (S0) S0.food[slot] += eat * eM;
    }
    this.fk[i] = slot;
    this.lastAte[i] = 1;
    return true;
  };

  Sim.prototype.hunt = function (i) {
    var j = this.tgt[i];
    if (j < 0 || !this.alive[j] || this.uid[j] !== this.tgtU[i]) { this.st[i] = S.ROAM; return; }
    var ph = this.ph;
    var d = this.moveToward(i, this.x[j], this.y[j], 1.0);
    var reach = (ph[i * NP + pLEN] * Math.cbrt(this.cm[i] / ph[i * NP + pMASS]) + ph[j * NP + pLEN] * Math.cbrt(this.cm[j] / ph[j * NP + pMASS])) * 0.5 + CFG.reach;
    if (d < reach) {
      if (this.rng.next() < this.attackOdds(i, j)) {
        // poisonous prey is often tasted and dropped: the attacker is sickened and learns its colours
        var pj = this.peff(j), ri = this.res[i];
        if (pj > 0.1) {
          var drop = M.clamp((pj - 0.05) * 2.4 * (1 - ri), 0, 0.92);
          if (this.rng.next() < drop) {
            var dose = 0.25 * this.toxin(j) * (1 - ri);
            this.E[i] -= dose;
            this.learnAversion(i, ph[j * NP + pCL], ph[j * NP + pCA], ph[j * NP + pCB], dose);
            this.E[j] -= 0.2 * this.emax[j];
            this.huntCool[i] = 60;
            this.st[i] = S.ROAM;
            this.counters.poisonings++; this.counters.spat++;
            if (this.E[j] <= 0) this.kill(j, D.PREY, true, this.uid[i]);
            if (this.E[i] <= 0) this.kill(i, D.POISON, true);
            return;
          }
        }
        this.kills[i]++;
        this.counters.kills++;
        if (this.garden && this.tag[i] >= 0) this.garden[this.tag[i]].kills++;
        this.learnImage(i, ph[j * NP + pCL], ph[j * NP + pCA], ph[j * NP + pCB]);
        AR.Species.onKill(this, i, j);
        if (this.sp[i] === this.sp[j]) AR.Species.flag(this, 'cannibal', i);
        // what kind of game it was: swimmers (in the water), small game (much smaller than the hunter) or big game
        var wj = this.world, cjj = (this.y[j] | 0) * wj.W + (this.x[j] | 0);
        var kind = (this.aq[j] || !wj.land[cjj]) ? 9 : (this.cm[j] < 0.35 * this.cm[i] ? 8 : 5);
        var c = this.kill(j, D.PREY, true, this.uid[i]);
        if (c >= 0) { this.cKind[c] = kind; this.tgt[i] = c; this.kc[i] = c; this.st[i] = S.EAT; } else this.st[i] = S.ROAM;
      } else {
        // failed attack: armour and spines hurt
        if (this.garden && this.tag[i] >= 0) this.garden[this.tag[i]].fails++;
        this.E[i] -= CFG.armorHurt * this.emax[i] * ph[j * NP + pARMOR];
        this.huntCool[i] = 30;
        this.st[i] = S.ROAM;
        if (this.E[i] <= 0) this.kill(i, D.STARVE, true);
      }
      return;
    }
    if (--this.timer[i] <= 0) { this.st[i] = S.ROAM; this.huntCool[i] = 40; if (this.garden && this.tag[i] >= 0) this.garden[this.tag[i]].escapes++; }
  };

  Sim.prototype.court = function (m, f) {
    var ph = this.ph, om = m * NP, of = f * NP;
    var choosy = ph[of + pCHOOSY];
    var sigma = 0.05 + 0.33 * (1 - choosy) * (1 - choosy);
    var hd = M.hueDist(ph[of + pPREF], ph[om + pDISP]);
    var acc = Math.exp(-(hd / sigma) * (hd / sigma)) * (0.45 + 0.55 * Math.pow(ph[om + pCREST], 0.4 + choosy));
    // females also favour males built like themselves: similar size, jaws (diet), mouths (grass or leaves)
    // and the same life on land or in the water
    if (CFG.assort) {
      var dD = (ph[of + pDIET] - ph[om + pDIET]) / 0.18 * CFG.assortDiet, dM = Math.log(ph[of + pMASS] / ph[om + pMASS]) / 0.6;
      var dB = (ph[of + pBROWSE] - ph[om + pBROWSE]) / 0.25, dS = (ph[of + pSWIM] - ph[om + pSWIM]) / 0.22;
      acc *= Math.exp(-(dD * dD + dM * dM + dB * dB + dS * dS) * (0.3 + choosy) * CFG.assort);
    }
    if (this.rng.next() > acc) {
      this.cool[m] = 25;
      this.counters.rejections++;
      this.st[m] = S.ROAM;
      return;
    }
    this.breed(f, m);
  };

  Sim.prototype.compat = function (a, b) {
    var va = G.compatVec(this.g, a * GL, this.tmpVec), vb = G.compatVec(this.g, b * GL, this.tmpVec2);
    return G.fertDist(va, vb);
  };
  Sim.COMPAT_D0 = 0.38; Sim.COMPAT_D1 = 0.36;
  Sim.fertility = function (d) {
    var x = Math.max(0, d - Sim.COMPAT_D0) / Sim.COMPAT_D1;
    return Math.exp(-x * x);
  };

  Sim.prototype.breed = function (f, m) {
    var ph = this.ph, of = f * NP, w = this.world, rng = this.rng;
    var n = ph[of + pNBROOD];
    var emaxF = this.ebase(f);   // (a meat-eater's extra room for gorging does not make her litters bigger)
    var juvE = CFG.emaxPerMass * ph[of + pMASS] * 0.25;
    var each = Math.min(0.85 * juvE, (0.38 * emaxF) / n);
    this.E[f] -= each * n / 0.85;
    this.E[m] -= 0.05 * this.emax[m];
    // meat-eaters raise their young slowly (long pregnancies, long care): their numbers cannot outrun their prey
    this.cool[f] = ((CFG.T * 0.35 + 14 * n) * CFG.breedMul * (1 + CFG.slowBreed * M.smooth(0.4, 0.9, this.diet[f])) * (1 - CFG.rSel * (1 - M.smooth(-4.5, -1, Math.log2(ph[of + pMASS]))))) | 0;
    this.cool[m] = 12;
    this.st[m] = S.ROAM;
    this.counters.matings++;
    var fert = Sim.fertility(this.compat(f, m));
    var provision = Math.pow(Math.min(1, each / (0.7 * juvE)), 1.5);
    if (this.sp[f] !== this.sp[m]) this.counters.hybrids++;
    var gen = Math.max(this.gen[f], this.gen[m]) + 1;
    var muF = ph[of + pMU], muM = ph[m * NP + pMU];
    var fc = w.cellAt(this.x[f], this.y[f]);
    for (var k = 0; k < n; k++) {
      if (rng.next() > fert) continue; // inviable hybrid
      if (rng.next() > provision) continue; // underfed newborn
      if (this.nfree === 0) break;
      var x = this.x[f] + rng.gauss() * 0.8, y = this.y[f] + rng.gauss() * 0.8;
      var cc = w.cellAt(x, y);
      if (w.land[cc] !== w.land[fc]) { x = this.x[f]; y = this.y[f]; }
      // new mutations are mostly harmful: a newborn carrying several may not survive (so mutation rates are held in check)
      G.inherit(rng, this.g, f * GL, this.g, m * GL, this.tmpG, 0, muF, muM);
      if (CFG.mutLoad && G.harm && rng.next() > Math.pow(1 - CFG.mutLoad, G.harm)) { this.counters.lethal = (this.counters.lethal || 0) + 1; continue; }
      // (test probe: a garden lineage breeds true for its diet)
      if (this.garden && this.lineage && this.tag[f] >= 0) { var gd = this.garden[this.tag[f]].d, gL = this.gardenLocus !== undefined ? this.gardenLocus : G.DIET; this.tmpG[gL * 2] = gd; this.tmpG[gL * 2 + 1] = gd; }
      var c = this.spawn(x, y, rng.next() < 0.5 ? 0 : 1, this.sp[f], gen, this.uid[f], this.uid[m]);
      if (c < 0) break;
      this.momI[c] = f;
      this.g.set(this.tmpG, c * GL);
      if (this.garden && this.lineage && this.tag[f] >= 0) { this.tag[c] = this.tag[f]; this.garden[this.tag[c]].born = (this.garden[this.tag[c]].born || 0) + 1; }
      this.dadSp[c] = this.sp[m];
      this.finishSpawn(c);
      // a youngster of parents from two kinds joins the kind whose way of life it shares
      if (CFG.morphSp && this.sp[m] !== this.sp[f]) {
        var Sf = this.species[this.sp[f]], Sm = this.species[this.sp[m]];
        if (Sf && Sm && Sf.tr && Sm.tr && !Sm.extinct) {
          var dc0 = this.diet[c];
          if (Math.abs(dc0 - Sm.tr.DIET) + 0.1 < Math.abs(dc0 - Sf.tr.DIET)) { this.sp[c] = this.sp[m]; }
        }
      }
      // a mother passes on some of her stored toxins
      this.load[c] = this.load[f] * 0.5;
      var mt = this.mIn[f] + this.pIn[f] + 1e-6;
      this.mIn[c] = 0.3 * this.mIn[f] / mt; this.pIn[c] = 0.3 * this.pIn[f] / mt;
      if (CFG.plast) this.adapt(c);
      this.E[c] = each;
      this.kids[f]++; this.kids[m]++;
      this.counters.births++;
      AR.Species.onBirth(this, c, f, m);
    }
  };

  // ---------------------------------------------------------------- metabolism, ageing, death
  Sim.prototype.metabolise = function (i) {
    var age = (this.age[i] += 1);
    var v = this.spd[i];
    var w = this.world;
    var c = (this.y[i] | 0) * w.W + (this.x[i] | 0);
    var wet = !w.land[c];
    var o = i * NP;
    // moving costs more for the heavy-armoured on land, and for weak swimmers in the water
    var mk = wet ? 1.4 - 0.9 * this.ph[o + pSWIM] : 1 + 0.6 * this.ph[o + pARMOR];
    var tc = this.tcost[i], cb = this.costB[i];
    // an animal lying up by its kill burns less (a full belly, no searching)
    if (this.st[i] === S.GUARD) cb *= CFG.restK;
    var mvc = CFG.moveCost * CFG.costMul * this.m75[i] * v * v * 11.1 * mk;
    var ac = this.waterBalance(i, c, wet, cb + mvc);
    if (ac < 0) return;   // (died of thirst)
    var e = (this.E[i] -= cb + tc + ac + this.gcost[i] + mvc);
    if (this.probe && this.diet[i] > 0.6) { var pb = this.probe; pb.base += cb; pb.heat += tc + ac; pb.grow += this.gcost[i]; pb.move += mvc; pb.n++; pb.st[this.st[i]]++; }
    if (this.garden && this.tag[i] >= 0) { var gp = this.garden[this.tag[i]]; gp.ticks++; gp.cost += cb + tc + ac + this.gcost[i] + mvc; gp.st[this.st[i]]++; gp.E += this.E[i] / this.emax[i]; if (this.sex[i] === 0) { gp.fT++; if (this.readyF(i)) gp.fR++; } }
    // nursing: a youngster at its mother's side is fed by her while she has energy to spare
    // (this is what lets young meat-eaters survive until they can hunt for themselves)
    if (this.gcost[i] > 0 && e < 0.9 * this.ebase(i)) {
      var mum = this.momNear(i, 6.25);
      if (mum >= 0) {
        var spare = this.E[mum] - CFG.nurseMin * this.ebase(mum);
        if (spare > 0) {
          var milk = CFG.nurse * M.smooth(0.3, 0.8, this.diet[mum]) * (cb + this.gcost[i]);
          if (milk > spare / 1.2) milk = spare / 1.2;
          this.E[mum] -= milk * 1.2;
          e = (this.E[i] += milk);
          // milk is water too, and costs the mother some of hers
          var hm = this.wat[i] + milk * WF_MILK / this.wcap[i];
          this.wat[i] = hm > 1 ? 1 : hm;
          this.wat[mum] -= milk * 0.8 * WF_MILK / this.wcap[mum];
          var mm = this.mIn[mum] + this.pIn[mum] + 1e-6;
          this.mIn[i] += milk * this.mIn[mum] / mm; this.pIn[i] += milk * this.pIn[mum] / mm;
        }
      }
    }
    this.mIn[i] *= 0.996; this.pIn[i] *= 0.996;
    if (CFG.plast && (age % 24) === 0) this.adapt(i);
    var mo = i * 4;
    if (this.mem[mo + 3] > 0) this.mem[mo + 3] *= 0.9997;
    if (this.img[mo + 3] > 0) this.img[mo + 3] *= 0.9993;
    if (this.load[i] > 0) this.load[i] *= 0.998;
    if (e <= 0) {
      var cause = D.STARVE;
      if (ac > 0.5 * cb && ac >= tc) cause = D.THIRST;
      else if (tc > cb) cause = (w.tmean[c] + w.tamp[c] * w.sc) > this.thi[i] ? D.HEAT : D.COLD;
      this.kill(i, cause, true);
      return;
    }
    if (age > this.ph[o + pLIFE]) { this.kill(i, D.OLD, true); return; }
    // out of its depth (the sea rose, or it was swept out), or a fish stranded on land: reach safe water or ground, or die
    if (!this.canUse(i, c)) {
      for (var r = 1; r <= 3; r++) {
        for (var a = 0; a < 8; a++) {
          var ang = a / 8 * 6.2832;
          var nx = this.x[i] + Math.cos(ang) * r, ny = this.y[i] + Math.sin(ang) * r;
          if (nx < 0 || ny < 0 || nx >= w.W || ny >= w.H) continue;
          if (this.canUse(i, (ny | 0) * w.W + (nx | 0))) { this.x[i] = nx; this.y[i] = ny; return; }
        }
      }
      this.kill(i, D.DROWN, false);
    }
  };

  // Water: lost to heat, dry air and work, made by burning food, and won back by drinking wherever there is fresh water
  // (a river, lake or spring, or rain enough for puddles and brooks), or from food as it is eaten. Thrifty kidneys cut
  // every loss; heat tolerance the panting and sweating; a store lets it go longer between drinks. Returns the energy
  // lost to dehydration this tick, or -1 if it died of thirst.
  Sim.prototype.waterBalance = function (i, c, wet, spend) {
    var w = this.world, h = this.wat[i], need;
    if (wet) need = spend * CFG.wNeed * 0.3 * this.wk[i];   // in the water little is lost
    else {
      // (damp air costs little; the dry air of scrub and desert much more)
      var hot = w.tmean[c] + w.tamp[c] * w.sc - this.hT[i], dA = w.dryA[c];
      need = spend * CFG.wNeed * (0.6 + 1.4 * dA * dA) * (hot > 0 ? 1 + CFG.wHeat * hot * this.hk[i] : 1) * this.wk[i];
    }
    var cap = this.wcap[i], S0 = null, ws = null;
    h += (spend * CFG.wMet - need) / cap;
    // the water in its food first (as much as there is room for), then a drink if there is fresh water at hand
    var fw = this.fwb[i];
    if (fw > 0) {
      this.fwb[i] = 0;
      var room = (1 - h) * cap, used = fw < room ? fw : (room > 0 ? room : 0);
      h += used / cap;
      S0 = this.species[this.sp[i]];
      if (S0 && used > 0) { ws = S0.wsrc || (S0.wsrc = [0, 0]); ws[0] += used; }
    }
    if (!wet && w.fwD[c] <= 1 && h < 1) {
      var dr = 1 - h < CFG.drink ? 1 - h : CFG.drink;
      h += dr;
      S0 = S0 || this.species[this.sp[i]];
      if (S0) { ws = S0.wsrc || (S0.wsrc = [0, 0]); ws[1] += dr * cap; }
    }
    if (h > 1) h = 1;
    var ac = 0;
    if (h < 0) {
      if (h <= -0.25) { this.wat[i] = h; this.acost[i] = 0; this.kill(i, D.THIRST, true); return -1; }
      ac = this.costB[i] * CFG.dryHurt * (-h / 0.25);
    }
    this.wat[i] = h; this.acost[i] = ac;
    return ac;
  };

  // water taken in with food: held until the end of the tick, when it makes up for what was lost (see waterBalance)
  Sim.prototype.foodWater = function (i, amt) { this.fwb[i] += amt; };

  Sim.prototype.decayCarcasses = function (dt) {
    var w = this.world, W = w.W, hi = this.cHi;
    for (var c = 0; c < hi; c++) {
      if (!this.cAlive[c]) continue;
      var a = (this.cAge[c] += dt);
      var cell = (this.cy[c] | 0) * W + (this.cx[c] | 0);
      var tc = w.tmean[cell] + w.tamp[cell] * w.sc;
      var rot = CFG.rot + 0.0005 * (tc > 0 ? tc : 0);   // flies, bacteria and beetles take their share
      this.cMeat[c] -= (this.cMeat[c] * rot + 0.002) * dt;
      if (this.cMeat[c] <= 0.05 || a > 1500) this.removeCarcass(c);
    }
  };

  // ---------------------------------------------------------------- queries for UI
  Sim.prototype.findNearest = function (x, y, maxD, filter) {
    var best = -1, bd = maxD * maxD;
    for (var i = 0; i < this.aHi; i++) {
      if (!this.alive[i]) continue;
      if (filter && !filter(i)) continue;
      var dx = this.x[i] - x, dy = this.y[i] - y, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = i; }
    }
    return best;
  };
  Sim.prototype.slotOf = function (uid) {
    for (var i = 0; i < this.aHi; i++) if (this.alive[i] && this.uid[i] === uid) return i;
    return -1;
  };
  Sim.prototype.meanGeneration = function () {
    var s = 0, n = 0;
    for (var i = 0; i < this.aHi; i++) if (this.alive[i]) { s += this.gen[i]; n++; }
    return n ? s / n : 0;
  };
})(AR);


/* ---- sim/species ---- */

/* Archipelago — species detection (who can still interbreed), naming, statistics and field notes. */
(function (AR) {
  'use strict';
  var M = AR.M, G = AR.G, P = AR.G.P;
  var NP = G.NP, GL = G.LEN;

  var GEN1 = ['Tar', 'Fer', 'Lam', 'Orb', 'Vel', 'Cal', 'Dor', 'Nym', 'Ser', 'Hal', 'Pel', 'Myr', 'Ast', 'Bry', 'Cen', 'Dra', 'Eri', 'Gal', 'Kor', 'Lyr', 'Mor', 'Ost', 'Pha', 'Rho', 'Sca', 'Thy', 'Ul', 'Xen', 'Zor', 'Quo', 'Sib', 'Tem', 'Var', 'Bal', 'Cyn', 'Ner', 'Phy', 'Ros', 'Tal', 'Ves'];
  var GEN2 = ['vus', 'ax', 'ra', 'is', 'ion', 'ops', 'ex', 'on', 'ia', 'eus', 'odon', 'yx', 'ura', 'ella', 'ina', 'oth', 'arus', 'ipes', 'alis', 'erion', 'aphus', 'ictis'];

  var Sp = AR.Species = {};

  function newGenus(sim) {
    var used = sim._genera || (sim._genera = {});
    var r = sim.rng, name;
    var tries = 0;
    do { name = r.pick(GEN1) + r.pick(GEN2); tries++; } while ((used[name] || name.length > 9) && tries < 300);
    used[name] = 1;
    return name;
  }

  function speciesColor(k) {
    var h = (0.11 + k * 0.6180339) % 1;
    var L = 0.72 + 0.08 * ((k % 3) - 1) * 0.5;
    var rgb = AR.Color.hueRgb(h, L, 0.15);
    return { hue: h, css: AR.Color.css(rgb[0], rgb[1], rgb[2]), rgb: rgb };
  }

  Sp.create = function (sim, parent, genus, epithet) {
    var id = sim.species.length;
    var col = speciesColor(id);
    var s = {
      id: id, genus: genus, epithet: epithet, name: genus + ' ' + epithet, parent: parent,
      born: sim.t, died: -1, hue: col.hue, color: col.css, rgb: col.rgb,
      count: 0, peak: 0, kills: 0, deaths: [0, 0, 0, 0, 0, 0, 0, 0, 0], hist: [], tr: null, isles: {}, mainIsle: -1,
      notes: {}, sample: null, births: 0,
      food: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], fs: null  // energy eaten (recent): see Sp.FOOD
    };
    sim.species.push(s);
    return s;
  };
  // food slots: what S.food and S.fs count, and what an animal's fk says it is eating
  Sp.FOOD = ['grass', 'leaves', 'kelp', 'plankton', 'carrion', 'big game', 'seeds', 'fruit', 'small game', 'swimmers'];
  Sp.NF = Sp.FOOD.length;
  var NOFOOD = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  Sp.short = function (s) { return s.genus.charAt(0) + '. ' + s.epithet; };

  Sp.init = function (sim) {
    if (sim.species.length) return;
    var genus = newGenus(sim);
    var isle = sim.world.isles[sim.foundIsle];
    var s = Sp.create(sim, -1, genus, isle ? isle.name.toLowerCase().replace(/[aeiouy]$/, '') + 'ensis' : 'primus');
    s.count = sim.count;
    s.peak = s.count;
    sim.founderName = s.name;
    Sp.note(sim, 'species', 'The first ' + s.name + ' arrive on ' + sim.world.isleName(sim.foundIsle), -1, -1, s.id);
    Sp.stats(sim);
    // keep the founders' look for 'then and now' comparisons
    if (s.sample) sim.ancestor = { g: s.sample.slice(), sex: s.sampleSex, bg: s.bg, name: s.name };
  };
  Sp.newGenus = newGenus;

  Sp.note = function (sim, kind, text, x, y, sid) {
    sim.notes.push({ id: ++sim.noteId, t: sim.t, kind: kind, text: text, x: x, y: y, sp: sid === undefined ? -1 : sid });
    if (sim.notes.length > 700) {
      // forget routine events first (storms, bridges, arrivals), keep the story of the species
      var routine = { bridge: 1, event: 1, colonise: 1, climate: 1 }, drop = sim.notes.length - 600, kept = [];
      for (var q = 0; q < sim.notes.length; q++) {
        var n = sim.notes[q];
        if (drop > 0 && routine[n.kind] && q < sim.notes.length - 100) { drop--; continue; }
        kept.push(n);
      }
      if (kept.length > 700) kept = kept.slice(kept.length - 700);
      sim.notes = kept;
    }
    if (sim.onNote) sim.onNote(sim.notes[sim.notes.length - 1]);
  };

  Sp.onBirth = function (sim, c, f, m) {
    var s = sim.species[sim.sp[c]];
    s.count++; s.births++;
    if (s.count > s.peak) s.peak = s.count;
    var sm = sim.sp[m];
    if (sm !== s.id) {
      var key = Math.min(sm, s.id) + '-' + Math.max(sm, s.id);
      var hy = sim.flags.hybrids || (sim.flags.hybrids = {});
      if (!hy[key]) {
        hy[key] = sim.t;
        Sp.note(sim, 'species', 'First hybrids between ' + Sp.short(s) + ' and ' + Sp.short(sim.species[sm]) + ' are born', sim.x[c], sim.y[c], s.id);
      }
    }
    if (sim.ph[c * NP + P.ALBINO] && !s.notes.albino && s.count > 20) {
      s.notes.albino = sim.t;
      Sp.note(sim, 'misc', 'An albino ' + Sp.short(s) + ' is born — a hidden recessive gene from both parents', sim.x[c], sim.y[c], s.id);
    }
  };
  Sp.onDeath = function (sim, i, cause) {
    var s = sim.species[sim.sp[i]];
    s.count--;
    s.deaths[cause] = (s.deaths[cause] || 0) + 1;
    if (s.count <= 0 && s.died < 0) {
      s.died = sim.t;
      // most common recent cause
      var best = 1, bv = -1;
      for (var k = 1; k < s.deaths.length; k++) if (s.deaths[k] > bv) { bv = s.deaths[k]; best = k; }
      var why = { 1: 'starvation', 2: 'old age without enough young', 3: 'predators', 4: 'poison', 5: 'rising seas', 6: 'lava', 7: 'the cold', 8: 'the heat', 9: 'thirst' }[best];
      Sp.note(sim, 'extinct', s.name + ' has died out' + (why ? ' (mostly ' + why + ')' : ''), sim.x[i], sim.y[i], s.id);
    }
  };
  Sp.onKill = function (sim, i, j) {
    var s = sim.species[sim.sp[i]];
    s.kills++;
    var pr = s.prey || (s.prey = {});
    pr[sim.sp[j]] = (pr[sim.sp[j]] || 0) + 1;
    if (!sim.flags.firstKill && sim.sp[j] !== sim.sp[i]) {
      sim.flags.firstKill = sim.t;
      var v = sim.species[sim.sp[j]];
      var young = sim.age[j] < sim.ph[j * NP + P.MATURE];
      Sp.note(sim, 'predator', 'First hunt between species: a ' + Sp.short(s) + ' brings down ' + (young ? 'a young ' : 'a ') + Sp.short(v), sim.x[j], sim.y[j], s.id);
    }
  };
  Sp.flag = function (sim, what, i) {
    var s = sim.species[sim.sp[i]];
    if (what === 'cannibal') {
      s.cannibal = (s.cannibal || 0) + 1;
      if (s.notes.cannibal || !s.tr || s.tr.DIET < 0.25 || s.cannibal < 60 || sim.t - s.born < 8000) return;
      s.notes.cannibal = sim.t;
      Sp.note(sim, 'predator', 'Hungry ' + Sp.short(s) + ' turn to eating their own kind', sim.x[i], sim.y[i], s.id);
    }
  };

  // ---------------------------------------------------------------- periodic work
  Sp.tick = function (sim) {
    var t = sim.t;
    if (t % 200 === 0) { Sp.stats(sim); Sp.sample(sim); }
    if (t % 400 === 100) Sp.cluster(sim);
    if (t % 1000 === 500) Sp.traitNotes(sim);
  };

  var TR = ['MASS', 'SPEED', 'SENSE', 'FUR', 'ARMOR', 'DIET', 'BROWSE', 'SWIM', 'ECON', 'HEAT', 'STORE', 'POISON', 'RESIST', 'CL', 'CA', 'CB', 'CREST', 'SOCIAL', 'NBROOD', 'MU', 'AGGR', 'FEAR', 'WARY', 'CHOOSY', 'VMAX', 'RANGE', 'AQUA'];
  Sp.TRAITS = TR;
  Sp.TS = 14;   // trait history: t, mass, diet, fur, speed, sense, armour, poison, chroma, swim, water economy, leaves, heat, store
  Sp.stats = function (sim) {
    var sps = sim.species, n = sps.length;
    var acc = [], cnt = new Int32Array(n), isl = [], xs = new Float64Array(n), ys = new Float64Array(n), alb = new Int32Array(n), pat = [];
    var gL = new Float64Array(n), gA = new Float64Array(n), gB = new Float64Array(n), gr = sim.world.ground;
    var tox = new Float64Array(n), wet = new Float64Array(n), dry = new Float64Array(n), polar = new Float64Array(n), lat = new Float64Array(n), juv = new Int32Array(n);
    for (var k = 0; k < n; k++) { acc.push(new Float64Array(TR.length)); isl.push({}); pat.push([0, 0, 0]); }
    var w = sim.world, ph = sim.ph, H = w.H;
    var sample = new Int32Array(n).fill(-1);
    for (var i = 0; i < sim.aHi; i++) {
      if (!sim.alive[i]) continue;
      var s = sim.sp[i], o = i * NP, a = acc[s];
      for (var q = 0; q < TR.length; q++) a[q] += ph[o + P[TR[q]]];
      cnt[s]++;
      xs[s] += sim.x[i]; ys[s] += sim.y[i];
      var cell = w.cellAt(sim.x[i], sim.y[i]);
      var isle = w.islandOf[cell];
      isl[s][isle] = (isl[s][isle] || 0) + 1;
      gL[s] += gr[cell * 3]; gA[s] += gr[cell * 3 + 1]; gB[s] += gr[cell * 3 + 2];
      pat[s][ph[o + P.PATTERN] | 0]++;
      if (ph[o + P.ALBINO]) alb[s]++;
      tox[s] += sim.peff(i);
      if (!w.land[cell]) wet[s]++;
      if (w.arid[cell] > 0.5) dry[s]++;
      var yl = sim.y[i] / H;
      lat[s] += yl;
      if (yl < 0.2) polar[s]++;
      if (sim.age[i] < ph[o + P.MATURE]) juv[s]++;
      if (sample[s] < 0 || sim.rng.next() < 0.05) sample[s] = i;
    }
    for (k = 0; k < n; k++) {
      var S = sps[k];
      S.count = cnt[k];
      if (!S.food || S.food.length < Sp.NF) S.food = (S.food || []).concat(NOFOOD.map(function () { return 0; })).slice(0, Sp.NF);
      // recent diet: share of energy from each kind of food, then let the record fade
      var ft = 0, f = S.food;
      for (q = 0; q < Sp.NF; q++) ft += f[q];
      if (ft > 0) S.fs = f.map(function (v) { return v / ft; });
      for (q = 0; q < Sp.NF; q++) f[q] *= 0.6;
      // where its water comes from: food or drinking
      var ws = S.wsrc || (S.wsrc = [0, 0]);
      if (ws[0] + ws[1] > 1e-6) S.wfood = ws[0] / (ws[0] + ws[1]);
      ws[0] *= 0.6; ws[1] *= 0.6;
      if (cnt[k] === 0) continue;
      var tr = S.tr || (S.tr = {});
      for (q = 0; q < TR.length; q++) tr[TR[q]] = acc[k][q] / cnt[k];
      tr.chroma = Math.sqrt(tr.CA * tr.CA + tr.CB * tr.CB);
      tr.pattern = pat[k][0] >= pat[k][1] && pat[k][0] >= pat[k][2] ? 0 : (pat[k][1] >= pat[k][2] ? 1 : 2);
      tr.albino = alb[k] / cnt[k];
      tr.TOX = tox[k] / cnt[k];
      tr.wet = wet[k] / cnt[k]; tr.dry = dry[k] / cnt[k]; tr.polar = polar[k] / cnt[k]; tr.lat = lat[k] / cnt[k];
      tr.juv = juv[k] / cnt[k];
      S.cx = xs[k] / cnt[k]; S.cy = ys[k] / cnt[k];
      S.bg = AR.Color.lab2rgb(gL[k] / cnt[k], gA[k] / cnt[k], gB[k] / cnt[k]).map(function (v) { return Math.round(v); });
      S.isles = isl[k];
      var bi = -1, bv = -1;
      for (var key in isl[k]) if (isl[k][key] > bv && key >= 0) { bv = isl[k][key]; bi = +key; }
      S.mainIsle = bi;
      // keep a sample genome (for portraits and as a reserve)
      var si = sample[k];
      if (si >= 0) {
        S.sample = Array.prototype.slice.call(sim.g, si * GL, si * GL + GL);
        S.sampleSex = sim.sex[si];
      }
    }
  };

  // what a species mostly lives on, from its recent diet
  Sp.mainFood = function (S) {
    if (!S.fs) return -1;
    var best = -1, bv = 0;
    for (var q = 0; q < S.fs.length; q++) if (S.fs[q] > bv) { bv = S.fs[q]; best = q; }
    return best;
  };
  // a short description of how a species lives, for chips and the tree
  Sp.niche = function (S) {
    var t = S.tr;
    if (!t) return 'Plant-eater';
    var fs = S.fs || NOFOOD;
    var game = fs[5] + fs[8] + fs[9], meat = fs[4] + game;
    if (t.DIET >= 0.5 || meat > 0.5) {
      if (fs[9] > 0.3 && fs[9] >= fs[5] && fs[9] >= fs[8]) return 'Fish-eater';
      if (fs[8] > 0.3 && fs[8] >= fs[5]) return 'Small-prey hunter';
      if (S.kills > 20 && game > 0.3) return 'Predator';
      return fs[4] > 0.4 ? 'Scavenger' : 'Meat-eater';
    }
    if (t.DIET >= 0.3 || meat > 0.2) return 'Omnivore';
    if (fs[3] > 0.45) return 'Plankton-feeder';
    if (fs[2] > 0.45) return 'Kelp-grazer';
    if (fs[6] > 0.45) return 'Seed-eater';
    if (fs[7] > 0.45) return 'Fruit-eater';
    if (fs[1] > 0.6) return 'Browser';
    if (fs[0] > 0.6) return 'Grazer';
    return 'Plant-eater';
  };

  Sp.sample = function (sim) {
    var w = sim.world, sps = sim.species;
    var plantTot = 0, seaTot = 0, act = w.active, na = w.nActive;
    for (var j = 0; j < na; j++) { var c = act[j]; if (w.land[c]) plantTot += w.grass[c] + w.browse[c]; else seaTot += w.kelp[c] + w.plank[c]; }
    var spc = [];
    var tr = { diet: 0, mass: 0, speed: 0, sense: 0, poison: 0, armor: 0, fur: 0, swim: 0, econ: 0, heat: 0, store: 0 }, n = 0;
    for (var k = 0; k < sps.length; k++) {
      var S = sps[k];
      if (S.count > 0) {
        spc.push(S.id, S.count);
        S.hist.push(sim.t, S.count);
        if (S.hist.length > 1600) {
          var h2 = [];
          for (var q = 0; q < S.hist.length; q += 4) h2.push(S.hist[q], S.hist[q + 1]);
          S.hist = h2;
        }
        var t = S.tr;
        // trait history for the body-plan chart
        var th = S.thist || (S.thist = []);
        th.push(sim.t, t.MASS, t.DIET, t.FUR, t.SPEED, t.SENSE, t.ARMOR, t.TOX, t.chroma, t.SWIM, t.ECON, t.BROWSE, t.HEAT, t.STORE);
        var TS = Sp.TS;
        if (th.length > TS * 800) {
          var t2 = [];
          for (var z2 = 0; z2 < th.length; z2 += TS * 2) for (var u2 = 0; u2 < TS; u2++) t2.push(th[z2 + u2]);
          S.thist = t2;
        }
        tr.diet += t.DIET * S.count; tr.mass += t.MASS * S.count; tr.speed += t.SPEED * S.count; tr.sense += t.SENSE * S.count;
        tr.poison += t.TOX * S.count; tr.armor += t.ARMOR * S.count; tr.fur += t.FUR * S.count; tr.swim += t.SWIM * S.count;
        tr.econ += t.ECON * S.count; tr.heat += t.HEAT * S.count; tr.store += t.STORE * S.count;
        n += S.count;
      } else if (S.died >= 0 && S.hist.length && S.hist[S.hist.length - 1] !== 0) {
        S.hist.push(sim.t, 0);
      }
    }
    if (n) for (var key in tr) tr[key] /= n;
    sim.hist.push({ t: sim.t, pop: sim.count, gi: w.clim.gi, sea: w.clim.sea, A: w.clim.A, toff: w.tempOffset(), plants: plantTot, seaFood: seaTot, sp: spc, tr: tr, carc: sim.cCount });
    if (sim.hist.length > 3000) {
      var keep = [];
      for (var z = 0; z < sim.hist.length; z++) if (z % 2 === 0 || z > sim.hist.length - 500) keep.push(sim.hist[z]);
      sim.hist = keep;
    }
  };

  // ---------------------------------------------------------------- clustering: split a species when it falls into two groups that can no longer breed together
  var vecPool = null;
  Sp.cluster = function (sim) {
    var NL = G.N;
    G.setCW();
    if (!vecPool) vecPool = new Float32Array(260 * NL);
    var sps = sim.species;
    var nsp = sps.length;
    for (var k = 0; k < nsp; k++) {
      var S = sps[k];
      if (S.count < 30 || sim.t - S.born < 2000) continue;
      // members
      var mem = [];
      for (var i = 0; i < sim.aHi; i++) if (sim.alive[i] && sim.sp[i] === S.id) mem.push(i);
      if (mem.length < 30) continue;
      var smp = mem;
      if (mem.length > 240) {
        smp = [];
        for (var q = 0; q < 240; q++) smp.push(mem[sim.rng.int(mem.length)]);
      }
      var n = smp.length;
      for (q = 0; q < n; q++) G.compatVec(sim.g, smp[q] * GL, vecPool.subarray(q * NL, q * NL + NL));
      var res = twoMeans(vecPool, n, NL, sim.rng);
      if (!res) continue;
      var fert = AR.Sim.fertility(res.dc);
      var minGroup = Math.max(12, AR.CFG.splitMin * n);
      if (sim.onCluster) sim.onCluster(S, res, fert);
      var ok = fert < 0.5 && res.n1 >= minGroup && res.n2 >= minGroup && res.dc > 1.5 * res.dw;
      if (ok && S.pendingSplit && sim.t - S.pendingSplit <= 900) { S.pendingSplit = 0; Sp.split(sim, S, mem, res); }
      else S.pendingSplit = ok ? sim.t : 0;
    }
  };

  function vdist(a, ao, b, bo, NL) {
    var s = 0, CW = G.CW, L = G.LOCI;
    for (var i = 0; i < NL; i++) {
      var w = CW[i];
      if (!w) continue;
      var d = a[ao + i] - b[bo + i];
      if (L[i][5] === 'c') { d = Math.abs(d) % 1; if (d > 0.5) d = 1 - d; }
      s += w * w * d * d;
    }
    return Math.sqrt(s);
  }
  Sp.vdist = vdist;

  function centroid(V, idx, NL, out) {
    var L = G.LOCI;
    for (var l = 0; l < NL; l++) {
      if (L[l][5] === 'c') {
        var cs = 0, sn = 0;
        for (var q = 0; q < idx.length; q++) { var a = V[idx[q] * NL + l] * 6.2832; cs += Math.cos(a); sn += Math.sin(a); }
        out[l] = M.wrap01(Math.atan2(sn, cs) / 6.2832);
      } else {
        var s = 0;
        for (q = 0; q < idx.length; q++) s += V[idx[q] * NL + l];
        out[l] = idx.length ? s / idx.length : 0;
      }
    }
  }

  function twoMeans(V, n, NL, rng) {
    var a = rng.int(n), b = a, bd = -1;
    for (var q = 0; q < n; q++) { var d = vdist(V, a * NL, V, q * NL, NL); if (d > bd) { bd = d; b = q; } }
    var c = b; bd = -1;
    for (q = 0; q < n; q++) { d = vdist(V, b * NL, V, q * NL, NL); if (d > bd) { bd = d; c = q; } }
    var c1 = new Float32Array(NL), c2 = new Float32Array(NL);
    c1.set(V.subarray(b * NL, b * NL + NL)); c2.set(V.subarray(c * NL, c * NL + NL));
    var g1 = [], g2 = [];
    for (var it = 0; it < 6; it++) {
      g1 = []; g2 = [];
      for (q = 0; q < n; q++) {
        var d1 = vdist(V, q * NL, c1, 0, NL), d2 = vdist(V, q * NL, c2, 0, NL);
        if (d1 <= d2) g1.push(q); else g2.push(q);
      }
      if (!g1.length || !g2.length) return null;
      centroid(V, g1, NL, c1); centroid(V, g2, NL, c2);
    }
    var dw = 0;
    for (q = 0; q < g1.length; q++) dw += vdist(V, g1[q] * NL, c1, 0, NL);
    for (q = 0; q < g2.length; q++) dw += vdist(V, g2[q] * NL, c2, 0, NL);
    dw /= n;
    return { c1: c1, c2: c2, n1: g1.length, n2: g2.length, dc: vdist(c1, 0, c2, 0, NL), dw: dw };
  }

  Sp.split = function (sim, S, mem, res) {
    var NL = G.N, v = new Float32Array(NL);
    var A = [], B = [];
    for (var q = 0; q < mem.length; q++) {
      var i = mem[q];
      G.compatVec(sim.g, i * GL, v);
      if (vdist(v, 0, res.c1, 0, NL) <= vdist(v, 0, res.c2, 0, NL)) A.push(i); else B.push(i);
    }
    if (A.length < 6 || B.length < 6) return;
    // the larger group keeps the parent's identity
    var newG = A.length >= B.length ? B : A;
    var oldG = newG === A ? B : A;
    var tNew = groupTraits(sim, newG), tOld = groupTraits(sim, oldG);
    var genus = S.genus;
    var dietJump = Math.abs(tNew.DIET - tOld.DIET) > 0.32 || (tNew.DIET > 0.55) !== (tOld.DIET > 0.55);
    var sizeJump = Math.abs(Math.log(tNew.MASS / tOld.MASS)) > Math.log(3.2);
    var swimJump = Math.abs(tNew.SWIM - tOld.SWIM) > 0.3 || (tNew.SWIM > 0.55) !== (tOld.SWIM > 0.55);
    if (dietJump || sizeJump || swimJump) genus = newGenus(sim);
    var ep = Sp.epithet(sim, genus, tNew, tOld, newG);
    var ns = Sp.create(sim, S.id, genus, ep);
    for (var nk in S.notes) ns.notes[nk] = S.notes[nk];
    for (q = 0; q < newG.length; q++) { sim.sp[newG[q]] = ns.id; if (sim.dadSp[newG[q]] === S.id) sim.dadSp[newG[q]] = ns.id; }
    ns.count = newG.length; ns.peak = ns.count;
    // the daughter inherits the parent's recent diet record as a starting point
    if (S.fs) ns.food = S.fs.map(function (x) { return x * 0.01; });
    S.count = oldG.length;
    var isle = sim.world.isleName(tNew.isle);
    Sp.note(sim, 'species', 'New species: ' + ns.name + ' splits from ' + Sp.short(S) + (tNew.isle >= 0 ? ' on ' + isle : ''), tNew.x, tNew.y, ns.id);
    Sp.stats(sim);
  };

  function groupTraits(sim, idx) {
    var out = {}, ph = sim.ph, w = sim.world;
    TR.forEach(function (k) { out[k] = 0; });
    var isl = {}, x = 0, y = 0, temp = 0, biome = {}, pat = [0, 0, 0], alb = 0, wet = 0, tox = 0, fk = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (var q = 0; q < idx.length; q++) {
      var i = idx[q], o = i * NP;
      for (var k = 0; k < TR.length; k++) out[TR[k]] += ph[o + P[TR[k]]];
      x += sim.x[i]; y += sim.y[i];
      var c = w.cellAt(sim.x[i], sim.y[i]);
      isl[w.islandOf[c]] = (isl[w.islandOf[c]] || 0) + 1;
      biome[w.biome[c]] = (biome[w.biome[c]] || 0) + 1;
      temp += w.tmean[c];
      if (!w.land[c]) wet++;
      pat[ph[o + P.PATTERN] | 0]++;
      alb += ph[o + P.ALBINO];
      tox += sim.peff(i);
      fk[sim.fk[i]]++;
    }
    var n = idx.length;
    for (k = 0; k < TR.length; k++) out[TR[k]] /= n;
    out.x = x / n; out.y = y / n; out.temp = temp / n; out.wet = wet / n; out.TOX = tox / n;
    out.fk = fk.map(function (v) { return v / n; });
    var bi = -1, bv = 0;
    for (var key in isl) if (isl[key] > bv) { bv = isl[key]; bi = +key; }
    out.isle = bi; out.isleShare = bv / n;
    var bb = 0; bv = 0;
    for (key in biome) if (biome[key] > bv) { bv = biome[key]; bb = +key; }
    out.biome = bb;
    out.pattern = pat[0] >= pat[1] && pat[0] >= pat[2] ? 0 : (pat[1] >= pat[2] ? 1 : 2);
    out.albino = alb / n;
    out.chroma = Math.sqrt(out.CA * out.CA + out.CB * out.CB);
    return out;
  }
  Sp.groupTraits = groupTraits;

  function colourWord(L, a, b) {
    var ch = Math.sqrt(a * a + b * b);
    if (L > 0.86 && ch < 0.05) return ['albus', 'niveus'];
    if (L < 0.32) return ['niger', 'ater'];
    if (ch < 0.06) return L > 0.62 ? ['pallidus', 'griseus'] : ['fuscus', 'cinereus'];
    var h = (Math.atan2(b, a) / (Math.PI * 2) + 1) % 1;
    if (h < 0.06 || h > 0.93) return ['ruber', 'roseus'];
    if (h < 0.12) return ['aurantius', 'rufus'];
    if (h < 0.22) return ['flavus', 'aureus'];
    if (h < 0.42) return ['viridis', 'olivaceus'];
    if (h < 0.62) return ['caeruleus', 'glaucus'];
    if (h < 0.8) return ['violaceus', 'purpureus'];
    return ['ruber', 'roseus'];
  }

  Sp.epithet = function (sim, genus, tn, to, idx) {
    var cands = [];
    function add(words, score) { cands.push({ w: words, s: score }); }
    var lm = Math.log(tn.MASS / to.MASS);
    if (tn.DIET > 0.55 && to.DIET <= 0.55) add(tn.fk[9] > 0.3 ? ['piscator', 'piscivorus'] : (tn.fk[8] > 0.3 ? ['venator', 'raptor'] : ['ferox', 'rapax', 'carnivorus']), 6);
    else if (tn.DIET > 0.28 && to.DIET <= 0.28) add(['omnivorus', 'vorax'], 5);
    else if (tn.DIET < to.DIET - 0.25) add(['herbivorus', 'mitis'], 4);
    if (tn.TOX > 0.33 && to.TOX < 0.33) add(['venenatus', 'toxicus', 'virosus'], 6);
    var dSw = tn.SWIM - to.SWIM;
    if (dSw > 0.18) add(tn.SWIM > 0.6 ? ['marinus', 'pelagicus', 'thalassius'] : ['natans', 'aquaticus', 'palustris'], 3 + dSw * 8);
    if (dSw < -0.18) add(['terrestris', 'pedestris'], 2 - dSw * 6);
    var dX = tn.ECON - to.ECON, dH = tn.HEAT - to.HEAT, dW = tn.STORE - to.STORE;
    if (dX > 0.18) add(['deserti', 'aridus', 'sitiens'], 3 + dX * 7);
    if (dH > 0.18) add(['aestivus', 'torridus', 'solaris'], 2.5 + dH * 6);
    if (dW > 0.2) add(['gibbosus', 'camelinus'], 2.5 + dW * 6);
    var dBr = tn.BROWSE - to.BROWSE;
    // (grass or leaves only matters to a plant-eater)
    if (dBr > 0.2 && tn.DIET < 0.45) add(['frondivorus', 'folivorus', 'arborum'], 2.5 + dBr * 6);
    if (dBr < -0.2 && tn.DIET < 0.45) add(['graminivorus', 'pascuus', 'pratorum'], 2.5 - dBr * 6);
    // a meat-eater that has changed what it lives on
    if (tn.DIET >= 0.45 && to.DIET >= 0.45 && tn.fk[9] > 0.4 && to.fk[9] < 0.25) add(['piscivorus', 'piscator'], 6);
    if (tn.fk[6] > 0.4 && to.fk[6] < 0.25) add(['granivorus', 'seminivorus'], 4);
    if (tn.fk[7] > 0.4 && to.fk[7] < 0.25) add(['frugivorus', 'pomivorus'], 4);
    if (tn.fk[3] > 0.4 && to.fk[3] < 0.25) add(['planctivorus', 'colator'], 4);
    if (tn.fk[2] > 0.4 && to.SWIM < 0.4) add(['algivorus', 'phycophagus'], 4);
    if (lm > 0.45) add(lm > 1.1 ? ['giganteus', 'titan'] : ['magnus', 'major'], 2.5 + lm * 2);
    if (lm < -0.45) add(lm < -1.1 ? ['pumilus', 'nanus'] : ['minor', 'parvus'], 2.5 - lm * 2);
    var dF = tn.FUR - to.FUR;
    if (dF > 0.18) add(tn.SWIM > 0.5 ? ['adiposus', 'pinguis'] : ['hirsutus', 'lanatus'], 2 + dF * 6);
    if (dF < -0.18) add(['nudus', 'glaber'], 2 - dF * 6);
    var dS = tn.SPEED - to.SPEED;
    if (dS > 0.15) add(['velox', 'cursor'], 2 + dS * 7);
    if (dS < -0.15) add(['tardus', 'lentus'], 2 - dS * 7);
    var dE = tn.SENSE - to.SENSE;
    if (dE > 0.15) add(['oculatus', 'argus', 'vigil'], 2 + dE * 6);
    var dA = tn.ARMOR - to.ARMOR;
    if (dA > 0.15) add(['armatus', 'loricatus'], 2 + dA * 7);
    var dC = Math.sqrt(Math.pow(tn.CL - to.CL, 2) + Math.pow(tn.CA - to.CA, 2) + Math.pow(tn.CB - to.CB, 2));
    if (dC > 0.06) add(colourWord(tn.CL, tn.CA, tn.CB), 1.5 + dC * 20);
    if (tn.pattern !== to.pattern) add(tn.pattern === 1 ? ['striatus', 'virgatus'] : (tn.pattern === 2 ? ['maculatus', 'guttatus'] : ['simplex', 'concolor']), 2.5);
    if (tn.albino > 0.5) add(['albinus', 'candidus'], 4);
    if (tn.SOCIAL - to.SOCIAL > 0.2) add(['gregarius', 'socius'], 2);
    if (tn.CREST - to.CREST > 0.2) add(['cristatus', 'comatus'], 2);
    // habitat
    var w = sim.world, lat = tn.y / w.H;
    if (tn.isle >= 0 && tn.isleShare > 0.7) {
      var nm = w.isles[tn.isle].name.toLowerCase().replace(/[aeiouy]+$/, '');
      add([nm + 'ensis', nm + 'icus'], 2.2);
    }
    if (lat < 0.2) add(['polaris', 'borealis', 'arcticus'], 2.2);
    else if (lat < 0.32) add(['borealis', 'septentrionalis'], 1.6);
    if (lat > 0.8) add(['australis', 'tropicus', 'aequatorialis'], 1.8);
    var bName = { 1: ['glacialis', 'nivalis'], 2: ['montanus', 'alpinus'], 3: ['tundrae', 'glacialis'], 4: ['deserti', 'arenarius'], 5: ['silvestris', 'pluvialis'], 6: ['taigae', 'boreus'], 7: ['silvaticus', 'nemoralis'], 8: ['savannae', 'campestris'], 9: ['pratensis', 'campestris'], 10: ['xericus', 'dumetorum'] }[tn.biome];
    if (bName) add(bName, 1.6);
    if (tn.wet > 0.5) add(['marinus', 'litoralis'], 2);
    add(['novus', 'alter', 'secundus', 'dispar', 'insularis'], 0.5);
    cands.sort(function (a, b) { return b.s - a.s; });
    var taken = {};
    sim.species.forEach(function (s) { taken[s.name] = 1; });
    for (var q = 0; q < cands.length; q++) {
      for (var k = 0; k < cands[q].w.length; k++) {
        var e = cands[q].w[k];
        if (!taken[genus + ' ' + e]) return e;
      }
    }
    return 'sp' + sim.species.length;
  };

  // ---------------------------------------------------------------- notable adaptations
  Sp.traitNotes = function (sim) {
    var sps = sim.species;
    for (var k = 0; k < sps.length; k++) {
      var S = sps[k];
      if (S.count < 12 || !S.tr) continue;
      var t = S.tr, n = S.notes, nm = Sp.short(S), fs = S.fs || NOFOOD;
      if (t.DIET > 0.3 && t.DIET <= 0.56 && fs[4] + fs[5] + fs[8] + fs[9] > 0.2 && !n.meat) {
        n.meat = sim.t;
        Sp.note(sim, 'predator', nm + ' have become omnivores, eating meat as well as plants', S.cx, S.cy, S.id);
      }
      if (fs[5] + fs[8] + fs[9] > 0.3 && S.kills > 20 && !n.hunter) {
        n.hunter = sim.t;
        Sp.note(sim, 'predator', nm + ' have become true hunters: most of their food is now prey they kill', S.cx, S.cy, S.id);
      }
      if (fs[4] > 0.45 && !n.scav) {
        n.scav = sim.t;
        Sp.note(sim, 'predator', nm + ' live mainly by scavenging carcasses', S.cx, S.cy, S.id);
      }
      if (t.SWIM > 0.3 && t.wet > 0.15 && !n.water) {
        n.water = sim.t;
        Sp.note(sim, 'misc', nm + ' have taken to the water, feeding in the shallows', S.cx, S.cy, S.id);
      }
      if (t.SWIM > 0.62 && t.wet > 0.5 && !n.sea) {
        n.sea = sim.t;
        Sp.note(sim, 'misc', nm + ' now live mostly at sea', S.cx, S.cy, S.id);
      }
      if (fs[8] > 0.3 && !n.small) {
        n.small = sim.t;
        Sp.note(sim, 'predator', nm + ' have become hunters of small animals', S.cx, S.cy, S.id);
      }
      if (fs[9] > 0.3 && !n.fish) {
        n.fish = sim.t;
        Sp.note(sim, 'predator', nm + ' have become fish-eaters, hunting animals that live in the water', S.cx, S.cy, S.id);
      }
      if (fs[6] > 0.45 && !n.seeds) {
        n.seeds = sim.t;
        Sp.note(sim, 'misc', nm + ' have become seed-eaters', S.cx, S.cy, S.id);
      }
      if (fs[7] > 0.45 && !n.fruit) {
        n.fruit = sim.t;
        Sp.note(sim, 'misc', nm + ' have become fruit-eaters', S.cx, S.cy, S.id);
      }
      if (fs[3] > 0.45 && !n.plank) {
        n.plank = sim.t;
        Sp.note(sim, 'misc', nm + ' strain plankton from the open sea', S.cx, S.cy, S.id);
      }
      if (t.AQUA > 0.5 && !n.fins) {
        n.fins = sim.t;
        Sp.note(sim, 'misc', nm + ' have fins instead of legs: ashore they can only flop a short way up the beach', S.cx, S.cy, S.id);
      }
      if (fs[2] > 0.4 && !n.kelp) {
        n.kelp = sim.t;
        Sp.note(sim, 'misc', nm + ' graze the kelp beds', S.cx, S.cy, S.id);
      }
      if ((t.ECON > 0.45 || t.HEAT > 0.5) && t.dry > 0.3 && !n.desert) {
        n.desert = sim.t;
        Sp.note(sim, 'misc', nm + ' have adapted to life in the desert', S.cx, S.cy, S.id);
      }
      if (S.wfood > 0.9 && t.dry > 0.3 && S.count > 15 && !n.nodrink) {
        n.nodrink = sim.t;
        Sp.note(sim, 'misc', nm + ' hardly ever drink: in the desert their food gives them nearly all the water they need', S.cx, S.cy, S.id);
      }
      if (t.STORE > 0.45 && !n.store) {
        n.store = sim.t;
        Sp.note(sim, 'misc', nm + ' store water in their bodies and can go a long time between drinks', S.cx, S.cy, S.id);
      }
      if (t.polar > 0.5 && S.count > 20 && !n.polar) {
        n.polar = sim.t;
        Sp.note(sim, 'misc', nm + ' have settled the frozen north', S.cx, S.cy, S.id);
      }
      if (fs[1] > 0.7 && t.BROWSE > 0.65 && !n.browser) {
        n.browser = sim.t;
        Sp.note(sim, 'misc', nm + ' have become browsers, living on leaves', S.cx, S.cy, S.id);
      }
      if (fs[0] > 0.7 && t.BROWSE < 0.3 && !n.grazer) {
        n.grazer = sim.t;
        Sp.note(sim, 'misc', nm + ' have become grazers, living on grass', S.cx, S.cy, S.id);
      }
      if (t.TOX > 0.33 && !n.poison) {
        n.poison = sim.t;
        var fromDiet = t.TOX - t.POISON > 0.15;
        Sp.note(sim, 'poison', fromDiet ? nm + ' feed on toxic plants and have become poisonous themselves' : nm + ' have become poisonous to eat', S.cx, S.cy, S.id);
      }
      if (t.TOX > 0.33 && t.chroma > 0.13 && !n.warning) {
        n.warning = sim.t;
        Sp.note(sim, 'poison', nm + ' now wear bright warning colours', S.cx, S.cy, S.id);
      }
      if (t.TOX < 0.12 && t.chroma > 0.12 && !n.mimic) {
        // close to a poisonous, brightly coloured species?
        for (var q = 0; q < sps.length; q++) {
          var O = sps[q];
          if (O === S || O.count < 10 || !O.tr || O.tr.TOX < 0.33 || O.tr.chroma < 0.12) continue;
          var dE = Math.sqrt(Math.pow(t.CL - O.tr.CL, 2) + Math.pow(t.CA - O.tr.CA, 2) + Math.pow(t.CB - O.tr.CB, 2)) * 100;
          if (dE < 9) {
            n.mimic = sim.t;
            Sp.note(sim, 'poison', nm + ' mimic the warning colours of poisonous ' + Sp.short(O), S.cx, S.cy, S.id);
            break;
          }
        }
      }
      var root = sps[0].tr0 || (sps[0].tr0 = { MASS: 1 });
      if (t.MASS > 3.2 * root.MASS && !n.giant) { n.giant = sim.t; Sp.note(sim, 'misc', nm + ' have evolved into giants', S.cx, S.cy, S.id); }
      if (t.MASS < 0.38 * root.MASS && !n.dwarf) { n.dwarf = sim.t; Sp.note(sim, 'misc', nm + ' have become dwarfs', S.cx, S.cy, S.id); }
      if (t.ARMOR > 0.45 && !n.armour) { n.armour = sim.t; Sp.note(sim, 'misc', nm + ' have grown heavy armour', S.cx, S.cy, S.id); }
      if (t.SPEED > 0.75 && !n.fast) { n.fast = sim.t; Sp.note(sim, 'misc', nm + ' have become fast runners', S.cx, S.cy, S.id); }
      if (t.SENSE > 0.62 && !n.keen) { n.keen = sim.t; Sp.note(sim, 'misc', nm + ' have evolved keen senses', S.cx, S.cy, S.id); }
    }
  };
})(AR);


/* ---- sim/events ---- */

/* Archipelago — world events: land bridges, ice ages, colonisation, storms, volcanoes, rescue. */
(function (AR) {
  'use strict';
  var M = AR.M, G = AR.G, P = AR.G.P;
  var NP = G.NP, GL = G.LEN;
  var Ev = AR.Events = {};

  Ev.tick = function (sim) {
    var t = sim.t, w = sim.world, area = w.k * w.k;
    if (t % 250 === 125) Ev.bridges(sim);
    if (t % 100 === 0) Ev.climate(sim);
    if (sim.world.clim.bloomOn) Ev.bloom(sim);
    if (t % 1000 === 250) Ev.colonise(sim);
    // bigger worlds have more coasts for storms to strike and more sea floor for volcanoes
    if (t % 2000 === 1000 && sim.rng.chance(Math.min(0.9, 0.36 * Math.sqrt(area)))) Ev.storm(sim);
    if (t % 10000 === 7000 && sim.rng.chance(Math.min(0.95, w.v.volcano * area))) Ev.volcano(sim);
    if (sim.count === 0) Ev.rescue(sim);
    // (checked at an interval that does not divide any year length, so every season comes round)
    if (t % 37 === 7 && sim.ov.first && (sim.flags.arrivals || 0) < 3) Ev.arrival(sim);
  };

  // the second wave: once the plant-eaters are established, a few small insect-eaters drift ashore in spring.
  // Hunters can evolve from them (from plant-eaters alone they are rare). If they die out and no other
  // meat-eaters have evolved, more may come later (at most three landings in all).
  Ev.arrival = function (sim) {
    var w = sim.world, rng = sim.rng, Y = AR.CFG.YEAR, f = sim.flags, n0 = f.arrivals || 0;
    if (n0 === 0) {
      if (sim.t < 60 * Y || (sim.count < 400 * Math.sqrt(w.k) && sim.t < 160 * Y)) return;
    } else {
      if (sim.t - f.lastArrival < 100 * Y) return;
      for (var q = 0; q < sim.species.length; q++) { var Q = sim.species[q]; if (Q.count > 0 && Q.tr && Q.tr.DIET > 0.45) return; }
    }
    var ph = w.seasonPhase(sim.t);
    if (ph < 0.2 || ph > 0.4) return;
    // land where insects are plentiful, on an island with an established population
    var cnt = {};
    for (var i = 0; i < sim.aHi; i++) if (sim.alive[i]) { var id = w.islandOf[w.cellAt(sim.x[i], sim.y[i])]; if (id >= 0) cnt[id] = (cnt[id] || 0) + 1; }
    var best = -1, bv = -1;
    for (var tries = 0; tries < 300; tries++) {
      var r = rng.int(sim.aHi);
      if (!sim.alive[r]) continue;
      var c = w.cellAt(sim.x[r], sim.y[r]);
      var isl = w.islandOf[c];
      if (!w.land[c] || isl < 0 || (cnt[isl] || 0) < 25) continue;
      var v = w.seed[c] * (1 - w.arid[c]) * (0.2 + M.smooth(2, 16, w.tmean[c]));   // warm places swarming with insects
      if (!(w.shoreN[c] >= 0 && w.shoreD[c] <= 4)) v *= 0.5;   // castaways wash up near a beach
      if (v > bv) { bv = v; best = r; }
    }
    if (best < 0) return;
    var home = [sim.x[best], sim.y[best]], hc = w.cellAt(home[0], home[1]), isleId = w.islandOf[hc];
    var I = w.isles[isleId];
    var ov = sim.ov, S0 = sim.species[0];
    var t2 = {
      SIZE: -0.4, SPEED: 0.32, SENSE: 0.6, FUR: AR.Sim.furFor(w.tmean[hc]), ARMOR: 0.04, DIET: 0.75, BROWSE: 0.5, SWIM: 0.06,
      ECON: M.clamp(w.arid[hc] * 0.8, 0.06, 0.6), HEAT: M.clamp(w.arid[hc] * 0.6, 0.06, 0.5), STORE: 0.04,
      POISON: 0.0, RESIST: 0.06, COATL: 0.42, COATA: 0.05, COATB: 0.1, DISP: S0 && S0.sample ? M.wrap01(G.locusValue(S0.sample, 0, G.DISP) + 0.35 + rng.next() * 0.3) : rng.next(), CHOOSY: ov.choosy, CREST: 0.25, BROOD: 0.3,
      AGGR: 0.3, FEAR: 0.5, SOCIAL: 0.15, WARY: 0.3, MUT: ov.mut, pattern: 1,
      sd: { DIET: 0.04, AGGR: 0.08, SIZE: 0.2, BROWSE: 0.08, SWIM: 0.07 }
    };
    t2.PREF = t2.DISP;
    var S = AR.Species.create(sim, -1, AR.Species.newGenus(sim), 'entomophagus');
    var n = Math.round(20 * Math.sqrt(w.k)), placed = 0;
    for (tries = 0; tries < 400 && placed < n; tries++) {
      var p = sim.spotOn(isleId, home);
      if (!p) continue;
      var j = sim.spawn(p[0], p[1], placed % 2, S.id, 0, 0, 0);
      if (j < 0) break;
      G.founder(rng, t2, sim.g, j * GL, 0.035);
      sim.g[j * GL + G.PREF * 2] = sim.g[j * GL + G.DISP * 2];
      sim.g[j * GL + G.PREF * 2 + 1] = sim.g[j * GL + G.DISP * 2 + 1];
      sim.finishSpawn(j, 0.8);
      sim.age[j] = rng.range(1.0, 1.4) * sim.ph[j * NP + P.MATURE];   // young adults
      sim.refresh(j); sim.E[j] = 0.8 * sim.emax[j];
      placed++;
    }
    f.arrivals = n0 + 1; f.lastArrival = sim.t; f.second = f.second || sim.t;
    S.count = placed; S.peak = placed;
    S.notes.bugs = sim.t;   // they arrive as insect-eaters: no need to announce it again
    AR.Species.stats(sim);
    if (S.sample && !sim.ancestor2) sim.ancestor2 = { g: S.sample.slice(), sex: S.sampleSex, bg: S.bg, name: S.name, t: sim.t };
    AR.Species.note(sim, 'species', n0 === 0 ? 'Storm wreckage brings ' + placed + ' small insect-eaters, ' + S.name + ', to ' + I.name + ': the islands\' first meat-eaters' :
      'Storm wreckage brings ' + placed + ' more small insect-eaters, ' + S.name + ', to ' + I.name, home[0], home[1], S.id);
  };

  function dirWord(dx, dy) {
    var a = Math.atan2(dy, dx) / Math.PI * 180;
    if (a > -22.5 && a <= 22.5) return 'east';
    if (a > 22.5 && a <= 67.5) return 'south-east';
    if (a > 67.5 && a <= 112.5) return 'south';
    if (a > 112.5 && a <= 157.5) return 'south-west';
    if (a > 157.5 || a <= -157.5) return 'west';
    if (a > -157.5 && a <= -112.5) return 'north-west';
    if (a > -112.5 && a <= -67.5) return 'north';
    return 'north-east';
  }
  Ev.dirWord = dirWord;

  // ---- which named islands are joined by land right now
  Ev.components = function (sim) {
    var w = sim.world, N = w.N, W = w.W, H = w.H, land = w.land;
    var comp = sim._comp || (sim._comp = new Int32Array(N));
    var stack = sim._stack || (sim._stack = new Int32Array(N));
    comp.fill(-1);
    var nc = 0;
    for (var i = 0; i < N; i++) {
      if (!land[i] || comp[i] >= 0) continue;
      var sp = 0; stack[sp++] = i; comp[i] = nc;
      while (sp) {
        var c = stack[--sp], x = c % W, y = (c / W) | 0;
        if (x > 0 && land[c - 1] && comp[c - 1] < 0) { comp[c - 1] = nc; stack[sp++] = c - 1; }
        if (x < W - 1 && land[c + 1] && comp[c + 1] < 0) { comp[c + 1] = nc; stack[sp++] = c + 1; }
        if (y > 0 && land[c - W] && comp[c - W] < 0) { comp[c - W] = nc; stack[sp++] = c - W; }
        if (y < H - 1 && land[c + W] && comp[c + W] < 0) { comp[c + W] = nc; stack[sp++] = c + W; }
      }
      nc++;
    }
    return comp;
  };

  // land bridges: compare which named islands share a landmass now vs. before (debounced)
  Ev.bridges = function (sim) {
    var w = sim.world, comp = Ev.components(sim), isles = w.isles;
    var label = isles.map(function (I) { return comp[I.core] >= 0 ? comp[I.core] : -1 - I.id; });
    var prev = sim.bridgeLabel;
    if (!prev || prev.length !== label.length) { sim.bridgeLabel = label; sim.bridgePend = null; return; }
    var same = true;
    for (var k = 0; k < label.length; k++) {
      for (var q = k + 1; q < label.length; q++) {
        if ((label[k] === label[q]) !== (prev[k] === prev[q])) { same = false; break; }
      }
      if (!same) break;
    }
    if (same) { sim.bridgePend = null; return; }
    // require the new arrangement to persist for one more check
    if (!sim.bridgePend || !samePartition(sim.bridgePend, label)) { sim.bridgePend = label; return; }
    sim.bridgePend = null;
    sim.bridgeLabel = label;
    var groupsNow = groupsOf(label), groupsPrev = groupsOf(prev);
    // merges: a current group that contains islands from several previous groups
    groupsNow.forEach(function (g) {
      var parts = {};
      g.forEach(function (id) { var key = prev[id]; (parts[key] = parts[key] || []).push(id); });
      var keys = Object.keys(parts);
      if (keys.length < 2) return;
      var names = keys.map(function (k2) { return listNames(parts[k2], isles); });
      var c = centre(g, isles);
      AR.Species.note(sim, 'bridge', 'Falling seas open a land bridge joining ' + joinAnd(names), c[0], c[1], -1);
    });
    // splits: a previous group whose islands are now in several groups
    groupsPrev.forEach(function (g) {
      var parts = {};
      g.forEach(function (id) { var key = label[id]; (parts[key] = parts[key] || []).push(id); });
      var keys = Object.keys(parts);
      if (keys.length < 2) return;
      var names = keys.map(function (k2) { return listNames(parts[k2], isles); });
      var c = centre(g, isles);
      AR.Species.note(sim, 'bridge', 'Rising seas separate ' + joinAnd(names, ' from '), c[0], c[1], -1);
    });
  };
  function samePartition(a, b) {
    if (a.length !== b.length) return false;
    for (var k = 0; k < a.length; k++) for (var q = k + 1; q < a.length; q++) if ((a[k] === a[q]) !== (b[k] === b[q])) return false;
    return true;
  }
  function groupsOf(label) {
    var m = {};
    label.forEach(function (l, id) { (m[l] = m[l] || []).push(id); });
    return Object.keys(m).map(function (k) { return m[k]; });
  }
  function listNames(ids, isles) {
    var n = ids.map(function (id) { return isles[id].name; });
    if (n.length === 1) return n[0];
    return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
  }
  function joinAnd(parts, sep) {
    if (sep) return parts[0] + sep + parts.slice(1).join(' and ');
    return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
  }
  function centre(ids, isles) {
    var x = 0, y = 0;
    ids.forEach(function (id) { x += isles[id].cx; y += isles[id].cy; });
    return [x / ids.length, y / ids.length];
  }

  Ev.climate = function (sim) {
    var gi = sim.world.clim.gi, A = sim.world.clim.A;
    var f = sim.flags;
    if (f.iceAge === undefined) f.iceAge = gi > 0.55;
    if (f.arid === undefined) f.arid = A > 0.62 ? 1 : (A < 0.3 ? -1 : 0);
    if (!f.iceAge && gi > 0.55) {
      f.iceAge = true;
      AR.Species.note(sim, 'climate', 'An ice age begins: glaciers spread south and the seas fall', -1, -1, -1);
    } else if (f.iceAge && gi < 0.3) {
      f.iceAge = false;
      AR.Species.note(sim, 'climate', 'The ice age ends: glaciers melt and the seas rise', -1, -1, -1);
    }
    // the desert belt swells in dry times and breaks up in wet ones
    if (f.arid !== 1 && A > 0.66) {
      f.arid = 1;
      AR.Species.note(sim, 'climate', 'The climate dries: deserts spread and the rainforest shrinks', -1, -1, -1);
    } else if (f.arid !== -1 && A < 0.26) {
      f.arid = -1;
      AR.Species.note(sim, 'climate', 'Rains return: the deserts turn green and break apart', -1, -1, -1);
    } else if (f.arid !== 0 && A > 0.36 && A < 0.56) f.arid = 0;
  };
  // desert blooms (only worth a note where there is desert to bloom)
  Ev.bloom = function (sim) {
    var cl = sim.world.clim, f = sim.flags;
    if (!cl.bloomOn || f.bloomNoted === cl.bloomN) return;
    f.bloomNoted = cl.bloomN;
    if (sim.world.bloomCells > 40) {
      var at = Ev.bloomSpot(sim);
      AR.Species.note(sim, 'climate', 'A wet season reaches the deserts: they burst into flower and will set a carpet of seed', at[0], at[1], -1);
    }
  };
  // the middle of the biggest stretch of flowering desert
  Ev.bloomSpot = function (sim) {
    var w = sim.world, W = w.W, B = 24, nbx = Math.ceil(W / B), cnt = {}, best = -1, bv = 0;
    for (var c = 0; c < w.N; c++) if (w.bloomK[c] > 0.3) { var k = ((c / W) / B | 0) * nbx + ((c % W) / B | 0); cnt[k] = (cnt[k] || 0) + 1; if (cnt[k] > bv) { bv = cnt[k]; best = k; } }
    if (best < 0) return [-1, -1];
    return [(best % nbx + 0.5) * B, ((best / nbx) | 0) * B + B / 2];
  };

  Ev.colonise = function (sim) {
    var w = sim.world;
    sim.colonised = sim.colonised || {};
    for (var k = 0; k < sim.species.length; k++) {
      var S = sim.species[k];
      if (S.count < 10) continue;
      for (var key in S.isles) {
        var id = +key;
        if (id < 0 || S.isles[key] < 6) continue;
        var tag = S.id + ':' + id;
        if (sim.colonised[tag]) continue;
        sim.colonised[tag] = sim.t;
        // skip the island a species was born on (first record)
        if (sim.t - S.born < 1100) continue;
        var I = w.isles[id];
        AR.Species.note(sim, 'colonise', AR.Species.short(S) + ' reach ' + I.name, I.cx, I.cy, S.id);
      }
    }
  };

  // a storm carries a few animals across the sea to another island
  Ev.storm = function (sim, fromX, fromY) {
    var w = sim.world, rng = sim.rng;
    var comp = Ev.components(sim);
    // pick a coastal animal
    var src = -1;
    if (fromX !== undefined) src = sim.findNearest(fromX, fromY, 30);
    for (var tries = 0; tries < 60 && src < 0; tries++) {
      var i = rng.int(sim.aHi);
      if (!sim.alive[i]) continue;
      var c = w.cellAt(sim.x[i], sim.y[i]);
      // coastal: water within 3 cells
      var coastal = false;
      for (var a = 0; a < 8 && !coastal; a++) {
        var ang = a / 8 * 6.2832;
        if (!w.isLand(sim.x[i] + Math.cos(ang) * 3, sim.y[i] + Math.sin(ang) * 3)) coastal = true;
      }
      if (coastal) src = i;
    }
    if (src < 0) return false;
    var srcComp = comp[w.cellAt(sim.x[src], sim.y[src])];
    // destination: a coastal land cell on a different landmass
    var dest = -1;
    for (tries = 0; tries < 400 && dest < 0; tries++) {
      var cc = rng.int(w.N);
      if (!w.land[cc] || w.ice[cc] || comp[cc] === srcComp || w.gmax[cc] + w.bmax[cc] < 0.5) continue;
      var x = cc % w.W, y = (cc / w.W) | 0;
      var near = false;
      for (var b = 0; b < 8 && !near; b++) {
        var an = b / 8 * 6.2832;
        if (!w.isLand(x + Math.cos(an) * 2.5, y + Math.sin(an) * 2.5)) near = true;
      }
      if (near) dest = cc;
    }
    if (dest < 0) return false;
    var dx = dest % w.W + 0.5, dy = ((dest / w.W) | 0) + 0.5;
    // gather a handful of same-species neighbours
    var group = [src], want = 3 + rng.int(5), hasF = sim.sex[src] === 0, hasM = sim.sex[src] === 1;
    var near = [];
    for (var j = 0; j < sim.aHi; j++) {
      if (!sim.alive[j] || j === src || sim.sp[j] !== sim.sp[src]) continue;
      var ddx = sim.x[j] - sim.x[src], ddy = sim.y[j] - sim.y[src];
      var dd2 = ddx * ddx + ddy * ddy;
      if (dd2 < 100) near.push([dd2, j]);
    }
    near.sort(function (p1, p2) { return p1[0] - p2[0]; });
    for (var nn = 0; nn < near.length && group.length < want; nn++) {
      var cand = near[nn][1];
      // make sure the castaways include both sexes
      if (group.length === want - 1 && !(hasF && hasM) && ((sim.sex[cand] === 0) === hasF)) continue;
      group.push(cand);
      if (sim.sex[cand] === 0) hasF = true; else hasM = true;
    }
    if (!(hasF && hasM)) return false;
    for (var q = 0; q < group.length; q++) {
      var g = group[q];
      for (var t2 = 0; t2 < 20; t2++) {
        var nx = dx + rng.gauss() * 1.5, ny = dy + rng.gauss() * 1.5;
        if (w.isLand(nx, ny)) { sim.x[g] = nx; sim.y[g] = ny; break; }
      }
      sim.st[g] = AR.STATE.ROAM;
      sim.cast[g] = 1500;
    }
    var S = sim.species[sim.sp[src]];
    var fromI = w.isleName(w.islandOf[w.cellAt(sim.x[src] || 0, sim.y[src] || 0)]);
    var toI = w.isleName(w.islandOf[dest]);
    AR.Species.note(sim, 'event', 'A storm carries ' + group.length + ' ' + AR.Species.short(S) + ' across the sea to ' + toI, dx, dy, S.id);
    return true;
  };

  // volcano: raise a new cone (random: in open water)
  Ev.volcano = function (sim, vx, vy) {
    var w = sim.world, rng = sim.rng;
    if (vx === undefined) {
      for (var tries = 0; tries < 200; tries++) {
        var x = rng.range(20, w.W - 20), y = rng.range(20, w.H - 20);
        var c = w.cellAt(x, y);
        if (w.elev[c] > -0.06 || w.elev[c] < -0.32) continue;
        // keep away from existing land
        var clear = true;
        for (var a = 0; a < 12 && clear; a++) {
          var an = a / 12 * 6.2832;
          if (w.isLand(x + Math.cos(an) * 12, y + Math.sin(an) * 12)) clear = false;
        }
        if (clear) { vx = x; vy = y; break; }
      }
      if (vx === undefined) return false;
    }
    var h = rng.range(0.42, 0.62), r = rng.range(5.5, 8.5);
    var box = w.addCone(vx, vy, h, r);
    w.updateClimate(sim.t, true);
    // lava kills anything close to the vent
    var killed = 0;
    for (var i = 0; i < sim.aHi; i++) {
      if (!sim.alive[i]) continue;
      var dx = sim.x[i] - vx, dy = sim.y[i] - vy;
      if (dx * dx + dy * dy < r * r * 0.8) { sim.kill(i, AR.DEATH.LAVA, false); killed++; }
    }
    // name new land if it forms a separate island
    var near = -1, nd = 1e9;
    for (var k = 0; k < w.isles.length; k++) {
      var I = w.isles[k], ddx = I.cx - vx, ddy = I.cy - vy, d = ddx * ddx + ddy * ddy;
      if (d < nd) { nd = d; near = k; }
    }
    var where = near >= 0 ? (dirWord(vx - w.isles[near].cx, vy - w.isles[near].cy) + ' of ' + w.isles[near].name) : 'at sea';
    var core = w.cellAt(vx, vy);
    if (w.elev[core] > 0.05 && Math.sqrt(nd) > 25) {
      var name = 'New ' + ['Vesta', 'Ember', 'Cinder', 'Hollow', 'Ash', 'Fumar'][w.isles.length % 6];
      var nid = w.isles.length;
      w.isles.push({ id: nid, name: name, cx: vx, cy: vy, core: core, area: Math.round(Math.PI * r * r), comp: -1, volcanic: true, born: sim.t });
      for (var yy = box.y0; yy < box.y1; yy++) for (var xx = box.x0; xx < box.x1; xx++) {
        var cc = yy * w.W + xx;
        var ex = xx - vx, ey = yy - vy;
        if (ex * ex + ey * ey < r * r * 4) w.islandOf[cc] = nid;
      }
      AR.Species.note(sim, 'event', 'A volcano rises from the sea ' + where + ', forming the bare island of ' + name, vx, vy, -1);
    } else {
      AR.Species.note(sim, 'event', 'A volcano erupts ' + where + (killed ? ', killing ' + killed + ' animals' : ''), vx, vy, -1);
    }
    sim.terrainDirty = box;
    return true;
  };

  // if every animal has died, a new founding population arrives (reported honestly in the notes)
  Ev.rescue = function (sim) {
    var w = sim.world, rng = sim.rng;
    var src = null;
    for (var k = sim.species.length - 1; k >= 0; k--) if (sim.species[k].sample) { src = sim.species[k]; break; }
    if (!src) return;
    var isleId = sim.bestIsland(), I2 = w.isles[isleId];
    var home = sim.spotOn(isleId) || [I2.cx, I2.cy];
    var S = AR.Species.create(sim, src.id, src.genus, 'redux');
    // castaways from a related stock, with coats to suit their new home
    var hc = w.cellAt(home[0], home[1]);
    var fur = AR.Sim.furFor(w.tmean[hc]), xer = M.clamp(w.arid[hc] * 0.8, 0, 0.7);
    var placed = 0;
    for (var tries = 0; tries < 200 && placed < 60; tries++) {
      var p = sim.spotOn(isleId, home);
      if (!p) continue;
      var i = sim.spawn(p[0], p[1], placed % 2, S.id, 0, 0, 0);
      for (var l = 0; l < GL; l++) sim.g[i * GL + l] = src.sample[l];
      for (var a = 0; a < 2; a++) {
        sim.g[i * GL + G.FUR * 2 + a] = M.clamp(fur + rng.gauss() * 0.04, 0, 1);
        sim.g[i * GL + G.SIZE * 2 + a] = M.clamp(sim.g[i * GL + G.SIZE * 2 + a] + rng.gauss() * 0.1, -2, 3);
        sim.g[i * GL + G.DIET * 2 + a] = M.clamp(Math.min(sim.g[i * GL + G.DIET * 2 + a], 0.3) + rng.gauss() * 0.03, 0, 1);
        sim.g[i * GL + G.ECON * 2 + a] = M.clamp(xer + rng.gauss() * 0.04, 0, 1);
        sim.g[i * GL + G.HEAT * 2 + a] = M.clamp(0.8 * xer + rng.gauss() * 0.04, 0, 1);
        sim.g[i * GL + G.SWIM * 2 + a] = M.clamp(Math.min(sim.g[i * GL + G.SWIM * 2 + a], 0.3), 0, 1);
      }
      sim.age[i] = AR.CFG.T * 4;
      sim.finishSpawn(i, 0.8);
      placed++;
    }
    S.count = placed; S.peak = placed;
    AR.Species.note(sim, 'event', 'Every animal had died. New founders related to ' + src.name + ' wash ashore on ' + I2.name, home[0], home[1], S.id);
  };
})(AR);


/* ---- sim/save ---- */

/* Archipelago — saving and restoring a whole world (structured-clone friendly, for IndexedDB). */
(function (AR) {
  'use strict';
  var G = AR.G, GL = G.LEN;
  var Save = AR.Save = {};
  Save.VERSION = 6;   // (5: seeds, fruit and plankton instead of placed insects and fish; 6: water, and three water genes for desert adaptation)
  Save.OLDEST = 5;    // oldest version this one can still open (older genomes are rewritten)

  var A_F32 = ['x', 'y', 'hx', 'hy', 'spd', 'E', 'age', 'tx', 'ty', 'thr', 'crowd', 'vis', 'tcost', 'acost', 'load', 'mIn', 'pIn', 'wat'];
  var A_I32 = ['uid', 'sp', 'gen', 'mom', 'dad', 'dadSp', 'tgt', 'tgtU', 'kills', 'kids', 'momI', 'kc'];
  var A_U8 = ['alive', 'sex', 'st', 'lastAte', 'fk', 'inW', 'nd'];
  var A_I16 = ['timer', 'cool', 'huntCool', 'cast'];
  var C_ARR = ['cAlive', 'cx', 'cy', 'cMeat', 'cTox', 'cMass', 'cSp', 'cKill', 'cAge', 'cMax', 'cKind'];
  var SIM_KEYS = ['t', 'nextId', 'species', 'notes', 'hist', 'flags', 'counters', 'colonised', 'bridgeLabel', 'bridgePend', '_genera', 'foundIsle', 'founderName', 'noteId', 'lowPop', 'bridgeOpen', 'ancestor', 'ancestor2'];
  var W_ARR = ['grass', 'browse', 'kelp', 'plank', 'seed', 'fruit', 'soil', 'islandOf'];

  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }

  Save.serialize = function (sim, meta) {
    var n = sim.aHi, nc = sim.cHi, w = sim.world;
    var out = { v: Save.VERSION, seed: sim.seed, options: clone(sim.opts), aHi: n, cHi: nc, rng: sim.rng.getState(), meta: meta || {} };
    out.loci = G.LOCI.map(function (l) { return l[0]; });   // (so a later version can rewrite the genomes)
    var a = out.a = {};
    A_F32.concat(A_I32, A_U8, A_I16).forEach(function (k) { a[k] = sim[k].slice(0, n); });
    a.mem = sim.mem.slice(0, n * 4);
    a.img = sim.img.slice(0, n * 4);
    a.g = sim.g.slice(0, n * GL);
    var c = out.c = {};
    C_ARR.forEach(function (k) { c[k] = sim[k].slice(0, nc); });
    c.cLab = sim.cLab.slice(0, nc * 3);
    var s = out.s = {};
    SIM_KEYS.forEach(function (k) { s[k] = clone(sim[k]); });
    out.w = { clim: clone(w.clim), crng: w.crng.getState(), cones: clone(w.cones), isles: clone(w.isles) };
    W_ARR.forEach(function (k) { out.w[k] = w[k].slice(); });
    return out;
  };

  Save.restore = function (o) {
    if (!o || !(o.v >= Save.OLDEST && o.v <= Save.VERSION)) return null;
    // genomes saved with another list of genes are rewritten in today's layout
    var names = o.loci || (o.v === 5 ? G.V5_LOCI : null);
    var same = !names || (names.length === G.N && names.every(function (k, i) { return k === G.LOCI[i][0]; }));
    var sim = new AR.Sim(o.seed, { empty: true, restore: true, options: o.options });
    var w = sim.world;
    // world: replay volcanoes, then dynamic fields
    w.cones = [];
    (o.w.cones || []).forEach(function (C) { w.addCone(C.x, C.y, C.h, C.r); });
    w.isles = o.w.isles;
    W_ARR.forEach(function (k) { if (o.w[k] && o.w[k].length === w[k].length) w[k].set(o.w[k]); });
    w.clim = o.w.clim; w.crng.setState(o.w.crng);
    // animals
    var n = o.aHi;
    A_F32.concat(A_I32, A_U8, A_I16).forEach(function (k) { if (o.a[k]) sim[k].set(o.a[k]); });
    sim.mem.set(o.a.mem); if (o.a.img) sim.img.set(o.a.img);
    sim.g.set(same ? o.a.g : G.migrate(o.a.g, names, n));
    if (!o.a.wat) for (var q = 0; q < n; q++) sim.wat[q] = 1;
    sim.aHi = n; sim.count = 0; sim.nfree = 0;
    for (var i = AR.Sim.CAP - 1; i >= 0; i--) { if (i < n && sim.alive[i]) continue; sim.free[sim.nfree++] = i; }
    for (i = 0; i < n; i++) if (sim.alive[i]) { sim.derive(i); sim.count++; }
    // carcasses
    var nc = o.cHi;
    C_ARR.forEach(function (k) { if (o.c[k]) sim[k].set(o.c[k]); });
    if (!o.c.cMax) sim.cMax.set(o.c.cMeat);   // (saved by version 3)
    sim.cLab.set(o.c.cLab);
    sim.cHi = nc; sim.cCount = 0; sim.cNfree = 0;
    for (var c = AR.Sim.CCAP - 1; c >= 0; c--) { if (c < nc && sim.cAlive[c]) continue; sim.cFree[sim.cNfree++] = c; }
    for (c = 0; c < nc; c++) if (sim.cAlive[c]) sim.cCount++;
    SIM_KEYS.forEach(function (k) { if (o.s[k] !== undefined) sim[k] = o.s[k]; });
    if (!same) migrateRecords(sim, names, o.v);
    var NF = AR.Species.NF;
    sim.species.forEach(function (S) { if (!S.food || S.food.length < NF) S.food = (S.food || []).concat(new Array(NF).fill(0)).slice(0, NF); });
    sim.rng.setState(o.rng);
    w.sc = -Math.cos(w.seasonPhase(sim.t) * 6.2832);   // (the saved climate already includes this tick's step)
    w.updateClimate(sim.t, true);
    sim.buildHash();
    return sim;
  };

  // species records from a world saved before 4.7: sample genomes, average traits and trait histories gain the three
  // water genes in place of desert adaptation; the death counts gain thirst
  function migrateRecords(sim, names, v) {
    function gen(a) { return a ? Array.prototype.slice.call(G.migrate(a, names, 1)) : a; }
    function tr(t) {
      if (!t || t.XERIC === undefined) return;
      var x = t.XERIC; t.ECON = x; t.HEAT = 0.8 * x; t.STORE = 0.03 + 0.25 * x; delete t.XERIC;
    }
    var TS = AR.Species.TS;
    sim.species.forEach(function (S) {
      S.sample = gen(S.sample);
      tr(S.tr); tr(S.tr0);
      var th = S.thist;
      if (v === 5 && th && th.length) {
        var out = [];
        for (var q = 0; q + 12 <= th.length; q += 12) {
          for (var k = 0; k < 12; k++) out.push(th[q + k]);
          out.push(0.8 * th[q + 10], 0.03 + 0.25 * th[q + 10]);
        }
        S.thist = out.length % TS === 0 ? out : [];
      }
    });
    if (sim.ancestor) sim.ancestor.g = gen(sim.ancestor.g);
    if (sim.ancestor2) sim.ancestor2.g = gen(sim.ancestor2.g);
    var d = sim.counters && sim.counters.deaths;
    if (d) while (d.length < 10) d.push(0);
  }

  // ---------------------------------------------------------------- IndexedDB (every call guarded: storage may be unavailable)
  var DB = 'archipelago-3d', STORE = 'worlds';
  function open() {
    return new Promise(function (res, rej) {
      try {
        var rq = indexedDB.open(DB, 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore(STORE); };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error); };
      } catch (e) { rej(e); }
    });
  }
  Save.put = function (key, val) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        try {
          var tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(val, key);
          tx.oncomplete = function () { db.close(); res(true); };
          tx.onerror = function () { db.close(); rej(tx.error); };
        } catch (e) { rej(e); }
      });
    });
  };
  Save.get = function (key) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        try {
          var tx = db.transaction(STORE, 'readonly');
          var rq = tx.objectStore(STORE).get(key);
          rq.onsuccess = function () { db.close(); res(rq.result); };
          rq.onerror = function () { db.close(); rej(rq.error); };
        } catch (e) { rej(e); }
      });
    });
  };

  Save.del = function (key) {
    return open().then(function (db) {
      return new Promise(function (res, rej) {
        try {
          var tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).delete(key);
          tx.oncomplete = function () { db.close(); res(true); };
          tx.onerror = function () { db.close(); rej(tx.error); };
        } catch (e) { rej(e); }
      });
    });
  };

  // ---------------------------------------------------------------- world files (to keep, or to move to another device)
  // A saved world as JSON text: plain values as they are, number arrays as base64 of their bytes.
  var FILE_KIND = 'archipelago-3d-world';
  function b64(u8) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
    return btoa(s);
  }
  function unb64(str) {
    var s = atob(str), n = s.length, u8 = new Uint8Array(n);
    for (var i = 0; i < n; i++) u8[i] = s.charCodeAt(i);
    return u8;
  }
  var TYPED = { Float32Array: Float32Array, Float64Array: Float64Array, Int32Array: Int32Array, Uint32Array: Uint32Array,
    Int16Array: Int16Array, Uint16Array: Uint16Array, Int8Array: Int8Array, Uint8Array: Uint8Array, Uint8ClampedArray: Uint8ClampedArray };
  function pack(v) {
    if (ArrayBuffer.isView(v)) return { __t: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    if (Array.isArray(v)) return v.map(pack);
    if (v && typeof v === 'object') { var r = {}; for (var k in v) r[k] = pack(v[k]); return r; }
    return v;
  }
  function unpack(v) {
    if (v && typeof v === 'object' && typeof v.__t === 'string' && typeof v.b64 === 'string') {
      var T = TYPED[v.__t];
      if (!T) throw new Error('bad array');
      var u8 = unb64(v.b64);
      return new T(u8.buffer, 0, u8.byteLength / T.BYTES_PER_ELEMENT);
    }
    if (Array.isArray(v)) return v.map(unpack);
    if (v && typeof v === 'object') { var r = {}; for (var k in v) r[k] = unpack(v[k]); return r; }
    return v;
  }
  Save.toFile = function (data, meta) {
    return JSON.stringify({ kind: FILE_KIND, app: AR.VERSION || '', meta: meta || {}, data: pack(data) });
  };
  // returns { data, meta }, or throws with a message for the user
  Save.fromFile = function (text) {
    var o;
    try { o = JSON.parse(text); } catch (e) { throw new Error('This file is not an Archipelago world.'); }
    if (!o || o.kind !== FILE_KIND || !o.data) throw new Error('This file is not an Archipelago world.');
    if (o.data.v > Save.VERSION) throw new Error('This world was saved by a newer version of Archipelago (' + (o.app || '?') + '). Update the app to open it.');
    if (!(o.data.v >= Save.OLDEST)) throw new Error('This world was saved by an older version of Archipelago that this one cannot read.');
    return { data: unpack(o.data), meta: o.meta || {} };
  };
  // a small picture of the map for the list of saved worlds: the pixels (worked out anywhere), then the picture
  Save.thumbPixels = function (sim, tw, th) {
    var w = sim.world, W = w.W, H = w.H;
    tw = tw || 96; th = th || Math.round(tw * H / W);
    var d = new Uint8ClampedArray(tw * th * 4), g = w.ground;
    for (var py = 0; py < th; py++) for (var px = 0; px < tw; px++) {
      var c = ((py + 0.5) * H / th | 0) * W + ((px + 0.5) * W / tw | 0);
      var rgb = AR.Color.lab2rgb(g[c * 3], g[c * 3 + 1], g[c * 3 + 2]), q = (py * tw + px) * 4;
      d[q] = rgb[0]; d[q + 1] = rgb[1]; d[q + 2] = rgb[2]; d[q + 3] = 255;
    }
    return { w: tw, h: th, d: d };
  };
  Save.thumbURL = function (p) {
    try {
      var cv = document.createElement('canvas');
      cv.width = p.w; cv.height = p.h;
      var x = cv.getContext('2d'), img = x.createImageData(p.w, p.h);
      img.data.set(p.d);
      x.putImageData(img, 0, 0);
      return cv.toDataURL('image/jpeg', 0.82);
    } catch (e) { return ''; }
  };
  Save.thumb = function (sim, tw, th) {
    try { return Save.thumbURL(Save.thumbPixels(sim, tw, th)); } catch (e) { return ''; }
  };
})(AR);

/* ---- sim/sync ---- */

/* Archipelago — what the simulation's thread sends the interface, in one place so both sides agree. */
(function (AR) {
  'use strict';
  var Y = AR.Sync = {};

  // every animal, in every snapshot the map is drawn from
  Y.CORE = ['x', 'y', 'hx', 'hy', 'spd', 'cm', 'age', 'wat', 'load', 'sp', 'tgt', 'alive', 'inW', 'st'];
  // set once, when an animal is born: sent only for the slots filled since the last snapshot (with its phenotype)
  Y.BIRTH = ['uid', 'sex', 'gen', 'mom', 'dad', 'dadSp', 'momI', 'aq'];
  Y.CARC = ['cAlive', 'cx', 'cy', 'cMass', 'cSp', 'cKill'];
  // the world, in groups that change at different rates
  Y.PLANTS = ['grass', 'browse', 'kelp', 'plank', 'seed', 'fruit'];                  // every tick, a little
  Y.CLIM = ['land', 'ice', 'biome', 'tmean', 'tamp', 'rain', 'gmax', 'bmax', 'kmax', 'pmax', 'smax', 'cover',
    'bloomK', 'soil', 'ground'];                                                       // each climate pass
  Y.HYDRO = ['wtype', 'fwD', 'lakeLv', 'flow', 'dDown'];                               // when the water is worked out again
  Y.TERR = ['elev', 'islandOf'];                                                       // after a volcano
  // the arrays with one entry (or row) per animal slot that are not about any one animal
  Y.NOT_ANIMAL = { free: 1, list: 1, bItems: 1, pbItems: 1 };
  // what is never copied to the interface
  Y.SKIP_SIM = { world: 1, rng: 1, onNote: 1, spawn: 1, garden: 1, par: 1 };
  Y.SKIP_WORLD = { rng: 1, crng: 1, noise: 1, noise2: 1, noise3: 1 };
  // species records: sent whole now and then, but these lists only grow, so only what is new is sent
  Y.SP_LISTS = { thist: 1, hist: 1 };
  // the rest of the simulation's own records, sent with the species
  Y.MISC = ['flags', 'colonised', 'bridgeLabel', 'bridgePend', '_genera', 'founderName', 'ancestor', 'ancestor2'];
  // light per-species numbers sent in every snapshot
  Y.SP_LIGHT = ['count', 'births', 'peak', 'died', 'kills'];

  Y.TYPES = { Float32Array: Float32Array, Float64Array: Float64Array, Int32Array: Int32Array, Uint32Array: Uint32Array,
    Int16Array: Int16Array, Uint16Array: Uint16Array, Int8Array: Int8Array, Uint8Array: Uint8Array };
})(AR);

}
)(AR);
(function(AR) {
/* ---- sim/par ---- */

/* Archipelago 4.8.1 — decisions on several threads at once.

   Deciding is about half of each tick's work, and each animal decides on its own, so the animals due to decide are
   shared out between the simulation's thread and helper threads, which see the same memory (SharedArrayBuffer;
   the page must be cross-origin isolated). Everything else in a tick (moving, eating, breeding, dying, the plants,
   the climate) stays on the simulation's thread, in the usual order.

   So that the result never depends on how many threads there are, or on which one gets which animal:
   - every decision sees the world as it was at the start of the tick. What others look at (how visible an animal is,
     its state, its target, its rivals) is worked out before the decisions or written to separate buffers and copied
     back after them;
   - each animal draws on its own stream of random numbers, from the world's seed, its id and the tick;
   - snapping at a small animal (which kills it) is done after the decisions, in order.
   The world therefore grows the same with one thread or six, but not tick for tick as in 4.8, where each animal
   decided after those before it had moved. */
(function (AR) {
  'use strict';
  var CAP = AR.Sim.CAP;
  var Par = AR.Par = { on: true, ports: [], maxK: 0, ready: [], epoch: 0, helperIx: -1 };
  // the control block: one Int32Array shared by every thread, for the whole session
  var GEN = 0, CMD = 1, NEXT = 2, DONE = 3, NDUE = 4, T = 5, NHEAT = 6, WATCH = 7, LOWPOP = 8, NSP = 9, ACTIVE = 10, SEED = 11;
  var SC = 0, SEA = 1;
  var CH = 8;                 // animals claimed at a time
  var SPMAX = 8192;           // species counts the helpers can see (beyond that, a tick runs on one thread)
  var ctl = null, fp = null;  // Int32Array(16), Float64Array(4)
  var B = null;               // this world's shared buffers: due list, next state, target, rivals, own kill, snaps, hunts
  var shared = typeof SharedArrayBuffer !== 'undefined' && typeof Atomics !== 'undefined';

  function mix(a, b, c) {
    var h = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul((b + 0x7F4A7C15) | 0, 0xC2B2AE35) ^ Math.imul(c ^ 0x165667B1, 0x27D4EB2F);
    h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; h = Math.imul(h, 0x297A2D39); h ^= h >>> 15;
    return (h >>> 0) || 1;
  }
  function sab(T0, n) { return shared ? new T0(new SharedArrayBuffer(n * T0.BYTES_PER_ELEMENT)) : new T0(n); }
  function shareAll(o) {
    for (var k in o) {
      if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
      var a = o[k];
      if (!ArrayBuffer.isView(a) || a.buffer instanceof SharedArrayBuffer) continue;
      var b = new a.constructor(new SharedArrayBuffer(a.byteLength));
      b.set(a); o[k] = b;
    }
  }
  function buffers() {
    return {
      due: sab(Int32Array, CAP), st: sab(Uint8Array, CAP), tgt: sab(Int32Array, CAP), kin: sab(Uint8Array, CAP), kc: sab(Int32Array, CAP),
      snapJ: sab(Int32Array, CAP), huntF: sab(Uint8Array, CAP), spc: sab(Int32Array, SPMAX)
    };
  }
  // what decide() is handed: the buffers, and a random number stream of its own
  function parOf(b) { return { st: b.st, tgt: b.tgt, kin: b.kin, kc: b.kc, snapJ: b.snapJ, huntF: b.huntF, rng: new AR.RNG(1) }; }

  // claim animals a few at a time until there are none left
  // (on a helper, safe: an animal whose decision fails keeps its last one, and the tick still finishes)
  function work(s, P, due, safe) {
    var nDue = ctl[NDUE], t = ctl[T], seed = ctl[SEED], uid = s.uid, rng = P.rng, err = null;
    for (;;) {
      var k0 = Atomics.add(ctl, NEXT, CH);
      if (k0 >= nDue) break;
      var k1 = k0 + CH < nDue ? k0 + CH : nDue;
      for (var k = k0; k < k1; k++) {
        var i = due[k];
        rng.s = mix(seed, uid[i], t); rng.spare = NaN;
        if (!safe) { s.decide(i, P); continue; }
        try { s.decide(i, P); } catch (e) { if (!err) err = e; }
      }
    }
    return err;
  }

  // ---------------------------------------------------------------- the simulation's thread
  Par.threads = function () { return 1 + Math.min(Par.maxK, Par.ready.filter(Boolean).length); };
  Par.helpersReady = function () { var n = 0; for (var q = 0; q < Par.ready.length; q++) if (Par.ready[q]) n++; return n; };
  Par.init = function (m) {
    if (!shared || !m.ports || !m.ports.length) { Par.ports = []; return; }
    if (!ctl) { ctl = new Int32Array(new SharedArrayBuffer(16 * 4)); fp = new Float64Array(new SharedArrayBuffer(4 * 8)); }
    Par.ports = m.ports; Par.maxK = m.ports.length; Par.ready = m.ports.map(function () { return false; });
    m.ports.forEach(function (port, h) {
      port.onmessage = function (e) {
        var d = e.data;
        if (d && d.type === 'ready' && d.epoch === Par.epoch) Par.ready[h] = true;
        if (d && d.type === 'err' && Par.report) Par.report('a helper thread: ' + d.msg);
      };
    });
    if (Par.sim) Par.adopt(Par.sim);
  };
  Par.setThreads = function (on) { Par.maxK = on ? Par.ports.length : 0; return Par.threads(); };
  // a new world (or one loaded): its arrays move to shared memory, and the helpers are given them
  Par.adopt = function (s) {
    Par.sim = s;
    if (!shared) { B = buffers(); Par.P = parOf(B); return; }
    shareAll(s); shareAll(s.world);
    B = buffers(); Par.P = parOf(B);
    if (!ctl || !Par.ports.length) return;
    // the helpers leave the old world (they come back to their message queue), then get the new one
    Par.epoch++;
    Par.ready = Par.ports.map(function () { return false; });
    Atomics.store(ctl, CMD, 2); Atomics.add(ctl, GEN, 1); Atomics.notify(ctl, GEN);
    var w = s.world, ss = {}, ww = {}, k;
    for (k in s) if (ArrayBuffer.isView(s[k])) ss[k] = s[k];
    for (k in w) if (ArrayBuffer.isView(w[k])) ww[k] = w[k];
    ss.hw = s.hw; ss.hh = s.hh; ss.seed = s.seed;
    ww.W = w.W; ww.H = w.H; ww.N = w.N;
    Par.ports.forEach(function (port, h) {
      port.postMessage({ type: 'setup', epoch: Par.epoch, h: h, ctl: ctl, fp: fp, s: ss, w: ww, b: B, opts: s.opts });
    });
  };

  // one tick, as Sim.prototype.step, with the decisions made on every thread at once
  Par.step = function (s) {
    var w = s.world, P = Par.P, b = B, pf = Par.prof, tp = pf ? performance.now() : 0;
    s.t++;
    var t = s.t;
    w.stepClimate(t);
    if (t % 120 === 0 || w.climDue) w.updateClimate(t);
    w.growPlants(t);
    if (t % 50 === 0) w.weatherSoil(50);
    s.buildHash();
    s.lowPop = s.count < 40;
    if (pf) { var t1 = performance.now(); pf.world += t1 - tp; tp = t1; }
    var al = s.alive, list = s.list, n = s.nlist, nd = s.nd, due = b.due, nDue = 0, q, i, k;
    var st = s.st, tgt = s.tgt, kin = s.kin, kc = s.kc;
    // who decides this tick (the rest count down), each first taking stock of itself
    for (q = 0; q < n; q++) {
      i = list[q];
      if (!al[i]) continue;
      if (nd[i] <= 1) {
        due[nDue++] = i;
        s.perceive(i);
        b.st[i] = st[i]; b.tgt[i] = tgt[i]; b.kin[i] = kin[i]; b.kc[i] = kc[i]; b.snapJ[i] = -1; b.huntF[i] = 0;
      } else nd[i]--;
    }
    if (pf) { t1 = performance.now(); pf.pre += t1 - tp; tp = t1; }
    // the decisions, on every thread
    var sps = s.species, nsp = sps.length, K = 0;
    if (ctl && Par.ports.length) {
      K = Math.min(Par.maxK, Par.helpersReady());
      if (nsp > SPMAX) K = 0;
    }
    if (!ctl) { ctl = new Int32Array(16); fp = new Float64Array(4); }   // (no helpers: the same work, alone)
    ctl[NDUE] = nDue; ctl[T] = t; ctl[NHEAT] = s.nHeat; ctl[WATCH] = s.watch; ctl[LOWPOP] = s.lowPop ? 1 : 0; ctl[SEED] = s.seed | 0;
    fp[SC] = w.sc; fp[SEA] = w.clim.sea;
    if (K) {
      var spc = b.spc;
      for (k = 0; k < nsp; k++) spc[k] = sps[k].count;
      ctl[NSP] = nsp; ctl[ACTIVE] = K;
      Atomics.store(ctl, NEXT, 0); Atomics.store(ctl, DONE, 0); Atomics.store(ctl, CMD, 1);
      Atomics.add(ctl, GEN, 1); Atomics.notify(ctl, GEN);
    } else ctl[NEXT] = 0;
    try { work(s, P, due, false); }
    finally {
      if (K) {
        // the helpers finish their last few animals: wait briefly, then sleep until told. (A helper that never
        // finishes is given up on after a few seconds, and the world goes on with this thread alone.)
        var spins = 0, d, t0 = 0;
        while ((d = Atomics.load(ctl, DONE)) < K) {
          if (++spins > 2000) {
            if (!t0) t0 = performance.now();
            else if (performance.now() - t0 > 3000) { Par.maxK = 0; if (Par.report) Par.report('a helper thread stopped answering; the world goes on with one'); break; }
            Atomics.wait(ctl, DONE, d, 2);
          }
        }
      }
    }
    if (pf) { t1 = performance.now(); pf.decide += t1 - tp; tp = t1; pf.due += nDue; }
    // the decisions take effect, then the snaps, in order
    for (k = 0; k < nDue; k++) {
      i = due[k];
      st[i] = b.st[i]; tgt[i] = b.tgt[i]; kin[i] = b.kin[i]; kc[i] = b.kc[i];
      if (b.huntF[i]) s.counters.hunts++;
    }
    for (k = 0; k < nDue; k++) {
      i = due[k];
      var j = b.snapJ[i];
      if (j >= 0 && al[i] && al[j]) s.snap(i, j);
    }
    if (pf) { t1 = performance.now(); pf.post += t1 - tp; tp = t1; }
    // then everyone acts, in the usual order
    for (q = 0; q < n; q++) {
      i = list[q];
      if (!al[i]) continue;
      s.act(i);
      if (al[i]) s.metabolise(i);
    }
    if (pf) { t1 = performance.now(); pf.act += t1 - tp; tp = t1; }
    if (t % 2 === 0) s.decayCarcasses(2);
    AR.Species.tick(s);
    AR.Events.tick(s);
    if (pf) { pf.rest += performance.now() - tp; pf.ticks++; }
  };

  // ---------------------------------------------------------------- a helper thread
  // It is given the world's shared arrays, then waits for each tick's decisions, takes its share and waits again.
  Par.helper = function (port, post) {
    var H = null, P = null, due = null, me = -1, reported = false;
    function build(m) {
      var w = Object.create(AR.World.prototype), s = Object.create(AR.Sim.prototype), k;
      for (k in m.w) w[k] = m.w[k];
      for (k in m.s) s[k] = m.s[k];
      w.clim = { sea: 0 }; w.sc = 0;
      s.world = w; s.species = []; s.counters = { hunts: 0 }; s.garden = null; s.rng = null; s.watch = -1;
      AR.Options.apply(m.opts); AR.G.setCW();
      return s;
    }
    function speciesUpTo(n, spc) {
      while (H.species.length < n) {
        (function (k) { var o = {}; Object.defineProperty(o, 'count', { get: function () { return spc[k]; } }); H.species.push(o); })(H.species.length);
      }
    }
    function loop(g) {
      for (;;) {
        Atomics.wait(ctl, GEN, g);
        g = Atomics.load(ctl, GEN);
        if (Atomics.load(ctl, CMD) === 2) { port.postMessage({ type: 'idle' }); return; }   // a new world is coming
        if (me >= ctl[ACTIVE]) continue;   // (not needed this tick)
        H.t = ctl[T]; H.nHeat = ctl[NHEAT]; H.watch = ctl[WATCH]; H.lowPop = ctl[LOWPOP] === 1;
        H.world.sc = fp[SC]; H.world.clim.sea = fp[SEA];
        speciesUpTo(ctl[NSP], B.spc);
        var err = work(H, P, due, true);
        Atomics.add(ctl, DONE, 1); Atomics.notify(ctl, DONE);
        if (err && !reported) { reported = true; port.postMessage({ type: 'err', msg: (err && err.message) || String(err) }); }
      }
    }
    port.onmessage = function (e) {
      var m = e.data;
      if (!m || m.type !== 'setup') return;
      ctl = m.ctl; fp = m.fp; B = m.b; me = m.h;
      H = build(m); P = parOf(B); due = B.due;
      var g = Atomics.load(ctl, GEN);   // (read before saying ready, so no tick is missed)
      port.postMessage({ type: 'ready', epoch: m.epoch });
      setTimeout(function () { loop(g); }, 0);
    };
    post({ type: 'helper-ready' });
  };
})(AR);

/* ---- sim/worker ---- */

/* Archipelago — the simulation's own thread. It runs the world, does what the interface asks, and sends the
   interface snapshots: what it needs to draw the map and fill the panels, and no more. The interface sets the pace:
   at the normal speeds it asks for a few ticks at a time; at Max and Skip the world runs freely here and the
   interface asks for a picture now and then. */
(function (AR) {
  'use strict';
  var Y = AR.Sync, CAP = AR.Sim.CAP;
  var now = function () { return performance.now(); };
  var post = function (m, xfer) { self.postMessage(m, xfer || []); };

  var sim = null, epoch = 0;
  var free = false, pend = null, scheduled = false;
  var pool = [];          // snapshot buffers handed back by the interface, to use again
  var D = null;           // what the interface already has
  var PER = null;         // the per-animal arrays and how many values each animal has in them
  var rate = { t: now(), n: 0, tps: 0 };
  var SLICE = 4;          // ms of ticks between looks at the message queue, when running freely (a tick or so)
  var chan = new MessageChannel();
  chan.port1.onmessage = function () { scheduled = false; pump(); };

  // (a counter of climate passes, so a pass that changed the map is never missed)
  var uc0 = AR.World.prototype.updateClimate;
  AR.World.prototype.updateClimate = function (t, force) { uc0.call(this, t, force); this.climN = (this.climN || 0) + 1; };

  function reset() {
    D = {
      born: new Uint8Array(CAP), bList: new Int32Array(CAP), nb: 0,   // slots filled since the last snapshot
      lt: new Int32Array(CAP), nlt: 0, capture: false,                 // ...and in the tick just run (they do not glide)
      len: new WeakMap(),               // lists that only grow (notes, records, species histories): how much was sent
      climN: -1, hydroV: -1, terrV: 0, terrSent: 0, box: null,
      plantsAt: -1e9, climAt: -1e9, fullAt: -1e9, stamp: -1, nsp: 0, settled: [],
      ticks: 0,
      px: new Float32Array(CAP), py: new Float32Array(CAP), pn: -1
    };
  }

  function perAnimal(s) {
    var out = [];
    for (var k in s) {
      if (!Object.prototype.hasOwnProperty.call(s, k) || Y.NOT_ANIMAL[k]) continue;
      var a = s[k];
      if (!ArrayBuffer.isView(a) || a.length < CAP || a.length % CAP) continue;
      out.push([k, a.length / CAP]);
    }
    return out;
  }

  function adopt(s) {
    sim = s; epoch++;
    reset();
    s.onNote = null;
    var spawn0 = AR.Sim.prototype.spawn;
    s.spawn = function (x, y, sex, sp, gen, mom, dad) {
      var i = spawn0.call(this, x, y, sex, sp, gen, mom, dad);
      if (i >= 0) {
        if (!D.born[i]) { D.born[i] = 1; D.bList[D.nb++] = i; }
        if (D.capture) D.lt[D.nlt++] = i;
      }
      return i;
    };
    PER = perAnimal(s);
    rate.t = now(); rate.n = 0; rate.tps = 0; rate.ms = 0;
    if (AR.Par && AR.Par.adopt) AR.Par.adopt(s);
  }

  function step() {
    var t0 = now();
    if (AR.Par && AR.Par.on) AR.Par.step(sim); else sim.step();
    rate.n++; D.ticks++;
    // (how long a tick takes to work out: the interface sizes its batches by it)
    var dt = now() - t0;
    rate.ms = rate.ms ? rate.ms + (dt - rate.ms) * 0.05 : dt;
    if (sim.terrainDirty) absorbTerrain();
  }
  function absorbTerrain() {
    var td = sim.terrainDirty, b = D.box;
    if (!td) return;
    D.box = b ? { x0: Math.min(b.x0, td.x0), y0: Math.min(b.y0, td.y0), x1: Math.max(b.x1, td.x1), y1: Math.max(b.y1, td.y1) } :
      { x0: td.x0, y0: td.y0, x1: td.x1, y1: td.y1 };
    sim.terrainDirty = null; D.terrV++;
  }
  function tickRate() {
    var T = now();
    if (T - rate.t >= 1000) { rate.tps = rate.n * 1000 / (T - rate.t); rate.t = T; rate.n = 0; }
  }

  // n ticks, as the interface paces them. With interp, the positions before the last tick are kept, so the
  // animals can glide between the two
  function runTicks(n, interp) {
    D.pn = -1;
    for (var k = 0; k < n; k++) {
      if (interp && k === n - 1) {
        var m = sim.aHi;
        D.px.set(sim.x.subarray(0, m)); D.py.set(sim.y.subarray(0, m)); D.pn = m;
        D.capture = true; D.nlt = 0;
      }
      step();
    }
    D.capture = false;
    if (D.pn >= 0) {
      var i, q;
      for (q = 0; q < D.nlt; q++) { i = D.lt[q]; D.px[i] = sim.x[i]; D.py[i] = sim.y[i]; }
      for (i = D.pn; i < sim.aHi; i++) { D.px[i] = sim.x[i]; D.py[i] = sim.y[i]; }
    }
  }

  // running freely (Max and Skip): ticks in slices, looking at the messages in between
  function pump() {
    if (!free || !sim) return;
    var t0 = now();
    try { do { step(); } while (now() - t0 < SLICE && free); }
    catch (err) { post({ type: 'err', msg: (err && err.message) || String(err), stack: err && err.stack }); }
    tickRate();
    if (pend) { var f = pend; pend = null; send(f, false); }
    schedule();
  }
  function schedule() { if (!scheduled && free) { scheduled = true; chan.port2.postMessage(0); } }

  // ---------------------------------------------------------------- snapshots
  function Pack() { this.e = []; this.bytes = 0; }
  // a section of len values: src[0..len), or with idx, the rows idx[k] (stride values each) gathered
  Pack.prototype.add = function (g, name, src, len, idx, stride) {
    var T = src.constructor, o = (this.bytes + 7) & ~7;
    this.e.push({ g: g, n: name, T: T, o: o, l: len, src: src, idx: idx || null, st: stride || 1 });
    this.bytes = o + len * T.BYTES_PER_ELEMENT;
  };
  Pack.prototype.write = function (buf) {
    var d = [];
    for (var q = 0; q < this.e.length; q++) {
      var e = this.e[q], v = new e.T(buf, e.o, e.l), src = e.src;
      if (!e.idx) v.set(src.length === e.l ? src : src.subarray(0, e.l));
      else {
        var st = e.st, idx = e.idx, m = e.l / st;
        if (st === 1) for (var k = 0; k < m; k++) v[k] = src[idx[k]];
        else for (k = 0; k < m; k++) { var a = idx[k] * st, b = k * st; for (var z = 0; z < st; z++) v[b + z] = src[a + z]; }
      }
      d.push([e.g, e.n, e.T.name, e.o, e.l, e.st]);
    }
    return d;
  };
  function getBuf(n) {
    var best = -1;
    for (var q = 0; q < pool.length; q++) if (pool[q].byteLength >= n && (best < 0 || pool[q].byteLength < pool[best].byteLength)) best = q;
    if (best >= 0) return pool.splice(best, 1)[0];
    return new ArrayBuffer(Math.ceil(n * 1.25 / 65536 + 0.01) * 65536);
  }

  // what is new in a list that only grows (a list that was replaced, or thinned out, goes whole)
  function tail(arr) {
    if (!arr) return null;
    var n = D.len.get(arr);
    if (n === arr.length) return null;
    D.len.set(arr, arr.length);
    if (n === undefined || n > arr.length) return { f: 1, d: arr.slice() };
    return { f: 0, d: arr.slice(n) };
  }
  function rowOf(i) {
    var v = {};
    for (var q = 0; q < PER.length; q++) {
      var nm = PER[q][0], k = PER[q][1], a = sim[nm];
      v[nm] = k === 1 ? a[i] : a.slice(i * k, i * k + k);
    }
    return { i: i, v: v };
  }
  function speciesFull(force) {
    var sps = sim.species, out = [];
    for (var k = 0; k < sps.length; k++) {
      if (D.settled[k] && !force) continue;
      var S = sps[k], o = {};
      for (var key in S) if (!Y.SP_LISTS[key]) o[key] = S[key];
      var th = tail(S.thist), hs = tail(S.hist);
      out.push({ k: k, o: o, th: th, hs: hs });
      if (S.count <= 0 && S.died >= 0 && !th && !hs) D.settled[k] = 1;   // (long extinct: it will not change again)
    }
    return out;
  }
  function misc() {
    var o = {};
    for (var q = 0; q < Y.MISC.length; q++) o[Y.MISC[q]] = sim[Y.MISC[q]];
    return o;
  }

  // f.a: the animals and the world (to draw); f.full: species records and world groups now, whatever their age
  function send(f, interp) {
    f = f || {};
    var s = sim, w = s.world, n = s.aHi, nc = s.cHi, T = now(), pk = new Pack(), q, k;
    var h = {
      type: 'snap', epoch: epoch, t: s.t, aHi: n, cHi: nc, count: s.count, cCount: s.cCount, noteId: s.noteId,
      lowPop: s.lowPop, nextId: s.nextId, foundIsle: s.foundIsle, counters: s.counters, watchU: s.watchU.slice(),
      threads: AR.Par ? AR.Par.threads() : 1,
      ticks: D.ticks, tps: rate.tps, ms: rate.ms || 0, sc: w.sc, clim: w.clim, bloomCells: w.bloomCells, climT: w.climT, opts: s.opts
    };
    D.ticks = 0;
    if (f.a) {
      for (q = 0; q < Y.CORE.length; q++) pk.add('a', Y.CORE[q], s[Y.CORE[q]], n);
      if (interp && D.pn >= 0) { pk.add('p', 'px', D.px, n); pk.add('p', 'py', D.py, n); }
      for (q = 0; q < Y.CARC.length; q++) pk.add('c', Y.CARC[q], s[Y.CARC[q]], nc);
      if (D.nb) {
        var nb = D.nb, bl = D.bList;
        pk.add('i', 'slots', bl, nb);
        for (q = 0; q < Y.BIRTH.length; q++) pk.add('b', Y.BIRTH[q], s[Y.BIRTH[q]], nb, bl, 1);
        pk.add('b', 'ph', s.ph, nb * AR.G.NP, bl, AR.G.NP);
      }
      // the world, each group only when it has changed (and not too often)
      var terr = D.terrV !== D.terrSent;
      if (terr) {
        for (q = 0; q < Y.TERR.length; q++) pk.add('w', Y.TERR[q], w[Y.TERR[q]], w[Y.TERR[q]].length);
        h.isles = w.isles; h.cones = w.cones; h.box = D.box;
      }
      if (w.climN !== D.climN && (terr || f.full || T - D.climAt >= 1000)) {
        for (q = 0; q < Y.CLIM.length; q++) pk.add('w', Y.CLIM[q], w[Y.CLIM[q]], w[Y.CLIM[q]].length);
        if (w.hydroV !== D.hydroV) {
          for (q = 0; q < Y.HYDRO.length; q++) pk.add('w', Y.HYDRO[q], w[Y.HYDRO[q]], w[Y.HYDRO[q]].length);
          h.hydroV = w.hydroV; D.hydroV = w.hydroV;
        }
        D.climN = w.climN; D.climAt = T;
      }
      if (terr || f.full || T - D.plantsAt >= 400) {
        for (q = 0; q < Y.PLANTS.length; q++) pk.add('w', Y.PLANTS[q], w[Y.PLANTS[q]], w[Y.PLANTS[q]].length);
        D.plantsAt = T;
      }
    }
    // species: a few numbers each every time; whole records when they have changed
    var sps = s.species, nsp = sps.length, L = Y.SP_LIGHT, spl = new Float64Array(nsp * L.length);
    for (k = 0; k < nsp; k++) for (q = 0; q < L.length; q++) spl[k * L.length + q] = sps[k][L[q]];
    h.spl = spl;
    var stamp = Math.floor(s.t / 100);
    if (nsp !== D.nsp || f.full || (stamp !== D.stamp && T - D.fullAt >= 1000)) {
      h.spf = speciesFull(false); h.misc = misc();
      D.nsp = nsp; D.stamp = stamp; D.fullAt = T;
    }
    h.notes = tail(s.notes); h.hist = tail(s.hist);
    if (s.watch >= 0 && s.watch < CAP && s.alive[s.watch]) h.row = rowOf(s.watch);
    if (pk.e.length) {
      var buf = getBuf(pk.bytes);
      h.d = pk.write(buf);
      if (f.a) { for (q = 0; q < D.nb; q++) D.born[D.bList[q]] = 0; D.nb = 0; }
      if (h.box) { D.box = null; D.terrSent = D.terrV; }
      post({ h: h, buf: buf }, [buf]);
    } else post({ h: h });
  }

  // ---------------------------------------------------------------- the whole world, for a new mirror
  function capture(obj, skip) {
    var out = {}, xfer = [];
    for (var k in obj) {
      if (!Object.prototype.hasOwnProperty.call(obj, k) || skip[k]) continue;
      var v = obj[k];
      if (typeof v === 'function' || v instanceof AR.RNG || v instanceof AR.Noise) continue;
      if (ArrayBuffer.isView(v)) { var c = v.slice(); out[k] = c; xfer.push(c.buffer); }
      else out[k] = v;
    }
    return { o: out, x: xfer };
  }
  function sendWorld(id) {
    var s = sim, w = s.world;
    var cs = capture(s, Y.SKIP_SIM), cw = capture(w, Y.SKIP_WORLD);
    post({ type: 'world', id: id, epoch: epoch, s: cs.o, w: cw.o, version: AR.VERSION || '' }, cs.x.concat(cw.x));
    // (everything up to now has been sent)
    D.len.set(s.notes, s.notes.length); D.len.set(s.hist, s.hist.length);
    s.species.forEach(function (S, k) {
      if (S.thist) D.len.set(S.thist, S.thist.length);
      if (S.hist) D.len.set(S.hist, S.hist.length);
      if (S.count <= 0 && S.died >= 0) D.settled[k] = 1;
    });
    D.nsp = s.species.length; D.stamp = Math.floor(s.t / 100); D.fullAt = now();
    D.climN = w.climN; D.hydroV = w.hydroV; D.climAt = D.plantsAt = now();
    D.born.fill(0); D.nb = 0;
  }

  // ---------------------------------------------------------------- saving and files
  function transfers(v, out) {
    out = out || [];
    if (ArrayBuffer.isView(v)) { if (out.indexOf(v.buffer) < 0 && !(typeof SharedArrayBuffer !== 'undefined' && v.buffer instanceof SharedArrayBuffer)) out.push(v.buffer); }
    else if (Array.isArray(v)) for (var q = 0; q < v.length; q++) transfers(v[q], out);
    else if (v && typeof v === 'object') for (var k in v) transfers(v[k], out);
    return out;
  }
  function liveSpecies(s) { var n = 0; s.species.forEach(function (S) { if (S.count > 0) n++; }); return n; }
  function infoOf(s) {
    var th = AR.Save.thumbPixels(s, 96);
    return { seed: s.seed, t: s.t, species: liveSpecies(s), animals: s.count, thumb: th };
  }
  // (making a world sets the global tunables to its options: put back those of the world being played)
  function restoreOptions() { if (sim) { AR.Options.apply(sim.opts); AR.G.setCW(); } }

  function command(name, a) {
    var s = sim, w = s.world, c = w.clim, M = AR.M;
    switch (name) {
      case 'watch': s.watch = a; return a >= 0 && a < CAP && s.alive[a] ? rowOf(a) : null;
      case 'nudge': c.nudge = M.clamp(c.nudge + a * 0.22, -0.6, 0.6); return c.nudge;
      case 'dry': c.aNudge = M.clamp(c.aNudge + a * 0.25, -0.7, 0.7); return c.aNudge;
      case 'bloom': if (c.bloomOn) return false; w.startBloom(s.t); return true;
      case 'setBloom':
        s.opts = AR.Options.normalize(s.opts); s.opts.bloom = a; w.opts.bloom = a;
        w.setBloomYears(AR.Options.values(s.opts).bloom, s.t);
        return { opts: s.opts, wopts: w.opts, v: w.v };
      case 'volcano': AR.Events.volcano(s, a.x, a.y); absorbTerrain(); return true;
      case 'storm': return AR.Events.storm(s, a.x, a.y);
      case 'bridgeOpen': s.bridgeOpen = a; return true;
      case 'exec': return (new Function('sim', 'AR', a))(s, AR);   // (tests)
      case 'rate': return { tps: rate.tps, t: s.t };
      case 'threads': return AR.Par ? AR.Par.setThreads(a) : 1;
    }
    throw new Error('unknown command ' + name);
  }

  self.onmessage = function (e) {
    var m = e.data;
    try {
      switch (m.type) {
        case 'new':
          free = false; pend = null;
          adopt(new AR.Sim(m.seed >>> 0, { options: m.opts }));
          sendWorld(m.id);
          break;
        case 'load': {
          free = false; pend = null;
          var r = null;
          try { r = AR.Save.restore(m.data); } catch (err) { r = null; }
          if (!r) { restoreOptions(); throw new Error('This saved world could not be opened.'); }
          adopt(r);
          sendWorld(m.id);
          break;
        }
        case 'run':
          if (!sim) break;
          try { runTicks(m.n, m.interp); }
          catch (err) { D.capture = false; D.pn = -1; post({ type: 'err', msg: (err && err.message) || String(err), stack: err && err.stack }); }
          tickRate();
          send(m.f, m.interp);   // (always answered, so the interface never waits for nothing)
          break;
        case 'free':
          free = !!m.on;
          if (free) schedule();
          else if (pend && sim) { var f0 = pend; pend = null; send(f0, false); }
          break;
        case 'snap':
          if (!sim) break;
          if (free) pend = m.f; else send(m.f, false);
          break;
        case 'ret': if (m.buf && pool.length < 6) pool.push(m.buf); break;
        case 'cmd': post({ type: 'res', id: m.id, value: command(m.name, m.a) }); break;
        case 'serialize': {
          var data = AR.Save.serialize(sim, m.meta);
          post({ type: 'res', id: m.id, value: data }, transfers(data));
          break;
        }
        case 'exportFile': {
          var text = AR.Save.toFile(AR.Save.serialize(sim, m.meta), m.fileMeta);
          post({ type: 'res', id: m.id, value: text });
          break;
        }
        case 'toFile': post({ type: 'res', id: m.id, value: AR.Save.toFile(m.data, m.fileMeta) }); break;
        case 'importFile': {
          // open it once to check it and draw its map, and keep an untouched copy to store
          var got = AR.Save.fromFile(m.text), probe = null;
          try { probe = AR.Save.restore(got.data); } catch (err) { probe = null; }
          restoreOptions();
          if (!probe) throw new Error('That world could not be opened.');
          var info = infoOf(probe), keep = AR.Save.fromFile(m.text);
          post({ type: 'res', id: m.id, value: { data: keep.data, meta: keep.meta, info: info } }, transfers(keep.data));
          break;
        }
        case 'init':
          // (4.8.1: helper threads to share each tick's decisions, if this page may share memory between threads)
          if (AR.Par) AR.Par.init(m);
          post({ type: 'res', id: m.id, value: { par: !!AR.Par, threads: AR.Par ? AR.Par.threads() : 1, helpers: AR.Par ? AR.Par.ports.length : 0 } });
          break;
        case 'helper':
          // this thread is a helper, not the simulation: it only takes a share of the decisions
          if (AR.Par) { free = false; sim = null; AR.Par.helper(m.port, post); }
          break;
      }
    } catch (err) {
      var msg = (err && err.message) || String(err);
      if (m && m.id) post({ type: 'res', id: m.id, err: msg });
      else post({ type: 'err', msg: msg, stack: err && err.stack });
    }
  };
  if (AR.Par) AR.Par.report = function (msg) { post({ type: 'err', msg: msg }); };
  post({ type: 'ready' });
})(AR);

}
)(AR);
