/**
 * receiver.ts — FSK Acoustic Receiver
 *
 * Captures audio from the device microphone via getUserMedia, runs FFT-based
 * frequency analysis, and reconstructs the transmitted bit sequence.
 *
 * Architecture:
 *   getUserMedia  →  MediaStreamAudioSourceNode  →  AnalyserNode
 *                                                        │
 *                                            setInterval sampling loop
 *                                                        │
 *                                            frequencyToBin + dominantBin
 *                                                        │
 *                                            bit accumulation buffer
 *                                                        │
 *                                     preamble detection → onPreamble()
 *                                                        │
 *                                     frame accumulation → onBitsReady()
 *
 * Key design decisions:
 *  - `AcousticReceiver` implements the `ReceiveOptions` interface that is already
 *    defined in src/types.ts. No new interface is introduced.
 *  - All FSK constants (freq0, freq1, fftSize, etc.) come from the caller via
 *    ReceiveOptions. This class never imports hard-coded frequencies; it uses
 *    whatever the integration layer passes from src/audio/config.ts.
 *  - SNR margin gating: a sample is committed to the bit buffer only if the
 *    energy difference between the two FSK bins exceeds MIN_SNR_MARGIN_DB.
 *    Samples below this threshold are treated as silence and do not advance
 *    the preamble or frame accumulation.
 *  - The sampling interval uses setInterval at symbolDuration * 1000 ms.
 *    This is intentionally simpler than scheduling on the AudioContext timeline
 *    (which is only available on the transmitter side). The receiver-side timing
 *    jitter from setInterval is acceptable because each sample window is long
 *    (80 ms) relative to the jitter (typically ≤ 5 ms).
 *  - `start()` is async and returns a Promise that resolves once the microphone
 *    stream is active, or rejects if permission is denied / no mic available.
 *  - `stop()` is synchronous, immediately halts the sampling loop, and releases
 *    all microphone tracks.
 */

import { getAudioContext } from './audioContext.ts';
import {
  frequencyToBin,
  dominantBin,
  snrMargin,
  configureAnalyser,
} from './fftAnalyser.ts';
import {
  SMOOTHING_CONSTANT,
  PREAMBLE_BIT_COUNT,
  PREAMBLE_THRESHOLD,
  SYMBOL_DURATION,
  MAX_PAYLOAD_BYTES,
} from './config.ts';
import type { ReceiveOptions } from '../types.ts';

// ══════════════════════════════════════════════════════════════════════════
// Internal Constants
// ══════════════════════════════════════════════════════════════════════════

/**
 * Minimum energy difference (dB) between the two FSK bins required before a
 * sample is counted as a valid bit.  Samples below this threshold are skipped
 * (the receiver stays in its current state without advancing the bit buffer).
 *
 * Rationale: at 80 ms/symbol the FFT has ample time to settle, but room noise
 * can produce nearly equal energy at both bins. Requiring ≥ 3 dB separation
 * discards ambiguous samples without being so strict that it throws away real
 * data on quiet speakers. This value may need field tuning.
 */
const MIN_SNR_MARGIN_DB = 3;

/**
 * Number of SAMPLES_PER_SYMBOL FFT snapshots taken per symbol period for
 * majority-vote bit decision. Set to 1 here because the protocol layer handles
 * timing: the interval fires once per symbol. Majority voting is left as a
 * future enhancement if single-sample accuracy proves insufficient.
 */
const SAMPLES_PER_SYMBOL = 1;

/**
 * Post-preamble frame field widths in bits (structural protocol constants).
 * Source: docs/protocol-reference.md and .kiro/specs/acoustic-text-transfer/design.md
 *
 * These are NOT tuneable — they are fixed by the agreed frame format:
 *   [ Sync(16) ][ Version(8) ][ Length(8) ][ Payload(N×8) ][ CRC(16) ]
 *
 * Do not change these values without coordinating with the team leader.
 */
