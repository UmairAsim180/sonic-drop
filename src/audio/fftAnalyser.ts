/**
 * fftAnalyser.ts — Reusable FFT frequency analysis utilities
 *
 * Pure, stateless functions that operate on Float32Array FFT magnitude data
 * produced by Web Audio API AnalyserNode.getFloatFrequencyData().
 *
 * Design decisions:
 *  - No knowledge of FSK frequencies, binary symbols, or preamble structure.
 *    Those concerns live in receiver.ts. This file is a general-purpose tool.
 *  - All functions are pure: same inputs always produce same outputs.
 *  - decibel values from getFloatFrequencyData() are in dBFS (negative numbers;
 *    0 dBFS is the loudest possible signal, silence ≈ -100 dBFS or -Infinity).
 *  - "Magnitude" in this file always means dBFS value directly from the analyser.
 *
 * Usage:
 *   const binIndex = frequencyToBin(1200, fftSize, sampleRate);
 *   const magnitude = getBinMagnitude(fftData, binIndex);
 *   const dominant  = dominantBin(fftData, [bin0, bin1]);
 */

// ══════════════════════════════════════════════════════════════════════════
// Bin / Frequency Mapping
// ══════════════════════════════════════════════════════════════════════════

/**
 * Convert a target frequency (Hz) to the nearest FFT bin index.
 *
 * The FFT divides the sample rate into `fftSize / 2` evenly spaced bins.
 * Each bin covers `sampleRate / fftSize` Hz.  Bin 0 = DC; bin k = k × (sampleRate / fftSize).
 *
 * @param frequency  Target frequency in Hz (must be > 0 and < sampleRate / 2).
 * @param fftSize    AnalyserNode.fftSize (must be a power of 2, e.g. 2048).
 * @param sampleRate AudioContext.sampleRate (e.g. 48000 or 44100).
 * @returns          Nearest integer bin index in [0, fftSize / 2 - 1].
 *
 * @example
 *   frequencyToBin(1200, 2048, 48000) → 51
 *   frequencyToBin(2200, 2048, 48000) → 94
 */
export function frequencyToBin(
  frequency: number,
  fftSize: number,
  sampleRate: number,
): number {
  if (frequency <= 0 || frequency >= sampleRate / 2) {
    throw new RangeError(
      `frequencyToBin: frequency ${frequency} Hz is out of range ` +
        `(must be > 0 and < ${sampleRate / 2} Hz for sampleRate ${sampleRate}).`,
    );
  }
  const nyquistBins = fftSize / 2;
  const raw = (frequency / sampleRate) * fftSize;
  return Math.min(Math.round(raw), nyquistBins - 1);
}

/**
 * Convert a bin index back to its centre frequency in Hz.
 * Inverse of frequencyToBin (lossy due to rounding).
 *
 * @param binIndex   Integer bin index.
 * @param fftSize    AnalyserNode.fftSize.
 * @param sampleRate AudioContext.sampleRate.
 * @returns          Centre frequency of that bin in Hz.
 */
export function binToFrequency(
  binIndex: number,
  fftSize: number,
  sampleRate: number,
): number {
  return (binIndex * sampleRate) / fftSize;
}

// ══════════════════════════════════════════════════════════════════════════
// Magnitude Accessors
// ══════════════════════════════════════════════════════════════════════════

/**
 * Read the FFT magnitude (dBFS) for a specific bin from an FFT data array.
 *
 * Returns -Infinity for a bin index that is out of bounds rather than throwing,
 * so callers can safely compare magnitudes without range guards.
 *
 * @param fftData  Float32Array from AnalyserNode.getFloatFrequencyData().
 *                 Length is fftSize / 2.
 * @param binIndex Bin index to read.
 * @returns        Magnitude in dBFS, or -Infinity if binIndex is out of range.
 */
export function getBinMagnitude(fftData: Float32Array, binIndex: number): number {
  if (binIndex < 0 || binIndex >= fftData.length) {
    return -Infinity;
  }
  return fftData[binIndex];
}

/**
 * Compute the average magnitude (dBFS) over a range of bins [startBin, endBin].
 * Averaging a small window (±1–2 bins) around a target frequency improves
 * robustness when the FFT bin spacing does not align exactly with the target.
 *
 * @param fftData  Float32Array from getFloatFrequencyData().
 * @param startBin First bin index (inclusive).
 * @param endBin   Last bin index (inclusive).
 * @returns        Average dBFS over the range, or -Infinity if range is empty/invalid.
 */
