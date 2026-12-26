# Einbauanleitung — `@growcore/feedback`

Zum Abarbeiten von vorne bis hinten, für Mensch oder KI. Zielstack: **Next.js
(App Router) auf Vercel**. Das Repo ist öffentlich:
<https://github.com/jjokkln/growcore-feedback>

## 0. Was das ist

Das Feedback-Werkzeug für jedes GrowCore-Projekt **in Entwicklung**:

- **Anmerkungen in beide Richtungen.** Besucher klicken irgendwohin und
  schreiben, oder kreisen einen Bereich ein. GrowCore setzt Fragen, Hinweise
  und „Geändert – bitte prüfen“ aus dem Projektraum. Beide antworten sich an
  der Stelle, haken ab, exportieren als Markdown.
- **KI-Assistent** unten rechts (seit v0.12.0, vorher „KI-Hilfe“): erklärt,
  was wo steht, und zeigt Schritt für Schritt auf die Stelle; beantwortet
  Fragen zum Projekt aus dem Projektraum; kreist auf Wunsch eine Stelle ein und
  notiert die Anmerkung; schickt Ideen an Lenny. Anmerkung und Idee entstehen
  erst nach Klick der Person. Die KI läuft im Projektraum (Claude Haiku 5.5),
  nicht in der App — die Kosten stehen dort je Projekt und Kunde.
- **Idee** in der Leiste: ein Wunsch ohne bestimmte Stelle, landet im
  Projektraum als Vorschlag.

**Gespeichert wird nichts im Projekt.** Alles landet im zentralen Eingang des
Projektraums (lennys-projekte.de). Die Seite braucht **keine eigene Datenbank**,
aber Server-Routen, also **kein `output: 'export'`**.

Grundsatz: DECISIONS 2026-09-28a im AI-OS.

## 1. Installieren

```bash
npm i "git+https://github.com/jjokkln/growcore-feedback.git#v0.4.0"
```

Immer auf einen **Tag** festnageln, nie auf `main`. `npm` schreibt `git+ssh://`
in die Lockfile; Vercel fällt beim öffentlichen Repo auf HTTPS zurück (bei
`@growcore/a11y` gemessen). `dist/` entsteht beim Installieren über `prepare`.

## 2. Schlüssel holen

Im Projektraum (MCP) für das Projekt:

```
feedback_schluessel_erzeugen(project_id | aios_slug)
```

Der Klartext (`gcf_…`) kommt **genau einmal**. Direkt in die Vercel-Umgebung,
nirgends sonst hin.

## 3. Umgebung (Vercel → Settings → Environment Variables)

| Variable | Wert | Zweck |
| --- | --- | --- |
| `FEEDBACK` | `1` | Werkzeug an. Ohne: keine Route, kein Client-Code |
| `GROWCORE_FEEDBACK_KEY` | `gcf_…` | Schlüssel aus Schritt 2, **nur Server** |
| `KI_HILFE` | `1` | KI-Assistent an (optional, braucht Schritt 5). Seit v0.17.0 auch die Rückfragen zu knappen Anmerkungen |
| `FEEDBACK_BILD` | `0` | Optional, nur zum Abstellen: kein Bild der Stelle in dieser App, egal was der Projektraum sagt (v0.17.0) |

Kein KI-Schlüssel in der App: Der Assistent läuft im Projektraum, die App reicht
die Frage mit ihrem Projektschlüssel weiter. Die alten Variablen
`KI_SERVICE_ACCOUNT_KEY`, `KI_PROJEKT`, `KI_MODELL`, `KI_ORT`, `KI_ENDPUNKT`
(Vertex, bis v0.11) können weg.

Umgebungsvariablen greifen erst im **nächsten Deployment**.

## 4. Route anlegen

`src/app/api/feedback/[...pfad]/route.ts`:

```ts
import { feedbackRoute } from "@growcore/feedback/next";
import { KI_WISSEN } from "@/content/ki-wissen";

export const { GET, POST, PATCH, DELETE } = feedbackRoute({ ki: KI_WISSEN });
export const dynamic = "force-dynamic";
```

## 5. Wissen und Ziele für den KI-Assistenten

`src/content/ki-wissen.ts` — **die einzige Quelle**, aus der die KI über die
Seite antwortet (über das Projekt antwortet sie aus dem Projektraum). Nie das
AI-OS, nie Kundendaten. Die App schickt den Text mit jeder Frage mit; Selektoren
der Ziele bleiben im Browser, die KI sieht nur Kennung und Namen.

