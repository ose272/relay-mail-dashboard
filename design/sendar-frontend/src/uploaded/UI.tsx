import mark from "../assets/uploaded-sendar-mark.png";
export function Brand() {
  return (
    <a className="uploaded-brand brand" href="/" aria-label="Sendar home">
      <img src={mark} width={32} height={32} alt="" />
      <span>Sendar</span>
    </a>
  );
}
export function Avatar({ name, index = 0 }: { name: string; index?: number }) {
  return (
    <span className={`avatar avatar-${index % 4}`} aria-hidden="true">
      {name
        .split(" ")
        .map((part) => part[0])
        .slice(0, 2)
        .join("")}
    </span>
  );
}
export function LegalLinks() {
  return (
    <nav className="legal-links" aria-label="Legal and support">
      <a href="/sendar/privacy">Privacy</a>
      <a href="/sendar/terms">Terms</a>
      <a href="/sendar/delete-account">Account deletion</a>
      <a href="mailto:support.sendar@gmail.com">Support</a>
    </nav>
  );
}
