import { useEffect, useRef } from "react";
import {
  ArrowRight,
  Archive,
  Command,
  Users,
  Inbox,
  Mail,
  MessageSquare,
  Moon,
  ShieldCheck,
  Tags,
  Trash2,
} from "lucide-react";
import { Avatar, Brand, LegalLinks } from "./UI";
import { mobileConversations } from "./illustrativeData";
import "./landing.css";

const faqs = [
  [
    "Is Sendar free?",
    "Access is currently free. Subscriptions may come later, and their terms will be shown before you subscribe.",
  ],
  [
    "Is Sendar affiliated with Google?",
    "No. Sendar is an independent service. It works with the Gmail accounts you choose to connect.",
  ],
  [
    "Does Sendar send bulk campaigns?",
    "Not in this release. Sendar is for reading, organizing and replying, and for writing to contacts one message at a time.",
  ],
  [
    "Can I delete my data?",
    "Yes. Open Settings, then Account security, then Delete account. Emails already in Gmail are not removed.",
  ],
  [
    "Why is Gmail access limited right now?",
    "Gmail connection and mail actions are available to designated review accounts while Google verification is pending.",
  ],
];

function LearnLink({
  href,
  children = "Learn more",
}: {
  href: string;
  children?: string;
}) {
  return (
    <a className="landing-link" href={href}>
      {children}
      <ArrowRight size={17} aria-hidden="true" />
    </a>
  );
}

function ProductWindow() {
  return (
    <div
      className="product-window"
      aria-label="Illustrative Sendar inbox with sample conversations"
    >
      <div className="product-sidebar">
        {[
          [Inbox, "Inbox"],
          [Users, "Contacts"],
          [Archive, "Archive"],
          [Mail, "Accounts"],
          [Moon, "Settings"],
        ].map(([Icon, label], index) => {
          const ItemIcon = Icon as typeof Inbox;
          return (
            <div
              className={`product-nav ${index === 0 ? "selected" : ""}`}
              key={String(label)}
            >
              <span className={`product-icon product-icon-${index}`}>
                <ItemIcon size={15} />
              </span>
              {String(label)}
            </div>
          );
        })}
        <small className="sample-caption">Illustrative sample data</small>
      </div>
      <div className="product-threads">
        {mobileConversations.map((person, index) => (
          <div className="product-thread" key={person.id}>
            <Avatar name={person.name} index={index} />
            <div>
              <strong>{person.name}</strong>
              <small>
                {person.subject}
                <br />
                {person.preview}
              </small>
            </div>
          </div>
        ))}
      </div>
      <div className="product-message">
        <h3>June project handoff</h3>
        <small>From Mira Patel · to you@gmail.com</small>
        <p>
          Hi team, the draft is ready for review. Let me know what you would
          like to change before Friday, and I will fold everything into one
          version.
        </p>
      </div>
    </div>
  );
}

