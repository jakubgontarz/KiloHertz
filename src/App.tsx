import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Check, Copy, Download, Pause, Play, RefreshCw, Repeat} from 'lucide-react';
import {MOOD_DEFINITIONS, NOTE_NAMES, SCALES} from './audio/databases';
import {
  computeScoreEnergyPeaks,
  encodeAudioBufferToMp3Blob,
  triggerBlobDownload,
} from './audio/exportAudio';
import {LiveSequencer} from './audio/livePlayer';
import {
  previewInstrumentPatch,
  renderMixedTrackForExport,
  synthesizeDrumKitBuffers,
} from './audio/synthEngine';
import {generateProceduralTrack} from './audio/theoryEngine';
import {GeneratedTrack, MoodId, SongSection, TrackChannelId} from './audio/types';
import {AudioVisualizer} from './components/AudioVisualizer';
import {InstrumentDeck} from './components/InstrumentDeck';
import {ScoreTimeline} from './components/ScoreTimeline';

const CHANNELS: TrackChannelId[] = ['drums', 'bass', 'pad', 'melody'];

function formatTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function App() {
  const [selectedMood, setSelectedMood] = useState<MoodId>('random');
  const [track, setTrack] = useState<GeneratedTrack | null>(null);
  const [seedInput, setSeedInput] = useState<string>('');
  const [seedCopied, setSeedCopied] = useState<boolean>(false);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [autoPlayNext, setAutoPlayNext] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);

  const [volumes, setVolumes] = useState<Record<TrackChannelId, number>>({
    drums: 0.95,
    bass: 0.95,
    pad: 0.85,
    melody: 0.95,
  });
  const [muted, setMuted] = useState<Record<TrackChannelId, boolean>>({
    drums: false,
    bass: false,
    pad: false,
    melody: false,
  });
  const [soloChannel, setSoloChannel] = useState<TrackChannelId | null>(null);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<string>('');
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);

  const sequencerRef = useRef<LiveSequencer | null>(null);
  if (!sequencerRef.current) {
    sequencerRef.current = new LiveSequencer();
  }

  useEffect(() => {
    sequencerRef.current?.setMixerState(volumes, muted, soloChannel);
  }, [volumes, muted, soloChannel]);

  useEffect(() => {
    const seq = sequencerRef.current!;
    seq.setOnEnded(() => {
      if (autoPlayNext) {
        void generateNewComposition(selectedMood, true);
      } else {
        setIsPlaying(false);
        setCurrentTime(0);
      }
    });
  }, [autoPlayNext, selectedMood]);

  const generateNewComposition = useCallback(
    async (moodToUse: MoodId, autoPlay = false, customSeed?: string) => {
      const seq = sequencerRef.current!;
      seq.pause();
      setIsPlaying(false);
      setCurrentTime(0);
      setIsGenerating(true);
      setErrorMsg(null);

      try {
        const nextTrack = generateProceduralTrack(moodToUse, customSeed);
        const drumBuffers = await synthesizeDrumKitBuffers(nextTrack.drums, 44100);
        const peaks = computeScoreEnergyPeaks(nextTrack, 160);

        seq.setTrack(nextTrack, drumBuffers);
        setTrack(nextTrack);
        setSeedInput(nextTrack.seed);
        setWaveformPeaks(peaks);
        setSelectedSectionId(nextTrack.sections[0]?.id ?? null);
        setIsGenerating(false);

        if (autoPlay) {
          await seq.play(0);
          setAnalyserNode(seq.getAnalyser());
          setIsPlaying(true);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Błąd podczas generowania utworu.');
        setIsGenerating(false);
      }
    },
    []
  );

  // Generate initial composition on mount
  useEffect(() => {
    void generateNewComposition('random', false);
    return () => {
      sequencerRef.current?.pause();
    };
  }, [generateNewComposition]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const tick = () => {
      const seq = sequencerRef.current;
      if (seq) {
        setCurrentTime(seq.getCurrentTime());
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const handleSelectMood = (moodId: MoodId) => {
    setSelectedMood(moodId);
    void generateNewComposition(moodId, isPlaying);
  };

  const handleGenerateFromSeed = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = seedInput.replace(/\D/g, '').slice(0, 19);
    if (!cleaned || isGenerating) return;
    setSeedInput(cleaned);
    void generateNewComposition(selectedMood, isPlaying, cleaned);
  };

  const handleCopySeed = async () => {
    const valueToCopy = track?.seed ?? seedInput;
    if (!valueToCopy) return;
    try {
      await navigator.clipboard.writeText(valueToCopy);
      setSeedCopied(true);
      window.setTimeout(() => setSeedCopied(false), 1800);
    } catch {
      // ignore clipboard errors if permission denied
    }
  };

  const handleChangeKeyOrScale = useCallback(
    async (nextRootOffset: number, nextScaleId: string) => {
      if (!track || isGenerating) return;
      const seq = sequencerRef.current!;
      const wasPlaying = isPlaying;
      const resumePos = wasPlaying ? seq.pause() : currentTime;

      const nextTrack = generateProceduralTrack(track.mood.id, track.seed, {
        rootOffset: nextRootOffset,
        scaleId: nextScaleId,
      });
      const drumBuffers = await synthesizeDrumKitBuffers(nextTrack.drums, 44100);
      const peaks = computeScoreEnergyPeaks(nextTrack, 160);

      seq.setTrack(nextTrack, drumBuffers);
      setTrack(nextTrack);
      setSeedInput(nextTrack.seed);
      setWaveformPeaks(peaks);

      if (wasPlaying) {
        const clampedPos = Math.min(nextTrack.totalDuration - 0.15, Math.max(0, resumePos));
        await seq.play(clampedPos);
        setAnalyserNode(seq.getAnalyser());
        setCurrentTime(clampedPos);
        setIsPlaying(true);
      }
    },
    [track, isGenerating, isPlaying, currentTime]
  );

  const allowedScalesForTrack = useMemo(() => {
    if (!track) return SCALES;
    const filtered = SCALES.filter((s) => track.mood.preferredScaleIds.includes(s.id));
    return filtered.length > 0 ? filtered : SCALES;
  }, [track]);

  const togglePlayPause = useCallback(async () => {
    if (!track || isGenerating) return;
    const seq = sequencerRef.current!;
    if (isPlaying) {
      const pos = seq.pause();
      setCurrentTime(pos);
      setIsPlaying(false);
    } else {
      const startPos = currentTime >= track.totalDuration - 0.15 ? 0 : currentTime;
      await seq.play(startPos);
      setAnalyserNode(seq.getAnalyser());
      setIsPlaying(true);
    }
  }, [track, isGenerating, isPlaying, currentTime]);

  const seekTo = useCallback(
    async (newTime: number) => {
      if (!track) return;
      const clamped = Math.max(0, Math.min(track.totalDuration, newTime));
      setCurrentTime(clamped);
      await sequencerRef.current!.seek(clamped);
    },
    [track]
  );

  const currentPlayingSection = useMemo<SongSection | null>(() => {
    if (!track) return null;
    if (currentTime >= track.musicDuration) {
      return track.sections[track.sections.length - 1] ?? null;
    }
    return (
      track.sections.find(
        (s) => currentTime >= s.startTime && currentTime < s.startTime + s.duration
      ) ??
      track.sections[0] ??
      null
    );
  }, [track, currentTime]);

  const displayedScoreSection = useMemo<SongSection | null>(() => {
    if (!track) return null;
    if (isPlaying && currentPlayingSection) return currentPlayingSection;
    return (
      track.sections.find((s) => s.id === selectedSectionId) ??
      currentPlayingSection ??
      track.sections[0] ??
      null
    );
  }, [track, isPlaying, currentPlayingSection, selectedSectionId]);

  const handleExportMp3 = async () => {
    if (!track || isExporting) return;
    setIsExporting(true);
    setExportStatus('Renderowanie...');
    try {
      const effectiveMuted = {} as Record<TrackChannelId, boolean>;
      for (const ch of CHANNELS) {
        effectiveMuted[ch] = muted[ch] || (soloChannel !== null && soloChannel !== ch);
      }
      const mixedBuffer = await renderMixedTrackForExport(track, volumes, effectiveMuted);
      setExportStatus('Kodowanie MP3 (0%)');
      const blob = await encodeAudioBufferToMp3Blob(mixedBuffer, (pct) =>
        setExportStatus(`Kodowanie MP3 (${pct}%)`)
      );
      const safeName = track.title.toLowerCase().replace(/\s+/g, '-');
      triggerBlobDownload(blob, `${safeName}-${track.bpm}bpm.mp3`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Nie udało się wyeksportować pliku MP3.');
    } finally {
      setIsExporting(false);
      setExportStatus('');
    }
  };

  const handlePreviewInstrument = (ch: TrackChannelId) => {
    if (!track) return;
    const {ctx} = sequencerRef.current!.ensureContext();
    void previewInstrumentPatch(ctx, track, ch);
  };

  const progressPct =
    track && track.totalDuration > 0
      ? Math.min(100, Math.max(0, (currentTime / track.totalDuration) * 100))
      : 0;

  return (
    <div className="min-h-screen bg-[#090B10] text-slate-100 flex flex-col">
      {/* Top Bar: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#090B10]/95 backdrop-blur-sm border-b border-slate-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#odtwarzacz"
            className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
          >
            <img
              src="./assets/aistudio/khz_icon_b94514d5.png"
              alt="Logo KiloHertz"
              className="w-7 h-7 rounded-md object-cover shrink-0"
            />
            <span>KiloHertz</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <a
              href="#odtwarzacz"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Odtwarzacz
            </a>
            <a
              href="#struktura"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Struktura
            </a>
            <a
              href="#instrumenty"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Instrumenty
            </a>
            <a
              href="#partytura"
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Partytura
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => void generateNewComposition(selectedMood, isPlaying)}
              disabled={isGenerating}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>Generuj nowy utwór</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-10">
        {errorMsg && (
          <div className="p-4 rounded-lg border border-rose-500/40 bg-rose-500/10 text-sm text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Mood Selector Toolbar */}
        <section aria-label="Przełącznik nastroju" className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-slate-400">
              Nastrój kompozycji
            </span>
            {track && (
              <span className="text-xs text-slate-400">
                {track.mood.description}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-lg bg-[#0E121A] border border-slate-800/90">
            {MOOD_DEFINITIONS.map((m) => {
              const isSelected = selectedMood === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectMood(m.id)}
                  disabled={isGenerating}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isSelected
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-slate-100 hover:bg-slate-800/80'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleGenerateFromSeed}
            className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-[#0E121A] border border-slate-800/90"
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="track-seed-input"
                className="text-xs font-medium text-slate-400 whitespace-nowrap"
              >
                Seed (19 cyfr):
              </label>
              <div className="relative flex items-center">
                <input
                  id="track-seed-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={19}
                  value={seedInput}
                  onChange={(e) => setSeedInput(e.target.value.replace(/\D/g, '').slice(0, 19))}
                  placeholder="Wpisz 19-cyfrowy seed"
                  aria-label="19-cyfrowy seed utworu"
                  className="bg-[#090B10] border border-slate-700/80 focus:border-amber-500 rounded-md pl-2.5 pr-11 py-1 text-xs font-mono tracking-wider text-slate-100 placeholder:text-slate-600 focus:outline-none w-52 sm:w-56"
                />
                <span className="absolute right-2 text-[10px] font-mono text-slate-500 pointer-events-none tabular-nums">
                  {seedInput.length}/19
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopySeed()}
                disabled={!track && !seedInput}
                title="Skopiuj seed do schowka"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-700/80 hover:bg-slate-800 disabled:opacity-50 text-slate-300 text-xs transition-colors whitespace-nowrap cursor-pointer"
              >
                {seedCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Skopiowano</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Kopiuj</span>
                  </>
                )}
              </button>

              <button
                type="submit"
                disabled={isGenerating || seedInput.length === 0}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                  track && seedInput.length > 0 && seedInput !== track.seed
                    ? 'border-amber-500/70 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'border-slate-700/80 hover:bg-slate-800 text-slate-200'
                }`}
              >
                Generuj z ziarna
              </button>
            </div>

            <span className="text-xs text-slate-500">
              {selectedMood === 'random'
                ? 'Tryb „Losowy” losuje nastrój na nowo; konkretny nastrój + ten sam seed daje identyczny utwór.'
                : 'Ten sam seed i wybrany nastrój zawsze tworzą identyczny utwór.'}
            </span>
          </form>
        </section>

        {/* 1. Odtwarzacz i Wizualizator */}
        <section id="odtwarzacz" className="space-y-5 scroll-mt-24">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50 text-balance">
                {track ? track.title : 'Przygotowywanie kompozycji...'}
              </h1>
              {track && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs sm:text-sm text-slate-400 mt-2">
                  <span className="font-medium text-amber-400">{track.mood.label}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-200">{track.bpm} BPM</span>
                  <span aria-hidden="true">·</span>
                  <label className="inline-flex items-center gap-1.5">
                    <span className="sr-only">Tonacja</span>
                    <select
                      value={track.rootMidi % 12}
                      onChange={(e) =>
                        void handleChangeKeyOrScale(parseInt(e.target.value, 10), track.scale.id)
                      }
                      aria-label="Tonacja utworu"
                      className="bg-[#0E121A] border border-slate-700/80 hover:border-slate-500 rounded px-1.5 py-0.5 text-xs font-mono text-slate-100 cursor-pointer focus:outline-none focus:border-amber-500"
                    >
                      {NOTE_NAMES.map((name, idx) => (
                        <option key={name} value={idx}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span className="sr-only">Skala</span>
                    <select
                      value={track.scale.id}
                      onChange={(e) =>
                        void handleChangeKeyOrScale(track.rootMidi % 12, e.target.value)
                      }
                      aria-label="Skala utworu (ograniczona do nastroju)"
                      className="bg-[#0E121A] border border-slate-700/80 hover:border-slate-500 rounded px-2 py-0.5 text-xs text-slate-100 cursor-pointer focus:outline-none focus:border-amber-500"
                    >
                      {allowedScalesForTrack.map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{track.baseMeter}</span>
                  <span aria-hidden="true">·</span>
                  <span>Groove: {track.grooveName}</span>
                  {track.swingAmount > 0.01 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">Swing {Math.round(track.swingAmount * 100)}%</span>
                    </>
                  )}
                  {track.lofiMasterCutoff !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Lo-Fi Tape</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatTime(track.totalDuration)}</span>
                </div>
              )}
            </div>

            {track && track.activeVariationsSummary.length > 0 && (
              <p className="text-xs text-slate-400 max-w-xl">
                Urozmaicenia w utworze:{' '}
                <span className="text-slate-200">
                  {track.activeVariationsSummary.join(' · ')}
                </span>
              </p>
            )}
          </div>

          <AudioVisualizer
            analyser={analyserNode}
            isPlaying={isPlaying}
            currentTime={currentTime}
            track={track}
            currentSection={currentPlayingSection}
          />

          {/* Transport Console */}
          <div className="p-4 sm:p-5 rounded-lg border border-slate-800/90 bg-[#0E121A] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => void togglePlayPause()}
                  disabled={isGenerating || !track}
                  className="w-11 h-11 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  aria-label={isPlaying ? 'Pauza' : 'Odtwarzaj'}
                >
                  {isPlaying ? (
                    <Pause className="w-5 h-5 fill-current" />
                  ) : (
                    <Play className="w-5 h-5 fill-current ml-0.5" />
                  )}
                </button>

                <div>
                  <div className="font-mono text-lg font-semibold text-slate-100 tabular-nums">
                    {formatTime(currentTime)}{' '}
                    <span className="text-slate-500 text-sm font-normal">
                      / {track ? formatTime(track.totalDuration) : '0:00'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400">
                    {track && currentTime >= track.musicDuration
                      ? 'Wybrzmienie końcowe (pogłos i echo)'
                      : currentPlayingSection
                        ? `Sekcja: ${currentPlayingSection.label} · ${currentPlayingSection.bars} taktów`
                        : 'Gotowy do natychmiastowego odtwarzania'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setAutoPlayNext((prev) => !prev)}
                  aria-pressed={autoPlayNext}
                  title="Po zakończeniu utworu automatycznie wygeneruj i odtwórz kolejny"
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    autoPlayNext
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700/80 hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>Autoodtwarzanie</span>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      autoPlayNext ? 'bg-amber-400' : 'bg-slate-600'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => void generateNewComposition(selectedMood, false)}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700/80 hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
                  <span>Generuj</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportMp3}
                  disabled={isGenerating || !track || isExporting}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-50 text-amber-300 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExporting ? exportStatus : 'Pobierz MP3'}</span>
                </button>
              </div>
            </div>

            {/* Waveform Progress Scrubber */}
            <div className="space-y-2">
              <div className="relative h-14 rounded bg-[#090B10] border border-slate-800/80 overflow-hidden select-none">
                {track &&
                  track.sections.slice(1).map((sec) => (
                    <div
                      key={sec.id}
                      style={{left: `${(sec.startTime / track.totalDuration) * 100}%`}}
                      className="absolute top-0 bottom-0 w-px bg-slate-800 pointer-events-none z-10"
                    />
                  ))}

                <div className="absolute inset-0 flex items-center gap-[1px] px-1 pointer-events-none">
                  {(waveformPeaks.length > 0 ? waveformPeaks : new Array(120).fill(0.1)).map(
                    (peak, idx, arr) => {
                      const barPct = ((idx + 0.5) / arr.length) * 100;
                      const isPast = barPct <= progressPct;
                      return (
                        <div
                          key={idx}
                          style={{height: `${Math.max(10, peak * 86)}%`}}
                          className={`flex-1 rounded-xs transition-colors ${
                            isPast ? 'bg-amber-500' : 'bg-slate-700/75'
                          }`}
                        />
                      );
                    }
                  )}
                </div>

                <div
                  style={{left: `${progressPct}%`}}
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-300 pointer-events-none z-20"
                />

                <input
                  type="range"
                  min={0}
                  max={track ? track.totalDuration : 100}
                  step={0.05}
                  value={currentTime}
                  disabled={isGenerating || !track}
                  onChange={(e) => void seekTo(parseFloat(e.target.value))}
                  aria-label="Suwak postępu utworu"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-30"
                />
              </div>

              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] text-slate-500 tabular-nums w-10">
                  {formatTime(currentTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={track ? track.totalDuration : 100}
                  step={0.05}
                  value={currentTime}
                  disabled={isGenerating || !track}
                  onChange={(e) => void seekTo(parseFloat(e.target.value))}
                  aria-label="Precyzyjny suwak czasu"
                  className="studio-slider flex-1"
                />
                <span className="font-mono text-[11px] text-slate-500 tabular-nums w-10 text-right">
                  {track ? formatTime(track.totalDuration) : '0:00'}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Struktura utworu i urozmaicenia */}
        {track && (
          <section id="struktura" className="space-y-4 scroll-mt-24">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-100">
                Struktura utworu i urozmaicenia
              </h2>
              <p className="text-xs text-slate-400">
                Kliknij dowolną sekcję, aby przeskoczyć w odtwarzaniu i podejrzeć jej nuty
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {track.sections.map((sec, idx) => {
                const isCurrent = currentPlayingSection?.id === sec.id;
                const barChords: string[] = [];
                for (const c of sec.chords) {
                  if (barChords[barChords.length - 1] !== c.symbol) {
                    barChords.push(c.symbol);
                    if (barChords.length >= 5) break;
                  }
                }
                const chordList = barChords.join(' · ');
                const hasMeterBreak = sec.variations.some((v) => v.type === 'meter_break');

                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      setSelectedSectionId(sec.id);
                      void seekTo(sec.startTime);
                    }}
                    className={`text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border-amber-500/70 bg-amber-500/10'
                        : 'border-slate-800/90 bg-[#0E121A] hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-slate-500">
                        0{idx + 1}. {formatTime(sec.startTime)}
                      </span>
                      <span className="font-mono text-slate-400">
                        {sec.bars} t.{hasMeterBreak ? ' (łamane)' : ''}
                      </span>
                    </div>

                    <div className="text-sm font-semibold text-slate-100 mt-1">
                      {sec.label}
                    </div>

                    <div className="font-mono text-xs text-slate-300 mt-1.5 truncate">
                      {chordList || 'Bez padów (rytm i bas)'}
                    </div>

                    <div className="text-xs text-slate-400 mt-2 truncate">
                      {sec.variations.length > 0
                        ? sec.variations.map((v) => v.label).join(' · ')
                        : 'Pełny aranż bazowy'}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 3. Wylosowane instrumenty i mikser */}
        {track && (
          <section id="instrumenty" className="space-y-4 scroll-mt-24">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-100">
                Wylosowane instrumenty syntetyczne
              </h2>
              <p className="text-xs text-slate-400">
                Wszystkie brzmienia generowane w czasie rzeczywistym z oscylatorów, obwiedni ADSR, filtrów i szumu
              </p>
            </div>

            <InstrumentDeck
              track={track}
              volumes={volumes}
              muted={muted}
              soloChannel={soloChannel}
              onVolumeChange={(ch, val) => setVolumes((prev) => ({...prev, [ch]: val}))}
              onToggleMute={(ch) => setMuted((prev) => ({...prev, [ch]: !prev[ch]}))}
              onToggleSolo={(ch) => setSoloChannel((prev) => (prev === ch ? null : ch))}
              onPreview={handlePreviewInstrument}
            />
          </section>
        )}

        {/* 4. Podgląd partytury */}
        {track && displayedScoreSection && (
          <section id="partytura" className="space-y-4 scroll-mt-24">
            <ScoreTimeline
              track={track}
              activeSection={displayedScoreSection}
              currentTime={currentTime}
              onSelectSection={(sec) => {
                setSelectedSectionId(sec.id);
                void seekTo(sec.startTime);
              }}
            />
          </section>
        )}
      </main>
    </div>
  );
}
