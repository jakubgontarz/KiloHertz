import {midiToFreq, scaleDegreeToMidi} from './theoryEngine';
import {
  DrumKitPatch,
  DrumPiece,
  DrumVoiceParams,
  GeneratedTrack,
  NoiseRiserEvent,
  OscWaveType,
  SynthPatch,
  TrackChannelId,
} from './types';

const saturationCache = new Map<number, Float32Array<ArrayBuffer>>();
const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const periodicWaveCache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();

const HARMONIC_WAVE_TABLES: Record<'organ' | 'hollow' | 'bright' | 'nasal', number[]> = {
  organ: [1, 0.6, 0.4, 0.25, 0.15, 0.08],
  hollow: [1, 0, 0.33, 0, 0.2, 0, 0.14, 0, 0.1],
  bright: Array.from({length: 14}, (_, i) => 1 / (i + 1)),
  nasal: [1, 0.1, 0.9, 0.2, 0.7, 0.1, 0.4, 0.1, 0.2],
};

export function stepToTimeSec(step: number, stepSec: number, swingAmount = 0): number {
  if (swingAmount <= 0.0001) return step * stepSec;
  const floorStep = Math.floor(step);
  const frac = step - floorStep;
  const floorOdd = ((floorStep % 2) + 2) % 2 === 1;
  const offsetA = floorOdd ? swingAmount * stepSec : 0;
  const offsetB = !floorOdd ? swingAmount * stepSec : 0;
  return step * stepSec + offsetA + (offsetB - offsetA) * frac;
}

function applyOscWave(
  ctx: BaseAudioContext,
  osc: OscillatorNode,
  wave: OscWaveType,
  customHarmonics?: number[]
) {
  if (wave === 'sine' || wave === 'triangle' || wave === 'sawtooth' || wave === 'square') {
    osc.type = wave;
    return;
  }

  const harmonics =
    wave === 'custom_harmonic' && customHarmonics && customHarmonics.length > 0
      ? customHarmonics
      : HARMONIC_WAVE_TABLES[wave === 'custom_harmonic' ? 'organ' : wave];

  const cacheKey = wave === 'custom_harmonic' ? harmonics.join(',') : wave;
  let ctxMap = periodicWaveCache.get(ctx);
  if (!ctxMap) {
    ctxMap = new Map<string, PeriodicWave>();
    periodicWaveCache.set(ctx, ctxMap);
  }

  let periodic = ctxMap.get(cacheKey);
  if (!periodic) {
    const real = new Float32Array(harmonics.length + 1);
    const imag = new Float32Array(harmonics.length + 1);
    for (let i = 0; i < harmonics.length; i++) {
      imag[i + 1] = harmonics[i];
    }
    periodic = ctx.createPeriodicWave(real, imag);
    ctxMap.set(cacheKey, periodic);
  }
  osc.setPeriodicWave(periodic);
}

function getSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const key = Math.round(amount * 100);
  const existing = saturationCache.get(key);
  if (existing) return existing;

  const samples = 512;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = 1 + amount * 14;
  const norm = Math.tanh(k);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  saturationCache.set(key, curve);
  return curve;
}

export function getSharedNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = noiseCache.get(ctx);
  if (existing) return existing;
  const buf = createNoiseBuffer(ctx, 1.8);
  noiseCache.set(ctx, buf);
  return buf;
}

export function createNoiseBuffer(ctx: BaseAudioContext, seconds = 1.6): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function createProceduralReverbIR(
  ctx: BaseAudioContext,
  duration = 2.6,
  decay = 2.4
): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * duration);
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay);
      const white = (Math.random() * 2 - 1) * env;
      lp = lp * 0.68 + white * 0.32;
      data[i] = lp;
    }
  }
  return ir;
}

