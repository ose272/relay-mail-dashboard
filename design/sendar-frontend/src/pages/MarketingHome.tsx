import {
  Activity,
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  CircleHelp,
  FileText,
  Inbox,
  Mail,
  Menu,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Users
} from 'lucide-react';
import {Link} from 'react-router-dom';
import './MarketingHome.css';

const conversations = [
  {name: 'Maya Chen', subject: 'Autumn collection feedback', preview: 'Thanks, Alex. Thursday works for us.', time: '10:42', mailbox: 'Studio', active: true},
  {name: 'Noah Patel', subject: 'Partnership ideas for the new year', preview: "I'd love to hear more about your plans.", time: '10:18', mailbox: 'Partnerships'},
  {name: 'Elena Brooks', subject: 'Your onboarding checklist', preview: "We're all set for the walkthrough.", time: '09:45', mailbox: 'Support'},
  {name: 'Theo Rivera', subject: 'Re: Project brief', preview: 'The updated brief looks great.', time: 'Yesterday', mailbox: 'Studio'},
  {name: 'Iris Laurent', subject: 'A quick follow-up', preview: 'Thanks for sharing the details.', time: 'Yesterday', mailbox: 'Partnerships'},
  {name: 'Luca Bennett', subject: 'December planning', preview: 'Could we move our check-in to Friday?', time: 'Mon', mailbox: 'Studio'},
  {name: 'Sofia Reed', subject: 'Re: Welcome to Forma', preview: 'Looking forward to working together.', time: 'Mon', mailbox: 'Support'}
];

const benefits = [
  {icon: Inbox, title: 'One inbox, every mailbox', body: 'Read, search, and reply across authorized accounts. Keep every sender identity clear.'},
  {icon: Users, title: 'People, not spreadsheets', body: 'Organize contacts, record permission, and keep the history behind every relationship.'},
  {icon: ShieldCheck, title: 'A healthier way to send', body: 'See mailbox status, provider capacity, and the next best action before a problem grows.'}
];

const steps = [
  {number: '01', title: 'Connect your mailbox', body: "Authorize an account you own or manage using Google's secure consent flow."},
  {number: '02', title: 'Bring context together', body: 'Add contacts, record permission, and see each conversation as a clear timeline.'},
  {number: '03', title: 'Reply with confidence', body: 'Choose your sender, compose your response, and stay on top of what happens next.'}
];

const trustPoints = [
  {title: 'Permission-led access', body: 'Connect only mailboxes you own or are explicitly authorized to manage.'},
  {title: 'No mailbox passwords', body: 'Connect through Google authorization. Sendar never asks for or stores mailbox passwords.'},
  {title: 'Control stays with you', body: 'Review connections, adjust tracking, disconnect a mailbox, or request account deletion.'}
];

