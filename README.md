# SONICDROP

**No Wi-Fi. No Bluetooth. Just sound.**

SONICDROP is a browser-based acoustic messaging project. Its React interface provides send and receive screens, while the audio transmitter harness supports in-browser testing of FSK tones through the Web Audio API.

## Technology

- React 19 and TypeScript
- Vite and Tailwind CSS 4
- Web Audio API transmitter (1200 Hz / 2200 Hz FSK)
- Vitest and Oxlint

## Getting started

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build for production |
| `npm run preview` | Preview the production build |
| `npm test` | Run the Vitest suite |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run lint` | Run Oxlint |
| `npm run lint:eslint` | Run ESLint |

The Send/Receive interface currently uses mock transfer state. The transmitter test harness is available in the app's expandable audio test section.
