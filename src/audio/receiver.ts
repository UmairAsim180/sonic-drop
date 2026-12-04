/**
 * receiver.ts — FSK Acoustic Receiver
 *
 * Captures audio from the device microphone via getUserMedia, runs FFT-based
 * frequency analysis, and reconstructs the transmitted bit sequence.
 *
 * Architecture:
 *   getUserMedia  →  MediaStreamAudioSourceNode  →  AnalyserNode
 *                                                        │
 *                                            clock-anchored FFT sampling loop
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
 *  - FFT samples are scheduled against an absolute monotonic-clock timeline at
 *    symbolDuration / SAMPLES_PER_SYMBOL intervals to avoid cumulative timer drift.
 *    The configured samples per symbol are combined by majority vote.
 *  - Sync detection slides across received bits after the preamble, allowing
 *    the receiver to recover the frame boundary if acquisition ends a bit early.
 *  - `start()` is async and returns a Promise that resolves once the microphone
 *    stream is active, or rejects if permission is denied / no mic available.
 *  - `stop()` is synchronous, immediately halts the sampling loop, and releases
 *    all microphone tracks.
 */

import { ensureAudioContextReady } from './audioContext.ts';
import {
  frequencyToBin,
  dominantBin,
  snrMargin,
  configureAnalyser,
} from './fftAnalyser.ts';
import {
  DEBUG_AUDIO,
  SMOOTHING_CONSTANT,
  PREAMBLE_BIT_COUNT,
  PREAMBLE_THRESHOLD,
  MAX_PAYLOAD_BYTES,
  RECEIVE_TIMEOUT_MS,
  SAMPLES_PER_SYMBOL,
  SYNC_MARKER,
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
 * Rationale: even with a shorter FFT window, room noise
 * can produce nearly equal energy at both bins. Requiring ≥ 3 dB separation
 * discards ambiguous samples without being so strict that it throws away real
 * data on quiet speakers. This value may need field tuning.
 */
const MIN_SNR_MARGIN_DB = 3;

/**
 * Fixed field widths in the existing frame format:
 * [ Sync(16) ][ Version(8) ][ Length(8) ][ Payload(N×8) ][ CRC(16) ]
 */
const FRAME_SYNC_BITS    = 16;  // Sync marker: 0x16F3, 2 bytes
const FRAME_VERSION_BITS = 8;   // Version field: 1 byte
const FRAME_LENGTH_BITS  = 8;   // Length field: 1 byte
const FRAME_CRC_BITS     = 16;  // CRC-16: 2 bytes
const FRAME_HEADER_BITS =
  FRAME_SYNC_BITS + FRAME_VERSION_BITS + FRAME_LENGTH_BITS;
const FRAME_FIXED_BITS = FRAME_HEADER_BITS + FRAME_CRC_BITS;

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
  private samplingTimerId: ReturnType<typeof setTimeout> | null = null;
  private receiveTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private sampleIntervalMs = 0;
  private nextSampleAt: number | null = null;
  private samplesInSymbol = 0;
  private sampleVotes: (0 | 1)[] = [];
  private sampleMargins: number[] = [];
  private sampleInputPeaks: number[] = [];
  private sampleClippedRuns: number[] = [];
  private debugBitCount = 0;
  private debugBitChunk: string[] = [];
  private debugMarginTotal = 0;
  private debugZeroCount = 0;
  private debugOneCount = 0;
  private debugInputPeak = 0;
  private debugClippedRun = 0;
  private expectedFrameBitCount: number | null = null;
  private syncMarkerValid = false;

  // ── FFT buffer (allocated in start(), sized to fftSize / 2) ───────────
  private fftBuffer: Float32Array<ArrayBuffer> | null = null;
  private timeDomainBuffer: Float32Array<ArrayBuffer> | null = null;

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
      this.audioContext = await ensureAudioContextReady();
      if (this.stopped) return;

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
      this.timeDomainBuffer = new Float32Array(this.options.fftSize);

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
      this.sampleVotes = [];
      this.sampleMargins = [];
      this.sampleInputPeaks = [];
      this.sampleClippedRuns = [];
      this.samplesInSymbol = 0;
      this.debugBitCount = 0;
      this.debugBitChunk = [];
      this.debugMarginTotal = 0;
      this.debugZeroCount = 0;
      this.debugOneCount = 0;
      this.debugInputPeak = 0;
      this.debugClippedRun = 0;
      this.expectedFrameBitCount = null;
      this.syncMarkerValid = false;
      this.phase = 'scanning';

      // ── 6. Start the sampling loop ────────────────────────────────────
      this.sampleIntervalMs =
        (this.options.symbolDuration * 1000) / SAMPLES_PER_SYMBOL;
      this.nextSampleAt = performance.now() + this.sampleIntervalMs;

      if (DEBUG_AUDIO) {
        console.info(
          `[SONICDROP RX] Mic active | sampleRate=${sampleRate} Hz | fftSize=${this.options.fftSize} | ` +
            `fft=${this.analyserNode.fftSize}/${this.fftBuffer.length} bins | ` +
            `bins=[${this.bin0} (${this.options.freq0}Hz), ${this.bin1} (${this.options.freq1}Hz)] | ` +
            `symbol=${Math.round(this.options.symbolDuration * 1000)}ms (${SAMPLES_PER_SYMBOL}x${this.sampleIntervalMs.toFixed(1)}ms) | ` +
            `mic=${this._getMicrophoneSummary()}`,
        );
      }

      this._scheduleNextSample();
    } catch (err) {
      const error = toError(err, 'AcousticReceiver.start() failed');
      this._cleanup();
      if (DEBUG_AUDIO) {
        console.error(`[SONICDROP RX] Microphone start failed: ${error.message}`);
      }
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
   * Reads one FFT snapshot. The configured snapshots are combined into one bit.
   *
   * SNR gating applies only during 'scanning':
   *   - During 'scanning': a low-SNR sample is skipped entirely. Random room
   *     noise produces nearly equal energy at both FSK bins, which could cause
   *     spurious alternating-bit patterns and false preamble detection. Skipping
   *     ambiguous samples prevents that.
   *   - During 'syncing' and 'receiving': all snapshots count toward the symbol
   *     decision, even at low SNR, so an ambiguous read cannot shift later bit
   *     positions. The majority winner is used regardless of SNR margin.
   */
  private _sample(): void {
    if (this.stopped || this.phase === 'idle' || this.phase === 'done') return;

    const analyser = this.analyserNode;
    const fftData = this.fftBuffer;
    if (!analyser || !fftData) return;

    // ── Read FFT magnitudes ───────────────────────────────────────────
    analyser.getFloatFrequencyData(fftData);
    if (DEBUG_AUDIO && this.timeDomainBuffer) {
      analyser.getFloatTimeDomainData(this.timeDomainBuffer);
      let peak = 0;
      let currentNearFullScaleRun = 0;
      let maxNearFullScaleRun = 0;
      for (const sample of this.timeDomainBuffer) {
        const absoluteSample = Math.abs(sample);
        peak = Math.max(peak, absoluteSample);
        if (absoluteSample >= 0.999) {
          currentNearFullScaleRun++;
          maxNearFullScaleRun = Math.max(
            maxNearFullScaleRun,
            currentNearFullScaleRun,
          );
        } else {
          currentNearFullScaleRun = 0;
        }
      }
      this.sampleInputPeaks.push(peak);
      this.sampleClippedRuns.push(maxNearFullScaleRun);
    }

    const margin = snrMargin(fftData, [this.bin0, this.bin1]);
    this.sampleMargins.push(margin);
    if (this.phase === 'scanning' && margin >= MIN_SNR_MARGIN_DB) {
      this.sampleVotes.push(
        dominantBin(fftData, [this.bin0, this.bin1]) === this.bin1 ? 1 : 0,
      );
    } else if (this.phase !== 'scanning') {
      this.sampleVotes.push(
        dominantBin(fftData, [this.bin0, this.bin1]) === this.bin1 ? 1 : 0,
      );
    }

    this.samplesInSymbol++;
    if (this.samplesInSymbol < SAMPLES_PER_SYMBOL) return;

    const votes = this.sampleVotes;
    this._commitSampleGroup(votes);
  }

  private _commitSampleGroup(votes: (0 | 1)[]): void {
    const margins = this.sampleMargins;
    const inputPeak = this.sampleInputPeaks.reduce(
      (peak, samplePeak) => Math.max(peak, samplePeak),
      0,
    );
    const clippedRun = this.sampleClippedRuns.reduce(
      (longestRun, sampleRun) => Math.max(longestRun, sampleRun),
      0,
    );
    this.sampleVotes = [];
    this.sampleMargins = [];
    this.sampleInputPeaks = [];
    this.sampleClippedRuns = [];
    this.samplesInSymbol = 0;
    if (votes.length === 0) return;

    const ones = votes.filter((bit) => bit === 1).length;
    const bit: 0 | 1 = ones > votes.length / 2 ? 1 : 0;
    const averageMargin =
      margins.reduce((total, sampleMargin) => total + sampleMargin, 0) /
      Math.max(1, margins.length);
    this._recordDebugBit(bit, averageMargin, inputPeak, clippedRun);

    // ── State machine ─────────────────────────────────────────────────
    switch (this.phase) {
      case 'scanning': {
        this._processPreambleBit(bit);
        break;
      }

      case 'syncing':
      case 'receiving': {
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

    // The preamble bits themselves are not part of the frame.
    this.bitBuffer = [];
    this.expectedFrameBitCount = null;
    this.syncMarkerValid = false;

    // Notify the integration layer so the UI can show 'receiving'.
    if (DEBUG_AUDIO) {
      console.info('[SONICDROP RX] Preamble detected');
    }
    this.options.onPreamble();

    // Allow time to receive the fixed header, then use its length field to set
    // a timeout for just this frame rather than the maximum possible payload.
    this._armReceiveTimeout(
      FRAME_HEADER_BITS * this.options.symbolDuration * 1000 + RECEIVE_TIMEOUT_MS,
    );
  }

  // ══════════════════════════════════════════════════════════════════════
  // Internal: Frame Accumulation
  // ══════════════════════════════════════════════════════════════════════

  /**
   * Append a bit to the frame accumulation buffer.
   *
   * Read the existing Length field once available and deliver the exact frame
   * as soon as its payload and CRC bits have arrived.
   */
  private _accumulateFrameBit(bit: 0 | 1): void {
    this.bitBuffer.push(bit);

    if (this.phase === 'syncing' && !this.syncMarkerValid) {
      if (this.bitBuffer.length >= FRAME_SYNC_BITS) {
        let syncMarker = 0;
        const syncStart = this.bitBuffer.length - FRAME_SYNC_BITS;
        for (let i = syncStart; i < this.bitBuffer.length; i++) {
          syncMarker = (syncMarker << 1) | this.bitBuffer[i];
        }

        if (syncMarker === SYNC_MARKER) {
          this.syncMarkerValid = true;
          this.bitBuffer = this.bitBuffer.slice(syncStart);
          if (DEBUG_AUDIO) {
            console.info(
              `[SONICDROP RX] Sync marker detected at bit offset ${syncStart}`,
            );
          }
        } else {
          this.bitBuffer.shift();
        }
      }

      if (!this.syncMarkerValid) return;
    }

    if (this.phase === 'syncing' && this.bitBuffer.length >= FRAME_HEADER_BITS) {
      this.phase = 'receiving';
      let version = 0;
      for (let i = 0; i < FRAME_VERSION_BITS; i++) {
        version = (version << 1) | this.bitBuffer[FRAME_SYNC_BITS + i];
      }
      const lengthOffset = FRAME_SYNC_BITS + FRAME_VERSION_BITS;
      let payloadLength = 0;
      for (let i = 0; i < FRAME_LENGTH_BITS; i++) {
        payloadLength = (payloadLength << 1) | this.bitBuffer[lengthOffset + i];
      }

      const boundedPayloadLength = Math.min(payloadLength, MAX_PAYLOAD_BYTES);
      this.expectedFrameBitCount = FRAME_FIXED_BITS + boundedPayloadLength * 8;

      if (DEBUG_AUDIO) {
        console.info(
          `[SONICDROP RX] Sync=0x${SYNC_MARKER.toString(16).toUpperCase()} | ` +
            `Version=0x${version.toString(16).padStart(2, '0')} | Length=${payloadLength}B | ` +
            `Expected=${this.expectedFrameBitCount} bits`,
        );
      }

      const remainingBits = this.expectedFrameBitCount - this.bitBuffer.length;
      this._armReceiveTimeout(
        remainingBits * this.options.symbolDuration * 1000 * 1.25 +
          RECEIVE_TIMEOUT_MS,
      );
    }

    if (
      this.expectedFrameBitCount !== null &&
      this.bitBuffer.length >= this.expectedFrameBitCount
    ) {
      this.phase = 'done';
      this._clearSamplingInterval();
      this._clearReceiveTimeout();
      if (DEBUG_AUDIO) {
        console.info(
          `[SONICDROP RX] Frame collected: ${this.bitBuffer.length}/${this.expectedFrameBitCount} bits | ` +
            `payload=${Math.max(0, this.bitBuffer.length - FRAME_HEADER_BITS - FRAME_CRC_BITS)} bits`,
        );
      }
      this.options.onBitsReady(
        new Uint8Array(this.bitBuffer.slice(0, this.expectedFrameBitCount)),
      );
    }
  }

  private _armReceiveTimeout(timeoutMs: number): void {
    this._clearReceiveTimeout();
    this.receiveTimeoutId = setTimeout(() => {
      this._onReceiveTimeout();
    }, timeoutMs);
  }

  /**
   * Called when the receive timeout fires after preamble detection.
   * Delivers whatever bits were accumulated to the protocol layer.
   */
  private _onReceiveTimeout(): void {
    if (this.phase === 'done' || this.phase === 'idle') return;
    this.phase = 'done';

    if (DEBUG_AUDIO) {
      console.warn(
        `[SONICDROP RX] Receive timeout | syncFound=${this.syncMarkerValid} | collectedBits=${this.bitBuffer.length}`,
      );
    }

    this._clearSamplingInterval();
    this.options.onBitsReady(new Uint8Array(this.bitBuffer));
    // We do NOT call stop() here: the integration layer calls stop() after
    // it has handled the bits. This keeps cleanup responsibility in one place.
  }

  private _failForSamplingGap(missedIntervals: number): void {
    const failedPhase = this.phase;
    this.phase = 'done';
    this._clearSamplingInterval();
    this._clearReceiveTimeout();

    if (DEBUG_AUDIO) {
      console.warn(
        `[SONICDROP RX] Frame abandoned: skipped ${missedIntervals} FFT slots across a symbol boundary ` +
          `(phase=${failedPhase}, collectedBits=${this.bitBuffer.length})`,
      );
    }

    this.options.onBitsReady(new Uint8Array(this.bitBuffer));
  }

  // ══════════════════════════════════════════════════════════════════════
  // Internal: Cleanup
  // ══════════════════════════════════════════════════════════════════════

  private _clearSamplingInterval(): void {
    if (this.samplingTimerId !== null) {
      clearTimeout(this.samplingTimerId);
      this.samplingTimerId = null;
    }
    this.nextSampleAt = null;
    this.sampleVotes = [];
    this.sampleMargins = [];
    this.sampleInputPeaks = [];
    this.sampleClippedRuns = [];
    this.samplesInSymbol = 0;
  }

  private _recordDebugBit(
    bit: 0 | 1,
    margin: number,
    inputPeak: number,
    clippedRun: number,
  ): void {
    if (!DEBUG_AUDIO) return;

    this.debugBitCount++;
    this.debugBitChunk.push(String(bit));
    this.debugMarginTotal += margin;
    this.debugZeroCount += bit === 0 ? 1 : 0;
    this.debugOneCount += bit === 1 ? 1 : 0;
    this.debugInputPeak = Math.max(this.debugInputPeak, inputPeak);
    this.debugClippedRun = Math.max(this.debugClippedRun, clippedRun);
    if (this.debugBitCount % 16 !== 0) return;

    const averageMargin = this.debugMarginTotal / this.debugBitChunk.length;
    const inputPeakDbfs =
      this.debugInputPeak > 0
        ? 20 * Math.log10(this.debugInputPeak)
        : Number.NEGATIVE_INFINITY;
    const saturationStatus =
      this.debugClippedRun >= 3
        ? 'possible flat-top clipping'
        : this.debugInputPeak >= 0.98
          ? 'near full-scale; clipping unconfirmed'
          : 'not indicated';
    console.info(
      `[SONICDROP RX] Audio bits ${this.debugBitCount - 15}-${this.debugBitCount}: ` +
        `${this.debugBitChunk.join('')} | tones=${this.options.freq0}Hz:${this.debugZeroCount},` +
        `${this.options.freq1}Hz:${this.debugOneCount} | avg bin margin=${averageMargin.toFixed(1)}dB | ` +
        `mic peak=${this.debugInputPeak.toFixed(3)} (${inputPeakDbfs.toFixed(1)}dBFS) | ` +
        `saturation=${saturationStatus}`,
    );
    this.debugBitChunk = [];
    this.debugMarginTotal = 0;
    this.debugZeroCount = 0;
    this.debugOneCount = 0;
    this.debugInputPeak = 0;
    this.debugClippedRun = 0;
  }

  private _getMicrophoneSummary(): string {
    const track = this.mediaStream?.getAudioTracks()[0];
    if (!track) return 'audio track unavailable';

    const settings = track.getSettings();
    const details = [
      settings.sampleRate ? `trackRate=${settings.sampleRate}` : null,
      settings.channelCount ? `channels=${settings.channelCount}` : null,
      `agc=${settings.autoGainControl ?? 'unknown'}`,
      `echoCancellation=${settings.echoCancellation ?? 'unknown'}`,
      `noiseSuppression=${settings.noiseSuppression ?? 'unknown'}`,
      `state=${track.readyState}`,
      track.muted ? 'muted' : 'unmuted',
    ].filter((detail): detail is string => detail !== null);
    return details.join(',');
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
    this.timeDomainBuffer = null;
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

  private _scheduleNextSample(): void {
    const scheduledAt = this.nextSampleAt;
    if (scheduledAt === null || this.stopped || this.phase === 'done') return;

    this.samplingTimerId = setTimeout(() => {
      this.samplingTimerId = null;
      this._sample();
      if (this.stopped || this.nextSampleAt === null) return;

      let nextSampleAt = scheduledAt + this.sampleIntervalMs;
      const now = performance.now();
      if (nextSampleAt <= now) {
        const missedIntervals =
          Math.floor((now - nextSampleAt) / this.sampleIntervalMs) + 1;
        nextSampleAt += missedIntervals * this.sampleIntervalMs;

        const samplesUntilBoundary =
          SAMPLES_PER_SYMBOL - this.samplesInSymbol;
        if (missedIntervals <= samplesUntilBoundary) {
          this.samplesInSymbol += missedIntervals;
          if (this.samplesInSymbol === SAMPLES_PER_SYMBOL) {
            this._commitSampleGroup(this.sampleVotes);
          }
        } else if (this.phase === 'scanning') {
          const samplesToBoundary =
            (SAMPLES_PER_SYMBOL -
              ((this.samplesInSymbol + missedIntervals) % SAMPLES_PER_SYMBOL)) %
            SAMPLES_PER_SYMBOL;
          nextSampleAt += samplesToBoundary * this.sampleIntervalMs;
          this.sampleVotes = [];
          this.sampleMargins = [];
          this.sampleInputPeaks = [];
          this.sampleClippedRuns = [];
          this.samplesInSymbol = 0;
          this.preambleWindow = [];
        } else {
          this._failForSamplingGap(missedIntervals);
          return;
        }
      }
      if (this.stopped || this.nextSampleAt === null) return;
      this.nextSampleAt = nextSampleAt;
      this._scheduleNextSample();
    }, Math.max(0, scheduledAt - performance.now()));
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
