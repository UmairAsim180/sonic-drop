# SONICDROP

**No Wi-Fi. No Bluetooth. Just sound.**

SONICDROP is a browser-based acoustic text communication app that transfers short text messages between nearby devices using sound. The sender modulates framed UTF-8 data into Binary Frequency Shift Keying (BFSK) audio tones via the Web Audio API (`AudioContext` + `OscillatorNode`), and the receiver captures and decodes those tones via microphone input (`getUserMedia` + `AnalyserNode`).

## Technology Stack

- **UI:** React 19 + TypeScript (strict mode)
- **Build:** Vite
- **Audio:** Web Audio API (2-FSK @ 1200 Hz / 2200 Hz, 80 ms/symbol, CRC-16/CCITT-FALSE)
- **Testing & Linting:** Vitest, Oxlint

## Prerequisites

- Node.js (v20+ recommended) and npm

## Installation & Running Locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite in a modern browser.

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite development server |
| `npm run build` | Type-check (`tsc -b`) and build for production |
| `npm run preview` | Preview the production build locally |
| `npm test` | Run unit tests with Vitest |
| `npm run lint` | Run Oxlint |
