# Spec: acoustic-text-transfer — Implementation Tasks

Tasks are ordered by dependency. Work in parallel where the dependency column allows.
Each task must be completed and manually verified before the next dependent task begins.

---

## Task 1 — Project Bootstrap

**Owner:** Technical Lead  
**Depends on:** Nothing  
**Estimated time:** 1 hour

- [ ] Initialise the Vite + React + TypeScript project in the workspace root:
  ```
  npm create vite@latest . -- --template react-ts
  ```
- [ ] Install Tailwind CSS and configure `tailwind.config.ts` and `postcss.config.js`.
- [ ] Install Vitest and configure `vitest.config.ts` for the `src/protocol/` folder.
- [ ] Create the agreed folder structure: `src/audio/`, `src/components/`, `src/protocol/`, `src/integration/`.
- [ ] Create `src/audio/config.ts` with all tuneable FSK constants (see Design §Configuration).
- [ ] Create `src/types.ts` with `TransferState`, `FskOptions`, and `DEFAULT_FSK`.
- [ ] Verify `npm run dev` starts the Vite dev server and `npm run test` runs Vitest without errors.
- [ ] Commit on a feature branch; do not merge to `main` yet.

**Done when:** Dev server starts, Vitest runs (zero tests at this point is fine), and the folder structure matches the design.

---

## Task 2 — CRC Module

**Owner:** Protocol (Member 3)  
**Depends on:** Task 1  
**Estimated time:** 1 hour

- [ ] Create `src/protocol/crc.ts`.
- [ ] Implement `crc16(data: Uint8Array): number` using CRC-16/CCITT-FALSE (poly `0x1021`, init `0xFFFF`, no reflection).
- [ ] Export `CRC_POLY = 0x1021` and `CRC_INIT = 0xFFFF` as named constants.
- [ ] Write Vitest tests for:
  - Known vector: `crc16(Uint8Array.from([0x31,0x32,0x33,0x34,0x35,0x36,0x37,0x38,0x39]))` → `0x29B1`.
  - Empty input returns `0xFFFF`.
  - Single byte produces a consistent, non-trivially-zero result.
- [ ] Run `npm run test` and confirm all CRC tests pass.

**Done when:** All CRC tests pass. The CRC variant is locked; do not change `CRC_POLY` or `CRC_INIT` without team agreement.

---

## Task 3 — Text Encoder/Decoder Module

**Owner:** Protocol (Member 3)  
**Depends on:** Task 1  
**Estimated time:** 30 minutes

- [ ] Create `src/protocol/textEncoder.ts`.
- [ ] Implement `encodeText(message: string): Uint8Array` using `TextEncoder`.
- [ ] Implement `decodeText(bytes: Uint8Array): string` using `TextDecoder`.
- [ ] Add a guard: if `encoded.length > 255`, throw a descriptive error.
- [ ] Write Vitest tests for:
  - ASCII round-trip: `decodeText(encodeText("Hello"))` === `"Hello"`.
  - UTF-8 multi-byte round-trip: `decodeText(encodeText("café"))` === `"café"`.
  - Payload byte length is correctly computed (not JS `.length`): `encodeText("café").length` === 5.
  - Oversized input (> 255 bytes) throws.
- [ ] Run `npm run test`.

**Done when:** All text encoder tests pass.

---

## Task 4 — Frame Builder

**Owner:** Protocol (Member 3)  
**Depends on:** Tasks 2, 3  
**Estimated time:** 1.5 hours

- [ ] Create `src/protocol/frame.ts`.
- [ ] Export constants: `PREAMBLE_BIT_COUNT`, `SYNC_MARKER`, `PROTOCOL_VERSION`.
- [ ] Implement `buildFrame(payload: Uint8Array): Uint8Array` per the design specification.
- [ ] Implement `parseFrame(bits: Uint8Array): ParseResult` per the design specification.
  - Scan for preamble window (first `PREAMBLE_BIT_COUNT` bits), then search for `SYNC_MARKER`.
  - Return typed discriminated union (`ok: true` or `ok: false` with `reason`).