function ProductPreview({logoPath='/assets/sendar-loading-logo.png'}:{logoPath?:string}) {
  return <div className="landing-preview" aria-label="Preview of the Sendar unified inbox">
    <aside className="landing-preview-sidebar">
      <a href="/" className="landing-logo"><img src={logoPath} alt=""/><strong>Sendar</strong></a>
      <div className="landing-workspace-switch">Forma studio <ChevronRight size={14}/></div>
      <nav aria-label="Workspace preview">
        <span><Activity size={15}/>Overview</span>
        <span className="is-current"><Inbox size={15}/>Inbox</span>
        <span><Users size={15}/>Contacts</span>
        <span><FileText size={15}/>Drafts</span>
        <span><Mail size={15}/>Connected accounts</span>
        <span><Send size={15}/>Sending</span>
        <span><Activity size={15}/>Analytics</span>
        <span><Bell size={15}/>Notifications</span>
        <span><Settings size={15}/>Settings</span>
      </nav>
      <div className="landing-health"><ShieldCheck size={16}/><strong>All systems healthy</strong><small>3 mailboxes connected</small></div>
      <div className="landing-admin"><span>Alex Morgan</span><small>Workspace admin</small></div>
    </aside>
    <div className="landing-preview-main">
      <header className="landing-preview-topbar"><span>Workspace / Inbox</span><div><span className="landing-global-search"><Search size={14}/>Search anything...</span><Bell size={16}/></div></header>
      <div className="landing-inbox-heading"><div><h3>All your conversations</h3><p>Every mailbox. One clear conversation.</p></div><span className="landing-compose">Compose</span></div>
      <div className="landing-inbox-tools">
        <span className="landing-conversation-search"><Search size={14}/>Search conversations</span>
        <span>All mailboxes</span>
        <span>Spam replies: off</span>
        <small>Last synced 1 min ago</small>
      </div>
      <div className="landing-filters"><b>All 128</b><span>Unread 24</span><span className="landing-mobile-more">More</span><span>Starred</span><span>Archived</span><span>Spam</span><span>Needs review 3</span></div>
      <div className="landing-conversation-layout">
        <div className="landing-conversation-list">
          {conversations.map((conversation) => <article className={conversation.active ? 'landing-conversation active' : 'landing-conversation'} key={conversation.name}>
            <time>{conversation.time}</time>
            <strong>{conversation.name}</strong>
            <b>{conversation.subject}</b>
            <p>{conversation.preview}</p>
            <small>{conversation.mailbox} · {conversation.active ? '2 messages' : '1 message'}</small>
          </article>)}
        </div>
        <div className="landing-thread">
          <div className="landing-thread-heading"><strong>Autumn collection feedback</strong><div><span>Studio</span><span>Consent recorded</span><small>2 messages</small></div></div>
          <div className="landing-message outgoing"><small>You · Alex Morgan <time>Today, 09:14</time></small><p>Hi Maya,</p><p>Thank you for taking a look at the autumn collection. I'd love to hear what stood out to you. Would Thursday at 11 work for a quick catch-up?</p><p>Best,<br/>Alex</p></div>
          <div className="landing-message"><small>Maya Chen · Received <time>Today, 10:42</time></small><p>Hi Alex,</p><p>The material palette looks wonderful. Thursday at 11 works for us. Could you send a short agenda ahead of our conversation?</p><p>Thanks,<br/>Maya</p></div>
          <div className="landing-reply"><small>Reply from <span>studio@forma.example</span></small><p>Of course, Maya. I'll share an agenda this afternoon.</p><p>Looking forward to our conversation on Thursday.</p><span className="landing-send-reply">Send reply</span><small>Draft saved just now</small></div>
        </div>
      </div>
      <nav className="landing-mobile-nav" aria-label="Mobile workspace preview">
        <span><Activity size={15}/>Overview</span>
        <span className="is-current"><Inbox size={15}/>Inbox</span>
        <span><Users size={15}/>Contacts</span>
        <span><Menu size={15}/>More</span>
      </nav>
    </div>
  </div>;
}

