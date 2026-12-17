import React from 'react';
import {Volume2, VolumeX, Play} from 'lucide-react';
import {GeneratedTrack, SynthEngineMode, SynthPatch, TrackChannelId} from '../audio/types';

interface InstrumentDeckProps {
  track: GeneratedTrack;
  volumes: Record<TrackChannelId, number>;
  muted: Record<TrackChannelId, boolean>;
  soloChannel: TrackChannelId | null;
  onVolumeChange: (ch: TrackChannelId, val: number) => void;
  onToggleMute: (ch: TrackChannelId) => void;
  onToggleSolo: (ch: TrackChannelId) => void;
  onPreview: (ch: TrackChannelId) => void;
}

const WAVE_LABELS: Record<string, string> = {
  sine: 'Sinus',
  triangle: 'Trójkąt',
  sawtooth: 'Piła',
  square: 'Prostokąt',
  organ: 'Organy (Harm.)',
  hollow: 'Pusta (Nieparz.)',
  bright: 'Jasna (Alikw.)',
  nasal: 'Nosowa (Stroik)',
  custom_harmonic: 'Własna (Harm.)',
};

const MODE_LABELS: Record<SynthEngineMode, string> = {
  subtractive: 'Subtraktywna',
  fm_bell: 'FM (Alikwoty)',
  ring_mod: 'Ring-Mod',
  pwm_chorus: 'Unison Chorus',
  pluck_perc: 'Pluck + Szum',
  organ_additive: 'Addytywna',
  acid_lead: 'Acid Rezonans',
  warm_woodwind: 'Dęta / Oddech',
};

function formatSemitoneInterval(semi: number): string {
  if (semi === 0) return 'Unison';
  if (semi === -12) return '-1 oktawa';
  if (semi === 12) return '+1 oktawa';
  if (semi === 7) return '+kwinta';
  if (semi === 19) return '+okt/kwinta';
  return `${semi > 0 ? '+' : ''}${semi} półt.`;
}

function renderSynthMetrics(patch: SynthPatch) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs pt-3 border-t border-slate-800/80">
      <div>
        <dt className="text-slate-500">Synteza / Fale</dt>
        <dd className="font-mono text-slate-200 mt-0.5 truncate" title={`${MODE_LABELS[patch.mode]} · ${WAVE_LABELS[patch.wave]}`}>
          {MODE_LABELS[patch.mode]}
        </dd>
      </div>
      <div>
        <dt className="text-slate-500">Oscylatory</dt>
        <dd className="font-mono text-slate-200 mt-0.5 truncate">
          {WAVE_LABELS[patch.wave]} ({formatSemitoneInterval(patch.subSemitones)})
        </dd>
      </div>
      <div>
        <dt className="text-slate-500">Atak / Wygaszanie</dt>
        <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
          {Math.round(patch.attack * 1000)}ms / {Math.round(patch.release * 1000)}ms
        </dd>
      </div>
      <div>
        <dt className="text-slate-500">Filtr i przestrzeń</dt>
        <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
          {Math.round(patch.filterCutoff)}Hz · {Math.round(patch.reverbMix * 100)}% rev
        </dd>
      </div>
    </dl>
  );
}