async function synthesizeSingleDrumBuffer(
  sampleRate: number,
  voice: DrumVoiceParams,
  piece: DrumPiece,
  lofiCutoff?: number
): Promise<AudioBuffer> {
  const dur = Math.max(0.08, voice.ampDecay + 0.1);
  const length = Math.ceil(dur * sampleRate);
  const ctx = new OfflineAudioContext(1, length, sampleRate);
  const noiseBuffer = createNoiseBuffer(ctx, dur);

  const hitGain = ctx.createGain();
  hitGain.gain.setValueAtTime(voice.gain, 0);

  let tailOut: AudioNode = hitGain;
  if (voice.distortion > 0.04) {
    const shaper = ctx.createWaveShaper();
    shaper.curve = getSaturationCurve(voice.distortion);
    tailOut.connect(shaper);
    tailOut = shaper;
  }
  if (lofiCutoff && lofiCutoff < 18000) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(lofiCutoff, 0);
    tailOut.connect(lp);
    tailOut = lp;
  }
  tailOut.connect(ctx.destination);

  const tonalLevel = 1 - voice.noiseMix * 0.75;
  if (tonalLevel > 0.05 && voice.metallicMix < 0.3) {
    const osc = ctx.createOscillator();
    applyOscWave(ctx, osc, voice.wave);
    osc.frequency.setValueAtTime(Math.max(20, voice.startFreq), 0);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, voice.endFreq),
      Math.max(0.01, voice.pitchDecay)
    );

    const oscEnv = ctx.createGain();
    oscEnv.gain.setValueAtTime(0.0001, 0);
    oscEnv.gain.linearRampToValueAtTime(tonalLevel, 0.002);
    oscEnv.gain.exponentialRampToValueAtTime(0.0001, voice.ampDecay);

    osc.connect(oscEnv);
    oscEnv.connect(hitGain);
    osc.start(0);
    osc.stop(dur);
  }

  if (voice.metallicMix > 0.05 && voice.metallicBaseFreq > 0) {
    const ratios = [1, 1.342, 1.631, 2.094, 2.671, 3.318];
    const metalBus = ctx.createGain();
    const metalFilter = ctx.createBiquadFilter();
    metalFilter.type = 'highpass';
    metalFilter.frequency.setValueAtTime(voice.noiseFilterFreq * 0.7, 0);

    metalBus.gain.setValueAtTime(0.0001, 0);
    metalBus.gain.linearRampToValueAtTime(voice.metallicMix / ratios.length, 0.002);
    metalBus.gain.exponentialRampToValueAtTime(0.0001, voice.ampDecay);

    for (const r of ratios) {
      const mOsc = ctx.createOscillator();
      mOsc.type = 'square';
      mOsc.frequency.setValueAtTime(voice.metallicBaseFreq * r, 0);
      mOsc.connect(metalBus);
      mOsc.start(0);
      mOsc.stop(dur);
    }

    metalBus.connect(metalFilter);
    metalFilter.connect(hitGain);
  }

  if (voice.noiseMix > 0.01) {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = voice.noiseFilterType;
    filter.frequency.setValueAtTime(voice.noiseFilterFreq, 0);
    filter.Q.setValueAtTime(voice.noiseFilterQ, 0);

    const nEnv = ctx.createGain();
    const noiseDecay = piece === 'kick' ? Math.min(0.025, voice.ampDecay) : voice.ampDecay;
    nEnv.gain.setValueAtTime(0.0001, 0);
    nEnv.gain.linearRampToValueAtTime(voice.noiseMix, 0.0015);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, Math.max(0.015, noiseDecay));

    noise.connect(filter);
    filter.connect(nEnv);
    nEnv.connect(hitGain);
    noise.start(0);
    noise.stop(dur);
  }

  // Multi-tap electronic handclap layer (3 rapid bursts spaced 11ms apart)
  if (piece === 'snare' && voice.clapLayer) {
    for (let tap = 1; tap <= 2; tap++) {
      const tapTime = tap * 0.011;
      const tapDec = tap === 2 ? 0.12 : 0.038;
      if (tapTime + tapDec < dur) {
        const cNoise = ctx.createBufferSource();
        cNoise.buffer = noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1500, tapTime);
        bp.Q.setValueAtTime(0.85, tapTime);
        const cEnv = ctx.createGain();
        cEnv.gain.setValueAtTime(0.0001, tapTime);
        cEnv.gain.linearRampToValueAtTime(0.52, tapTime + 0.002);
        cEnv.gain.exponentialRampToValueAtTime(0.0008, tapTime + tapDec);
        cNoise.connect(bp);
        bp.connect(cEnv);
        cEnv.connect(hitGain);
        cNoise.start(tapTime, tap * 0.05);
        cNoise.stop(tapTime + tapDec + 0.01);
      }
    }
  }

  return ctx.startRendering();
}

export type DrumVoiceBuffers = Record<DrumPiece, AudioBuffer>;

export async function synthesizeDrumKitBuffers(
  drums: DrumKitPatch,
  sampleRate = 44100
): Promise<DrumVoiceBuffers> {
  const pieces: DrumPiece[] = [
    'kick',
    'snare',
    'tomLow',
    'tomMid',
    'tomHigh',
    'hihatClosed',
    'hihatOpen',
    'crash',
  ];
  const buffers = await Promise.all(
    pieces.map((piece) =>
      synthesizeSingleDrumBuffer(sampleRate, drums[piece], piece, drums.lofiCutoff)
    )
  );
  const result = {} as DrumVoiceBuffers;
  pieces.forEach((p, idx) => {
    result[p] = buffers[idx];
  });
  return result;
}

