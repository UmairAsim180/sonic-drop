# Spec: acoustic-text-transfer — Technical Design

## System Overview

SONICDROP is a single-page React + TypeScript application with no backend. All processing happens in the browser. The application is divided into four layers that communicate through well-defined interfaces.

```
┌──────────────────────────────────────────────────────┐
│                  React UI Layer                      │
│  (SendScreen, ReceiveScreen, StatusDisplay)          │
└──────────────┬───────────────────────────┬───────────┘
               │ user actions / UI events  │ state updates
┌──────────────▼───────────────────────────▼───────────┐
│               Integration Layer                      │
│  (useTransferState hook / TransferController)        │
└──────────────┬───────────────────────────┬───────────┘
               │ bit arrays / frame bytes  │ bits / frame
┌──────────────▼──────────┐  ┌─────────────▼────────────┐
│     Protocol Layer      │  │       Audio Layer        │
│  (encode, frame, CRC,   │  │  (tone gen, mic capture, │
│   decode, validate)     │  │   FFT detect, timing)    │
└─────────────────────────┘  └──────────────────────────┘
```

Each layer is a set of TypeScript modules. No layer imports from a sibling layer directly; all cross-layer calls go through the integration layer.

---

## Module Breakdown

### 1. Protocol Layer (`src/protocol/`)

#### `textEncoder.ts`
- `encodeText(message: string): Uint8Array` — calls `new TextEncoder().encode(message)`.
- `decodeText(bytes: Uint8Array): string` — calls `new TextDecoder().decode(bytes)`.
- Validates that the encoded byte length fits within the frame's 1-byte Length field (≤ 255 bytes; practical limit enforced at ≤ 40 characters in the UI).

#### `crc.ts`
- `crc16(data: Uint8Array): number` — CRC-16/CCITT-FALSE: poly `0x1021`, init `0xFFFF`, no input/output reflection.
- Must be a pure function with no side effects. Shared constant file exports `CRC_POLY` and `CRC_INIT` so both encoder and decoder import identical parameters.

#### `frame.ts`
Frame constants (all exported so the decoder imports them):
```typescript
const PREAMBLE_BIT_COUNT = 32;        // 16 × "10" alternating pairs
const SYNC_MARKER       = 0x16F3;     // 16-bit fixed pattern
const PROTOCOL_VERSION  = 0x01;
```

- `buildFrame(payload: Uint8Array): Uint8Array`
  1. Allocate bits array.
  2. Append `PREAMBLE_BIT_COUNT` alternating `1,0` bits.
  3. Append 16 bits of `SYNC_MARKER` MSB-first.
  4. Append 8 bits of `PROTOCOL_VERSION`.
  5. Append 8 bits of `payload.length`.
  6. Append payload bytes, MSB-first bit by bit.
  7. Compute CRC-16 over `[VERSION, LENGTH, ...payload]` bytes.
  8. Append 16 bits of CRC MSB-first.
  9. Return flat `Uint8Array` of bits (each element is `0` or `1`).

- `parseFrame(bits: Uint8Array): ParseResult`
  - `ParseResult` is a discriminated union:
    ```typescript
    type ParseResult =
      | { ok: true;  payload: Uint8Array }
      | { ok: false; reason: 'no-sync' | 'bad-length' | 'crc-mismatch' | 'incomplete' };
    ```
  1. Search for `SYNC_MARKER` pattern in the bit stream after the expected preamble window.
  2. Read Version (8 bits), Length (8 bits).
  3. Verify enough bits remain for `Length` payload bytes + 2 CRC bytes.
  4. Read payload bytes.
  5. Read CRC-16.
  6. Recompute CRC-16 over `[VERSION, LENGTH, ...payload]` and compare.
  7. Return `{ ok: true, payload }` or the appropriate error variant.

---

### 2. Audio Layer (`src/audio/`)

#### `audioContext.ts`
- Singleton wrapper that lazily creates and caches a single `AudioContext`.
- Exports `getAudioContext(): AudioContext`.
- Resumes a suspended context (required after mobile browser user-gesture rules).

#### `transmitter.ts`
Exports `transmitBits(bits: Uint8Array, options: TransmitOptions): Promise<void>`

```typescript
interface TransmitOptions {
  freq0:          number;   // Hz for binary 0 (default 1200)
  freq1:          number;   // Hz for binary 1 (default 2200)
  symbolDuration: number;   // seconds per bit (default 0.06)
  onStart?:       () => void;
  onEnd?:         () => void;
}
```

Implementation notes:
- Create one `OscillatorNode` connected to `AudioContext.destination`.
- Schedule frequency changes using `oscillator.frequency.setValueAtTime(freq, time)` for each bit boundary on the `AudioContext` timeline. This eliminates real-time JavaScript loop timing jitter.
- Apply a 10 ms linear amplitude ramp at each symbol boundary to suppress click artefacts:
  - `gainNode.gain.linearRampToValueAtTime(0, symbolStart + 0.005)`
  - `gainNode.gain.linearRampToValueAtTime(1, symbolStart + 0.015)`