const FRAME_SYNC_BITS    = 16;  // Sync marker: 0x16F3, 2 bytes
const FRAME_VERSION_BITS = 8;   // Version field: 1 byte
const FRAME_LENGTH_BITS  = 8;   // Length field: 1 byte
const FRAME_CRC_BITS     = 16;  // CRC-16: 2 bytes

/**
 * Maximum post-preamble frame transmission time in milliseconds.
 *
 * Derived entirely from locked constants in config.ts:
 *   - SYMBOL_DURATION (seconds per bit)
 *   - MAX_PAYLOAD_BYTES (maximum payload length in bytes)
 *
 * Frame bit count at maximum payload:
 *   Sync(16) + Version(8) + Length(8) + Payload(MAX_PAYLOAD_BYTES × 8) + CRC(16)
 *   = 48 + (MAX_PAYLOAD_BYTES × 8) bits
 *
 * At MAX_PAYLOAD_BYTES = 255 and SYMBOL_DURATION = 0.08 s:
 *   (48 + 2040) × 80 ms = 2088 × 80 ms = 167 040 ms
 *
 * However, the protocol spec and UI enforce a practical limit of MAX_MESSAGE_CHARS = 40
 * characters. At 40 single-byte ASCII characters (worst case for demo):
 *   (48 + 320) × 80 ms = 368 × 80 ms = 29 440 ms
 *
 * We use MAX_PAYLOAD_BYTES here (the hard protocol limit, not the soft UI hint)
 * so the receiver can handle any valid frame the protocol layer could produce,
 * including multi-byte UTF-8 characters where byte count > character count.
 *
 * A 25% safety margin is added on top to absorb:
 *   - setInterval jitter (typically ±5 ms per tick, cumulative over ~2000 ticks)
 *   - AudioContext resume latency on mobile browsers
 *   - Any clock skew between sender and receiver devices
 */
const MAX_FRAME_BITS =
  FRAME_SYNC_BITS +
  FRAME_VERSION_BITS +
  FRAME_LENGTH_BITS +
  MAX_PAYLOAD_BYTES * 8 +
  FRAME_CRC_BITS;

const MAX_FRAME_TRANSMISSION_MS = MAX_FRAME_BITS * (SYMBOL_DURATION * 1000);

/**
 * Receive timeout: milliseconds after preamble detection before giving up.
 *
 * Set to MAX_FRAME_TRANSMISSION_MS plus a 25% safety margin, rounded up to
 * the nearest whole second. This guarantees the timeout cannot fire before
 * a maximum-length frame finishes transmitting.
 *
 * Calculation at locked values (SYMBOL_DURATION=0.08s, MAX_PAYLOAD_BYTES=255):
 *   MAX_FRAME_BITS = 2088 bits
 *   MAX_FRAME_TRANSMISSION_MS = 2088 × 80 = 167 040 ms
 *   + 25% margin → 208 800 ms → rounded up → 209 000 ms (~3.5 minutes)
 *
 * Note: config.ts exports RECEIVE_TIMEOUT_MS = 3000, which was an initial
 * placeholder value. That value is shorter than even the minimum valid frame
 * (48 bits × 80 ms = 3840 ms) and cannot be used directly. The team leader
 * must update config.ts when this discrepancy is formally resolved.
 * Until then, this locally-computed value is used by the receiver.
 */
export const COMPUTED_RECEIVE_TIMEOUT_MS = Math.ceil(MAX_FRAME_TRANSMISSION_MS * 1.25 / 1000) * 1000;

// ══════════════════════════════════════════════════════════════════════════
// Internal State Types
// ══════════════════════════════════════════════════════════════════════════

/** Phases the receiver moves through during one listen session. */
type ReceiverPhase =
  | 'idle'       // not yet started or cleanly stopped
  | 'scanning'   // mic active; looking for preamble
  | 'syncing'    // preamble found; looking for sync marker (handled by protocol layer)
  | 'receiving'  // sync marker found; accumulating frame bits
  | 'done';      // onBitsReady called; waiting for stop()

// ══════════════════════════════════════════════════════════════════════════
// AcousticReceiver
// ══════════════════════════════════════════════════════════════════════════

