/**
 * App.tsx — top-level shell
 *
 * This is a placeholder. Umair Rasheed (Frontend) will replace this with the
 * real Send/Receive UI once the integration layer is ready.
 *
 * During Phase 2 development the TransmitterDemo component below
 * provides a quick in-browser test harness for the audio transmitter.
 */
import TransmitterDemo from './audio/TransmitterDemo.tsx';

export default function App() {
  return (
    <div style={{ fontFamily: 'sans-serif', padding: '2rem', maxWidth: '640px', margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.5rem', marginBottom: '0.25rem' }}>🔊 SONICDROP</h1>
      <p style={{ color: '#666', marginTop: 0, marginBottom: '2rem' }}>No Wi-Fi. No Bluetooth. Just sound.</p>
      <TransmitterDemo />
    </div>
  );
}
