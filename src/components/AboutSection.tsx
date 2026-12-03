export default function AboutSection() {
  const features = [
    {
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M12 2L2 7L12 12L22 7L12 2Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M2 17L12 22L22 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M2 12L12 17L22 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
      color: 'text-primary bg-primary/10 border-primary/20',
      title: 'No Internet Required',
      description: 'SONICDROP encodes messages into audio tones using FSK (Frequency Shift Keying). No network connection of any kind is needed.',
    },
    {
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
      color: 'text-blue bg-blue/10 border-blue/20',
      title: 'Fully Local Processing',
      description: 'All audio encoding and decoding happens on your device. No data is ever sent to any server.',
    },
    {
      icon: (
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden>
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" />
          <path d="M8 14s1.5 2 4 2 4-2 4-2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="9" y1="9" x2="9.01" y2="9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          <line x1="15" y1="9" x2="15.01" y2="9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      ),
      color: 'text-success bg-success/10 border-success/20',
      title: 'Simple to Use',
      description: 'Type a message, hit Send — the other device picks it up through its microphone. It really is that simple.',
    },
  ]

  return (
    <section
      id="about"
      className="w-full py-14 sm:py-20"
      aria-labelledby="about-heading"
    >
      <div className="mx-auto w-full max-w-5xl px-6 sm:px-10 lg:px-16">
        {/* Section header */}
        <div className="mb-10 text-center">
          <h2
            id="about-heading"
            className="text-3xl font-extrabold text-text-main sm:text-4xl"
            style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
          >
            How It Works
          </h2>
          <p className="mt-3 text-text-secondary">
            Acoustic data transfer, explained simply.
          </p>
        </div>

        {/* Features Grid */}
        <div className="grid gap-5 sm:grid-cols-3">
          {features.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-border bg-card-bg p-6 transition-all duration-300 hover:-translate-y-1 hover:border-border-hover hover:shadow-lg hover:shadow-black/20"
            >
              <div
                className={`mb-4 flex h-12 w-12 items-center justify-center rounded-xl border ${f.color}`}
              >
                {f.icon}
              </div>
              <h3
                className="mb-2 text-base font-bold text-text-main"
                style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
              >
                {f.title}
              </h3>
              <p className="text-sm leading-relaxed text-text-secondary">{f.description}</p>
            </div>
          ))}
        </div>

        {/* Warning note */}
        <div className="mt-8 flex items-start gap-3 rounded-xl border border-warning/20 bg-warning/5 p-4">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="mt-0.5 shrink-0 text-warning" aria-hidden>
            <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            <line x1="12" y1="9" x2="12" y2="13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <line x1="12" y1="17" x2="12.01" y2="17" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
          <p className="text-sm leading-relaxed text-text-secondary">
            <span className="font-semibold text-warning">Privacy note:</span> Messages are not
            encrypted and anyone physically nearby can intercept them. Use SONICDROP for
            casual, non-sensitive messages only.
          </p>
        </div>
      </div>
    </section>
  )
}