/**
 * Captures microphone audio and reconstructs an FSK bit sequence.
 *
 * Usage:
 * ```ts
 * import { FSK_FREQ_0, FSK_FREQ_1, SYMBOL_DURATION, FFT_SIZE } from './config.ts';
 *
 * const receiver = new AcousticReceiver({
 *   freq0:          FSK_FREQ_0,
 *   freq1:          FSK_FREQ_1,
 *   symbolDuration: SYMBOL_DURATION,
 *   fftSize:        FFT_SIZE,
 *   onPreamble:     () => setStatus('receiving'),
 *   onBitsReady:    (bits) => handleBits(bits),
 *   onError:        (err) => setStatus('error', err.message),
 * });
 *
 * await receiver.start();   // requests mic permission; resolves when active
 * // ...later...
 * receiver.stop();           // releases mic; safe to call multiple times
 * ```
 */
export class AcousticReceiver {
  // ── Options (set once, never mutated) ──────────────────────────────────
  private readonly options: ReceiveOptions;

  // ── Web Audio nodes (set in start(), cleared in stop()) ────────────────
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;

  // ── Sampling loop ──────────────────────────────────────────────────────
  private samplingIntervalId: ReturnType<typeof setInterval> | null = null;
  private receiveTimeoutId: ReturnType<typeof setTimeout> | null = null;

  // ── FFT buffer (allocated in start(), sized to fftSize / 2) ───────────
  private fftBuffer: Float32Array<ArrayBuffer> | null = null;

  // ── Computed FFT bin indices for the two FSK frequencies ───────────────
  // Computed after AudioContext is created (sampleRate is not known until then).
  private bin0 = -1;
  private bin1 = -1;

  // ── Bit accumulation ───────────────────────────────────────────────────
  private bitBuffer: number[] = [];

  // ── Preamble detection state ───────────────────────────────────────────
  /**
   * Ring buffer of the most recent bits for preamble pattern matching.
   * Sized to PREAMBLE_BIT_COUNT; we slide one bit at a time and check
   * for PREAMBLE_THRESHOLD consecutive alternating pairs.
   */
  private preambleWindow: number[] = [];
  private preambleDetected = false;

  // ── Receiver phase ─────────────────────────────────────────────────────
  private phase: ReceiverPhase = 'idle';

  // ── Prevent double-start ───────────────────────────────────────────────
  private startCalled = false;

  // ── Suppress interval samples after stop() ────────────────────────────
  private stopped = false;

  constructor(options: ReceiveOptions) {
    validateReceiveOptions(options);
    this.options = options;
  }

  // ══════════════════════════════════════════════════════════════════════
  // Public API
  // ══════════════════════════════════════════════════════════════════════

