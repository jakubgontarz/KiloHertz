import React from 'react';
import {midiToNoteName} from '../audio/theoryEngine';
import {GeneratedTrack, SongSection} from '../audio/types';

interface ScoreTimelineProps {
  track: GeneratedTrack;
  activeSection: SongSection;
  currentTime: number;
  onSelectSection: (sec: SongSection) => void;
}

export const ScoreTimeline: React.FC<ScoreTimelineProps> = ({
  track,
  activeSection,
  currentTime,
  onSelectSection,
}) => {
  const stepSec = track.stepDurationSec;
  const elapsedInSection = currentTime - activeSection.startTime;
  const isPlayingHere = elapsedInSection >= 0 && elapsedInSection <= activeSection.duration;
  const activeStep = isPlayingHere ? Math.floor(elapsedInSection / stepSec) : -1;

  // Render first 4 bars of active section (or up to 64 steps) for crisp readability
  const previewBars = Math.min(4, activeSection.bars);
  const previewSteps = activeSection.barLengthsSteps
    .slice(0, previewBars)
    .reduce((a, b) => a + b, 0);

  const melodyNotes = activeSection.melodyNotes.filter((n) => n.startStep < previewSteps);
  const bassNotes = activeSection.bassNotes.filter((n) => n.startStep < previewSteps);
  const drumHits = activeSection.drumHits.filter((d) => d.startStep < previewSteps);
  const chords = activeSection.chords.filter((c) => c.startStep < previewSteps);

  const minMelodyMidi = 58;
  const maxMelodyMidi = 86;

  return (
    <div className="border border-slate-800/90 bg-[#0E121A] rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 border-b border-slate-800/80">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Partytura harmoniczna i rytmiczna · {activeSection.label}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {activeSection.bars} taktów · pierwsze {previewBars} takty w podglądzie kroków (1/16)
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
              className={`px-2.5 py-1 text-xs rounded border transition-colors whitespace-nowrap shrink-0 ${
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

      <div className="p-4 space-y-4 overflow-x-auto">
        <div className="min-w-[680px] space-y-3">
          {/* Chord / Pad track */}
          <div className="flex items-center gap-3">
            <div className="w-24 shrink-0 text-xs text-slate-400">Akordy / Pady</div>
            <div className="relative flex-1 h-12 bg-[#090B10] border border-slate-800/80 rounded overflow-hidden">
              {/* Bar dividers */}
              {(() => {
                let acc = 0;
                return activeSection.barLengthsSteps.slice(0, previewBars - 1).map((len, idx) => {
                  acc += len;
                  return (
                    <div
                      key={`bar-${idx}`}
                      style={{left: `${(acc / previewSteps) * 100}%`}}
                      className="absolute top-0 bottom-0 w-px bg-slate-800/90 z-0"
                    />
                  );
                });
              })()}

              {activeStep >= 0 && activeStep < previewSteps && (
                <div
                  style={{left: `${(activeStep / previewSteps) * 100}%`}}
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-20"
                />
              )}
              {chords.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Pady odłączone w tej sekcji (wariacja aranżacyjna)
                </div>
              ) : (
                chords.map((chord, idx) => {
                  const visibleDur = Math.min(chord.durationSteps, previewSteps - chord.startStep);
                  const leftPct = (chord.startStep / previewSteps) * 100;
                  const widthPct = Math.max(1.2, (visibleDur / previewSteps) * 100 - 0.25);
                  const isActive =
                    activeStep >= chord.startStep &&
                    activeStep < chord.startStep + chord.durationSteps;
                  const prev = idx > 0 ? chords[idx - 1] : null;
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

          {/* Melody piano-roll */}
          <div className="flex items-center gap-3">
            <div className="w-24 shrink-0 text-xs text-slate-400">Melodia</div>
            <div className="relative flex-1 h-24 bg-[#090B10] border border-slate-800/80 rounded overflow-hidden">
              {/* Bar dividers */}
              {(() => {
                let acc = 0;
                return activeSection.barLengthsSteps.slice(0, previewBars - 1).map((len, idx) => {
                  acc += len;
                  return (
                    <div
                      key={idx}
                      style={{left: `${(acc / previewSteps) * 100}%`}}
                      className="absolute top-0 bottom-0 w-px bg-slate-800"
                    />
                  );
                });
              })()}

              {/* Playhead */}
              {activeStep >= 0 && activeStep < previewSteps && (
                <div
                  style={{left: `${(activeStep / previewSteps) * 100}%`}}
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10"
                />
              )}

              {melodyNotes.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Melodia wyciszona w tej sekcji (wariacja aranżacyjna)
                </div>
              ) : (
                melodyNotes.map((n, idx) => {
                  const leftPct = (n.startStep / previewSteps) * 100;
                  const widthPct = Math.max(1.1, (n.durationSteps / previewSteps) * 100 - 0.3);
                  const normY =
                    1 -
                    Math.max(
                      0.05,
                      Math.min(0.95, (n.midi - minMelodyMidi) / (maxMelodyMidi - minMelodyMidi))
                    );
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
                        title={`${midiToNoteName(n.midi)}`}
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
                                    (n.harmonyMidi - minMelodyMidi) /
                                      (maxMelodyMidi - minMelodyMidi)
                                  )
                                )) *
                                82 +
                              4
                            }%`,
                          }}
                          className="absolute h-1.5 rounded-xs bg-sky-400/60"
                        />
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>

          {/* Bass track */}
          <div className="flex items-center gap-3">
            <div className="w-24 shrink-0 text-xs text-slate-400">Bas</div>
            <div className="relative flex-1 h-10 bg-[#090B10] border border-slate-800/80 rounded overflow-hidden">
              {activeStep >= 0 && activeStep < previewSteps && (
                <div
                  style={{left: `${(activeStep / previewSteps) * 100}%`}}
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10"
                />
              )}
              {bassNotes.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Bas odłączony w tej sekcji
                </div>
              ) : (
                bassNotes.map((n, idx) => {
                  const leftPct = (n.startStep / previewSteps) * 100;
                  const widthPct = Math.max(1.2, (n.durationSteps / previewSteps) * 100 - 0.3);
                  const normY = 1 - Math.max(0.1, Math.min(0.9, (n.midi - 34) / 26));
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
                      className={`absolute h-2 rounded-xs ${
                        isHit ? 'bg-emerald-300' : 'bg-emerald-500/70'
                      }`}
                    />
                  );
                })
              )}
            </div>
          </div>

          {/* Drum step grid */}
          <div className="flex items-center gap-3">
            <div className="w-24 shrink-0 text-xs text-slate-400">Perkusja</div>
            <div className="relative flex-1 h-14 bg-[#090B10] border border-slate-800/80 rounded overflow-hidden">
              {activeStep >= 0 && activeStep < previewSteps && (
                <div
                  style={{left: `${(activeStep / previewSteps) * 100}%`}}
                  className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10"
                />
              )}
              {drumHits.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  Perkusja odłączona w tej sekcji
                </div>
              ) : (
                drumHits.map((d, idx) => {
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
                        left: `${(d.startStep / previewSteps) * 100}%`,
                        top: `${rowMap[d.piece] ?? 50}%`,
                        width: '1.1%',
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
      </div>
    </div>
  );
};
