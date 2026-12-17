export type OscWaveType =
  | 'sine'
  | 'triangle'
  | 'sawtooth'
  | 'square'
  | 'organ'
  | 'hollow'
  | 'bright'
  | 'nasal'
  | 'custom_harmonic';

export type MoodId =
  | 'random'
  | 'rest'
  | 'exploration'
  | 'town'
  | 'frontier'
  | 'mystery'
  | 'tension'
  | 'chase'
  | 'escape'
  | 'combat'
  | 'battle'
  | 'boss'
  | 'triumph';

export type MoodIntensity = 'calm' | 'medium' | 'chase' | 'intense';

export interface MoodDefinition {
  id: MoodId;
  label: string;
  description: string;
  intensity: MoodIntensity;
  bpmRange: [number, number];
  preferredScaleIds: ScaleId[];
  allowThreeFour: boolean;
}

export type ScaleId =
  | 'minor'
  | 'major'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'harmonic_minor'
  | 'melodic_minor'
  | 'pentatonic_minor'
  | 'pentatonic_major'
  | 'blues';

export interface ScaleDefinition {
  id: ScaleId;
  name: string;
  intervals: number[]; // Semitones from root (5 to 7 notes)
  mood: string;
}

export interface DrumVoiceParams {
  label: string;
  wave: OscWaveType;
  startFreq: number;
  endFreq: number;
  pitchDecay: number;
  ampDecay: number;
  noiseMix: number; // 0..1
  noiseFilterType: 'lowpass' | 'bandpass' | 'highpass';
  noiseFilterFreq: number;
  noiseFilterQ: number;
  distortion: number; // 0..1
  metallicMix: number; // 0..1
  metallicBaseFreq: number;
  clapLayer?: boolean; // Multi-tap handclap layer on snare
  gain: number;
}

export interface DrumKitPatch {
  name: string;
  character: string;
  roomReverb: number; // 0..0.45
  lofiCutoff?: number; // Optional warm kit lowpass filter (e.g. 2800..5200 Hz)
  kick: DrumVoiceParams;
  snare: DrumVoiceParams;
  tomLow: DrumVoiceParams;
  tomMid: DrumVoiceParams;
  tomHigh: DrumVoiceParams;
  hihatClosed: DrumVoiceParams;
  hihatOpen: DrumVoiceParams;
  crash: DrumVoiceParams;
}

export type SynthEngineMode =
  | 'subtractive'
  | 'fm_bell'
  | 'ring_mod'
  | 'pwm_chorus'
  | 'pluck_perc'
  | 'organ_additive'
  | 'acid_lead'
  | 'warm_woodwind';

export interface SynthPatch {
  name: string;
  archetype: string;
  mode: SynthEngineMode;
  wave: OscWaveType;
  subWave: OscWaveType;
  customHarmonics?: number[]; // Partial amplitudes for PeriodicWave when wave === 'custom_harmonic'
  subMix: number; // 0..1
  subSemitones: number; // e.g. -12, 0, +7, +12, +19
  detuneCents: number; // 0..45
  fmRatio: number;
  fmDepth: number; // Hz
  ringModFreqRatio: number;
  glideSec?: number; // Portamento glide time in seconds (e.g. 0.04..0.12 for 808/lead)
  attack: number;
  decay: number;
  sustain: number;
  release: number;
  filterType: 'lowpass' | 'bandpass' | 'highpass';
  filterCutoff: number;
  filterResonance: number;
  filterEnvDepth: number;
  filterDecay: number;
  pitchEnvSemitones: number;
  pitchEnvDecay: number;
  attackNoiseMix: number;
  attackNoiseFreq: number;
  vibratoRate: number;
  vibratoDepth: number; // cents
  tremoloRate: number;
  tremoloDepth: number; // 0..1
  delayTimeBeats: number;
  delayFeedback: number;
  delayMix: number;
  reverbMix: number;
  saturation: number; // 0..1
  stereoWidth: number; // 0..1
  registerShiftOctaves: number; // -1, 0, +1
}

