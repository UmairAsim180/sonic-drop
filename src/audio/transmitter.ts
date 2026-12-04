/**
 * transmitter.ts — FSK Audio Transmitter
 *
 * Converts a flat array of bits (0s and 1s) into FSK audio tones played
 * through the device speaker using the Web Audio API.
 *
 * Key design decisions:
 *  - All frequency changes are scheduled on the AudioContext timeline via
 *    `setValueAtTime`, not via setInterval/setTimeout. This gives sample-accurate
 *    timing that is not affected by JavaScript event-loop jitter.
 *  - A GainNode envelope applies a short linear amplitude ramp at each symbol
 *    boundary to avoid audible clicks from hard frequency transitions.
 *  - The returned Promise resolves when the OscillatorNode's `onended` fires,
 *    giving the integration layer a clean async signal that transmission is done.
 */

import {
  DEBUG_AUDIO,
  DEFAULT_TX_VOLUME,
  FSK_FREQ_0,
  FSK_FREQ_1,
  MAX_TX_VOLUME,
  MIN_TX_VOLUME,
  SYMBOL_DURATION,
  SYMBOL_FADE_TIME,
} from './config.ts';
import { ensureAudioContextReady } from './audioContext.ts';
import type { TransmitOptions } from '../types.ts';

// ══════════════════════════════════════════════════════════════════════════
// Active Transmission Guard
// ══════════════════════════════════════════════════════════════════════════

let activeTransmissionCancel: (() => void) | null = null;

/**
 * Stop any currently scheduled or playing transmission immediately.
 * Safe to call when idle.
 */
export function stopTransmission(): void {
  activeTransmissionCancel?.();
}

// ══════════════════════════════════════════════════════════════════════════
// Public API
// ══════════════════════════════════════════════════════════════════════════

/**
 * Play a sequence of bits as FSK tones through the device speaker.
 *
 * @param bits     - Flat Uint8Array of bits (each element must be 0 or 1).
 *                   Produced by the protocol layer's `buildFrame()` function.
 * @param options  - Optional overrides for frequency, duration, and lifecycle callbacks.
 * @returns        Promise that resolves when all audio has finished playing.
 *
 * @example
 * // Transmit a full SONICDROP frame built by the protocol layer:
 * const bits = buildFrame(encodeText('Hello'));
 * await transmitBits(bits, { onStart: () => console.log('TX started') });
 *
 * @example
 * // Quick smoke test — alternating tones:
 * const testBits = new Uint8Array([1, 0, 1, 0, 1, 0, 1, 0]);
 * await transmitBits(testBits);
 */
