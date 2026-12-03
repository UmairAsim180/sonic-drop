import { describe, expect, it } from 'vitest';
import { PREAMBLE_BIT_COUNT } from '../audio/config.ts';
import { buildFrame, decodeText, encodeText, parseFrame } from '../protocol/frame.ts';
import { formatParseError } from './useTransferController.ts';

describe('end-to-end protocol ↔ integration pipeline', () => {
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
