# PowerNexx Ausschreibung

Eigenständiges Werkzeug für Sven Wedler (PowerNexx, Bad Kissingen), damit öffentliche Strom- und Gas-Lieferausschreibungen in Deutschland möglichst weit von selbst laufen: einlesen, bewerten, Nachweise abgleichen, Lieferstellen-Excel und FEG-Entwurf bauen, Preisblatt füllen und vor der rechtsverbindlichen Abgabe stehen bleiben.

Die Oberfläche ist deutsch und duzt dich. Briefe an Auftraggeber und Lieferanten bleiben beim Sie.

## Was du lokal brauchst

- Node.js 22
- PostgreSQL 16 (lokal oder Supabase). `docker compose up -d` startet eine Datenbank, wenn Docker da ist.

```bash
cp .env.example .env
npm install
npx playwright install chromium
npm run setup
npm run dev
```

Die Anwendung liegt auf [http://127.0.0.1:3000](http://127.0.0.1:3000). `npm run setup` legt das Schema an, lädt `data/gesehen.json` als bekannten Bestand, drei Beispielpartner und einen kompletten Beispiel-Durchlauf bis zur Freigabe.

`npm test` prüft Import, Filter, Parser, Eignung, Preisblatt und die Freigabe-Sperre. `npm run import:ted` holt die aktuellen Bekanntmachungen von der TED Search API. Der Worker (`npm run dev` startet ihn mit) stellt denselben Import einmal am Tag in die Job-Queue.

## Ablauf

1. **Einlesen.** Zwei anonyme POST-Abfragen an `https://api.ted.europa.eu/v3/notices/search`: Angebotsfrist und Teilnahmefrist, Deutschland, `form-type=competition`, CPV 09310000, 09123000, 09300000, 65300000, 09120000, 65310000, 65200000. Dazu die Suche auf service.bund.de. PV, Baustrom, Elektroinstallation, Tankkarten und Netzpacht fallen heraus. Dieselbe Verfahrenskennung oder derselbe Auftraggeber mit gleichem Titel und gleicher Frist wird auf die neuere Fassung zusammengezogen. Die ersetzten Nummern aus `gesehen.json` sind der Startbestand.
2. **Bewerten.** Menge (GWh/Jahr), Lieferstellen, Laufzeit, Fragen-, Abgabe- und Bindefrist, Grünstrom, Neuanlagen. Der Fit vergleicht das mit der Partnergrenze von 10 GWh je Energieart und mit der Eignung.
3. **Unterlagen.** Öffentliche Dateien und HTML-Seiten lädt der Adapter `direkt`. Login-Portale sind Stubs und bekommen das Passwort nicht.
4. **Auswerten.** Excel (Lieferstellen, Preisblatt), CSV-Lastgang, PDF und Word.
5. **Anfrage.** Individualanfrage mit Firma, Ansprechpartner, Telefon, E-Mail, Branche, Rechtsform, Hausverwaltung, Lieferstellen, Angebotswünschen. Playwright füllt den lokalen Nachbau und speichert einen Entwurf. Mit `FEG_BASE_URL`, `FEG_USERNAME` und `FEG_PASSWORD` ist derselbe Lauf gegen den echten Workspace konfiguriert und gibt dort nicht verbindlich ab. Alternativ liegt eine E-Mail an den Lieferanten im Entwurf.
6. **Preisblatt.** Arbeitspreis, Grundpreis und Grünstromanteil werden eingetragen. Leere Pflichtfelder, im Beispiel die Unterschrift, stehen rot als `FEHLT`. Eigenerklärungen zu §§ 123/124 GWB, RUS-Sanktionen und den übrigen Nachweisen stehen auf dem zweiten Blatt.
7. **Freigabe.** E-Mail (wenn SMTP steht) und Webhook mit Zusammenfassung und Link. Erst `FREIGEGEBEN` darf den Portal-Adapter aufrufen. Der Demo-Adapter schreibt nur lokal. Stubs senden auch nach der Freigabe nichts.
8. **Überwachen.** Fristen der nächsten sieben Tage, geänderte Bekanntmachungstexte, ablaufende Nachweise, Erinnerung an die Bieterinformation nach § 134 GWB nach einer Abgabe.
9. **Akquise.** Vergabebekanntmachungen (`form-type=result`). Aus Wert und Jahresmenge wird ein grober ct/kWh-Wert gerechnet, wenn beides belastbar ist. Werte unter 100 Euro werden verworfen. Laufzeitenden in den nächsten 18 Monaten werden Leads.
10. **Schnittstelle.** REST unter `/api`, Beschreibung unter `/api/openapi`, Webhooks mit `X-PowerNexx-Signature` (HMAC-SHA256). CSV unter `/api/export/tenders`. Google Sheets nur, wenn `GOOGLE_SHEETS_WEBHOOK_URL` gesetzt ist.

## Architektur

Next.js (App Router) und TypeScript. PostgreSQL über Prisma, damit dieselbe URL auf Supabase zeigt (für Schemaänderungen den direkten Host, Port 5432). Die Job-Queue liegt in der Tabelle `Job`; `scripts/worker.ts` arbeitet sie ab. Es gibt kein Redis.

Fachlogik ohne Oberfläche:

- `src/lib/ted` Search-API, Abbildung, Filter, Dedupe
- `src/lib/bund` HTML von service.bund.de
- `src/lib/eligibility` Extraktion und Abgleich
- `src/lib/score` Fit
- `src/lib/parse` und `src/lib/offer` Excel, PDF, Word, Preisblatt
- `src/lib/feg` Anfrage und Playwright
- `src/lib/portals` Adapter
- `src/lib/approval` Sperre und Freigabe
- `src/lib/acquisition`, `src/lib/monitor`, `src/lib/jobs`

Die Referenz `data/referenz/collect.py` ist das frühere Sammelskript und wird von der Anwendung nicht ausgeführt.

## Portal-Adapter

| ID | Stand | Aufgabe |
| --- | --- | --- |
| `direkt` | fertig | Öffentliche Dateien und eine Ebene Dateilinks aus HTML. Login-Wände werden erkannt. |
| `demo` | fertig | Legt ein freigegebenes Paket nur lokal ab. |
| `vergabe-bayern`, `dtvp`, `evergabe-online`, `enportal`, `subreport`, `meinauftrag`, `evergabe`, `bi-medien` | Stub | Login, Unterlagen aus dem Bieterraum und Abgabe. Die Beschreibung steht in der Oberfläche unter Lieferanten und unter `GET /api/portals`. |

Ein Stub bekommt das entschlüsselte Passwort nicht. `downloadPublic` des direkten Adapters darf eine öffentliche Seite lesen, auch wenn der Upload-Adapter ein Stub ist.

## Zugangsdaten

Portal-Passwörter und das FEG-Passwort liegen nicht im Code. Portal-Zugänge werden mit AES-256-GCM gespeichert. Der Schlüssel ist `CREDENTIALS_KEY` (SHA-256 davon ist der AES-Schlüssel). In der Entwicklung ohne Schlüssel gilt ein fester Dev-Schlüssel, in `NODE_ENV=production` verweigert das Programm das Speichern. Logs und die Audit-Zeile enthalten Portal und Benutzername, nie das Passwort. Die API gibt Zugänge nur als „hinterlegt“ zurück. FEG-Zugangsdaten kommen aus der Umgebung und werden nur im Playwright-Prozess zum Füllen der Felder benutzt.

## Freigabe

`submitPackage` wirft `ApprovalRequiredError`, solange der Status nicht `FREIGEGEBEN` ist, und ruft den Adapter dann nicht auf. `approveByToken` prüft vorher harte Ausschlussgründe (Menge über 10 GWh, Grünstrom nicht darstellbar, Abweichung vom Mustervertrag, anderer nicht erfüllbarer Punkt). Fehlende Nachweise blockieren die Freigabe nicht, sie stehen in der Zusammenfassung und in der Lieferantenanfrage. Ablehnen setzt `ABGELEHNT` und sendet nichts.

## Beispiel-Durchlauf

Nach dem Seed gibt es „Stromlieferung Stadt Musterstadt 2027–2028“ mit Lieferstellen-Excel, Lastgang, Mustervertrag, Preisblatt und einer Freigabe. Der Button auf der Ausschreibung wiederholt den Lauf inklusive Playwright gegen `public/mock-feg.html`. Der Button „Verbindlich absenden“ im Nachbau bleibt deaktiviert.

## Grenzen

- Die TED-Website (XML, PDF) steht hinter einer WAF. Die anonyme Search-API liefert Titel, Beschreibung, Eignungskriterien, Ausschlussgründe, Fristen, Bindefrist, Lose, Werte und Dokument-URLs. Das reicht für Menge und Eignung. Die XML bleibt ein Zusatz, wenn sie erreichbar ist.
- Bieterfragen, der Upload und die Abgabe in vergabe.bayern, DTVP, evergabe-online, enPORTAL, Subreport und den anderen Marktplätzen sind nicht angebunden.
- Der FEG-Nachbau bildet die Felder aus dem Workspace nach (Kunde, Hausverwaltung, Lieferstellen, Angebotswünsche, Prüfen). Er ist nicht der echte Workspace. Ohne gesetzte Zugangsdaten wird nichts dorthin geschickt.
- Die ct/kWh-Ableitung aus einem Zuschlagswert ist ein Überschlag über die ganze Vertragssumme, nicht der Arbeitspreis.
- Drei Lieferanten im Seed sind Beispiele, nicht die 24 Partner.
- Es gibt keine Benutzerkonten. Für einen Server `API_KEY` und `APP_PASSWORD` setzen oder den Dienst nur im Netz der Kanzlei erreichbar machen.

## Deploy (Hetzner, Deutschland)

Eine CX-Instanz in Falkenstein oder Nürnberg, Ubuntu, PostgreSQL auf derselben Maschine oder eine verwaltete Datenbank in der EU.

```bash
sudo useradd --system --create-home --home-dir /opt/powernexx-ausschreibung powernexx
# Code nach /opt/powernexx-ausschreibung, dann:
npm ci
npx playwright install --with-deps chromium
cp .env.example /etc/powernexx-ausschreibung.env
# DATABASE_URL, CREDENTIALS_KEY, APP_PASSWORD, API_KEY, SMTP, FEG setzen
npm run setup
npm run build
sudo cp deploy/powernexx-web.service /etc/systemd/system/
sudo systemctl enable --now powernexx-web
```

`npm run start` fährt Web und Worker zusammen. Caddy oder nginx davor, Zertifikat über den Reverse Proxy. `deploy/Caddyfile.example` zeigt die Zeile. `CREDENTIALS_KEY` nur in der Environment-Datei, Modus 600, Eigentümer der Dienstbenutzer. Postgres-Backups mit `pg_dump` täglich. Die Anwendung schreibt keine Klartext-Passwörter in Journal oder Audit.

Supabase ist möglich: `DATABASE_URL` auf den Postgres-Connection-String setzen. Migrationen über den direkten Host (Port 5432), nicht über den Pooler.

## Tests

```bash
npm test
npm run import:ted
```
