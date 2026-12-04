# Spec: acoustic-text-transfer — Requirements

## Overview

This spec covers the core feature of SONICDROP: transferring a short text message from one device to another using only sound. The sender encodes the message as a sequence of FSK audio tones played through a speaker. The receiver captures those tones through a microphone, detects the frequencies, reconstructs the bits, validates the frame, and displays the original message.

No Wi-Fi, Bluetooth, NFC, or internet connection carries the message itself.

---

## Functional Requirements

### FR-1 — Text Input and Validation (Sender)

- **FR-1.1** The user must be able to type a message up to 40 characters in the Send screen.
- **FR-1.2** The UI must display the remaining character count in real time.
- **FR-1.3** Empty messages must be rejected; the Send button must remain disabled until at least one character is entered.
- **FR-1.4** Input must be encoded as UTF-8 when the message is handed to the protocol layer.

### FR-2 — Frame Construction (Protocol Layer)

- **FR-2.1** The protocol layer must build a binary frame from the encoded text according to the agreed frame structure:

  ```
  [ Preamble ][ Sync Marker ][ Version (1 B) ][ Length (1 B) ][ Payload (N B) ][ CRC-16 (2 B) ]
  ```

- **FR-2.2** The preamble must be at least 16 alternating `10` bits to allow the receiver to lock onto the signal timing.
- **FR-2.3** The sync marker must be the fixed 16-bit pattern `0x16F3`, transmitted immediately after the preamble.
- **FR-2.4** The Version field must be `0x01` for this release.
- **FR-2.5** The Length field must contain the exact byte count of the UTF-8 payload (not the character count).
- **FR-2.6** The CRC-16 must be computed using CRC-16/CCITT-FALSE (polynomial `0x1021`, initial value `0xFFFF`) over the bytes: Version + Length + Payload.
- **FR-2.7** All bits must be transmitted MSB-first within each byte. All multi-byte fields must use big-endian byte order.

### FR-3 — FSK Audio Transmission (Audio Layer — Sender Side)

- **FR-3.1** The audio layer must accept a flat array of bits from the integration layer and produce a continuous audio signal through the device speaker.
- **FR-3.2** Binary `0` must be represented by a tone at **1200 Hz** (starting value; tune through testing).
- **FR-3.3** Binary `1` must be represented by a tone at **2200 Hz** (starting value; tune through testing).
- **FR-3.4** Each symbol (bit) must use the selected fixed duration: 40 ms by default, with 60 ms and 80 ms fallback options. The sender and receiver must use the same selection.
- **FR-3.5** The transition between symbols must be instantaneous (hard FSK switching via `OscillatorNode` frequency changes on the `AudioContext` timeline).
- **FR-3.6** The audio layer must signal to the integration layer when transmission starts and when it ends.
- **FR-3.7** The transmitted signal must use the browser `AudioContext` and `OscillatorNode`; no external audio library is permitted unless a proven limitation makes this impossible.

### FR-4 — Microphone Capture (Audio Layer — Receiver Side)

- **FR-4.1** Microphone access must be requested only after the user explicitly presses **Start Listening**.
- **FR-4.2** The UI must display a visible "Listening" indicator while the microphone is active.
- **FR-4.3** The user must be able to press **Stop Listening** at any time to release the microphone.
- **FR-4.4** If the user denies microphone permission, the app must show a clear error message and must not crash or enter an indeterminate state.
- **FR-4.5** Microphone audio must be routed into a Web Audio API `AnalyserNode` configured for FFT-based frequency analysis.
- **FR-4.6** The microphone stream must be released (`MediaStreamTrack.stop()`) when the user stops listening or navigates away from the Receive screen.

### FR-5 — Frequency Detection and Bit Reconstruction (Audio Layer — Receiver Side)

- **FR-5.1** The receiver must sample the FFT magnitude spectrum at regular intervals (approximately every symbol duration).
- **FR-5.2** For each interval, the receiver must compare the energy at the `0` frequency bin and the `1` frequency bin and decide which symbol is present.
- **FR-5.3** The receiver must detect the preamble — a run of alternating bits — to confirm that an incoming transmission is starting before attempting frame parsing.
- **FR-5.4** After preamble detection, the receiver must locate the sync marker (`0x16F3`) in the incoming bit stream.
- **FR-5.5** Once the sync marker is found, the receiver must read the frame fields in order: Version, Length, Payload, CRC-16.
- **FR-5.6** The receiver must report the complete reconstructed bit sequence to the integration layer. It must not attempt CRC validation or text decoding itself.

### FR-6 — Frame Parsing and Validation (Protocol Layer — Receiver Side)

- **FR-6.1** The protocol layer must parse the reconstructed bit sequence into the frame fields defined in FR-2.1.
- **FR-6.2** The protocol layer must reject frames where the stated Length exceeds the remaining bytes in the received data.
- **FR-6.3** The protocol layer must compute CRC-16 over the received Version + Length + Payload bytes and compare it against the received CRC-16 field.
- **FR-6.4** If the CRC matches, the protocol layer must decode the payload bytes as UTF-8 and return the message text to the integration layer.
- **FR-6.5** If the CRC does not match, the protocol layer must return a validation error; it must never return a decoded text string from a frame that failed CRC validation.
- **FR-6.6** If the frame is incomplete (fewer bytes received than the stated Length or missing the CRC), the protocol layer must return an incomplete-frame error.

