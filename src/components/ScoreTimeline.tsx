import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ChevronDown, ChevronRight, X} from 'lucide-react';
import {midiToNoteName} from '../audio/theoryEngine';
import {DrumPiece, GeneratedTrack, SongSection, TrackChannelId} from '../audio/types';

interface ScoreTimelineProps {
  track: GeneratedTrack;
  activeSection: SongSection;
  currentTime: number;
  onSelectSection: (sec: SongSection) => void;
}

const LEFT_COL_PX = 128; // w-32
const STEP_PX = 15; // 15px per 16th-note step => 240px per 4/4 bar
const PIANO_ROW_H = 18;
const DRUM_ROW_H = 22;

const DRUM_LANES: Array<{piece: DrumPiece; label: string; color: string}> = [
  {piece: 'crash', label: 'Crash', color: 'bg-amber-300'},
  {piece: 'hihatOpen', label: 'Hi-Hat Open', color: 'bg-slate-200'},
  {piece: 'hihatClosed', label: 'Hi-Hat Closed', color: 'bg-slate-400'},
  {piece: 'tomHigh', label: 'Tom High', color: 'bg-sky-300'},
  {piece: 'tomMid', label: 'Tom Mid', color: 'bg-sky-400'},
  {piece: 'tomLow', label: 'Tom Low', color: 'bg-sky-500'},
  {piece: 'snare', label: 'Snare', color: 'bg-slate-100'},
  {piece: 'kick', label: 'Kick', color: 'bg-amber-500'},
];

function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

function getBarAndStep(
  step: number,
  barStarts: Array<{barNumber: number; startStep: number; lengthSteps: number}>
): {barNumber: number; stepInBar: number} {
  for (let i = barStarts.length - 1; i >= 0; i--) {
    if (step >= barStarts[i].startStep) {
      return {
        barNumber: barStarts[i].barNumber,
        stepInBar: step - barStarts[i].startStep + 1,
      };
    }
  }
  return {barNumber: 1, stepInBar: step + 1};
}

function computeMidiBounds(
  values: number[],
  fallbackMin: number,
  fallbackMax: number
): {minMidi: number; maxMidi: number; rows: number[]} {
  let minMidi = fallbackMin;
  let maxMidi = fallbackMax;

  if (values.length > 0) {
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    minMidi = Math.max(21, rawMin - 2);
    maxMidi = Math.min(108, rawMax + 2);
    while (maxMidi - minMidi < 14) {
      if (minMidi > 21) minMidi--;
      if (maxMidi - minMidi < 14 && maxMidi < 108) maxMidi++;
      if (minMidi === 21 && maxMidi === 108) break;
    }
  }

  const rows: number[] = [];
  for (let m = maxMidi; m >= minMidi; m--) {
    rows.push(m);
  }
  return {minMidi, maxMidi, rows};
}

interface PianoKeyboardColumnProps {
  rows: number[];
  activePrimaryMidis: Set<number>;
  activeHarmonyMidis: Set<number>;
  hoveredMidi: number | null;
  accentVariant: 'amber' | 'emerald' | 'indigo';
}

const PianoKeyboardColumn: React.FC<PianoKeyboardColumnProps> = ({
  rows,
  activePrimaryMidis,
  activeHarmonyMidis,
  hoveredMidi,
  accentVariant,
}) => {
  const activeBgClass =
    accentVariant === 'amber'
      ? 'bg-amber-400 text-slate-950'
      : accentVariant === 'emerald'
        ? 'bg-emerald-400 text-slate-950'
        : 'bg-indigo-400 text-slate-950';

  const activeBlackBgClass =
    accentVariant === 'amber'
      ? 'bg-amber-500 text-slate-950'
      : accentVariant === 'emerald'
        ? 'bg-emerald-500 text-slate-950'
        : 'bg-indigo-500 text-slate-950';

  return (
    <div className="select-none relative bg-slate-200 border-r border-slate-700/90">
      {rows.map((midi) => {
        const black = isBlackKey(midi);
        const pc = ((midi % 12) + 12) % 12;
        const isC = pc === 0;
        const isPrimaryActive = activePrimaryMidis.has(midi);
        const isHarmonyActive = activeHarmonyMidis.has(midi);
        const isHovered = hoveredMidi === midi;
        const noteName = midiToNoteName(midi);

        if (black) {
          return (
            <div
              key={midi}
              style={{height: `${PIANO_ROW_H}px`}}
              className="relative flex items-center bg-slate-200"
            >
              {/* Right white-key seam behind black key */}
              <div className="absolute right-0 top-1/2 left-[62%] border-t border-slate-400/70" />
              {/* Black key */}
              <div
                className={`relative z-10 h-full w-[64%] rounded-r-[2px] border-y border-r border-slate-950 px-1.5 flex items-center justify-end text-[9px] font-mono transition-colors ${
                  isPrimaryActive
                    ? `${activeBlackBgClass} font-bold`
                    : isHarmonyActive
                      ? 'bg-sky-400 text-slate-950 font-bold'
                      : isHovered
                        ? 'bg-slate-700 text-amber-200 font-semibold'
                        : 'bg-[#101521] text-slate-400'
                }`}
              >
                {(isPrimaryActive || isHarmonyActive || isHovered) && <span>{noteName}</span>}
              </div>
            </div>
          );
        }

        return (
          <div
            key={midi}
            style={{height: `${PIANO_ROW_H}px`}}
            className={`px-1.5 flex items-center justify-end border-b border-slate-300/90 text-[10px] font-mono transition-colors ${
              isPrimaryActive
                ? `${activeBgClass} font-bold`
                : isHarmonyActive
                  ? 'bg-sky-300 text-slate-950 font-bold'
                  : isHovered
                    ? 'bg-amber-100 text-slate-950 font-semibold'
                    : isC
                      ? 'bg-slate-50 text-slate-900 font-bold'
                      : 'bg-slate-200/95 text-slate-500'
            }`}
          >
            {(isC || isPrimaryActive || isHarmonyActive || isHovered) && <span>{noteName}</span>}
          </div>
        );
      })}
    </div>
  );
};

