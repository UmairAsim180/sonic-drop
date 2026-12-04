import { describe, expect, it } from 'vitest';
import {
  MAX_PAYLOAD_BYTES,
  PREAMBLE_BIT_COUNT,
  PROTOCOL_VERSION,
  SYNC_MARKER,
} from '../audio/config.ts';
import { calculateCRC, checkCRC } from './crc.js';
import { binaryToText, textToBinary } from './encoding.js';
import { buildFrame, decodeText, encodeText, parseFrame } from './frame.ts';

describe('CRC-16/CCITT-FALSE', () => {
  it('matches known test vector "123456789" -> 0x29B1', () => {
    const binary = textToBinary('123456789');
    const crcBits = calculateCRC(binary);
    expect(parseInt(crcBits, 2)).toBe(0x29b1);
    expect(checkCRC(binary + crcBits)).toBe(true);
  });
});

describe('UTF-8 encoding and decoding', () => {
  it('preserves ASCII, emoji, and Urdu characters', () => {
    const samples = ['Hello!', 'السلام علیکم', 'SONICDROP صوتی پیغام 🔊'];
    for (const sample of samples) {
      const bytes = encodeText(sample);
      expect(decodeText(bytes)).toBe(sample);
      expect(binaryToText(textToBinary(sample))).toBe(sample);
    }
  });

  it('measures length in UTF-8 bytes rather than JS string length', () => {
    const urdu = 'سلام'; // 4 characters, 8 UTF-8 bytes
    const bytes = encodeText(urdu);
    expect(urdu.length).toBe(4);
    expect(bytes.length).toBe(8);
  });
});

describe('buildFrame and parseFrame', () => {
  it('round-trips a full frame with preamble included', () => {
    const message = 'Hi';
    const frame = buildFrame(encodeText(message));

    // 32 preamble + 16 sync + 8 version + 8 length + 16 payload + 16 crc = 96 bits
    expect(frame.length).toBe(96);

    // Verify preamble is 32 alternating 1,0 bits
    for (let i = 0; i < PREAMBLE_BIT_COUNT; i++) {
      expect(frame[i]).toBe(i % 2 === 0 ? 1 : 0);
    }

    const parsed = parseFrame(frame);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(decodeText(parsed.payload)).toBe(message);
    }
  });

  it('parses a frame when preamble has been stripped (as delivered by AcousticReceiver)', () => {
    const message = 'السلام علیکم';
    const fullFrame = buildFrame(encodeText(message));
    const withoutPreamble = fullFrame.slice(PREAMBLE_BIT_COUNT);

    // Verify it starts with SYNC_MARKER (0x16F3)
    let sync = 0;
    for (let i = 0; i < 16; i++) {
      sync = (sync << 1) | withoutPreamble[i];
    }
    expect(sync).toBe(SYNC_MARKER);

    const parsed = parseFrame(withoutPreamble);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(decodeText(parsed.payload)).toBe(message);
    }
  });

  it('supports empty payload (length = 0)', () => {
    const frame = buildFrame(new Uint8Array(0));
    const parsed = parseFrame(frame.slice(PREAMBLE_BIT_COUNT));
    expect(parsed).toEqual({ ok: true, payload: new Uint8Array(0) });
  });

  it.each([0, 1, 7, 40, MAX_PAYLOAD_BYTES])(
    'round-trips a payload of %i bytes with CRC validation',
    (length) => {
      const payload = Uint8Array.from({ length }, (_, index) => (index * 37) & 0xff);
      const parsed = parseFrame(buildFrame(payload).slice(PREAMBLE_BIT_COUNT));

      expect(parsed).toEqual({ ok: true, payload });
    },
  );

  it('rejects frames with a corrupted bit (CRC mismatch)', () => {
    const frame = buildFrame(encodeText('Test'));
    const body = frame.slice(PREAMBLE_BIT_COUNT);
    // Flip one bit in the payload
    body[16 + 8 + 8 + 3] ^= 1;

    expect(parseFrame(body)).toEqual({ ok: false, reason: 'crc-mismatch' });
  });

  it('rejects frames with a corrupted CRC bit', () => {
    const frame = buildFrame(encodeText('Test'));
    const body = frame.slice(PREAMBLE_BIT_COUNT);
    body[body.length - 1] ^= 1;

    expect(parseFrame(body)).toEqual({ ok: false, reason: 'crc-mismatch' });
  });

  it('rejects frames with wrong protocol version', () => {
    const frame = buildFrame(encodeText('A'));
    const body = frame.slice(PREAMBLE_BIT_COUNT);
    // Flip a bit in Version (offset 16..23)
    body[16] ^= 1;

    const parsed = parseFrame(body);
    expect(parsed.ok).toBe(false);
    expect(PROTOCOL_VERSION).toBe(0x01);
  });

  it('rejects frames without a sync marker', () => {
    const noise = new Uint8Array(64).fill(0);
    expect(parseFrame(noise)).toEqual({ ok: false, reason: 'no-sync' });
  });

  it('rejects incomplete frames', () => {
    const frame = buildFrame(encodeText('Hello World'));
    const truncated = frame.slice(PREAMBLE_BIT_COUNT, PREAMBLE_BIT_COUNT + 40);
    expect(parseFrame(truncated)).toEqual({ ok: false, reason: 'incomplete' });
    expect(parseFrame(new Uint8Array(0))).toEqual({ ok: false, reason: 'incomplete' });
  });

  it('rejects oversized payloads in buildFrame', () => {
    const oversized = new Uint8Array(MAX_PAYLOAD_BYTES + 1);
    expect(() => buildFrame(oversized)).toThrow(RangeError);
  });
});
