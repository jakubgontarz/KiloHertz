import {Mp3Encoder} from '@breezystack/lamejs';
import {stepToTimeSec} from './synthEngine';
import {GeneratedTrack} from './types';

/**
 * Computes an accurate visual energy waveform directly from the musical score
 * in <1ms (zero audio pre-rendering wait).
 */
export function computeScoreEnergyPeaks(track: GeneratedTrack, numBars = 160): number[] {
  const peaks = new Array<number>(numBars).fill(0.06);
  const totalSec = Math.max(1, track.totalDuration);
  const stepSec = track.stepDurationSec;
  const swing = track.swingAmount ?? 0;

  const addEnergy = (timeSec: number, amount: number) => {
    const idx = Math.floor((timeSec / totalSec) * numBars);
    if (idx >= 0 && idx < numBars) {
      peaks[idx] = Math.min(1, peaks[idx] + amount);
    }
  };

  for (const sec of track.sections) {
    for (const hit of sec.drumHits) {
      const t = sec.startTime + stepToTimeSec(hit.startStep, stepSec, swing);
      const weight =
        hit.piece === 'kick'
          ? 0.42
          : hit.piece === 'snare'
            ? 0.32
            : hit.piece === 'crash'
              ? 0.35
              : 0.12;
      addEnergy(t, weight * hit.velocity);
    }
    for (const note of sec.bassNotes) {
      const t = sec.startTime + stepToTimeSec(note.startStep, stepSec, swing);
      addEnergy(t, 0.24 * note.velocity);
    }
    for (const chord of sec.chords) {
      const startIdx = Math.floor(
        ((sec.startTime + stepToTimeSec(chord.startStep, stepSec, swing)) / totalSec) * numBars
      );
      const endIdx = Math.floor(
        ((sec.startTime + stepToTimeSec(chord.startStep + chord.durationSteps, stepSec, swing)) /
          totalSec) *
          numBars
      );
      for (let i = Math.max(0, startIdx); i <= Math.min(numBars - 1, endIdx); i++) {
        peaks[i] = Math.min(1, peaks[i] + 0.14);
      }
    }
    for (const note of sec.melodyNotes) {
      const t = sec.startTime + stepToTimeSec(note.startStep, stepSec, swing);
      addEnergy(t, 0.25 * note.velocity);
    }
    for (const riser of sec.risers ?? []) {
      const startIdx = Math.floor(
        ((sec.startTime + stepToTimeSec(riser.startStep, stepSec, swing)) / totalSec) * numBars
      );
      const endIdx = Math.floor(
        ((sec.startTime + stepToTimeSec(riser.startStep + riser.durationSteps, stepSec, swing)) /
          totalSec) *
          numBars
      );
      const span = Math.max(1, endIdx - startIdx);
      for (let i = Math.max(0, startIdx); i <= Math.min(numBars - 1, endIdx); i++) {
        const progress = (i - startIdx) / span;
        peaks[i] = Math.min(1, peaks[i] + 0.16 * progress);
      }
    }
  }

  // Smooth visual decay taper across the ending tail (musicDuration -> totalDuration)
  const musicEndIdx = Math.floor((track.musicDuration / totalSec) * numBars);
  const startPeak = musicEndIdx > 0 ? Math.max(0.28, peaks[musicEndIdx - 1] * 0.8) : 0.3;
  for (let i = musicEndIdx; i < numBars; i++) {
    const progressInTail = (i - musicEndIdx) / Math.max(1, numBars - musicEndIdx);
    peaks[i] = Math.max(0.04, startPeak * Math.pow(1 - progressInTail, 2.2));
  }

  return peaks.map((p) => Math.max(0.04, Math.min(1, p)));
}

export async function encodeAudioBufferToMp3Blob(
  buffer: AudioBuffer,
  onProgress?: (pct: number) => void
): Promise<Blob> {
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const chL = buffer.getChannelData(0);
  const chR = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : chL;

  const left = new Int16Array(length);
  const right = new Int16Array(length);

  for (let i = 0; i < length; i++) {
    const limL = Math.tanh(chL[i] * 0.94);
    const limR = Math.tanh(chR[i] * 0.94);
    left[i] = limL < 0 ? limL * 32768 : limL * 32767;
    right[i] = limR < 0 ? limR * 32768 : limR * 32767;
  }

  const encoder = new Mp3Encoder(2, sampleRate, 192);
  const mp3Chunks: BlobPart[] = [];
  const blockSize = 1152;
  const totalBlocks = Math.ceil(length / blockSize);

  for (let i = 0, blockIdx = 0; i < length; i += blockSize, blockIdx++) {
    const leftChunk = left.subarray(i, i + blockSize);
    const rightChunk = right.subarray(i, i + blockSize);
    const encoded = encoder.encodeBuffer(leftChunk, rightChunk);
    if (encoded.length > 0) {
      mp3Chunks.push(new Uint8Array(encoded));
    }

    if (blockIdx % 70 === 0) {
      onProgress?.(Math.min(98, Math.round((blockIdx / totalBlocks) * 100)));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const flushed = encoder.flush();
  if (flushed.length > 0) {
    mp3Chunks.push(new Uint8Array(flushed));
  }
  onProgress?.(100);

  return new Blob(mp3Chunks, {type: 'audio/mp3'});
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