export function MarketingHome({hosted=false}:{hosted?:boolean}={}) {
  const signInPath=hosted?'/sendar/signin':'/auth/sign-in';
  const signUpPath=hosted?'/sendar/signup':'/auth/create-account';
  const logoPath=hosted?'/sendar/assets/sendar-loading-logo.png':'/assets/sendar-loading-logo.png';
  return <main className="marketing-page">
    <header className="landing-nav">
      <a href="/" className="landing-logo" aria-label="Sendar home"><img src={logoPath} alt=""/><strong>Sendar</strong></a>
      <nav aria-label="Main navigation"><a href="#product">Product</a><a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#security">Security</a><a href="#pricing">Pricing</a></nav>
      <div className="landing-nav-actions"><a href={signInPath}>Log in</a><a className="landing-button primary" href={signUpPath}>Get started <ArrowRight size={15}/></a></div>
    </header>
    <section className="landing-hero">
      <div className="landing-hero-copy">
        <span className="landing-eyebrow">LESS SWITCHING. MORE CONNECTION.</span>
        <h1>Every inbox.<br/>One place to focus.</h1>
        <p>Bring your authorized Gmail accounts, contacts, and conversations together. A calmer workspace for the way your business connects.</p>
        <div className="landing-actions">
          <a className="landing-button primary" href={signUpPath}>Create an account <ArrowRight size={16}/></a>
          <a className="landing-button" href={signInPath}>Sign in</a>
        </div>
        <small className="landing-permission-note">Connect only mailboxes you own or are authorized to manage.</small>
      </div>
      <div className="landing-mailboxes" aria-label="Example connected mailboxes">
        <article><Mail size={18}/><strong>Studio</strong><span>studio@forma.example</span><small>Connected securely <Check size={13}/></small></article>
        <article className="featured"><img src={logoPath} alt=""/><strong>Sendar</strong><span>One unified workspace</span><small>All caught up <Check size={13}/></small></article>
        <article><Mail size={18}/><strong>Support</strong><span>support@forma.example</span><small>Connected securely <Check size={13}/></small></article>
      </div>
    </section>

    <section className="landing-product" id="product">
      <p className="landing-kicker">ONE WORKSPACE. THE WHOLE CONVERSATION.</p>
      <ProductPreview logoPath={logoPath}/>
    </section>

    <section className="landing-section landing-benefits" id="features">
      <div className="landing-section-heading"><span className="landing-eyebrow">BUILT FOR FOCUS</span><h2>Everything connected.<br/>Nothing in the way.</h2><p>Your team's conversations deserve more than another open tab.</p></div>
      <div className="landing-benefit-grid">{benefits.map(({icon: Icon, title, body}) => <article key={title}><Icon size={20}/><h3>{title}</h3><p>{body}</p></article>)}</div>
    </section>

    <section className="landing-section landing-steps" id="how-it-works">
      <div className="landing-section-heading"><span className="landing-eyebrow">HOW IT WORKS</span><h2>From scattered to settled.</h2><p>A simpler workflow in three considered steps.</p></div>
      <div className="landing-step-grid">{steps.map((step) => <article key={step.number}><strong>{step.number}</strong><h3>{step.title}</h3><p>{step.body}</p></article>)}</div>
    </section>

    <section className="landing-section landing-trust" id="security">
      <div className="landing-section-heading"><span className="landing-eyebrow">YOUR TRUST COMES FIRST</span><h2>Your mailboxes. Your permission.<br/>Your control.</h2><p>Designed around deliberate access and clear ownership—not shortcuts.</p></div>
      <div className="landing-trust-grid">{trustPoints.map((point) => <article key={point.title}><ShieldCheck size={18}/><h3>{point.title}</h3><p>{point.body}</p></article>)}</div>
      <small className="landing-google-note">Sendar is an independent product and is not affiliated with or endorsed by Google.</small>
    </section>

    <section className="landing-section landing-pricing" id="pricing">
      <div className="landing-section-heading"><span className="landing-eyebrow">A PLAN FOR A CALMER WORKDAY.</span><h2>More room for the work that matters.</h2><p>Pricing is being finalized. No payment details are required for this design preview.</p></div>
      <article className="landing-plan"><img src={logoPath} alt=""/><div><strong>Sendar workspace</strong><p>Bring your mailboxes, people, and conversations into one place.</p></div><a className="landing-button primary" href={signUpPath}>Get started <ArrowRight size={16}/></a></article>
    </section>

    <section className="landing-section landing-faq">
      <div className="landing-section-heading"><span className="landing-eyebrow">FREQUENTLY ASKED QUESTIONS</span><h2>A little support goes a long way.</h2></div>
      <div className="landing-faq-list">
        <details><summary>Which mailboxes can I connect?<CircleHelp size={17}/></summary><p>Connect Google mailboxes you own or are explicitly authorized to manage.</p></details>
        <details><summary>Does Sendar store my mailbox password?<CircleHelp size={17}/></summary><p>No. Mailboxes are connected through Google's authorization flow; Sendar does not ask for mailbox passwords.</p></details>
        <details><summary>Can I disconnect a mailbox later?<CircleHelp size={17}/></summary><p>You stay in control of your connections and can review or disconnect a mailbox from your workspace settings.</p></details>
      </div>
    </section>

    <footer className="landing-footer">
      <a href="/" className="landing-logo"><img src={logoPath} alt=""/><strong>Sendar</strong></a>
      <span>A calmer way to work with email.</span>
      <nav aria-label="Legal"><a href="/legal/privacy">Privacy</a><a href="/legal/terms">Terms</a><a href="/legal/account-deletion">Account deletion</a></nav>
    </footer>
  </main>;
}
