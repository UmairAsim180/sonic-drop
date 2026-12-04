import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TX_VOLUME,
  PREAMBLE_BIT_COUNT,
  SYMBOL_DURATION,
} from '../audio/config.ts';
import { buildFrame, decodeText, encodeText, parseFrame } from '../protocol/frame.ts';
import { formatParseError, useTransferController } from './useTransferController.ts';

describe('end-to-end protocol ↔ integration pipeline', () => {
  it('starts Tone Volume at the configured 15% default', () => {
    let initialVolume: number | undefined;

    function Probe() {
      initialVolume = useTransferController().volume;
      return null;
    }

    renderToString(createElement(Probe));

    expect(initialVolume).toBe(DEFAULT_TX_VOLUME);
    expect(initialVolume).toBe(0.15);
  });

  it('starts the shared sender and receiver speed setting at 60 ms', () => {
    let initialDuration: number | undefined;

    function Probe() {
      initialDuration = useTransferController().symbolDuration;
      return null;
    }

    renderToString(createElement(Probe));

    expect(initialDuration).toBe(SYMBOL_DURATION);
    expect(initialDuration).toBe(0.06);
  });

  it('encodes Urdu and ASCII text into a frame and decodes receiver-style bits back', () => {
    const original = 'Hello سلام!';
    const frameBits = buildFrame(encodeText(original));

    // AcousticReceiver strips the preamble before calling onBitsReady
    const receiverDeliveredBits = frameBits.slice(PREAMBLE_BIT_COUNT);
    const parsed = parseFrame(receiverDeliveredBits);

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(decodeText(parsed.payload)).toBe(original);
    }
  });

  it('maps all ParseResult failure reasons to user-facing messages', () => {
    expect(formatParseError('crc-mismatch')).toMatch(/CRC mismatch/i);
    expect(formatParseError('incomplete')).toMatch(/Incomplete frame/i);
    expect(formatParseError('bad-length')).toMatch(/Invalid frame length/i);
    expect(formatParseError('no-sync')).toMatch(/sync marker/i);
  });
});