export async function transmitBits(
  bits: Uint8Array,
  options: TransmitOptions = {},
): Promise<void> {
  if (bits.length === 0) {
    throw new Error('transmitBits: bits array is empty');
  }

  const freq0 = options.freq0 ?? FSK_FREQ_0;
  const freq1 = options.freq1 ?? FSK_FREQ_1;
  const symbolDuration = options.symbolDuration ?? SYMBOL_DURATION;
  const volume = options.volume ?? DEFAULT_TX_VOLUME;
  const { onStart, onEnd } = options;

  if (!Number.isFinite(freq0) || freq0 <= 0) {
    throw new Error(`transmitBits: freq0 must be a finite positive number (got ${freq0})`);
  }
  if (!Number.isFinite(freq1) || freq1 <= 0) {
    throw new Error(`transmitBits: freq1 must be a finite positive number (got ${freq1})`);
  }
  const minSymbolDuration = 2 * SYMBOL_FADE_TIME;
  if (!Number.isFinite(symbolDuration) || symbolDuration < minSymbolDuration) {
    throw new Error(
      `transmitBits: symbolDuration must be finite and at least ${minSymbolDuration}s (got ${symbolDuration})`,
    );
  }
  if (!Number.isFinite(volume) || volume < MIN_TX_VOLUME || volume > MAX_TX_VOLUME) {
    throw new Error(
      `transmitBits: volume must be between ${MIN_TX_VOLUME} and ${MAX_TX_VOLUME} (got ${volume})`,
    );
  }

  // Validate bits
  for (let i = 0; i < bits.length; i++) {
    if (bits[i] !== 0 && bits[i] !== 1) {
      throw new Error(`transmitBits: invalid bit value ${bits[i]} at index ${i}`);
    }
  }

  if (activeTransmissionCancel !== null) {
    throw new Error('transmitBits: a transmission is already in progress');
  }

  if (DEBUG_AUDIO) {
    const estimatedPeakDbfs = 20 * Math.log10(volume);
    const clippingStatus =
      volume >= 1 ? 'possible at full scale' : 'not expected before device output';
    console.info(
      `[SONICDROP TX] bits=${bits.length} | gain=${Math.round(volume * 100)}% (${volume.toFixed(2)} linear) | ` +
        `estimated post-gain peak=${volume.toFixed(3)} (${estimatedPeakDbfs.toFixed(1)} dBFS) | ` +
        `digital clipping=${clippingStatus}; speaker/microphone saturation requires receiver measurements`,
    );
  }

  let cancelledEarly = false;
  activeTransmissionCancel = () => {
    cancelledEarly = true;
  };

  let ctx: AudioContext;
  try {
    ctx = await ensureAudioContextReady();
  } catch (err) {
    activeTransmissionCancel = null;
    throw err;
  }

  if (cancelledEarly) {
    activeTransmissionCancel = null;
    throw new Error('transmitBits: transmission stopped');
  }

  // ── Build the audio graph ─────────────────────────────────────────────
  //
  // OscillatorNode → GainNode → AudioContext.destination
  //
  // The GainNode handles amplitude envelopes at symbol boundaries.
  // The OscillatorNode handles all frequency scheduling.

  const oscillator = ctx.createOscillator();
  const gainNode = ctx.createGain();

  oscillator.type = 'sine';
  oscillator.connect(gainNode);
  gainNode.connect(ctx.destination);

  // ── Schedule all frequency changes and amplitude ramps ───────────────
  //
  // For each symbol at index i, the symbol occupies the time window:
  //   start  = startTime + i * symbolDuration
  //   end    = start + symbolDuration
  //
  // The gain envelope suppresses clicks by briefly fading to 0 at the
  // end of one symbol and back to 1 at the start of the next:
  //
  //   gain = 1  for most of the symbol
  //   gain → 0  over the last SYMBOL_FADE_TIME seconds
  //   gain → 1  over the first SYMBOL_FADE_TIME seconds of the next symbol
  //
  // The frequency is changed at the moment gain hits 0 (inaudible transition).

  const totalDuration = bits.length * symbolDuration;
  const startTime = ctx.currentTime + 0.05; // 50 ms lookahead; ensures scheduling is complete
  // Scale boundary ramp cleanly for shorter symbol durations while preserving click suppression
  const fadeTime = Math.min(SYMBOL_FADE_TIME, symbolDuration * 0.15);

  // Start silent, fade in smoothly for the first symbol
  gainNode.gain.setValueAtTime(0, startTime);
  gainNode.gain.linearRampToValueAtTime(volume, startTime + fadeTime);

  // Set initial frequency before oscillator starts
  oscillator.frequency.setValueAtTime(
    bits[0] === 1 ? freq1 : freq0,
    startTime,
  );

  for (let i = 0; i < bits.length; i++) {
    const symbolStart = startTime + i * symbolDuration;
    const symbolEnd = symbolStart + symbolDuration;
    const freq = bits[i] === 1 ? freq1 : freq0;

    // Ensure this symbol's frequency is set at the start of the symbol
    oscillator.frequency.setValueAtTime(freq, symbolStart);

    if (i < bits.length - 1) {
      const nextFreq = bits[i + 1] === 1 ? freq1 : freq0;
      if (nextFreq !== freq) {
        // Frequency changes at symbolEnd: fade gain to 0, switch frequency at zero-crossing,
        // then ramp back up to target volume to suppress click artefacts.
        const fadeOutStart = symbolEnd - fadeTime;
        const fadeInEnd = symbolEnd + fadeTime;

        gainNode.gain.setValueAtTime(volume, fadeOutStart);
        gainNode.gain.linearRampToValueAtTime(0, symbolEnd);
        oscillator.frequency.setValueAtTime(nextFreq, symbolEnd);
        gainNode.gain.linearRampToValueAtTime(volume, fadeInEnd);
      }
    } else {
      // Last symbol: fade out cleanly to silence
      gainNode.gain.setValueAtTime(volume, symbolEnd - fadeTime);
      gainNode.gain.linearRampToValueAtTime(0, symbolEnd);
    }
  }

  // ── Start and stop the oscillator ────────────────────────────────────

  const stopTime = startTime + totalDuration + 0.02; // 20 ms buffer after last fade-out

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let startTimerId: ReturnType<typeof setTimeout> | undefined;
    let safetyTimerId: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (activeTransmissionCancel === cancelCurrent) {
        activeTransmissionCancel = null;
      }
      if (startTimerId !== undefined) {
        clearTimeout(startTimerId);
        startTimerId = undefined;
      }
      if (safetyTimerId !== undefined) {
        clearTimeout(safetyTimerId);
        safetyTimerId = undefined;
      }
      oscillator.onended = null;
      gainNode.disconnect();
      oscillator.disconnect();
    };

    const cancelCurrent = () => {
      if (settled) return;
      settled = true;
      try {
        oscillator.stop();
      } catch {
        // oscillator may not have started or already stopped
      }
      cleanup();
      reject(new Error('transmitBits: transmission stopped'));
    };

    activeTransmissionCancel = cancelCurrent;

    oscillator.onended = () => {
      if (settled) return;
      settled = true;
      cleanup();
      onEnd?.();
      resolve();
    };

    try {
      oscillator.start(startTime);
      oscillator.stop(stopTime);
    } catch (err) {
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    // Fire onStart just before audio begins (approximate — actual start is scheduled)
    const timeUntilStart = Math.max(0, (startTime - ctx.currentTime) * 1000);
    startTimerId = setTimeout(() => {
      if (!settled) {
        onStart?.();
      }
    }, timeUntilStart);

    // Prevent the promise from hanging forever if onended never fires (e.g. context closed/stalled)
    const maxWaitMs = Math.max(0, (stopTime - ctx.currentTime) * 1000) + 2000;
    safetyTimerId = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('transmitBits: audio playback timed out before ending'));
    }, maxWaitMs);
  });
}

// ══════════════════════════════════════════════════════════════════════════
// Utility: compute expected transmission duration
// ══════════════════════════════════════════════════════════════════════════

/**
 * Calculate the expected audio duration for a bit array without playing it.
 * Useful for displaying a progress estimate in the UI.
 *
 * @param bitCount       - Number of bits in the frame
 * @param symbolDuration - Seconds per symbol (defaults to config value)
 * @returns Duration in seconds
 */
export function getTransmitDuration(
  bitCount: number,
  symbolDuration: number = SYMBOL_DURATION,
): number {
  return bitCount * symbolDuration;
}