- Start the oscillator at `AudioContext.currentTime`, stop it at `currentTime + totalDuration`.
- Resolve the Promise when the oscillator's `onended` event fires.
- Call `onStart` immediately before `oscillator.start()`; call `onEnd` from `onended`.

#### `receiver.ts`
Exports a class `AcousticReceiver` with the following interface:

```typescript
class AcousticReceiver {
  constructor(options: ReceiveOptions);
  start(): Promise<void>;    // requests microphone, begins sampling
  stop(): void;              // stops mic, cancels sampling loop
}

interface ReceiveOptions {
  freq0:          number;    // Hz for binary 0
  freq1:          number;    // Hz for binary 1
  symbolDuration: number;    // seconds per bit
  fftSize:        number;    // AnalyserNode FFT size (power of 2, default 2048)
  onBitsReady:    (bits: Uint8Array) => void;
  onPreamble:     () => void;   // fires when preamble detected
  onError:        (err: Error) => void;
}
```

Internal sampling loop:
1. Call `navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })`.
2. Create `MediaStreamAudioSourceNode` → `AnalyserNode` (fftSize = 2048, smoothingTimeConstant = 0.1).
3. Take three FFT readings per symbol at `symbolDuration / 3` intervals and combine their frequency decisions by majority vote. Account for missed slots within the current symbol; if a delay crosses a symbol boundary during frame reception, abandon that frame rather than shift bit boundaries.
4. Compute the FFT bin index for `freq0` and `freq1`:
   ```
   binIndex = Math.round(frequency * fftSize / sampleRate)
   ```
5. Compare `dataArray[bin0]` vs `dataArray[bin1]`; the higher magnitude wins. Record `0` or `1`.
6. Run preamble detection: accumulate bits; when at least 16 consecutive `1,0` alternating bits are seen, fire `onPreamble` and begin frame accumulation.
7. Continue accumulating bits until the protocol layer signals frame complete or a timeout expires (`RECEIVE_TIMEOUT_MS = 3000` ms of silence after preamble detected).
8. Call `onBitsReady(accumulatedBits)` when accumulation ends.
9. On `getUserMedia` rejection, call `onError`.
10. `stop()` calls `MediaStreamTrack.stop()` on all tracks and clears the interval.

---

### 3. Integration Layer (`src/integration/`)

#### `transferController.ts`
Exports a React custom hook `useTransferController()` that owns all transfer state and coordinates the other layers.

Transfer state machine:

```
IDLE ──────────────────────────────────────────────────────────► IDLE
  │                                                               ▲
  ├─[user presses Send]──► TRANSMITTING ──[audio ends]──► IDLE   │
  │                                                               │
  └─[user presses Start Listening]──► LISTENING                  │
                                          │                       │
                                    [preamble detected]           │
                                          │                       │
                                      RECEIVING                   │
                                          │                       │
                                  [bits ready]                    │
                                          │                       │
                                    parse + validate              │
                                      ┌───┴───┐                   │
                                   ok │       │ error             │
                                      ▼       ▼                   │
                                  SUCCESS   FAILED ───────────────┘
```

State type:
```typescript
type TransferState =
  | { status: 'idle' }
  | { status: 'transmitting' }
  | { status: 'listening' }
  | { status: 'receiving' }
  | { status: 'success'; message: string }
  | { status: 'failed';  reason: string }
  | { status: 'error';   message: string };
```

The hook exposes:
```typescript
{
  state: TransferState;
  send: (message: string) => Promise<void>;
  startListening: () => Promise<void>;
  stopListening:  () => void;
  reset:          () => void;
}
```

`send()` flow:
1. Validate message is non-empty.
2. Call `encodeText(message)` → payload bytes.
3. Call `buildFrame(payload)` → bit array.
4. Set state to `transmitting`.
5. Call `transmitBits(bits, { onEnd: () => setState('idle') })`.

`startListening()` flow:
1. Set state to `listening`.
2. Create `AcousticReceiver` with `onPreamble: () => setState('receiving')` and `onBitsReady: handleBitsReady`.
3. Call `receiver.start()`. On error, set state to `{ status: 'error', message }`.

`handleBitsReady(bits)` flow:
1. Call `parseFrame(bits)`.
2. If `result.ok`, call `decodeText(result.payload)` → set state to `{ status: 'success', message }`.
3. If `!result.ok`, set state to `{ status: 'failed', reason: result.reason }`.

---

### 4. UI Layer (`src/components/`)

#### `App.tsx`
- Top-level component with mode navigation: `Send` | `Receive`.
- Uses `useTransferController()` hook; passes state and actions down as props.

#### `SendScreen.tsx`
Props: `{ state, onSend }`
- Textarea with `maxLength={40}` and character counter.
- Send button: disabled when input is empty or state is `transmitting`.
- Shows `TransmitProgress` when `state.status === 'transmitting'`.

#### `ReceiveScreen.tsx`
Props: `{ state, onStartListening, onStopListening, onReset }`
- **Start Listening** button: visible when `idle`.
- **Stop Listening** button: visible when `listening` or `receiving`.
- Shows `StatusDisplay` reflecting current state.
- Shows decoded message when `state.status === 'success'`.
- Shows error/fail reason when in `failed` or `error` states.