export function Landing() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let cancelled = false;
    // Marketing-only code: none of GSAP or Lenis enters the workspace chunk.
    void Promise.all([
      import("gsap"),
      import("gsap/ScrollTrigger"),
      import("gsap/SplitText"),
      import("lenis"),
    ]).then(
      ([{ gsap }, { ScrollTrigger }, { SplitText }, { default: Lenis }]) => {
        if (cancelled || !root.current) return;
        gsap.registerPlugin(ScrollTrigger, SplitText);
        const match = gsap.matchMedia();
        match.add("(prefers-reduced-motion: no-preference)", () => {
          const context = gsap.context(() => {
            const split = SplitText.create(".hero-title", {
              type: "lines",
              mask: "lines",
              autoSplit: true,
              onSplit: (self) =>
                gsap.from(self.lines, {
                  yPercent: 105,
                  opacity: 0,
                  duration: 0.85,
                  stagger: 0.12,
                  ease: "expo.out",
                }),
            });
            gsap.from(".hero-copy, .hero-actions", {
              y: 16,
              opacity: 0,
              duration: 0.8,
              delay: 0.3,
              stagger: 0.12,
              ease: "expo.out",
            });
            gsap.from(".product-window", {
              y: 60,
              rotationX: 6,
              opacity: 0,
              duration: 1,
              delay: 0.3,
              ease: "expo.out",
            });
            gsap.to(".hero-aura", {
              x: 60,
              y: -30,
              scale: 1.12,
              duration: 8,
              yoyo: true,
              repeat: -1,
              ease: "sine.inOut",
            });
            gsap.utils
              .toArray<HTMLElement>("[data-reveal]")
              .forEach((section) =>
                gsap.from(section, {
                  y: 32,
                  opacity: 0,
                  duration: 0.8,
                  ease: "expo.out",
                  scrollTrigger: {
                    trigger: section,
                    start: "top 90%",
                    once: true,
                  },
                }),
              );
            const steps = gsap.utils.toArray<HTMLElement>(".how-step");
            gsap.from(steps, {
              y: 26,
              opacity: 0.3,
              stagger: 0.2,
              ease: "expo.out",
              scrollTrigger: {
                trigger: ".how-section",
                start: "top 30%",
                end: "+=360",
                scrub: 0.7,
                pin: window.innerWidth > 900,
                invalidateOnRefresh: true,
              },
            });
            return () => split.revert();
          }, root);
          const lenis = new Lenis({
            duration: 0.8,
            smoothWheel: true,
            anchors: true,
          });
          const tick = (time: number) => lenis.raf(time * 1000);
          gsap.ticker.add(tick);
          lenis.on("scroll", ScrollTrigger.update);
          return () => {
            gsap.ticker.remove(tick);
            lenis.destroy();
            context.revert();
          };
        });
        dispose = () => match.revert();
      },
    );
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return (
    <div
      className="landing"
      data-design-source="Landing page-html.zip"
      ref={root}
    >
      <a className="skip-link" href="#landing-main">
        Skip to content
      </a>
      <header className="landing-nav">
        <Brand />
        <nav aria-label="Product">
          <a href="#overview">Overview</a>
          <a href="#inbox">Inbox</a>
          <a href="#contacts">Contacts</a>
          <a href="#security">Security</a>
          <a href="mailto:support.sendar@gmail.com">Support</a>
        </nav>
        <a href="/sendar/signin">Sign in</a>
      </header>
      <main id="landing-main">
        <section className="landing-hero" id="overview">
          <div className="hero-aura" aria-hidden="true" />
          <div className="hero-label">
            <Brand />
          </div>
          <h1 className="hero-title">
            All your Gmail.
            <br />
            <span>One calm place.</span>
          </h1>
          <p className="hero-copy">
            Read and reply across every inbox you connect, and keep your
            contacts within reach.
          </p>
          <div className="hero-actions">
            <a className="landing-cta" href="/sendar/signup">
              Get started
            </a>
            <LearnLink href="/sendar/signin" children="Sign in" />
          </div>
          <ProductWindow />
        </section>
        <div className="landing-twins">
          <section className="landing-tile" data-reveal>
            <h2>One inbox.</h2>
            <p>
              Every Gmail account you connect,
              <br />
              read and answered in one place.
            </p>
            <LearnLink href="#inbox" />
            <div className="mini-mailboxes">
              {["work@gmail.com", "studio@gmail.com", "hello@gmail.com"].map(
                (email, index) => (
                  <div className="mini-row" key={email}>
                    <span className={`google-disc google-disc-${index}`}>
                      G
                    </span>
                    <div>
                      <strong>{email}</strong>
                      <small>
                        {
                          [
                            "Connected · synced just now",
                            "Connected · 2 unread",
                            "Connected · synced 5 min ago",
                          ][index]
                        }
                      </small>
                    </div>
                  </div>
                ),
              )}
            </div>
          </section>
          <section className="landing-tile landing-dark" data-reveal>
            <h2>
              Contacts,
              <br />
              within reach.
            </h2>
            <p>
              Save people once, then write to them
              <br />
              from any connected mailbox.
            </p>
            <LearnLink href="#contacts" />
            <div className="contact-fan">
              {mobileConversations.map((p, i) => (
                <Avatar key={p.id} name={p.name} index={i} />
              ))}
            </div>
            <div className="mini-contact">
              <strong>Mira Patel</strong>
              <small>mira@example.com</small>
              <a href="/sendar/signin">Compose message</a>
            </div>
          </section>
        </div>
        <section className="landing-statement" data-reveal>
          <p>
            Your mailboxes, your conversations,
            <br />
            your contacts.{" "}
            <span>
              Sendar keeps them
              <br className="desktop-break" /> together, so nothing gets lost
              <br className="desktop-break" /> between accounts.
            </span>
          </p>
        </section>
        <section
          className="landing-section landing-dark how-section"
          id="how-it-works"
        >
          <div data-reveal>
            <h2 className="landing-heading centered">
              Up and running
              <br />
              in three steps.
            </h2>
            <p className="landing-lead centered">
              No setup call. No spreadsheet. Just your mailboxes.
            </p>
          </div>
          <div className="how-grid">
            {[
              [
                "Connect a Gmail account",
                "Add each inbox you want in one place. Credentials are encrypted and belong only to your workspace.",
              ],
              [
                "Sync your conversations",
                "Pull in recent replies, including messages you sent from Gmail or your phone.",
              ],
              [
                "Read and reply",
                "Reply from the mailbox a conversation arrived in, tag it, archive it, or move it to Trash.",
              ],
            ].map(([title, text], i) => (
              <div className="how-step" key={title}>
                <span className={`step-number step-${i}`}>{i + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </section>
        <section className="landing-section feature-section" id="inbox">
          <div className="feature-copy" data-reveal>
            <h2 className="landing-heading">
              Every conversation.
              <br />
              One inbox.
            </h2>
            <p className="landing-lead">
              Read and reply across all the Gmail accounts you connect. Sync to
              pull in new replies, including ones you sent from Gmail or your
              phone.
            </p>
            <LearnLink href="/sendar/signin" children="Sign in to try it" />
          </div>
          <div className="feature-visual inbox-visual" data-reveal>
            <div className="mini-card">
              {[
                ["Chidi Okafor", "Thanks, that works for me.", "Interested"],
                ["Amara Bello", "Can we move this to Friday?", "Needs reply"],
                ["Tunde Adeyemi", "Do you ship to Abuja?", "Follow-up"],
              ].map(([name, msg, tag], i) => (
                <div className="mini-row" key={name}>
                  <Avatar name={name} index={i} />
                  <div>
                    <strong>{name}</strong>
                    <small>{msg}</small>
                  </div>
                  <span className={`landing-tag tag-${i}`}>{tag}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section
          className="landing-section feature-section landing-dark reverse"
          id="contacts"
        >
          <div className="feature-copy" data-reveal>
            <h2 className="landing-heading">
              People you know,
              <br />a click away.
            </h2>
            <p className="landing-lead">
              Add contacts one at a time and write to them from any connected
              mailbox. Adding a contact never sends an email or subscribes them
              to anything.
            </p>
            <LearnLink href="/sendar/signin" children="Sign in to try it" />
          </div>
          <div className="feature-visual contacts-visual" data-reveal>
            <div className="mini-card">
              {[
                ["Ngozi Eze", "ngozi@example.com"],
                ["Chidi Okafor", "chidi@example.com"],
                ["Amara Bello", "amara@example.com"],
              ].map(([name, email], i) => (
                <div className="mini-row" key={name}>
                  <Avatar name={name} index={i} />
                  <div>
                    <strong>{name}</strong>
                    <small>{email}</small>
                  </div>
                  <a href="/sendar/signin">Message</a>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="landing-section feature-section">
          <div className="feature-copy" data-reveal>
            <h2 className="landing-heading">
              Your mailboxes,
              <br />
              in your hands.
            </h2>
            <p className="landing-lead">
              Connect or disconnect each Gmail account whenever you like, check
              account health at a glance, and set how many messages each mailbox
              may send.
            </p>
            <LearnLink href="/sendar/signin" children="Sign in to try it" />
          </div>
          <div className="feature-visual accounts-visual" data-reveal>
            <div className="mini-card">
              {["ada@example.com", "work@example.com", "shop@example.com"].map(
                (email, i) => (
                  <div className="mini-row" key={email}>
                    <Avatar name="Account Owner" index={i} />
                    <div>
                      <strong>{email}</strong>
                      <small>
                        {
                          [
                            "Last sync 09:41 · 6 of 40 sent",
                            "Last sync 09:38 · 2 of 40 sent",
                            "Reconnect needed",
                          ][i]
                        }
                      </small>
                    </div>
                    <span
                      className={`landing-tag ${i === 2 ? "tag-2" : "tag-0"}`}
                    >
                      {i === 2 ? "Attention" : "Healthy"}
                    </span>
                  </div>
                ),
              )}
            </div>
          </div>
        </section>
        <section className="landing-section details-section">
          <h2 className="landing-heading centered" data-reveal>
            Small things,
            <br />
            done properly.
          </h2>
          <div className="details-grid">
            {[
              [
                Command,
                "Jump anywhere",
                "Press ⌘K to open any page of your workspace without lifting your hands.",
              ],
              [
                Tags,
                "Tags",
                "Mark conversations Needs reply, Interested or Follow-up.",
              ],
              [
                Trash2,
                "Archive and Trash",
                "Tidy up with archive, or move to Gmail Trash after you confirm.",
              ],
              [
                MessageSquare,
                "Sent from anywhere",
                "Replies sent from Gmail or your phone appear after a sync.",
              ],
              [
                Moon,
                "Light and dark",
                "Switch appearance whenever you like. Sendar remembers your choice.",
              ],
              [
                Mail,
                "Free to use",
                "Access is currently free. No payment is collected.",
              ],
            ].map(([Icon, title, text], i) => {
              const DetailIcon = Icon as typeof Mail;
              return (
                <div
                  className={`detail-tile detail-${i}`}
                  data-reveal
                  key={String(title)}
                >
                  <DetailIcon size={28} strokeWidth={1.5} />
                  <h3>{String(title)}</h3>
                  <p>{String(text)}</p>
                </div>
              );
            })}
          </div>
        </section>
        <section
          className="privacy-section landing-dark"
          id="security"
          data-reveal
        >
          <ShieldCheck size={44} strokeWidth={1.2} />
          <h2>Private by design.</h2>
          <p>
            Sendar asks for your Sendar password, never your Google password.
            Your workspace stays separate from everyone else’s.
          </p>
          <div className="privacy-grid">
            {[
              ["Separate workspaces", "Your profile is yours alone."],
              ["Your own password", "Not a Google credential."],
              ["Disconnect any time", "You stay in control."],
            ].map(([title, text]) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </section>
        <section className="landing-section faq-section" data-reveal>
          <h2 className="landing-heading centered">Questions, answered.</h2>
          <div className="faq-list">
            {faqs.map(([q, answer]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="landing-final" data-reveal>
          <h2>
            Bring your inboxes
            <br />
            together.
          </h2>
          <p>
            Create a free account and connect your first Gmail mailbox in
            minutes.
          </p>
          <a className="landing-cta" href="/sendar/signup">
            Create your account
          </a>
        </section>
      </main>
      <footer className="landing-footer">
        <p>
          Access is currently free. Gmail connection and mail actions are
          available to designated review accounts while Google verification is
          pending.
        </p>
        <p>
          Sendar is an independent service and is not affiliated with Google.
        </p>
        <div className="footer-columns">
          <div>
            <h3>Product</h3>
            <a href="#overview">Overview</a>
            <a href="#inbox">Inbox</a>
            <a href="#contacts">Contacts</a>
          </div>
          <div>
            <h3>Account</h3>
            <a href="/sendar/signin">Sign in</a>
            <a href="/sendar/signup">Create account</a>
            <a href="/sendar/about">About and account safety</a>
          </div>
          <div>
            <h3>Legal</h3>
            <a href="/sendar/privacy">Privacy Policy</a>
            <a href="/sendar/terms">Terms of Service</a>
            <a href="/sendar/delete-account">Account deletion</a>
          </div>
          <div>
            <h3>Support</h3>
            <a href="mailto:support.sendar@gmail.com">
              support.sendar@gmail.com
            </a>
          </div>
        </div>
        <div className="footer-bottom">
          <Brand />
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}