export function scheduleDrumBufferHit(
  ctx: BaseAudioContext,
  dryOut: AudioNode,
  reverbOut: AudioNode | null,
  time: number,
  piece: DrumPiece,
  buffer: AudioBuffer,
  velocity: number,
  roomReverb: number
) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(Math.max(0.02, velocity), time);

  const panMap: Record<DrumPiece, number> = {
    kick: 0,
    snare: 0.04,
    tomLow: -0.28,
    tomMid: 0.08,
    tomHigh: 0.32,
    hihatClosed: -0.22,
    hihatOpen: -0.26,
    crash: 0.3,
  };
  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(panMap[piece] ?? 0, time);

  src.connect(gain);
  gain.connect(panner);
  panner.connect(dryOut);

  if (reverbOut && roomReverb > 0.02 && piece !== 'kick') {
    const revSend = ctx.createGain();
    revSend.gain.setValueAtTime(roomReverb * (piece === 'snare' ? 1.0 : 0.72), time);
    panner.connect(revSend);
    revSend.connect(reverbOut);
  }

  src.start(time);
}

export function scheduleNoiseRiser(
  ctx: BaseAudioContext,
  dest: AudioNode,
  reverbDest: AudioNode | null,
  startTime: number,
  duration: number,
  startFreq: number,
  endFreq: number,
  peakGain: number
) {
  if (duration <= 0.05) return;
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getSharedNoiseBuffer(ctx);
  noiseSrc.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(2.0, startTime);
  filter.frequency.setValueAtTime(Math.max(120, startFreq), startTime);
  filter.frequency.exponentialRampToValueAtTime(
    Math.min(12000, Math.max(200, endFreq)),
    startTime + duration
  );

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, startTime);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.02, peakGain), startTime + duration * 0.94);
  gain.gain.linearRampToValueAtTime(0.0001, startTime + duration + 0.04);

  noiseSrc.connect(filter);
  filter.connect(gain);
  gain.connect(dest);

  if (reverbDest) {
    const rSend = ctx.createGain();
    rSend.gain.setValueAtTime(0.45, startTime);
    gain.connect(rSend);
    rSend.connect(reverbDest);
  }

  noiseSrc.start(startTime, Math.random() * 0.8);
  noiseSrc.stop(startTime + duration + 0.06);
}

export interface NoteExtras {
  pan?: number;
  tremoloBoost?: boolean;
  filterSweepScale?: number;
  deepEcho?: boolean;
  gainScale?: number;
  articulated?: boolean;
  glideFromFreq?: number;
}