- [ ] Write Vitest tests for:
  - Round-trip: `parseFrame(buildFrame(encodeText("Hi")))` returns `{ ok: true, payload: [0x48,0x69] }`.
  - Flipping a payload bit causes `{ ok: false, reason: 'crc-mismatch' }`.
  - Truncating the bit array causes `{ ok: false, reason: 'incomplete' }`.
  - Zeroing the sync marker bytes causes `{ ok: false, reason: 'no-sync' }`.
  - Overstating Length by 1 causes `{ ok: false, reason: 'bad-length' }`.
  - Unicode payload round-trip: `"café"`.
- [ ] Run `npm run test`.

**Done when:** All frame tests pass. Protocol layer is complete and independently verifiable without audio hardware.

---

## Task 5 — AudioContext Singleton

**Owner:** Audio (Member 1)  
**Depends on:** Task 1  
**Estimated time:** 30 minutes

- [ ] Create `src/audio/audioContext.ts`.
- [ ] Implement `getAudioContext(): AudioContext` as a lazy singleton (create once, reuse).
- [ ] Ensure `audioContext.resume()` is called before returning if the context is in the `suspended` state (required on mobile).
- [ ] Export nothing else from this file; callers must not construct `AudioContext` directly.

**Done when:** Calling `getAudioContext()` from a button click on a mobile browser does not throw and the context state transitions to `running`.

---

## Task 6 — FSK Transmitter

**Owner:** Audio (Member 1)  
**Depends on:** Tasks 4, 5  
**Estimated time:** 2 hours

- [ ] Create `src/audio/transmitter.ts`.
- [ ] Implement `transmitBits(bits: Uint8Array, options: TransmitOptions): Promise<void>` per the design specification.
  - Use scheduled `setValueAtTime` on the `AudioContext` timeline (not `setTimeout`).
  - Apply 10 ms linear gain ramp at each symbol boundary.
  - Resolve the promise in `oscillator.onended`.
- [ ] Import FSK constants from `src/audio/config.ts`; default to those if `options` does not override.
- [ ] Manual smoke test: call `transmitBits` with a known alternating `[1,0,1,0,...]` pattern; verify the browser plays audible alternating tones.
- [ ] Manual smoke test: transmit a full frame built by `buildFrame(encodeText("TEST"))` and confirm audible multi-tone output lasting the expected duration.

**Done when:** A known bit pattern produces audible, clearly distinct tones through the speaker, and the Promise resolves when audio ends.

---

## Task 7 — FSK Receiver (Microphone Capture + FFT Detection)

**Owner:** Audio (Member 1)  
**Depends on:** Task 5  
**Estimated time:** 3 hours  
**Highest-risk task — start early and test on real devices**

- [ ] Create `src/audio/receiver.ts`.
- [ ] Implement `AcousticReceiver` class per the design specification.
  - `start()`: calls `getUserMedia` with `{ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }`.
  - Routes stream through `MediaStreamAudioSourceNode` → `AnalyserNode`.
  - Sets `fftSize` and `smoothingTimeConstant` from `config.ts`.
  - Sampling loop: `setInterval` at `symbolDuration * 1000` ms, reads FFT, compares bin magnitudes, appends `0` or `1` to accumulation buffer.
  - Preamble detection: when ≥ `PREAMBLE_BITS` consecutive alternating bits are present, fire `onPreamble` and start frame accumulation.
  - Frame accumulation: continue until a timeout (`RECEIVE_TIMEOUT`) expires after `onPreamble`, then fire `onBitsReady`.
  - `stop()`: clears interval, calls `.stop()` on all `MediaStreamTrack` objects.
- [ ] Manual smoke test on a single device: play a known tone at 1200 Hz from a tone generator site and verify the receiver logs `0`; play 2200 Hz and verify `1`.
- [ ] Two-device smoke test: transmit a 32-bit known pattern from Device A; verify Device B's receiver log matches the expected bit sequence.
- [ ] Record the FFT bin magnitudes for both frequencies during successful detection (console.log is fine) so the team can tune the threshold if needed.

**Done when:** Device B's `onBitsReady` callback receives a bit array that, when passed to `parseFrame`, returns `{ ok: true }` for a short known message sent by Device A.

---

## Task 8 — Integration Layer (Transfer State Machine)

**Owner:** Technical Lead / Integration (Member 1 or Lead)  
**Depends on:** Tasks 4, 6, 7  
**Estimated time:** 2 hours

