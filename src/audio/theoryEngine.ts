import {
  CHORD_PROGRESSIONS,
  DRUM_GROOVES_3_4,
  DRUM_GROOVES_4_4,
  DrumGrooveTemplate,
  HARMONIC_RHYTHMS_4,
  HARMONIC_RHYTHMS_8,
  INTENSE_CHORD_PROGRESSIONS,
  MARKOV_CHORD_TRANSITIONS,
  MOOD_DEFINITIONS,
  NOTE_NAMES,
  PHRASE_RHYTHMS_CALM_32,
  PHRASE_RHYTHMS_INTENSE_32,
  PHRASE_RHYTHMS_MEDIUM_32,
  ProgressionStepTemplate,
  SCALES,
  SONG_STRUCTURES,
  TITLE_ADJECTIVES,
  TITLE_CONNECTORS,
  TITLE_NOUNS,
  TitleAdjectiveEntry,
  TitleConnectorEntry,
  TitleNounEntry,
} from './databases';
import {
  ChordEvent,
  ChordFlavor,
  DrumHitEvent,
  DrumKitPatch,
  GeneratedTrack,
  MoodDefinition,
  MoodId,
  MoodIntensity,
  NoiseRiserEvent,
  NoteEvent,
  OscWaveType,
  ScaleDefinition,
  SectionVariation,
  SongSection,
  SynthEngineMode,
  SynthPatch,
  VariationType,
} from './types';

export function generateRandom19DigitSeed(): string {
  const digits = new Array<number>(19);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(32);
    const nextByte = (() => {
      let idx = buf.length;
      return () => {
        if (idx >= buf.length) {
          crypto.getRandomValues(buf);
          idx = 0;
        }
        return buf[idx++];
      };
    })();

    let b = nextByte();
    while (b >= 252) b = nextByte();
    digits[0] = 1 + (b % 9);

    for (let i = 1; i < 19; i++) {
      let d = nextByte();
      while (d >= 250) d = nextByte();
      digits[i] = d % 10;
    }
  } else {
    digits[0] = 1 + Math.floor(Math.random() * 9);
    for (let i = 1; i < 19; i++) {
      digits[i] = Math.floor(Math.random() * 10);
    }
  }
  return digits.join('');
}

function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

