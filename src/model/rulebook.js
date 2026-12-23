// The rulebook: what the handwriting books say, written as decision tables.
//
//   SIGNS  turn a measurement into "is this feature present?"
//   RULES  turn features into evidence for one side of a trait
//
// Every rule names the book and the printed page it comes from, in our own
// words. Rules about illness, crime, dishonesty or sexuality are left out on
// purpose: a photo of handwriting is no basis for saying such things.

export const BOOKS = {
  AR: { short: 'Amend & Ruiz', full: 'Karen Amend & Mary S. Ruiz, Handwriting Analysis: The Complete Basic Book (1980)' },
  D: { short: 'Dresbold', full: 'Michelle Dresbold & James Kwalwasser, Sex, Lies, and Handwriting (2006), pages of the PDF edition' },
  B: { short: 'Baggett', full: 'Bart A. Baggett, The Secrets to Making Love Happen, trait inventory (graphoanalysis)' },
};

// low end and high end of every trait
export const TRAITS = [
  { id: 'express', group: 'heart', low: 'Reserved', high: 'Expressive', about: 'how much feeling shows on the outside' },
  { id: 'steady', group: 'heart', low: 'Changeable', high: 'Even', about: 'how steady the mood runs' },
  { id: 'outlook', group: 'heart', low: 'Weary', high: 'Hopeful', about: 'the mood of the day you wrote this' },
  { id: 'depth', group: 'heart', low: 'Light touch', high: 'Deep feeling', about: 'how long feelings stay' },
  { id: 'social', group: 'people', low: 'Private', high: 'Outgoing', about: 'where you get your energy' },
  { id: 'space', group: 'people', low: 'Likes closeness', high: 'Needs room', about: 'the distance you keep' },
  { id: 'talk', group: 'people', low: 'Discreet', high: 'Talkative', about: 'what happens to a story you are told' },
  { id: 'giving', group: 'people', low: 'Thrifty', high: 'Generous', about: 'time, money and attention' },
  { id: 'think', group: 'mind', low: 'Leaps', high: 'Step by step', about: 'how you reach a conclusion' },
  { id: 'pace', group: 'mind', low: 'Thorough', high: 'Quick', about: 'the tempo of thinking and acting' },
  { id: 'detail', group: 'mind', low: 'Big picture', high: 'Detail', about: 'where the eye goes first' },
  { id: 'ideas', group: 'mind', low: 'Practical', high: 'Ideas', about: 'what is in front of you or what could be' },
  { id: 'aim', group: 'drive', low: 'Modest goals', high: 'High goals', about: 'how far ahead you aim' },
  { id: 'will', group: 'drive', low: 'Easygoing', high: 'Determined', about: 'how hard you push' },
  { id: 'restless', group: 'drive', low: 'Settled', high: 'Restless', about: 'the need for change' },
  { id: 'self', group: 'self', low: 'Modest', high: 'Self-assured', about: 'the room you take up' },
  { id: 'own', group: 'self', low: 'Traditional', high: 'Independent', about: 'whose rules you follow' },
  { id: 'order', group: 'self', low: 'Loose', high: 'Controlled', about: 'how tightly life is held' },
];

export const GROUPS = { heart: 'Heart', people: 'People', mind: 'Mind', drive: 'Drive', self: 'Self' };

// Families: features that spring from one movement of the hand are not
// independent witnesses, so they share their weight.
export const FAMILIES = {
  slant: 'Slant', size: 'Size', width: 'Letter width', gaps: 'Word spacing', lines: 'Line spacing', upper: 'Upper zone', lower: 'Lower zone',
  middle: 'Middle zone', base: 'Baseline', margin: 'Margins', ink: 'Pressure', form: 'Letter shapes', join: 'Joining', ends: 'First and last strokes',
  oval: 'Ovals', dot: 'i-dots', bar: 't-bars', sign: 'Signature',
};

// p(q) = the value that a share q of real pages stays below.
const p = (q) => ({ p: q });

// A sign is present when its measure lies above/below/between limits.
// soft = how gradually it comes in, as a fraction of a population spread.
const S = (family, m, label, test, more = {}) => ({ family, m, label, ...test, ...more });
const above = (v) => ({ min: v });
const below = (v) => ({ max: v });
const between = (a, b) => ({ min: a, max: b });