- [ ] Create `src/integration/transferController.ts`.
- [ ] Implement `useTransferController()` React hook per the design specification.
  - Manages `TransferState` with `useState`.
  - `send()`: calls `encodeText` → `buildFrame` → `transmitBits`; transitions state: `idle → transmitting → idle`.
  - `startListening()`: creates `AcousticReceiver`, starts it; transitions: `idle → listening`.
  - `onPreamble` callback: transitions `listening → receiving`.
  - `onBitsReady` callback: calls `parseFrame`; transitions to `success` or `failed`.
  - `onError` callback: transitions to `error`.
  - `stopListening()`: calls `receiver.stop()`; transitions to `idle`.
  - `reset()`: transitions any terminal state back to `idle`.
- [ ] All FSK constants used here come from `src/audio/config.ts`, not hard-coded.

**Done when:** Calling the hook's `send()` and `startListening()` functions from a minimal test harness (even just browser console calls) produces the expected state transitions.

---

## Task 9 — UI: Send Screen

**Owner:** Frontend (Member 2)  
**Depends on:** Task 1 (can use mock state from Task 8 shape while Task 8 is in progress)  
**Estimated time:** 1.5 hours

- [ ] Create `src/components/SendScreen.tsx`.
- [ ] Textarea: `maxLength={40}`, auto-focused, Tailwind styled.
- [ ] Character counter: shows `n / 40` and updates on every keystroke.
- [ ] Send button: disabled when input is empty or `state.status === 'transmitting'`.
- [ ] Shows a "Transmitting…" indicator when `state.status === 'transmitting'`.
- [ ] Clears the textarea after successful `send()` resolves.
- [ ] Responsive layout: works on a narrow mobile screen (≥ 320 px wide).

**Done when:** The Send screen renders correctly with a mock `state` and visually disables/enables the Send button at the right times.

---

## Task 10 — UI: Receive Screen and Status Display

**Owner:** Frontend (Member 2)  
**Depends on:** Task 1 (can use mock state)  
**Estimated time:** 2 hours

- [ ] Create `src/components/StatusDisplay.tsx`.
  - Maps each `TransferStatus` value to a label, description, and colour indicator dot.
  - No business logic; pure presentation.
- [ ] Create `src/components/ReceiveScreen.tsx`.
  - Shows **Start Listening** when `state.status === 'idle'`.
  - Shows **Stop Listening** (and the listening indicator) when status is `listening` or `receiving`.
  - Shows the decoded message in a prominent block when `state.status === 'success'`.
  - Shows a failure reason when `state.status === 'failed'` or `'error'`.
  - Shows a **Try Again** button in `failed`, `error`, and `success` states that calls `onReset`.
  - Responsive layout.

**Done when:** Every `TransferStatus` value renders a sensibly distinct UI using a mock state object.

---

## Task 11 — App Shell and Mode Navigation

**Owner:** Frontend (Member 2)  
**Depends on:** Tasks 9, 10  
**Estimated time:** 1 hour

- [ ] Create `src/App.tsx` (or update the Vite-generated one).
- [ ] Mode toggle: **Send** / **Receive** tab or toggle switch.
- [ ] Wire `useTransferController()` hook here; pass state and actions as props to `SendScreen` and `ReceiveScreen`.
- [ ] Minimal Tailwind layout: centred column, max-width for desktop, full-width for mobile.
- [ ] App title / branding (minimal — just the name and tagline).

**Done when:** Switching between Send and Receive renders the correct screen and the full hook is wired up.

---

## Task 12 — End-to-End Integration Test (Two Physical Devices)

**Owner:** Technical Lead (all members present)  
**Depends on:** Tasks 8, 9, 10, 11  
**Estimated time:** 2–4 hours (including tuning)

