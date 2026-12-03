import { WaveformLogoIcon } from './Icons'

export default function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer
      className="mt-auto w-full border-t border-border/50 bg-dark-bg py-8"
      role="contentinfo"
    >
      <div className="mx-auto w-full max-w-5xl px-6 sm:px-10 lg:px-16">
        {/* Top section */}
        <div className="mb-6 flex flex-col items-center gap-4 text-center sm:flex-row sm:justify-between sm:text-left">
          {/* Logo + tagline */}
          <div className="flex flex-col items-center gap-2 sm:items-start">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-primary-light shadow-lg shadow-primary/20">
                <WaveformLogoIcon size={18} className="text-white" />
              </div>
              <span
                className="text-lg font-extrabold tracking-tight text-text-main"
                style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
              >
                SONIC<span className="text-primary">DROP</span>
              </span>
            </div>
            <p className="text-sm text-text-muted">
              No Wi-Fi. No Bluetooth. Just sound.
            </p>
          </div>

          {/* Links */}
          <div className="flex flex-col items-center gap-2 sm:items-end">
            <div className="flex gap-4">
              <a
                href="#hero"
                className="text-sm text-text-secondary transition-colors duration-200 hover:text-text-main"
              >
                Home
              </a>
              <a
                href="#about"
                className="text-sm text-text-secondary transition-colors duration-200 hover:text-text-main"
              >
                About
              </a>
            </div>
            <p className="text-xs text-text-muted">
              A local acoustic transfer demo
            </p>
          </div>
        </div>

        {/* Divider */}
        <div className="mb-6 h-px bg-gradient-to-r from-transparent via-border to-transparent" />

        {/* Bottom section */}
        <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:justify-between">
          <p className="text-xs text-text-muted">
            © {currentYear} SONICDROP. All rights reserved.
          </p>
          <p className="text-xs text-text-muted">
            Messages are not encrypted. Anyone nearby can hear them.
          </p>
        </div>
      </div>
    </footer>
  )
}
