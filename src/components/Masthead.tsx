// The skip link moves focus by hand: a plain "#main" href would change the
// hash, and the hash is this app's router.
function skipToMain(e: React.MouseEvent) {
  e.preventDefault();
  const main = document.getElementById("main");
  if (!main) return;
  main.setAttribute("tabindex", "-1");
  main.focus();
}

export function Masthead({ children }: { children?: React.ReactNode }) {
  return (
    <header className="masthead">
      <a className="skip" href="#main" onClick={skipToMain}>
        Skip to content
      </a>
      <div className="wrap">
        <a className="brand" href="#/" aria-label="SpeakUp Coach, home">
          <span className="brand-word">
            Speak<i>Up</i>
          </span>
          <span className="brand-tag">Coach</span>
        </a>
        <nav aria-label="Main">{children}</nav>
      </div>
    </header>
  );
}