```ts
import type { KiWissen } from "@growcore/feedback/next";
import type { ZielKatalog } from "@growcore/feedback";

export const ZIELE: ZielKatalog = {
  "nav-partner": { name: "„Partner“ in der Navigation", selektoren: [{ css: 'a[href="/partner"]' }] },
};

export const KI_WISSEN: KiWissen = {
  produkt: "Website von …",
  wissen: String.raw`… was auf welcher Seite steht …`,
  ziele: ZIELE,
};
```

Regeln: kein Backtick im Wissenstext; eine Zahl darin ist eine Zusage
(Pflichtkern 5); **eine neue Seite ist erst fertig, wenn Wissen und Ziele sie
kennen.**

## 6. Im Layout einbinden

```tsx
import { FeedbackWerkzeug } from "@growcore/feedback/next";
import { ZIELE } from "@/content/ki-wissen";

// im <body>, nach dem Inhalt:
<FeedbackWerkzeug projekt="Website von …" ziele={ZIELE} vorschlaege={["Wo finde ich …?"]} />
```

**Der Einstieg ist ein `?` in der Navigation. Das ist der Standard (seit v0.3.0).**
Solange niemand etwas anmerken will, schwebt nichts über der Seite. Ein Klick
auf das `?` öffnet die Leiste, ein zweiter schließt sie wieder. Vorbild ist
Aghasadeh-Garage.

```tsx
import { FeedbackKnopf } from "@growcore/feedback/next";

// in der Kopfleiste, neben den übrigen Icon-Knöpfen:
<FeedbackKnopf className="<Icon-Knopf-Klassen der Navigation>" />
```

- Derselbe Schalter wie `FeedbackWerkzeug`: Ohne `FEEDBACK=1` steht er nicht
  in der Seite.
- `className` übernimmt den Stil der Navigation. Fehlt sie, gilt
  `.gcf-frage-standard`: 32 px, transparent, in der Textfarbe der Leiste.
- ⚠️ **Auf jeder Breite sichtbar**, also **nicht** ins Handy-Menü, das man
  erst aufklappen muss. Sonst gibt es auf dem Handy keinen Einstieg.
- Ist kein Knopf eingebunden, erscheint unten links der Stift als Notbehelf,
  dazu „Einklappen“ in der Leiste. Mit Knopf gibt es beides nicht.
- Eine App mit eigener Rechteprüfung (z. B. nur für den Admin) nimmt
  `AnmerkungsKnopf` aus `@growcore/feedback/react`, mit **derselben**
  Bedingung wie das Overlay. Sonst zeigt der Knopf ins Leere.

Und das CSS nach dem eigenen, z. B. in `globals.css`:

```css
@import "@growcore/feedback/styles.css";
:root { --gcf-primaer: <Projektfarbe>; --gcf-schrift: <Projektschrift>; }
```

⚠️ Die `:root`-Überschreibung **nicht** in `@layer base` (oder einen anderen
Layer) legen: Das Paket-CSS liegt ungelayert, und ungelayertes CSS schlägt
jeden Layer — das Werkzeug bliebe in den Standardfarben. Gemessen beim ersten
Einbau (Straffälligenhilfe, 2026-09-28).

Bei `trailingSlash: true` antwortet `/api/feedback/…` ohne Schrägstrich mit
308; Browser folgen dem samt Methode und Inhalt, `curl` braucht `-L`.

Große Einheiten der Seite bekommen `data-review-anker="Name"`, damit
Anmerkungen daran hängen und in der Liste lesbar heißen.

## 7. Pflichten, die mitkommen

- **KI-Kennzeichnung (Art. 50 AI Act):** eingebaut — „KI“ auf dem Knopf, im
  Kopf, in der Begrüßung, über jeder Antwort. Nichts davon entfernen.
- **Einstufung:** KI-Assistent = Chatbot, begrenztes Risiko; GrowCore ist
  Anbieter. Steht in growcore-feedback DECISIONS 2026-10-15, nicht je Projekt neu.
- **Einwilligung:** Vor der ersten Frage klickt die Person „Einverstanden“
  (Übermittlung an Anthropic, USA); gemerkt im Browser. Der Text nennt seit
  v0.17.0, dass Frage **und Antwort 90 Tage** aufbewahrt werden; wer vorher
  zugestimmt hat, wird einmal neu gefragt (`anthropic-2026-10b`). Dieselbe
  Einwilligung gilt für die Rückfragen zu knappen Anmerkungen.
- **Kennung:** Die Zufallskennung `gcf-autor` im Browser entsteht seit v0.17.0
  erst, wenn jemand etwas schreibt (Anmerkung, Antwort, Frage an die KI), nicht
  schon beim Ansehen.