export const SIGNS = {
  // slant, Amend & Ruiz's chart: one position per 15 degrees
  slantBack: S('slant', 'slant', 'Leans back', between(-22.5, -7.5), { soft: 3 }),
  slantFarBack: S('slant', 'slant', 'Leans far back', below(-22.5), { soft: 3 }),
  slantUp: S('slant', 'slant', 'Upright', between(-7.5, 7.5), { soft: 3 }),
  slantRight: S('slant', 'slant', 'Leans right', between(7.5, 22.5), { soft: 3 }),
  slantFarRight: S('slant', 'slant', 'Leans well right', between(22.5, 37.5), { soft: 3 }),
  slantExtreme: S('slant', 'slant', 'Leans hard right', above(37.5), { soft: 3 }),
  slantMixed: S('slant', 'slantDrift', 'Lean keeps changing', above(p(0.82))),
  slantSame: S('slant', 'slantDrift', 'Same lean throughout', below(p(0.25))),
  // Baggett's gauge reads the upstroke
  riseFA: S('slant', 'upSlant', 'Upstrokes lean back', below(0), { soft: 4 }),
  riseAB: S('slant', 'upSlant', 'Upstrokes nearly upright', between(0, 25), { soft: 4 }),
  riseBC: S('slant', 'upSlant', 'Upstrokes lean gently', between(25, 37), { soft: 4 }),
  riseCD: S('slant', 'upSlant', 'Upstrokes lean clearly', between(37, 46), { soft: 4 }),
  riseDE: S('slant', 'upSlant', 'Upstrokes lean strongly', between(46, 58), { soft: 4 }),
  riseE: S('slant', 'upSlant', 'Upstrokes lie flat', above(58), { soft: 4 }),

  // size: 3 mm is the copybook norm for small letters
  sizeBig: S('size', 'sizeMm', 'Large letters', above(3.1), { soft: 0.35, icon: 'size' }),
  sizeSmall: S('size', 'sizeMm', 'Small letters', below(2.05), { soft: 0.3, icon: 'size' }),
  sizeTiny: S('size', 'sizeMm', 'Tiny letters', below(1.45), { soft: 0.2, icon: 'size' }),
  sizeVaries: S('middle', 'sizeVar', 'Letter size jumps', above(p(0.8))),
  sizeEven: S('middle', 'sizeVar', 'Even letter size', below(p(0.25))),

  // breadth and closeness
  wideLetters: S('width', 'letterWidth', 'Broad letters', above(p(0.78))),
  slimLetters: S('width', 'letterWidth', 'Narrow letters', below(p(0.22))),
  apart: S('width', 'letterGap', 'Letters stand apart', above(p(0.8))),
  tight: S('width', 'letterGap', 'Letters huddle', below(p(0.2))),
  wordsFar: S('gaps', 'wordGap', 'Wide gaps between words', above(p(0.78))),
  wordsNear: S('gaps', 'wordGap', 'Narrow gaps between words', below(p(0.22))),
  wordsEven: S('gaps', 'wordGapVar', 'Even word gaps', below(p(0.25))),
  wordsUneven: S('gaps', 'wordGapVar', 'Uneven word gaps', above(p(0.82))),
  linesFar: S('lines', 'linePitch', 'Lines far apart', above(p(0.8)), { unlined: true }),
  linesTangled: S('lines', 'tangle', 'Lines tangle', above(p(0.82))),
  linesClear: S('lines', 'tangle', 'Lines stay clear', below(p(0.35))),
  linesEven: S('lines', 'linePitchVar', 'Even line spacing', below(p(0.25)), { unlined: true }),
  linesUneven: S('lines', 'linePitchVar', 'Uneven line spacing', above(p(0.82)), { unlined: true }),

  // upper zone
  upperTall: S('upper', 'upper', 'Tall upper strokes', above(p(0.78))),
  upperShort: S('upper', 'upper', 'Short upper strokes', below(p(0.22))),
  upperLoops: S('upper', 'upperLoop', 'Looped upper strokes', above(p(0.72))),
  upperSticks: S('upper', 'upperLoop', 'Plain upper strokes', below(p(0.25))),
  upperFull: S('upper', 'upperLoopWidth', 'Full upper loops', above(p(0.82))),
  upperRetraced: S('upper', 'upperRetraced', 'Upper strokes retraced', above(p(0.85))),
  // lower zone
  lowerLong: S('lower', 'lower', 'Long lower strokes', above(p(0.78))),
  lowerShort: S('lower', 'lower', 'Short lower strokes', below(p(0.2))),
  lowerLoops: S('lower', 'lowerLoop', 'Looped lower strokes', above(p(0.72))),
  lowerFull: S('lower', 'lowerLoopWidth', 'Wide lower loops', above(p(0.8))),
  lowerSlim: S('lower', 'lowerLoopWidth', 'Slim lower loops', below(p(0.2))),
  lowerSticks: S('lower', 'lowerStick', 'Plain lower strokes', above(p(0.78))),
  lowerLeft: S('lower', 'lowerLeft', 'Tails swing left', above(p(0.82))),
  lowerRight: S('lower', 'lowerRight', 'Tails swing right', above(p(0.86))),
  // balance of the three zones
  middleBig: S('middle', 'zoneMiddle', 'Middle zone leads', above(p(0.8))),
  middleSmall: S('middle', 'zoneMiddle', 'Middle zone is dwarfed', below(p(0.14))),

  // baseline
  lineUp: S('base', 'lineSlope', 'Lines climb', above(1.4), { soft: 0.6 }),
  lineDown: S('base', 'lineSlope', 'Lines sink', below(-1.4), { soft: 0.6 }),
  lineStraight: S('base', 'wobble', 'Steady baseline', below(p(0.28))),
  lineWavy: S('base', 'wobble', 'Wavy baseline', above(p(0.82))),
  lineArch: S('base', 'lineBow', 'Lines arch', above(0.3), { soft: 0.12 }),
  lineDip: S('base', 'lineBow', 'Lines dip and recover', below(-0.3), { soft: 0.12 }),
  lineFan: S('base', 'lineSlopeVar', 'Lines go their own way', above(p(0.85))),

  // margins
  leftWide: S('margin', 'marginLeft', 'Wide left margin', above(0.16), { soft: 0.02 }),
  leftSlim: S('margin', 'marginLeft', 'Thin left margin', below(0.055), { soft: 0.015 }),
  rightWide: S('margin', 'marginRight', 'Wide right margin', above(0.15), { soft: 0.025 }),
  rightSlim: S('margin', 'marginRight', 'Runs to the right edge', below(0.035), { soft: 0.012 }),
  topWide: S('margin', 'marginTop', 'Wide top margin', above(0.15), { soft: 0.025 }),
  topSlim: S('margin', 'marginTop', 'Starts at the very top', below(0.05), { soft: 0.015 }),
  leftGrows: S('margin', 'marginLeftDrift', 'Left margin widens', above(0.03), { soft: 0.01 }),
  leftShrinks: S('margin', 'marginLeftDrift', 'Left margin closes in', below(-0.03), { soft: 0.01 }),
  leftStraight: S('margin', 'marginLeftVar', 'Straight left margin', below(p(0.25))),
  leftRagged: S('margin', 'marginLeftVar', 'Uneven left margin', above(p(0.82))),

  // pressure: seen, never felt, unless the writer tells us
  strokeThick: S('ink', 'nib', 'Thick strokes', above(p(0.8)), { max_w: 0.6 }),
  strokeThin: S('ink', 'nib', 'Thin strokes', below(p(0.2)), { max_w: 0.6 }),
  inkDark: S('ink', 'darkness', 'Dark strokes', above(p(0.82)), { max_w: 0.5 }),
  inkPale: S('ink', 'darkness', 'Pale strokes', below(p(0.18)), { max_w: 0.5 }),
  inkShaded: S('ink', 'shading', 'Line swells and thins', above(p(0.86)), { max_w: 0.6 }),
  ridgesDeep: S('ink', 'ridges', 'Deep ridges on the back', above(0.75), { soft: 0.1 }),
  ridgesNone: S('ink', 'ridges', 'No ridges on the back', below(0.25), { soft: 0.1 }),

  // letter shapes
  round: S('form', 'roundness', 'Rounded turns', above(p(0.78))),
  angular: S('form', 'roundness', 'Angular turns', below(p(0.22))),
  topsRound: S('form', 'topRound', 'Rounded tops on m and n', above(p(0.78))),
  topsPointed: S('form', 'topRound', 'Pointed tops on m and n', below(p(0.22))),
  needles: S('form', 'needle', 'Needle-sharp tops', above(p(0.85))),
  feetPointed: S('form', 'footRound', 'V-shaped feet', below(p(0.2))),
  garland: S('form', 'garland', 'Cup-shaped joins', above(p(0.8))),
  arcade: S('form', 'garland', 'Arch-shaped joins', below(p(0.18))),
  thread: S('form', 'thread', 'Word endings trail off', above(p(0.88))),

  // joining
  joined: S('join', 'joined', 'Letters joined', above(0.72), { soft: 0.08 }),
  halfJoined: S('join', 'joined', 'Partly joined', between(0.35, 0.72), { soft: 0.08 }),
  separate: S('join', 'joined', 'Letters separate', below(0.35), { soft: 0.08 }),

  // first and last strokes
  leadYes: S('ends', 'lead', 'Lead-in strokes', above(p(0.8))),
  leadNo: S('ends', 'lead', 'No lead-in strokes', below(p(0.3))),
  tailLong: S('ends', 'tail', 'Long final strokes', above(p(0.82))),
  tailNone: S('ends', 'tail', 'No final strokes', below(p(0.2))),
  tailUp: S('ends', 'tailUp', 'Endings lift up', above(p(0.82))),
  tailDown: S('ends', 'tailDown', 'Endings drop down', above(p(0.86))),

  // ovals
  ovalOpen: S('oval', 'ovalOpen', 'Open a and o', above(p(0.75))),
  ovalShut: S('oval', 'ovalOpen', 'Closed a and o', below(p(0.3))),
  ovalKnot: S('oval', 'ovalKnot', 'Knotted a and o', above(p(0.86))),
  ovalWide: S('oval', 'ovalWidth', 'Wide a and o', above(p(0.82))),

  // i-dots
  dotClose: S('dot', 'dotHeight', 'Dots close to the stem', below(p(0.25))),
  dotHigh: S('dot', 'dotHeight', 'Dots float high', above(p(0.78))),
  dotOver: S('dot', 'dotOffset', 'Dots right over the stem', between(-0.17, 0.17), { soft: 0.07 }),
  dotRight: S('dot', 'dotOffset', 'Dots fly ahead', above(0.32), { soft: 0.08 }),
  dotLeft: S('dot', 'dotOffset', 'Dots lag behind', below(-0.22), { soft: 0.07 }),
  dotDash: S('dot', 'dotDash', 'Dots are dashes', above(p(0.82))),
  dotRing: S('dot', 'dotRing', 'Dots are circles', above(0.3), { soft: 0.08 }),
  dotFew: S('dot', 'dotRate', 'Many dots missing', below(0.022), { soft: 0.006 }),

  // t-bars
  barTop: S('bar', 'barHeight', 'High t-bars', between(0.82, 1.02), { soft: 0.05 }),
  barOver: S('bar', 'barAbove', 't-bars above the stem', above(0.22), { soft: 0.08 }),
  barMid: S('bar', 'barHeight', 'Middling t-bars', between(0.6, 0.82), { soft: 0.05 }),
  barLow: S('bar', 'barHeight', 'Low t-bars', below(0.57), { soft: 0.05 }),
  barLong: S('bar', 'barLength', 'Long t-bars', above(p(0.8))),
  barShort: S('bar', 'barLength', 'Short t-bars', below(p(0.2))),
  barStrong: S('bar', 'barWeight', 't-bars heavier than the stem', above(p(0.82))),
  barFaint: S('bar', 'barWeight', 't-bars lighter than the stem', below(p(0.18))),
  barUp: S('bar', 'barSlope', 't-bars point up', above(7), { soft: 3 }),
  barDown: S('bar', 'barSlope', 't-bars point down', below(-7), { soft: 3 }),
  barRight: S('bar', 'barSide', 't-bars pull right', above(0.3), { soft: 0.1 }),
  barLeft: S('bar', 'barSide', 't-bars stop on the left', below(-0.3), { soft: 0.1 }),
  barDished: S('bar', 'barBow', 'Saucer-shaped t-bars', below(-0.07), { soft: 0.02 }),
  barBowed: S('bar', 'barBow', 'Arched t-bars', above(0.07), { soft: 0.02 }),
  barMixed: S('bar', 'barVar', 't-bars at every height', above(p(0.85))),

  // signature, when the writer marks it
  signBig: S('sign', 'signSize', 'Signature larger than text', above(1.3), { soft: 0.1 }),
  signSmall: S('sign', 'signSize', 'Signature smaller than text', below(0.85), { soft: 0.07 }),
  signSame: S('sign', 'signSize', 'Signature matches text', between(0.85, 1.3), { soft: 0.08 }),
  signLine: S('sign', 'signLine', 'Underlined signature', above(0.5), { soft: 0.1 }),
  signRight: S('sign', 'signLean', 'Signature leans further right', above(9), { soft: 3 }),
  signLeft: S('sign', 'signLean', 'Signature leans further left', below(-9), { soft: 3 }),
};

