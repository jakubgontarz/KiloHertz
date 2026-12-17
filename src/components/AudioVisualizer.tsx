import React, {useEffect, useRef, useState} from 'react';
import {GeneratedTrack, SongSection} from '../audio/types';

export type VisualizerMode = 'hybrid' | 'spectrum' | 'radial';

interface AudioVisualizerProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  currentTime: number;
  track: GeneratedTrack | null;
  currentSection: SongSection | null;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  analyser,
  isPlaying,
  currentTime,
  track,
  currentSection,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<VisualizerMode>('hybrid');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : new Uint8Array(512);
    const timeData = analyser ? new Uint8Array(analyser.fftSize) : new Uint8Array(1024);

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(300, Math.floor(rect.width));
      const height = Math.max(180, Math.floor(rect.height));

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background
      ctx.fillStyle = '#0B0E14';
      ctx.fillRect(0, 0, width, height);

      // Subtle precision calibration grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
      ctx.lineWidth = 1;
      const gridCols = 12;
      const gridRows = 4;
      for (let c = 1; c < gridCols; c++) {
        const x = (width / gridCols) * c;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let r = 1; r < gridRows; r++) {
        const y = (height / gridRows) * r;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Beat pulse synced to BPM
      let beatPulse = 0;
      if (track && isPlaying) {
        const beatDur = 60 / track.bpm;
        const beatPhase = (currentTime % beatDur) / beatDur;
        beatPulse = Math.pow(1 - beatPhase, 3);
      }

      if (analyser && isPlaying) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);
      } else {
        freqData.fill(0);
        timeData.fill(128);
      }

      // Compute low-end energy for visual kick reaction
      let bassEnergy = 0;
      for (let i = 0; i < 12; i++) {
        bassEnergy += freqData[i] || 0;
      }
      bassEnergy = bassEnergy / (12 * 255);

      if (mode === 'hybrid' || mode === 'spectrum') {
        const barCount = 72;
        const gap = 3;
        const barWidth = Math.max(2, (width - gap * (barCount - 1) - 32) / barCount);
        const startX = 16;

        for (let i = 0; i < barCount; i++) {
          // Logarithmic bin mapping for musical frequency distribution
          const norm = i / (barCount - 1);
          const binIndex = Math.min(
            freqData.length - 1,
            Math.floor(Math.pow(norm, 1.85) * (freqData.length * 0.68))
          );
          const amp = (freqData[binIndex] || 0) / 255;
          const idleRipple = isPlaying ? 0 : 0.03 + 0.015 * Math.sin(i * 0.35);
          const barHeight = Math.max(3, (amp * 0.85 + idleRipple) * (height - 34));

          const x = startX + i * (barWidth + gap);
          const y = height - 16 - barHeight;

          // Amber-to-slate calibrated phosphor ramp
          const alpha = 0.25 + amp * 0.72;
          ctx.fillStyle =
            amp > 0.62
              ? `rgba(245, 158, 11, ${alpha})`
              : `rgba(148, 163, 184, ${0.18 + amp * 0.45})`;
          ctx.fillRect(x, y, barWidth, barHeight);

          // Crisp peak cap
          if (amp > 0.08) {
            ctx.fillStyle = '#FBBF24';
            ctx.fillRect(x, y - 2, barWidth, 2);
          }
        }

        // Overlay oscilloscope waveform in hybrid mode
        if (mode === 'hybrid') {
          ctx.beginPath();
          const sliceWidth = width / timeData.length;
          for (let i = 0; i < timeData.length; i++) {
            const v = (timeData[i] - 128) / 128;
            const y = height * 0.46 + v * (height * 0.34);
            const x = i * sliceWidth;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = isPlaying
            ? `rgba(251, 191, 36, ${0.72 + beatPulse * 0.28})`
            : 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = isPlaying ? 1.8 : 1.2;
          ctx.stroke();
        }
      } else {
        // Radial Resonator mode
        const cx = width / 2;
        const cy = height / 2;
        const baseRadius = Math.min(width, height) * 0.25 + bassEnergy * 14;
        const points = 96;

        // Subtle outer beat ring
        ctx.beginPath();
        ctx.arc(cx, cy, baseRadius + 28 + beatPulse * 10, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(245, 158, 11, ${0.12 + beatPulse * 0.25})`;
        ctx.lineWidth = 1;
        ctx.stroke();

        // Radial spectrum bars
        for (let i = 0; i < points; i++) {
          const angle = (i / points) * Math.PI * 2 - Math.PI / 2;
          const bin = Math.min(freqData.length - 1, Math.floor((i / points) * (freqData.length * 0.45)));
          const amp = (freqData[bin] || 0) / 255;
          const inner = baseRadius;
          const outer = baseRadius + 4 + amp * (Math.min(width, height) * 0.22);

          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
          ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
          ctx.strokeStyle =
            amp > 0.55 ? 'rgba(245, 158, 11, 0.9)' : `rgba(203, 213, 225, ${0.22 + amp * 0.6})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        // Inner time-domain ring
        ctx.beginPath();
        for (let i = 0; i <= points; i++) {
          const idx = Math.floor(((i % points) / points) * timeData.length);
          const v = (timeData[idx] - 128) / 128;
          const r = baseRadius * 0.72 + v * 22;
          const angle = (i / points) * Math.PI * 2;
          const x = cx + Math.cos(angle) * r;
          const y = cy + Math.sin(angle) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = isPlaying ? '#F59E0B' : 'rgba(148, 163, 184, 0.3)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [analyser, isPlaying, currentTime, track, mode]);

  return (
    <div className="border border-slate-800/90 bg-[#0B0E14] rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-2.5 border-b border-slate-800/80 bg-[#0E121A]">
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="font-medium text-slate-200">Wizualizator sygnału</span>
          {currentSection && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-amber-400">{currentSection.label}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-1 bg-[#090B10] p-1 rounded-md border border-slate-800/80">
          <button
            type="button"
            onClick={() => setMode('hybrid')}
            className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
              mode === 'hybrid'
                ? 'bg-slate-800 text-slate-100 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Spektrum + Fala
          </button>
          <button
            type="button"
            onClick={() => setMode('spectrum')}
            className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
              mode === 'spectrum'
                ? 'bg-slate-800 text-slate-100 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Analizator FFT
          </button>
          <button
            type="button"
            onClick={() => setMode('radial')}
            className={`px-2.5 py-1 text-xs rounded transition-colors whitespace-nowrap shrink-0 ${
              mode === 'radial'
                ? 'bg-slate-800 text-slate-100 font-medium'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Rezonator kołowy
          </button>
        </div>
      </div>
      <div className="relative w-full h-52 sm:h-60">
        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>
    </div>
  );
};