export function averageBinMagnitude(
  fftData: Float32Array,
  startBin: number,
  endBin: number,
): number {
  const lo = Math.max(0, startBin);
  const hi = Math.min(fftData.length - 1, endBin);
  if (lo > hi) return -Infinity;

  let sum = 0;
  let count = 0;
  for (let i = lo; i <= hi; i++) {
    const v = fftData[i];
    // Skip -Infinity bins (silent or below noise floor) to avoid poisoning the average
    if (Number.isFinite(v)) {
      sum += v;
      count++;
    }
  }
  return count === 0 ? -Infinity : sum / count;
}

// ══════════════════════════════════════════════════════════════════════════
// Peak Detection
// ══════════════════════════════════════════════════════════════════════════

/**
 * Given a list of candidate bin indices, return the index of the bin with the
 * highest magnitude.  If all bins have equal or -Infinity magnitude, returns
 * the first candidate index (arbitrary tiebreak).
 *
 * This is the core comparison used by the FSK symbol decoder: whichever of
 * bin(freq0) or bin(freq1) has higher dBFS wins and determines the decoded bit.
 *
 * @param fftData    Float32Array from getFloatFrequencyData().
 * @param candidates Array of bin indices to compare.
 * @returns          The candidate bin index with the highest magnitude.
 * @throws           RangeError if candidates is empty.
 *
 * @example
 *   const winner = dominantBin(fftData, [bin0, bin1]);
 *   const bit = winner === bin1 ? 1 : 0;
 */
export function dominantBin(fftData: Float32Array, candidates: number[]): number {
  if (candidates.length === 0) {
    throw new RangeError('dominantBin: candidates array must not be empty.');
  }

  let bestBin = candidates[0];
  let bestMag = getBinMagnitude(fftData, candidates[0]);

  for (let i = 1; i < candidates.length; i++) {
    const mag = getBinMagnitude(fftData, candidates[i]);
    if (mag > bestMag) {
      bestMag = mag;
      bestBin = candidates[i];
    }
  }

  return bestBin;
}

/**
 * Measure the signal-to-noise ratio (SNR) margin between the strongest and
 * second-strongest candidate bin, in dB.
 *
 * A high SNR margin (e.g. ≥ 6 dB) indicates a clean, unambiguous signal.
 * A low or negative margin means the two frequencies are nearly equal in energy,
 * which often indicates noise or no transmission.
 *
 * The integration layer can use this to suppress false preamble detections:
 * if the margin is below a threshold, treat the sample as silence rather than
 * committing to a bit decision.
 *
 * @param fftData    Float32Array from getFloatFrequencyData().
 * @param candidates Array of at least 2 bin indices to compare.
 * @returns          Margin in dB (winner − runner-up). Returns 0 for a single candidate.
 */
export function snrMargin(fftData: Float32Array, candidates: number[]): number {
  if (candidates.length <= 1) return 0;

  const magnitudes = candidates
    .map((bin) => getBinMagnitude(fftData, bin))
    .filter(Number.isFinite) as number[];

  if (magnitudes.length < 2) return 0;

  magnitudes.sort((a, b) => b - a); // descending
  return magnitudes[0] - magnitudes[1];
}

// ══════════════════════════════════════════════════════════════════════════
// AnalyserNode Setup Helpers
// ══════════════════════════════════════════════════════════════════════════

/**
 * Configure an AnalyserNode with the given parameters and return a reusable
 * Float32Array buffer sized for one FFT frame.
 *
 * Centralising this ensures the receiver and any future callers create their
 * buffers correctly.
 *
 * @param analyser          A Web Audio API AnalyserNode.
 * @param fftSize           Desired FFT size (power of 2).
 * @param smoothingConstant smoothingTimeConstant [0, 1]; lower = less smoothing.
 * @returns                 A Float32Array of length fftSize / 2, ready to pass
 *                          to analyser.getFloatFrequencyData().
 */
export function configureAnalyser(
  analyser: AnalyserNode,
  fftSize: number,
  smoothingConstant: number,
): Float32Array<ArrayBuffer> {
  analyser.fftSize = fftSize;
  analyser.smoothingTimeConstant = smoothingConstant;
  const buffer = new ArrayBuffer(analyser.frequencyBinCount * Float32Array.BYTES_PER_ELEMENT);
  return new Float32Array(buffer); // frequencyBinCount = fftSize / 2
}
