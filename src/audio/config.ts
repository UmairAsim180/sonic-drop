/**
 * config.ts — SONICDROP Protocol Constants
 *
 * ⚠️ LOCKED CONFIGURATION — approved by technical lead.
 * Do NOT change these values unless retesting on actual devices
 * confirms that a different value is necessary.
 *
 * All protocol, audio, and integration modules must import from this file.
 * No hard-coded frequencies or timing values elsewhere.
 */

// ══════════════════════════════════════════════════════════════════════════
// FSK Modulation Parameters
// ══════════════════════════════════════════════════════════════════════════

/** Frequency in Hz for binary 0 — initial value 1200 Hz (Bell 202 standard) */
export const FSK_FREQ_0 = 1200;

/** Frequency in Hz for binary 1 — initial value 2200 Hz (Bell 202 standard) */
export const FSK_FREQ_1 = 2200;

/**
 * Duration of each symbol (bit) in seconds.
 * 80 ms provides ~37 ms of stable FFT reading after the FFT settles (~43 ms @ fftSize 2048, 48 kHz).
 */
export const SYMBOL_DURATION = 0.08; // 80 ms

/**
 * Supported symbol duration presets (seconds) for baseline and experimental speed testing.
 * Both sender and receiver must select the same duration.
 */
export const SYMBOL_DURATION_OPTIONS = [0.08, 0.06, 0.04] as const;

/**
 * Amplitude ramp duration at symbol boundaries (seconds).
 * Applies a linear gain fade to suppress click artefacts from hard FSK frequency switching.
 */
export const SYMBOL_FADE_TIME = 0.01; // 10 ms

/**
 * Default transmitter output gain (0.0–1.0).
 * 0.35 (-9 dB) reduces audible harshness and speaker clipping while preserving
 * clear tone separation above room noise.
 */
export const DEFAULT_TX_VOLUME = 0.35;

/** Minimum allowed transmitter gain. */
export const MIN_TX_VOLUME = 0.05;

/** Maximum allowed transmitter gain. */
export const MAX_TX_VOLUME = 1.0;

// ══════════════════════════════════════════════════════════════════════════
// Frame Protocol Constants
// ══════════════════════════════════════════════════════════════════════════

/**
 * Preamble: total number of alternating bits transmitted before the sync marker.
 * Pattern: 10101010... (32 bits = 16 × "10" pairs)
 */
export const PREAMBLE_BIT_COUNT = 32;

/**
 * Preamble detection threshold: minimum consecutive alternating pairs to declare preamble found.
 * Receiver must see at least this many `1,0` pairs before transitioning to sync marker search.
 */
export const PREAMBLE_THRESHOLD = 16; // pairs, not bits (16 pairs = 32 bits)

/**
 * Sync marker: fixed 16-bit pattern transmitted immediately after preamble.
 * Marks the exact start of the Version/Length/Payload/CRC fields.
 */
export const SYNC_MARKER = 0x16f3;

/** Protocol version byte. Currently 0x01. */
export const PROTOCOL_VERSION = 0x01;

// ══════════════════════════════════════════════════════════════════════════
// CRC-16 Parameters — CRC-16/CCITT-FALSE
// ══════════════════════════════════════════════════════════════════════════

/**
 * CRC polynomial: 0x1021 (CRC-16/CCITT-FALSE)
 * No input or output bit reflection.
 */
export const CRC_POLY = 0x1021;

/**
 * CRC initial value: 0xFFFF (CRC-16/CCITT-FALSE)
 */
export const CRC_INIT = 0xffff;

// ══════════════════════════════════════════════════════════════════════════
// Receiver FFT and Timing
// ══════════════════════════════════════════════════════════════════════════

/** AnalyserNode FFT size (must be power of 2). Initial value: 2048. */
export const FFT_SIZE = 2048;

/**
 * AnalyserNode smoothingTimeConstant.
 * 0 = no smoothing (raw FFT), 1 = maximum smoothing. 0.1 is a light smoothing.
 */
export const SMOOTHING_CONSTANT = 0.1;

/**
 * Number of FFT samples to take per symbol period (majority voting).
 * The receiver samples the FFT 3 times per symbol and uses the most common result.
 */
export const SAMPLES_PER_SYMBOL = 3;

/**
 * Receiver timeout: milliseconds of silence after preamble detection before giving up.
 * If no complete frame is received within this time, the receiver reports 'incomplete'.
 */
export const RECEIVE_TIMEOUT_MS = 3000; // 3 seconds

// ══════════════════════════════════════════════════════════════════════════
// Validation Limits
// ══════════════════════════════════════════════════════════════════════════

/**
 * Maximum payload length in bytes (1-byte Length field supports 0–255).
 * Practical demo limit enforced at the UI layer: ~40 characters.
 */
export const MAX_PAYLOAD_BYTES = 255;

/**
 * UI character limit for the Send screen (suggested starting point).
 * Actual byte count after UTF-8 encoding may exceed this for multi-byte characters.
 */
export const MAX_MESSAGE_CHARS = 40;
