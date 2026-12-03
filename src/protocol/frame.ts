/**
 * frame.ts — SONICDROP Protocol Framing, Encoding & Validation
 *
 * Frame layout:
 *   [ Preamble (32b) ][ Sync (16b) ][ Version (8b) ][ Length (8b) ][ Payload (N×8b) ][ CRC-16 (16b) ]
 *
 * All multi-byte fields are big-endian; all bits within bytes are MSB-first.
 * CRC-16/CCITT-FALSE is computed over [Version, Length, ...Payload].
 */

import {
  MAX_PAYLOAD_BYTES,
  PREAMBLE_BIT_COUNT,
  PROTOCOL_VERSION,
  SYNC_MARKER,
} from '../audio/config.ts';
import type { ParseResult } from '../types.ts';
import { calculateCRC } from './crc.js';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

const SYNC_BITS = numberToBitArray(SYNC_MARKER, 16);

// ══════════════════════════════════════════════════════════════════════════
// Text ↔ UTF-8 Byte Helpers
// ══════════════════════════════════════════════════════════════════════════

/**
 * Encode a UTF-8 string into raw bytes.
 * Supports full Unicode including Urdu and emoji.
 */
export function encodeText(text: string): Uint8Array {
  return textEncoder.encode(text);
}

/**
 * Decode UTF-8 payload bytes back into a string.
 * Throws if the byte sequence is invalid UTF-8.
 */
export function decodeText(bytes: Uint8Array): string {
  return textDecoder.decode(bytes);
}

// ══════════════════════════════════════════════════════════════════════════
// Bit / Byte Conversion Helpers (MSB-first, Big-Endian)
// ══════════════════════════════════════════════════════════════════════════

function numberToBitArray(value: number, bitCount: number): number[] {
  const bits: number[] = new Array(bitCount);
  for (let i = 0; i < bitCount; i++) {
    bits[i] = (value >>> (bitCount - 1 - i)) & 1;
  }
  return bits;
}

function bytesToBinaryString(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += bytes[i].toString(2).padStart(8, '0');
  }
  return binary;
}

function bitsToByte(bits: Uint8Array, offset: number): number {
  let value = 0;
  for (let i = 0; i < 8; i++) {
    value = (value << 1) | bits[offset + i];
  }
  return value;
}

function bitsToUint16(bits: Uint8Array, offset: number): number {
  let value = 0;
  for (let i = 0; i < 16; i++) {
    value = (value << 1) | bits[offset + i];
  }
  return value >>> 0;
}

// ══════════════════════════════════════════════════════════════════════════
// Frame Builder
// ══════════════════════════════════════════════════════════════════════════

/**
 * Build a complete SONICDROP frame as a flat Uint8Array of 0s and 1s.
 *
 * Structure: Preamble (32) + Sync (16) + Version (8) + Length (8) + Payload (N×8) + CRC-16 (16).
 */
export function buildFrame(payload: Uint8Array): Uint8Array {
  if (!(payload instanceof Uint8Array)) {
    throw new TypeError('buildFrame: payload must be a Uint8Array');
  }
  if (payload.length > MAX_PAYLOAD_BYTES) {
    throw new RangeError(
      `buildFrame: payload length ${payload.length} exceeds MAX_PAYLOAD_BYTES (${MAX_PAYLOAD_BYTES})`,
    );
  }

  const totalBits = PREAMBLE_BIT_COUNT + 16 + 8 + 8 + payload.length * 8 + 16;
  const frame = new Uint8Array(totalBits);
  let cursor = 0;

  // 1. Preamble: alternating 1, 0, 1, 0, ...
  for (let i = 0; i < PREAMBLE_BIT_COUNT; i++) {
    frame[cursor++] = i % 2 === 0 ? 1 : 0;
  }

  // 2. Sync marker: 0x16F3 (16 bits, MSB-first)
  for (let i = 0; i < 16; i++) {
    frame[cursor++] = SYNC_BITS[i];
  }

  // 3. Body bytes for CRC calculation: [Version, Length, ...Payload]
  const bodyBytes = new Uint8Array(2 + payload.length);
  bodyBytes[0] = PROTOCOL_VERSION;
  bodyBytes[1] = payload.length;
  bodyBytes.set(payload, 2);

  const bodyBinary = bytesToBinaryString(bodyBytes);
  const crcBinary = calculateCRC(bodyBinary);

  for (let i = 0; i < bodyBinary.length; i++) {
    frame[cursor++] = bodyBinary.charCodeAt(i) === 49 ? 1 : 0;
  }

  // 4. CRC-16 (16 bits, MSB-first)
  for (let i = 0; i < 16; i++) {
    frame[cursor++] = crcBinary.charCodeAt(i) === 49 ? 1 : 0;
  }

  return frame;
}

// ══════════════════════════════════════════════════════════════════════════
// Frame Parser
// ══════════════════════════════════════════════════════════════════════════

function findSyncIndex(bits: Uint8Array): number {
  const limit = bits.length - 16;
  for (let i = 0; i <= limit; i++) {
    let matched = true;
    for (let j = 0; j < 16; j++) {
      if (bits[i + j] !== SYNC_BITS[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

/**
 * Parse and validate a reconstructed bit stream (with or without preamble).
 *
 * Returns raw payload bytes on success, or a structured failure reason.
 * Never decodes text and never returns `{ ok: true }` on a CRC mismatch.
 */
export function parseFrame(bits: Uint8Array): ParseResult {
  if (!(bits instanceof Uint8Array) || bits.length === 0) {
    return { ok: false, reason: 'incomplete' };
  }

  for (let i = 0; i < bits.length; i++) {
    if (bits[i] !== 0 && bits[i] !== 1) {
      return { ok: false, reason: 'no-sync' };
    }
  }

  const syncIndex = findSyncIndex(bits);
  if (syncIndex === -1) {
    return { ok: false, reason: 'no-sync' };
  }

  const versionOffset = syncIndex + 16;
  const lengthOffset = versionOffset + 8;
  const payloadOffset = lengthOffset + 8;

  // Need at least Version (8) + Length (8) + CRC (16) = 32 bits after Sync
  if (bits.length < payloadOffset + 16) {
    return { ok: false, reason: 'incomplete' };
  }

  const version = bitsToByte(bits, versionOffset);
  const length = bitsToByte(bits, lengthOffset);

  if (length > MAX_PAYLOAD_BYTES) {
    return { ok: false, reason: 'bad-length' };
  }

  const crcOffset = payloadOffset + length * 8;
  if (bits.length < crcOffset + 16) {
    return { ok: false, reason: 'incomplete' };
  }

  const payload = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    payload[i] = bitsToByte(bits, payloadOffset + i * 8);
  }

  // Compute expected CRC over [Version, Length, ...Payload]
  const bodyBytes = new Uint8Array(2 + length);
  bodyBytes[0] = version;
  bodyBytes[1] = length;
  bodyBytes.set(payload, 2);

  const expectedCrc = parseInt(calculateCRC(bytesToBinaryString(bodyBytes)), 2);
  const receivedCrc = bitsToUint16(bits, crcOffset);

  if (receivedCrc !== expectedCrc || version !== PROTOCOL_VERSION) {
    return { ok: false, reason: 'crc-mismatch' };
  }

  return { ok: true, payload };
}