- [ ] Run `npm run dev` and open the app on both devices (same local network is fine here — it's just loading the app, not transferring the message).
- [ ] Device A: Send mode. Device B: Receive mode.
- [ ] Attempt to transfer `"Hello"`. Verify the exact text appears on Device B.
- [ ] Repeat 5 times. Record: device models, browsers, volume setting, distance (cm), room description, success/fail per attempt.
- [ ] If any attempt fails:
  1. Check the console for detected bit sequences.
  2. Try increasing `SYMBOL_DURATION` in `config.ts` (try 0.08, then 0.10).
  3. Try increasing `FFT_SIZE` to 4096.
  4. Try reducing microphone distance.
  5. Document every change made.
- [ ] Test with a deliberately corrupted frame (flip a bit manually in `buildFrame` temporarily): confirm Device B shows "Failed" not garbled text.
- [ ] Test microphone permission denial: confirm the Error state appears without a crash.

**Done when:** 5 consecutive successful transfers on the actual demo devices. All results recorded in `docs/test-results.md`.

---

## Task 13 — HTTPS Deployment

**Owner:** Technical Lead  
**Depends on:** Task 12 (or at least Tasks 8–11 building successfully)  
**Estimated time:** 1 hour

- [ ] Run `npm run build` and confirm no TypeScript or build errors.
- [ ] Deploy to Vercel or Netlify (connect GitHub repo; default Vite settings work).
- [ ] Confirm the deployed URL is HTTPS.
- [ ] Open the deployed URL on the phone browser. Confirm:
  - App loads.
  - Microphone permission prompt appears on Start Listening.
  - At least one successful two-device transfer over the deployed URL.
- [ ] Record the public URL in `README.md`.

**Done when:** The deployed app URL is public, works over HTTPS on mobile, and completes a successful transfer.

---

## Task 14 — Documentation and README

**Owner:** Documentation helper / Frontend (Member 2)  
**Depends on:** Task 13  
**Estimated time:** 1 hour

- [ ] Update `README.md` with:
  - Project purpose and tagline.
  - How it works (two-sentence acoustic explanation).
  - Requirements (modern browser, microphone, HTTPS).
  - Setup instructions: `npm install`, `npm run dev`.
  - Device test instructions: how to position two devices, what volume to use, how to start a transfer.
  - Known limitations (range, noise, one-way, no ACK).
  - Public deployment URL.
  - Screenshot(s) of Send and Receive screens.
- [ ] Create `docs/protocol-reference.md` with the exact frame layout, FSK constants, and CRC parameters actually used (update from Design doc if any values changed during tuning).
- [ ] Create `docs/test-results.md` with the two-device test results from Task 12.

**Done when:** A new team member can read the README and successfully test the app on two devices.

---

## Task 15 — Demo Recording and Submission

**Owner:** All members  
**Depends on:** Tasks 13, 14  
**Estimated time:** 2 hours

- [ ] Record a demonstration video (< 3 minutes) showing:
  - Device A entering a message and pressing Send.
  - Device B in Receive mode receiving and displaying the message.
  - At least one clean successful transfer on camera.
  - Brief explanation of what SONICDROP does and how Kiro was used.
- [ ] Upload to YouTube (public or unlisted).
- [ ] Complete Devpost submission:
  - Project name, description, category (Frankenstein).
  - Public GitHub URL and deployed app URL.
  - YouTube video URL.
  - Write-up of how Kiro was used (specs, steering, tasks, implementation assistance).
- [ ] Final check: `.kiro/` directory is committed and present in the repository.

**Done when:** Devpost submission is submitted before Friday, December 4, 2026 at 2:00 PM Pacific Time.

---

## Dependency Summary

```
Task 1  (Bootstrap)
├── Task 2  (CRC)         ──────────────────────────────► Task 4  (Frame)
├── Task 3  (TextEncoder) ──────────────────────────────► Task 4  (Frame)
├── Task 5  (AudioContext) ──► Task 6 (Transmitter) ──────────────────────► Task 8 (Integration)
│                         └──► Task 7 (Receiver)    ──────────────────────► Task 8 (Integration)
│                                                                                │
├── Tasks 9, 10  (UI: can use mock state) ──► Task 11 (App Shell) ──────────────► Task 12 (E2E test)
└── Task 4 ──────────────────────────────────────────────────────────────────► Task 8
                                                                                      │
                                                                             Task 13 (Deploy)
                                                                                      │
                                                                             Task 14 (Docs)
                                                                                      │
                                                                             Task 15 (Submit)
```

## Parallel Work Streams

| Stream | Tasks | Who |
|---|---|---|
| Protocol | 2, 3, 4 | Member 3 |
| Audio | 5, 6, 7 | Member 1 |
| UI (mock state) | 9, 10, 11 | Member 2 |
| Integration | 8 (after 4, 6, 7) | Member 1 / Lead |
| E2E + Deploy | 12, 13 | All / Lead |
| Docs + Submit | 14, 15 | All |