export function scheduleSynthNote(
  ctx: BaseAudioContext,
  dryDest: AudioNode,
  delayDest: AudioNode | null,
  reverbDest: AudioNode | null,
  time: number,
  duration: number,
  freq: number,
  velocity: number,
  patch: SynthPatch,
  isBass: boolean,
  extras: NoteExtras = {}
) {
  const attack = extras.articulated ? Math.min(patch.attack, 0.036) : patch.attack;
  const decay = extras.articulated ? Math.min(patch.decay, 0.34) : patch.decay;
  const sustain = patch.sustain;
  const release = extras.articulated ? Math.min(patch.release, 0.32) : patch.release;
  const noteEnd = time + duration;
  const stopTime = noteEnd + release + 0.05;

  const peakGain = (extras.gainScale ?? 0.28) * velocity;
  const sustainLevel = Math.max(0.0001, peakGain * sustain);

  // Amplitude ADSR
  const ampEnv = ctx.createGain();
  ampEnv.gain.setValueAtTime(0.0001, time);
  ampEnv.gain.linearRampToValueAtTime(peakGain, time + Math.max(0.003, attack));
  ampEnv.gain.exponentialRampToValueAtTime(
    sustainLevel,
    time + Math.max(0.004, attack) + Math.max(0.02, decay)
  );
  ampEnv.gain.setValueAtTime(sustainLevel, Math.max(time + attack + decay, noteEnd));
  ampEnv.gain.exponentialRampToValueAtTime(0.0001, noteEnd + Math.max(0.02, release));

  // Filter + envelope
  const filter = ctx.createBiquadFilter();
  filter.type = patch.filterType;
  const sweepScale = extras.filterSweepScale ?? 1.0;
  const baseCutoff = Math.max(55, Math.min(16000, patch.filterCutoff * sweepScale));
  const peakCutoff = Math.max(70, Math.min(18000, baseCutoff + patch.filterEnvDepth * sweepScale));
  filter.Q.setValueAtTime(patch.filterResonance, time);
  filter.frequency.setValueAtTime(baseCutoff, time);
  filter.frequency.linearRampToValueAtTime(peakCutoff, time + Math.max(0.004, attack));
  filter.frequency.exponentialRampToValueAtTime(
    baseCutoff,
    time + Math.max(0.01, attack) + Math.max(0.03, patch.filterDecay)
  );

  // Pitch envelope or portamento glide
  const hasGlide = Boolean(
    extras.glideFromFreq &&
      patch.glideSec &&
      patch.glideSec > 0.005 &&
      Math.abs(extras.glideFromFreq - freq) > 0.5
  );

  const startFreq = hasGlide
    ? extras.glideFromFreq!
    : Math.abs(patch.pitchEnvSemitones) > 0.05
      ? freq * Math.pow(2, patch.pitchEnvSemitones / 12)
      : freq;

  const osc1 = ctx.createOscillator();
  applyOscWave(ctx, osc1, patch.wave, patch.customHarmonics);
  osc1.frequency.setValueAtTime(Math.max(20, startFreq), time);
  if (hasGlide) {
    osc1.frequency.exponentialRampToValueAtTime(
      Math.max(20, freq),
      time + Math.min(duration * 0.8, patch.glideSec!)
    );
  } else if (Math.abs(patch.pitchEnvSemitones) > 0.05) {
    osc1.frequency.exponentialRampToValueAtTime(
      Math.max(20, freq),
      time + Math.max(0.008, patch.pitchEnvDecay)
    );
  }
  osc1.detune.setValueAtTime(-patch.detuneCents * 0.5, time);

  // Secondary oscillator with harmonic interval (octave, fifth, etc.)
  const subRatio = isBass && patch.subSemitones === 0 ? 1 : Math.pow(2, patch.subSemitones / 12);
  const osc2 = ctx.createOscillator();
  applyOscWave(ctx, osc2, patch.subWave, patch.customHarmonics);
  osc2.frequency.setValueAtTime(Math.max(20, startFreq * subRatio), time);
  if (hasGlide) {
    osc2.frequency.exponentialRampToValueAtTime(
      Math.max(20, freq * subRatio),
      time + Math.min(duration * 0.8, patch.glideSec!)
    );
  } else if (Math.abs(patch.pitchEnvSemitones) > 0.05) {
    osc2.frequency.exponentialRampToValueAtTime(
      Math.max(20, freq * subRatio),
      time + Math.max(0.008, patch.pitchEnvDecay)
    );
  }
  osc2.detune.setValueAtTime(patch.detuneCents * 0.5, time);

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(patch.subMix, time);

  // Optional 3rd partial for additive organ mode (pure upper octave drawbar, always scale-safe)
  if (patch.mode === 'organ_additive') {
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 2, time);
    const osc3Gain = ctx.createGain();
    osc3Gain.gain.setValueAtTime(0.22, time);
    osc3.connect(osc3Gain);
    osc3Gain.connect(filter);
    osc3.start(time);
    osc3.stop(stopTime);
  }

  // FM modulation
  if (patch.fmDepth > 1) {
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * patch.fmRatio, time);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(patch.fmDepth, time);
    modGain.gain.exponentialRampToValueAtTime(
      Math.max(1, patch.fmDepth * 0.12),
      time + Math.max(0.06, decay)
    );
    mod.connect(modGain);
    modGain.connect(osc1.frequency);
    mod.start(time);
    mod.stop(stopTime);
  }

  // Vibrato LFO (with slight delayed onset for expressive woodwind/strings)
  if (patch.vibratoDepth > 0.5 && patch.vibratoRate > 0) {
    const vib = ctx.createOscillator();
    vib.type = 'sine';
    vib.frequency.setValueAtTime(patch.vibratoRate, time);
    const vibGain = ctx.createGain();
    vibGain.gain.setValueAtTime(0.01, time);
    vibGain.gain.linearRampToValueAtTime(
      patch.vibratoDepth,
      time + Math.min(0.18, attack + 0.08)
    );
    vib.connect(vibGain);
    vibGain.connect(osc1.detune);
    if (!isBass) vibGain.connect(osc2.detune);
    vib.start(time);
    vib.stop(stopTime);
  }

  // Breath / bow / pick attack noise transient
  if (patch.attackNoiseMix > 0.01) {
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = getSharedNoiseBuffer(ctx);
    const nFilter = ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(patch.attackNoiseFreq, time);
    nFilter.Q.setValueAtTime(1.4, time);
    const nGain = ctx.createGain();
    const burstDur = Math.max(0.018, Math.min(0.085, attack + 0.025));
    nGain.gain.setValueAtTime(0.0001, time);
    nGain.gain.linearRampToValueAtTime(patch.attackNoiseMix * 0.9, time + 0.004);
    nGain.gain.exponentialRampToValueAtTime(0.0001, time + burstDur);

    noiseSrc.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(filter);
    noiseSrc.start(time);
    noiseSrc.stop(time + burstDur + 0.02);
  }

  // Optional Ring Modulation stage
  if (patch.ringModFreqRatio > 0) {
    const ringGain = ctx.createGain();
    ringGain.gain.setValueAtTime(0.5, time);
    const ringOsc = ctx.createOscillator();
    ringOsc.type = 'sine';
    ringOsc.frequency.setValueAtTime(freq * patch.ringModFreqRatio, time);
    const ringDepth = ctx.createGain();
    ringDepth.gain.setValueAtTime(0.5, time);
    ringOsc.connect(ringDepth);
    ringDepth.connect(ringGain.gain);

    osc1.connect(ringGain);
    osc2.connect(osc2Gain);
    osc2Gain.connect(ringGain);
    ringGain.connect(filter);
    ringOsc.start(time);
    ringOsc.stop(stopTime);
  } else {
    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
  }

  let tailNode: AudioNode = filter;

  if (patch.saturation > 0.04) {
    const shaper = ctx.createWaveShaper();
    shaper.curve = getSaturationCurve(patch.saturation);
    tailNode.connect(shaper);
    tailNode = shaper;
  }

  const tremDepth = extras.tremoloBoost
    ? Math.max(0.55, patch.tremoloDepth)
    : patch.tremoloDepth;
  const tremRate = extras.tremoloBoost
    ? Math.max(6.5, patch.tremoloRate || 7.0)
    : patch.tremoloRate;

  if (tremDepth > 0.02 && tremRate > 0) {
    const tremGain = ctx.createGain();
    tremGain.gain.setValueAtTime(1 - tremDepth * 0.45, time);
    const tremOsc = ctx.createOscillator();
    tremOsc.type = 'sine';
    tremOsc.frequency.setValueAtTime(tremRate, time);
    const tremDepthNode = ctx.createGain();
    tremDepthNode.gain.setValueAtTime(tremDepth * 0.45, time);
    tremOsc.connect(tremDepthNode);
    tremDepthNode.connect(tremGain.gain);
    tailNode.connect(tremGain);
    tremGain.connect(ampEnv);
    tremOsc.start(time);
    tremOsc.stop(stopTime);
  } else {
    tailNode.connect(ampEnv);
  }

  const panner = ctx.createStereoPanner();
  panner.pan.setValueAtTime(extras.pan ?? 0, time);
  ampEnv.connect(panner);
  panner.connect(dryDest);

  const delayScale = extras.deepEcho ? 1.85 : 1.0;
  if (delayDest && patch.delayMix > 0.01) {
    const dSend = ctx.createGain();
    dSend.gain.setValueAtTime(Math.min(0.85, patch.delayMix * delayScale), time);
    panner.connect(dSend);
    dSend.connect(delayDest);
  }

  if (reverbDest && patch.reverbMix > 0.01) {
    const rSend = ctx.createGain();
    rSend.gain.setValueAtTime(
      Math.min(0.92, patch.reverbMix * (extras.deepEcho ? 1.4 : 1.0)),
      time
    );
    panner.connect(rSend);
    rSend.connect(reverbDest);
  }

  osc1.start(time);
  osc2.start(time);
  osc1.stop(stopTime);
  osc2.stop(stopTime);
}

