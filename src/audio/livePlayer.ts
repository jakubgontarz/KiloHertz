import {
  createProceduralReverbIR,
  createStereoDelayChain,
  DrumVoiceBuffers,
  scheduleDrumBufferHit,
  scheduleNoiseRiser,
  scheduleSynthNote,
  stepToTimeSec,
} from './synthEngine';
import {midiToFreq} from './theoryEngine';
import {
  DrumPiece,
  GeneratedTrack,
  NoiseRiserEvent,
  TrackChannelId,
} from './types';

interface ScheduledEvent {
  time: number;
  channel: TrackChannelId;
  piece?: DrumPiece;
  riser?: NoiseRiserEvent;
  velocity: number;
  duration?: number;
  midi?: number;
  harmonyMidi?: number;
  glideFromMidi?: number;
  pan?: number;
  tremoloBoost?: boolean;
  filterSweepScale?: number;
  deepEcho?: boolean;
  gainScale?: number;
  articulated?: boolean;
}

function buildSortedEvents(track: GeneratedTrack): ScheduledEvent[] {
  const events: ScheduledEvent[] = [];
  const stepSec = track.stepDurationSec;
  const swing = track.swingAmount ?? 0;

  for (const sec of track.sections) {
    const isEnding = sec.type === 'ending';
    const hasSweep = sec.variations.some((v) => v.type === 'pad_filter_sweep');
    const hasDeepEcho = sec.variations.some((v) => v.type === 'deep_echo');
    const hasTremolo = sec.variations.some((v) => v.type === 'melody_tremolo');
    const totalChords = sec.chords.length;

    for (const hit of sec.drumHits) {
      events.push({
        time: sec.startTime + stepToTimeSec(hit.startStep, stepSec, swing),
        channel: 'drums',
        piece: hit.piece,
        velocity: hit.velocity,
      });
    }

    for (const riser of sec.risers ?? []) {
      events.push({
        time: sec.startTime + stepToTimeSec(riser.startStep, stepSec, swing),
        channel: 'drums',
        riser,
        duration: riser.durationSteps * stepSec,
        velocity: riser.peakGain,
      });
    }

    for (const note of sec.bassNotes) {
      const t = sec.startTime + stepToTimeSec(note.startStep, stepSec, swing);
      const tEnd = sec.startTime + stepToTimeSec(note.startStep + note.durationSteps, stepSec, swing);
      events.push({
        time: t,
        channel: 'bass',
        duration: isEnding
          ? note.durationSteps * stepSec * 1.35
          : Math.max(0.04, tEnd - t),
        midi: note.midi,
        harmonyMidi: note.harmonyMidi,
        glideFromMidi: note.glideFromMidi,
        velocity: note.velocity,
        gainScale: 0.44,
        pan: 0,
      });
    }

    sec.chords.forEach((chord, idx) => {
      const t = sec.startTime + stepToTimeSec(chord.startStep, stepSec, swing);
      const tEnd = sec.startTime + stepToTimeSec(chord.startStep + chord.durationSteps, stepSec, swing);
      const spanDur = Math.max(0.04, tEnd - t);
      const isArticulated = Boolean(chord.articulated || chord.staccato);
      const dur = isEnding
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
        events.push({
          time: t,
          channel: 'pad',
          duration: dur,
          midi,
          velocity: 0.78,
          pan: spread,
          filterSweepScale: sweepScale,
          deepEcho: hasDeepEcho,
          gainScale: padGainScale,
          articulated: isArticulated,
        });
      });
    });

    for (const note of sec.melodyNotes) {
      const t = sec.startTime + stepToTimeSec(note.startStep, stepSec, swing);
      const tEnd = sec.startTime + stepToTimeSec(note.startStep + note.durationSteps, stepSec, swing);
      events.push({
        time: t,
        channel: 'melody',
        duration: isEnding
          ? note.durationSteps * stepSec * 1.4
          : Math.max(0.05, (tEnd - t) * 0.9),
        midi: note.midi,
        harmonyMidi: note.harmonyMidi,
        glideFromMidi: note.glideFromMidi,
        velocity: note.velocity,
        pan: -0.14,
        tremoloBoost: hasTremolo,
        deepEcho: hasDeepEcho,
        gainScale: 0.28,
      });
    }
  }

  events.sort((a, b) => a.time - b.time);
  return events;
}