### FR-7 — UI States and User Feedback

The application must display one of the following transfer states at all times:

| State | Trigger |
|---|---|
| **Ready** | App loaded; no transfer in progress |
| **Transmitting** | Sender is playing audio |
| **Listening** | Receiver microphone is active, waiting for signal |
| **Receiving** | Preamble or sync marker detected; frame is being read |
| **Success** | Frame received, CRC valid; decoded message is displayed |
| **Failed** | Frame corrupted (CRC mismatch), incomplete, or timeout |
| **Error** | Microphone denied, audio context failure, or unexpected exception |

- **FR-7.1** The Success state must display the decoded message text clearly.
- **FR-7.2** The Failed and Error states must show a human-readable explanation, not a raw error code.
- **FR-7.3** The user must be able to return to Ready from any terminal state.

---

## MVP vs. Post-MVP Separation

### MVP (must work for submission)

- FR-1 through FR-7 above in their entirety.
- One-way transfer only (sender → receiver). No acknowledgment or retransmission.
- Short ASCII and UTF-8 text, up to 40 characters.
- Runs in Chrome or Safari on a laptop and a modern smartphone over HTTPS.

### Post-MVP (consider only after the core transfer is reliable)

- **ACK / retransmission:** Receiver sends an acknowledgment tone back; sender retransmits on timeout.
- **Transfer history:** Browser `localStorage` list of recently received messages.
- **Signal visualization:** Real-time FFT waveform displayed on the Receive screen.
- **Device pairing / labels:** Optional named channels to reduce crosstalk in multi-device environments.
- **Longer messages:** Reed-Solomon or Hamming-code FEC to allow more reliable longer payloads.

---

## Acceptance Criteria

These criteria define a working MVP. All must pass on two physical devices (e.g., a laptop and a phone) before the submission deadline.

| ID | Criterion |
|---|---|
| AC-1 | A user enters a message on Device A, presses Send, and the exact same text appears on Device B without any copy-paste, network, or Bluetooth involvement. |
| AC-2 | The same message transfer succeeds at least 5 consecutive times in the demo room before recording. |
| AC-3 | A frame with a single flipped bit fails CRC validation and is shown as Failed, not as garbled text. |
| AC-4 | An empty message cannot be sent; the Send button remains disabled. |
| AC-5 | Microphone permission is not requested until the user presses Start Listening. |
| AC-6 | Pressing Stop Listening releases the microphone before the page is closed. |
| AC-7 | Denying microphone permission displays an error message; the app does not crash. |
| AC-8 | The UI displays a clear Transmitting state while audio is playing and a clear Listening state while the microphone is active. |
| AC-9 | The app loads and operates correctly over HTTPS on the actual demo devices. |
| AC-10 | The protocol layer, in isolation, encodes and then decodes a known message and returns the original text byte-for-byte. |

---

## Technical Risks and Limitations

### High-Risk Items

| Risk | Impact | Mitigation |
|---|---|---|
| FSK tones at 1200/2200 Hz are not reliably distinguishable on a given device pair | Core feature fails | Test early; widen frequency gap; increase symbol duration; tune `AnalyserNode` FFT size |
| Speaker/microphone frequency response or compression alters tone energy | Missed or flipped bits | Test at the actual demo volume; normalize FFT readings; adjust peak-detection threshold |
| Browser or OS applies automatic gain control (AGC) or noise suppression to microphone input | Distorted signal | Disable AGC/noise suppression in `getUserMedia` constraints; test with `{ echoCancellation: false, noiseSuppression: false, autoGainControl: false }` |
| Hard FSK switching causes transient noise at symbol boundaries | Increased bit error rate | Apply short amplitude envelope (10 ms linear fade in/out) at each symbol boundary |
| Short symbol duration (60 ms) leaves too little time for the FFT to stabilize | Unreliable detection | Increase symbol duration to 80–100 ms if detection is unreliable in early tests |

### Medium-Risk Items

| Risk | Impact | Mitigation |
|---|---|---|
| CRC sync: sender and receiver use different CRC parameters | Every frame fails | Lock CRC variant (CRC-16/CCITT-FALSE) in a shared constant file imported by both sides |
| Preamble too short for timing lock | Sync marker missed | Use ≥ 16 preamble bits; consider extending to 32 bits if sync is unreliable |
| Room noise triggers false preamble detection | Spurious receive attempts | Require a minimum number of consecutive alternating bits before declaring preamble found |
| UTF-8 multi-byte characters inflate payload byte count past the Length field | Corrupt frame on decode | Measure `TextEncoder` output length in bytes, not `.length` of the JS string |
| Browser AudioContext suspended on mobile until user gesture | Sender fails to play audio | Resume `AudioContext` inside the Send button click handler |

### Known Limitations (Acceptable for Hackathon)

- Transfer is one-way; there is no confirmation that the receiver got the message.
- Reliable range is a few metres in a quiet room. Background noise degrades performance.
- Maximum payload is capped at 40 characters for demo reliability; the frame format supports up to 255 bytes.
- The app is not secure; anyone with a nearby microphone can capture the audio.
- Performance on unusual browser/OS combinations (Firefox on Linux, Safari iOS 15, etc.) is untested.