export const ScoreTimeline: React.FC<ScoreTimelineProps> = ({
  track,
  activeSection,
  currentTime,
  onSelectSection,
}) => {
  const [expandedTrack, setExpandedTrack] = useState<TrackChannelId | null>(null);
  const [inspectedNoteInfo, setInspectedNoteInfo] = useState<{
    track: TrackChannelId;
    midi?: number;
    text: string;
  } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollLeft = 0;
    }
    setInspectedNoteInfo(null);
  }, [activeSection.id, track.seed, track.mood.id]);

  const stepSec = track.stepDurationSec;
  const elapsedInSection = currentTime - activeSection.startTime;
  const isPlayingHere = elapsedInSection >= 0 && elapsedInSection <= activeSection.duration;
  const activeStep = isPlayingHere ? Math.floor(elapsedInSection / stepSec) : -1;

  const totalSteps = Math.max(1, activeSection.totalSteps);
  const gridWidthPx = Math.max(820, totalSteps * STEP_PX);

  const barBounds = useMemo(() => {
    let acc = 0;
    return activeSection.barLengthsSteps.map((len, idx) => {
      const startStep = acc;
      acc += len;
      return {
        barNumber: idx + 1,
        startStep,
        lengthSteps: len,
      };
    });
  }, [activeSection.barLengthsSteps]);

  const beatLinesSteps = useMemo(() => {
    const beats: number[] = [];
    for (const b of barBounds) {
      for (let offset = 4; offset < b.lengthSteps; offset += 4) {
        beats.push(b.startStep + offset);
      }
    }
    return beats;
  }, [barBounds]);

  const padBounds = useMemo(() => {
    const vals: number[] = [];
    for (const c of activeSection.chords) {
      for (const m of c.midiNotes) vals.push(m);
    }
    return computeMidiBounds(vals, 48, 66);
  }, [activeSection.chords]);

  const melodyBounds = useMemo(() => {
    const vals: number[] = [];
    for (const n of activeSection.melodyNotes) {
      vals.push(n.midi);
      if (n.harmonyMidi !== undefined) vals.push(n.harmonyMidi);
    }
    return computeMidiBounds(vals, 60, 78);
  }, [activeSection.melodyNotes]);

  const bassBounds = useMemo(() => {
    const vals: number[] = [];
    for (const n of activeSection.bassNotes) {
      vals.push(n.midi);
      if (n.harmonyMidi !== undefined) vals.push(n.harmonyMidi);
    }
    return computeMidiBounds(vals, 33, 50);
  }, [activeSection.bassNotes]);

  const activeNoteSets = useMemo(() => {
    const padPrimary = new Set<number>();
    const melodyPrimary = new Set<number>();
    const melodyHarmony = new Set<number>();
    const bassPrimary = new Set<number>();
    const bassHarmony = new Set<number>();

    if (activeStep >= 0 && activeStep < totalSteps) {
      for (const c of activeSection.chords) {
        if (activeStep >= c.startStep && activeStep < c.startStep + c.durationSteps) {
          for (const m of c.midiNotes) padPrimary.add(m);
        }
      }
      for (const n of activeSection.melodyNotes) {
        if (activeStep >= n.startStep && activeStep < n.startStep + n.durationSteps) {
          melodyPrimary.add(n.midi);
          if (n.harmonyMidi !== undefined) melodyHarmony.add(n.harmonyMidi);
        }
      }
      for (const n of activeSection.bassNotes) {
        if (activeStep >= n.startStep && activeStep < n.startStep + n.durationSteps) {
          bassPrimary.add(n.midi);
          if (n.harmonyMidi !== undefined) bassHarmony.add(n.harmonyMidi);
        }
      }
    }

    return {padPrimary, melodyPrimary, melodyHarmony, bassPrimary, bassHarmony};
  }, [activeStep, totalSteps, activeSection]);

  const emptySet = useMemo(() => new Set<number>(), []);

  const toggleTrackExpand = (trackId: TrackChannelId) => {
    setInspectedNoteInfo(null);
    setExpandedTrack((prev) => (prev === trackId ? null : trackId));
  };

  const renderBarDividers = (strong = false) =>
    barBounds.slice(1).map((b) => (
      <div
        key={`bar-line-${b.barNumber}`}
        style={{left: `${(b.startStep / totalSteps) * 100}%`}}
        className={`absolute top-0 bottom-0 w-px pointer-events-none z-0 ${
          strong ? 'bg-slate-700/85' : 'bg-slate-800/90'
        }`}
      />
    ));

  const renderBeatDividers = () =>
    beatLinesSteps.map((step) => (
      <div
        key={`beat-line-${step}`}
        style={{left: `${(step / totalSteps) * 100}%`}}
        className="absolute top-0 bottom-0 w-px bg-slate-800/45 pointer-events-none z-0"
      />
    ));

  const renderPlayhead = (zClass = 'z-20') =>
    activeStep >= 0 && activeStep < totalSteps ? (
      <div
        style={{left: `${(activeStep / totalSteps) * 100}%`}}
        className={`absolute top-0 bottom-0 w-0.5 bg-amber-400 pointer-events-none ${zClass}`}
      />
    ) : null;

  return (
    <div className="border border-slate-800/90 bg-[#0E121A] rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 border-b border-slate-800/80">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Partytura harmoniczna i rytmiczna · {activeSection.label}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {activeSection.bars} {activeSection.bars === 1 ? 'takt' : activeSection.bars < 5 ? 'takty' : 'taktów'} ·{' '}
            wszystkie takty w podglądzie kroków (1/16) · kliknij ścieżkę, aby zobaczyć klawiaturę pianina i dokładne nuty
            {activeSection.variations.length > 0 &&
              ` · ${activeSection.variations.map((v) => v.label).join(', ')}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {track.sections.map((sec) => (
            <button
              key={sec.id}
              type="button"
              onClick={() => onSelectSection(sec)}
              className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sec.id === activeSection.id
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 font-medium'
                  : 'border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
              }`}
            >
              {sec.label}
            </button>
          ))}
        </div>
      </div>

      {/* Single horizontal scroll container so all bars + sticky piano keyboard align 1:1 */}
      <div ref={scrollContainerRef} className="score-scrollbar overflow-x-auto">
        <div style={{minWidth: `${gridWidthPx + LEFT_COL_PX}px`}} className="w-full">
          {/* Bar ruler */}
          <div className="flex items-stretch border-b border-slate-800/80 bg-[#0B0E15]">
            <div className="w-32 shrink-0 sticky left-0 z-30 bg-[#0B0E15] border-r border-slate-800/90 px-3 py-1.5 flex items-center justify-between text-[11px] font-mono text-slate-500">
              <span>Takty (1–{activeSection.bars})</span>
            </div>
            <div className="flex-1 relative h-7 select-none">
              {renderPlayhead('z-20')}
              {barBounds.map((b) => (
                <div
                  key={`ruler-bar-${b.barNumber}`}
                  style={{
                    left: `${(b.startStep / totalSteps) * 100}%`,
                    width: `${(b.lengthSteps / totalSteps) * 100}%`,
                  }}
                  className="absolute top-0 bottom-0 border-l border-slate-800/90 px-2 flex items-center text-[11px] font-mono text-slate-400"
                >
                  <span>Takt {b.barNumber}</span>
                  {b.lengthSteps !== 16 && (
                    <span className="ml-1.5 text-[10px] text-amber-400/80">
                      ({b.lengthSteps}/16)
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 1. Akordy / Pady */}
          <div className="border-b border-slate-800/70">
            {expandedTrack === 'pad' ? (
              <div>
                <div className="flex items-stretch bg-[#111622] border-b border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => toggleTrackExpand('pad')}
                    className="w-32 shrink-0 sticky left-0 z-30 bg-[#111622] hover:bg-slate-800/80 border-r border-slate-800/90 px-3 py-1.5 flex items-center justify-between text-xs font-semibold text-indigo-300 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Akordy / Pady</span>
                    </span>
                    <X className="w-3 h-3 text-slate-400 shrink-0" />
                  </button>
                  <div className="flex-1 relative h-7 flex items-center px-3 text-[11px] text-slate-400">
                    {renderBarDividers(true)}
                    {activeSection.chords.map((chord, idx) => {
                      const prev = idx > 0 ? activeSection.chords[idx - 1] : null;
                      const isSustain = !chord.padStyle || chord.padStyle === 'sustain';
                      const isChange =
                        !prev ||
                        isSustain ||
                        prev.symbol !== chord.symbol ||
                        prev.degree !== chord.degree;
                      if (!isChange) return null;
                      return (
                        <span
                          key={`pad-hdr-chord-${idx}`}
                          style={{left: `${(chord.startStep / totalSteps) * 100}%`}}
                          className="absolute px-1.5 font-mono font-semibold text-indigo-300 whitespace-nowrap pointer-events-none"
                        >
                          {chord.symbol}
                        </span>
                      );
                    })}
                    {inspectedNoteInfo?.track === 'pad' && (
                      <span className="sticky right-3 ml-auto z-20 bg-[#0E121A]/95 border border-indigo-500/40 px-2 py-0.5 rounded text-[11px] font-mono text-indigo-200">
                        {inspectedNoteInfo.text}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-stretch select-none">
                  <div className="w-32 shrink-0 sticky left-0 z-20">
                    <PianoKeyboardColumn
                      rows={padBounds.rows}
                      activePrimaryMidis={activeNoteSets.padPrimary}
                      activeHarmonyMidis={emptySet}
                      hoveredMidi={
                        inspectedNoteInfo?.track === 'pad' ? (inspectedNoteInfo.midi ?? null) : null
                      }
                      accentVariant="indigo"
                    />
                  </div>
                  <div
                    style={{height: `${padBounds.rows.length * PIANO_ROW_H}px`}}
                    className="flex-1 relative bg-[#090B10] overflow-hidden"
                  >
                    {/* Semitone lane rows */}
                    {padBounds.rows.map((midi) => {
                      const black = isBlackKey(midi);
                      const isC = ((midi % 12) + 12) % 12 === 0;
                      return (
                        <div
                          key={`pad-lane-${midi}`}
                          style={{height: `${PIANO_ROW_H}px`}}
                          className={`${black ? 'bg-[#07090E]' : 'bg-[#0C1018]/75'} ${
                            isC ? 'border-b border-slate-700/75' : 'border-b border-slate-800/35'
                          }`}
                        />
                      );
                    })}
                    {renderBeatDividers()}
                    {renderBarDividers(true)}
                    {renderPlayhead('z-20')}

                    {activeSection.chords.length === 0 ? (
                      <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500 pointer-events-none">
                        Pady odłączone w tej sekcji (wariacja aranżacyjna)
                      </div>
                    ) : (
                      activeSection.chords.map((chord, cIdx) => {
                        const isActive =
                          activeStep >= chord.startStep &&
                          activeStep < chord.startStep + chord.durationSteps;
                        const {barNumber, stepInBar} = getBarAndStep(chord.startStep, barBounds);
                        const leftPct = (chord.startStep / totalSteps) * 100;
                        const widthPct = Math.max(
                          0.35,
                          (chord.durationSteps / totalSteps) * 100
                        );

                        return chord.midiNotes.map((m, vIdx) => {
                          const rowIdx = padBounds.maxMidi - m;
                          const noteName = midiToNoteName(m);
                          const infoText = `${chord.symbol} · ${noteName} · takt ${barNumber}, krok ${stepInBar} · ${chord.durationSteps}/16`;
                          return (
                            <div
                              key={`pad-note-${cIdx}-${vIdx}`}
                              onMouseEnter={() =>
                                setInspectedNoteInfo({track: 'pad', midi: m, text: infoText})
                              }
                              onClick={() =>
                                setInspectedNoteInfo({track: 'pad', midi: m, text: infoText})
                              }
                              onMouseLeave={() => setInspectedNoteInfo(null)}
                              title={infoText}
                              style={{
                                left: `${leftPct}%`,
                                width: `calc(${widthPct}% - 1px)`,
                                top: `${rowIdx * PIANO_ROW_H + 1}px`,
                                height: `${PIANO_ROW_H - 2}px`,
                              }}
                              className={`absolute rounded-[2px] border px-1 flex items-center text-[10px] font-mono overflow-hidden whitespace-nowrap transition-colors ${
                                isActive
                                  ? 'bg-indigo-400 border-indigo-200 text-slate-950 font-semibold z-10'
                                  : 'bg-indigo-500/70 border-indigo-300/45 text-indigo-50 hover:bg-indigo-400/85'
                              }`}
                            >
                              {chord.durationSteps >= 2 && <span>{noteName}</span>}
                            </div>
                          );
                        });
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-expanded={false}
                onClick={() => toggleTrackExpand('pad')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleTrackExpand('pad');
                  }
                }}
                className="flex items-stretch group cursor-pointer hover:bg-slate-900/40 transition-colors"
              >
                <div className="w-32 shrink-0 sticky left-0 z-20 bg-[#0E121A] group-hover:bg-[#131823] border-r border-slate-800/80 px-3 flex items-center justify-between text-xs text-slate-400 group-hover:text-indigo-300 transition-colors">
                  <span className="truncate">Akordy / Pady</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-55 group-hover:opacity-100 shrink-0" />
                </div>
                <div className="flex-1 p-1.5">
                  <div className="relative h-11 bg-[#090B10] border border-slate-800/80 group-hover:border-indigo-500/40 rounded overflow-hidden transition-colors">
                    {renderBarDividers()}
                    {renderPlayhead('z-20')}
                    {activeSection.chords.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-500">
                        Pady odłączone w tej sekcji (wariacja aranżacyjna)
                      </div>
                    ) : (
                      activeSection.chords.map((chord, idx) => {
                        const leftPct = (chord.startStep / totalSteps) * 100;
                        const widthPct = Math.max(
                          0.4,
                          (chord.durationSteps / totalSteps) * 100 - 0.08
                        );
                        const isActive =
                          activeStep >= chord.startStep &&
                          activeStep < chord.startStep + chord.durationSteps;
                        const prev = idx > 0 ? activeSection.chords[idx - 1] : null;
                        const isSustain = !chord.padStyle || chord.padStyle === 'sustain';
                        const isChordChange =
                          !prev ||
                          isSustain ||
                          prev.symbol !== chord.symbol ||
                          prev.degree !== chord.degree;

                        return (
                          <React.Fragment key={idx}>
                            <div
                              style={{left: `${leftPct}%`, width: `${widthPct}%`}}
                              title={`${chord.symbol} (${chord.midiNotes.map((m) => midiToNoteName(m)).join(', ')})`}
                              className={`absolute top-0 bottom-0 transition-colors overflow-hidden ${
                                isChordChange ? 'border-l border-slate-700/80' : ''
                              } ${isActive ? 'bg-amber-500/15' : 'bg-slate-900/25'}`}
                            >
                              {chord.midiNotes.map((m, vIdx) => {
                                const normY = 1 - Math.max(0.06, Math.min(0.94, (m - 42) / 38));
                                return (
                                  <div
                                    key={vIdx}
                                    style={{top: `${normY * 78 + 8}%`}}
                                    className={`absolute left-0.5 right-0.5 h-1 rounded-xs ${
                                      isActive ? 'bg-amber-400/85' : 'bg-indigo-400/55'
                                    }`}
                                  />
                                );
                              })}
                            </div>
                            {isChordChange && (
                              <span
                                style={{left: `${leftPct}%`}}
                                className={`absolute top-0.5 z-10 px-1.5 text-[11px] font-mono font-semibold whitespace-nowrap pointer-events-none ${
                                  isActive ? 'text-amber-300' : 'text-slate-300'
                                }`}
                              >
                                {chord.symbol}
                              </span>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Melodia */}
          <div className="border-b border-slate-800/70">
            {expandedTrack === 'melody' ? (
              <div>
                <div className="flex items-stretch bg-[#111622] border-b border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => toggleTrackExpand('melody')}
                    className="w-32 shrink-0 sticky left-0 z-30 bg-[#111622] hover:bg-slate-800/80 border-r border-slate-800/90 px-3 py-1.5 flex items-center justify-between text-xs font-semibold text-amber-300 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Melodia</span>
                    </span>
                    <X className="w-3 h-3 text-slate-400 shrink-0" />
                  </button>
                  <div className="flex-1 relative h-7 flex items-center justify-between px-3 text-[11px] text-slate-400">
                    <span className="font-mono">
                      Zakres: {midiToNoteName(melodyBounds.minMidi)}–
                      {midiToNoteName(melodyBounds.maxMidi)} ·{' '}
                      <span className="text-amber-300/90">główna</span>
                      {activeSection.melodyNotes.some((n) => n.harmonyMidi !== undefined) && (
                        <>
                          {' '}
                          / <span className="text-sky-300/90">harmonia</span>
                        </>
                      )}
                    </span>
                    {inspectedNoteInfo?.track === 'melody' && (
                      <span className="sticky right-3 ml-auto z-20 bg-[#0E121A]/95 border border-amber-500/40 px-2 py-0.5 rounded text-[11px] font-mono text-amber-200">
                        {inspectedNoteInfo.text}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-stretch select-none">
                  <div className="w-32 shrink-0 sticky left-0 z-20">
                    <PianoKeyboardColumn
                      rows={melodyBounds.rows}
                      activePrimaryMidis={activeNoteSets.melodyPrimary}
                      activeHarmonyMidis={activeNoteSets.melodyHarmony}
                      hoveredMidi={
                        inspectedNoteInfo?.track === 'melody'
                          ? (inspectedNoteInfo.midi ?? null)
                          : null
                      }
                      accentVariant="amber"
                    />
                  </div>
                  <div
                    style={{height: `${melodyBounds.rows.length * PIANO_ROW_H}px`}}
                    className="flex-1 relative bg-[#090B10] overflow-hidden"
                  >
                    {melodyBounds.rows.map((midi) => {
                      const black = isBlackKey(midi);
                      const isC = ((midi % 12) + 12) % 12 === 0;
                      return (
                        <div
                          key={`mel-lane-${midi}`}
                          style={{height: `${PIANO_ROW_H}px`}}
                          className={`${black ? 'bg-[#07090E]' : 'bg-[#0C1018]/75'} ${
                            isC ? 'border-b border-slate-700/75' : 'border-b border-slate-800/35'
                          }`}
                        />
                      );
                    })}
                    {renderBeatDividers()}
                    {renderBarDividers(true)}
                    {renderPlayhead('z-20')}

                    {activeSection.melodyNotes.length === 0 ? (
                      <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500 pointer-events-none">
                        Melodia wyciszona w tej sekcji (wariacja aranżacyjna)
                      </div>
                    ) : (
                      activeSection.melodyNotes.map((n, idx) => {
                        const leftPct = (n.startStep / totalSteps) * 100;
                        const widthPct = Math.max(0.35, (n.durationSteps / totalSteps) * 100);
                        const isHit =
                          activeStep >= n.startStep && activeStep < n.startStep + n.durationSteps;
                        const {barNumber, stepInBar} = getBarAndStep(n.startStep, barBounds);
                        const noteName = midiToNoteName(n.midi);
                        const mainInfo = `${noteName} · takt ${barNumber}, krok ${stepInBar} · czas ${n.durationSteps}/16 · vel ${Math.round(n.velocity * 100)}%`;

                        return (
                          <React.Fragment key={`mel-note-${idx}`}>
                            <div
                              onMouseEnter={() =>
                                setInspectedNoteInfo({track: 'melody', midi: n.midi, text: mainInfo})
                              }
                              onClick={() =>
                                setInspectedNoteInfo({track: 'melody', midi: n.midi, text: mainInfo})
                              }
                              onMouseLeave={() => setInspectedNoteInfo(null)}
                              title={mainInfo}
                              style={{
                                left: `${leftPct}%`,
                                width: `calc(${widthPct}% - 1px)`,
                                top: `${(melodyBounds.maxMidi - n.midi) * PIANO_ROW_H + 1}px`,
                                height: `${PIANO_ROW_H - 2}px`,
                              }}
                              className={`absolute rounded-[2px] border px-1 flex items-center text-[10px] font-mono overflow-hidden whitespace-nowrap transition-colors ${
                                isHit
                                  ? 'bg-amber-300 border-amber-100 text-slate-950 font-bold z-10'
                                  : n.accent
                                    ? 'bg-amber-500 border-amber-300/80 text-slate-950 font-semibold'
                                    : 'bg-amber-500/80 border-amber-300/50 text-slate-950 font-medium hover:bg-amber-400'
                              }`}
                            >
                              {n.durationSteps >= 2 && <span>{noteName}</span>}
                            </div>

                            {n.harmonyMidi !== undefined &&
                              (() => {
                                const harmName = midiToNoteName(n.harmonyMidi);
                                const harmInfo = `${harmName} (harmonia) · takt ${barNumber}, krok ${stepInBar} · czas ${n.durationSteps}/16`;
                                return (
                                  <div
                                    onMouseEnter={() =>
                                      setInspectedNoteInfo({
                                        track: 'melody',
                                        midi: n.harmonyMidi,
                                        text: harmInfo,
                                      })
                                    }
                                    onClick={() =>
                                      setInspectedNoteInfo({
                                        track: 'melody',
                                        midi: n.harmonyMidi,
                                        text: harmInfo,
                                      })
                                    }
                                    onMouseLeave={() => setInspectedNoteInfo(null)}
                                    title={harmInfo}
                                    style={{
                                      left: `${leftPct}%`,
                                      width: `calc(${widthPct}% - 1px)`,
                                      top: `${
                                        (melodyBounds.maxMidi - n.harmonyMidi) * PIANO_ROW_H + 1
                                      }px`,
                                      height: `${PIANO_ROW_H - 2}px`,
                                    }}
                                    className={`absolute rounded-[2px] border px-1 flex items-center text-[10px] font-mono overflow-hidden whitespace-nowrap transition-colors ${
                                      isHit
                                        ? 'bg-sky-300 border-sky-100 text-slate-950 font-bold z-10'
                                        : 'bg-sky-500/75 border-sky-300/55 text-slate-950 font-medium hover:bg-sky-400'
                                    }`}
                                  >
                                    {n.durationSteps >= 2 && <span>{harmName}</span>}
                                  </div>
                                );
                              })()}
                          </React.Fragment>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-expanded={false}
                onClick={() => toggleTrackExpand('melody')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleTrackExpand('melody');
                  }
                }}
                className="flex items-stretch group cursor-pointer hover:bg-slate-900/40 transition-colors"
              >
                <div className="w-32 shrink-0 sticky left-0 z-20 bg-[#0E121A] group-hover:bg-[#131823] border-r border-slate-800/80 px-3 flex items-center justify-between text-xs text-slate-400 group-hover:text-amber-300 transition-colors">
                  <span className="truncate">Melodia</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-55 group-hover:opacity-100 shrink-0" />
                </div>
                <div className="flex-1 p-1.5">
                  <div className="relative h-24 bg-[#090B10] border border-slate-800/80 group-hover:border-amber-500/40 rounded overflow-hidden transition-colors">
                    {renderBarDividers()}
                    {renderPlayhead('z-10')}
                    {activeSection.melodyNotes.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-500">
                        Melodia wyciszona w tej sekcji (wariacja aranżacyjna)
                      </div>
                    ) : (
                      activeSection.melodyNotes.map((n, idx) => {
                        const leftPct = (n.startStep / totalSteps) * 100;
                        const widthPct = Math.max(0.35, (n.durationSteps / totalSteps) * 100 - 0.08);
                        const span = Math.max(1, melodyBounds.maxMidi - melodyBounds.minMidi);
                        const normY = 1 - Math.max(0.05, Math.min(0.95, (n.midi - melodyBounds.minMidi) / span));
                        const isHit =
                          activeStep >= n.startStep && activeStep < n.startStep + n.durationSteps;

                        return (
                          <React.Fragment key={idx}>
                            <div
                              style={{
                                left: `${leftPct}%`,
                                width: `${widthPct}%`,
                                top: `${normY * 82 + 4}%`,
                              }}
                              title={midiToNoteName(n.midi)}
                              className={`absolute h-2 rounded-xs transition-colors ${
                                isHit ? 'bg-amber-300' : 'bg-amber-500/80'
                              }`}
                            />
                            {n.harmonyMidi !== undefined && (
                              <div
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                  top: `${
                                    (1 -
                                      Math.max(
                                        0.05,
                                        Math.min(
                                          0.95,
                                          (n.harmonyMidi - melodyBounds.minMidi) / span
                                        )
                                      )) *
                                      82 +
                                    4
                                  }%`,
                                }}
                                title={`${midiToNoteName(n.harmonyMidi)} (harmonia)`}
                                className="absolute h-1.5 rounded-xs bg-sky-400/65"
                              />
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Bas */}
          <div className="border-b border-slate-800/70">
            {expandedTrack === 'bass' ? (
              <div>
                <div className="flex items-stretch bg-[#111622] border-b border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => toggleTrackExpand('bass')}
                    className="w-32 shrink-0 sticky left-0 z-30 bg-[#111622] hover:bg-slate-800/80 border-r border-slate-800/90 px-3 py-1.5 flex items-center justify-between text-xs font-semibold text-emerald-300 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Bas</span>
                    </span>
                    <X className="w-3 h-3 text-slate-400 shrink-0" />
                  </button>
                  <div className="flex-1 relative h-7 flex items-center justify-between px-3 text-[11px] text-slate-400">
                    <span className="font-mono">
                      Zakres: {midiToNoteName(bassBounds.minMidi)}–{midiToNoteName(bassBounds.maxMidi)}
                    </span>
                    {inspectedNoteInfo?.track === 'bass' && (
                      <span className="sticky right-3 ml-auto z-20 bg-[#0E121A]/95 border border-emerald-500/40 px-2 py-0.5 rounded text-[11px] font-mono text-emerald-200">
                        {inspectedNoteInfo.text}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-stretch select-none">
                  <div className="w-32 shrink-0 sticky left-0 z-20">
                    <PianoKeyboardColumn
                      rows={bassBounds.rows}
                      activePrimaryMidis={activeNoteSets.bassPrimary}
                      activeHarmonyMidis={activeNoteSets.bassHarmony}
                      hoveredMidi={
                        inspectedNoteInfo?.track === 'bass' ? (inspectedNoteInfo.midi ?? null) : null
                      }
                      accentVariant="emerald"
                    />
                  </div>
                  <div
                    style={{height: `${bassBounds.rows.length * PIANO_ROW_H}px`}}
                    className="flex-1 relative bg-[#090B10] overflow-hidden"
                  >
                    {bassBounds.rows.map((midi) => {
                      const black = isBlackKey(midi);
                      const isC = ((midi % 12) + 12) % 12 === 0;
                      return (
                        <div
                          key={`bass-lane-${midi}`}
                          style={{height: `${PIANO_ROW_H}px`}}
                          className={`${black ? 'bg-[#07090E]' : 'bg-[#0C1018]/75'} ${
                            isC ? 'border-b border-slate-700/75' : 'border-b border-slate-800/35'
                          }`}
                        />
                      );
                    })}
                    {renderBeatDividers()}
                    {renderBarDividers(true)}
                    {renderPlayhead('z-20')}

                    {activeSection.bassNotes.length === 0 ? (
                      <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500 pointer-events-none">
                        Bas odłączony w tej sekcji
                      </div>
                    ) : (
                      activeSection.bassNotes.map((n, idx) => {
                        const leftPct = (n.startStep / totalSteps) * 100;
                        const widthPct = Math.max(0.35, (n.durationSteps / totalSteps) * 100);
                        const isHit =
                          activeStep >= n.startStep && activeStep < n.startStep + n.durationSteps;
                        const {barNumber, stepInBar} = getBarAndStep(n.startStep, barBounds);
                        const noteName = midiToNoteName(n.midi);
                        const mainInfo = `${noteName} · takt ${barNumber}, krok ${stepInBar} · czas ${n.durationSteps}/16 · vel ${Math.round(n.velocity * 100)}%`;

                        return (
                          <React.Fragment key={`bass-note-${idx}`}>
                            <div
                              onMouseEnter={() =>
                                setInspectedNoteInfo({track: 'bass', midi: n.midi, text: mainInfo})
                              }
                              onClick={() =>
                                setInspectedNoteInfo({track: 'bass', midi: n.midi, text: mainInfo})
                              }
                              onMouseLeave={() => setInspectedNoteInfo(null)}
                              title={mainInfo}
                              style={{
                                left: `${leftPct}%`,
                                width: `calc(${widthPct}% - 1px)`,
                                top: `${(bassBounds.maxMidi - n.midi) * PIANO_ROW_H + 1}px`,
                                height: `${PIANO_ROW_H - 2}px`,
                              }}
                              className={`absolute rounded-[2px] border px-1 flex items-center text-[10px] font-mono overflow-hidden whitespace-nowrap transition-colors ${
                                isHit
                                  ? 'bg-emerald-300 border-emerald-100 text-slate-950 font-bold z-10'
                                  : 'bg-emerald-500/75 border-emerald-300/50 text-slate-950 font-semibold hover:bg-emerald-400'
                              }`}
                            >
                              {n.durationSteps >= 2 && <span>{noteName}</span>}
                            </div>

                            {n.harmonyMidi !== undefined &&
                              (() => {
                                const harmName = midiToNoteName(n.harmonyMidi);
                                const harmInfo = `${harmName} (warstwa basu) · takt ${barNumber}, krok ${stepInBar} · czas ${n.durationSteps}/16`;
                                return (
                                  <div
                                    onMouseEnter={() =>
                                      setInspectedNoteInfo({
                                        track: 'bass',
                                        midi: n.harmonyMidi,
                                        text: harmInfo,
                                      })
                                    }
                                    onClick={() =>
                                      setInspectedNoteInfo({
                                        track: 'bass',
                                        midi: n.harmonyMidi,
                                        text: harmInfo,
                                      })
                                    }
                                    onMouseLeave={() => setInspectedNoteInfo(null)}
                                    title={harmInfo}
                                    style={{
                                      left: `${leftPct}%`,
                                      width: `calc(${widthPct}% - 1px)`,
                                      top: `${
                                        (bassBounds.maxMidi - n.harmonyMidi) * PIANO_ROW_H + 1
                                      }px`,
                                      height: `${PIANO_ROW_H - 2}px`,
                                    }}
                                    className={`absolute rounded-[2px] border px-1 flex items-center text-[10px] font-mono overflow-hidden whitespace-nowrap transition-colors ${
                                      isHit
                                        ? 'bg-sky-300 border-sky-100 text-slate-950 font-bold z-10'
                                        : 'bg-sky-500/70 border-sky-300/50 text-slate-950 font-medium hover:bg-sky-400'
                                    }`}
                                  >
                                    {n.durationSteps >= 2 && <span>{harmName}</span>}
                                  </div>
                                );
                              })()}
                          </React.Fragment>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-expanded={false}
                onClick={() => toggleTrackExpand('bass')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleTrackExpand('bass');
                  }
                }}
                className="flex items-stretch group cursor-pointer hover:bg-slate-900/40 transition-colors"
              >
                <div className="w-32 shrink-0 sticky left-0 z-20 bg-[#0E121A] group-hover:bg-[#131823] border-r border-slate-800/80 px-3 flex items-center justify-between text-xs text-slate-400 group-hover:text-emerald-300 transition-colors">
                  <span className="truncate">Bas</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-55 group-hover:opacity-100 shrink-0" />
                </div>
                <div className="flex-1 p-1.5">
                  <div className="relative h-10 bg-[#090B10] border border-slate-800/80 group-hover:border-emerald-500/40 rounded overflow-hidden transition-colors">
                    {renderBarDividers()}
                    {renderPlayhead('z-10')}
                    {activeSection.bassNotes.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-500">
                        Bas odłączony w tej sekcji
                      </div>
                    ) : (
                      activeSection.bassNotes.map((n, idx) => {
                        const leftPct = (n.startStep / totalSteps) * 100;
                        const widthPct = Math.max(0.35, (n.durationSteps / totalSteps) * 100 - 0.08);
                        const span = Math.max(1, bassBounds.maxMidi - bassBounds.minMidi);
                        const normY =
                          1 - Math.max(0.1, Math.min(0.9, (n.midi - bassBounds.minMidi) / span));
                        const isHit =
                          activeStep >= n.startStep && activeStep < n.startStep + n.durationSteps;
                        return (
                          <div
                            key={idx}
                            style={{
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              top: `${normY * 64 + 12}%`,
                            }}
                            title={midiToNoteName(n.midi)}
                            className={`absolute h-2 rounded-xs ${
                              isHit ? 'bg-emerald-300' : 'bg-emerald-500/70'
                            }`}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4. Perkusja */}
          <div>
            {expandedTrack === 'drums' ? (
              <div>
                <div className="flex items-stretch bg-[#111622] border-b border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => toggleTrackExpand('drums')}
                    className="w-32 shrink-0 sticky left-0 z-30 bg-[#111622] hover:bg-slate-800/80 border-r border-slate-800/90 px-3 py-1.5 flex items-center justify-between text-xs font-semibold text-amber-300 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                      <span>Perkusja</span>
                    </span>
                    <X className="w-3 h-3 text-slate-400 shrink-0" />
                  </button>
                  <div className="flex-1 relative h-7 flex items-center justify-between px-3 text-[11px] text-slate-400">
                    <span className="font-mono">Zestaw: {track.drums.name}</span>
                    {inspectedNoteInfo?.track === 'drums' && (
                      <span className="sticky right-3 ml-auto z-20 bg-[#0E121A]/95 border border-amber-500/40 px-2 py-0.5 rounded text-[11px] font-mono text-amber-200">
                        {inspectedNoteInfo.text}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-stretch select-none">
                  <div className="w-32 shrink-0 sticky left-0 z-20 bg-[#101521] border-r border-slate-800/90">
                    {DRUM_LANES.map((lane) => {
                      const isActive =
                        activeStep >= 0 &&
                        activeSection.drumHits.some(
                          (d) => d.startStep === activeStep && d.piece === lane.piece
                        );
                      return (
                        <div
                          key={`drum-lbl-${lane.piece}`}
                          style={{height: `${DRUM_ROW_H}px`}}
                          className={`px-2.5 flex items-center justify-between border-b border-slate-800/60 text-[11px] font-mono transition-colors ${
                            isActive
                              ? 'bg-amber-500/20 text-amber-200 font-semibold'
                              : 'text-slate-300'
                          }`}
                        >
                          <span>{lane.label}</span>
                          <span className={`w-2 h-2 rounded-full ${lane.color}`} />
                        </div>
                      );
                    })}
                  </div>
                  <div
                    style={{height: `${DRUM_LANES.length * DRUM_ROW_H}px`}}
                    className="flex-1 relative bg-[#090B10] overflow-hidden"
                  >
                    {DRUM_LANES.map((lane, lIdx) => (
                      <div
                        key={`drum-lane-${lane.piece}`}
                        style={{height: `${DRUM_ROW_H}px`}}
                        className={`border-b border-slate-800/50 ${
                          lIdx % 2 === 0 ? 'bg-[#0C1018]/70' : 'bg-[#080A10]'
                        }`}
                      />
                    ))}
                    {renderBeatDividers()}
                    {renderBarDividers(true)}
                    {renderPlayhead('z-20')}

                    {activeSection.drumHits.length === 0 ? (
                      <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-500 pointer-events-none">
                        Perkusja odłączona w tej sekcji
                      </div>
                    ) : (
                      activeSection.drumHits.map((d, idx) => {
                        const laneIdx = DRUM_LANES.findIndex((l) => l.piece === d.piece);
                        if (laneIdx === -1) return null;
                        const lane = DRUM_LANES[laneIdx];
                        const isHit = activeStep === d.startStep;
                        const {barNumber, stepInBar} = getBarAndStep(d.startStep, barBounds);
                        const drumInfo = `${lane.label} · takt ${barNumber}, krok ${stepInBar} · vel ${Math.round(d.velocity * 100)}%`;

                        return (
                          <div
                            key={`drum-hit-${idx}`}
                            onMouseEnter={() =>
                              setInspectedNoteInfo({track: 'drums', text: drumInfo})
                            }
                            onClick={() =>
                              setInspectedNoteInfo({track: 'drums', text: drumInfo})
                            }
                            onMouseLeave={() => setInspectedNoteInfo(null)}
                            title={drumInfo}
                            style={{
                              left: `${(d.startStep / totalSteps) * 100}%`,
                              width: `calc(${(1 / totalSteps) * 100}% - 1px)`,
                              top: `${laneIdx * DRUM_ROW_H + 3}px`,
                              height: `${DRUM_ROW_H - 6}px`,
                            }}
                            className={`absolute rounded-[2px] ${lane.color} transition-all ${
                              isHit ? 'brightness-150 ring-1 ring-white z-10' : 'opacity-85 hover:opacity-100'
                            }`}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                aria-expanded={false}
                onClick={() => toggleTrackExpand('drums')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleTrackExpand('drums');
                  }
                }}
                className="flex items-stretch group cursor-pointer hover:bg-slate-900/40 transition-colors"
              >
                <div className="w-32 shrink-0 sticky left-0 z-20 bg-[#0E121A] group-hover:bg-[#131823] border-r border-slate-800/80 px-3 flex items-center justify-between text-xs text-slate-400 group-hover:text-amber-300 transition-colors">
                  <span className="truncate">Perkusja</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-55 group-hover:opacity-100 shrink-0" />
                </div>
                <div className="flex-1 p-1.5">
                  <div className="relative h-14 bg-[#090B10] border border-slate-800/80 group-hover:border-amber-500/40 rounded overflow-hidden transition-colors">
                    {renderBarDividers()}
                    {renderPlayhead('z-10')}
                    {activeSection.drumHits.length === 0 ? (
                      <div className="h-full flex items-center justify-center text-xs text-slate-500">
                        Perkusja odłączona w tej sekcji
                      </div>
                    ) : (
                      activeSection.drumHits.map((d, idx) => {
                        const rowMap: Record<string, number> = {
                          crash: 10,
                          hihatOpen: 22,
                          hihatClosed: 28,
                          tomHigh: 42,
                          tomMid: 52,
                          tomLow: 62,
                          snare: 48,
                          kick: 76,
                        };
                        const colorMap: Record<string, string> = {
                          kick: 'bg-amber-500',
                          snare: 'bg-slate-200',
                          tomLow: 'bg-sky-400',
                          tomMid: 'bg-sky-400',
                          tomHigh: 'bg-sky-400',
                          hihatClosed: 'bg-slate-400/70',
                          hihatOpen: 'bg-slate-300',
                          crash: 'bg-amber-300',
                        };
                        const isHit = activeStep === d.startStep;
                        return (
                          <div
                            key={idx}
                            style={{
                              left: `${(d.startStep / totalSteps) * 100}%`,
                              top: `${rowMap[d.piece] ?? 50}%`,
                              width: `${Math.max(0.35, (0.7 / totalSteps) * 100)}%`,
                            }}
                            className={`absolute h-1.5 rounded-xs ${colorMap[d.piece] ?? 'bg-slate-400'} ${
                              isHit ? 'brightness-150 scale-y-150' : 'opacity-80'
                            }`}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