export type ChordFlavor =
  | 'triad'
  | '7'
  | 'sus2'
  | 'sus4'
  | 'add9'
  | 'power'
  | 'wide_power'
  | '9'
  | 'wide_sus4';

export interface ChordEvent {
  barIndex: number;
  startStep: number;
  durationSteps: number;
  degree: number;
  flavor: ChordFlavor;
  midiNotes: number[];
  symbol: string;
  staccato?: boolean; // For rhythmic chord stabs in intense/chase moods
  articulated?: boolean; // Use crisp attack/release for arpeggios, dyads, and rhythmic motifs
  padStyle?: string;
}

export interface NoteEvent {
  startStep: number;
  durationSteps: number;
  midi: number;
  velocity: number;
  accent?: boolean;
  harmonyMidi?: number; // Melody harmony or power-bass fifth/octave layer
  legatoGlide?: boolean; // Connected/overlapping phrasing & portamento
  glideFromMidi?: number; // Optional explicit source MIDI for pitch glide
}

export type DrumPiece =
  | 'kick'
  | 'snare'
  | 'tomLow'
  | 'tomMid'
  | 'tomHigh'
  | 'hihatClosed'
  | 'hihatOpen'
  | 'crash';

export interface DrumHitEvent {
  startStep: number;
  piece: DrumPiece;
  velocity: number;
}

export interface NoiseRiserEvent {
  startStep: number;
  durationSteps: number;
  startFreq: number;
  endFreq: number;
  peakGain: number;
}

export type SectionType =
  | 'intro'
  | 'verse'
  | 'pre'
  | 'chorus'
  | 'bridge'
  | 'solo'
  | 'outro'
  | 'ending';

export type VariationType =
  | 'mute_melody'
  | 'mute_bass'
  | 'mute_drums'
  | 'mute_pads'
  | 'half_drop_melody'
  | 'half_drop_bass'
  | 'half_time_drums'
  | 'hihat_16ths'
  | 'noise_riser'
  | 'modulation_up'
  | 'octave_lift'
  | 'meter_break'
  | 'harmonize_melody'
  | 'solo_lead'
  | 'deep_echo'
  | 'melody_tremolo'
  | 'pad_filter_sweep'
  | 'pad_arpeggio'
  | 'pad_dyads'
  | 'pad_melodic_seed'
  | 'pad_rhythm'
  | 'pad_cascade'
  | 'variable_harmony'
  | 'drum_fill'
  | 'rhythmic_break';

export interface SectionVariation {
  type: VariationType;
  label: string;
  description: string;
}

export interface SongSection {
  id: string;
  type: SectionType;
  label: string;
  bars: number;
  barLengthsSteps: number[];
  totalSteps: number;
  startTime: number;
  duration: number;
  chords: ChordEvent[];
  bassNotes: NoteEvent[];
  melodyNotes: NoteEvent[];
  drumHits: DrumHitEvent[];
  risers?: NoiseRiserEvent[];
  transposeSemitones?: number;
  variations: SectionVariation[];
}

export type TrackChannelId = 'drums' | 'bass' | 'pad' | 'melody';

export interface GeneratedTrack {
  seed: string;
  title: string;
  mood: MoodDefinition;
  bpm: number;
  stepDurationSec: number;
  swingAmount: number; // 0..0.24 (fractional offset of odd 16th steps)
  lofiMasterCutoff?: number; // Optional warm tape lowpass filter on master bus
  rootNote: string;
  rootMidi: number;
  scale: ScaleDefinition;
  baseMeter: '4/4' | '3/4';
  grooveName: string;
  drums: DrumKitPatch;
  bass: SynthPatch;
  pad: SynthPatch;
  melody: SynthPatch;
  sections: SongSection[];
  musicDuration: number;
  tailDuration: number;
  totalDuration: number;
  activeVariationsSummary: string[];
}