export function createStereoDelayChain(
  ctx: BaseAudioContext,
  bpm: number,
  patch: SynthPatch,
  destination: AudioNode
): AudioNode {
  const input = ctx.createGain();
  const delayTime = Math.max(0.05, Math.min(1.5, (60 / bpm) * patch.delayTimeBeats));

  const delayL = ctx.createDelay(2.0);
  const delayR = ctx.createDelay(2.0);
  delayL.delayTime.setValueAtTime(delayTime, 0);
  delayR.delayTime.setValueAtTime(delayTime * 1.18, 0);

  const fbL = ctx.createGain();
  const fbR = ctx.createGain();
  fbL.gain.setValueAtTime(patch.delayFeedback, 0);
  fbR.gain.setValueAtTime(patch.delayFeedback, 0);

  const toneFilter = ctx.createBiquadFilter();
  toneFilter.type = 'lowpass';
  toneFilter.frequency.setValueAtTime(3400, 0);

  const panL = ctx.createStereoPanner();
  const panR = ctx.createStereoPanner();
  panL.pan.setValueAtTime(-0.55, 0);
  panR.pan.setValueAtTime(0.55, 0);

  input.connect(toneFilter);
  toneFilter.connect(delayL);
  toneFilter.connect(delayR);

  delayL.connect(fbL);
  fbL.connect(delayR);
  delayR.connect(fbR);
  fbR.connect(delayL);

  delayL.connect(panL);
  delayR.connect(panR);
  panL.connect(destination);
  panR.connect(destination);

  return input;
}