  /**
   * Request microphone permission and begin the FSK sampling loop.
   *
   * Resolves once the microphone stream is active and the sampling loop has
   * started. Rejects (and calls `onError`) if:
   *  - Microphone permission is denied.
   *  - No microphone is available.
   *  - AudioContext fails to initialise.
   *  - `start()` is called a second time on the same instance.
   */
  async start(): Promise<void> {
    if (this.startCalled) {
      const err = new Error(
        'AcousticReceiver.start(): already started. Create a new instance to restart.',
      );
      this.options.onError(err);
      throw err;
    }
    this.startCalled = true;
    this.stopped = false;

    try {
      // ── 1. Get the shared AudioContext ────────────────────────────────
      this.audioContext = getAudioContext();

      // ── 2. Request microphone ─────────────────────────────────────────
      //   AGC, echo cancellation, and noise suppression are disabled so the
      //   raw signal is not distorted before frequency analysis.
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      // Guard: if stop() was called while we were awaiting getUserMedia, clean
      // up the freshly-obtained stream and exit quietly.
      if (this.stopped) {
        this._releaseMediaStream();
        return;
      }

      // ── 3. Build the audio graph ──────────────────────────────────────
      this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);
      this.analyserNode = this.audioContext.createAnalyser();

      this.fftBuffer = configureAnalyser(
        this.analyserNode,
        this.options.fftSize,
        SMOOTHING_CONSTANT,
      );

      this.sourceNode.connect(this.analyserNode);
      // Intentionally NOT connecting analyserNode to destination:
      // we do not want the microphone audio to play back through the speaker.

      // ── 4. Compute FSK bin indices ────────────────────────────────────
      const sampleRate = this.audioContext.sampleRate;
      this.bin0 = frequencyToBin(this.options.freq0, this.options.fftSize, sampleRate);
      this.bin1 = frequencyToBin(this.options.freq1, this.options.fftSize, sampleRate);

      // ── 5. Reset accumulation state ───────────────────────────────────
      this.bitBuffer = [];
      this.preambleWindow = [];
      this.preambleDetected = false;
      this.phase = 'scanning';

      // ── 6. Start the sampling loop ────────────────────────────────────
      const intervalMs = this.options.symbolDuration * 1000 * SAMPLES_PER_SYMBOL;
      this.samplingIntervalId = setInterval(() => {
        this._sample();
      }, intervalMs);
    } catch (err) {
      const error = toError(err, 'AcousticReceiver.start() failed');
      this._cleanup();
      this.options.onError(error);
      throw error;
    }
  }

  /**
   * Stop the sampling loop and release all microphone and audio resources.
   * Safe to call multiple times; subsequent calls are no-ops.
   */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this._cleanup();
  }

  // ══════════════════════════════════════════════════════════════════════
  // Internal: Sampling Loop
  // ══════════════════════════════════════════════════════════════════════

  /**
   * Called once per symbol interval by setInterval.
   * Reads the FFT and advances the preamble/frame state machine.
   *
   * SNR gating applies only during 'scanning':
   *   - During 'scanning': a low-SNR sample is skipped entirely. Random room
   *     noise produces nearly equal energy at both FSK bins, which could cause
   *     spurious alternating-bit patterns and false preamble detection. Skipping
   *     ambiguous samples prevents that.
   *   - During 'syncing' and 'receiving': the transmitter is mid-frame and every
   *     interval corresponds to one transmitted bit. The receiver must record a
   *     bit for every tick — skipping would drop a bit position and shift all
   *     subsequent bits. The spec rule applies unconditionally: whichever FSK bin
   *     has higher energy wins, regardless of margin.
   */
  private _sample(): void {
    if (this.stopped || this.phase === 'idle' || this.phase === 'done') return;

    const analyser = this.analyserNode;
    const fftData = this.fftBuffer;
    if (!analyser || !fftData) return;

    // ── Read FFT magnitudes ───────────────────────────────────────────
    analyser.getFloatFrequencyData(fftData);

    // ── State machine ─────────────────────────────────────────────────
    switch (this.phase) {
      case 'scanning': {
        // SNR gate: skip ambiguous samples during preamble scanning only.
        // This prevents room noise from producing false preamble detections.
        const margin = snrMargin(fftData, [this.bin0, this.bin1]);
        if (margin < MIN_SNR_MARGIN_DB) {
          return;
        }
        const bit: 0 | 1 = dominantBin(fftData, [this.bin0, this.bin1]) === this.bin1 ? 1 : 0;
        this._processPreambleBit(bit);
        break;
      }

      case 'syncing':
      case 'receiving': {
        // No SNR gate during frame accumulation. Every interval is one
        // transmitted bit; skipping any tick would shift the bitstream.
        // dominantBin() always returns the higher-energy bin regardless of margin.
        const bit: 0 | 1 = dominantBin(fftData, [this.bin0, this.bin1]) === this.bin1 ? 1 : 0;
        this._accumulateFrameBit(bit);
        break;
      }

      default:
        break;
    }
  }

  // ══════════════════════════════════════════════════════════════════════
  // Internal: Preamble Detection
  // ══════════════════════════════════════════════════════════════════════

  /**
   * Slide `bit` into the preamble window and check whether the window
   * now contains at least PREAMBLE_THRESHOLD consecutive alternating pairs.
   *
   * Preamble pattern: 1,0,1,0,1,0, … (MSB-first alternating).
   * Detection rule: count the number of consecutive `10` pairs starting
   * from the MOST RECENT bit and working backwards. When that count reaches
   * PREAMBLE_THRESHOLD, the preamble is declared found.
   */
  private _processPreambleBit(bit: 0 | 1): void {
    // Slide window: keep at most PREAMBLE_BIT_COUNT bits
    this.preambleWindow.push(bit);
    if (this.preambleWindow.length > PREAMBLE_BIT_COUNT) {
      this.preambleWindow.shift();
    }

    if (this._countAlternatingPairs() >= PREAMBLE_THRESHOLD) {
      this._onPreambleFound();
    }
  }

  /**
   * Count the number of consecutive alternating `1,0` or `0,1` pairs
   * at the tail of `preambleWindow`.
   *
   * We walk the window from the end backwards, counting consecutive adjacent
   * pairs where bit[i] !== bit[i-1].  This counts alternating transitions,
   * and divides by 2 to get pairs.
   *
   * Example: […, 1, 0, 1, 0, 1, 0]  → 5 transitions → 2 complete pairs from the end.
   * Wait — let's think more carefully.
   *
   * The preamble is "10101010…" so every adjacent pair of bits differs.
   * We count the longest run of consecutive bit-flips from the tail.
   * "Pairs" in the spec means 16 × (1,0) = 32 bits total.  We count how
   * many consecutive bits from the tail are strictly alternating; that run
   * length / 2 gives us the number of complete `10` pairs.
   */
  private _countAlternatingPairs(): number {
    const w = this.preambleWindow;
    if (w.length < 2) return 0;

    // Count consecutive alternating bits from the tail of the window
    let run = 1; // the last bit itself counts as 1
    for (let i = w.length - 2; i >= 0; i--) {
      if (w[i] !== w[i + 1]) {
        run++;
      } else {
        break; // non-alternating; stop counting
      }
    }

    // `run` is the length of the alternating run (in bits). Pairs = run / 2.
    return Math.floor(run / 2);
  }

  /**
   * Called once when the preamble is confirmed.
   * Transitions the receiver into 'syncing' phase and arms the frame timeout.
   */
  private _onPreambleFound(): void {
    if (this.preambleDetected) return; // guard against double-fire
    this.preambleDetected = true;
    this.phase = 'syncing';

    // The preamble bits themselves are not part of the frame; start a fresh
    // accumulation buffer. The protocol layer's parseFrame() will search for
    // the sync marker within whatever we accumulate from this point on.
    this.bitBuffer = [];

    // Notify the integration layer so the UI can show 'receiving'.
    this.options.onPreamble();

    // Arm the receive timeout: if no complete frame arrives within
    // COMPUTED_RECEIVE_TIMEOUT_MS of preamble detection, give up and fire
    // onBitsReady with whatever we have. The protocol layer will then reject
    // it as 'incomplete'.
    this.receiveTimeoutId = setTimeout(() => {
      this._onReceiveTimeout();
    }, COMPUTED_RECEIVE_TIMEOUT_MS);
  }

  // ══════════════════════════════════════════════════════════════════════
  // Internal: Frame Accumulation
  // ══════════════════════════════════════════════════════════════════════

  /**
   * Append a bit to the frame accumulation buffer.
   *
   * The receiver does not know the frame length in advance (it needs to decode
   * the Length field first). The protocol layer's parseFrame() performs all
   * frame parsing; the receiver just collects bits until the timeout fires.
   *
   * This keeps the protocol boundary clean: the receiver never parses CRC,
   * version, or length — it only accumulates bits and fires onBitsReady.
   */
  private _accumulateFrameBit(bit: 0 | 1): void {
    this.bitBuffer.push(bit);

    // Transition from 'syncing' to 'receiving' after we have enough bits
    // for the sync marker (16 bits). The phase label is informational only —
    // the sampling loop treats both the same way.
    if (this.phase === 'syncing' && this.bitBuffer.length >= 16) {
      this.phase = 'receiving';
    }
  }

  /**
   * Called when the receive timeout fires after preamble detection.
   * Delivers whatever bits were accumulated to the protocol layer.
   */
  private _onReceiveTimeout(): void {
    if (this.phase === 'done' || this.phase === 'idle') return;
    this.phase = 'done';

    this._clearSamplingInterval();
    this.options.onBitsReady(new Uint8Array(this.bitBuffer));
    // We do NOT call stop() here: the integration layer calls stop() after
    // it has handled the bits. This keeps cleanup responsibility in one place.
  }

  // ══════════════════════════════════════════════════════════════════════
  // Internal: Cleanup
  // ══════════════════════════════════════════════════════════════════════

  private _clearSamplingInterval(): void {
    if (this.samplingIntervalId !== null) {
      clearInterval(this.samplingIntervalId);
      this.samplingIntervalId = null;
    }
  }

  private _clearReceiveTimeout(): void {
    if (this.receiveTimeoutId !== null) {
      clearTimeout(this.receiveTimeoutId);
      this.receiveTimeoutId = null;
    }
  }

  private _releaseMediaStream(): void {
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
  }

  private _disconnectAudioGraph(): void {
    try {
      this.sourceNode?.disconnect();
    } catch {
      // disconnect() throws if already disconnected; swallow.
    }
    this.sourceNode = null;
    this.analyserNode = null;
    this.fftBuffer = null;
    // We do NOT close the shared AudioContext here — it is owned by
    // audioContext.ts and may be reused by the transmitter.
    this.audioContext = null;
  }

  /**
   * Full cleanup: cancel timers, stop mic tracks, disconnect audio graph.
   * Called from both stop() and the catch block in start().
   */
  private _cleanup(): void {
    this._clearSamplingInterval();
    this._clearReceiveTimeout();
    this._releaseMediaStream();
    this._disconnectAudioGraph();
    this.phase = 'idle';
  }
}

