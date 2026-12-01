import {SendarLogo} from './components/SendarShell';

export function LandingPage(){
 return <div className="min-h-screen bg-white text-slate-900">
  <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-6 sm:px-10">
   <a href="/" aria-label="Sendar home"><SendarLogo/></a>
   <a href="/sendar/signin" className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-semibold hover:bg-slate-50">Sign in</a>
  </header>
  <main className="mx-auto max-w-6xl px-6 pb-16 pt-12 sm:px-10 sm:pt-20">
   <section className="max-w-3xl">
    <p className="mb-5 text-sm font-semibold text-blue-700">Your Gmail workspace</p>
    <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">Your Gmail accounts.<br/><span className="text-[#1237e8]">Together in one place.</span></h1>
    <p className="mt-6 max-w-2xl text-lg leading-8 text-slate-600">Sendar helps you manage your connected Gmail accounts from one interface. Add your contacts, find conversations easily, and read and reply from one private workspace.</p>
    <div className="mt-8 flex flex-wrap gap-3">
     <a href="/sendar/signup" className="inline-flex min-h-12 items-center rounded-xl bg-[#1237e8] px-6 py-3 font-semibold text-white hover:bg-blue-800">Get started</a>
     <a href="/sendar/signin" className="inline-flex min-h-12 items-center rounded-xl border border-slate-200 px-6 py-3 font-semibold hover:bg-slate-50">Open your workspace</a>
    </div>
   </section>
   <section aria-label="What you can do with Sendar" className="mt-14 grid gap-5 sm:grid-cols-3">
    {[
     ['One inbox','Read and reply to conversations across the Gmail accounts you connect.'],
     ['Contacts, within reach','Add contacts and compose individual messages from a connected mailbox.'],
     ['Mailboxes, under your control','Connect or disconnect Gmail accounts and keep conversations organized with read, archive and Trash actions.']
    ].map(([title,body])=><article key={title} className="rounded-2xl border border-slate-200 bg-slate-50 p-6"><h2 className="text-lg font-semibold">{title}</h2><p className="mt-3 leading-7 text-slate-600">{body}</p></article>)}
   </section>
   <p className="mt-8 max-w-3xl text-sm leading-6 text-slate-500">Access is currently free. Gmail connection and mail actions are available to designated review accounts while Google verification is pending. Sendar is an independent service and is not affiliated with Google.</p>
  </main>
  <footer className="border-t border-slate-200">
   <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-5 px-6 py-7 text-sm text-slate-600 sm:px-10">
    <span>Sendar</span>
    <nav aria-label="Legal and support" className="flex flex-wrap gap-x-6 gap-y-3">
     <a className="hover:text-blue-700" href="/privacy">Privacy Policy</a>
     <a className="hover:text-blue-700" href="/terms">Terms of Service</a>
     <a className="hover:text-blue-700" href="/delete-account">Account deletion</a>
     <a className="hover:text-blue-700" href="mailto:support.sendar@gmail.com">Support</a>
    </nav>
   </div>
  </footer>
 </div>;
}