/**
 * Single-pass offline render used when exporting MP3 (includes full resolving ending & natural fade-out tail).
 */
export async function renderMixedTrackForExport(
  track: GeneratedTrack,
  volumes: Record<TrackChannelId, number>,
  muted: Record<TrackChannelId, boolean>
): Promise<AudioBuffer> {
  const sampleRate = 44100;
  const totalSamples = Math.ceil(track.totalDuration * sampleRate);
  const ctx = new OfflineAudioContext(2, totalSamples, sampleRate);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.92, 0);
  // Smooth fade-out over the last 1.4 seconds of the decay tail
  const fadeStart = Math.max(0, track.totalDuration - 1.4);
  master.gain.setValueAtTime(0.92, fadeStart);
  master.gain.linearRampToValueAtTime(0.0, track.totalDuration - 0.05);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-12, 0);
  compressor.knee.setValueAtTime(14, 0);
  compressor.ratio.setValueAtTime(3, 0);
  compressor.attack.setValueAtTime(0.005, 0);
  compressor.release.setValueAtTime(0.18, 0);

  master.connect(compressor);
  if (track.lofiMasterCutoff && track.lofiMasterCutoff < 18000) {
    const lofiLp = ctx.createBiquadFilter();
    lofiLp.type = 'lowpass';
    lofiLp.frequency.setValueAtTime(track.lofiMasterCutoff, 0);
    compressor.connect(lofiLp);
    lofiLp.connect(ctx.destination);
  } else {
    compressor.connect(ctx.destination);
  }

  const reverbIR = createProceduralReverbIR(ctx, 2.6, 2.4);
  const convolver = ctx.createConvolver();
  convolver.buffer = reverbIR;
  const reverbReturn = ctx.createGain();
  reverbReturn.gain.setValueAtTime(0.68, 0);
  convolver.connect(reverbReturn);
  reverbReturn.connect(master);

  const stepSec = track.stepDurationSec;
  const swing = track.swingAmount ?? 0;

  if (!muted.drums && volumes.drums > 0.005) {
    const drumBuffers = await synthesizeDrumKitBuffers(track.drums, sampleRate);
    const drumBus = ctx.createGain();
    drumBus.gain.setValueAtTime(0.82 * volumes.drums, 0);
    drumBus.connect(master);

    const drumRev = ctx.createGain();
    drumRev.gain.setValueAtTime(volumes.drums, 0);
    drumRev.connect(convolver);

    for (const sec of track.sections) {
      for (const hit of sec.drumHits) {
        const t = sec.startTime + stepToTimeSec(hit.startStep, stepSec, swing);
        scheduleDrumBufferHit(
          ctx,
          drumBus,
          drumRev,
          t,
          hit.piece,
          drumBuffers[hit.piece],
          hit.velocity,
          track.drums.roomReverb
        );
      }
      for (const riser of sec.risers ?? []) {
        const t = sec.startTime + stepToTimeSec(riser.startStep, stepSec, swing);
        const dur = riser.durationSteps * stepSec;
        scheduleNoiseRiser(
          ctx,
          drumBus,
          drumRev,
          t,
          dur,
          riser.startFreq,
          riser.endFreq,
          riser.peakGain
        );
      }
    }
  }

  if (!muted.bass && volumes.bass > 0.005) {
    const bassBus = ctx.createGain();
    bassBus.gain.setValueAtTime(0.88 * volumes.bass, 0);
    bassBus.connect(master);
    const bassDelay = createStereoDelayChain(ctx, track.bpm, track.bass, bassBus);

    for (const sec of track.sections) {
      for (const note of sec.bassNotes) {
        const t = sec.startTime + stepToTimeSec(note.startStep, stepSec, swing);
        const tEnd = sec.startTime + stepToTimeSec(note.startStep + note.durationSteps, stepSec, swing);
        const dur =
          sec.type === 'ending'
            ? note.durationSteps * stepSec * 1.35
            : Math.max(0.04, tEnd - t);
        const glideFromFreq =
          note.glideFromMidi !== undefined ? midiToFreq(note.glideFromMidi) : undefined;
        scheduleSynthNote(
          ctx,
          bassBus,
          bassDelay,
          convolver,
          t,
          dur,
          midiToFreq(note.midi),
          note.velocity,
          track.bass,
          true,
          {gainScale: 0.44, pan: 0, glideFromFreq}
        );
        if (note.harmonyMidi !== undefined) {
          scheduleSynthNote(
            ctx,
            bassBus,
            bassDelay,
            convolver,
            t,
            dur,
            midiToFreq(note.harmonyMidi),
            note.velocity * 0.72,
            track.bass,
            true,
            {gainScale: 0.28, pan: 0}
          );
        }
      }
    }
  }

  if (!muted.pad && volumes.pad > 0.005) {
    const padBus = ctx.createGain();
    padBus.gain.setValueAtTime(0.75 * volumes.pad, 0);
    padBus.connect(master);
    const padDelay = createStereoDelayChain(ctx, track.bpm, track.pad, padBus);

    for (const sec of track.sections) {
      const hasSweep = sec.variations.some((v) => v.type === 'pad_filter_sweep');
      const hasDeepEcho = sec.variations.some((v) => v.type === 'deep_echo');
      const totalChords = sec.chords.length;

      sec.chords.forEach((chord, idx) => {
        const t = sec.startTime + stepToTimeSec(chord.startStep, stepSec, swing);
        const tEnd = sec.startTime + stepToTimeSec(chord.startStep + chord.durationSteps, stepSec, swing);
        const spanDur = Math.max(0.04, tEnd - t);
        const isArticulated = Boolean(chord.articulated || chord.staccato);
        const dur =
          sec.type === 'ending'
            ? chord.durationSteps * stepSec * 1.45
            : isArticulated
              ? Math.max(0.06, spanDur * 0.92)
              : Math.max(0.15, spanDur * 0.96);
        const sweepScale = hasSweep
          ? 0.45 + 0.9 * (idx / Math.max(1, totalChords - 1))
          : 1.0;

        const voiceCount = Math.max(1, chord.midiNotes.length);
        const padGainScale =
          voiceCount === 1 ? 0.24 : voiceCount === 2 ? 0.195 : voiceCount === 3 ? 0.165 : 0.145;

        chord.midiNotes.forEach((midi, voiceIdx) => {
          const spread =
            chord.midiNotes.length > 1
              ? ((voiceIdx / (chord.midiNotes.length - 1)) * 2 - 1) * track.pad.stereoWidth * 0.7
              : 0;
          scheduleSynthNote(
            ctx,
            padBus,
            padDelay,
            convolver,
            t,
            dur,
            midiToFreq(midi),
            0.78,
            track.pad,
            false,
            {
              pan: spread,
              filterSweepScale: sweepScale,
              deepEcho: hasDeepEcho,
              gainScale: padGainScale,
              articulated: isArticulated,
            }
          );
        });
      });
    }
  }

  if (!muted.melody && volumes.melody > 0.005) {
    const melodyBus = ctx.createGain();
    melodyBus.gain.setValueAtTime(0.84 * volumes.melody, 0);
    melodyBus.connect(master);
    const melodyDelay = createStereoDelayChain(ctx, track.bpm, track.melody, melodyBus);

    for (const sec of track.sections) {
      const hasTremolo = sec.variations.some((v) => v.type === 'melody_tremolo');
      const hasDeepEcho = sec.variations.some((v) => v.type === 'deep_echo');

      for (const note of sec.melodyNotes) {
        const t = sec.startTime + stepToTimeSec(note.startStep, stepSec, swing);
        const tEnd = sec.startTime + stepToTimeSec(note.startStep + note.durationSteps, stepSec, swing);
        const dur =
          sec.type === 'ending'
            ? note.durationSteps * stepSec * 1.4
            : Math.max(0.05, (tEnd - t) * 0.9);
        const glideFromFreq =
          note.glideFromMidi !== undefined ? midiToFreq(note.glideFromMidi) : undefined;
        scheduleSynthNote(
          ctx,
          melodyBus,
          melodyDelay,
          convolver,
          t,
          dur,
          midiToFreq(note.midi),
          note.velocity,
          track.melody,
          false,
          {
            pan: -0.14,
            tremoloBoost: hasTremolo,
            deepEcho: hasDeepEcho,
            gainScale: 0.28,
            glideFromFreq,
          }
        );

        if (note.harmonyMidi !== undefined) {
          scheduleSynthNote(
            ctx,
            melodyBus,
            melodyDelay,
            convolver,
            t,
            dur,
            midiToFreq(note.harmonyMidi),
            note.velocity * 0.72,
            track.melody,
            false,
            {
              pan: 0.24,
              tremoloBoost: hasTremolo,
              deepEcho: hasDeepEcho,
              gainScale: 0.2,
            }
          );
        }
      }
    }
  }

  return ctx.startRendering();
}

