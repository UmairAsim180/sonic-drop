---
inclusion: always
---

# SONICDROP — Project Steering Instructions

This file is the authoritative guide for any AI assistant working on SONICDROP. Read it in full before proposing or making any change.

## What SONICDROP Is

A browser-based application that transfers short text messages between two nearby devices using sound. The sender encodes a message as FSK audio tones played through a speaker; the receiver captures those tones through a microphone, decodes the bits, validates the frame, and displays the message. No Wi-Fi, Bluetooth, NFC, or internet connection carries the message itself.

## Stack — Do Not Change Without Approval

| Area | Technology |
|---|---|
| UI | React (functional components, hooks) |
| Language | TypeScript — strict mode |
| Build tool | Vite |
| Styling | Tailwind CSS |
| Audio generation | Web Audio API (`AudioContext`, `OscillatorNode`) |
| Audio capture | `MediaDevices.getUserMedia` → `AnalyserNode` (FFT) |
| Modulation | 2-FSK (Frequency-Shift Keying) |
| Integrity check | CRC-16 (single agreed variant — see protocol spec) |
| Tests (if time allows) | Vitest (protocol logic only; no audio hardware required) |
| Hosting | Vercel or Netlify (HTTPS required for microphone) |

Do **not** introduce additional npm packages without explaining why they are necessary. Browser-native APIs are preferred.

## Folder Responsibilities

| Folder | What belongs there |
|---|---|
| `src/components/` | React UI: Send screen, Receive screen, status indicators, message display |
| `src/audio/` | Audio context lifecycle, FSK tone generation, microphone capture, FFT-based frequency detection |
| `src/protocol/` | UTF-8 encode/decode, frame build/parse, preamble, sync marker, CRC |
| `src/integration/` | State machine that coordinates UI ↔ audio ↔ protocol; transfer lifecycle events |
| `.kiro/` | Specs, steering, hooks — never ignored by Git |
| `docs/` | Test results, setup notes, protocol reference |

Each layer must respect its boundary: UI does not compute CRC; protocol does not touch the microphone; audio does not decide whether a message is valid text.

## FSK Protocol Constants (First Experiment — Tune Through Testing)

These are starting values, not guaranteed finals. Measure on the actual demo devices.

| Parameter | Initial value |
|---|---|
| Frequency for binary `0` | 1200 Hz |
| Frequency for binary `1` | 2200 Hz |
| Symbol duration | 40 ms default; 60 ms balanced; 80 ms reliable fallback |
| Bit order | MSB first |
| Byte order | Big-endian for all multi-byte fields |
| CRC variant | CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) |

Do **not** silently change these values. Any change must be agreed and documented.

## Frame Structure

```
[ Preamble ][ Sync Marker ][ Version (1 B) ][ Length (1 B) ][ Payload (N B) ][ CRC-16 (2 B) ]
```

- **Preamble:** alternating 1/0 bits (≥ 16 bits) for receiver timing lock.
- **Sync marker:** fixed bit pattern `0x16F3` to mark the frame start.
- **Version:** `0x01` for this release.
- **Length:** payload byte count (1 byte → max 255 bytes payload, practical limit ~40 chars for hackathon).
- **Payload:** UTF-8 encoded message text.
- **CRC-16:** computed over Version + Length + Payload bytes.

## Scope Rules

### In scope (MVP)
- Short text message (≤ ~40 characters for the demo) transferred over sound.
- FSK encoding/decoding using the Web Audio API.
- Frame with preamble, sync marker, length, CRC-16.
- Clear Send / Receive UI with status states: Ready, Transmitting, Listening, Received, Failed.
- Runs in a modern browser on a laptop and a phone over HTTPS.

### Out of scope for this hackathon
- File, image, video, or document transfer.
- Automatic acknowledgment or retransmission.
- Backend, database, cloud messaging, or user accounts.
- Encryption, authentication, or any security guarantees.
- Machine-learning or AI-generated content.
- Native mobile app.

## Deadline

**Friday, December 4, 2026 at 2:00 PM Pacific Time** (Saturday December 5, 2026 at 3:00 AM Pakistan time). The team has approximately 30 hours from the time this guide was written (December 2, 2026, ~8:30 PM Pakistan time). Feature freeze at least 6 hours before the deadline.

## AI Assistant Rules

1. Read `SONICDROP_PROJECT_GUIDE.md` and this file before any implementation work.
2. Make only the changes requested for the current task. No unsolicited refactors or new features.
3. Never fake a successful transfer or display a simulated result as a real acoustic transfer.
4. Never silently change FSK frequencies, symbol timing, bit order, byte order, CRC variant, or frame layout.
5. Never add a backend, database, AI model, or unrelated feature.
6. After any code change, state which files were modified and why.
7. If a requirement is ambiguous or conflicts with this guide, ask before making an architectural change.
8. Keep `main` deployable. Work in feature branches.
9. The `.kiro/` directory must remain committed and not git-ignored.
