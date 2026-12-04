# SONICDROP Protocol Reference

**Status:** Wire format locked; receiver analysis settings may be tuned without changing it.
**Revision:** v1.0 (Phase 1 / Phase 2 implementation)

This document defines the locked protocol contract for the team: Hafeez (encoding and decoding), Ali (audio receiver), Umair Rasheed (frontend), and the technical lead (protocol, transmitter, and integration). Do not change these values without approval from the technical lead.

---

## 1. Frame Structure

```
┌───────────────┬────────────────┬─────────┬────────┬───────────────┬──────────────┐
│   PREAMBLE    │  SYNC MARKER   │ VERSION │ LENGTH │    PAYLOAD    │   CRC-16     │
│   32 bits     │   16 bits      │  8 bits │ 8 bits │  N×8 bits     │  16 bits     │
│  (alternating)│   0x16F3       │  0x01   │  0–255 │  UTF-8 bytes  │ CCITT-FALSE  │
└───────────────┴────────────────┴─────────┴────────┴───────────────┴──────────────┘
```

All bits are transmitted **MSB-first** within each byte. All multi-byte fields use **big-endian** byte order.

---

## 2. Field Definitions

### Preamble (32 bits)
```
1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0
```
Exactly 32 alternating bits. Gives the receiver time to lock on to the signal rhythm. The receiver declares "preamble found" after detecting 16 consecutive alternating `1,0` pairs.

### Sync Marker (16 bits)
```
0x16F3  →  0 0 0 1 0 1 1 0  1 1 1 1 0 0 1 1
```
Marks the exact start of the data section. The receiver scans for this exact bit pattern after preamble detection.

### Version (8 bits)
```
0x01  →  0 0 0 0 0 0 0 1
```
Always `0x01` for this release. Included in the CRC calculation.

### Length (8 bits)
The number of **payload bytes** (not UTF-8 characters). Range: 0–255. Included in the CRC calculation.

### Payload (N × 8 bits)
The message encoded as UTF-8 bytes, transmitted one byte at a time, MSB-first. `N` equals the value in the Length field.

> **Important:** Always use `new TextEncoder().encode(message).length` for the byte count, not `message.length`. For multi-byte UTF-8 characters (e.g. accented letters) these values differ.

### CRC-16 (16 bits)
CRC-16/CCITT-FALSE computed over the bytes: `[VERSION, LENGTH, payload[0], payload[1], …]`.

| Parameter | Value |
|---|---|
| Polynomial | `0x1021` |
| Initial value | `0xFFFF` |
| Input reflection | No |
| Output reflection | No |

Both `buildFrame()` (sender) and `parseFrame()` (receiver) must use **identical** CRC parameters. Import `CRC_POLY` and `CRC_INIT` from `src/audio/config.ts` — do not hard-code them.

---

## 3. FSK Modulation Parameters

| Parameter | Value | Notes |
|---|---|---|
| Frequency for binary `0` | **1200 Hz** | Bell 202 standard pair |
| Frequency for binary `1` | **2200 Hz** | 1000 Hz gap; well separated in FFT |
| Symbol duration | **60 ms default** | 40 ms fast; 80 ms reliable fallback |
| Bit order | **MSB first** | Most significant bit of each byte first |
| Byte order | **Big-endian** | For all multi-byte fields (sync marker, CRC) |
| Amplitude ramp | **10 ms** | Linear gain fade at symbol boundaries (suppresses clicks) |

All values come from `src/audio/config.ts`.

The sender and receiver share a selected duration within the application, but
the selection is not transmitted between devices. Set the same duration on
both devices. The selector defaults to 60 ms; 40 ms and 80 ms remain available.

---

## 4. Receiver Detection and Timing

The receiver currently uses a 2048-sample FFT (about 42.7 ms at 48 kHz) and
takes three readings per symbol, combining their decisions by majority vote.
The windows overlap: at the default 60 ms duration, readings are 20 ms apart.
They are therefore correlated observations, not three independent samples.
Reads are scheduled from a monotonic clock. A missed slot is accounted for if it
falls within the current symbol; if a delay crosses a symbol boundary during a
frame, the receiver abandons that frame rather than silently shifting bit
boundaries. During preamble search it clears its preamble candidate and resumes
at a new sample-group boundary. After detecting the alternating preamble, it
searches bit-by-bit for the sync marker before reading Version and Length.

FFT size and polling cadence are receiver implementation settings, not wire
format. This configuration has not been proven reliable acoustically by
automated tests: speaker, microphone, operating-system audio processing, room
noise, and clock differences still require two-device testing.

## 5. Receiver State Machine

```
SCANNING   →  accumulate bits, check for 16+ consecutive alternating pairs
                       │
              [preamble found]
                       │
SYNCING    →  slide a 16-bit window until 0x16F3 is found
                       │
                  RECEIVING
                       │
              read Version (8) + Length (8) + Payload (Length×8) + CRC (16)
                       │
             [timeout or frame complete]
                       │
                 fire onBitsReady()
```

After preamble detection, the receiver must collect exactly:
```
8 + 8 + (Length × 8) + 16  bits
```
It reads Length first (after Version), then knows exactly how many more bits to collect.

---

## 6. What `buildFrame()` Must Return

