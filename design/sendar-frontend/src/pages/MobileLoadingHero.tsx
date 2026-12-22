import { Check, Mail } from 'lucide-react';
import './MobileLoadingHero.css';

export function MobileLoadingHero() {
  return (
    <main className="mobile-loading-hero">
      <div className="mobile-loading-hero__glow" aria-hidden="true" />

      <header className="mobile-loading-hero__brand">
        <img src="/assets/sendar-loading-logo.png" alt="" />
        <span>Sendar</span>
      </header>

      <section className="mobile-loading-hero__content" aria-labelledby="loading-title">
        <div className="mobile-loading-hero__scene" aria-hidden="true">
          <div className="mobile-loading-hero__halo" />
          <div className="mobile-loading-hero__orbit">
            <i className="mobile-loading-hero__orbit-dot mobile-loading-hero__orbit-dot--blue" />
            <i className="mobile-loading-hero__orbit-dot mobile-loading-hero__orbit-dot--green" />
          </div>
          <div className="mobile-loading-hero__logo">
            <img src="/assets/sendar-loading-logo.png" alt="" />
          </div>
          <div className="mobile-loading-hero__mail-card">
            <Mail size={21} strokeWidth={1.8} />
            <span><i /><i /><i /></span>
          </div>
          <div className="mobile-loading-hero__ready-badge">
            <Check size={14} strokeWidth={2.6} />
          </div>
          <i className="mobile-loading-hero__spark mobile-loading-hero__spark--one" />
          <i className="mobile-loading-hero__spark mobile-loading-hero__spark--two" />
        </div>

        <div className="mobile-loading-hero__copy">
          <p className="mobile-loading-hero__eyebrow">A CLEARER WAY TO CONNECT</p>
          <h1 id="loading-title">Your inbox, <span>in motion.</span></h1>
          <p className="mobile-loading-hero__description">
            We’re getting your Sendar workspace ready.
          </p>
        </div>
      </section>

      <footer className="mobile-loading-hero__status">
        <div className="mobile-loading-hero__status-copy">
          <span role="status" aria-live="polite">Preparing your workspace</span>
          <span className="mobile-loading-hero__ellipsis" aria-hidden="true"><i /><i /><i /></span>
        </div>
        <div
          className="mobile-loading-hero__progress"
          role="progressbar"
          aria-label="Preparing your Sendar workspace"
        >
          <span />
        </div>
        <p>Almost there</p>
      </footer>
    </main>
  );
}
