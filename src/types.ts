/**
 * types.ts — Shared TypeScript types for SONICDROP
 *
 * All layers (UI, integration, protocol, audio) import from this file.
 */

// ══════════════════════════════════════════════════════════════════════════
// Transfer State Machine
// ══════════════════════════════════════════════════════════════════════════

export type Mode = 'send' | 'receive'

/** All possible transfer states in the application. */
export type TransferStatus =
  | 'idle'         // Ready; no transfer in progress
  | 'transmitting' // Sender is playing audio
  | 'listening'    // Receiver microphone active, waiting for preamble
  | 'receiving'    // Preamble detected; frame is being read
  | 'success'      // Frame received, CRC valid; decoded message is displayed
  | 'failed'       // Frame corrupted (CRC mismatch), incomplete, or timeout
  | 'error';       // Microphone denied, audio context failure, or unexpected exception

/**
 * Discriminated union representing the full transfer state.
 * The integration layer maintains this state; the UI renders it.
 */
export type TransferState =
  | { status: 'idle' }
  | { status: 'transmitting' }
  | { status: 'listening' }
  | { status: 'receiving' }
  | { status: 'success'; message: string }   // `message` is the decoded UTF-8 text
  | { status: 'failed'; reason: string }     // `reason` is a human-readable error
  | { status: 'error'; message: string };    // `message` describes the error

// ══════════════════════════════════════════════════════════════════════════
// FSK Options (Audio Layer)
// ══════════════════════════════════════════════════════════════════════════

/**
 * FSK modulation parameters used by both transmitter and receiver.
 * Default values come from `src/audio/config.ts`.
 */
export interface FskOptions {
  /** Frequency in Hz for binary 0 */
  freq0: number;
  /** Frequency in Hz for binary 1 */
  freq1: number;
  /** Duration of each symbol (bit) in seconds */
  symbolDuration: number;
}

// ══════════════════════════════════════════════════════════════════════════
// Frame Parse Result (Protocol Layer)
// ══════════════════════════════════════════════════════════════════════════

/**
 * Result returned by the protocol layer's `parseFrame()` function.
 * Discriminated union: either success (with payload bytes) or failure (with reason).
 */
export type ParseResult =
  | { ok: true; payload: Uint8Array }
  | {
      ok: false;
      reason: 'no-sync' | 'bad-length' | 'crc-mismatch' | 'incomplete';
    };

// ══════════════════════════════════════════════════════════════════════════
// Audio Transmitter Callback Options
// ══════════════════════════════════════════════════════════════════════════

/**
 * Options accepted by `transmitBits()`.
 */
export interface TransmitOptions {
  /** Frequency in Hz for binary 0 (default from config.ts) */
  freq0?: number;
  /** Frequency in Hz for binary 1 (default from config.ts) */
  freq1?: number;
  /** Duration of each symbol in seconds (default from config.ts) */
  symbolDuration?: number;
  /** Linear output gain in [0.05, 0.75] (default from config.ts) */
  volume?: number;
  /** Callback invoked immediately before audio starts */
  onStart?: () => void;
  /** Callback invoked after audio ends */
  onEnd?: () => void;
}

// ══════════════════════════════════════════════════════════════════════════
// Audio Receiver Callback Options
// ══════════════════════════════════════════════════════════════════════════

/**
 * Options accepted by the `AcousticReceiver` constructor.
 * Ali (Audio receiver) will implement the receiver; this interface is locked.
 */
export interface ReceiveOptions {
  /** Frequency in Hz for binary 0 */
  freq0: number;
  /** Frequency in Hz for binary 1 */
  freq1: number;
  /** Duration of each symbol in seconds */
  symbolDuration: number;
  /** AnalyserNode FFT size (must be power of 2) */
  fftSize: number;
  /** Callback: fired when preamble is detected */
  onPreamble: () => void;
  /** Callback: fired when the full bit sequence is ready */
  onBitsReady: (bits: Uint8Array) => void;
  /** Callback: fired on microphone permission error or other failure */
  onError: (err: Error) => void;
}