The protocol layer's `buildFrame(payload: Uint8Array): Uint8Array` must return a **flat `Uint8Array` of bits** where every element is either `0` or `1`.

Example for `"Hi"` (`payload = [0x48, 0x69]`):

```
Index 0–31:   preamble bits  [1,0,1,0, … ×32]
Index 32–47:  sync marker    [0,0,0,1,0,1,1,0,1,1,1,1,0,0,1,1]
Index 48–55:  version        [0,0,0,0,0,0,0,1]
Index 56–63:  length=2       [0,0,0,0,0,0,1,0]
Index 64–71:  'H' = 0x48     [0,1,0,0,1,0,0,0]
Index 72–79:  'i' = 0x69     [0,1,1,0,1,0,0,1]
Index 80–95:  CRC-16         [16 bits, MSB first]
              Total: 96 bits
```

This flat bit array is passed directly to `transmitBits()`.

---

## 7. What `parseFrame()` Must Accept and Return

The audio layer passes the reconstructed bit stream (a flat `Uint8Array` of `0`s and `1`s) to `parseFrame()`. The function must:

1. Search for the sync marker `0x16F3`.
2. Read Version, Length, Payload, and CRC-16.
3. Validate CRC.
4. Return a discriminated union (defined in `src/types.ts`):

```typescript
type ParseResult =
  | { ok: true;  payload: Uint8Array }
  | { ok: false; reason: 'no-sync' | 'bad-length' | 'crc-mismatch' | 'incomplete' }
```

> **Never** return `{ ok: true }` if the CRC does not match.  
> **Never** return decoded text — return raw payload bytes and let the integration layer call `decodeText()`.

---

## 8. Shared Constants — Where to Import From

| Constant | File | Value |
|---|---|---|
| `FSK_FREQ_0` | `src/audio/config.ts` | 1200 |
| `FSK_FREQ_1` | `src/audio/config.ts` | 2200 |
| `SYMBOL_DURATION` | `src/audio/config.ts` | 0.06 |
| `DEFAULT_TX_VOLUME` | `src/audio/config.ts` | 0.15 (15%, linear gain) |
| `MIN_TX_VOLUME` / `MAX_TX_VOLUME` | `src/audio/config.ts` | 0.05 / 0.75 |
| `PREAMBLE_BIT_COUNT` | `src/audio/config.ts` | 32 |
| `PREAMBLE_THRESHOLD` | `src/audio/config.ts` | 16 (pairs) |
| `SYNC_MARKER` | `src/audio/config.ts` | 0x16F3 |
| `PROTOCOL_VERSION` | `src/audio/config.ts` | 0x01 |
| `CRC_POLY` | `src/audio/config.ts` | 0x1021 |
| `CRC_INIT` | `src/audio/config.ts` | 0xFFFF |
| `FFT_SIZE` | `src/audio/config.ts` | 2048 |
| `MAX_PAYLOAD_BYTES` | `src/audio/config.ts` | 255 |
| `TransferState` | `src/types.ts` | — |
| `ParseResult` | `src/types.ts` | — |
| `ReceiveOptions` | `src/types.ts` | — |
| `TransmitOptions` | `src/types.ts` | — |

The sender's gain is linear, not a decibel or perceptual scale. A sine oscillator
at 15% gain has an estimated peak of 0.15 (about -16.5 dBFS) before operating
system and speaker output. The app caps gain at 75% to retain digital headroom.
This cannot prevent distortion in a physical speaker or microphone; the browser
logs transmitter gain and receiver input peaks/clipping indicators to help
compare device behavior.

---

## 9. Version Field Recommendation

Keep the 8-bit Version field. It lets a receiver reject frames whose field
layout or interpretation belongs to an unsupported protocol revision. Removing
it saves only 8 symbols: 0.64 seconds at 80 ms, 0.48 seconds at 60 ms, or 0.32
seconds at 40 ms. Removal changes both the field offsets and the CRC input, so
it would be a wire-format change incompatible with existing versioned frames.

## 10. Known Test Vector (CRC Verification)

Use this to verify that your CRC-16/CCITT-FALSE implementation is correct before integrating:

```
Input bytes: [0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39]
             ("123456789")
Expected CRC: 0x29B1
```

If `crc16(new Uint8Array([0x31,0x32,0x33,0x34,0x35,0x36,0x37,0x38,0x39]))` returns `0x29B1`, the implementation is correct.

Frame for `"Hi"` CRC input: `[0x01, 0x02, 0x48, 0x69]` (version + length + payload bytes).

---

## 11. Important Rules

1. Import all protocol constants from `src/audio/config.ts`. Do not hard-code frequencies, timing, or CRC parameters anywhere else.
2. Import `ParseResult`, `TransferState`, `ReceiveOptions`, and `TransmitOptions` from `src/types.ts`.
3. `buildFrame()` returns a flat array of bits (each `0` or `1`), not bytes.
4. `parseFrame()` accepts the same flat bit array and returns `ParseResult`.
5. The protocol layer does not touch `AudioContext`, `getUserMedia`, or React.
6. The audio layer does not compute CRC or decode UTF-8.
7. The integration layer (`useTransferController`) coordinates all three; it is the only place where protocol and audio calls are combined.