export const InstrumentDeck: React.FC<InstrumentDeckProps> = ({
  track,
  volumes,
  muted,
  soloChannel,
  onVolumeChange,
  onToggleMute,
  onToggleSolo,
  onPreview,
}) => {
  const cards: Array<{
    id: TrackChannelId;
    role: string;
    title: string;
    subtitle: string;
    patch?: SynthPatch;
  }> = [
    {
      id: 'drums',
      role: 'Ścieżka 01 · Perkusja',
      title: track.drums.name,
      subtitle: track.drums.character,
    },
    {
      id: 'bass',
      role: 'Ścieżka 02 · Bas',
      title: track.bass.name,
      subtitle: track.bass.archetype,
      patch: track.bass,
    },
    {
      id: 'pad',
      role: 'Ścieżka 03 · Pady i Akordy',
      title: track.pad.name,
      subtitle: track.pad.archetype,
      patch: track.pad,
    },
    {
      id: 'melody',
      role: 'Ścieżka 04 · Melodia',
      title: track.melody.name,
      subtitle: track.melody.archetype,
      patch: track.melody,
    },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {cards.map((card) => {
        const isEffectivelyMuted =
          muted[card.id] || (soloChannel !== null && soloChannel !== card.id);
        const isSolo = soloChannel === card.id;

        return (
          <div
            key={card.id}
            className={`flex flex-col justify-between p-4 rounded-lg border transition-colors ${
              isEffectivelyMuted
                ? 'bg-[#0B0E14]/60 border-slate-800/60 opacity-75'
                : 'bg-[#0E121A] border-slate-800/90'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="truncate">{card.role}</span>
                <button
                  type="button"
                  onClick={() => onPreview(card.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-amber-400 hover:text-amber-300 hover:bg-amber-500/10 transition-colors whitespace-nowrap shrink-0"
                  title="Odsłuchaj próbkę syntezy tego instrumentu"
                >
                  <Play className="w-3 h-3 fill-current" />
                  Odsłuchaj
                </button>
              </div>

              <h3 className="text-base font-semibold text-slate-100 mt-2 truncate">
                {card.title}
              </h3>
              <p className="text-xs text-slate-400 mt-1 line-clamp-2 min-h-[2rem]">
                {card.subtitle}
              </p>

              {card.patch ? (
                <div className="mt-3">{renderSynthMetrics(card.patch)}</div>
              ) : (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs pt-3 mt-3 border-t border-slate-800/80">
                  <div>
                    <dt className="text-slate-500">Stopa (Kick)</dt>
                    <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
                      {Math.round(track.drums.kick.startFreq)}→{Math.round(track.drums.kick.endFreq)} Hz
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Werbel (Snare)</dt>
                    <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
                      Szum {Math.round(track.drums.snare.noiseMix * 100)}%
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Tomy (3× strojone)</dt>
                    <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
                      {Math.round(track.drums.tomLow.endFreq)} / {Math.round(track.drums.tomMid.endFreq)} /{' '}
                      {Math.round(track.drums.tomHigh.endFreq)} Hz
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Talerze FM + Pogłos</dt>
                    <dd className="font-mono text-slate-200 mt-0.5 tabular-nums">
                      {Math.round(track.drums.hihatClosed.noiseFilterFreq / 1000)}kHz ·{' '}
                      {Math.round(track.drums.roomReverb * 100)}%
                    </dd>
                  </div>
                </dl>
              )}
            </div>

            <div className="flex items-center gap-3 mt-4 pt-3 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => onToggleMute(card.id)}
                className={`p-1.5 rounded border text-xs transition-colors shrink-0 ${
                  muted[card.id]
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-400'
                    : 'border-slate-700/80 text-slate-300 hover:bg-slate-800'
                }`}
                aria-label={muted[card.id] ? 'Włącz ścieżkę' : 'Wycisz ścieżkę'}
                title={muted[card.id] ? 'Włącz ścieżkę' : 'Wycisz ścieżkę'}
              >
                {muted[card.id] ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => onToggleSolo(card.id)}
                className={`px-2 py-1 rounded border text-xs font-mono transition-colors shrink-0 ${
                  isSolo
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                    : 'border-slate-700/80 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                }`}
                title="Solo ścieżki"
              >
                S
              </button>

              <input
                type="range"
                min={0}
                max={1.2}
                step={0.02}
                value={volumes[card.id]}
                onChange={(e) => onVolumeChange(card.id, parseFloat(e.target.value))}
                className="studio-slider flex-1 min-w-0"
                aria-label={`Głośność ${card.title}`}
              />
              <span className="font-mono text-xs text-slate-400 w-9 text-right tabular-nums">
                {Math.round(volumes[card.id] * 100)}%
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