- **Umgebung und Bild:** Jede neue Anmerkung trägt Gerät, Browser, System,
  Fenstergröße und Host der Seite (keine Kennung, keine IP). Ein Bild der
  Stelle kommt nur mit, wenn der Projektraum es für das Projekt eingeschaltet
  hat (`bild` im Status), die App nicht `datensparsam` ist und `FEEDBACK_BILD`
  nicht `0` ist. Es entsteht im Browser (`html-to-image`, lokal), wird erst
  beim Speichern geladen, und scheitert es, wird ohne Bild gespeichert. **Nie in
  Apps mit Personendaten einschalten** (dort `datensparsam`).
- **Datenschutzerklärung** des Projekts nennt (sobald es eine gibt):
  Speicherung der Anmerkungen, Ideen und KI-Fragen im Projektraum (Supabase
  Frankfurt, KI-Fragen **und -Antworten** 90 Tage seit v0.17.0), KI-Assistent
  und Rückfragen über Anthropic (Claude, USA, mit Einwilligung), bei
  eingeschaltetem Bild der Stelle: ein Bild des angemerkten Abschnitts,
  Zweck „Abstimmung während der Entwicklung“.
- **Zum Livegang ausschalten:** `FEEDBACK` entfernen, neu deployen. Der Eingang
  behält die Anmerkungen.

## 8. Prüfen

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<seite>/api/feedback/anmerkungen   # 200 (an) / 404 (aus)
```

Dann im Browser eine Anmerkung setzen und im Projektraum unter „Eingang“ bzw.
per MCP `feedback_eingang(aios_slug)` wiederfinden (Pflichtkern 8: einmal echt
auslösen).

## 9. Updates

Neuer Tag im Paket → in jedem Einbau `npm i "git+https://…#vX.Y.Z"`. Einbauten
stehen in der Projektkarte `growcore-feedback` im AI-OS.


## 10. Projekte mit Personendaten und Konten (seit v0.4.0)

Zeigen die Seiten Personendaten (Bewerber, Patienten, Mitarbeiter), darf **nichts**
davon in den zentralen Eingang im Projektraum wandern. Dann läuft das Werkzeug
gegen einen **eigenen Speicher in der eigenen Datenbank** und mit der **Identität
aus der Sitzung**:

```ts
export const { GET, POST, PATCH, DELETE } = feedbackRoute({
  ki: KI_WISSEN,
  speicher: meinSpeicher,                       // implementiert FeedbackSpeicher
  identitaet: async (request) => { /* Sitzung prüfen, Rolle prüfen, { ref, label } oder null */ },
});
```

```tsx
<FeedbackWerkzeug projekt="…" ziele={ZIELE}
  modus={{ datensparsam: true, ohneName: true, hinweis: "Keine Namen oder Bewerberdaten eintragen." }} />
```

- `identitaet` gibt `null` → **401 auf jeder Route**, auch Lesen und KI. Die Kopfzeilen
  `x-gcf-autor`/`x-gcf-name` des Browsers zählen dann nicht mehr.
- `FeedbackSpeicher` (`liste`, `anlegen`, `antworten`, `erledigt`, `loeschen`, optional
  `status`, `personen`, `assistent`, `idee`): Fehler als `EingangFehler(status, text)`
  werfen. Ohne `assistent` gibt es keinen KI-Assistenten, ohne `idee` keinen Knopf „Idee“.
  `kiFrage` ist seit v0.12.0 ungenutzt.
- `datensparsam`: Die Stellenbeschriftung kommt **nur** aus `data-review-anker` (sonst
  `#id` oder `<tag>`), nie aus Überschrift, `aria-label`, `alt` oder Text. Große
  Einheiten der Seite deshalb mit `data-review-anker="Name"` benennen.