// R(features, evidence, what the books say, sources)
// Evidence: trait id with a weight from 1 (a remark) to 3 (a headline rule);
// a minus sign means the low end of the trait.
const R = (when, says, why, src) => ({ when: Array.isArray(when) ? when : [when], says, why, src });

export const RULES = [
  // ---- slant
  R('slantUp', { express: -1.5, order: 1.5, own: 1 }, 'Head before heart; calm, self-controlled judgement', [['AR', 28]]),
  R('slantRight', { express: 1.5, social: 1 }, 'Warm and responsive, still guided by judgement', [['AR', 28], ['D', 20]]),
  R('slantFarRight', { express: 3, social: 2, pace: 0.7 }, 'Openly affectionate, acts on feeling', [['AR', 29], ['D', 20]]),
  R('slantExtreme', { express: 3, steady: -2, order: -1 }, 'Feelings take the wheel; quick to flare', [['AR', 29], ['D', 20]]),
  R('slantBack', { express: -2.5, social: -1.5 }, 'Holds feelings back behind a polished front', [['AR', 30], ['D', 20], ['B', 252]]),
  R('slantFarBack', { express: -3, social: -2 }, 'Keeps feelings well hidden', [['AR', 30], ['D', 20], ['B', 252]]),
  R('slantMixed', { steady: -3, order: -1 }, 'Pulled between head and heart; moods shift', [['AR', 31], ['B', 251]]),
  R('slantSame', { steady: 1.5, order: 1 }, 'Reacts in a predictable, settled way', [['AR', 27]]),
  R('riseFA', { express: -3, social: -1 }, 'Keeps their own counsel', [['B', 62], ['B', 252]]),
  R('riseAB', { express: -2 }, 'Looks at things coolly; rarely shows emotion', [['B', 63]]),
  R('riseBC', { express: 0.7 }, 'Midway between the inward and the outward type', [['B', 63], ['B', 246]]),
  R('riseCD', { express: 2 }, 'Shows affection and keeps a clear head', [['B', 64]]),
  R('riseDE', { express: 3, social: 1 }, 'Very responsive to other people\'s feelings', [['B', 64], ['B', 252]]),
  R('riseE', { express: 3, steady: -1.5 }, 'Led by the heart; impulsive', [['B', 65]]),

  // ---- size
  R('sizeBig', { social: 2.5, self: 2, detail: -1.5 }, 'Wants to be seen and enjoys company', [['AR', 49], ['D', 15], ['B', 90]]),
  R('sizeSmall', { social: -2.5, detail: 2.5, self: -1 }, 'Looks inward, concentrates well, good with detail', [['AR', 50], ['D', 15], ['B', 89]]),
  R('sizeTiny', { social: -1.5, detail: 2 }, 'Can shut the world out and focus', [['B', 248], ['D', 15]]),
  R('sizeVaries', { steady: -2.5, order: -1 }, 'Reactions vary from one moment to the next', [['AR', 50], ['AR', 16]]),
  R('sizeEven', { steady: 2, order: 1.5 }, 'Even temper and staying power', [['AR', 16]]),

  // ---- breadth and closeness of letters
  R('wideLetters', { social: 1.2, self: 1, order: -1 }, 'Gives themselves room to be natural', [['AR', 51]]),
  R('slimLetters', { self: -1.2, order: 1.5, express: -1 }, 'Strict with themselves; a little self-conscious', [['AR', 51]]),
  R('apart', { social: 1.5, giving: 1 }, 'Outgoing, moves toward people', [['AR', 51], ['B', 253]]),
  R('tight', { social: -1.2, giving: -0.8 }, 'Cautious; pulls back into themselves', [['AR', 51]]),
  R(['slimLetters', 'apart'], { social: 1, express: -1 }, 'Seems outgoing, stays careful with feelings', [['AR', 51]]),
  R(['wideLetters', 'tight'], { self: 1.5, giving: -1 }, 'Gives themselves room but crowds others', [['AR', 51]]),

  // ---- words
  R('wordsFar', { space: 3, social: -1.2 }, 'Needs distance and privacy to feel at ease', [['AR', 52]]),
  R('wordsNear', { space: -3, social: 0.8 }, 'Craves contact and closeness', [['AR', 52]]),
  R('wordsFar', { giving: 1 }, 'Open-handed', [['B', 254]]),
  R('wordsEven', { steady: 1, order: 1.5, social: 0.5 }, 'Social maturity and inner organisation', [['AR', 52]]),
  R('wordsUneven', { steady: -1.5, order: -1 }, 'Friendly one minute, withdrawn the next', [['AR', 54]]),
  R(['slimLetters', 'wordsNear'], { space: -1, self: -1 }, 'Leans on others for reassurance', [['AR', 52]]),
  R(['wideLetters', 'wordsFar'], { self: 1.5 }, 'Likes to be noticed', [['AR', 52]]),

  // ---- lines
  R('linesFar', { space: 2, giving: 0.7 }, 'Stands back from the bustle; lavish with paper', [['AR', 53]]),
  R('linesTangled', { order: -2, restless: 2, detail: -0.7 }, 'Too many irons in the fire', [['AR', 53], ['B', 265]]),
  R('linesClear', { order: 1.5, detail: 0.7 }, 'Clear, orderly thinking', [['AR', 52]]),
  R('linesEven', { order: 1.5, steady: 1 }, 'Keeps firm control of the surroundings', [['AR', 53]]),
  R('linesUneven', { order: -1.5, steady: -1 }, 'Little sense of fixed boundaries', [['AR', 54]]),

  // ---- upper zone
  R('upperTall', { ideas: 2.5, aim: 1.5 }, 'Lives in ideas, plans and ideals', [['AR', 11], ['D', 24]]),
  R('upperShort', { ideas: -2.5, aim: -0.7 }, 'Down to earth; trusts what works', [['AR', 11], ['B', 257]]),
  R('upperLoops', { ideas: 1.2, express: 0.7 }, 'Plays with ideas, needs an echo', [['AR', 12], ['B', 255]]),
  R('upperFull', { ideas: 1.2, self: -0.7, express: 1 }, 'Lively imagination that wants reassurance', [['AR', 12], ['D', 27]]),
  R('upperSticks', { ideas: -1, own: 1.5, pace: 1 }, 'Realistic and independent; skips the frills', [['AR', 12]]),
  R('upperRetraced', { express: -1.5, own: -0.7, order: 1 }, 'Holds back new or unconventional ideas', [['AR', 13]]),

  // ---- lower zone
  R('lowerLong', { restless: 2.5, will: 1 }, 'Restless energy; needs change and variety', [['AR', 20], ['B', 256]]),
  R('lowerShort', { restless: -2, ideas: 0.7 }, 'Little pull from physical or material wants', [['AR', 20]]),
  R('lowerFull', { restless: 1.5, social: 1, ideas: 0.5 }, 'Strong physical imagination, trusts easily', [['B', 255], ['AR', 20]]),
  R('lowerSlim', { social: -1.5, space: 1 }, 'Lets few people into the inner circle', [['B', 263]]),
  R('lowerSticks', { own: 2, will: 1, ideas: -1 }, 'Practical, independent, self-directed', [['AR', 21]]),
  R(['lowerSticks', 'lowerLong'], { restless: 1, space: 1 }, 'Restless and on guard', [['AR', 22]]),
  R('lowerLeft', { own: -1.5, aim: -0.7 }, 'Tied to home and the past', [['AR', 33]]),
  R('lowerRight', { giving: 1.5, aim: 1.5, pace: 0.7 }, 'Reaches out to others and to the goal', [['AR', 33]]),

  // ---- balance of zones
  R('middleBig', { ideas: -1.5, self: 1.5, social: 1 }, 'Lives in the here and now', [['AR', 14], ['D', 25]]),
  R('middleSmall', { self: -2, ideas: 1 }, 'Underrates themselves', [['AR', 15]]),

  // ---- baseline
  R('lineUp', { outlook: 3, aim: 1.5 }, 'Buoyant and optimistic', [['AR', 18], ['D', 17], ['B', 258]]),
  R('lineDown', { outlook: -3 }, 'Tired or discouraged at the time of writing', [['AR', 18], ['D', 16]]),
  R('lineStraight', { steady: 2.5, order: 2 }, 'Composed, dependable, perseveres', [['AR', 17], ['B', 259]]),
  R('lineWavy', { steady: -2.5, order: -1.5 }, 'Mood and work rhythm go up and down', [['AR', 18]]),
  R('lineArch', { outlook: 1, will: -1.5 }, 'Starts with enthusiasm, runs out of steam', [['AR', 19]]),
  R('lineDip', { will: 1.5, outlook: 0.7 }, 'Loses interest, then rallies to finish', [['AR', 18]]),
  R('lineFan', { steady: -1.5, order: -1 }, 'Working habits change from hour to hour', [['AR', 18]]),

  // ---- margins
  R('leftWide', { own: 1, space: 0.7, aim: 0.7 }, 'Leaves the past behind; moves with courage', [['AR', 55]]),
  R('leftSlim', { own: -1, giving: -1 }, 'Careful with space; stays near the familiar', [['AR', 55]]),
  R('rightWide', { social: -1.5, outlook: -1, space: 1 }, 'Hesitates before the future; reserved', [['AR', 55]]),
  R('rightSlim', { pace: 1.2, social: 1 }, 'Rushes to meet people and tomorrow', [['AR', 56]]),
  R(['leftWide', 'rightWide'], { space: 1.5, social: -1 }, 'Withdrawn; an eye for colour and form', [['AR', 55]]),
  R(['leftSlim', 'rightSlim'], { giving: -1, space: -1.5 }, 'No barriers between themselves and others', [['AR', 56]]),
  R('topWide', { self: -1, order: 1 }, 'Modest, formal, respectful', [['AR', 56]]),
  R('topSlim', { self: 0.7, order: -1 }, 'Informal and direct', [['AR', 56]]),
  R('leftGrows', { outlook: 1.5, pace: 1.2 }, 'Eager and impatient to get out into the world', [['AR', 56]]),
  R('leftShrinks', { outlook: -1.5, own: -1 }, 'Inner fatigue; holds on to the past', [['AR', 56]]),
  R('leftRagged', { order: -1.5, own: 1 }, 'Defies rules', [['AR', 56]]),
  R('leftStraight', { order: 1.5 }, 'Aware of boundaries; poised', [['AR', 55]]),

  // ---- pressure
  R('ridgesDeep', { depth: 3, will: 2 }, 'Plenty of energy; feelings go deep and last', [['AR', 38], ['B', 53]]),
  R('ridgesNone', { depth: -3, will: -1.5 }, 'Sensitive and tolerant; feelings pass quickly', [['AR', 40], ['B', 54]]),
  R('strokeThick', { depth: 2, express: 0.7 }, 'Vitality; warm and sentimental', [['AR', 42]]),
  R('strokeThin', { depth: -1.5, detail: 1.2 }, 'Precise and intellectual', [['AR', 42]]),
  R('inkDark', { depth: 1.5, will: 1 }, 'A strong impression on paper and on people', [['AR', 38]]),
  R('inkPale', { depth: -1.5, will: -1 }, 'A delicate, impressionable nature', [['AR', 40]]),
  R('inkShaded', { depth: 1, ideas: 0.7 }, 'Responds to colour, light and sound', [['AR', 42]]),

  // ---- letter shapes
  R('round', { social: 1, will: -1.5, pace: -0.7 }, 'Gentle and caring', [['D', 19]]),
  R('angular', { will: 2.5, think: 0.7, giving: -0.7 }, 'Driven, competitive, critical', [['AR', 103], ['D', 19]]),
  R('garland', { social: 1.5, express: 1, giving: 1 }, 'Warm, receptive, wants to be needed', [['AR', 102]]),
  R('arcade', { order: 1.5, own: -1.5, express: -1 }, 'Formal, protective, values tradition', [['AR', 102]]),
  R('thread', { pace: 2, detail: -1.5, own: 0.7 }, 'Curious and hurried; dislikes detail', [['AR', 103], ['AR', 101]]),
  R('topsRound', { pace: -2.5 }, 'Builds knowledge step by step and keeps it', [['B', 81], ['B', 248]]),
  R('topsPointed', { pace: 2, think: 0.7 }, 'Quick, curious, wants to see for themselves', [['B', 83], ['B', 248]]),
  R('needles', { pace: 2 }, 'Sizes things up in an instant', [['B', 85], ['B', 248]]),
  R('feetPointed', { think: 2, detail: 0.7 }, 'Sifts and weighs the facts', [['B', 88], ['B', 246]]),

  // ---- joining
  R('joined', { think: 3, will: 1 }, 'Logical, systematic, sees things through', [['AR', 105]]),
  R('separate', { think: -3, social: -1, own: 1.2 }, 'Trusts instinct over reasoning', [['AR', 108], ['B', 256]]),
  R('halfJoined', { think: -0.6, ideas: 0.7 }, 'Logic with room for spontaneity', [['AR', 107]]),

  // ---- first and last strokes
  R('leadYes', { own: -2.5, pace: -1.2 }, 'Holds to what was learned; warms up before starting', [['AR', 97]]),
  R('leadNo', { own: 2, pace: 1.5 }, 'Goes straight to the point', [['AR', 98]]),
  R('tailLong', { giving: 2.5, social: 0.7 }, 'Generous, considerate, open', [['AR', 100], ['B', 254]]),
  R('tailNone', { giving: -2, own: 1 }, 'Sparing with time and money; self-sufficient', [['AR', 100]]),
  R('tailUp', { aim: 1, self: 0.7, social: 0.7 }, 'Seeks approval or something higher', [['AR', 100], ['B', 249]]),
  R('tailDown', { will: 1.5, own: 0.7 }, 'Mind made up; can be stubborn', [['AR', 101]]),

  // ---- ovals
  R('ovalOpen', { talk: 3, social: 0.7 }, 'Likes to talk', [['AR', 84], ['B', 264], ['D', 65]]),
  R('ovalShut', { talk: -2.5 }, 'Can keep a confidence', [['AR', 84], ['D', 65]]),
  R('ovalKnot', { talk: -2, express: -0.7 }, 'Keeps things back', [['AR', 84], ['B', 261], ['D', 65]]),
  R(['ovalWide', 'ovalShut'], { talk: 0.7, own: 0.7 }, 'Frank when asked', [['B', 254]]),

  // ---- i-dots
  R('dotClose', { detail: 2.5 }, 'Notices everything', [['B', 247]]),
  R('dotHigh', { ideas: 2, detail: -0.7, outlook: 0.7 }, 'Imagination and enthusiasm', [['AR', 121]]),
  R('dotOver', { detail: 1.5, order: 1.5 }, 'Precise and conscientious; good memory', [['AR', 121], ['B', 257]]),
  R('dotRight', { pace: 2, order: -0.7 }, 'Impatient; the mind is already ahead', [['AR', 122]]),
  R('dotLeft', { pace: -1.5, own: -0.7 }, 'Puts things off; careful with new ideas', [['AR', 122]]),
  R('dotDash', { pace: 1.2, steady: -0.7 }, 'Lively wit, or irritation today', [['AR', 122], ['B', 256]]),
  R('dotRing', { own: 1.5, ideas: 0.7 }, 'Wants to be different; a feel for design', [['AR', 122], ['B', 255]]),
  R('dotFew', { detail: -2, order: -1 }, 'Absent-minded about small things', [['AR', 121]]),

  // ---- t-bars
  R('barTop', { aim: 3, self: 1.5 }, 'High goals and the confidence to plan for them', [['AR', 120], ['B', 254]]),
  R('barOver', { aim: 2, ideas: 1.5 }, 'Dreams beyond the practical', [['AR', 120], ['B', 254]]),
  R('barMid', { aim: 0.5, ideas: -0.7 }, 'Practical goals', [['AR', 120], ['B', 254]]),
  R('barLow', { aim: -2.5, self: -1.5 }, 'Sets safe goals', [['AR', 120], ['B', 257]]),
  R('barLong', { will: 2, aim: 1, outlook: 1 }, 'Energy, enthusiasm, boldness', [['AR', 119], ['B', 252]]),
  R('barShort', { will: -1.5, self: -0.7 }, 'Restrained; drive is kept in check', [['AR', 119]]),
  R('barStrong', { will: 2.5 }, 'Strong willpower', [['AR', 119], ['B', 265]]),
  R('barFaint', { will: -2 }, 'Gives way easily; sensitive', [['AR', 119]]),
  R('barUp', { outlook: 2, aim: 1 }, 'Optimism and ambition', [['AR', 119], ['B', 258]]),
  R('barDown', { will: 1.2, outlook: -0.7 }, 'Likes to take charge; argues a point', [['AR', 120], ['B', 250]]),
  R('barRight', { pace: 1.5, order: -0.7 }, 'Impulsive, enthusiastic, quick to fire', [['AR', 120], ['B', 264]]),
  R('barLeft', { pace: -1.5, will: -1 }, 'Puts things off', [['AR', 120], ['B', 260]]),
  R('barDished', { order: -0.8, will: -0.7 }, 'Easily influenced', [['AR', 120]]),
  R('barDished', { order: 0.8 }, 'Practises self-control', [['B', 262]]),
  R('barBowed', { order: 1.5 }, 'Keeps strong wishes in check', [['AR', 120], ['B', 262]]),
  R('barMixed', { aim: -0.7, steady: -1, order: -0.7 }, 'Goals pull in different directions', [['AR', 119]]),

  // ---- signature
  R('signBig', { self: 2.5, aim: 1 }, 'Wants to be recognised', [['AR', 126]]),
  R('signSmall', { self: -2.5, social: -0.7 }, 'More modest than they appear', [['AR', 126]]),
  R('signSame', { steady: 0.7 }, 'The same person in public and in private', [['AR', 126]]),
  R('signLine', { self: 2, own: 0.7 }, 'Self-confidence; relies on themselves', [['AR', 128], ['B', 263]]),
  R('signRight', { express: -0.7, social: 0.7 }, 'A warm front over a private person', [['AR', 127]]),
  R('signLeft', { order: 1 }, 'Holds back in public', [['AR', 126]]),
];

// What could still settle an open question, for the "what would help" list.
export const ASKS = [
  { id: 'ridges', measures: ['ridges'], ask: 'Feel the back of the page', how: 'Run a fingertip over the back. Can you feel the lines you wrote?' },
  { id: 'edges', measures: ['marginLeft', 'marginRight', 'marginTop'], ask: 'Show the whole sheet', how: 'Take the photo again with all four edges of the paper in view.' },
  { id: 'more', measures: ['slantDrift', 'wordGapVar', 'sizeVar', 'barHeight', 'dotHeight', 'dotOffset', 'ovalOpen', 'lower', 'upper'], ask: 'Write more', how: 'Two full paragraphs in your everyday hand give steadier numbers.' },
  { id: 'plain', measures: ['linePitch', 'linePitchVar'], ask: 'Use unlined paper', how: 'Printed lines decide the line spacing for you.' },
  { id: 'sign', measures: ['signSize', 'signLine', 'signLean'], ask: 'Mark your signature', how: 'Sign below the text, then draw a box around it here.' },
];