export async function previewInstrumentPatch(
  ctx: AudioContext,
  track: GeneratedTrack,
  channel: TrackChannelId
): Promise<void> {
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  const now = ctx.currentTime + 0.02;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.78, now);
  master.connect(ctx.destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = createProceduralReverbIR(ctx, 1.5, 2.7);
  const revGain = ctx.createGain();
  revGain.gain.setValueAtTime(0.45, now);
  reverb.connect(revGain);
  revGain.connect(master);

  if (channel === 'drums') {
    const drumBuffers = await synthesizeDrumKitBuffers(track.drums, ctx.sampleRate);
    const seq: Array<{offset: number; piece: DrumPiece; vel: number}> = [
      {offset: 0.0, piece: 'kick', vel: 0.95},
      {offset: 0.14, piece: 'hihatClosed', vel: 0.65},
      {offset: 0.28, piece: 'snare', vel: 0.9},
      {offset: 0.42, piece: 'hihatOpen', vel: 0.6},
      {offset: 0.56, piece: 'tomHigh', vel: 0.8},
      {offset: 0.68, piece: 'tomMid', vel: 0.8},
      {offset: 0.8, piece: 'tomLow', vel: 0.85},
      {offset: 0.95, piece: 'crash', vel: 0.72},
    ];
    for (const item of seq) {
      scheduleDrumBufferHit(
        ctx,
        master,
        reverb,
        now + item.offset,
        item.piece,
        drumBuffers[item.piece],
        item.vel,
        track.drums.roomReverb
      );
    }
  } else if (channel === 'bass') {
    const delay = createStereoDelayChain(ctx, track.bpm, track.bass, master);
    const fifthDeg = track.scale.intervals.length === 5 ? 3 : 4;
    const notes = [
      scaleDegreeToMidi(track.rootMidi - 12, track.scale, 0),
      scaleDegreeToMidi(track.rootMidi - 12, track.scale, 2),
      scaleDegreeToMidi(track.rootMidi - 12, track.scale, fifthDeg),
      scaleDegreeToMidi(track.rootMidi, track.scale, 0),
    ];
    notes.forEach((m, i) => {
      scheduleSynthNote(
        ctx,
        master,
        delay,
        reverb,
        now + i * 0.24,
        0.22,
        midiToFreq(m),
        0.9,
        track.bass,
        true,
        {gainScale: 0.42}
      );
    });
  } else if (channel === 'pad') {
    const delay = createStereoDelayChain(ctx, track.bpm, track.pad, master);
    const chord = track.sections[0]?.chords[0]?.midiNotes ?? [60, 64, 67];
    chord.forEach((m, i) => {
      scheduleSynthNote(
        ctx,
        master,
        delay,
        reverb,
        now,
        1.1,
        midiToFreq(m),
        0.8,
        track.pad,
        false,
        {pan: (i - 1) * 0.35, gainScale: 0.16}
      );
    });
  } else if (channel === 'melody') {
    const delay = createStereoDelayChain(ctx, track.bpm, track.melody, master);
    const scaleNotes = [0, 2, 4, 7].map(
      (deg) =>
        track.rootMidi +
        12 * (1 + track.melody.registerShiftOctaves) +
        track.scale.intervals[deg % track.scale.intervals.length]
    );
    scaleNotes.forEach((m, i) => {
      scheduleSynthNote(
        ctx,
        master,
        delay,
        reverb,
        now + i * 0.22,
        0.22,
        midiToFreq(m),
        0.88,
        track.melody,
        false,
        {gainScale: 0.28}
      );
    });
  }
}