function createRng(seedKey: string) {
  let [a, b, c, d] = cyrb128(seedKey);
  return function next(): number {
    a |= 0;
    b |= 0;
    c |= 0;
    d |= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

type Rng = () => number;

function randRange(rng: Rng, min: number, max: number): number {
  return min + rng() * (max - min);
}

function randInt(rng: Rng, min: number, maxInclusive: number): number {
  return Math.floor(rng() * (maxInclusive - min + 1)) + min;
}

function pick<T>(rng: Rng, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function pickWeightedTitleWord<T extends {moods: readonly string[] | 'universal'}>(
  rng: Rng,
  candidates: readonly T[],
  moodId: MoodId
): T {
  const moodSpecific =
    moodId === 'random'
      ? []
      : candidates.filter((item) => Array.isArray(item.moods) && item.moods.includes(moodId));
  const universal = candidates.filter((item) => item.moods === 'universal');

  if (moodSpecific.length > 0 && rng() < 0.76) {
    return pick(rng, moodSpecific);
  }
  const combined = [...moodSpecific, ...universal];
  if (combined.length > 0) {
    return pick(rng, combined);
  }
  return pick(rng, candidates);
}

function titleWordsConflict(
  a: {word: string; group?: string},
  b: {word: string; group?: string}
): boolean {
  if (a.word.toLowerCase() === b.word.toLowerCase()) return true;
  if (a.group && b.group && a.group === b.group) return true;
  return false;
}

const NON_TANGIBLE_WITH_SUBJECTS = new Set([
  'Echo',
  'Signal',
  'Pulse',
  'Chord',
  'Frequency',
  'Spectrum',
  'Whisper',
  'Heartbeat',
]);

function isConnectorValidForPair(
  conn: TitleConnectorEntry,
  subject: TitleNounEntry,
  target: TitleNounEntry
): boolean {
  if (titleWordsConflict(subject, target)) return false;
  if (!conn.allowedTargetKinds.includes(target.kind)) return false;

  if (conn.requireConcreteSubject) {
    if (subject.kind !== 'place' && subject.kind !== 'object') return false;
    if (NON_TANGIBLE_WITH_SUBJECTS.has(subject.word)) return false;
  }

  if (conn.requireSurface && !target.onSurface) return false;
  if (conn.requireSpatial && !target.spatial) return false;
  if (conn.prep === 'in' && conn.article === 'bare' && target.kind === 'plural' && !target.spatial) {
    return false;
  }

  if (conn.article === 'bare') return Boolean(target.bare);
  if (conn.article === 'the') return !target.noThe;
  if (conn.article === 'indefinite') return Boolean(target.countable);
  return false;
}

function formatConnectorPhrase(
  conn: TitleConnectorEntry,
  nextWordAn: boolean | undefined
): string {
  if (conn.article === 'indefinite') {
    return `${conn.prep} ${nextWordAn ? 'an' : 'a'}`;
  }
  return conn.prep;
}

function generateProceduralEnglishTitle(rng: Rng, moodId: MoodId): string {
  const formRoll = rng();
  const form: 'A_prep_B_A' | 'A_and_A' | 'B_A' | 'B_A_prep_A' | 'A_prep_A' =
    formRoll < 0.25
      ? 'A_prep_B_A'
      : formRoll < 0.42
        ? 'A_and_A'
        : formRoll < 0.60
          ? 'B_A'
          : formRoll < 0.81
            ? 'B_A_prep_A'
            : 'A_prep_A';

  const noun1 = pickWeightedTitleWord<TitleNounEntry>(rng, TITLE_NOUNS, moodId);

  if (form === 'B_A') {
    const validAdjs = TITLE_ADJECTIVES.filter((adj) => !titleWordsConflict(adj, noun1));
    const adj = pickWeightedTitleWord<TitleAdjectiveEntry>(rng, validAdjs, moodId);
    return `${adj.word} ${noun1.word}`;
  }

  if (form === 'A_and_A') {
    const validNouns2 = TITLE_NOUNS.filter((n) => !titleWordsConflict(noun1, n));
    const noun2 = pickWeightedTitleWord<TitleNounEntry>(rng, validNouns2, moodId);
    return `${noun1.word} and ${noun2.word}`;
  }

  // Connector-based forms: A <prep> B A, B A <prep> A, A <prep> A
  const pairCandidates: Array<{conn: TitleConnectorEntry; target: TitleNounEntry}> = [];
  for (const conn of TITLE_CONNECTORS) {
    for (const target of TITLE_NOUNS) {
      if (isConnectorValidForPair(conn, noun1, target)) {
        pairCandidates.push({conn, target});
      }
    }
  }

  // Pick target noun first weighted by mood among reachable targets, then pick a valid connector
  const reachableTargetsMap = new Map<string, TitleNounEntry>();
  for (const item of pairCandidates) {
    reachableTargetsMap.set(item.target.word, item.target);
  }
  const reachableTargets = Array.from(reachableTargetsMap.values());
  const noun2 = pickWeightedTitleWord<TitleNounEntry>(rng, reachableTargets, moodId);

  const validConnectors = pairCandidates
    .filter((item) => item.target.word === noun2.word)
    .map((item) => item.conn);
  const connector = pick(rng, validConnectors);

  if (form === 'A_prep_A') {
    const link = formatConnectorPhrase(connector, noun2.an);
    return `${noun1.word} ${link} ${noun2.word}`;
  }

  if (form === 'B_A_prep_A') {
    const validAdjs = TITLE_ADJECTIVES.filter(
      (adj) => !titleWordsConflict(adj, noun1) && !titleWordsConflict(adj, noun2)
    );
    const adj = pickWeightedTitleWord<TitleAdjectiveEntry>(rng, validAdjs, moodId);
    const link = formatConnectorPhrase(connector, noun2.an);
    return `${adj.word} ${noun1.word} ${link} ${noun2.word}`;
  }

  // form === 'A_prep_B_A'
  const validAdjs = TITLE_ADJECTIVES.filter(
    (adj) => !titleWordsConflict(adj, noun1) && !titleWordsConflict(adj, noun2)
  );
  const adj = pickWeightedTitleWord<TitleAdjectiveEntry>(rng, validAdjs, moodId);
  const link = formatConnectorPhrase(connector, adj.an);
  return `${noun1.word} ${link} ${adj.word} ${noun2.word}`;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiToNoteName(midi: number): string {
  const note = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${note}${octave}`;
}

export function scaleDegreeToMidi(
  rootMidi: number,
  scale: ScaleDefinition,
  degreeIndex: number,
  octaveOffset = 0
): number {
  const len = scale.intervals.length;
  const octShift = Math.floor(degreeIndex / len);
  const wrapped = ((degreeIndex % len) + len) % len;
  return rootMidi + (octShift + octaveOffset) * 12 + scale.intervals[wrapped];
}

function buildChordMidi(
  rootMidi: number,
  scale: ScaleDefinition,
  degree: number,
  flavor: ChordFlavor,
  octaveMidiBase: number
): {notes: number[]; symbol: string} {
  const base = octaveMidiBase + (rootMidi % 12);
  const root = scaleDegreeToMidi(base, scale, degree);
  const third = scaleDegreeToMidi(base, scale, degree + 2);
  const fifth = scaleDegreeToMidi(base, scale, degree + 4);
  const seventh = scaleDegreeToMidi(base, scale, degree + 6);
  const second = scaleDegreeToMidi(base, scale, degree + 1);
  const fourth = scaleDegreeToMidi(base, scale, degree + 3);
  const ninth = scaleDegreeToMidi(base, scale, degree + 8);

  let rawNotes: number[];
  let suffix = '';

  switch (flavor) {
    case 'power':
      rawNotes = [root, fifth, root + 12];
      suffix = '5';
      break;
    case 'wide_power':
      rawNotes = [root - 12, fifth - 12, root, fifth, root + 12];
      suffix = '5(wide)';
      break;
    case '9':
      rawNotes = [root - 12, root, third, fifth, seventh, ninth];
      suffix = '9';
      break;
    case 'wide_sus4':
      rawNotes = [root - 12, fifth - 12, root, fourth, fifth, root + 12];
      suffix = 'sus4(wide)';
      break;
    case 'sus2':
      rawNotes = [root, second, fifth];
      suffix = 'sus2';
      break;
    case 'sus4':
      rawNotes = [root, fourth, fifth];
      suffix = 'sus4';
      break;
    case '7':
      rawNotes = [root, third, fifth, seventh];
      suffix = '7';
      break;
    case 'add9':
      rawNotes = [root, third, fifth, ninth];
      suffix = 'add9';
      break;
    case 'triad':
    default:
      rawNotes = [root, third, fifth];
      break;
  }

  const rootName = NOTE_NAMES[((root % 12) + 12) % 12];
  const thirdInterval = (((third - root) % 12) + 12) % 12;
  const fifthInterval = (((fifth - root) % 12) + 12) % 12;
  const seventhInterval = (((seventh - root) % 12) + 12) % 12;
  let quality = '';
  if (
    flavor !== 'power' &&
    flavor !== 'wide_power' &&
    flavor !== 'sus2' &&
    flavor !== 'sus4' &&
    flavor !== 'wide_sus4'
  ) {
    if (thirdInterval === 3 && fifthInterval === 6) quality = 'dim';
    else if (thirdInterval === 3) quality = 'm';
    else if (thirdInterval === 4 && fifthInterval === 8) quality = 'aug';
  }
  if (flavor === '7' && seventhInterval === 11) {
    suffix = 'maj7';
  }

  return {
    notes: rawNotes,
    symbol: `${rootName}${quality}${suffix}`,
  };
}

function applyVoiceLeading(prevNotes: number[] | null, targetNotes: number[]): number[] {
  if (!prevNotes || prevNotes.length === 0) {
    return targetNotes.map((n) => (n > 76 ? n - 12 : n < 46 ? n + 12 : n));
  }
  const prevCenter = prevNotes.reduce((a, b) => a + b, 0) / prevNotes.length;
  return targetNotes.map((n) => {
    // Keep wide bass-register voicings grounded if target is < 48
    if (n < 46) return n;
    let best = n;
    let bestDist = Math.abs(n - prevCenter);
    for (const shift of [-12, 12]) {
      const candidate = n + shift;
      if (candidate >= 48 && candidate <= 79) {
        const d = Math.abs(candidate - prevCenter);
        if (d < bestDist) {
          bestDist = d;
          best = candidate;
        }
      }
    }
    return best;
  });
}

// ---------------------------------------------------------------------------
// 1. MOOD-WEIGHTED PROCEDURAL INSTRUMENT GENERATORS
// ---------------------------------------------------------------------------

function generateDrumKitPatch(
  rng: Rng,
  rootMidi: number,
  scale: ScaleDefinition,
  intensity: MoodIntensity
): DrumKitPatch {
  const calmKits = [
    {name: 'Miękki Zestaw Pokojowy', character: 'delikatna stopa i ciepły przytłumiony szum'},
    {name: 'Minimalistyczny Klik', character: 'lekkie mikro-impulsy i miękkie hi-haty'},
    {name: 'Kosmiczny Lo-Fi Kit', character: 'zaokrąglone tomy i sypki szum'},
  ];
  const mediumKits = [
    {name: 'Ciepły Indie Studio', character: 'zrównoważona dynamika i naturalny pogłos'},
    {name: 'Analog Punch 808', character: 'głęboka stopa i chrupki werbel'},
    {name: 'Surowy Electro 909', character: 'jasny atak i metaliczne talerze FM'},
  ];
  const intenseKits = [
    {name: 'Industrialny Przester', character: 'ciężka nasycona stopa i ostry werbel'},
    {name: 'Wojenne Kotły i Blachy', character: 'potężne niskie tomy i szeroki crash'},
    {name: 'FM Percussive Assault', character: 'agresywne alikwoty FM i twardy transient'},
  ];

  const pool =
    intensity === 'calm'
      ? calmKits
      : intensity === 'intense' || intensity === 'chase'
        ? intenseKits
        : mediumKits;
  const arch = pick(rng, pool);

  // Tune toms strictly to scale degrees (I, III, V of active scale) in low-mid tom register
  let tomRootMidi = scaleDegreeToMidi(rootMidi - 12, scale, 0);
  while (tomRootMidi > 46) tomRootMidi -= 12;
  while (tomRootMidi < 34) tomRootMidi += 12;
  const tomLowHz = midiToFreq(tomRootMidi);
  const tomMidHz = midiToFreq(scaleDegreeToMidi(tomRootMidi, scale, 2));
  const tomHighHz = midiToFreq(scaleDegreeToMidi(tomRootMidi, scale, 4));

  const distBoost = intensity === 'intense' ? 0.2 : intensity === 'calm' ? 0 : 0.08;

  const lofiCutoff =
    (intensity === 'calm' && rng() > 0.65) || (intensity === 'medium' && rng() > 0.85)
      ? randRange(rng, 2800, 5200)
      : undefined;

  return {
    name: arch.name,
    character: arch.character,
    roomReverb:
      intensity === 'calm'
        ? randRange(rng, 0.16, 0.36)
        : intensity === 'chase'
          ? randRange(rng, 0.04, 0.16)
          : randRange(rng, 0.1, 0.28),
    lofiCutoff,
    kick: {
      label: 'Stopa (Kick)',
      wave: pick(rng, ['sine', 'triangle'] as OscWaveType[]),
      startFreq:
        intensity === 'intense'
          ? randRange(rng, 140, 260)
          : intensity === 'calm'
            ? randRange(rng, 85, 130)
            : randRange(rng, 110, 210),
      endFreq: randRange(rng, 34, 56),
      pitchDecay: randRange(rng, 0.025, 0.1),
      ampDecay: intensity === 'chase' ? randRange(rng, 0.12, 0.24) : randRange(rng, 0.2, 0.48),
      noiseMix: randRange(rng, 0.02, 0.22),
      noiseFilterType: 'bandpass',
      noiseFilterFreq: randRange(rng, 1000, 3800),
      noiseFilterQ: 1.5,
      distortion: Math.min(0.65, randRange(rng, 0.02, 0.38) + distBoost),
      metallicMix: 0,
      metallicBaseFreq: 0,
      gain: intensity === 'calm' ? 0.72 : 0.94,
    },
    snare: {
      label: 'Werbel (Snare)',
      wave: pick(rng, ['triangle', 'sine', 'square'] as OscWaveType[]),
      startFreq: randRange(rng, 160, 310),
      endFreq: randRange(rng, 95, 180),
      pitchDecay: randRange(rng, 0.018, 0.07),
      ampDecay: intensity === 'chase' ? randRange(rng, 0.08, 0.17) : randRange(rng, 0.12, 0.3),
      noiseMix: randRange(rng, 0.4, 0.88),
      noiseFilterType: pick(rng, ['bandpass', 'highpass'] as const),
      noiseFilterFreq: randRange(rng, 1200, 4400),
      noiseFilterQ: randRange(rng, 0.6, 2.4),
      distortion: Math.min(0.5, randRange(rng, 0.0, 0.25) + distBoost),
      metallicMix: randRange(rng, 0, 0.25),
      metallicBaseFreq: randRange(rng, 280, 580),
      clapLayer: intensity !== 'calm' && rng() > 0.5,
      gain: intensity === 'calm' ? 0.48 : 0.7,
    },
    tomLow: {
      label: 'Tom niski',
      wave: pick(rng, ['sine', 'triangle'] as OscWaveType[]),
      startFreq: tomLowHz * randRange(rng, 1.7, 2.2),
      endFreq: tomLowHz,
      pitchDecay: randRange(rng, 0.04, 0.1),
      ampDecay: intensity === 'intense' ? randRange(rng, 0.24, 0.46) : randRange(rng, 0.14, 0.34),
      noiseMix: randRange(rng, 0.03, 0.14),
      noiseFilterType: 'lowpass',
      noiseFilterFreq: 950,
      noiseFilterQ: 1,
      distortion: distBoost,
      metallicMix: 0,
      metallicBaseFreq: 0,
      gain: intensity === 'intense' ? 0.78 : 0.64,
    },
    tomMid: {
      label: 'Tom średni',
      wave: pick(rng, ['sine', 'triangle'] as OscWaveType[]),
      startFreq: tomMidHz * randRange(rng, 1.6, 2.1),
      endFreq: tomMidHz,
      pitchDecay: randRange(rng, 0.03, 0.08),
      ampDecay: randRange(rng, 0.14, 0.3),
      noiseMix: randRange(rng, 0.03, 0.14),
      noiseFilterType: 'bandpass',
      noiseFilterFreq: 1200,
      noiseFilterQ: 1,
      distortion: distBoost * 0.8,
      metallicMix: 0,
      metallicBaseFreq: 0,
      gain: intensity === 'intense' ? 0.72 : 0.62,
    },
    tomHigh: {
      label: 'Tom wysoki',
      wave: pick(rng, ['sine', 'triangle'] as OscWaveType[]),
      startFreq: tomHighHz * randRange(rng, 1.6, 2.0),
      endFreq: tomHighHz,
      pitchDecay: randRange(rng, 0.025, 0.07),
      ampDecay: randRange(rng, 0.11, 0.25),
      noiseMix: randRange(rng, 0.04, 0.15),
      noiseFilterType: 'bandpass',
      noiseFilterFreq: 1650,
      noiseFilterQ: 1.2,
      distortion: distBoost * 0.6,
      metallicMix: 0,
      metallicBaseFreq: 0,
      gain: 0.6,
    },
    hihatClosed: {
      label: 'Hi-Hat zamknięty',
      wave: 'square',
      startFreq: 320,
      endFreq: 280,
      pitchDecay: 0.01,
      ampDecay: intensity === 'chase' ? randRange(rng, 0.022, 0.055) : randRange(rng, 0.035, 0.09),
      noiseMix: randRange(rng, 0.45, 0.9),
      noiseFilterType: 'highpass',
      noiseFilterFreq: randRange(rng, 5500, 10600),
      noiseFilterQ: randRange(rng, 0.7, 2.2),
      distortion: 0.05,
      metallicMix: randRange(rng, 0.2, 0.7),
      metallicBaseFreq: randRange(rng, 250, 540),
      gain: intensity === 'calm' ? 0.22 : 0.35,
    },
    hihatOpen: {
      label: 'Hi-Hat otwarty',
      wave: 'square',
      startFreq: 340,
      endFreq: 300,
      pitchDecay: 0.02,
      ampDecay: randRange(rng, 0.18, 0.48),
      noiseMix: randRange(rng, 0.5, 0.88),
      noiseFilterType: 'highpass',
      noiseFilterFreq: randRange(rng, 4900, 9000),
      noiseFilterQ: randRange(rng, 0.8, 2.0),
      distortion: 0.05,
      metallicMix: randRange(rng, 0.3, 0.72),
      metallicBaseFreq: randRange(rng, 260, 510),
      gain: intensity === 'calm' ? 0.24 : 0.36,
    },
    crash: {
      label: 'Talerz Crash',
      wave: 'square',
      startFreq: 420,
      endFreq: 390,
      pitchDecay: 0.05,
      ampDecay: randRange(rng, 0.7, 1.8),
      noiseMix: randRange(rng, 0.6, 0.92),
      noiseFilterType: 'highpass',
      noiseFilterFreq: randRange(rng, 3800, 7200),
      noiseFilterQ: 0.7,
      distortion: 0.08,
      metallicMix: randRange(rng, 0.35, 0.8),
      metallicBaseFreq: randRange(rng, 210, 430),
      gain: intensity === 'calm' ? 0.22 : 0.4,
    },
  };
}

function generateBassPatch(rng: Rng, intensity: MoodIntensity): SynthPatch {
  interface BassPreset {
    name: string;
    archetype: string;
    mode: SynthEngineMode;
    wave: OscWaveType;
    subWave: OscWaveType;
    subMix: number;
    subSemitones: number;
    detune: [number, number];
    fmRatio: number;
    fmDepth: [number, number];
    attack: [number, number];
    decay: [number, number];
    sustain: [number, number];
    release: [number, number];
    cutoff: [number, number];
    res: [number, number];
    envDepth: [number, number];
    pitchEnv: [number, number];
    sat: [number, number];
    glideSec?: number;
  }

  const calmBasses: BassPreset[] = [
    {
      name: 'Głęboki Sub-Sine',
      archetype: 'Ciepły fundament subbasowy bez ostrości',
      mode: 'subtractive',
      wave: 'sine',
      subWave: 'triangle',
      subMix: 0.45,
      subSemitones: -12,
      detune: [0, 4],
      fmRatio: 1,
      fmDepth: [0, 10],
      attack: [0.012, 0.04],
      decay: [0.22, 0.45],
      sustain: [0.6, 0.88],
      release: [0.14, 0.28],
      cutoff: [220, 460],
      res: [0.7, 1.8],
      envDepth: [140, 450],
      pitchEnv: [0, 3],
      sat: [0.02, 0.12],
    },
    {
      name: 'Szarpany Kontrabas Synth',
      archetype: 'Drewniany miękki atak i naturalne wybrzmienie',
      mode: 'pluck_perc',
      wave: pick(rng, ['triangle', 'hollow'] as OscWaveType[]),
      subWave: 'sine',
      subMix: 0.5,
      subSemitones: 0,
      detune: [4, 10],
      fmRatio: 1,
      fmDepth: [0, 15],
      attack: [0.006, 0.02],
      decay: [0.18, 0.38],
      sustain: [0.12, 0.32],
      release: [0.12, 0.26],
      cutoff: [340, 750],
      res: [1.1, 2.5],
      envDepth: [400, 1100],
      pitchEnv: [2, 6],
      sat: [0.05, 0.18],
    },
    {
      name: '808 Sub-Glide',
      archetype: 'Głęboki sinus 808 z płynnym prześlizgiem wysokości',
      mode: 'subtractive',
      wave: 'sine',
      subWave: 'triangle',
      subMix: 0.3,
      subSemitones: 0,
      detune: [0, 3],
      fmRatio: 1,
      fmDepth: [0, 6],
      attack: [0.004, 0.01],
      decay: [0.55, 1.05],
      sustain: [0.42, 0.65],
      release: [0.2, 0.35],
      cutoff: [700, 1200],
      res: [0.7, 1.2],
      envDepth: [100, 350],
      pitchEnv: [4, 9],
      sat: [0.08, 0.22],
      glideSec: randRange(rng, 0.045, 0.11),
    },
  ];

  const intenseBasses: BassPreset[] = [
    {
      name: 'Potężny Reese Power Bass',
      archetype: 'Najniższa sub-oktawa + mocno przesterowane piły z portamento',
      mode: 'pwm_chorus',
      wave: 'sawtooth',
      subWave: 'sawtooth',
      subMix: 0.9,
      subSemitones: -12,
      detune: [24, 42],
      fmRatio: 1,
      fmDepth: [0, 15],
      attack: [0.008, 0.03],
      decay: [0.25, 0.55],
      sustain: [0.75, 0.95],
      release: [0.14, 0.3],
      cutoff: [420, 960],
      res: [2.0, 4.5],
      envDepth: [700, 1800],
      pitchEnv: [0, 0],
      sat: [0.35, 0.72],
      glideSec: rng() > 0.4 ? randRange(rng, 0.03, 0.075) : undefined,
    },
    {
      name: 'Kwaśny Acid 303',
      archetype: 'Wysoki rezonans i agresywne przemiatanie filtra',
      mode: 'acid_lead',
      wave: 'sawtooth',
      subWave: 'square',
      subMix: 0.45,
      subSemitones: -12,
      detune: [6, 18],
      fmRatio: 1,
      fmDepth: [0, 10],
      attack: [0.003, 0.01],
      decay: [0.1, 0.24],
      sustain: [0.25, 0.55],
      release: [0.05, 0.14],
      cutoff: [200, 480],
      res: [5.5, 10.5],
      envDepth: [1600, 3600],
      pitchEnv: [0, 0],
      sat: [0.3, 0.68],
      glideSec: randRange(rng, 0.025, 0.06),
    },
    {
      name: 'Metaliczny Slap FM',
      archetype: 'Perkusyjny bas FM o szklistym uderzeniu struny',
      mode: 'fm_bell',
      wave: 'sine',
      subWave: 'square',
      subMix: 0.42,
      subSemitones: -12,
      detune: [3, 10],
      fmRatio: pick(rng, [2, 3, 4]),
      fmDepth: [140, 320],
      attack: [0.002, 0.008],
      decay: [0.12, 0.26],
      sustain: [0.35, 0.65],
      release: [0.06, 0.14],
      cutoff: [850, 2100],
      res: [1.2, 3.2],
      envDepth: [800, 1900],
      pitchEnv: [3, 8],
      sat: [0.16, 0.42],
    },
    {
      name: 'Sprężysty Funk 16-th Bass',
      archetype: 'Krótki, rezonansowy atak i dynamiczne otwarcie filtra',
      mode: 'subtractive',
      wave: pick(rng, ['sawtooth', 'square', 'bright'] as OscWaveType[]),
      subWave: 'sine',
      subMix: 0.55,
      subSemitones: -12,
      detune: [4, 12],
      fmRatio: 1,
      fmDepth: [0, 12],
      attack: [0.003, 0.009],
      decay: [0.07, 0.15],
      sustain: [0.12, 0.35],
      release: [0.06, 0.12],
      cutoff: [320, 680],
      res: [2.4, 6.2],
      envDepth: [1400, 3200],
      pitchEnv: [2, 5],
      sat: [0.18, 0.44],
    },
  ];

  const pool =
    intensity === 'calm'
      ? calmBasses
      : intensity === 'intense' || intensity === 'chase'
        ? intenseBasses
        : [...calmBasses, ...intenseBasses];
  const modePick = pick(rng, pool);

  return {
    name: modePick.name,
    archetype: modePick.archetype,
    mode: modePick.mode,
    wave: modePick.wave,
    subWave: modePick.subWave,
    subMix: modePick.subMix,
    subSemitones: modePick.subSemitones,
    detuneCents: randRange(rng, modePick.detune[0], modePick.detune[1]),
    fmRatio: modePick.fmRatio,
    fmDepth: randRange(rng, modePick.fmDepth[0], modePick.fmDepth[1]),
    ringModFreqRatio: 0,
    glideSec: modePick.glideSec,
    attack: randRange(rng, modePick.attack[0], modePick.attack[1]),
    decay: randRange(rng, modePick.decay[0], modePick.decay[1]),
    sustain: randRange(rng, modePick.sustain[0], modePick.sustain[1]),
    release: randRange(rng, modePick.release[0], modePick.release[1]),
    filterType: 'lowpass',
    filterCutoff: randRange(rng, modePick.cutoff[0], modePick.cutoff[1]),
    filterResonance: randRange(rng, modePick.res[0], modePick.res[1]),
    filterEnvDepth: randRange(rng, modePick.envDepth[0], modePick.envDepth[1]),
    filterDecay: randRange(rng, 0.08, 0.28),
    pitchEnvSemitones:
      modePick.pitchEnv[1] > 0 ? randRange(rng, modePick.pitchEnv[0], modePick.pitchEnv[1]) : 0,
    pitchEnvDecay: 0.016,
    attackNoiseMix: modePick.mode === 'pluck_perc' ? randRange(rng, 0.08, 0.22) : 0,
    attackNoiseFreq: 1400,
    vibratoRate: 0,
    vibratoDepth: 0,
    tremoloRate: 0,
    tremoloDepth: 0,
    delayTimeBeats: 0.5,
    delayFeedback: 0.14,
    delayMix: intensity === 'intense' ? 0 : rng() > 0.72 ? randRange(rng, 0.06, 0.15) : 0,
    reverbMix: intensity === 'calm' ? randRange(rng, 0.06, 0.18) : randRange(rng, 0.02, 0.1),
    saturation: randRange(rng, modePick.sat[0], modePick.sat[1]),
    stereoWidth: modePick.mode === 'pwm_chorus' ? 0.55 : randRange(rng, 0.05, 0.25),
    registerShiftOctaves: 0,
  };
}

function generatePadPatch(rng: Rng, intensity: MoodIntensity): SynthPatch {
  const presets = [
    {
      name: 'Niebiański Chór Unison',
      archetype: 'Szerokie rozstrojone piły z długim narastaniem',
      mode: 'pwm_chorus' as SynthEngineMode,
      wave: 'sawtooth' as OscWaveType,
      subWave: 'triangle' as OscWaveType,
      subMix: 0.55,
      subSemitones: pick(rng, [0, 12]),
      detune: [18, 38],
      fmRatio: 1,
      fmDepth: [0, 12],
      ringMod: 0,
      attack: intensity === 'intense' || intensity === 'chase' ? [0.02, 0.09] : [0.22, 0.58],
      decay: [0.45, 0.95],
      sustain: [0.65, 0.9],
      release: [0.55, 1.15],
      filterType: 'lowpass' as const,
      cutoff: [850, 2100],
      res: [0.8, 2.2],
      envDepth: [250, 850],
      reverb: [0.35, 0.65],
      delayMix: [0.16, 0.34],
    },
    {
      name: 'Szklane Dzwony FM Pad',
      archetype: 'Krystaliczne alikwoty FM (w tym DX7 x14) zawieszone w przestrzeni',
      mode: 'fm_bell' as SynthEngineMode,
      wave: 'sine' as OscWaveType,
      subWave: 'sine' as OscWaveType,
      subMix: 0.4,
      subSemitones: 12,
      detune: [6, 16],
      fmRatio: pick(rng, [1, 2, 3, 14]),
      fmDepth: [45, 145],
      ringMod: 0,
      attack: [0.02, 0.16],
      decay: [0.5, 1.05],
      sustain: [0.35, 0.68],
      release: [0.5, 1.1],
      filterType: 'lowpass' as const,
      cutoff: [1800, 4800],
      res: [0.7, 1.8],
      envDepth: [400, 1200],
      reverb: [0.4, 0.7],
      delayMix: [0.22, 0.4],
    },
    {
      name: 'Organy Katedralne (Harmoniczne)',
      archetype: 'Fala organowa z szeregiem alikwotów i szybką reakcją',
      mode: 'organ_additive' as SynthEngineMode,
      wave: pick(rng, ['organ', 'triangle'] as OscWaveType[]),
      subWave: 'sawtooth' as OscWaveType,
      subMix: 0.55,
      subSemitones: pick(rng, [-12, 0, 12]),
      detune: [6, 16],
      fmRatio: 1,
      fmDepth: [0, 15],
      ringMod: 0,
      attack: [0.008, 0.035],
      decay: [0.25, 0.55],
      sustain: [0.7, 0.92],
      release: [0.32, 0.72],
      filterType: 'lowpass' as const,
      cutoff: [1200, 2900],
      res: [0.8, 2.2],
      envDepth: [300, 900],
      reverb: [0.35, 0.62],
      delayMix: [0.12, 0.26],
    },
    {
      name: 'Elektryczne Piany Rhodes',
      archetype: 'Miękki atak dzwonkowy z subtelnym tremolo',
      mode: 'fm_bell' as SynthEngineMode,
      wave: 'sine' as OscWaveType,
      subWave: 'triangle' as OscWaveType,
      subMix: 0.45,
      subSemitones: 0,
      detune: [4, 12],
      fmRatio: 2,
      fmDepth: [25, 85],
      ringMod: 0,
      attack: [0.005, 0.02],
      decay: [0.35, 0.7],
      sustain: [0.3, 0.58],
      release: [0.3, 0.65],
      filterType: 'lowpass' as const,
      cutoff: [1400, 3200],
      res: [0.7, 1.5],
      envDepth: [500, 1400],
      reverb: [0.26, 0.48],
      delayMix: [0.16, 0.32],
    },
    {
      name: 'Smyczki Bojowe / Brass Pad',
      archetype: 'Nasycone fale piłokształtne z dynamicznym filtrem',
      mode: 'subtractive' as SynthEngineMode,
      wave: 'sawtooth' as OscWaveType,
      subWave: 'sawtooth' as OscWaveType,
      subMix: 0.7,
      subSemitones: -12,
      detune: [16, 30],
      fmRatio: 1,
      fmDepth: [0, 12],
      ringMod: 0,
      attack: intensity === 'intense' ? [0.015, 0.07] : [0.14, 0.38],
      decay: [0.3, 0.7],
      sustain: [0.65, 0.88],
      release: [0.4, 0.85],
      filterType: intensity === 'intense' ? ('lowpass' as const) : ('bandpass' as const),
      cutoff: [900, 2200],
      res: [1.2, 2.8],
      envDepth: [600, 1500],
      reverb: [0.32, 0.58],
      delayMix: [0.14, 0.28],
    },
    {
      name: 'Drewniany Pad Harmoniczny',
      archetype: 'Ciepłe nieparzyste lub nosowe widmo harmoniczne',
      mode: 'subtractive' as SynthEngineMode,
      wave: pick(rng, ['hollow', 'nasal'] as OscWaveType[]),
      subWave: 'triangle' as OscWaveType,
      subMix: 0.45,
      subSemitones: 0,
      detune: [8, 18],
      fmRatio: 1,
      fmDepth: [0, 10],
      ringMod: 0,
      attack: [0.08, 0.28],
      decay: [0.35, 0.75],
      sustain: [0.6, 0.86],
      release: [0.42, 0.9],
      filterType: 'lowpass' as const,
      cutoff: [1100, 2600],
      res: [0.8, 1.9],
      envDepth: [300, 950],
      reverb: [0.32, 0.58],
      delayMix: [0.18, 0.34],
    },
  ];

  // Bias pad selection by intensity
  const p =
    intensity === 'intense'
      ? pick(rng, [presets[0], presets[2], presets[4]])
      : intensity === 'calm'
        ? pick(rng, [presets[0], presets[1], presets[3], presets[5]])
        : pick(rng, presets);

  return {
    name: p.name,
    archetype: p.archetype,
    mode: p.mode,
    wave: p.wave,
    subWave: p.subWave,
    subMix: p.subMix,
    subSemitones: p.subSemitones,
    detuneCents: randRange(rng, p.detune[0], p.detune[1]),
    fmRatio: p.fmRatio,
    fmDepth: randRange(rng, p.fmDepth[0], p.fmDepth[1]),
    ringModFreqRatio: p.ringMod,
    attack: randRange(rng, p.attack[0], p.attack[1]),
    decay: randRange(rng, p.decay[0], p.decay[1]),
    sustain: randRange(rng, p.sustain[0], p.sustain[1]),
    release: randRange(rng, p.release[0], p.release[1]),
    filterType: p.filterType,
    filterCutoff: randRange(rng, p.cutoff[0], p.cutoff[1]),
    filterResonance: randRange(rng, p.res[0], p.res[1]),
    filterEnvDepth: randRange(rng, p.envDepth[0], p.envDepth[1]),
    filterDecay: randRange(rng, 0.3, 0.85),
    pitchEnvSemitones: 0,
    pitchEnvDecay: 0.02,
    attackNoiseMix: p.mode === 'subtractive' && rng() > 0.6 ? 0.06 : 0,
    attackNoiseFreq: 2200,
    vibratoRate: randRange(rng, 2.8, 5.4),
    vibratoDepth: randRange(rng, 3, 12),
    tremoloRate: rng() > 0.45 ? randRange(rng, 2.0, 5.2) : 0,
    tremoloDepth: randRange(rng, 0.08, 0.26),
    delayTimeBeats: pick(rng, [0.5, 0.75, 1.0]),
    delayFeedback: randRange(rng, 0.24, 0.46),
    delayMix: randRange(rng, p.delayMix[0], p.delayMix[1]),
    reverbMix: randRange(rng, p.reverb[0], p.reverb[1]),
    saturation: intensity === 'intense' ? randRange(rng, 0.1, 0.28) : randRange(rng, 0.02, 0.14),
    stereoWidth: randRange(rng, 0.55, 0.95),
    registerShiftOctaves: 0,
  };
}

function generateMelodyPatch(rng: Rng, intensity: MoodIntensity): SynthPatch {
  const customHarmonics = Array.from({length: 8}, (_, i) =>
    Number((randRange(rng, 0.12, 1.0) / (i + 1)).toFixed(2))
  );
  const customOrStdWave = (): OscWaveType =>
    pick(rng, ['sawtooth', 'square', 'triangle', 'organ', 'hollow', 'bright', 'nasal', 'custom_harmonic'] as OscWaveType[]);

  const presets = [
    {
      id: 'fm_bell',
      name: 'Dzwonki FM / Marimba',
      archetype: 'Krystaliczna synteza FM (harmoniczna lub dzwonkowa) o czystym wybrzmieniu',
      mode: 'fm_bell' as SynthEngineMode,
      wave: 'sine' as OscWaveType,
      subWave: 'sine' as OscWaveType,
      subMix: randRange(rng, 0.15, 0.4),
      subSemitones: pick(rng, [0, 12]),
      detune: [2, 8],
      fmRatio: pick(rng, [1, 2, 3, 4, 2.76, 3.5, 5.4, 7.2]),
      fmDepth: [180, 520],
      ringMod: 0,
      attack: [0.002, 0.008],
      decay: [0.16, 0.48],
      sustain: [0.02, 0.18],
      release: [0.22, 0.72],
      filterType: 'lowpass' as const,
      cutoff: [2400, 7200],
      res: [0.7, 1.8],
      envDepth: [600, 1800],
      pitchEnv: [0, 4],
      pitchEnvDecay: 0.014,
      noiseMix: [0.04, 0.14],
      noiseFreq: 3600,
      vibDepth: [0, 6],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.02, 0.14],
      reg: pick(rng, [0, 1]),
    },
    {
      id: 'harp',
      name: 'Szarpana Harfa / Pluck',
      archetype: 'Ostry impuls wysokości i szum struny przy ataku',
      mode: 'pluck_perc' as SynthEngineMode,
      wave: rng() > 0.55 ? customOrStdWave() : pick(rng, ['triangle', 'sawtooth'] as OscWaveType[]),
      subWave: 'sine' as OscWaveType,
      subMix: 0.35,
      subSemitones: 0,
      detune: [4, 14],
      fmRatio: 1,
      fmDepth: [0, 25],
      ringMod: 0,
      attack: [0.002, 0.007],
      decay: [0.11, 0.28],
      sustain: [0.02, 0.14],
      release: [0.15, 0.38],
      filterType: 'lowpass' as const,
      cutoff: [800, 2200],
      res: [1.6, 4.2],
      envDepth: [1800, 4200],
      pitchEnv: [5, 14],
      pitchEnvDecay: 0.015,
      noiseMix: [0.14, 0.34],
      noiseFreq: 2800,
      vibDepth: [0, 5],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.04, 0.22],
      reg: pick(rng, [0, 1]),
    },
    {
      id: 'flute',
      name: 'Flet / Instrument Dęty',
      archetype: 'Szum oddechu na początku nuty, miękki atak i wibrato',
      mode: 'warm_woodwind' as SynthEngineMode,
      wave: pick(rng, ['triangle', 'hollow'] as OscWaveType[]),
      subWave: 'sine' as OscWaveType,
      subMix: 0.45,
      subSemitones: pick(rng, [0, 12]),
      detune: [2, 7],
      fmRatio: 1,
      fmDepth: [8, 32],
      ringMod: 0,
      attack: [0.045, 0.13],
      decay: [0.18, 0.38],
      sustain: [0.68, 0.92],
      release: [0.18, 0.42],
      filterType: 'lowpass' as const,
      cutoff: [1200, 2600],
      res: [0.8, 2.2],
      envDepth: [300, 950],
      pitchEnv: [-2.5, -0.5],
      pitchEnvDecay: 0.06,
      noiseMix: [0.16, 0.36],
      noiseFreq: 2400,
      vibDepth: [14, 34],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.02, 0.1],
      reg: pick(rng, [0, 1]),
    },
    {
      id: 'acid',
      name: 'Kwaśny Lead Rezonansowy',
      archetype: 'Agresywny filtr z wysokim Q i głębokim przesterem',
      mode: 'acid_lead' as SynthEngineMode,
      wave: pick(rng, ['sawtooth', 'square', 'nasal'] as OscWaveType[]),
      subWave: 'sawtooth' as OscWaveType,
      subMix: 0.55,
      subSemitones: pick(rng, [-12, 0]),
      detune: [8, 24],
      fmRatio: 1,
      fmDepth: [0, 20],
      ringMod: 0,
      attack: [0.005, 0.02],
      decay: [0.12, 0.28],
      sustain: [0.35, 0.65],
      release: [0.08, 0.2],
      filterType: 'lowpass' as const,
      cutoff: [480, 1100],
      res: [5.5, 10.2],
      envDepth: [1900, 4400],
      pitchEnv: [-1.5, 0],
      pitchEnvDecay: 0.04,
      noiseMix: [0, 0.05],
      noiseFreq: 1800,
      vibDepth: [6, 18],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.32, 0.68],
      reg: pick(rng, [-1, 0]),
      glideSec: randRange(rng, 0.025, 0.065),
    },
    {
      id: 'synthwave_glide',
      name: 'Synthwave Saw Glide Lead',
      archetype: 'Szeroka piła z prześlizgiem portamento i ciepłym nasyceniem',
      mode: 'pwm_chorus' as SynthEngineMode,
      wave: 'sawtooth' as OscWaveType,
      subWave: pick(rng, ['sawtooth', 'square'] as OscWaveType[]),
      subMix: 0.65,
      subSemitones: pick(rng, [0, -12]),
      detune: [14, 24],
      fmRatio: 1,
      fmDepth: [0, 10],
      ringMod: 0,
      attack: [0.01, 0.05],
      decay: [0.22, 0.42],
      sustain: [0.72, 0.88],
      release: [0.16, 0.36],
      filterType: 'lowpass' as const,
      cutoff: [2200, 5200],
      res: [1.0, 2.2],
      envDepth: [900, 2000],
      pitchEnv: [0, 0],
      pitchEnvDecay: 0.02,
      noiseMix: [0, 0.04],
      noiseFreq: 2400,
      vibDepth: [10, 24],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.2, 0.48],
      reg: 0,
      glideSec: randRange(rng, 0.04, 0.085),
    },
    {
      id: 'organ',
      name: 'Organy / Akordeon Harmoniczny',
      archetype: 'Warstwowe alikwoty oktawowe i wirujące tremolo',
      mode: 'organ_additive' as SynthEngineMode,
      wave: pick(rng, ['organ', 'square', 'triangle'] as OscWaveType[]),
      subWave: 'sine' as OscWaveType,
      subMix: 0.72,
      subSemitones: pick(rng, [-12, 0, 12]),
      detune: [6, 18],
      fmRatio: 1,
      fmDepth: [0, 15],
      ringMod: 0,
      attack: [0.006, 0.025],
      decay: [0.15, 0.3],
      sustain: [0.78, 0.96],
      release: [0.1, 0.24],
      filterType: 'lowpass' as const,
      cutoff: [1800, 3800],
      res: [0.9, 2.4],
      envDepth: [200, 750],
      pitchEnv: [0, 0],
      pitchEnvDecay: 0.01,
      noiseMix: [0.05, 0.14],
      noiseFreq: 4200,
      vibDepth: [4, 14],
      tremRate: randRange(rng, 5.2, 8.8),
      tremDepth: randRange(rng, 0.22, 0.45),
      sat: [0.08, 0.28],
      reg: pick(rng, [-1, 0]),
    },
    {
      id: 'ring_oboe',
      name: 'Kosmiczny Obój Ring-Mod',
      archetype: 'Harmoniczna modulacja pierścieniowa i nosowy filtr pasmowy',
      mode: 'ring_mod' as SynthEngineMode,
      wave: pick(rng, ['sawtooth', 'nasal'] as OscWaveType[]),
      subWave: 'triangle' as OscWaveType,
      subMix: 0.4,
      subSemitones: 0,
      detune: [5, 16],
      fmRatio: 1,
      fmDepth: [0, 30],
      ringMod: pick(rng, [1, 2]),
      attack: [0.015, 0.06],
      decay: [0.2, 0.42],
      sustain: [0.5, 0.8],
      release: [0.2, 0.45],
      filterType: 'bandpass' as const,
      cutoff: [950, 2400],
      res: [1.8, 4.8],
      envDepth: [600, 1800],
      pitchEnv: [-1, 2],
      pitchEnvDecay: 0.035,
      noiseMix: [0, 0.08],
      noiseFreq: 2000,
      vibDepth: [10, 26],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.06, 0.22],
      reg: 0,
    },
    {
      id: 'cello',
      name: 'Głęboka Wiolonczela / Baryton',
      archetype: 'Niski rejestr smyczkowy z wolnym atakiem i szumem smyczka',
      mode: 'pwm_chorus' as SynthEngineMode,
      wave: 'sawtooth' as OscWaveType,
      subWave: 'sawtooth' as OscWaveType,
      subMix: 0.7,
      subSemitones: -12,
      detune: [14, 30],
      fmRatio: 1,
      fmDepth: [0, 12],
      ringMod: 0,
      attack: [0.08, 0.22],
      decay: [0.25, 0.5],
      sustain: [0.72, 0.92],
      release: [0.25, 0.55],
      filterType: 'lowpass' as const,
      cutoff: [850, 1800],
      res: [1.0, 2.5],
      envDepth: [400, 1100],
      pitchEnv: [-1.5, -0.3],
      pitchEnvDecay: 0.075,
      noiseMix: [0.08, 0.2],
      noiseFreq: 1900,
      vibDepth: [14, 28],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.08, 0.24],
      reg: -1,
    },
    {
      id: 'chiptune',
      name: '8-Bit Chiptune Pulse',
      archetype: 'Surowa fala prostokątna z oktawą w górę i krótkim echem',
      mode: 'subtractive' as SynthEngineMode,
      wave: 'square' as OscWaveType,
      subWave: 'square' as OscWaveType,
      subMix: 0.38,
      subSemitones: pick(rng, [0, 12]),
      detune: [3, 12],
      fmRatio: 1,
      fmDepth: [0, 0],
      ringMod: 0,
      attack: [0.002, 0.006],
      decay: [0.1, 0.22],
      sustain: [0.45, 0.78],
      release: [0.04, 0.1],
      filterType: 'lowpass' as const,
      cutoff: [3200, 7500],
      res: [0.7, 1.5],
      envDepth: [400, 1200],
      pitchEnv: [0, 0],
      pitchEnvDecay: 0.01,
      noiseMix: [0, 0],
      noiseFreq: 3000,
      vibDepth: [4, 16],
      tremRate: rng() > 0.5 ? 11 : 0,
      tremDepth: 0.25,
      sat: [0.1, 0.3],
      reg: pick(rng, [0, 1]),
    },
    {
      id: 'kalimba',
      name: 'Kalimba / Stalowy Bęben',
      archetype: 'Drewniany rezonans pasmowy z jasnym uderzeniem',
      mode: 'pluck_perc' as SynthEngineMode,
      wave: 'sine' as OscWaveType,
      subWave: 'triangle' as OscWaveType,
      subMix: 0.55,
      subSemitones: 12,
      detune: [2, 9],
      fmRatio: pick(rng, [2, 3]),
      fmDepth: [90, 240],
      ringMod: 0,
      attack: [0.002, 0.006],
      decay: [0.18, 0.38],
      sustain: [0.02, 0.12],
      release: [0.22, 0.52],
      filterType: 'bandpass' as const,
      cutoff: [1100, 2600],
      res: [2.2, 5.4],
      envDepth: [900, 2200],
      pitchEnv: [3, 8],
      pitchEnvDecay: 0.012,
      noiseMix: [0.1, 0.25],
      noiseFreq: 3200,
      vibDepth: [0, 4],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.04, 0.18],
      reg: pick(rng, [0, 1]),
    },
    {
      id: 'clavinet',
      name: 'Syntetyczny Klawesyn / Clavinet',
      archetype: 'Ostra struna harmoniczna z nosowym rezonansem',
      mode: 'subtractive' as SynthEngineMode,
      wave: pick(rng, ['sawtooth', 'bright', 'custom_harmonic'] as OscWaveType[]),
      subWave: 'square' as OscWaveType,
      subMix: 0.45,
      subSemitones: 12,
      detune: [4, 12],
      fmRatio: 2,
      fmDepth: [30, 90],
      ringMod: 0,
      attack: [0.002, 0.005],
      decay: [0.14, 0.32],
      sustain: [0.08, 0.28],
      release: [0.08, 0.18],
      filterType: 'highpass' as const,
      cutoff: [280, 620],
      res: [2.0, 4.5],
      envDepth: [800, 2000],
      pitchEnv: [1, 3],
      pitchEnvDecay: 0.01,
      noiseMix: [0.12, 0.26],
      noiseFreq: 4500,
      vibDepth: [0, 6],
      tremRate: 0,
      tremDepth: 0,
      sat: [0.15, 0.38],
      reg: 0,
    },
  ];

  // Filter / bias pool based on mood intensity so instrument fits the scene
  const pool =
    intensity === 'calm'
      ? presets.filter((x) => ['fm_bell', 'harp', 'flute', 'cello', 'kalimba'].includes(x.id))
      : intensity === 'intense'
        ? presets.filter((x) =>
            ['acid', 'synthwave_glide', 'organ', 'ring_oboe', 'cello', 'clavinet', 'chiptune'].includes(x.id)
          )
        : intensity === 'chase'
          ? presets.filter((x) =>
              ['acid', 'synthwave_glide', 'harp', 'chiptune', 'clavinet', 'fm_bell', 'ring_oboe'].includes(x.id)
            )
          : presets;

  const p = pick(rng, pool.length > 0 ? pool : presets);
  const dryMode = p.mode === 'subtractive' && p.wave === 'square' && rng() > 0.4;

  return {
    name: p.name,
    archetype: p.archetype,
    mode: p.mode,
    wave: p.wave,
    subWave: p.subWave,
    customHarmonics: p.wave === 'custom_harmonic' ? customHarmonics : undefined,
    subMix: p.subMix,
    subSemitones: p.subSemitones,
    detuneCents: randRange(rng, p.detune[0], p.detune[1]),
    fmRatio: p.fmRatio,
    fmDepth: randRange(rng, p.fmDepth[0], p.fmDepth[1]),
    ringModFreqRatio: p.ringMod,
    glideSec: (p as {glideSec?: number}).glideSec,
    attack: randRange(rng, p.attack[0], p.attack[1]),
    decay: randRange(rng, p.decay[0], p.decay[1]),
    sustain: randRange(rng, p.sustain[0], p.sustain[1]),
    release: randRange(rng, p.release[0], p.release[1]),
    filterType: p.filterType,
    filterCutoff: randRange(rng, p.cutoff[0], p.cutoff[1]),
    filterResonance: randRange(rng, p.res[0], p.res[1]),
    filterEnvDepth: randRange(rng, p.envDepth[0], p.envDepth[1]),
    filterDecay: randRange(rng, 0.1, 0.38),
    pitchEnvSemitones: randRange(rng, p.pitchEnv[0], p.pitchEnv[1]),
    pitchEnvDecay: p.pitchEnvDecay,
    attackNoiseMix: randRange(rng, p.noiseMix[0], p.noiseMix[1]),
    attackNoiseFreq: p.noiseFreq,
    vibratoRate: randRange(rng, 4.0, 6.6),
    vibratoDepth: randRange(rng, p.vibDepth[0], p.vibDepth[1]),
    tremoloRate: p.tremRate > 0 ? p.tremRate : rng() > 0.7 ? randRange(rng, 4.0, 7.5) : 0,
    tremoloDepth: p.tremDepth > 0 ? p.tremDepth : randRange(rng, 0.1, 0.28),
    delayTimeBeats: pick(rng, [0.25, 0.375, 0.5, 0.75]),
    delayFeedback: dryMode ? 0.18 : randRange(rng, 0.26, 0.54),
    delayMix: dryMode ? randRange(rng, 0.08, 0.16) : randRange(rng, p.mode === 'acid_lead' ? 0.14 : 0.18, 0.44),
    reverbMix: dryMode ? randRange(rng, 0.06, 0.15) : randRange(rng, 0.18, 0.56),
    saturation: randRange(rng, p.sat[0], p.sat[1]),
    stereoWidth: randRange(rng, 0.25, 0.8),
    registerShiftOctaves: p.reg,
  };
}

// ---------------------------------------------------------------------------
// 2. MELODY, BASS & DRUM COMPOSITION BY MUSIC THEORY + MOOD
// ---------------------------------------------------------------------------

interface ChordSpan {
  barIndex: number;
  startStep: number;
  durationSteps: number;
  degree: number;
  flavor: ChordFlavor;
  midiNotes: number[];
  symbol: string;
}

interface BarSlice {
  barIndex: number;
  barStartStep: number;
  barSteps: number;
  segStartStep: number;
  segOffsetInBar: number;
  segSteps: number;
  span: ChordSpan;
}

function getChordSpanAtStep(spans: ChordSpan[], step: number): ChordSpan {
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    if (step >= s.startStep && step < s.startStep + s.durationSteps) {
      return s;
    }
  }
  return spans[spans.length - 1];
}

function getBarInfoAtStep(barStarts: number[], barLengthsSteps: number[], step: number) {
  for (let i = 0; i < barStarts.length; i++) {
    const start = barStarts[i];
    const len = barLengthsSteps[i];
    if (step >= start && step < start + len) {
      return {barIdx: i, barStart: start, barSteps: len, posInBar: step - start};
    }
  }
  const last = barStarts.length - 1;
  return {
    barIdx: last,
    barStart: barStarts[last],
    barSteps: barLengthsSteps[last],
    posInBar: Math.max(0, step - barStarts[last]),
  };
}

function sliceSpansByBars(spans: ChordSpan[], barLengthsSteps: number[]): BarSlice[] {
  const barStarts: number[] = [];
  let acc = 0;
  for (const len of barLengthsSteps) {
    barStarts.push(acc);
    acc += len;
  }

  const slices: BarSlice[] = [];
  for (const span of spans) {
    const spanEnd = span.startStep + span.durationSteps;
    for (let b = 0; b < barLengthsSteps.length; b++) {
      const bStart = barStarts[b];
      const bLen = barLengthsSteps[b];
      const bEnd = bStart + bLen;
      const ovStart = Math.max(span.startStep, bStart);
      const ovEnd = Math.min(spanEnd, bEnd);
      if (ovEnd > ovStart) {
        slices.push({
          barIndex: b,
          barStartStep: bStart,
          barSteps: bLen,
          segStartStep: ovStart,
          segOffsetInBar: ovStart - bStart,
          segSteps: ovEnd - ovStart,
          span,
        });
      }
    }
  }
  return slices;
}

function barPosToStep(barLengthsSteps: number[], barPos: number): number {
  const totalBars = barLengthsSteps.length;
  if (barPos <= 0) return 0;
  if (barPos >= totalBars) return barLengthsSteps.reduce((a, b) => a + b, 0);
  const barIdx = Math.floor(barPos);
  const frac = barPos - barIdx;
  let step = 0;
  for (let i = 0; i < barIdx; i++) {
    step += barLengthsSteps[i];
  }
  const curBarLen = barLengthsSteps[barIdx] ?? 16;
  const fracSteps = Math.round((frac * curBarLen) / 2) * 2;
  return step + Math.min(curBarLen, Math.max(0, fracSteps));
}

function transposeChordSymbol(symbol: string, semitones: number): string {
  if (semitones === 0) return symbol;
  const match = /^([A-G]#?)(.*)$/.exec(symbol);
  if (!match) return symbol;
  const idx = NOTE_NAMES.indexOf(match[1] as (typeof NOTE_NAMES)[number]);
  if (idx < 0) return symbol;
  const nextNote = NOTE_NAMES[((idx + semitones) % 12 + 12) % 12];
  return `${nextNote}${match[2]}`;
}

function generateMarkovProgression(
  rng: Rng,
  scale: ScaleDefinition,
  intensity: MoodIntensity,
  length = 4
): ProgressionStepTemplate[] {
  const isMajorLike = scale.intervals.includes(4);
  const table = isMajorLike ? MARKOV_CHORD_TRANSITIONS.major : MARKOV_CHORD_TRANSITIONS.minor;
  const scaleLen = scale.intervals.length;

  const pickFlavor = (isFinalCadence: boolean): ChordFlavor => {
    if (intensity === 'intense') {
      return isFinalCadence
        ? pick(rng, ['wide_sus4', '7', 'wide_power'] as const)
        : pick(rng, ['wide_power', '9', 'wide_sus4'] as const);
    }
    if (intensity === 'calm') {
      return pick(rng, ['add9', 'sus2', '7', 'triad'] as const);
    }
    return isFinalCadence
      ? pick(rng, ['triad', '7', 'sus4'] as const)
      : pick(rng, ['triad', 'add9', '7', 'sus2'] as const);
  };

  const prog: ProgressionStepTemplate[] = [];
  let deg = rng() > 0.72 ? pick(rng, [3, 5] as const) : 0;

  for (let i = 0; i < length; i++) {
    const mappedDeg = ((deg % scaleLen) + scaleLen) % scaleLen;
    prog.push({
      degree: mappedDeg,
      flavor: pickFlavor(i === length - 1),
    });

    const candidates = table[deg % 7] ?? [0, 3, 4, 5];
    // Avoid trivial repetition on adjacent steps unless candidates are length 1
    const nonRepeat = candidates.filter((c) => c % scaleLen !== mappedDeg);
    const pool = nonRepeat.length > 0 ? nonRepeat : candidates;
    deg = pick(rng, pool);
  }

  return prog;
}

function buildSectionChordSpans(
  rng: Rng,
  sectionType: SongSection['type'],
  bars: number,
  barLengthsSteps: number[],
  progA: ProgressionStepTemplate[],
  progB: ProgressionStepTemplate[],
  rootMidi: number,
  scale: ScaleDefinition,
  initialPrevPadNotes: number[] | null
): {spans: ChordSpan[]; prevPadNotes: number[] | null; hasVariableHarmony: boolean} {
  const fullProg: ProgressionStepTemplate[] = [...progA, ...progB, ...progA];

  let rhythmBars: number[];
  if (bars === 8) {
    rhythmBars = pick(rng, HARMONIC_RHYTHMS_8);
  } else if (bars === 4) {
    if (sectionType === 'intro' || sectionType === 'outro') {
      rhythmBars = pick(rng, [
        [2, 2],
        [1.5, 0.5, 1, 1],
        [2, 1, 0.5, 0.5],
        [1, 1, 1, 1],
      ]);
    } else {
      rhythmBars = pick(rng, HARMONIC_RHYTHMS_4);
    }
  } else {
    rhythmBars = new Array(bars).fill(1);
  }

  const barStarts: number[] = [];
  let acc = 0;
  for (const len of barLengthsSteps) {
    barStarts.push(acc);
    acc += len;
  }

  const spans: ChordSpan[] = [];
  let prevPadNotes = initialPrevPadNotes;
  let barCursor = 0;

  for (let i = 0; i < rhythmBars.length; i++) {
    const durBars = rhythmBars[i];
    const startStep = barPosToStep(barLengthsSteps, barCursor);
    const endStep = barPosToStep(barLengthsSteps, barCursor + durBars);
    barCursor += durBars;

    if (endStep <= startStep) continue;

    // Last chord of a major section resolves cleanly onto dominant or tonic turnaround
    const template =
      i === rhythmBars.length - 1 && bars >= 8 && rng() > 0.45
        ? {degree: 4, flavor: progA[progA.length - 1]?.flavor ?? 'triad'}
        : fullProg[i % fullProg.length];

    const rawChord = buildChordMidi(rootMidi, scale, template.degree, template.flavor, 48);
    const voicedNotes = applyVoiceLeading(prevPadNotes, rawChord.notes);
    prevPadNotes = voicedNotes;

    const {barIdx} = getBarInfoAtStep(barStarts, barLengthsSteps, startStep);
    spans.push({
      barIndex: barIdx,
      startStep,
      durationSteps: endStep - startStep,
      degree: template.degree,
      flavor: template.flavor,
      midiNotes: voicedNotes,
      symbol: rawChord.symbol,
    });
  }

  const hasVariableHarmony = rhythmBars.some((d) => d !== 1);
  return {spans, prevPadNotes, hasVariableHarmony};
}

interface MotifTemplate {
  deltasA: number[];
  deltasB: number[];
  phraseRhythmA: number[];
  phraseRhythmB: number[];
  octaveShift: number;
}

function generateStepwiseMotifDeltas(rng: Rng, length: number): number[] {
  const deltas: number[] = [];
  let lastMove = 0;

  for (let i = 0; i < length; i++) {
    // Classical melodic contour recovery: after a skip of +/-3, gently step +/-1 in opposite direction
    if (Math.abs(lastMove) >= 3) {
      const recovery = lastMove > 0 ? -1 : 1;
      deltas.push(recovery);
      lastMove = recovery;
      continue;
    }

    const r = rng();
    const dir =
      lastMove === 0
        ? rng() > 0.5
          ? 1
          : -1
        : rng() > 0.36
          ? Math.sign(lastMove)
          : -Math.sign(lastMove);

    let stepSize: number;
    if (r < 0.54) stepSize = 1;
    else if (r < 0.82) stepSize = 2;
    else if (r < 0.92) stepSize = 0;
    else stepSize = 3;

    const move = stepSize === 0 ? 0 : dir * stepSize;
    deltas.push(move);
    if (move !== 0) lastMove = move;
  }
  return deltas;
}

function createMotifTemplate(
  rng: Rng,
  intensity: MoodIntensity,
  octaveShift = 0
): MotifTemplate {
  const phrasePool =
    intensity === 'calm'
      ? PHRASE_RHYTHMS_CALM_32
      : intensity === 'chase' || intensity === 'intense'
        ? PHRASE_RHYTHMS_INTENSE_32
        : PHRASE_RHYTHMS_MEDIUM_32;

  const deltasA = generateStepwiseMotifDeltas(rng, 8);
  // Answer motif keeps the opening 3-step hook of A, then responds with smooth cadential motion
  const deltasB = [
    ...deltasA.slice(0, 3),
    ...generateStepwiseMotifDeltas(rng, 5),
  ];

  return {
    deltasA,
    deltasB,
    phraseRhythmA: pick(rng, phrasePool),
    phraseRhythmB: pick(rng, phrasePool),
    octaveShift,
  };
}

function fitRhythmToBarLength(pattern: number[], barSteps: number): number[] {
  if (barSteps === 16) return pattern;
  const result: number[] = [];
  let acc = 0;
  for (const val of pattern) {
    const abs = Math.abs(val);
    if (acc + abs <= barSteps) {
      result.push(val);
      acc += abs;
    } else {
      const rem = barSteps - acc;
      if (rem > 0) {
        result.push(val >= 0 ? rem : -rem);
        acc += rem;
      }
      break;
    }
  }
  if (acc < barSteps) {
    result.push(barSteps - acc);
  }
  return result;
}

function fitPhraseRhythm(pattern: number[], targetSteps: number): number[] {
  const sum = pattern.reduce((a, v) => a + Math.abs(v), 0);
  if (sum === targetSteps) return pattern;

  // Scale gently if 3/4 (24 steps) vs 4/4 (32 steps) or meter_break
  const ratio = targetSteps / Math.max(1, sum);
  const result: number[] = [];
  let acc = 0;
  for (const val of pattern) {
    const sign = val < 0 ? -1 : 1;
    const scaled = Math.max(1, Math.round(Math.abs(val) * ratio));
    if (acc + scaled <= targetSteps) {
      result.push(sign * scaled);
      acc += scaled;
    } else {
      const rem = targetSteps - acc;
      if (rem > 0) {
        result.push(sign * rem);
        acc += rem;
      }
      break;
    }
  }
  if (acc < targetSteps) {
    result.push(targetSteps - acc);
  }
  return result;
}

function generateCellBarRhythm(
  rng: Rng,
  barSteps: number,
  intensity: MoodIntensity,
  isCadenceBar: boolean
): number[] {
  const result: number[] = [];
  let cursor = 0;
  const maxContentStep = isCadenceBar ? Math.max(4, barSteps - 4) : barSteps;

  while (cursor < maxContentStep) {
    const remaining = maxContentStep - cursor;
    const isRest =
      cursor > 0 &&
      remaining >= 2 &&
      rng() < (intensity === 'calm' ? 0.34 : intensity === 'medium' ? 0.2 : 0.12);

    const durPool =
      intensity === 'calm'
        ? [4, 4, 6, 8, 2]
        : intensity === 'chase' || intensity === 'intense'
          ? [1, 2, 2, 2, 3, 4]
          : [2, 2, 3, 4, 4, 6];

    const rawDur = Math.min(remaining, pick(rng, durPool));
    result.push(isRest ? -rawDur : rawDur);
    cursor += rawDur;
  }

  if (cursor < barSteps) {
    // Cadential held resolution or breathing rest at the bar end
    const tail = barSteps - cursor;
    if (isCadenceBar && rng() > 0.35) {
      result.push(tail);
    } else {
      result.push(-tail);
    }
  }

  return fitRhythmToBarLength(result, barSteps);
}

function mutateCellBarRhythm(rng: Rng, basePattern: number[], barSteps: number): number[] {
  const mutated: number[] = [];
  for (let i = 0; i < basePattern.length; i++) {
    const val = basePattern[i];
    if (val >= 4 && rng() > 0.58) {
      const firstHalf = Math.floor(val / 2);
      const secondHalf = val - firstHalf;
      mutated.push(firstHalf, secondHalf);
    } else if (val > 0 && i > 0 && rng() > 0.85) {
      mutated.push(-val);
    } else {
      mutated.push(val);
    }
  }
  return fitRhythmToBarLength(mutated, barSteps);
}

function generateSectionMelody(
  rng: Rng,
  motif: MotifTemplate,
  bars: number,
  barLengthsSteps: number[],
  chordSpans: ChordSpan[],
  rootMidi: number,
  scale: ScaleDefinition,
  isDenseSolo: boolean,
  harmonize: boolean,
  instrumentRegisterShift: number,
  intensity: MoodIntensity,
  initialScaleDeg: number,
  options?: {
    glideEnabled?: boolean;
    useCellPhrasing?: boolean;
  }
): {notes: NoteEvent[]; endScaleDeg: number} {
  const melodyRoot = rootMidi + 12 * (1 + motif.octaveShift + instrumentRegisterShift);
  const barStarts: number[] = [];
  let acc = 0;
  for (const len of barLengthsSteps) {
    barStarts.push(acc);
    acc += len;
  }

  const glideEnabled = Boolean(options?.glideEnabled);
  const useCellPhrasing = Boolean(options?.useCellPhrasing) && !isDenseSolo;

  // Build 1-bar or 2-bar rhythmic & contour chunks across the section
  const phraseChunks: Array<{startStep: number; rhythm: number[]; deltas: number[]}> = [];

  if (useCellPhrasing) {
    const baseLen = barLengthsSteps[0] ?? 16;
    const cellRhythmA = generateCellBarRhythm(rng, baseLen, intensity, false);
    const cellRhythmVarA = mutateCellBarRhythm(rng, cellRhythmA, baseLen);
    const cellRhythmB = generateCellBarRhythm(rng, baseLen, intensity, false);
    const cellRhythmC = generateCellBarRhythm(rng, baseLen, intensity, true);
    const cellRhythmD = generateCellBarRhythm(rng, baseLen, intensity, true);

    const cellDeltasA = motif.deltasA;
    const cellDeltasVarA = [...motif.deltasA.slice(0, 4), ...motif.deltasA.slice(4).map((d) => -d)];
    const cellDeltasB = motif.deltasB;
    const cellDeltasC = generateStepwiseMotifDeltas(rng, 8);
    const cellDeltasD = generateStepwiseMotifDeltas(rng, 8);

    // Classic A - var(A) - A - C - A - B - var(A) - D call-and-response architecture
    const barScheme = [
      {r: cellRhythmA, d: cellDeltasA},
      {r: cellRhythmVarA, d: cellDeltasVarA},
      {r: cellRhythmA, d: cellDeltasA},
      {r: cellRhythmC, d: cellDeltasC},
      {r: cellRhythmA, d: cellDeltasA},
      {r: cellRhythmB, d: cellDeltasB},
      {r: cellRhythmVarA, d: cellDeltasVarA},
      {r: cellRhythmD, d: cellDeltasD},
    ];

    for (let b = 0; b < bars; b++) {
      const slot = barScheme[b % barScheme.length];
      phraseChunks.push({
        startStep: barStarts[b],
        rhythm: fitRhythmToBarLength(slot.r, barLengthsSteps[b]),
        deltas: slot.d,
      });
    }
  } else {
    for (let b = 0, phraseIdx = 0; b < bars; b += 2, phraseIdx++) {
      const barsInPhrase = Math.min(2, bars - b);
      let phraseTargetSteps = 0;
      for (let k = 0; k < barsInPhrase; k++) {
        phraseTargetSteps += barLengthsSteps[b + k];
      }
      const rawPhrase = isDenseSolo
        ? pick(rng, PHRASE_RHYTHMS_INTENSE_32)
        : phraseIdx % 2 === 0
          ? motif.phraseRhythmA
          : motif.phraseRhythmB;
      phraseChunks.push({
        startStep: barStarts[b],
        rhythm: fitPhraseRhythm(rawPhrase, phraseTargetSteps),
        deltas: isDenseSolo
          ? generateStepwiseMotifDeltas(rng, 8)
          : phraseIdx % 2 === 0
            ? motif.deltasA
            : motif.deltasB,
      });
    }
  }

  const notes: NoteEvent[] = [];
  let currentDeg = Math.max(-2, Math.min(8, initialScaleDeg));
  let isFirstNoteOfSection = true;

  for (let chunkIdx = 0; chunkIdx < phraseChunks.length; chunkIdx++) {
    const chunk = phraseChunks[chunkIdx];
    const rhythm = chunk.rhythm;
    const activeDeltas = chunk.deltas;
    let stepCursor = chunk.startStep;
    let noteInPhrase = 0;

    for (let i = 0; i < rhythm.length; i++) {
      const dur = rhythm[i];
      if (dur < 0) {
        stepCursor += Math.abs(dur);
        continue;
      }

      const {barIdx, posInBar, barSteps} = getBarInfoAtStep(
        barStarts,
        barLengthsSteps,
        stepCursor
      );
      const activeSpan = getChordSpanAtStep(chordSpans, stepCursor);
      const chordPitchClasses = new Set(
        activeSpan.midiNotes.map((m) => ((m % 12) + 12) % 12)
      );

      const isStrongBeat = posInBar === 0 || stepCursor === activeSpan.startStep;
      const isSecondaryBeat =
        barSteps === 12 ? posInBar === 4 || posInBar === 8 : posInBar === 8;
      const isPickupBeat = posInBar >= barSteps - 4;
      const isSectionCadence =
        chunkIdx === phraseChunks.length - 1 &&
        i === rhythm.length - 1 &&
        barIdx >= bars - 1;

      const findClosestChordTone = (anchorDeg: number, maxStepFromPrev: number): number | null => {
        for (const offset of [0, 1, -1, 2, -2, 3, -3]) {
          const cand = anchorDeg + offset;
          if (!isFirstNoteOfSection && Math.abs(cand - currentDeg) > maxStepFromPrev) {
            continue;
          }
          const candMidi = scaleDegreeToMidi(melodyRoot, scale, cand);
          if (chordPitchClasses.has(((candMidi % 12) + 12) % 12)) {
            return cand;
          }
        }
        return null;
      };

      let nextDeg: number;

      if (isFirstNoteOfSection) {
        nextDeg =
          findClosestChordTone(currentDeg, 4) ??
          activeSpan.degree;
        isFirstNoteOfSection = false;
      } else {
        let delta = activeDeltas[noteInPhrase % activeDeltas.length];
        if (currentDeg + delta > 9 && delta > 0) delta = -delta;
        if (currentDeg + delta < -2 && delta < 0) delta = -delta;

        const candidateDeg = currentDeg + delta;

        if (isSectionCadence) {
          const tonicTarget = currentDeg > 4 ? scale.intervals.length : 0;
          const dirToTonic = Math.sign(tonicTarget - currentDeg);
          const cadenceAnchor =
            currentDeg +
            (Math.abs(tonicTarget - currentDeg) <= 3 ? tonicTarget - currentDeg : dirToTonic * 2);
          nextDeg =
            findClosestChordTone(cadenceAnchor, 3) ??
            findClosestChordTone(currentDeg, 3) ??
            candidateDeg;
        } else if (isStrongBeat) {
          nextDeg =
            findClosestChordTone(candidateDeg, 3) ??
            findClosestChordTone(currentDeg, 3) ??
            findClosestChordTone(currentDeg, 4) ??
            candidateDeg;
        } else if ((isSecondaryBeat || dur >= 4) && !isPickupBeat) {
          nextDeg =
            findClosestChordTone(candidateDeg, 3) ??
            candidateDeg;
        } else {
          nextDeg = candidateDeg;
        }
      }

      if (notes.length > 0 && Math.abs(nextDeg - currentDeg) > 3) {
        nextDeg = currentDeg + Math.sign(nextDeg - currentDeg) * 3;
      }

      currentDeg = nextDeg;

      let midi = scaleDegreeToMidi(melodyRoot, scale, nextDeg);
      while (midi < 48) midi += 12;
      while (midi > 92) midi -= 12;

      let glideFromMidi: number | undefined;
      if (glideEnabled && notes.length > 0) {
        const prevMidi = notes[notes.length - 1].midi;
        const diff = Math.abs(midi - prevMidi);
        if (diff > 0 && diff <= 7 && (dur <= 4 || rng() > 0.45)) {
          glideFromMidi = prevMidi;
        }
      }

      let harmonyMidi: number | undefined;
      if (harmonize) {
        const intervalSteps =
          scale.intervals.length === 5
            ? intensity === 'intense'
              ? 3
              : 2
            : intensity === 'intense'
              ? rng() > 0.4
                ? 4
                : 2
              : 2;
        harmonyMidi = scaleDegreeToMidi(melodyRoot, scale, nextDeg + intervalSteps);
      }

      notes.push({
        startStep: stepCursor,
        durationSteps: dur,
        midi,
        velocity:
          intensity === 'calm'
            ? randRange(rng, 0.54, 0.78)
            : isStrongBeat
              ? randRange(rng, 0.8, 0.96)
              : isPickupBeat
                ? randRange(rng, 0.66, 0.82)
                : randRange(rng, 0.64, 0.84),
        accent: isStrongBeat,
        harmonyMidi,
        glideFromMidi,
      });

      stepCursor += dur;
      noteInPhrase++;
    }
  }

  return {notes, endScaleDeg: currentDeg};
}

type BassStyleId =
  | 'calm_drone'
  | 'calm_breath'
  | 'medium_driving_8ths'
  | 'medium_syncopated'
  | 'medium_octave_bounce'
  | 'medium_walking'
  | 'walking_approach'
  | 'offbeat_house'
  | 'funk_16th'
  | 'waltz_3_4'
  | '808_trap'
  | 'chase_16th_sprint'
  | 'chase_gallop'
  | 'chase_octave_rush'
  | 'intense_tied_power'
  | 'intense_sub_riff'
  | 'intense_heavy_stabs';

function pickBassStyleForIntensity(
  rng: Rng,
  intensity: MoodIntensity,
  baseMeter: '4/4' | '3/4'
): BassStyleId {
  if (baseMeter === '3/4' && rng() > 0.35) {
    return 'waltz_3_4';
  }
  if (intensity === 'calm') {
    return pick(rng, ['calm_drone', 'calm_breath', 'walking_approach']);
  }
  if (intensity === 'chase') {
    return pick(rng, [
      'chase_16th_sprint',
      'chase_gallop',
      'chase_octave_rush',
      '808_trap',
      'offbeat_house',
      'funk_16th',
    ]);
  }
  if (intensity === 'intense') {
    return pick(rng, [
      'intense_tied_power',
      'intense_sub_riff',
      'intense_heavy_stabs',
      '808_trap',
    ]);
  }
  return pick(rng, [
    'medium_driving_8ths',
    'medium_syncopated',
    'medium_octave_bounce',
    'medium_walking',
    'walking_approach',
    'offbeat_house',
    'funk_16th',
  ]);
}

function generateBassSegment(
  rng: Rng,
  barStartStep: number,
  segOffsetInBar: number,
  segSteps: number,
  barSteps: number,
  chord: ChordSpan,
  rootMidi: number,
  scale: ScaleDefinition,
  bassStyle: BassStyleId,
  isSparseSection: boolean,
  intensity: MoodIntensity,
  nextChordDegree?: number,
  glideEnabled = false
): NoteEvent[] {
  const segEndInBar = segOffsetInBar + segSteps;

  // Compute all bass chord/passing notes strictly from the active scale
  const bassBase = 36 + (rootMidi % 12);
  let chordRoot = scaleDegreeToMidi(bassBase, scale, chord.degree);
  if (intensity === 'intense' && chordRoot - 12 >= 29) {
    chordRoot -= 12;
  }
  while (chordRoot < 29) chordRoot += 12;
  while (chordRoot > 52) chordRoot -= 12;

  let chordThird = scaleDegreeToMidi(bassBase, scale, chord.degree + 2);
  while (chordThird <= chordRoot) chordThird += 12;
  while (chordThird - chordRoot > 12) chordThird -= 12;

  let chordFifth = scaleDegreeToMidi(bassBase, scale, chord.degree + 4);
  while (chordFifth <= chordRoot) chordFifth += 12;
  while (chordFifth - chordRoot > 12) chordFifth -= 12;

  let chordFlatSeventh = scaleDegreeToMidi(bassBase, scale, chord.degree + 6);
  while (chordFlatSeventh <= chordRoot) chordFlatSeventh += 12;
  while (chordFlatSeventh - chordRoot > 12) chordFlatSeventh -= 12;

  let chordUpperStep = scaleDegreeToMidi(bassBase, scale, chord.degree + 1);
  while (chordUpperStep <= chordRoot) chordUpperStep += 12;
  while (chordUpperStep - chordRoot > 12) chordUpperStep -= 12;

  let chordUpperStepFifth = scaleDegreeToMidi(bassBase, scale, chord.degree + 5);
  while (chordUpperStepFifth <= chordUpperStep) chordUpperStepFifth += 12;
  while (chordUpperStepFifth - chordUpperStep > 12) chordUpperStepFifth -= 12;

  let nextRoot =
    nextChordDegree !== undefined
      ? scaleDegreeToMidi(bassBase, scale, nextChordDegree)
      : chordRoot;
  while (nextRoot < 29) nextRoot += 12;
  while (nextRoot > 52) nextRoot -= 12;

  const chordOctave = chordRoot + 12;
  const notes: NoteEvent[] = [];

  if (isSparseSection && intensity !== 'intense') {
    notes.push({
      startStep: barStartStep + segOffsetInBar,
      durationSteps: Math.max(2, segSteps - 0.5),
      midi: chordRoot,
      velocity: intensity === 'calm' ? 0.72 : 0.85,
    });
    return notes;
  }

  // Helper for bar-anchored step patterns sliced cleanly to [segOffsetInBar, segEndInBar)
  const emitPatternSlice = (
    pattern: Array<{s: number; d: number; m: number; h?: number; v: number; legato?: boolean; glideFrom?: number}>
  ) => {
    const filtered = pattern.filter((p) => p.s >= segOffsetInBar && p.s < segEndInBar);
    if (filtered.length === 0 || filtered[0].s > segOffsetInBar) {
      const nextStep = filtered.length > 0 ? filtered[0].s : segEndInBar;
      notes.push({
        startStep: barStartStep + segOffsetInBar,
        durationSteps: Math.max(1.2, nextStep - segOffsetInBar - 0.15),
        midi: chordRoot,
        harmonyMidi: intensity === 'intense' ? chordFifth : undefined,
        velocity: 0.96,
        legatoGlide: intensity === 'intense',
      });
    }
    for (const p of filtered) {
      const maxDur = segEndInBar - p.s;
      notes.push({
        startStep: barStartStep + p.s,
        durationSteps: p.legato ? Math.min(p.d, maxDur + 0.25) : Math.min(p.d, maxDur),
        midi: p.m,
        harmonyMidi: p.h,
        velocity: p.v,
        legatoGlide: p.legato,
        glideFromMidi: p.glideFrom,
      });
    }
  };

  switch (bassStyle) {
    case 'calm_drone': {
      notes.push({
        startStep: barStartStep + segOffsetInBar,
        durationSteps: segSteps + 0.35,
        midi: chordRoot,
        velocity: 0.72,
        legatoGlide: true,
      });
      break;
    }

    case 'calm_breath': {
      const mid = segOffsetInBar + Math.floor(segSteps / 2);
      if (segSteps >= 10) {
        notes.push({
          startStep: barStartStep + segOffsetInBar,
          durationSteps: mid - segOffsetInBar + 0.2,
          midi: chordRoot,
          velocity: 0.75,
          legatoGlide: true,
        });
        if (rng() > 0.3) {
          notes.push({
            startStep: barStartStep + mid,
            durationSteps: segEndInBar - mid,
            midi: rng() > 0.5 ? chordFifth : chordOctave,
            velocity: 0.62,
          });
        }
      } else {
        notes.push({
          startStep: barStartStep + segOffsetInBar,
          durationSteps: segSteps,
          midi: chordRoot,
          velocity: 0.75,
          legatoGlide: true,
        });
      }
      break;
    }

    case '808_trap': {
      emitPatternSlice([
        {s: 0, d: 5.5, m: chordRoot, v: 1.0, legato: true},
        {s: 6, d: 3.6, m: chordRoot, v: 0.9, legato: true},
        {s: 10, d: 3.5, m: chordFifth, v: 0.88, legato: true, glideFrom: chordRoot},
        {s: 14, d: 2.0, m: chordOctave, v: 0.84, legato: true, glideFrom: chordRoot},
      ]);
      break;
    }

    case 'waltz_3_4': {
      if (barSteps === 12) {
        emitPatternSlice([
          {s: 0, d: 3.5, m: chordRoot, v: 0.95},
          {s: 4, d: 3.0, m: chordFifth, v: 0.78},
          {s: 8, d: 3.0, m: chordThird, v: 0.76},
        ]);
      } else {
        emitPatternSlice([
          {s: 0, d: 4.5, m: chordRoot, v: 0.95},
          {s: 6, d: 3.5, m: chordFifth, v: 0.78},
          {s: 12, d: 3.2, m: chordThird, v: 0.76},
        ]);
      }
      break;
    }

    case 'offbeat_house': {
      for (let s = segOffsetInBar; s < segEndInBar; s += 2) {
        const isOffbeat = s % 4 === 2;
        if (!isOffbeat && s !== segOffsetInBar) continue;
        const midi = isOffbeat && rng() > 0.45 ? chordOctave : chordRoot;
        notes.push({
          startStep: barStartStep + s,
          durationSteps: Math.min(1.6, segEndInBar - s),
          midi,
          velocity: isOffbeat ? 0.92 : 0.76,
        });
      }
      break;
    }

    case 'funk_16th': {
      emitPatternSlice([
        {s: 0, d: 1.6, m: chordRoot, v: 0.98},
        {s: 2, d: 0.9, m: chordOctave, v: 0.78},
        {s: 3, d: 2.4, m: chordRoot, v: 0.88},
        {s: 6, d: 1.5, m: chordFlatSeventh, v: 0.82},
        {s: 8, d: 1.8, m: chordRoot, v: 0.95},
        {s: 10, d: 0.9, m: chordThird, v: 0.74},
        {s: 11, d: 2.4, m: chordFifth, v: 0.86},
        {s: 14, d: 1.6, m: chordOctave, v: 0.84},
      ]);
      break;
    }

    case 'walking_approach': {
      const approachTone =
        nextRoot !== chordRoot
          ? rng() > 0.5
            ? nextRoot - 1
            : nextRoot - 2
          : chordFifth;
      emitPatternSlice([
        {s: 0, d: 3.6, m: chordRoot, v: 0.96},
        {s: 4, d: 3.6, m: chordThird, v: 0.8},
        {s: 8, d: 3.6, m: chordFifth, v: 0.84},
        {s: 12, d: 3.4, m: approachTone, v: 0.82},
      ]);
      break;
    }

    case 'chase_16th_sprint': {
      for (let s = segOffsetInBar; s < segEndInBar; s += 1) {
        const isBeat = s % 4 === 0;
        const midi =
          s === segEndInBar - 1
            ? chordFifth
            : s % 4 === 2 && rng() > 0.45
              ? chordOctave
              : chordRoot;
        notes.push({
          startStep: barStartStep + s,
          durationSteps: 0.85,
          midi,
          velocity: isBeat ? 0.96 : s % 2 === 0 ? 0.78 : 0.64,
        });
      }
      break;
    }

    case 'chase_gallop': {
      for (let beat = 0; beat < barSteps; beat += 4) {
        const offsets = [0, 2, 3];
        for (let i = 0; i < offsets.length; i++) {
          const s = beat + offsets[i];
          if (s >= segOffsetInBar && s < segEndInBar) {
            notes.push({
              startStep: barStartStep + s,
              durationSteps: i === 0 ? Math.min(1.7, segEndInBar - s) : 0.85,
              midi: i === 2 && beat >= 8 ? chordOctave : chordRoot,
              velocity: i === 0 ? 0.98 : 0.76,
            });
          }
        }
      }
      break;
    }

    case 'chase_octave_rush': {
      for (let s = segOffsetInBar; s < segEndInBar; s += 2) {
        const midi = s % 4 === 2 ? chordOctave : s >= segEndInBar - 2 ? chordFifth : chordRoot;
        notes.push({
          startStep: barStartStep + s,
          durationSteps: Math.min(1.65, segEndInBar - s),
          midi,
          velocity: s % 4 === 0 ? 0.96 : 0.8,
        });
      }
      break;
    }

    case 'intense_tied_power': {
      const lowFifth = chordFifth - 12 >= 29 ? chordFifth - 12 : chordFifth;
      emitPatternSlice([
        {s: 0, d: 6.4, m: chordRoot, h: chordFifth, v: 0.98, legato: true},
        {s: 6, d: 4.4, m: lowFifth, h: chordOctave, v: 0.92, legato: true},
        {s: 10, d: 6.5, m: chordRoot, h: chordFifth, v: 0.96, legato: true},
      ]);
      break;
    }

    case 'intense_sub_riff': {
      emitPatternSlice([
        {s: 0, d: 3.6, m: chordRoot, h: chordOctave, v: 1.0, legato: true},
        {s: 3, d: 3.3, m: chordRoot, h: chordFifth, v: 0.9, legato: true},
        {s: 6, d: 2.2, m: chordThird, h: chordThird + 12, v: 0.88, legato: true},
        {s: 8, d: 4.4, m: chordRoot, h: chordFifth, v: 0.98, legato: true},
        {s: 12, d: 2.2, m: chordFifth, h: chordFifth + 12, v: 0.9, legato: true},
        {s: 14, d: 2.4, m: chordUpperStep, h: chordUpperStepFifth, v: 0.92, legato: true},
      ]);
      break;
    }

    case 'intense_heavy_stabs': {
      for (let s = segOffsetInBar; s < segEndInBar; s += 2) {
        const isLastBeat = s >= segEndInBar - 4 && segSteps >= 8;
        if (isLastBeat && s === segEndInBar - 4) {
          notes.push({
            startStep: barStartStep + s,
            durationSteps: 4.2,
            midi: chordRoot,
            harmonyMidi: chordFifth,
            velocity: 0.98,
            legatoGlide: true,
          });
          break;
        }
        notes.push({
          startStep: barStartStep + s,
          durationSteps: Math.min(1.8, segEndInBar - s),
          midi: chordRoot,
          harmonyMidi: s % 4 === 0 ? chordFifth : undefined,
          velocity: s % 4 === 0 ? 0.98 : 0.82,
        });
      }
      break;
    }

    case 'medium_syncopated': {
      const steps = [0, 3, 6, 8, 10, 14].filter((s) => s >= segOffsetInBar && s < segEndInBar);
      if (steps.length === 0 || steps[0] > segOffsetInBar) {
        steps.unshift(segOffsetInBar);
      }
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        const next = i + 1 < steps.length ? steps[i + 1] : segEndInBar;
        const dur = Math.max(1, next - s - 0.25);
        const midi =
          i === steps.length - 1 ? chordFifth : s === 6 || s === 14 ? chordOctave : chordRoot;
        notes.push({
          startStep: barStartStep + s,
          durationSteps: dur,
          midi: i === 0 ? chordRoot : midi,
          velocity: s === 0 || s === 8 || i === 0 ? 0.94 : 0.76,
        });
      }
      break;
    }

    case 'medium_octave_bounce': {
      for (let s = segOffsetInBar; s < segEndInBar; s += 2) {
        const isOff = s % 4 === 2 && s > segOffsetInBar;
        notes.push({
          startStep: barStartStep + s,
          durationSteps: Math.min(1.6, segEndInBar - s),
          midi: isOff ? chordOctave : chordRoot,
          velocity: isOff ? 0.75 : 0.95,
        });
      }
      break;
    }

    case 'medium_walking': {
      emitPatternSlice([
        {s: 0, d: 3.5, m: chordRoot, v: 0.95},
        {s: 4, d: 2, m: chordThird, v: 0.78},
        {s: 6, d: 2, m: chordFifth, v: 0.82},
        {s: 8, d: 3.5, m: chordRoot, v: 0.92},
        {s: 12, d: 2, m: chordOctave, v: 0.84},
        {s: 14, d: 1.8, m: chordFifth, v: 0.78},
      ]);
      break;
    }

    case 'medium_driving_8ths':
    default: {
      for (let s = segOffsetInBar; s < segEndInBar; s += 2) {
        const useOct = s % 4 === 2 && s > segOffsetInBar && rng() > 0.35;
        const useFifth = s >= segEndInBar - 2 && s > segOffsetInBar && rng() > 0.45;
        notes.push({
          startStep: barStartStep + s,
          durationSteps: Math.min(1.8, segEndInBar - s),
          midi: useFifth ? chordFifth : useOct ? chordOctave : chordRoot,
          velocity: s % 4 === 0 ? 0.92 : 0.72,
        });
      }
      break;
    }
  }

  if (glideEnabled && notes.length > 1) {
    for (let i = 1; i < notes.length; i++) {
      if (notes[i].glideFromMidi === undefined) {
        const diff = Math.abs(notes[i].midi - notes[i - 1].midi);
        if (diff > 0 && diff <= 12 && (notes[i].legatoGlide || rng() > 0.55)) {
          notes[i].glideFromMidi = notes[i - 1].midi;
        }
      }
    }
  }

  return notes;
}

function generateDrumBar(
  rng: Rng,
  groove: DrumGrooveTemplate,
  barStartStep: number,
  barSteps: number,
  isFirstBarOfChorusOrDrop: boolean,
  isFillBar: boolean,
  isIntroOrSoft: boolean,
  intensity: MoodIntensity,
  opts?: {
    halfTime?: boolean;
    force16thHats?: boolean;
  }
): DrumHitEvent[] {
  const hits: DrumHitEvent[] = [];
  const halfTime = Boolean(opts?.halfTime);
  const force16thHats = Boolean(opts?.force16thHats);

  if (isFirstBarOfChorusOrDrop && intensity !== 'calm') {
    hits.push({startStep: barStartStep, piece: 'crash', velocity: 0.82});
  }

  if (halfTime) {
    hits.push({startStep: barStartStep, piece: 'kick', velocity: 0.98});
    if (intensity !== 'calm' && barSteps >= 12 && rng() > 0.35) {
      hits.push({startStep: barStartStep + 10, piece: 'kick', velocity: 0.58});
    }
  } else {
    for (const s of groove.kickSteps) {
      if (s < barSteps) {
        hits.push({
          startStep: barStartStep + s,
          piece: 'kick',
          velocity: s === 0 ? 0.98 : randRange(rng, 0.8, 0.94),
        });
      }
    }
    for (const s of groove.ghostKickSteps ?? []) {
      if (s < barSteps && !(isFillBar && s >= barSteps - 4) && rng() > 0.25) {
        hits.push({
          startStep: barStartStep + s,
          piece: 'kick',
          velocity: randRange(rng, 0.48, 0.64),
        });
      }
    }
  }

  if (!isIntroOrSoft) {
    if (halfTime) {
      const halfSnareStep = Math.floor(barSteps / 2);
      if (!(isFillBar && halfSnareStep >= barSteps - 4)) {
        hits.push({
          startStep: barStartStep + halfSnareStep,
          piece: 'snare',
          velocity: 0.94,
        });
      }
    } else {
      for (const s of groove.snareSteps) {
        if (s < barSteps && !(isFillBar && s >= barSteps - 4)) {
          hits.push({
            startStep: barStartStep + s,
            piece: 'snare',
            velocity: randRange(rng, 0.82, 0.96),
          });
        }
      }
      for (const s of groove.ghostSnareSteps) {
        if (s < barSteps && !(isFillBar && s >= barSteps - 4) && rng() > 0.35) {
          hits.push({
            startStep: barStartStep + s,
            piece: 'snare',
            velocity: randRange(rng, 0.25, 0.44),
          });
        }
      }
    }
  }

  if (force16thHats && !halfTime) {
    for (let s = 0; s < barSteps; s++) {
      if (isFillBar && s >= barSteps - 4) continue;
      const isOpen = groove.openHatSteps.includes(s) && !isIntroOrSoft && rng() > 0.45;
      const isEven = s % 2 === 0;
      hits.push({
        startStep: barStartStep + s,
        piece: isOpen ? 'hihatOpen' : 'hihatClosed',
        velocity: s % 4 === 0 ? randRange(rng, 0.66, 0.82) : isEven ? randRange(rng, 0.44, 0.6) : randRange(rng, 0.24, 0.38),
      });
    }
  } else if (halfTime) {
    for (let s = 0; s < barSteps; s += 4) {
      if (!(isFillBar && s >= barSteps - 4)) {
        hits.push({
          startStep: barStartStep + s,
          piece: 'hihatClosed',
          velocity: s === 0 ? 0.68 : 0.48,
        });
      }
    }
  } else {
    for (const s of groove.hatSteps) {
      if (s < barSteps && !(isFillBar && s >= barSteps - 4)) {
        const isOpen = groove.openHatSteps.includes(s) && !isIntroOrSoft && rng() > 0.4;
        hits.push({
          startStep: barStartStep + s,
          piece: isOpen ? 'hihatOpen' : 'hihatClosed',
          velocity: s % 4 === 0 ? randRange(rng, 0.65, 0.84) : randRange(rng, 0.42, 0.62),
        });
      }
    }
    for (const s of groove.ghostHatSteps ?? []) {
      if (s < barSteps && !(isFillBar && s >= barSteps - 4) && !groove.hatSteps.includes(s) && rng() > 0.18) {
        hits.push({
          startStep: barStartStep + s,
          piece: 'hihatClosed',
          velocity: randRange(rng, 0.22, 0.36),
        });
      }
    }
  }

  // Dedicated tom groove layers (for tribal war drums / boss battle / frontier stomp)
  if (!isIntroOrSoft && !halfTime) {
    for (const s of groove.tomLowSteps ?? []) {
      if (s < barSteps && !(isFillBar && s >= barSteps - 4)) {
        hits.push({startStep: barStartStep + s, piece: 'tomLow', velocity: randRange(rng, 0.72, 0.9)});
      }
    }
    for (const s of groove.tomMidSteps ?? []) {
      if (s < barSteps && !(isFillBar && s >= barSteps - 4)) {
        hits.push({startStep: barStartStep + s, piece: 'tomMid', velocity: randRange(rng, 0.68, 0.86)});
      }
    }
    for (const s of groove.tomHighSteps ?? []) {
      if (s < barSteps && !(isFillBar && s >= barSteps - 4)) {
        hits.push({startStep: barStartStep + s, piece: 'tomHigh', velocity: randRange(rng, 0.65, 0.82)});
      }
    }
  }

  if (isFillBar && barSteps >= 8 && intensity !== 'calm') {
    const fillStart = barSteps - (intensity === 'intense' || intensity === 'chase' ? 8 : 6);
    const fillPieces: Array<'snare' | 'tomHigh' | 'tomMid' | 'tomLow'> = pick(rng, [
      ['snare', 'tomHigh', 'tomMid', 'tomLow'],
      ['tomHigh', 'tomHigh', 'tomMid', 'tomLow'],
      ['snare', 'snare', 'tomMid', 'tomLow'],
    ]);
    const span = barSteps - fillStart;
    for (let i = 0; i < span; i++) {
      const step = fillStart + i;
      if (step >= 0 && step < barSteps && (intensity === 'intense' || i % 2 === 0 || rng() > 0.3)) {
        const piece = fillPieces[Math.min(fillPieces.length - 1, Math.floor((i / span) * fillPieces.length))];
        hits.push({
          startStep: barStartStep + step,
          piece,
          velocity: 0.64 + (i / span) * 0.34,
        });
      }
    }
  }

  return hits;
}

type PadPatternStyle =
  | 'sustain'
  | 'arp_up'
  | 'arp_down'
  | 'arp_pendulum'
  | 'dyads_jump'
  | 'dyads_syncopated'
  | 'bass_mirror_rhythm'
  | 'melodic_seed'
  | 'broken_cascade'
  | 'rhythmic_stabs'
  | 'skank_offbeat'
  | 'power_8ths';

interface PadMotifConfig {
  seedDegrees: number[];
  seedRhythm: number[];
  dyadGrouped: boolean;
  bassMirrorSub: 'syncopated' | 'gallop' | 'bounce_8ths';
}

function createPadMotifConfig(rng: Rng): PadMotifConfig {
  const seedDegrees = pick(rng, [
    [0, 2, 4, 2],
    [4, 2, 1, 0],
    [0, 1, 2, 4],
    [2, 4, 5, 4],
    [0, 4, 3, 2],
    [0, 2, 3, 4],
    [4, 3, 2, 0],
  ]);
  const seedRhythm = pick(rng, [
    [4, 4, 4, 4],
    [6, 2, 4, 4],
    [3, 3, 2, 4, 4],
    [4, 2, 2, 8],
    [2, 2, 4, 4, 4],
  ]);
  return {
    seedDegrees,
    seedRhythm,
    dyadGrouped: rng() > 0.45,
    bassMirrorSub: pick(rng, ['syncopated', 'gallop', 'bounce_8ths'] as const),
  };
}

function pickPadStyleForSection(
  rng: Rng,
  sectionType: SongSection['type'],
  intensity: MoodIntensity
): PadPatternStyle {
  if (sectionType === 'intro') {
    return pick(
      rng,
      intensity === 'calm'
        ? (['sustain', 'broken_cascade', 'arp_up', 'melodic_seed'] as const)
        : (['broken_cascade', 'arp_up', 'dyads_jump', 'sustain'] as const)
    );
  }
  if (sectionType === 'pre') {
    return pick(
      rng,
      intensity === 'calm'
        ? (['arp_up', 'broken_cascade', 'sustain', 'dyads_jump'] as const)
        : (['power_8ths', 'rhythmic_stabs', 'arp_up', 'dyads_syncopated', 'bass_mirror_rhythm'] as const)
    );
  }
  if (sectionType === 'bridge') {
    return pick(rng, [
      'melodic_seed',
      'broken_cascade',
      'arp_pendulum',
      'dyads_jump',
      'sustain',
    ] as const);
  }
  if (sectionType === 'outro') {
    return pick(rng, ['broken_cascade', 'arp_down', 'melodic_seed', 'sustain'] as const);
  }
  if (sectionType === 'chorus' || sectionType === 'solo') {
    if (intensity === 'intense' || intensity === 'chase') {
      return pick(rng, [
        'bass_mirror_rhythm',
        'power_8ths',
        'dyads_syncopated',
        'rhythmic_stabs',
        'arp_up',
        'dyads_jump',
        'sustain',
      ] as const);
    }
    if (intensity === 'calm') {
      return pick(rng, [
        'arp_pendulum',
        'broken_cascade',
        'skank_offbeat',
        'dyads_jump',
        'melodic_seed',
        'sustain',
      ] as const);
    }
    return pick(rng, [
      'dyads_syncopated',
      'power_8ths',
      'skank_offbeat',
      'bass_mirror_rhythm',
      'arp_up',
      'rhythmic_stabs',
      'melodic_seed',
      'sustain',
    ] as const);
  }

  // Verse: high diversity of arpeggios, jumping dyads, skanks, melodic seeds & rhythmic grooves
  if (intensity === 'calm') {
    return pick(rng, [
      'arp_up',
      'arp_pendulum',
      'broken_cascade',
      'skank_offbeat',
      'melodic_seed',
      'dyads_jump',
      'sustain',
    ] as const);
  }
  if (intensity === 'intense' || intensity === 'chase') {
    return pick(rng, [
      'dyads_jump',
      'power_8ths',
      'bass_mirror_rhythm',
      'arp_up',
      'arp_down',
      'dyads_syncopated',
      'melodic_seed',
    ] as const);
  }
  return pick(rng, [
    'arp_pendulum',
    'skank_offbeat',
    'power_8ths',
    'dyads_jump',
    'melodic_seed',
    'bass_mirror_rhythm',
    'broken_cascade',
    'dyads_syncopated',
  ] as const);
}

function getPadVariationType(style: PadPatternStyle): VariationType | null {
  switch (style) {
    case 'arp_up':
    case 'arp_down':
    case 'arp_pendulum':
      return 'pad_arpeggio';
    case 'dyads_jump':
    case 'dyads_syncopated':
      return 'pad_dyads';
    case 'melodic_seed':
      return 'pad_melodic_seed';
    case 'bass_mirror_rhythm':
    case 'rhythmic_stabs':
    case 'skank_offbeat':
    case 'power_8ths':
      return 'pad_rhythm';
    case 'broken_cascade':
      return 'pad_cascade';
    case 'sustain':
    default:
      return null;
  }
}

function generatePadBarSegmentEvents(
  barIndex: number,
  barStartStep: number,
  segOffsetInBar: number,
  segSteps: number,
  barSteps: number,
  span: ChordSpan,
  rootMidi: number,
  scale: ScaleDefinition,
  intensity: MoodIntensity,
  padStyle: PadPatternStyle,
  motifConfig: PadMotifConfig
): ChordEvent[] {
  const segEndInBar = segOffsetInBar + segSteps;
  const voicedNotes = span.midiNotes;
  const {degree, flavor, symbol} = span;

  const sorted = Array.from(new Set(voicedNotes)).sort((a, b) => a - b);
  while (sorted.length < 4 && sorted.length > 0) {
    sorted.push(sorted[sorted.length % 2] + 12);
  }

  // Keep arp/dyad/seed voices inside comfortable pad mid-range (C3..G5)
  const padPool = sorted.map((n) => (n < 48 ? n + 12 : n > 82 ? n - 12 : n));
  const uniquePool = Array.from(new Set(padPool)).sort((a, b) => a - b);
  while (uniquePool.length < 4 && uniquePool.length > 0) {
    uniquePool.push(uniquePool[uniquePool.length - 2 >= 0 ? uniquePool.length - 2 : 0] + 12);
  }

  const events: ChordEvent[] = [];

  if (padStyle === 'skank_offbeat') {
    const rawSkank = barSteps === 12 ? [2, 6, 10] : [2, 6, 10, 14];
    const offsets = rawSkank.filter((s) => s >= segOffsetInBar && s < segEndInBar);
    const skankNotes = uniquePool.slice(1, 4);
    for (const s of offsets) {
      events.push({
        barIndex,
        startStep: barStartStep + s,
        durationSteps: Math.min(1.1, segEndInBar - s),
        degree,
        flavor,
        midiNotes: skankNotes.length >= 2 ? skankNotes : uniquePool,
        symbol,
        staccato: true,
        articulated: true,
        padStyle,
      });
    }
    return events;
  }

  if (padStyle === 'power_8ths') {
    const dyad = [uniquePool[0], uniquePool[Math.min(2, uniquePool.length - 1)]];
    for (let s = segOffsetInBar; s < segEndInBar; s += 2) {
      const isDownbeat = s === 0 || s === segOffsetInBar;
      events.push({
        barIndex,
        startStep: barStartStep + s,
        durationSteps: Math.min(1.45, segEndInBar - s),
        degree,
        flavor,
        midiNotes: isDownbeat ? uniquePool.slice(0, 3) : dyad,
        symbol,
        staccato: !isDownbeat,
        articulated: true,
        padStyle,
      });
    }
    return events;
  }

  if (padStyle === 'broken_cascade') {
    const entryStep = barSteps >= 16 ? (intensity === 'calm' ? 4 : 2) : 3;
    const count = Math.min(uniquePool.length, 4);
    for (let i = 0; i < count; i++) {
      const s = segOffsetInBar + i * entryStep;
      if (s < segEndInBar) {
        events.push({
          barIndex,
          startStep: barStartStep + s,
          durationSteps: Math.max(1.2, segEndInBar - s - 0.25),
          degree,
          flavor,
          midiNotes: [uniquePool[i]],
          symbol,
          articulated: true,
          padStyle,
        });
      }
    }
    return events;
  }

  if (padStyle === 'arp_up' || padStyle === 'arp_down' || padStyle === 'arp_pendulum') {
    const extendedPool = [...uniquePool];
    if (extendedPool[0] + 12 <= 86) {
      extendedPool.push(extendedPool[0] + 12);
    }

    const stepGrid =
      intensity === 'calm'
        ? barSteps === 12
          ? [0, 3, 6, 9]
          : [0, 4, 6, 8, 12, 14]
        : intensity === 'chase' || intensity === 'intense'
          ? Array.from({length: Math.floor(barSteps / 2)}, (_, i) => i * 2)
          : barSteps >= 16
            ? [0, 2, 4, 6, 8, 10, 12, 14]
            : [0, 2, 4, 6, 8, 10];

    const seqIndices =
      padStyle === 'arp_up'
        ? [0, 1, 2, 3, 4]
        : padStyle === 'arp_down'
          ? [4, 3, 2, 1, 0]
          : [0, 1, 2, 3, 4, 3, 2, 1];

    const filteredGrid = stepGrid.filter((s) => s >= segOffsetInBar && s < segEndInBar);
    for (let i = 0; i < filteredGrid.length; i++) {
      const s = filteredGrid[i];
      const nextS = i + 1 < filteredGrid.length ? filteredGrid[i + 1] : segEndInBar;
      const note = extendedPool[seqIndices[i % seqIndices.length] % extendedPool.length];
      const dur =
        intensity === 'calm'
          ? Math.min(segEndInBar - s + 0.35, Math.max(1.6, nextS - s + 0.5))
          : Math.max(0.85, nextS - s - 0.15);

      events.push({
        barIndex,
        startStep: barStartStep + s,
        durationSteps: dur,
        degree,
        flavor,
        midiNotes: i === 0 ? [uniquePool[0], note === uniquePool[0] ? uniquePool[2] : note] : [note],
        symbol,
        articulated: true,
        padStyle,
      });
    }
    return events;
  }

  if (padStyle === 'dyads_jump' || padStyle === 'dyads_syncopated') {
    const pairA = [uniquePool[0], uniquePool[1]];
    const pairB =
      uniquePool.length >= 4
        ? [uniquePool[2], uniquePool[3]]
        : [uniquePool[1], uniquePool[2]];

    if (padStyle === 'dyads_syncopated') {
      const rawOffsets = barSteps >= 16 ? [0, 3, 6, 8, 10, 14] : [0, 3, 6, 8, 10];
      const offsets = rawOffsets.filter((s) => s >= segOffsetInBar && s < segEndInBar);
      if (offsets.length === 0 || offsets[0] > segOffsetInBar) {
        offsets.unshift(segOffsetInBar);
      }
      for (let i = 0; i < offsets.length; i++) {
        const s = offsets[i];
        const nextS = i + 1 < offsets.length ? offsets[i + 1] : segEndInBar;
        const useB = i === 2 || i === 3 || i === 5;
        events.push({
          barIndex,
          startStep: barStartStep + s,
          durationSteps: Math.max(1.1, nextS - s - 0.2),
          degree,
          flavor,
          midiNotes: useB ? pairB : pairA,
          symbol,
          staccato: true,
          articulated: true,
          padStyle,
        });
      }
    } else {
      const stepSize = intensity === 'calm' ? 4 : 2;
      for (let s = segOffsetInBar, idx = 0; s < segEndInBar; s += stepSize, idx++) {
        const useB = motifConfig.dyadGrouped ? Math.floor(idx / 2) % 2 === 1 : idx % 2 === 1;
        events.push({
          barIndex,
          startStep: barStartStep + s,
          durationSteps: Math.min(segEndInBar - s, Math.max(1.1, stepSize * 0.9)),
          degree,
          flavor,
          midiNotes: useB ? pairB : pairA,
          symbol,
          articulated: true,
          padStyle,
        });
      }
    }
    return events;
  }

  if (padStyle === 'bass_mirror_rhythm') {
    const lowPair = [uniquePool[0], uniquePool[Math.min(2, uniquePool.length - 1)]];
    const upperPair =
      uniquePool.length >= 4
        ? [uniquePool[1], uniquePool[2], uniquePool[3]]
        : [uniquePool[1], uniquePool[2]];

    if (motifConfig.bassMirrorSub === 'gallop') {
      for (let beat = 0; beat < barSteps; beat += 4) {
        const subOffsets = [0, 2, 3];
        for (let i = 0; i < subOffsets.length; i++) {
          const s = beat + subOffsets[i];
          if (s >= segOffsetInBar && s < segEndInBar) {
            events.push({
              barIndex,
              startStep: barStartStep + s,
              durationSteps: i === 0 ? Math.min(1.65, segEndInBar - s) : 0.85,
              degree,
              flavor,
              midiNotes: i === 0 ? lowPair : upperPair.slice(0, 2),
              symbol,
              staccato: true,
              articulated: true,
              padStyle,
            });
          }
        }
      }
    } else if (motifConfig.bassMirrorSub === 'syncopated') {
      const rawOffsets = barSteps >= 16 ? [0, 3, 6, 8, 10, 14] : [0, 3, 6, 8, 10];
      const offsets = rawOffsets.filter((s) => s >= segOffsetInBar && s < segEndInBar);
      if (offsets.length === 0 || offsets[0] > segOffsetInBar) {
        offsets.unshift(segOffsetInBar);
      }
      for (let i = 0; i < offsets.length; i++) {
        const s = offsets[i];
        const nextS = i + 1 < offsets.length ? offsets[i + 1] : segEndInBar;
        const isAnchor = s === segOffsetInBar || s === 8;
        events.push({
          barIndex,
          startStep: barStartStep + s,
          durationSteps: Math.max(1.0, nextS - s - 0.2),
          degree,
          flavor,
          midiNotes: isAnchor ? lowPair : upperPair,
          symbol,
          staccato: true,
          articulated: true,
          padStyle,
        });
      }
    } else {
      for (let s = segOffsetInBar; s < segEndInBar; s += 2) {
        const isOff = s % 4 === 2 && s > segOffsetInBar;
        events.push({
          barIndex,
          startStep: barStartStep + s,
          durationSteps: Math.min(1.6, segEndInBar - s),
          degree,
          flavor,
          midiNotes: isOff ? upperPair.slice(0, 2) : lowPair,
          symbol,
          staccato: true,
          articulated: true,
          padStyle,
        });
      }
    }
    return events;
  }

  if (padStyle === 'melodic_seed') {
    const padAnchorBase = 48 + (rootMidi % 12);
    const seedRhythm = fitRhythmToBarLength(motifConfig.seedRhythm, segSteps);
    let cursor = segOffsetInBar;
    let noteIdx = 0;

    for (let i = 0; i < seedRhythm.length; i++) {
      const dur = seedRhythm[i];
      if (dur < 0) {
        cursor += Math.abs(dur);
        continue;
      }

      const relDeg = motifConfig.seedDegrees[(noteIdx + barIndex) % motifConfig.seedDegrees.length];
      let seedMidi = scaleDegreeToMidi(padAnchorBase + 12, scale, degree + relDeg);
      while (seedMidi < 55) seedMidi += 12;
      while (seedMidi > 78) seedMidi -= 12;

      const stepNotes =
        cursor === segOffsetInBar
          ? Array.from(new Set([uniquePool[0], seedMidi]))
          : [seedMidi];

      events.push({
        barIndex,
        startStep: barStartStep + cursor,
        durationSteps: Math.max(1.0, dur - 0.15),
        degree,
        flavor,
        midiNotes: stepNotes,
        symbol,
        articulated: true,
        padStyle,
      });

      cursor += dur;
      noteIdx++;
    }
    return events;
  }

  // rhythmic_stabs
  const rawStabOffsets = barSteps >= 16 ? [0, 3, 6, 8, 12] : [0, 4, 8];
  const stabOffsets = rawStabOffsets.filter((s) => s >= segOffsetInBar && s < segEndInBar);
  if (stabOffsets.length === 0 || stabOffsets[0] > segOffsetInBar) {
    stabOffsets.unshift(segOffsetInBar);
  }
  for (let i = 0; i < stabOffsets.length; i++) {
    const s = stabOffsets[i];
    const nextS = i + 1 < stabOffsets.length ? stabOffsets[i + 1] : segEndInBar;
    events.push({
      barIndex,
      startStep: barStartStep + s,
      durationSteps: Math.max(1.1, Math.min(2.1, nextS - s - 0.25)),
      degree,
      flavor,
      midiNotes: i % 2 === 1 ? uniquePool.slice(1, 3) : voicedNotes,
      symbol,
      staccato: true,
      articulated: true,
      padStyle,
    });
  }
  return events;
}

// ---------------------------------------------------------------------------
// 3. FULL TRACK COMPOSITION GENERATOR WITH MOOD PROFILES
// ---------------------------------------------------------------------------

const VARIATION_CATALOG: Record<VariationType, {label: string; description: string}> = {
  mute_melody: {label: 'Odłączenie melodii', description: 'Chwilowe wyciszenie głosu prowadzącego dla oddechu harmonicznego'},
  mute_bass: {label: 'Odłączenie basu', description: 'Wycofanie pasma basowego, eksponujące pady i rytm'},
  mute_drums: {label: 'Odłączenie perkusji', description: 'Przestrzenny fragment bez stopy i werbla'},
  mute_pads: {label: 'Odłączenie padów', description: 'Wyciszenie akordów tła, eksponujące sam rytm, bas i linię główną'},
  half_drop_melody: {label: 'Późne wejście melodii', description: 'Melodia dołącza dopiero w drugiej połowie sekcji dla budowania napięcia'},
  half_drop_bass: {label: 'Wejście basu w połowie', description: 'Pasmo basowe wchodzi z impetem od połowy sekcji'},
  half_time_drums: {label: 'Perkusja Half-Time', description: 'Zwolniony ciężki puls stopy i werbla o połowę wolniejszy'},
  hihat_16ths: {label: 'Szesnastkowy Hi-Hat', description: 'Gęste tykanie talerzy na 16-tkach napędzające przejście przed refrenem'},
  noise_riser: {label: 'Narastający szum (Riser)', description: 'Przefiltrowana fala szumu budująca napięcie tuż przed kulminacją'},
  modulation_up: {label: 'Modulacja tonacji w górę', description: 'Podniesienie całego finałowego refrenu o półton lub cały ton w górę'},
  octave_lift: {label: 'Skok melodii o oktawę', description: 'Finałowe uniesienie motywu głównego o oktawę wyżej'},
  meter_break: {label: 'Złamanie metrum', description: 'Asymetryczny takt końcowy (3/4 lub 7/8) przełamujący puls'},
  harmonize_melody: {label: 'Harmonizacja melodii', description: 'Podwojenie linii melodycznej w tercji lub kwincie skali'},
  solo_lead: {label: 'Solówka', description: 'Wirtuozerska improwizacja w skali o podwyższonej gęstości'},
  deep_echo: {label: 'Głębokie echo', description: 'Zwiększony feedback linii opóźniającej na melodii i padach'},
  melody_tremolo: {label: 'Tremolo melodii', description: 'Pulsująca modulacja amplitudy głosu prowadzącego'},
  pad_filter_sweep: {label: 'Przemiatanie filtra', description: 'Dynamiczne otwarcie i zamknięcie filtra na akordach'},
  pad_arpeggio: {label: 'Arpeggio padów', description: 'Rozbicie akordów padów na płynące sekwencje arpeggio'},
  pad_dyads: {label: 'Przeskok dwudźwięków', description: 'Rytmiczne przeskakiwanie padów między parami dźwięków akordu'},
  pad_melodic_seed: {label: 'Zalążek melodii w padach', description: 'Kontrapunktowy motyw melodyczny grany przez ścieżkę padów'},
  pad_rhythm: {label: 'Rytm padów', description: 'Pulsacyjne podziały rytmiczne padów inspirowane linią basu'},
  pad_cascade: {label: 'Kaskada akordu', description: 'Stopniowe dokładanie kolejnych składników akordu w trakcie taktu'},
  variable_harmony: {label: 'Zmienny rytm akordów', description: 'Akordy o różnej długości (0.5, 1, 1.5 oraz 2 takty) w obrębie sekcji'},
  drum_fill: {label: 'Przejścia tomowe', description: 'Rozbudowane przejścia perkusyjne na granicach sekcji'},
  rhythmic_break: {label: 'Break rytmiczny', description: 'Zatrzymanie rytmu w przedostatnim takcie sekcji'},
};

export function generateProceduralTrack(
  selectedMoodId: MoodId = 'random',
  customSeed?: string,
  overrides?: {rootOffset?: number; scaleId?: string}
): GeneratedTrack {
  const cleanedSeed = customSeed?.replace(/\D/g, '').slice(0, 19);
  const seed = cleanedSeed && cleanedSeed.length > 0 ? cleanedSeed : generateRandom19DigitSeed();

  // Resolve concrete mood: 'random' uses true randomness (Math.random) so mood selection is genuinely random
  const concreteMoods = MOOD_DEFINITIONS.filter((m) => m.id !== 'random');
  const mood: MoodDefinition =
    selectedMoodId === 'random'
      ? concreteMoods[Math.floor(Math.random() * concreteMoods.length)]
      : (MOOD_DEFINITIONS.find((m) => m.id === selectedMoodId) ?? concreteMoods[0]);

  // Seed the PRNG with both the 19-digit seed and the concrete mood id so same seed differs per mood
  const rng = createRng(`${seed}:${mood.id}`);

  const intensity = mood.intensity;

  // 1. Scale, Root, Meter, BPM calibrated to mood (supporting deterministic key/scale override)
  const sampledRootOffset = randInt(rng, 0, 11);
  const rootOffset =
    overrides?.rootOffset !== undefined
      ? ((overrides.rootOffset % 12) + 12) % 12
      : sampledRootOffset;
  const rootNote = NOTE_NAMES[rootOffset];
  const rootMidi = 48 + rootOffset;

  const preferredScales = SCALES.filter((s) => mood.preferredScaleIds.includes(s.id));
  const sampledScale = pick(rng, preferredScales.length > 0 ? preferredScales : SCALES);
  const scale =
    (overrides?.scaleId ? SCALES.find((s) => s.id === overrides.scaleId) : undefined) ??
    sampledScale;

  const baseMeter: '4/4' | '3/4' =
    mood.allowThreeFour && rng() > 0.62 ? '3/4' : '4/4';
  const bpm = randInt(rng, mood.bpmRange[0], mood.bpmRange[1]);
  const stepDurationSec = 60 / bpm / 4;

  // 2. Generate 4 mood-matched procedural instruments (with scale-tuned drums!)
  const drums = generateDrumKitPatch(rng, rootMidi, scale, intensity);
  const bass = generateBassPatch(rng, intensity);
  const pad = generatePadPatch(rng, intensity);
  const melody = generateMelodyPatch(rng, intensity);

  // 3. Pick drum groove matching mood intensity + compute groove swing & lo-fi tape warmth
  let groove: DrumGrooveTemplate;
  if (baseMeter === '3/4') {
    const matching34 = DRUM_GROOVES_3_4.filter((g) => g.intensity === intensity);
    groove = pick(rng, matching34.length > 0 ? matching34 : DRUM_GROOVES_3_4);
  } else {
    const matching44 = DRUM_GROOVES_4_4.filter((g) => g.intensity === intensity);
    groove = pick(rng, matching44.length > 0 ? matching44 : DRUM_GROOVES_4_4);
  }

  const swingAmount = groove.swingRange
    ? randRange(rng, groove.swingRange[0], groove.swingRange[1])
    : (intensity === 'calm' || intensity === 'medium') && rng() > 0.8
      ? randRange(rng, 0.05, 0.11)
      : 0;

  const lofiMasterCutoff =
    drums.lofiCutoff !== undefined || (intensity === 'calm' && rng() > 0.76)
      ? randRange(rng, 3800, 5600)
      : undefined;

  const bassStyle = pickBassStyleForIntensity(rng, intensity, baseMeter);

  // 4. Chord progressions (mix Markov chain progressions with 100+ preset progressions!)
  const progPool =
    intensity === 'intense'
      ? [...INTENSE_CHORD_PROGRESSIONS, ...INTENSE_CHORD_PROGRESSIONS, ...CHORD_PROGRESSIONS.slice(25, 45)]
      : CHORD_PROGRESSIONS;

  const pickOrMarkovProg = (): ProgressionStepTemplate[] =>
    rng() < 0.42 ? generateMarkovProgression(rng, scale, intensity, 4) : pick(rng, progPool);

  const verseProgA = pickOrMarkovProg();
  const verseProgB = pickOrMarkovProg();
  const preProgA = pickOrMarkovProg();
  const preProgB = pickOrMarkovProg();
  const chorusProgA = pickOrMarkovProg();
  const chorusProgB = pickOrMarkovProg();
  const bridgeProgA = pickOrMarkovProg();
  const bridgeProgB = pickOrMarkovProg();
  const introProg = verseProgA.slice(0, 4);

  // 5. Melodic motifs & Pad pattern motifs calibrated to mood intensity
  const useCellPhrasing = rng() > 0.45;
  const verseMotif = createMotifTemplate(rng, intensity, 0);
  const preMotif = createMotifTemplate(rng, intensity === 'calm' ? 'medium' : intensity, 0);
  const chorusMotif = createMotifTemplate(rng, intensity, rng() > 0.45 ? 1 : 0);
  const bridgeMotif = createMotifTemplate(rng, intensity === 'intense' ? 'medium' : intensity, 0);
  const soloMotif = createMotifTemplate(rng, 'chase', 1);
  const padMotifConfig = createPadMotifConfig(rng);

  const sectionPadStyles: Record<SongSection['type'], PadPatternStyle> = {
    intro: pickPadStyleForSection(rng, 'intro', intensity),
    verse: pickPadStyleForSection(rng, 'verse', intensity),
    pre: pickPadStyleForSection(rng, 'pre', intensity),
    chorus: pickPadStyleForSection(rng, 'chorus', intensity),
    bridge: pickPadStyleForSection(rng, 'bridge', intensity),
    solo: pickPadStyleForSection(rng, 'solo', intensity),
    outro: pickPadStyleForSection(rng, 'outro', intensity),
    ending: 'sustain',
  };

  // 6. Structure & mood-appropriate variations
  const structure = pick(rng, SONG_STRUCTURES);
  const usedVariationLabels = new Set<string>();
  const sections: SongSection[] = [];
  let runningTime = 0;
  let prevPadNotes: number[] | null = null;
  let runningMelodyDeg = pick(rng, [0, 2, 4]);
  const baseBarSteps = baseMeter === '3/4' ? 12 : 16;

  const verseCount = structure.sections.filter((s) => s.type === 'verse').length;
  const chorusCount = structure.sections.filter((s) => s.type === 'chorus').length;
  let seenVerse = 0;
  let seenChorus = 0;
  let activeModulationSemitones = 0;

  for (let sIdx = 0; sIdx < structure.sections.length; sIdx++) {
    const spec = structure.sections[sIdx];
    const nextSpec = sIdx + 1 < structure.sections.length ? structure.sections[sIdx + 1] : null;
    const variations: SectionVariation[] = [];

    if (spec.type === 'verse') seenVerse++;
    if (spec.type === 'chorus') seenChorus++;

    const addVar = (type: VariationType) => {
      if (!variations.some((v) => v.type === type)) {
        const info = VARIATION_CATALOG[type];
        variations.push({type, label: info.label, description: info.description});
        usedVariationLabels.add(info.label);
      }
    };

    if (spec.type === 'intro') {
      addVar('mute_melody');
      if (intensity === 'calm' || rng() > 0.45) addVar('mute_bass');
      if (intensity === 'calm') addVar('mute_drums');
      if (rng() > 0.45) addVar('pad_filter_sweep');
    } else if (spec.type === 'verse') {
      if (intensity === 'calm' && rng() > 0.4) addVar('mute_drums');
      if (seenVerse === 1 && rng() > 0.55) addVar('mute_melody');
      if (seenVerse === 1 && rng() > 0.72) addVar('mute_pads');
      if (seenVerse === 2 && rng() > 0.55) addVar('half_drop_melody');
      if (seenVerse === 2 && rng() > 0.5) addVar('melody_tremolo');
      if (
        (mood.id === 'boss' || mood.id === 'escape' || seenVerse === verseCount) &&
        rng() > (mood.id === 'boss' ? 0.3 : 0.55)
      ) {
        addVar('meter_break');
      }
    } else if (spec.type === 'pre') {
      addVar('pad_filter_sweep');
      if (intensity !== 'calm' && rng() > 0.35) addVar('hihat_16ths');
      if (rng() > 0.5) addVar('half_drop_bass');
    } else if (spec.type === 'chorus') {
      if (seenChorus >= 2 || intensity === 'intense' || mood.id === 'triumph') {
        addVar('harmonize_melody');
      }
      if (seenChorus === chorusCount && rng() > 0.4) addVar('deep_echo');
      if (intensity !== 'calm' && rng() > 0.4) addVar('drum_fill');
      if (seenChorus === 1 && intensity !== 'calm' && rng() > 0.78) addVar('half_time_drums');
      if (seenChorus === chorusCount && chorusCount >= 2 && rng() > 0.62) {
        addVar('modulation_up');
      }
      if (seenChorus === chorusCount && melody.registerShiftOctaves < 1 && rng() > 0.55) {
        addVar('octave_lift');
      }
    } else if (spec.type === 'bridge') {
      if (intensity !== 'intense' || rng() > 0.45) addVar('mute_drums');
      if (intensity === 'calm' || rng() > 0.5) addVar('mute_bass');
      if (intensity !== 'calm' && rng() > 0.65) addVar('half_time_drums');
      addVar('pad_filter_sweep');
      if (rng() > 0.4) addVar('meter_break');
    } else if (spec.type === 'solo') {
      addVar('solo_lead');
      if (rng() > 0.35) addVar('harmonize_melody');
      if (rng() > 0.45) addVar('deep_echo');
      if (intensity !== 'calm') addVar('drum_fill');
      if (intensity !== 'calm' && rng() > 0.55) addVar('hihat_16ths');
    } else if (spec.type === 'outro') {
      if (rng() > 0.35) addVar('mute_drums');
      addVar('deep_echo');
      if (rng() > 0.4) addVar('mute_bass');
      if (rng() > 0.72) addVar('mute_pads');
    }

    // Add tension riser leading into Chorus or Solo
    if (
      nextSpec &&
      (nextSpec.type === 'chorus' || nextSpec.type === 'solo') &&
      spec.type !== 'chorus' &&
      intensity !== 'calm' &&
      (spec.type === 'pre' || rng() > 0.58)
    ) {
      addVar('noise_riser');
    }

    if (
      spec.type !== 'intro' &&
      spec.type !== 'outro' &&
      intensity !== 'calm' &&
      rng() > 0.72
    ) {
      addVar('rhythmic_break');
    }

    const hasVar = (t: VariationType) => variations.some((v) => v.type === t);

    // Prevent incompatible combinations
    if (hasVar('mute_pads') && hasVar('pad_filter_sweep')) {
      const idx = variations.findIndex((v) => v.type === 'pad_filter_sweep');
      if (idx >= 0) variations.splice(idx, 1);
    }

    const barLengthsSteps: number[] = [];
    for (let b = 0; b < spec.bars; b++) {
      if (hasVar('meter_break') && b === spec.bars - 1) {
        barLengthsSteps.push(baseBarSteps === 16 ? pick(rng, [12, 14]) : 10);
      } else {
        barLengthsSteps.push(baseBarSteps);
      }
    }

    const progA =
      spec.type === 'chorus'
        ? chorusProgA
        : spec.type === 'pre'
          ? preProgA
          : spec.type === 'bridge' || spec.type === 'solo'
            ? bridgeProgA
            : spec.type === 'intro' || spec.type === 'outro'
              ? introProg
              : verseProgA;

    const progB =
      spec.type === 'chorus'
        ? chorusProgB
        : spec.type === 'pre'
          ? preProgB
          : spec.type === 'bridge' || spec.type === 'solo'
            ? bridgeProgB
            : verseProgB;

    const motif =
      spec.type === 'chorus'
        ? chorusMotif
        : spec.type === 'pre'
          ? preMotif
          : spec.type === 'bridge'
            ? bridgeMotif
            : spec.type === 'solo'
              ? soloMotif
              : verseMotif;

    const padStyleForSection = sectionPadStyles[spec.type] ?? 'sustain';
    if (!hasVar('mute_pads')) {
      const padVarType = getPadVariationType(padStyleForSection);
      if (padVarType) {
        addVar(padVarType);
      }
    }

    if (hasVar('modulation_up') && activeModulationSemitones === 0) {
      activeModulationSemitones = rng() > 0.45 ? 2 : 1;
    }

    // Build variable harmonic timeline (0.5, 1, 1.5, 2-bar chord spans across 4 or 8 bars)
    const harmonicBuild = buildSectionChordSpans(
      rng,
      spec.type,
      spec.bars,
      barLengthsSteps,
      progA,
      progB,
      rootMidi,
      scale,
      prevPadNotes
    );
    const chordSpans = harmonicBuild.spans;
    prevPadNotes = harmonicBuild.prevPadNotes;
    if (harmonicBuild.hasVariableHarmony && !hasVar('mute_pads')) {
      addVar('variable_harmony');
    }

    const barSlices = sliceSpansByBars(chordSpans, barLengthsSteps);

    const chords: ChordEvent[] = [];
    const bassNotes: NoteEvent[] = [];
    const melodyNotes: NoteEvent[] = [];
    const drumHits: DrumHitEvent[] = [];
    const risers: NoiseRiserEvent[] = [];

    const breakBarIdx = hasVar('rhythmic_break') ? spec.bars - 2 : -1;
    const totalSteps = barLengthsSteps.reduce((a, b) => a + b, 0);
    const halfSectionSteps = Math.floor(totalSteps / 2);

    // 6a. Pads across variable chord spans
    if (!hasVar('mute_pads')) {
      if (padStyleForSection === 'sustain') {
        for (const span of chordSpans) {
          if (breakBarIdx >= 0 && span.barIndex === breakBarIdx) {
            chords.push({
              barIndex: span.barIndex,
              startStep: span.startStep,
              durationSteps: Math.min(4, span.durationSteps),
              degree: span.degree,
              flavor: span.flavor,
              midiNotes: span.midiNotes,
              symbol: span.symbol,
              staccato: true,
              articulated: true,
              padStyle: 'rhythmic_stabs',
            });
          } else {
            chords.push({
              barIndex: span.barIndex,
              startStep: span.startStep,
              durationSteps: span.durationSteps,
              degree: span.degree,
              flavor: span.flavor,
              midiNotes: span.midiNotes,
              symbol: span.symbol,
              padStyle: 'sustain',
            });
          }
        }
      } else {
        for (const slice of barSlices) {
          if (slice.barIndex === breakBarIdx) {
            if (slice.segOffsetInBar === 0) {
              chords.push({
                barIndex: slice.barIndex,
                startStep: slice.segStartStep,
                durationSteps: Math.min(4, slice.segSteps),
                degree: slice.span.degree,
                flavor: slice.span.flavor,
                midiNotes: slice.span.midiNotes,
                symbol: slice.span.symbol,
                staccato: true,
                articulated: true,
                padStyle: 'rhythmic_stabs',
              });
            }
          } else {
            const padEvents = generatePadBarSegmentEvents(
              slice.barIndex,
              slice.barStartStep,
              slice.segOffsetInBar,
              slice.segSteps,
              slice.barSteps,
              slice.span,
              rootMidi,
              scale,
              intensity,
              padStyleForSection,
              padMotifConfig
            );
            chords.push(...padEvents);
          }
        }
      }
    }

    // 6b. Bass across variable chord spans (with walking approach & optional portamento)
    if (!hasVar('mute_bass')) {
      const isSparseBass =
        spec.type === 'intro' || spec.type === 'outro' || spec.type === 'bridge';
      let emittedBreakBass = false;

      for (let sIdxSlice = 0; sIdxSlice < barSlices.length; sIdxSlice++) {
        const slice = barSlices[sIdxSlice];
        if (hasVar('half_drop_bass') && slice.segStartStep < halfSectionSteps) {
          continue;
        }
        const nextSlice = sIdxSlice + 1 < barSlices.length ? barSlices[sIdxSlice + 1] : null;
        if (slice.barIndex === breakBarIdx) {
          if (!emittedBreakBass && slice.segOffsetInBar === 0) {
            const breakBase = 36 + (rootMidi % 12);
            let breakRoot = scaleDegreeToMidi(breakBase, scale, slice.span.degree);
            if (intensity === 'intense' && breakRoot - 12 >= 29) {
              breakRoot -= 12;
            }
            let breakFifth = scaleDegreeToMidi(breakBase, scale, slice.span.degree + 4);
            while (breakFifth <= breakRoot) breakFifth += 12;
            while (breakFifth - breakRoot > 12) breakFifth -= 12;

            bassNotes.push({
              startStep: slice.segStartStep,
              durationSteps: 3,
              midi: breakRoot,
              harmonyMidi: intensity === 'intense' ? breakFifth : undefined,
              velocity: 0.95,
            });
            emittedBreakBass = true;
          }
        } else {
          const bNotes = generateBassSegment(
            rng,
            slice.barStartStep,
            slice.segOffsetInBar,
            slice.segSteps,
            slice.barSteps,
            slice.span,
            rootMidi,
            scale,
            bassStyle,
            isSparseBass,
            intensity,
            nextSlice?.span.degree,
            bass.glideSec !== undefined
          );
          bassNotes.push(...bNotes);
        }
      }
    }

    // 6c. Drums bar-by-bar (supporting half-time & 16th hi-hats)
    if (!hasVar('mute_drums')) {
      let stepCursor = 0;
      const isHalfTime = hasVar('half_time_drums');
      const is16thHats = hasVar('hihat_16ths');

      for (let b = 0; b < spec.bars; b++) {
        const barSteps = barLengthsSteps[b];
        if (b === breakBarIdx) {
          drumHits.push({startStep: stepCursor, piece: 'kick', velocity: 0.95});
          drumHits.push({startStep: stepCursor, piece: 'crash', velocity: 0.72});
        } else {
          const isFillBar =
            b === spec.bars - 1 && (spec.type !== 'outro' || hasVar('drum_fill'));
          const isFirstChorusHit = b === 0 && (spec.type === 'chorus' || spec.type === 'solo');
          const hits = generateDrumBar(
            rng,
            groove,
            stepCursor,
            barSteps,
            isFirstChorusHit,
            isFillBar || (hasVar('drum_fill') && b % 4 === 3),
            spec.type === 'intro' || spec.type === 'outro',
            intensity,
            {
              halfTime: isHalfTime,
              force16thHats: is16thHats || (spec.type === 'pre' && b >= spec.bars - 2),
            }
          );
          drumHits.push(...hits);
        }
        stepCursor += barSteps;
      }
    }

    // 6d. Stepwise, phrased, pickup-aware melody (plus optional cell phrasing, half-drop & octave lift)
    if (!hasVar('mute_melody')) {
      const melodyRes = generateSectionMelody(
        rng,
        motif,
        spec.bars,
        barLengthsSteps,
        chordSpans,
        rootMidi,
        scale,
        spec.type === 'solo' || hasVar('solo_lead'),
        hasVar('harmonize_melody'),
        melody.registerShiftOctaves,
        intensity,
        runningMelodyDeg,
        {
          glideEnabled: melody.glideSec !== undefined,
          useCellPhrasing,
        }
      );
      const filteredNotes = hasVar('half_drop_melody')
        ? melodyRes.notes.filter((n) => n.startStep >= halfSectionSteps)
        : melodyRes.notes;

      if (hasVar('octave_lift')) {
        for (const n of filteredNotes) {
          if (n.midi + 12 <= 94) n.midi += 12;
          if (n.harmonyMidi !== undefined && n.harmonyMidi + 12 <= 96) n.harmonyMidi += 12;
          if (n.glideFromMidi !== undefined && n.glideFromMidi + 12 <= 94) n.glideFromMidi += 12;
        }
      }

      melodyNotes.push(...filteredNotes);
      runningMelodyDeg = melodyRes.endScaleDeg;
    }

    // 6e. Noise riser into chorus or solo
    if (hasVar('noise_riser')) {
      const riserDur = Math.min(totalSteps, baseBarSteps * 2);
      const riserStart = Math.max(0, totalSteps - riserDur);
      risers.push({
        startStep: riserStart,
        durationSteps: riserDur,
        startFreq: 380,
        endFreq: intensity === 'intense' || intensity === 'chase' ? 7600 : 5400,
        peakGain: intensity === 'intense' ? 0.28 : 0.22,
      });
    }

    // 6f. Apply active key modulation (final chorus & resolving tail)
    if (activeModulationSemitones !== 0) {
      for (const ch of chords) {
        ch.midiNotes = ch.midiNotes.map((m) => m + activeModulationSemitones);
        ch.symbol = transposeChordSymbol(ch.symbol, activeModulationSemitones);
      }
      for (const n of bassNotes) {
        n.midi += activeModulationSemitones;
        if (n.harmonyMidi !== undefined) n.harmonyMidi += activeModulationSemitones;
        if (n.glideFromMidi !== undefined) n.glideFromMidi += activeModulationSemitones;
      }
      for (const n of melodyNotes) {
        n.midi += activeModulationSemitones;
        if (n.harmonyMidi !== undefined) n.harmonyMidi += activeModulationSemitones;
        if (n.glideFromMidi !== undefined) n.glideFromMidi += activeModulationSemitones;
      }
    }

    const duration = totalSteps * stepDurationSec;

    sections.push({
      id: `sec-${sIdx}-${spec.type}`,
      type: spec.type,
      label: spec.label,
      bars: spec.bars,
      barLengthsSteps,
      totalSteps,
      startTime: runningTime,
      duration,
      chords,
      bassNotes,
      melodyNotes,
      drumHits,
      risers: risers.length > 0 ? risers : undefined,
      transposeSemitones: activeModulationSemitones || undefined,
      variations,
    });

    runningTime += duration;
  }

  // Final resolving tonic hit + fermata before the long reverb/echo decay tail
  const modulatedRootMidi = rootMidi + activeModulationSemitones;
  const finalFlavor: ChordFlavor = intensity === 'intense' ? 'wide_power' : 'add9';
  const finalTonicChord = buildChordMidi(modulatedRootMidi, scale, 0, finalFlavor, 48);
  const finalVoiced = applyVoiceLeading(prevPadNotes, finalTonicChord.notes);
  const finalSectionSteps = baseBarSteps;
  const finalSectionDur = finalSectionSteps * stepDurationSec;

  const melodyAnchor = modulatedRootMidi + 12 * (1 + melody.registerShiftOctaves);
  let finalMelodyMidi = scaleDegreeToMidi(melodyAnchor, scale, 0);
  while (finalMelodyMidi < 48) finalMelodyMidi += 12;
  while (finalMelodyMidi > 88) finalMelodyMidi -= 12;

  let finalMelodyHarmony = scaleDegreeToMidi(melodyAnchor, scale, 2);
  while (finalMelodyHarmony <= finalMelodyMidi) finalMelodyHarmony += 12;
  while (finalMelodyHarmony - finalMelodyMidi > 12) finalMelodyHarmony -= 12;

  const finalBassBase = 36 + (modulatedRootMidi % 12);
  let finalBassMidi = scaleDegreeToMidi(finalBassBase, scale, 0);
  if (intensity === 'intense' && finalBassMidi - 12 >= 29) {
    finalBassMidi -= 12;
  }
  while (finalBassMidi < 29) finalBassMidi += 12;

  let finalBassFifth = scaleDegreeToMidi(finalBassBase, scale, 4);
  while (finalBassFifth <= finalBassMidi + 12) finalBassFifth += 12;

  sections.push({
    id: `sec-${sections.length}-ending`,
    type: 'ending',
    label: 'Finał',
    bars: 1,
    barLengthsSteps: [finalSectionSteps],
    totalSteps: finalSectionSteps,
    startTime: runningTime,
    duration: finalSectionDur,
    chords: [
      {
        barIndex: 0,
        startStep: 0,
        durationSteps: finalSectionSteps,
        degree: 0,
        flavor: finalFlavor,
        midiNotes: finalVoiced,
        symbol: finalTonicChord.symbol,
      },
    ],
    bassNotes: [
      {
        startStep: 0,
        durationSteps: finalSectionSteps,
        midi: finalBassMidi,
        harmonyMidi: intensity === 'intense' ? finalBassFifth : undefined,
        velocity: 0.92,
      },
    ],
    melodyNotes: [
      {
        startStep: 0,
        durationSteps: finalSectionSteps,
        midi: finalMelodyMidi,
        velocity: 0.88,
        accent: true,
        harmonyMidi: finalMelodyHarmony,
      },
    ],
    drumHits: [
      {startStep: 0, piece: 'kick', velocity: intensity === 'calm' ? 0.65 : 0.92},
      ...(intensity !== 'calm'
        ? [{startStep: 0, piece: 'crash' as const, velocity: 0.72}]
        : []),
    ],
    transposeSemitones: activeModulationSemitones || undefined,
    variations: [
      {
        type: 'deep_echo',
        label: 'Finałowy akord + wybrzmienie',
        description: 'Ostatni dźwięk na tonice z długim wygaszeniem pogłosu i echa',
      },
    ],
  });

  const musicDuration = runningTime + finalSectionDur;
  const tailDuration = 4.6;
  const totalDuration = musicDuration + tailDuration;

  const title = generateProceduralEnglishTitle(rng, mood.id);

  return {
    seed,
    title,
    mood,
    bpm,
    stepDurationSec,
    swingAmount,
    lofiMasterCutoff,
    rootNote,
    rootMidi,
    scale,
    baseMeter,
    grooveName: groove.name,
    drums,
    bass,
    pad,
    melody,
    sections,
    musicDuration,
    tailDuration,
    totalDuration,
    activeVariationsSummary: Array.from(usedVariationLabels),
  };
}