#### `StatusDisplay.tsx`
Maps `TransferState.status` to a human-readable label and colour indicator. No business logic.

---

## Data Flow — Full Send/Receive Path

```
User types "Hello" and presses Send
        │
        ▼
encodeText("Hello") → [0x48,0x65,0x6C,0x6C,0x6F]  (5 bytes)
        │
        ▼
buildFrame(payload)
  → preamble:    [1,0,1,0, … ×32 bits]
  → sync:        [0,0,0,1, 0,1,1,0, 1,1,1,1, 0,0,1,1]  (0x16F3)
  → version:     [0,0,0,0, 0,0,0,1]  (0x01)
  → length:      [0,0,0,0, 0,1,0,1]  (5)
  → payload:     bits of [0x48,0x65,0x6C,0x6C,0x6F]
  → crc:         16 bits CRC-16/CCITT-FALSE of [0x01,0x05,0x48,…0x6F]
        │
        ▼
transmitBits(bitArray)
  → OscillatorNode alternates between 1200 Hz and 2200 Hz
  → 80 ms per symbol by default (60 ms balanced / 40 ms fast option), amplitude-ramped at boundaries
  → audio plays through Device A's speaker
        │
        ▼ (sound travels through air)
        │
Device B's microphone captures audio
        │
        ▼
AcousticReceiver sampling loop
  → FFT sampled across each selected symbol duration → compare bins for 1200 Hz and 2200 Hz
  → accumulates bits
  → detects 32-bit alternating preamble → fires onPreamble
  → continues accumulating frame bits → fires onBitsReady
        │
        ▼
parseFrame(bits)
  → finds sync marker 0x16F3
  → reads version=0x01, length=5
  → reads 5 payload bytes
  → reads 2 CRC bytes
  → recomputes CRC → matches → { ok: true, payload: [0x48,…0x6F] }
        │
        ▼
decodeText(payload) → "Hello"
        │
        ▼
UI shows Success + "Hello"
```

---

## Shared Types (`src/types.ts`)

```typescript
export type TransferStatus =
  | 'idle'
  | 'transmitting'
  | 'listening'
  | 'receiving'
  | 'success'
  | 'failed'
  | 'error';

export interface TransferState {
  status: TransferStatus;
  message?: string;   // decoded text on success
  reason?:  string;   // human-readable error on failed/error
}

export interface FskOptions {
  freq0:          number;
  freq1:          number;
  symbolDuration: number;
}

export const DEFAULT_FSK: FskOptions = {
  freq0:          1200,
  freq1:          2200,
  symbolDuration: 0.06,
};
```

---

## Configuration and Tuning

All tuneable constants live in `src/audio/config.ts` (single source of truth):

```typescript
export const FSK_FREQ_0         = 1200;  // Hz — locked protocol value
export const FSK_FREQ_1         = 2200;  // Hz — locked protocol value
export const SYMBOL_DURATION    = 0.06;  // seconds (60 ms default)
export const DEFAULT_TX_VOLUME  = 0.15;  // linear amplitude (15% default)
export const MAX_TX_VOLUME      = 0.75;  // retain headroom below full scale
export const FFT_SIZE           = 2048;  // must be power of 2
export const SMOOTHING_CONSTANT = 0.1;   // AnalyserNode smoothingTimeConstant
export const SYMBOL_FADE_TIME   = 0.01;  // seconds of amplitude ramp at symbol edges
export const PREAMBLE_BIT_COUNT = 32;    // total alternating bits in preamble
export const PREAMBLE_THRESHOLD = 16;    // consecutive alternating pairs to detect preamble
export const RECEIVE_TIMEOUT_MS = 3000;  // ms — give up if no frame after preamble
```

No other file should hard-code these values. When tuning, change `config.ts` only.

---

## Browser Compatibility Notes

- `AudioContext` / `OscillatorNode`: supported in Chrome 35+, Firefox 25+, Safari 14.1+.
- `getUserMedia` with `MediaStreamAudioSourceNode`: requires a secure context (HTTPS or localhost).
- Mobile Safari requires `AudioContext.resume()` inside a user-gesture handler.
- AGC / noise suppression constraints are advisory; some browsers may ignore them. If detection is unreliable, compare the receiver's reported input peak and tone margin while adjusting Tone Volume gradually; avoid audible speaker distortion.
- The FFT bin resolution is `sampleRate / fftSize`. At 48 kHz and fftSize 2048: ~23.4 Hz per bin. The 1200 Hz and 2200 Hz tones map to bins 51 and 94. Each window is about 42.7 ms, so readings overlap at the supported symbol durations; acoustic reliability still requires physical testing.

---

## What Is Explicitly Excluded from This Design

- No server, WebSocket, or any network communication carries the message.
- No external DSP library (e.g., Meyda, Essentia, TensorFlow.js).
- No audio recording saved to disk.
- No ACK / retransmit logic (post-MVP).
- No visualizer (post-MVP).
- No `localStorage` history (post-MVP).
