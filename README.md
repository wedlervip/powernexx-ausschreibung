# PowerNexx Ausschreibung

Eigenständiges Werkzeug für Sven Wedler (PowerNexx, Bad Kissingen), damit öffentliche Strom- und Gas-Lieferausschreibungen in der EU und national möglichst weit von selbst laufen: einlesen, bewerten, Nachweise abgleichen, FEG-Entwurf und Fragenkatalog bauen, Preisblatt füllen und vor der rechtsverbindlichen Abgabe stehen bleiben.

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

1. **Einlesen.** Zwei anonyme POST-Abfragen an `https://api.ted.europa.eu/v3/notices/search` für alle EU-27-Länder: Angebotsfrist und Teilnahmefrist, `form-type=competition`, CPV 09310000, 09123000, 09300000, 65300000, 09120000, 65310000, 65200000. Dazu nationale deutsche Verfahren von service.bund.de. Andere nationale Portale (auftrag.at, BOAMP, TenderNed, PLACE) sind als Stub benannt, EU-weite Bekanntmachungen dieser Länder kommen über TED. PV, Baustrom, Elektroinstallation, Tankkarten und Netzpacht fallen heraus. Dieselbe Verfahrenskennung oder derselbe Auftraggeber mit gleichem Titel und gleicher Frist wird auf die neuere Fassung zusammengezogen. Die ersetzten Nummern aus `gesehen.json` sind der Startbestand.
2. **Bewerten.** Menge (GWh/Jahr), Lieferstellen, Laufzeit, Fragen-, Abgabe- und Bindefrist, Grünstrom, Neuanlagen. Der Fit vergleicht das mit der Partnergrenze von 10 GWh je Energieart und mit der Eignung.
3. **Unterlagen.** Öffentliche Dateien und HTML-Seiten lädt der Adapter `direkt`. Login-Portale sind Stubs und bekommen das Passwort nicht.
4. **Auswerten.** Excel (Lieferstellen, Preisblatt), CSV-Lastgang, PDF und Word.
5. **Anfrage und Fragenkatalog.** Für jede passende Ausschreibung liegen ein Individualanfrage-Entwurf (Firma, Ansprechpartner, Telefon, E-Mail, Branche, Rechtsform, Hausverwaltung, Lieferstellen, Angebotswünsche) und ein Fragenkatalog an Roman Velovov, rv@feg-energy.de. Der Katalog fragt: welcher Lieferant bietet, wer gibt ab, Preise mit Bindefrist, Nachweise (wo, wie, was), Mustervertrag, Portalzugang, Provision. Antworten trägst du im Formular ein. Sie landen in der Eignungs-Checkliste, im Preisblatt und in der Lieferanten-Bibliothek. E-Mail und PDF lassen sich herunterladen. Es gibt keinen automatischen Versand. Playwright öffnet https://feg.tools/, meldet sich mit `FEG_USERNAME` an, geht auf Tools und dann Individualanfrage Strom & Gas und hält beim Entwurf an. Der Knopf zum Absenden wird nicht gedrückt. Ohne `FEG_PASSWORD` bleibt der Lauf beim lokalen Nachbau, damit kein leerer Login die Anmeldung belastet.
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

Portal-Passwörter und das FEG-Passwort liegen nicht im Code und nicht in Logs. Portal-Zugänge werden mit AES-256-GCM gespeichert. Der Schlüssel ist `CREDENTIALS_KEY` (SHA-256 davon ist der AES-Schlüssel). In der Entwicklung ohne Schlüssel gilt ein fester Dev-Schlüssel, in `NODE_ENV=production` verweigert das Programm das Speichern. Logs und die Audit-Zeile enthalten Portal und Benutzername, nie das Passwort. Die API gibt Zugänge nur als „hinterlegt“ zurück.

FEG ist so hinterlegt:

- `FEG_BASE_URL=https://feg.tools/`
- `FEG_USERNAME=info@powernexx.de`
- `FEG_PASSWORD` nur als Secret in der Umgebung des Servers. Die Variable bleibt in `.env.example` leer. Sie wird nicht committet und nicht ausgegeben. Playwright liest sie erst im Login-Feld `#pin` und schwärzt sie, falls eine Fehlermeldung sie enthalten würde.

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

## Deploy auf Oracle Cloud Free Tier