interface SessionNodes {
  root: GainNode;
  channels: Record<TrackChannelId, GainNode>;
  drumReverbSend: GainNode;
  bassDelay: AudioNode;
  padDelay: AudioNode;
  melodyDelay: AudioNode;
  reverb: ConvolverNode;
}

export class LiveSequencer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private reverbIR: AudioBuffer | null = null;

  private track: GeneratedTrack | null = null;
  private drumBuffers: DrumVoiceBuffers | null = null;
  private events: ScheduledEvent[] = [];

  private volumes: Record<TrackChannelId, number> = {
    drums: 0.95,
    bass: 0.95,
    pad: 0.85,
    melody: 0.95,
  };
  private muted: Record<TrackChannelId, boolean> = {
    drums: false,
    bass: false,
    pad: false,
    melody: false,
  };
  private soloChannel: TrackChannelId | null = null;

  private session: SessionNodes | null = null;
  private timerId: number | null = null;
  private isPlaying = false;
  private playStartCtxTime = 0;
  private playOffsetSec = 0;
  private eventCursor = 0;
  private onEndedCallback: (() => void) | null = null;

  public ensureContext(): {ctx: AudioContext; analyser: AnalyserNode} {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      const ctx = new AudioCtx();

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-12, ctx.currentTime);
      compressor.knee.setValueAtTime(14, ctx.currentTime);
      compressor.ratio.setValueAtTime(3, ctx.currentTime);
      compressor.attack.setValueAtTime(0.005, ctx.currentTime);
      compressor.release.setValueAtTime(0.18, ctx.currentTime);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.92, ctx.currentTime);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.82;

      master.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = master;
      this.analyser = analyser;
      this.reverbIR = createProceduralReverbIR(ctx, 2.6, 2.4);
    }

    return {ctx: this.ctx, analyser: this.analyser!};
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public setOnEnded(cb: () => void) {
    this.onEndedCallback = cb;
  }

  public setTrack(track: GeneratedTrack, drumBuffers: DrumVoiceBuffers) {
    this.stopSession();
    this.track = track;
    this.drumBuffers = drumBuffers;
    this.events = buildSortedEvents(track);
    this.playOffsetSec = 0;
    this.eventCursor = 0;
  }

  public setMixerState(
    volumes: Record<TrackChannelId, number>,
    muted: Record<TrackChannelId, boolean>,
    soloChannel: TrackChannelId | null
  ) {
    this.volumes = volumes;
    this.muted = muted;
    this.soloChannel = soloChannel;
    this.applyGains();
  }

  private getEffectiveGain(ch: TrackChannelId): number {
    const isOff = this.muted[ch] || (this.soloChannel !== null && this.soloChannel !== ch);
    if (isOff) return 0;
    const baseScale: Record<TrackChannelId, number> = {
      drums: 0.82,
      bass: 0.88,
      pad: 0.75,
      melody: 0.84,
    };
    return this.volumes[ch] * baseScale[ch];
  }

  private applyGains() {
    if (!this.ctx || !this.session) return;
    const now = this.ctx.currentTime;
    const channels: TrackChannelId[] = ['drums', 'bass', 'pad', 'melody'];
    for (const ch of channels) {
      this.session.channels[ch].gain.setTargetAtTime(this.getEffectiveGain(ch), now, 0.015);
    }
    this.session.drumReverbSend.gain.setTargetAtTime(
      this.getEffectiveGain('drums') > 0 ? 1 : 0,
      now,
      0.015
    );
  }

  private createSession(fromSec: number): SessionNodes {
    const {ctx} = this.ensureContext();
    const track = this.track!;
    const root = ctx.createGain();
    const startCtx = ctx.currentTime + 0.025;

    // Schedule smooth master fade-out at the end of the decay tail
    const timeRemaining = Math.max(0.1, track.totalDuration - fromSec);
    const fadeDuration = Math.min(1.5, timeRemaining * 0.6);
    const fadeStartCtx = startCtx + Math.max(0, timeRemaining - fadeDuration);
    root.gain.setValueAtTime(1, ctx.currentTime);
    root.gain.setValueAtTime(1, fadeStartCtx);
    root.gain.linearRampToValueAtTime(0.0, startCtx + timeRemaining);

    if (track.lofiMasterCutoff && track.lofiMasterCutoff < 18000) {
      const lofiFilter = ctx.createBiquadFilter();
      lofiFilter.type = 'lowpass';
      lofiFilter.frequency.setValueAtTime(track.lofiMasterCutoff, ctx.currentTime);
      lofiFilter.Q.setValueAtTime(0.65, ctx.currentTime);
      root.connect(lofiFilter);
      lofiFilter.connect(this.masterGain!);
    } else {
      root.connect(this.masterGain!);
    }

    const reverb = ctx.createConvolver();
    reverb.buffer = this.reverbIR!;
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.setValueAtTime(0.68, ctx.currentTime);
    reverb.connect(reverbReturn);
    reverbReturn.connect(root);

    const channels = {
      drums: ctx.createGain(),
      bass: ctx.createGain(),
      pad: ctx.createGain(),
      melody: ctx.createGain(),
    };

    for (const ch of ['drums', 'bass', 'pad', 'melody'] as TrackChannelId[]) {
      channels[ch].gain.setValueAtTime(this.getEffectiveGain(ch), ctx.currentTime);
      channels[ch].connect(root);
    }

    const drumReverbSend = ctx.createGain();
    drumReverbSend.gain.setValueAtTime(this.getEffectiveGain('drums') > 0 ? 1 : 0, ctx.currentTime);
    drumReverbSend.connect(reverb);

    const bassDelay = createStereoDelayChain(ctx, track.bpm, track.bass, channels.bass);
    const padDelay = createStereoDelayChain(ctx, track.bpm, track.pad, channels.pad);
    const melodyDelay = createStereoDelayChain(ctx, track.bpm, track.melody, channels.melody);

    return {
      root,
      channels,
      drumReverbSend,
      bassDelay,
      padDelay,
      melodyDelay,
      reverb,
    };
  }

  private stopSession() {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.isPlaying = false;

    const oldSession = this.session;
    this.session = null;
    if (oldSession && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        oldSession.root.gain.cancelScheduledValues(now);
        oldSession.root.gain.setValueAtTime(oldSession.root.gain.value, now);
        oldSession.root.gain.linearRampToValueAtTime(0, now + 0.018);
        window.setTimeout(() => {
          try {
            oldSession.root.disconnect();
          } catch {
            // ignore
          }
        }, 35);
      } catch {
        // ignore
      }
    }
  }

  public async play(fromSec?: number) {
    if (!this.track || !this.drumBuffers) return;
    const {ctx} = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const targetSec = fromSec !== undefined ? fromSec : this.playOffsetSec;
    this.stopSession();

    const clamped = Math.max(0, Math.min(this.track.totalDuration - 0.1, targetSec));
    this.session = this.createSession(clamped);
    this.playOffsetSec = clamped;
    this.playStartCtxTime = ctx.currentTime + 0.025;

    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.events[mid].time < clamped) lo = mid + 1;
      else hi = mid;
    }
    this.eventCursor = lo;
    this.isPlaying = true;

    for (let i = Math.max(0, lo - 12); i < lo; i++) {
      const ev = this.events[i];
      if (ev.channel === 'pad' && ev.duration && ev.time + ev.duration > clamped + 0.08) {
        const remaining = ev.time + ev.duration - clamped;
        this.triggerEvent(
          {...ev, time: clamped, duration: remaining},
          this.playStartCtxTime
        );
      }
    }

    this.scheduleWindow();
    this.timerId = window.setInterval(() => this.scheduleWindow(), 25);
  }

  public pause(): number {
    const pos = this.getCurrentTime();
    this.stopSession();
    this.playOffsetSec = pos;
    return pos;
  }

  public async seek(toSec: number) {
    if (!this.track) return;
    const clamped = Math.max(0, Math.min(this.track.totalDuration, toSec));
    this.playOffsetSec = clamped;
    if (this.isPlaying) {
      await this.play(clamped);
    }
  }

  public getCurrentTime(): number {
    if (!this.track) return 0;
    if (!this.isPlaying || !this.ctx) {
      return this.playOffsetSec;
    }
    const elapsed = Math.max(0, this.ctx.currentTime - this.playStartCtxTime);
    return Math.min(this.track.totalDuration, this.playOffsetSec + elapsed);
  }

  private scheduleWindow() {
    if (!this.isPlaying || !this.ctx || !this.track || !this.session) return;

    const currentSongSec = this.getCurrentTime();
    if (currentSongSec >= this.track.totalDuration) {
      this.stopSession();
      this.playOffsetSec = 0;
      this.onEndedCallback?.();
      return;
    }

    const lookaheadEnd = currentSongSec + 0.16;
    while (
      this.eventCursor < this.events.length &&
      this.events[this.eventCursor].time <= lookaheadEnd
    ) {
      const ev = this.events[this.eventCursor++];
      const deltaFromStart = ev.time - this.playOffsetSec;
      const ctxTime = Math.max(this.ctx.currentTime + 0.005, this.playStartCtxTime + deltaFromStart);
      this.triggerEvent(ev, ctxTime);
    }
  }

  private triggerEvent(ev: ScheduledEvent, ctxTime: number) {
    if (!this.ctx || !this.track || !this.session || !this.drumBuffers) return;

    if (ev.channel === 'drums' && ev.riser) {
      scheduleNoiseRiser(
        this.ctx,
        this.session.channels.drums,
        this.session.drumReverbSend,
        ctxTime,
        ev.duration ?? 2,
        ev.riser.startFreq,
        ev.riser.endFreq,
        ev.riser.peakGain
      );
    } else if (ev.channel === 'drums' && ev.piece) {
      scheduleDrumBufferHit(
        this.ctx,
        this.session.channels.drums,
        this.session.drumReverbSend,
        ctxTime,
        ev.piece,
        this.drumBuffers[ev.piece],
        ev.velocity,
        this.track.drums.roomReverb
      );
    } else if (ev.channel === 'bass' && ev.midi !== undefined && ev.duration !== undefined) {
      const glideFromFreq =
        ev.glideFromMidi !== undefined ? midiToFreq(ev.glideFromMidi) : undefined;
      scheduleSynthNote(
        this.ctx,
        this.session.channels.bass,
        this.session.bassDelay,
        this.session.reverb,
        ctxTime,
        ev.duration,
        midiToFreq(ev.midi),
        ev.velocity,
        this.track.bass,
        true,
        {gainScale: ev.gainScale, pan: ev.pan, glideFromFreq}
      );
      if (ev.harmonyMidi !== undefined) {
        scheduleSynthNote(
          this.ctx,
          this.session.channels.bass,
          this.session.bassDelay,
          this.session.reverb,
          ctxTime,
          ev.duration,
          midiToFreq(ev.harmonyMidi),
          ev.velocity * 0.72,
          this.track.bass,
          true,
          {gainScale: 0.28, pan: ev.pan}
        );
      }
    } else if (ev.channel === 'pad' && ev.midi !== undefined && ev.duration !== undefined) {
      scheduleSynthNote(
        this.ctx,
        this.session.channels.pad,
        this.session.padDelay,
        this.session.reverb,
        ctxTime,
        ev.duration,
        midiToFreq(ev.midi),
        ev.velocity,
        this.track.pad,
        false,
        {
          pan: ev.pan,
          filterSweepScale: ev.filterSweepScale,
          deepEcho: ev.deepEcho,
          gainScale: ev.gainScale,
          articulated: ev.articulated,
        }
      );
    } else if (ev.channel === 'melody' && ev.midi !== undefined && ev.duration !== undefined) {
      const glideFromFreq =
        ev.glideFromMidi !== undefined ? midiToFreq(ev.glideFromMidi) : undefined;
      scheduleSynthNote(
        this.ctx,
        this.session.channels.melody,
        this.session.melodyDelay,
        this.session.reverb,
        ctxTime,
        ev.duration,
        midiToFreq(ev.midi),
        ev.velocity,
        this.track.melody,
        false,
        {
          pan: ev.pan,
          tremoloBoost: ev.tremoloBoost,
          deepEcho: ev.deepEcho,
          gainScale: ev.gainScale,
          glideFromFreq,
        }
      );

      if (ev.harmonyMidi !== undefined) {
        scheduleSynthNote(
          this.ctx,
          this.session.channels.melody,
          this.session.melodyDelay,
          this.session.reverb,
          ctxTime,
          ev.duration,
          midiToFreq(ev.harmonyMidi),
          ev.velocity * 0.72,
          this.track.melody,
          false,
          {
            pan: 0.24,
            tremoloBoost: ev.tremoloBoost,
            deepEcho: ev.deepEcho,
            gainScale: 0.2,
          }
        );
      }
    }
  }
}