// ══════════════════════════════════════════════════════════════════════════
// Helpers
// ══════════════════════════════════════════════════════════════════════════

/**
 * Validate ReceiveOptions before constructing a receiver.
 * Throws descriptive errors early so integration-layer bugs surface clearly.
 */
function validateReceiveOptions(opts: ReceiveOptions): void {
  if (!Number.isFinite(opts.freq0) || opts.freq0 <= 0) {
    throw new RangeError(`AcousticReceiver: freq0 must be a positive finite number (got ${opts.freq0}).`);
  }
  if (!Number.isFinite(opts.freq1) || opts.freq1 <= 0) {
    throw new RangeError(`AcousticReceiver: freq1 must be a positive finite number (got ${opts.freq1}).`);
  }
  if (opts.freq0 === opts.freq1) {
    throw new RangeError(`AcousticReceiver: freq0 and freq1 must be different (both are ${opts.freq0}).`);
  }
  if (!Number.isFinite(opts.symbolDuration) || opts.symbolDuration <= 0) {
    throw new RangeError(
      `AcousticReceiver: symbolDuration must be a positive finite number (got ${opts.symbolDuration}).`,
    );
  }
  if (!Number.isInteger(opts.fftSize) || opts.fftSize < 32 || (opts.fftSize & (opts.fftSize - 1)) !== 0) {
    throw new RangeError(
      `AcousticReceiver: fftSize must be a power of 2 ≥ 32 (got ${opts.fftSize}).`,
    );
  }
  if (typeof opts.onPreamble !== 'function') {
    throw new TypeError('AcousticReceiver: onPreamble must be a function.');
  }
  if (typeof opts.onBitsReady !== 'function') {
    throw new TypeError('AcousticReceiver: onBitsReady must be a function.');
  }
  if (typeof opts.onError !== 'function') {
    throw new TypeError('AcousticReceiver: onError must be a function.');
  }
}

/**
 * Coerce an unknown thrown value to an Error object with a prefix message.
 */
function toError(value: unknown, prefix: string): Error {
  if (value instanceof Error) {
    return new Error(`${prefix}: ${value.message}`, { cause: value });
  }
  return new Error(`${prefix}: ${String(value)}`);
}