Der Betrieb läuft auf einer Always-Free-Instanz Ampere A1 in Frankfurt. Ubuntu 24.04, ARM64, Postgres auf derselben Maschine, Node 22, Caddy mit HTTPS, sobald du eine Domain einträgst.

### 1. Konto und Region

Lege auf [cloud.oracle.com](https://cloud.oracle.com) ein kostenloses Konto an. Die Heimatregion wählst du beim Anlegen: **Germany Central (Frankfurt)**. Die Region lässt sich danach nicht mehr ändern. Always Free muss für das Konto aktiv sein.

### 2. Netz

Im VCN brauchst du ein öffentliches Subnetz und ein Internet-Gateway. In der Security List der Subnetz öffnest du eingehend:

- TCP 22 nur von deiner eigenen IP
- TCP 80 und TCP 443 von `0.0.0.0/0`

Die Instanz hat zusätzlich eine lokale iptables-Firewall. `deploy/oracle/firewall.sh` öffnet dort dieselben drei Ports und speichert die Regeln.

### 3. SSH-Schlüssel

Auf deinem Rechner:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/powernexx -C "powernexx-oracle"
```

Den Inhalt von `~/.ssh/powernexx.pub` lädst du im Instanz-Formular hoch. Den privaten Schlüssel lässt du bei dir.

### 4. Instanz

Compute, Instanz erstellen:

- Image: Ubuntu 24.04
- Shape: VM.Standard.A1.Flex (Ampere), 2 OCPU und 12 GB RAM. Bis 4 OCPU und 24 GB, wenn das Always-Free-Kontingent noch frei ist
- Boot-Volume etwa 50 GB
- Öffentliche IPv4-Adresse
- Cloud-init: den Inhalt von `deploy/oracle/cloud-init.yaml` ins Feld User data. Dort stehen keine Passwörter

### 5. Einloggen und Secrets

```bash
ssh -i ~/.ssh/powernexx ubuntu@DEINE_IP
sudo nano /etc/powernexx-ausschreibung.env
```

Das erste Setup legt die Datei an, wenn Cloud-init durchgelaufen ist. Trag nur hier ein, nie ins Git:

- `FEG_PASSWORD`
- `CREDENTIALS_KEY` (steht schon als Zufallswert drin, du kannst ihn lassen)
- `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, wenn Freigabe-Mails raus sollen
- `CADDY_DOMAIN` und `ACME_EMAIL`, sobald die Domain auf die öffentliche IP zeigt

`APP_USER` ist `powernexx`. `APP_PASSWORD` hat das Skript erzeugt. Du liest es einmal mit `sudo grep '^APP_PASSWORD=' /etc/powernexx-ausschreibung.env`. Die Datei bleibt `chmod 640` und gehört `root:powernexx`.

Danach:

```bash
sudo bash /opt/powernexx-ausschreibung/deploy/oracle/setup.sh
```

Das Skript ist mehrfach ausführbar. Es richtet Swap (4 GB), Node 22, Postgres, Playwright Chromium für ARM64, Caddy und die Dienste ein.

### 6. Was danach läuft

- `powernexx-web`: die Anwendung nur auf `127.0.0.1:3000`, davor Caddy
- `powernexx-scheduler.timer`: täglich 06:15 Uhr Berlin, TED-Import, service.bund.de, Fristen und Nachweis-Erinnerungen
- `powernexx-backup.timer`: täglich 03:30 Uhr Berlin, `pg_dump`, 14 Tage unter `/var/backups/powernexx`
- `powernexx-keepalive.timer`: alle sechs Stunden ein Lebenszeichen. Oracle kann Always-Free-Instanzen zurücknehmen, die lange still liegen. Der Timer senkt das Risiko, er ist keine Garantie

Ohne `CADDY_DOMAIN` spricht Caddy nur HTTP auf Port 80. Mit Domain holt Caddy das Zertifikat und spricht HTTPS.

Im Browser meldest du dich mit Basic Auth an (`powernexx` und das `APP_PASSWORD`). Prüfen auf der Instanz:

```bash
systemctl status powernexx-web
systemctl list-timers 'powernexx-*'
curl -fsS http://127.0.0.1:3000/api/health
```

Unter `deploy/hostinger/` liegen ältere Skripte. Der gewählte Weg ist Oracle.

## Tests

```bash
npm test
npm run import:ted
```