- `ohneName`: kein Namensfeld, nichts im Browser gemerkt.
- `autorName` (seit v0.5.0): der Name aus dem Konto, steht fest im Kommentar- und
  Einkreisfeld („Als: …"). Nicht änderbar, weil der Server den Namen aus der Sitzung nimmt.
  Mit `ohneName` zusammen setzen; die App übergibt ihn im Layout aus dem Profil.
- Kein `GROWCORE_FEEDBACK_KEY` nötig. Das Projekt braucht keinen Eintrag im Projektraum.
- ⚠️ Der Anmerkungstext selbst bleibt Freitext. `hinweis` sagt, was nicht hineingehört;
  technisch verhindern lässt es sich nicht.
- ⚠️ Der KI-Assistent schickt Fragen und die Beschriftungen der Seite an die
  Sammelstelle und von dort an Anthropic. Mit `datensparsam` gehen nur
  `data-review-anker`-Namen hinaus, kein Seitentext. Wer Fragen über Personen stellt,
  schickt sie trotzdem mit. Das Wissen der KI (`KI_WISSEN`) enthält nur Beschreibung
  der Oberfläche, keine Daten.

## Ohne Next: eigenständige Fassung (ab v0.8.0)

Für Seiten aus reinem HTML (z. B. arbeitsschutz-doc) oder exportierte Design-Seiten
(giulianmokahli): ein Skript mit React, Overlay und Stil, dazu die Route als Node-Handler.

1. **Skript ausliefern** unter einem eigenen Pfad, z. B. `/feedback/gcf.js`:
   `const { standaloneSkript } = await import("@growcore/feedback/node")` → Text mit
   `content-type: text/javascript`. In Next reicht eine Kopie nach `public/` beim Build
   (`node_modules/@growcore/feedback/standalone/gcf.js`).
2. **Einbinden**, nur wenn `FEEDBACK=1`:
   `<script src="/feedback/gcf.js" data-projekt="Name" defer></script>`, optional
   `data-datensparsam` und `data-hinweis="…"`. Ohne `?` in der Navigation erscheint der Stift.
3. **Route** unter `/api/feedback/*`: in Next wie immer `feedbackRoute()`; ohne Next
   `feedbackNodeHandler(optionen)` aus `@growcore/feedback/node` (Express oder `@vercel/node`).
   Gemeinsame Passwortsperre statt Konten: `identitaet: (r) => sitzungOk(r) ? besucherAutor(r) : null`.

Der Schalter gilt genauso: sichtbar erst bei `{ an: true }` von `/api/feedback/status`.

## Änderungen

- **v0.23.0** (2026-12-26): **Eigene Bedienung fürs Handy.** Leiste fest am unteren Rand mit fünf großen Feldern (Seltenes unter „Mehr“), ein Satz sagt, was zu tun ist. Alle Fenster als Blatt von unten, über der Tastatur; beim Schreiben im Text nur noch Abbrechen und Speichern. Trefferflächen ab 44 px, Felder mit 16 px Schrift (kein Zoom auf dem iPhone). Meldungen verschwinden überall von selbst. Für den Abstand zum Home-Balken braucht die Seite `viewport-fit=cover`.
- **v0.22.0** (2026-12-26): **KI schreibt Texte um.** Im Modus „Ändern“: Kürzer, Freundlicher, Einfacher, Fehler korrigieren oder „Wie beschrieben“ (Text aus dem Feld). Das Ergebnis steht direkt auf der Seite, „Zurück“ holt die Fassung davor, neue Zahlen werden gemeldet. Claude Haiku über den Projektraum (USA, Zustimmung vor der ersten Nutzung), nur der Text der Stelle, nichts gespeichert; `KI_HILFE` ist dafür nicht nötig. Aus mit `FEEDBACK_KI=0` oder ohne `umschreiben: true` der Sammelstelle. ⚠️ Vor dem Einschalten die Datenschutzerklärung der Seite prüfen (Anthropic, USA).
- **v0.21.1** (2026-12-26): In „Ändern“ genügt eine Beschreibung („andere Farbe“): Bleibt der Text gleich, wird sie eine gewöhnliche Anmerkung an dieser Stelle. Ohne beides bleibt das Fenster offen und sagt, was fehlt. Das Feld steht jetzt auch am Handy.
- **v0.21.0** (2026-12-26): **Änderungsvorschläge.** Neuer Modus „Ändern“: Text anklicken und direkt auf der Seite umschreiben, oder Absatz, Karte, Bild oder ganzen Abschnitt zum Löschen vorschlagen. Gespeichert wird eine gewöhnliche Punktmarke mit `aenderung { art, selektor, alt, neu }`; die Website ändert sich nicht. Bei offener Leiste zeigt die Seite die Vorschläge, umschaltbar „Original | Vorschläge“; neue Wörter sind grün unterlegt (CSS Custom Highlight API, ohne sie das ganze Element). Aus bei `datensparsam`, unter `/admin` und mit Lennys Zugang. Nur, wenn die Sammelstelle `aenderungen: true` meldet (Projektraum ab Migration `20261226150000_feedback_aenderungen`), sonst fehlt der Modus. Am Einbau ändert sich nichts.
- **v0.20.1** (2026-12-10): **Prüfmodus als schmale Leiste unten statt Seitenleiste** (Lenny: „blockiert die halbe Seite“). Die Stelle wird eingerahmt, Kommentar und Notiz stehen in einer kleinen Karte daneben. Umschalter **Vorher | Jetzt** zeigt den alten Stand direkt auf der Seite: das Bild der Stelle passgenau darüber, sonst den alten Text an Ort und Stelle (die Kindknoten werden gemerkt und unverändert zurückgesetzt). ← → blättern, V schaltet um, „Passt“ springt zur nächsten.

- **v0.20.0** (2026-12-10): **Prüfmodus: vorher, was geändert wurde, jetzt.**
  - **Vorher:** Jede neue Anmerkung speichert den Text der Stelle (`vorher_text`, kleinster Textblock unter der Marke, bis 2000 Zeichen). Auf `/admin` nur der Block selbst und höchstens 300 Zeichen, nie ein Bild (dort stehen Daten anderer Menschen). In `datensparsam`-Apps nichts.
  - **Prüfmodus für Lenny mit Zugang:** Knopf „Prüfen“ in der Leiste. Je erledigter Anmerkung: Kommentar, Vorher (Text, Bild der Stelle), die interne Änderungsnotiz und „Zur Stelle“ (die Seite selbst ist das Jetzt). „Passt“ nimmt ab, „Nochmal“ öffnet wieder. Route `POST /pruefung` und `PATCH /anmerkungen/:id` mit `{ pruefung }`, beide nur mit `x-gcf-agentur`; die Sammelstelle prüft den Zugang und antwortet sonst 403.
  - Die Änderungsnotiz schreibt GrowCore beim Erledigen (Projektraum-MCP `feedback_erledigt` mit `notiz`). Sie ist intern und erreicht nie einen Kunden.
  - Neu im `FeedbackSpeicher` (optional): `pruefung`, `pruefen`. Status der Sammelstelle kennt `pruefung`. Der Projektraum kann es ab Commit „Feedback: Prüfmodus“ (Migration `20261210010000_feedback_pruefung`).

- **v0.19.1** (2026-11-26): **Lenny mit Zugang verschiebt jeden Punkt**, auch die der Kunden (Besucher weiter nur ihre eigenen). Braucht den Projektraum ab Commit „Feedback: Lenny verschiebt jeden Punkt“.

- **v0.19.0** (2026-11-26): **Punkte nachträglich verschieben, Punkt sitzt dort, wo geklickt wurde.**
  - **Eigene Punktmarken lassen sich ziehen** (Lenny mit Zugang: die von GrowCore). Losgelassen wird neu verankert (Element, Anteil, Notnagel, Beschriftung) und per `PATCH /anmerkungen/:id` mit `{ lage }` gespeichert. Nur mit Status `verschieben` der Sammelstelle; ältere Sammelstellen melden es nicht, dann bleibt alles wie bisher. Eingekreiste Bereiche bleiben fest, dort lässt sich wie bisher nur der Zettel schieben.
  - **Verankerung im Moment des Klicks** statt beim Speichern. Vorher wurde der Anteil in der Ankerbox erst nach dem Tippen gemessen, mit den Bildschirmkoordinaten vom Klick: Scrollte oder animierte die Seite dazwischen, saß der Punkt danach woanders (Corpus Contour, 2026-11-26).
  - Neu im `FeedbackSpeicher` (optional): `verschieben`. Status der Sammelstelle kennt `verschieben`. Der Projektraum kann es ab Commit „Feedback: Punktmarken verschieben“.

- **v0.17.0** (2026-10-20): **Bewertung, Umgebung, Bild, Rückfragen, schlanker Einbau.**
  - **Daumen unter jeder KI-Antwort** (`POST /ki-bewertung`). Der Projektraum speichert jetzt Frage und Antwort (90 Tage); das `ende`-Ereignis trägt `frage_id`. Einwilligungstext und -Stand neu (`anthropic-2026-10b`).
  - **Umgebung** an jeder neuen Anmerkung: Host, Gerät, Browser, System, Fenster, Pixeldichte, Farbmodus (`Umgebung` in `core/konstanten.ts`). Ersetzt die Rückfrage „Handy oder Rechner? Vorschau oder live?“.
  - **Bild der Stelle** (`html-to-image`, lokal, dynamisch geladen, 900 px, JPEG): nur mit Status `bild`, nicht `datensparsam`, nicht `FEEDBACK_BILD=0`; scheitert es, wird ohne gespeichert. Die eigenständige Fassung hat es nicht.
  - **Rückfragen bei knappen Anmerkungen** (`POST /nachfrage`, höchstens zwei, immer überspringbar), nur mit `KI_HILFE=1`, Status `nachfrage` und der KI-Einwilligung.
  - **`gcf-autor` erst beim ersten Schreiben** (`kennungLesen()` legt nichts an), § 25 TDDDG.
  - **Client-Code nur noch bei `FEEDBACK=1` im HTML:** `FeedbackWerkzeug` und `FeedbackKnopf` rendern einen winzigen Lader (`react/lader.tsx`), der den Rest im Browser nachlädt. Gemessen an bejob-landing: Seiten-JS 339 → 317 KB gz bei `FEEDBACK` aus.
  - **Leiste am Handy zwei Zeilen** statt drei (125 → 77 px bei 390 px Breite).
  - Neu im `FeedbackSpeicher` (alles optional): `bewerten`, `nachfrage`, `erweitert`. Der Status der Sammelstelle kennt `bild` und `nachfrage`. Ältere Sammelstellen (404) lassen alles still aus. Eigene Speicher ohne `erweitert` bekommen weder Umgebung noch Bild.

- **v0.16.6** (2026-10-16): **Agentur-Anmerkungen nennen den Vornamen aus dem Zugang** statt fest „Lenny“: „Frage von Max“, „↳ Antwort von Max“, „Als Max ✕“ (`vorname`, `agenturArt` in `core/konstanten.ts`; ohne Namen weiter „Lenny“). Die Zahl am `?` sagt „Fragen an Sie“. Anlass: galdora-network stellt eigene Agentur-Zugänge für das Galdora-Team aus.

- **v0.16.5** (2026-10-16): `KiHilfe` nimmt `ohneName` (Name kommt aus dem Konto): Die Einwilligung fragt dann nicht nach einem Namen. Mit `datensparsam` nennt sie „die Namen der markierten Bereiche (kein Seitentext)“ statt „die Beschriftungen auf der Seite“. Anlass: Boltwork.

- **v0.16.4** (2026-10-16): **KI-Assistent über den Projektraum bei eigener Sammelstelle:** `assistentUeberProjektraum({ schluessel, url })` (Standard: `GROWCORE_KI_KEY`, `GROWCORE_KI_URL`) liefert die Funktion `assistent` für einen eigenen Speicher. Anmerkungen bleiben z. B. in galdora-network, nur die KI-Fragen gehen mit einem eigenen Projektschlüssel an den Projektraum (Kosten dort beim Projekt). Ohne Schlüssel `undefined`, also kein KI-Knopf. Erster Einsatz: Boltwork.

- **v0.16.3** (2026-10-15): Alle Ebenen des Werkzeugs liegen 1100 höher (Leiste 2147483100 statt 2147482000, Reihenfolge untereinander gleich). Der Barrierefreiheits-Knopf unserer Seiten (`.gc-a11y-trigger`, 2147483000) verdeckte am Handy „Idee“ in der Leiste (gemessen schrooten-web, 390 px).

- **v0.16.2** (2026-10-15): **Assistent und „Idee“ nur, wenn die Sammelstelle sie kann.** `speicher.status()` darf `{ an, assistent?, ideen? }` liefern (`SammelstellenStatus`); der Standard-Speicher übernimmt nur, was die Sammelstelle ausdrücklich mit `true` meldet. Der Projektraum meldet beides (ab 15.10.2026 spät), galdora-network nicht: Dort erscheint „Idee“ nicht mehr, statt beim Klick mit 404 zu scheitern. Ein eigener Speicher, der nur `true`/`false` liefert, verhält sich wie bisher.

- **v0.16.1** (2026-10-15): Zettel an Kreisen begrenzen den Text innen auf drei Zeilen; vorher schaute die vierte Zeile durch den Innenabstand heraus.

- **v0.16.0** (2026-10-15): **Eine Stelle aus mehreren Elementen:** `anchor_selector` darf `A || B || C` sein; Marke und Kreis gelten dann für die gemeinsame Box (`ankerElemente`, `ankerRahmen`). Damit setzt GrowCore per MCP einen Kreis oder ein Rechteck um mehrere Elemente, in Anteilen der Box frei bemessen (Projektraum `feedback_anmerkung_setzen`: `form` kreis/rechteck/punkt, `bereich`, `weitere_selektoren`). Ältere Fassungen zeigen solche Stellen als „nicht gefunden“.

- **v0.15.0** (2026-10-15): **Lenny zeichnet selbst auf der Website.** Im Projektraum auf `/feedback` öffnet „Als Lenny anmerken“ die Website mit einem signierten Zugang (`#gcf-lenny=…`, 14 Tage, nur dieses Projekt). Das Overlay merkt ihn sich, entfernt ihn aus der Adresse und zeigt „Als Lenny ✕“. Dann gibt es statt der Farbpunkte „Frage / Hinweis / Geändert“ in Blau; Antworten laufen unter Lennys Namen, GrowCore-Anmerkungen lassen sich löschen. Geprüft wird der Zugang nur im Projektraum (`x-gcf-agentur` → `agentur` im Körper), ohne gültigen Zugang wird Blau zu Rot. Beim Kunden: blaue Zahl am `?`, solange eine Frage von Lenny auf Antwort wartet, das Antwortfeld hat sofort den Fokus. Dazu „Idee“ direkt neben „Einkreisen“ und „x offen“ statt „Liste · x offen“. `FeedbackSpeicher.anlegen/antworten/loeschen` nehmen optional `agentur`.

- **v0.14.0** (2026-10-15): **Kopf- und Fußbereich gelten auf allen Seiten:** Liegt die Stelle in einem seitenweiten `header`, `footer` oder `nav` (nicht in `main`/`article`/`section`), wird mit `path = "/*"` gespeichert und überall gezeigt, ohne Dokument-Notnagel. Ein Projekt kann einen Bereich mit `data-review-global` ausdrücklich so markieren (`istSeitenweit`). **Verdeckte Marken verschwinden:** Liegt ein anderes Element der Seite über der Stelle (Parallax, sticky Hero, Vorhang-Footer), wird die Marke ausgeblendet (gemessen an Corpus Contour). **Der Assistent duzt** (Standard `anrede = "du"`, „Sie“ nur noch ausdrücklich) und grüßt kürzer. Sichtbar „Lenny“ statt „GrowCore“. Braucht den Projektraum ab dem 15.10.2026 (spät) für die Anzeige „Alle Seiten“.

- **v0.13.0** (2026-10-15): **KI-Knopf hängt am `?`**: Er erscheint nur bei offener Leiste und verschwindet mit ihr (das Gespräch bleibt im Reiter). **Klick daneben schließt** das Fenster einer Anmerkung, wie bei jedem kleinen Popup; Marken, Zettel und Liste sind ausgenommen. **Einkreisen glättet** wie Apple Notizen: Ein geschlossener Zug wird zur Ellipse oder, eckig gezeichnet, zum Rechteck (gedreht wie gezeichnet, fast waagerecht rastet ein); „Freihand zurück“ im Feld tauscht zurück (`src/core/form.ts`). Am Handy sitzt der KI-Knopf über der Leiste (`--gcf-leiste-hoehe`). Wünsche von Lenny, 2026-10-15.

- **v0.12.0** (2026-10-15): **KI-Assistent statt KI-Hilfe, Knopf „Idee“.** Die KI läuft im Projektraum (Claude Haiku 5.5, `POST /api/feedback/assistent` mit Projektschlüssel), nicht mehr über Vertex; Gemini und `KI_SERVICE_ACCOUNT_KEY` sind raus. Sie kennt den Projektstand (ohne Preise, Angebote, Zahlungen), erklärt die Seite wie bisher und schlägt vor, eine Stelle einzukreisen (wird eine normale Anmerkung) oder eine Idee an Lenny zu schicken (wird ein Vorschlag im Projektraum) — beides erst nach Klick. Vor der ersten Frage „Einverstanden“. `GET /status` meldet zusätzlich `assistent` und `ideen`. Neu im `FeedbackSpeicher`: `assistent`, `idee`. Braucht den Projektraum ab dem 15.10.2026. Entscheidung: growcore-feedback DECISIONS 2026-10-15.

- **v0.11.1** (2026-10-12): Zielmarken ohne `ziel:` (`[nav-team]`) werden erkannt, wenn die Kennung im Katalog steht. Gemini lässt das Präfix manchmal weg; die Marke stand dann roh im Schritt, ohne „Zeigen“.
- **v0.11.0** (2026-10-12): **Begrüßung und Anrede im KI-Fenster.** `KiHilfe` nimmt `anrede` (`"du"`/`"Sie"`, auch für die Führungskarte und die Vorlese-Beschriftung der eigenen Frage) und `begruessung` (erste Nachricht; muss sagen, dass eine KI antwortet). Ohne sie bleibt alles wie bisher. Wer die KI-Hilfe ohne `FeedbackWerkzeug` einbindet (z. B. nur für bestimmte Rollen), rendert `KiHilfe` aus `@growcore/feedback/react` selbst.
- **v0.10.0** (2026-10-12): **Systemanweisung für Anwendungen.** `KiWissen` kennt drei optionale Felder: `aufgabe` (Satz hinter „Deine Aufgabe: “), `anrede` (`"du"` oder `"Sie"`) und `ansprechpartner` (Akkusativ, statt „den Verein“). Ohne sie bleibt die Fassung für Websites unverändert. Anlass: Boltwork, wo die Hilfe sonst von „dieser Website“ sprach, siezte und an „den Verein“ verwies.
- **v0.9.0** (2026-10-08): **Personenauswahl statt freiem Namensfeld.** Bei der Sammelstelle lässt sich je Projekt eine Liste von Personen pflegen (Projektraum `/feedback`, galdora-network `/anmerkungen`). Das Overlay holt sie beim ersten Öffnen der Leiste über `GET /api/feedback/personen` (neu in `feedbackRoute`, nach Schalter und Identität, 30 s gemerkt) und zeigt „Wer sind Sie?“ als Auswahl mit „Jemand anderes …“; mit Liste ist ein Name Pflicht. Der Speicher bekommt dafür `personen()` (optional); der Standard-Speicher fragt `/api/feedback/personen` der Sammelstelle, bei 404 oder Unsinn gilt `[]` und es bleibt beim freien Namensfeld wie bisher. Mit `ohneName` oder `autorName` ändert sich nichts. Gespeichert wird weiter nur der Anzeigename (`author.label`).
- **v0.8.0** (2026-10-01): **Eigenständige Fassung** `standalone/gcf.js` (276 KB, gepackt 85 KB, im Repo, kein Build beim Einbau) und `@growcore/feedback/node` mit `feedbackNodeHandler`, `standaloneSkript`, `besucherAutor`. Konstanten ohne zod in `core/konstanten.ts` (Browser-Teil ohne zod). Für Next-Projekte ändert sich nichts.
- **v0.7.0** (2026-10-01): **Zentraler Schalter je Projekt.** Die App fragt `GET /api/feedback/status` (neu in `feedbackRoute`); nur bei `{ an: true }` erscheinen `?`, Leiste und KI-Hilfe, sonst nichts — auch bei einem Fehler. Die Route fragt dafür `speicher.status()` (neu, optional, 30 s gemerkt); ist der Schalter aus, antwortet jeder andere Pfad 404. Der Standard-Speicher fragt die Sammelstelle (`/api/feedback/status` mit dem Schlüssel); kennt die Sammelstelle den Pfad nicht (404, ältere Fassung), gilt „an“. Ein eigener Speicher ohne `status()` ist immer „an“. Geschaltet wird im Projektraum auf `/feedback` bzw. in der Sammelstelle des Projekts. `FEEDBACK=1` bleibt die Voraussetzung: ohne ihn lädt die App kein Werkzeug und fragt auch nicht.
- **v0.6.0** (2026-10-01): Nach dem Speichern eines Kommentars oder Kreises springt die Leiste auf „Ansehen“ zurück. Die Leiste ist über ihren Griff (⋮⋮ links) verschiebbar, auch per Pfeiltasten; Doppelklick legt sie zurück nach unten in die Mitte. Zettel an Kreisen und das Kommentarfenster lassen sich ziehen (Fenster an der Kopfzeile), höchstens 220 px um ihre Marke, mit gestrichelter Linie zurück zur Stelle; Doppelklick auf den Griff im Fenster legt es zurück. Antworten sind an der Marke zu sehen (Punkt am Pin, „↳ Antwort von GrowCore“ am Zettel). Neue localStorage-Schlüssel `gcf-leiste-lage` und `gcf-versatz:<projekt>`, keine Änderung an API oder Speicher.
- **v0.5.0** (2026-09-29): Leiste zu = alles weg. Ist die Leiste über das `?` geschlossen, zeigt die Seite keine Punkte, keine Kreise und kein offenes Fenster mehr (vorher blieben sie sichtbar). Die Zahl am `?` zählt weiter. Neu `modus.autorName`: Name aus dem Konto fest im Feld.
- **v0.4.0** (2026-09-29): Eigener Speicher (`speicher`) und Identität aus der Sitzung (`identitaet`) für Projekte mit Personendaten; `modus` (`datensparsam`, `ohneName`, `hinweis`). Ohne diese Optionen verhält sich alles wie in v0.3.0.
- **v0.3.0** (2026-09-28): Der Einstieg ist ein `?` in der Navigation
  (`FeedbackKnopf` bzw. `AnmerkungsKnopf`), mit der Zahl offener Anmerkungen.
  Die Leiste ist anfangs zu, nichts schwebt. Ein Klick aufs `?` schließt sie
  in jedem Modus (auch beim Kommentieren) und setzt sie auf „Ansehen“ zurück.
  „Punkte“ und „Kreise“ sind entfernt. „Erledigte“ hat ein eigenes Kästchen.
  „Einklappen“ gibt es nur noch ohne Knopf. Die Leiste bricht am Schreibtisch
  nicht mehr um. Neuer localStorage-Schlüssel `gcf-leiste-offen` (Standard:
  zu), der alte `gcf-leiste-eingeklappt` wird nicht mehr gelesen.

- **v0.2.0** (2026-09-28): Eingeklappt nur noch ein Stift unten links in der
  Projektfarbe (`--gcf-primaer`), mit Zahl der offenen Anmerkungen. KI-Fenster
  bleibt bei „Zeigen“ offen und klappt über „Einklappen“ zu; auf dem Handy
  schrumpft es während der Führung. „Export“ heißt jetzt „Als Text kopieren“
  und steht in der Liste. Liste mit „Diese Seite / Alle Seiten“, ein Klick auf
  eine Anmerkung einer anderen Seite wechselt dorthin. Liste links statt rechts.
- **v0.1.0** (2026-09-28): erste Fassung.
