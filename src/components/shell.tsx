import Link from "next/link";
import { COMPANY } from "@/lib/company";

const LINKS = [
  ["/", "Übersicht"],
  ["/ausschreibungen", "Ausschreibungen"],
  ["/nachweise", "Nachweise"],
  ["/lieferanten", "Lieferanten"],
  ["/akquise", "Akquise"],
  ["/ueberwachung", "Fristen"],
  ["/einstellungen", "Einstellungen"],
];

export function Shell({ current, children }: { current: string; children: React.ReactNode }) {
  return (
    <div className="app">
      <aside className="side">
        <div className="brand">
          <div className="mark">⚡</div>
          <div>
            <strong>PowerNexx</strong>
            <span>Ausschreibung</span>
          </div>
        </div>
        <nav>
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className={current === href ? "active" : ""}>
              {label}
            </Link>
          ))}
        </nav>
        <footer>
          {COMPANY.person}
          <br />
          {COMPANY.street}
          <br />
          {COMPANY.postcode} {COMPANY.city}
          <br />
          {COMPANY.phone}
        </footer>
      </aside>
      <main>{children}</main>
    </div>
  );
}
