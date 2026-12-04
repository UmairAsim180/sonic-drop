/**
 * TransmitterDemo.tsx — In-browser transmitter test harness
 *
 * This component provides buttons to test the transmitter with known bit patterns
 * and a manual frame before the protocol layer is integrated.
 *
 * Usage:
 *   Import this component in App.tsx during Phase 2 development.
 *   Remove or disable it once integration testing (Phase 4) starts.
 */

import { useState } from 'react';
import { transmitBits, getTransmitDuration } from './transmitter.ts';
import {
  FSK_FREQ_0,
  FSK_FREQ_1,
  SYMBOL_DURATION,
  PREAMBLE_BIT_COUNT,
  SYNC_MARKER,
  PROTOCOL_VERSION,
} from './config.ts';

export default function TransmitterDemo() {
  const [status, setStatus] = useState<string>('Ready');
  const [isTransmitting, setIsTransmitting] = useState(false);

  // ── Helper: convert a number to a bit array (MSB first) ─────────────────
  function numberToBits(value: number, bitCount: number): number[] {
    const bits: number[] = [];
    for (let i = bitCount - 1; i >= 0; i--) {
      bits.push((value >> i) & 1);
    }
    return bits;
  }

  // ── Test 1: Alternating bits (preamble-like) ────────────────────────────
  async function testAlternating() {
    const bits = new Uint8Array(16); // 16 bits = 8 × "10" pairs
    for (let i = 0; i < 16; i++) {
      bits[i] = i % 2 === 0 ? 1 : 0;
    }

    const duration = getTransmitDuration(bits.length);
    setStatus(`Transmitting 16 alternating bits (${duration.toFixed(2)}s)...`);
    setIsTransmitting(true);

    try {
      await transmitBits(bits, {
        onStart: () => console.log('[TX] Started alternating pattern'),
        onEnd: () => console.log('[TX] Ended alternating pattern'),
      });
      setStatus('Done — heard 8 alternating tones?');
    } catch (err) {
      console.error(err);
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsTransmitting(false);
    }
  }

  // ── Test 2: All zeroes (1200 Hz continuous tone) ────────────────────────
  async function testAllZeros() {
    const bits = new Uint8Array(16).fill(0);
    const duration = getTransmitDuration(bits.length);
    setStatus(`Transmitting 16 × 0 (${duration.toFixed(2)}s @ 1200 Hz)...`);
    setIsTransmitting(true);

    try {
      await transmitBits(bits, {
        onStart: () => console.log('[TX] Started all-zeroes'),
        onEnd: () => console.log('[TX] Ended all-zeroes'),
      });
      setStatus('Done — heard continuous 1200 Hz tone?');
    } catch (err) {
      console.error(err);
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsTransmitting(false);
    }
  }

  // ── Test 3: All ones (2200 Hz continuous tone) ──────────────────────────
  async function testAllOnes() {
    const bits = new Uint8Array(16).fill(1);
    const duration = getTransmitDuration(bits.length);
    setStatus(`Transmitting 16 × 1 (${duration.toFixed(2)}s @ 2200 Hz)...`);
    setIsTransmitting(true);

    try {
      await transmitBits(bits, {
        onStart: () => console.log('[TX] Started all-ones'),
        onEnd: () => console.log('[TX] Ended all-ones'),
      });
      setStatus('Done — heard continuous 2200 Hz tone?');
    } catch (err) {
      console.error(err);
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsTransmitting(false);
    }
  }

  // ── Test 4: Minimal frame structure (preamble + sync + version + length=0 + CRC dummy) ─────
  async function testMinimalFrame() {
    const frame: number[] = [];

    // Preamble: 32 bits alternating
    for (let i = 0; i < PREAMBLE_BIT_COUNT; i++) {
      frame.push(i % 2 === 0 ? 1 : 0);
    }

    // Sync marker: 16 bits
    frame.push(...numberToBits(SYNC_MARKER, 16));

    // Version: 8 bits
    frame.push(...numberToBits(PROTOCOL_VERSION, 8));

    // Length: 8 bits (0 = no payload)
    frame.push(...numberToBits(0, 8));

    // CRC-16: 16 dummy bits (all 0 for now — protocol layer will compute real CRC)
    frame.push(...numberToBits(0, 16));

    const bits = new Uint8Array(frame);
    const duration = getTransmitDuration(bits.length);

    setStatus(`Transmitting minimal frame (${bits.length} bits, ${duration.toFixed(2)}s)...`);
    setIsTransmitting(true);

    try {
      await transmitBits(bits, {
        onStart: () => console.log('[TX] Started minimal frame'),
        onEnd: () => console.log('[TX] Ended minimal frame'),
      });
      setStatus('Done — minimal frame transmitted.');
    } catch (err) {
      console.error(err);
      setStatus(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsTransmitting(false);
    }
  }

  // ── Render ──────────────────────────────────────────────────────────────

  const buttonStyle: React.CSSProperties = {
    padding: '0.5rem 1rem',
    fontSize: '0.875rem',
    border: '1px solid var(--color-border)',
    borderRadius: '4px',
    cursor: isTransmitting ? 'not-allowed' : 'pointer',
    opacity: isTransmitting ? 0.5 : 1,
    backgroundColor: isTransmitting ? 'var(--color-hover)' : 'var(--color-input-bg)',
    color: 'var(--color-text-main)',
  };

  return (
    <div style={{ border: '1px solid var(--color-border)', borderRadius: '8px', padding: '1rem', backgroundColor: 'var(--color-card-bg)' }}>
      <h2 style={{ margin: '0 0 0.5rem 0', fontSize: '1rem' }}>🧪 Audio Transmitter Test Harness</h2>
      <p style={{ margin: '0 0 1rem 0', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
        Config: {FSK_FREQ_0} Hz (0) / {FSK_FREQ_1} Hz (1) @ {SYMBOL_DURATION * 1000} ms/symbol
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1rem' }}>
        <button onClick={testAlternating} disabled={isTransmitting} style={buttonStyle}>
          Alternating bits (preamble)
        </button>
        <button onClick={testAllZeros} disabled={isTransmitting} style={buttonStyle}>
          All 0s (1200 Hz)
        </button>
        <button onClick={testAllOnes} disabled={isTransmitting} style={buttonStyle}>
          All 1s (2200 Hz)
        </button>
        <button onClick={testMinimalFrame} disabled={isTransmitting} style={buttonStyle}>
          Minimal frame
        </button>
      </div>

      <div
        style={{
          padding: '0.75rem',
          backgroundColor: status.startsWith('Error')
            ? 'color-mix(in srgb, var(--color-error) 12%, var(--color-card-bg))'
            : status.startsWith('Done')
              ? 'color-mix(in srgb, var(--color-success) 12%, var(--color-card-bg))'
              : 'var(--color-input-bg)',
          color: 'var(--color-text-main)',
          border: '1px solid var(--color-border)',
          borderRadius: '4px',
          fontSize: '0.875rem',
          fontFamily: 'monospace',
        }}
      >
        <strong>Status:</strong> {status}
      </div>

      <details style={{ marginTop: '1rem', fontSize: '0.875rem', color: 'var(--color-text-secondary)' }}>
        <summary style={{ cursor: 'pointer' }}>How to use this test harness</summary>
        <ul style={{ marginTop: '0.5rem', paddingLeft: '1.5rem' }}>
          <li><strong>Alternating bits:</strong> Should produce 8 clearly distinct tone pairs (high–low–high–low…). Tests preamble generation.</li>
          <li><strong>All 0s:</strong> Continuous 1200 Hz tone. Confirms frequency mapping for binary 0.</li>
          <li><strong>All 1s:</strong> Continuous 2200 Hz tone. Confirms frequency mapping for binary 1.</li>
          <li><strong>Minimal frame:</strong> Sends preamble + sync marker + version + length=0 + dummy CRC. Tests full frame structure before protocol layer is complete.</li>
        </ul>
        <p style={{ marginTop: '0.5rem' }}>
          Open the browser console to see transmission lifecycle logs. Use a tone-analyzer app or spectrogram to visually verify frequencies.
        </p>
      </details>
    </div>
  );
}
