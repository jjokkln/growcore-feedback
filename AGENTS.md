# AGENTS.md — GrowCore/growcore-feedback

Anweisungen für KI-Agenten (Cursor, Codex, Copilot, Claude Code) und für
Menschen, die in diesem Repository arbeiten. Der Block unten ist zentral
gepflegt und wird überschrieben — Projektspezifisches gehört darunter.

<!-- BEGIN:growcore-pflicht cb495bfddc08 — generiert aus AI-OS/30_Knowledge/Rules-bei-Bedarf/pflichtkern.md, nicht von Hand ändern -->
## Pflichtkern GrowCore — nicht verhandelbar

Gilt in **jedem** Projekt, für jeden Agenten und Menschen, für alles, was Kunde oder
Besucher sehen. **(App)** = nur mit Logins. Was du nicht erfüllen oder prüfen
kannst, schreibst du auf, statt es zu übergehen.

**1. Alles läuft in der EU.** Supabase in Frankfurt (`eu-central-1`), Hosting Vercel,
KI mit Personenbezug nur in EU-Regionen (z. B. `gemini-2.5-flash` @ `europe-west1`).
Falsche Region → umziehen. *Beweis:* Dashboard bzw. `get_project_url`.

**2. Impressum und Datenschutz vorhanden und wahr.** Impressum (§ 5 DDG) von jeder
Seite in einem Klick; Datenschutz (Art. 13 DSGVO) nennt **jeden real eingesetzten
Dienst** (Hosting, Datenbank, Mail, Analytics, Karten, Schriften, KI) und keinen,
der nicht läuft. *Beweis:* gegen die echten Netzwerk-Requests halten.

**3. Vor der Einwilligung kein Request an Dritte** (§ 25 TDDDG): Analytics, Karten,
Video, Embeds, externe Schriften, Pixel. „Ablehnen“ so groß und sichtbar wie
„Akzeptieren“; Impressum/Datenschutz nie verdeckt; Widerruf erreichbar.
*Beweis:* Netzwerk-Mitschnitt, Drittanbieter-Requests **0**, nicht Code lesen.

**4. Neuer Drittanbieter = drei Änderungen im selben Schritt:** Technik, Consent-Text,
Datenschutzerklärung, plus Einwilligungs-Gate. Kein Test wird rot, wenn du es vergisst.

**5. Nichts wird erfunden:** keine Testimonials, Zertifikate, Mitgliedschaften,
Zahlen, Preise ohne Freigabe des Kunden, keine Platzhalter-Adressen, keine
Blindtexte. Fehlt der Inhalt, fällt die Sektion weg.

**6. KI im Produkt wird gekennzeichnet.** Risikoklasse (EU AI Act) und Rolle
(Anbieter/Betreiber) **schriftlich vor der ersten Zeile Code**. Chatbot ist als „KI“
erkennbar, **bevor** jemand tippt. KI-Inhalte zu Themen von allgemeinem Interesse:
offizielle EU-Zeichen. Redaktionelle Tabellen: `ai_disclosure` beim Anlegen.
Gilt nicht dafür, dass mit Claude entwickelt wurde.

**7. Barrierefrei nach WCAG 2.2, Stufe AA.** Tastatur mit sichtbarem Fokus und
Sprunglink, Kontrast 4,5:1 (große Schrift und Bedienelemente 3:1), Alt-Texte,
beschriftete Felder, Fehler als Text, Klickflächen ab 24 px, genau eine `<h1>` und ein
`<main>`, 200 % Zoom und 320 px Breite ohne Querscrollen, Bewegung über 5 s anhaltbar,
Videos mit Untertiteln, eigene PDFs mit Struktur. Barrierefreiheits-Panel
(`@growcore/a11y`) und `/barrierefreiheit` mit Kontakt. Nie „vollständig barrierefrei“
behaupten; das Panel ist kein Nachweis.
*Beweis:* `node 00_System/barrierefrei.mjs <url>` (AI-OS) ohne Befund, hinter einer
Anmeldung `@axe-core/playwright`, **plus** Handprüfung. Prüfliste:
`30_Knowledge/Referenzen/barrierefreiheit-pruefung.md`.

**8. Formulare fragen nur das Nötige und kommen an.** Datenschutzhinweis am Formular.
Einmal **echt ausgelöst**: abgeschickt → Datenbank → Mail beim Kunden → Bestätigung
beim Absender.

**9. (App) Jede Tabelle hat RLS, die Middleware ist gemessen.** Minimal-Policies,
Migration und RLS im selben Commit; Server Actions/Routes prüfen selbst
`auth.getUser()`. Next.js: `proxy.ts` (`proxy()`), nicht `middleware.ts`.
*Beweis:* `curl -s -o /dev/null -w "%{http_code}" <geschützter-pfad>` und
`ƒ Proxy (Middleware)` im Build. Mit **jeder** Rolle testen, auch ohne
Berechtigung; Zeilen **zählen** (leer und gesperrt sehen gleich aus).

**10. Kundendaten an genau einer Stelle** (`site-config.ts`): Firma, Anschrift,
Telefon, Mail, Register, Domain für Kopf, Fuß, Rechtstexte, Metadaten, JSON-LD.

**11. (App) Fünf Auth-Fehler aktiv ausgeschlossen:**
1. Session-Token nie in `localStorage`/`sessionStorage`, nur `httpOnly`-Cookie.
2. Rollen-Check **serverseitig**, nie nur in `'use client'`.
3. Signup verifiziert (kein `mailer_autoconfirm` in Produktion); 2FA/OTP für
   sensible Rollen.
4. Rate-Limit auf Login **und** Passwort-Reset (`[auth.rate_limit]` gegen echte
   Frequenz prüfen).
5. Passwortregeln serverseitig bzw. in Supabase Auth, nicht nur im Formular.
*Beweis:* Skill `security-audit`, Schritt 1b.

**12. Jede datenändernde Handlung hinterlässt eine Spur:**
1. **Software mit Konten:** Audit-Log. Schreibfunktion in **normalem Modul** (nicht
   `'use server'`, sonst offener Schreibkanal); Beschriftungen über die
   Aktions-Union typisiert; Betroffener als **Fremdschlüssel, Pflichtfeld**;
   **Abdeckungstest**: jede schreibende Server-Funktion protokolliert oder steht
   begründet auf der Ausnahmeliste.
2. **Verwaltungsfläche einer Website** (auch bei einer Landingpage) zählt dazu.
3. **Besucher ohne Konto** (Formular, Einwilligung/Widerruf, Upload): als Datensatz
   mit Zeit, Inhalt und Folge. Eine Mail ist kein Nachweis (Art. 7 Abs. 1 DSGVO).

Das Protokoll selbst gehört mit Zweck und Frist in die Datenschutzerklärung, nur
nötige Felder. Fehlende Einträge machen nichts kaputt, deshalb paarweise prüfen
(freigeben/zurücknehmen, sperren/entsperren, zuweisen/entziehen).
*Beweis:* `npm run test:audit-abdeckung` grün; für Fall 3 die Probe in der Datenbank.

---

**Vor Go-Live:** `/rechtscheck` (Punkte 1–7) → `/launch-check` (8–10, 12) →
`/security-audit` (11) → Blueprint-Checkliste. Was nicht bewiesen ist, heißt
„nicht verifiziert“.
<!-- END:growcore-pflicht -->

## Projektspezifisch

_Noch nichts eingetragen. Hier gehört hin, was man von außen nicht sehen
kann: Eigenheiten des Stacks, bekannte Stolperfallen, lokale Abweichungen
vom Standard und warum. Ausführlich in `context/`._
