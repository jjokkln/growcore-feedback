"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";

import {
  OVERLAY_ATTR,
  aktuellePunkte,
  alsPfad,
  ausduennen,
  ankerElemente,
  ankerRahmen,
  elementUnter,
  findeAnker,
  istSeitenweit,
  sektionsWurzel,
  selektorPfad,
  stellenLabel,
  zuAnkerAnteil,
  zuDokumentAnteil,
} from "../core/anker.ts";
import { alsMarkdown } from "../core/export.ts";
import { glaetteZug, type Form } from "../core/form.ts";
import { istKnapp } from "../core/nachfrage.ts";
import { ALLE_SEITEN, FARBNAME, FARBWERT, KUNDEN_FARBEN, agenturArt, vorname, type KundenFarbe, type Punkt } from "../core/konstanten.ts";
// Nur Typen: zod bleibt aus dem Browser-Bündel.
import type { Anmerkung, NeueAnmerkung, NeueIdee, NeueLage, PruefEintrag } from "../core/typen.ts";
import { agenturAbmelden, useAgentur, type Agentur } from "./agentur.ts";
import { stelleAlsBild } from "./bild.ts";
import { istVerwaltung, stelleFinden, textDerStelle, vorherEinsetzen } from "./vorher.ts";
import { feedbackApi, gespeicherterName, nameMerken } from "./client.ts";
import { useKiEinwilligung } from "./einwilligung.ts";
import { ermittleUmgebung } from "./umgebung.ts";
import { NEU_LADEN, offeneMelden, useEinstieg, useFaehigkeiten, useLeisteOffen, useWerkzeugAn } from "./einstieg.ts";
import { useLocalStorageState, useMounted } from "./hooks.ts";
import { Auge, Blase, Griff, Haken, Kringel, Mehr, Runter, Stift, TextStift } from "./icons.tsx";
import { istSchmal, useSchmal, useTastatur } from "./handy.ts";
import { AenderFeld, type AenderEntwurf, type AenderErgebnis } from "./aendern-feld.tsx";
import { VorschlagsAnzeige, zielBei, zielSelektor, type Vorschlag } from "./aendern.ts";
import { aenderungAlsText } from "../core/aenderung.ts";
import { EBENE, T, kleinStil, knopfStil } from "./stil.ts";
import {
  begrenzen,
  pfeilVersatz,
  rahmenVon,
  ziehenStarten,
  type Rahmen,
  type Versatz,
} from "./ziehen.ts";

/**
 * Das Anmerkungs-Overlay: irgendwohin klicken → Kommentar, oder einkreisen.
 *
 * Katalog-Baustein „Abnahme-Overlay-mit-Freihand". Geändert für das Paket:
 *
 * 1. **Speicher ist der Eingang im Projektraum**, erreicht über die eigene
 *    Route (`./client.ts`), nicht über Server Actions.
 * 2. **Keine Konten.** Wer schreibt, nennt optional einen Namen; löschen darf
 *    man nur, was `eigen` ist (vom Server berechnet).
 * 3. **Farben aus `--gcf-*`** (`styles.css`), damit jedes Projekt sie an sein
 *    Design anpassen kann. Die vier Markenfarben bleiben fest.
 * 4. **Anmerkungen von GrowCore** stehen blau mit ihrer Art darüber; ohne
 *    gefundenen Anker nur in der Liste, „Stelle nicht gefunden".
 *
 * 5. **Verschiebbar** (0.6.0): die Leiste über ihren Griff, Zettel und
 *    Kommentarfenster per Zug — höchstens `RADIUS` um ihre Marke, mit einer
 *    Linie zurück zur Stelle. Gemerkt je Browser (localStorage), nicht im
 *    Eingang: Wo ein Fenster liegt, ist eine Ansichtsfrage, keine Anmerkung.
 *
 * ⚠️ WARUM DIE POSITIONEN IMPERATIV GESETZT WERDEN (und nicht über State):
 * Die Marken hängen an Elementen der Seite, ihre Bildschirmposition ändert
 * sich bei JEDEM Scrollen. Ein State-Update pro Frame bei fünfzig Marken macht
 * das Scrollen zäh. Gerendert wird nur, wenn sich die Anmerkungen ändern; die
 * Position schreibt eine rAF-Schleife direkt ins `style`-Attribut.
 */

type Modus = "ansehen" | "aendern" | "kommentar" | "zeichnen";

/** Was Lenny auf der Website setzt (0.15.0). Die Farbe ist immer seine. */
type LennyArt = "question" | "hint" | "changed";
const LENNY_ARTEN: { wert: LennyArt; label: string; hinweis: string }[] = [
  { wert: "question", label: "Frage", hinweis: "Der Kunde soll hier etwas beantworten" },
  { wert: "hint", label: "Hinweis", hinweis: "Zur Info, keine Antwort nötig" },
  { wert: "changed", label: "Geändert", hinweis: "Geändert, der Kunde soll es prüfen" },
];
const LENNY_PLATZHALTER: Record<LennyArt, string> = {
  question: "Deine Frage an den Kunden …",
  hint: "Dein Hinweis …",
  changed: "Was hast du geändert? Der Kunde soll es prüfen …",
};

/**
 * Was gerade entsteht, aber noch nicht gespeichert ist. `zug` ist gesetzt,
 * wenn gezeichnet wurde: Ein Strich ist kein eigenes Ding, sondern die Art,
 * einen BEREICH zu kommentieren (Katalognote, Entscheidung 5).
 */
type Entwurf = {
  x: number;
  y: number;
  anchor_selector: string;
  anchor_label: string;
  zug?: { points: Punkt[]; fallback: Punkt[] };
  /** Im seitenweiten Kopf- oder Fußbereich: gilt auf allen Seiten (0.14.0). */
  global?: boolean;
  /**
   * Punktmarke (0.19.0): Anteil in der Ankerbox und Notnagel, gemessen IM MOMENT
   * DES KLICKS. Vorher wurde erst beim Speichern gemessen — mit den Bildschirm-
   * koordinaten vom Klick. Lief die Seite dazwischen (Scrollen beim Tippen,
   * Einblend-Animation, nachladende Bilder), saß der Punkt danach woanders.
   */
  punkt?: Punkt;
  notnagel?: Punkt;
  /**
   * Geglättet (0.13.0): Aus dem Gekritzel wurde eine Ellipse oder ein Rechteck.
   * `freihand` hält den Zug, wie er gezeichnet wurde — „Freihand zurück“ tauscht.
   * Beide hängen am selben Anker.
   */
  form?: Form;
  geglaettet?: { points: Punkt[]; fallback: Punkt[] };
  freihand?: { points: Punkt[]; fallback: Punkt[] };
};

/** Seitenpfad ohne abschließenden Schrägstrich — `/partner/` und `/partner` sind eine Seite. */
function normPfad(pfad: string | null): string {
  if (!pfad || pfad === "/") return "/";
  return pfad.replace(/\/+$/, "") || "/";
}

/** Was über einer Anmerkung steht — sagt, von wem sie ist. */
function wer(n: Anmerkung): string {
  if (n.from_agency) return agenturArt(n.kind, n.author_label);
  if (n.eigen) return "Ihre Anmerkung";
  return `Anmerkung von ${n.author_label ?? "Gast"}`;
}

/** Einstellungen für Projekte mit Personendaten auf den Seiten und mit Konten. */
export interface OverlayModus {
  /** Stellenbeschriftung nur aus `data-review-anker`, nie aus dem Seitentext. */
  datensparsam?: boolean;
  /** Die App kennt den Autor selbst (Konto): kein Namensfeld, kein Name im Browser. */
  ohneName?: boolean;
  /** Zeile unter dem Kommentarfeld, z. B. „Keine Namen oder Bewerberdaten eintragen." */
  hinweis?: string;
  /**
   * Mit Konto: der Name, unter dem die Anmerkung gespeichert wird. Steht fest
   * im Feld („Als: …"), nicht änderbar — der Server nimmt ihn ohnehin aus der
   * Sitzung (`identitaet`), ein Eingabefeld würde etwas versprechen, das nicht gilt.
   */
  autorName?: string;
}

export function AnmerkungsOverlay({ projekt, modus }: { projekt: string; modus?: OverlayModus }) {
  // Portal erst im Browser: Beim Server-Rendern gibt es kein `document.body`.
  const mounted = useMounted();
  const werkzeugAn = useWerkzeugAn();
  if (!mounted || !werkzeugAn) return null;
  return createPortal(<Overlay projekt={projekt} einstellung={modus ?? {}} />, document.body);
}

function Overlay({ projekt, einstellung }: { projekt: string; einstellung: OverlayModus }) {
  const pfad = normPfad(usePathname());
  const router = useRouter();

  /** Alle Anmerkungen des Projekts; die Seite zeigt ihre, der Export alle. */
  const [alle, setAlle] = useState<Anmerkung[]>([]);
  // Dazu die seitenweiten (Kopf- und Fußbereich, `/*`) — ohne Notnagel: Der
  // Dokument-Anteil stammt von der Seite, auf der gezeichnet wurde, und wäre auf
  // jeder anderen falsch. Ohne gefundenen Anker stehen sie nur in der Liste.
  const notizen = alle
    .filter((n) => normPfad(n.path) === pfad || n.path === ALLE_SEITEN)
    .map((n) => (n.path === ALLE_SEITEN && n.fallback.length ? { ...n, fallback: [] } : n));
  const [modusRoh, setModus] = useState<Modus>("ansehen");
  const [farbe, setFarbe] = useState<KundenFarbe>("rot");
  /**
   * Lenny auf der Website (0.15.0): mit Zugang aus dem Projektraum zeichnet er
   * in seiner Farbe und wählt die Art statt einer Farbe.
   */
  const lenny = useAgentur();
  const [lennyArt, setLennyArt] = useState<LennyArt>("question");
  const zeichenFarbe: KundenFarbe | "blau" = lenny ? "blau" : farbe;
  const [zeigeErledigte, setZeigeErledigte] = useState(false);
  const [entwurfRoh, setEntwurf] = useState<Entwurf | null>(null);
  const [offen, setOffen] = useState<string | null>(null);
  const [listeAufRoh, setListeAuf] = useState(false);
  /** Das Feld „Idee“ (0.12.0) — nur, wenn die Route Ideen annimmt. */
  const { ideen, bild, nachfrage, verschieben: kannVerschieben, pruefung, aenderungen, umschreiben } = useFaehigkeiten();
  /** Die Rückfragen sind KI: Sie laufen nur mit der Einwilligung, die der Assistent einholt (0.17.0). */
  const kiErlaubt = useKiEinwilligung();
  const [ideeAufRoh, setIdeeAuf] = useState(false);
  // Änderungsvorschläge (0.21.0): nicht, wo Daten anderer Menschen stehen, und nicht als Lenny.
  const kannAendern = aenderungen && !einstellung.datensparsam && !istVerwaltung(pfad) && !lenny;
  const [aenderRoh, setAendern] = useState<AenderEntwurf | null>(null);
  const [zeigeVorschlaege, setZeigeVorschlaege] = useState(true);

  // Ist die Leiste zu (über das `?` in der Navigation), gilt „Ansehen" — ohne
  // Liste, ohne halbfertigen Entwurf. Abgeleitet statt zurückgesetzt: Der
  // Knopf sitzt außerhalb dieses Baums und kennt diesen State nicht.
  const [leisteOffen, setLeisteOffen] = useLeisteOffen();
  const modus: Modus = !leisteOffen || (modusRoh === "aendern" && !kannAendern) ? "ansehen" : modusRoh;
  const aendern = modus === "aendern" ? aenderRoh : null;
  const entwurf = leisteOffen ? entwurfRoh : null;
  const listeAuf = leisteOffen && listeAufRoh;
  const ideeAuf = leisteOffen && ideen && ideeAufRoh;
  // Beim Schließen auch den Rohstand zurücksetzen, damit die Leiste beim
  // nächsten Öffnen wieder mit „Ansehen" beginnt. Während des Renderns statt
  // im Effekt (React: „Adjusting state when a prop changes").
  const [warOffen, setWarOffen] = useState(leisteOffen);
  if (warOffen !== leisteOffen) {
    setWarOffen(leisteOffen);
    if (!leisteOffen) {
      setModus("ansehen");
      setEntwurf(null);
      setAendern(null);
      setListeAuf(false);
      setIdeeAuf(false);
      setOffen(null);
    }
  }
  // Ein Seitenwechsel beendet die Bearbeitung: Das Element gibt es dort nicht mehr.
  const [warPfad, setWarPfad] = useState(pfad);
  if (warPfad !== pfad) {
    setWarPfad(pfad);
    setAendern(null);
  }
  const [meldung, setMeldung] = useState<string | null>(null);
  // Meldungen gehen von selbst (0.23.0), je länger der Satz, desto später. Vorher blieben sie
  // stehen, bis jemand darauf tippte, und verdeckten am Handy die Leiste.
  useEffect(() => {
    if (!meldung) return;
    const id = window.setTimeout(() => setMeldung(null), 3500 + meldung.length * 45);
    return () => window.clearTimeout(id);
  }, [meldung]);
  useTastatur(leisteOffen);
  const [laeuft, setLaeuft] = useState(false);
  /** Eine Anmerkung auf einer ANDEREN Seite, zu der die Liste gerade springt. */
  const [sprung, setSprung] = useState<Anmerkung | null>(null);
  // Prüfmodus (0.20.0): nur für Lenny mit Zugang und nur, wenn die Sammelstelle ihn kennt.
  const [pruefAuf, setPruefAuf] = useState(false);

  // Freihand: der Zug, der gerade entsteht (Viewport-Koordinaten).
  const zugRef = useRef<Punkt[]>([]);
  const [zeichnetGerade, setZeichnetGerade] = useState(false);
  const liveZugRef = useRef<SVGPathElement | null>(null);

  /**
   * Wohin jemand Zettel und Fenster gezogen hat, je Anmerkung, ab dem
   * Absetzpunkt gemessen. Der Ref ist die Wahrheit für die rAF-Schleife
   * (während eines Zuges ändert sich nur er), der Speicher bekommt das
   * Ergebnis erst beim Loslassen.
   */
  const [versaetze, setVersaetze] = useLocalStorageState<Record<string, Versatz>>(
    `gcf-versatz:${projekt}`,
    {},
  );
  const versatzRef = useRef<Record<string, Versatz>>(versaetze);
  useEffect(() => {
    versatzRef.current = versaetze;
  }, [versaetze]);
  /** Linien von der Marke zum verschobenen Zettel oder Fenster. */
  const linienRef = useRef(new Map<string, SVGLineElement>());
  /** Größe der Zettel aus dem letzten Bild — für den Radius, ohne neu zu messen. */
  const zettelGroesseRef = useRef(new Map<string, { w: number; h: number }>());

  const markenRef = useRef(new Map<string, HTMLElement | SVGGElement>());
  /** Die Zettel an den eingekreisten Bereichen: Der Kommentar steht am Kringel. */
  const zettelRef = useRef(new Map<string, HTMLElement>());
  const offenRef = useRef<string | null>(null);
  const notizenRef = useRef<Anmerkung[]>([]);
  // Der noch nicht gespeicherte Zug wird von derselben rAF-Schleife
  // positioniert wie die gespeicherten — statisch bliebe er beim Scrollen
  // stehen, während die Seite darunter wegwandert.
  const entwurfRef = useRef<Entwurf | null>(null);
  /** Ein Punkt, der gerade gezogen wird: Er folgt dem Zeiger statt seinem Anker (0.19.0). */
  const punktZugRef = useRef<{ id: string; p: Versatz } | null>(null);
  const entwurfPfadRef = useRef<SVGPathElement | null>(null);

  // Leiste zu = Werkzeug weg: keine Punkte, keine Kreise, kein offenes Fenster
  // (Lenny, 2026-09-29 — wer normal arbeitet, soll nichts davon sehen). Die
  // Zahl am `?` zählt weiter alle offenen, damit Neues nicht untergeht.
  const sichtbare = leisteOffen ? notizen.filter((n) => zeigeErledigte || !n.done) : [];
  const offeneAnzahl = notizen.filter((n) => !n.done).length;
  // Fragen von Lenny, auf die noch niemand geantwortet hat: das `?` wird blau (0.15.0).
  const fragenAnzahl = notizen.filter(
    (n) => n.from_agency && !n.done && (n.replies.length === 0 || n.replies[n.replies.length - 1].from_agency),
  ).length;

  // Der `?`-Knopf in der Navigation zeigt die Zahl (einstieg.ts).
  useEffect(() => {
    offeneMelden(offeneAnzahl, fragenAnzahl);
  }, [offeneAnzahl, fragenAnzahl]);
  useEffect(() => () => offeneMelden(0), []);

  // Die Personenliste des Projekts (0.9.0), erst wenn jemand die Leiste öffnet: Besucher, die
  // das Werkzeug nie aufmachen, fragen sie nicht ab. Mit Konto gibt es kein Namensfeld.
  const mitNamen = !einstellung.ohneName && !einstellung.autorName;
  const [personen, setPersonen] = useState<string[] | null>(null);
  useEffect(() => {
    if (!mitNamen || !leisteOffen || personen !== null) return;
    let aktiv = true;
    void feedbackApi.personen().then((liste) => {
      if (aktiv) setPersonen(liste);
    });
    return () => {
      aktiv = false;
    };
  }, [mitNamen, leisteOffen, personen]);

  // ── Laden ────────────────────────────────────────────────────────────────
  const neuLaden = useCallback(async () => {
    const antwort = await feedbackApi.laden();
    if (antwort.ok) setAlle(antwort.daten.anmerkungen);
  }, []);

  // Der KI-Assistent legt Anmerkungen an (0.12.0) und meldet das per Ereignis.
  useEffect(() => {
    const beiNeu = () => void neuLaden();
    window.addEventListener(NEU_LADEN, beiNeu);
    return () => window.removeEventListener(NEU_LADEN, beiNeu);
  }, [neuLaden]);

  useEffect(() => {
    notizenRef.current = notizen;
  });
  useEffect(() => {
    entwurfRef.current = entwurf;
  }, [entwurf]);
  useEffect(() => {
    offenRef.current = offen;
  }, [offen]);

  useEffect(() => {
    let aktiv = true;
    const holen = () =>
      feedbackApi.laden().then((antwort) => {
        if (aktiv && antwort.ok) setAlle(antwort.daten.anmerkungen);
      });
    void holen();
    // Antworten von GrowCore kommen ohne Neuladen an, sobald der Reiter wieder im Blick ist.
    const beiSicht = () => {
      if (!document.hidden) void holen();
    };
    document.addEventListener("visibilitychange", beiSicht);
    return () => {
      aktiv = false;
      document.removeEventListener("visibilitychange", beiSicht);
    };
  }, [pfad]);

  // ── Änderungsvorschläge auf der Seite zeigen (0.21.0) ────────────────────
  // Nur bei offener Leiste: Wer die Seite normal ansieht, sieht das Original. Jede Sekunde
  // abgeglichen, weil die Seite nachladen oder neu rendern kann; steht alles, kostet es nichts.
  const vorschlaege: Vorschlag[] = einstellung.datensparsam
    ? []
    : notizen
        .filter((n) => n.aenderung && !n.done)
        // Neueste zuerst: Bei zwei Vorschlägen für dieselbe Stelle gilt der jüngere.
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((n) => ({ ...n.aenderung!, id: n.id }));
  const vorschlaegeRef = useRef<Vorschlag[]>([]);
  const [anzeige] = useState(() => new VorschlagsAnzeige());
  const vorschlaegeAn = leisteOffen && zeigeVorschlaege;
  useEffect(() => {
    vorschlaegeRef.current = vorschlaege;
    if (vorschlaegeAn) anzeige.abgleichen(vorschlaege);
  });
  useEffect(() => {
    if (!vorschlaegeAn) return;
    const id = window.setInterval(() => anzeige.abgleichen(vorschlaegeRef.current), 1000);
    return () => {
      window.clearInterval(id);
      anzeige.leeren();
    };
  }, [vorschlaegeAn, pfad, anzeige]);

  /** Rahmen um das, was ein Klick im Modus „Ändern“ treffen würde. */
  const schwebeRef = useRef<HTMLDivElement | null>(null);
  const beiSchweben = (x: number, y: number) => {
    const rahmen = schwebeRef.current;
    if (!rahmen) return;
    const ziel = zielBei(x, y);
    const el = ziel?.text ?? ziel?.bereiche[0]?.el;
    if (!el) {
      rahmen.style.opacity = "0";
      return;
    }
    const box = el.getBoundingClientRect();
    rahmen.style.opacity = "1";
    rahmen.style.transform = `translate3d(${Math.round(box.left - 4)}px, ${Math.round(box.top - 4)}px, 0)`;
    rahmen.style.width = `${Math.round(box.width + 8)}px`;
    rahmen.style.height = `${Math.round(box.height + 8)}px`;
  };

  // ── Positionierung ───────────────────────────────────────────────────────
  useEffect(() => {
    let id = 0;

    const verstecke = (el: HTMLElement | SVGGElement) => {
      el.style.opacity = "0";
      el.style.pointerEvents = "none";
    };

    /**
     * Liegt gerade ein anderes Element der Seite über der Stelle? (0.14.0)
     * Bei Parallax und „Vorhang“-Effekten liegt ein Bereich dauerhaft unter
     * dem Rest (Corpus Contour, 2026-10-15); seine Marken standen dann quer
     * über fremdem Inhalt. Geprüft wird ein Punkt in der Ankerbox, auf den
     * sichtbaren Ausschnitt geklemmt: Ist das oberste Element dort weder der
     * Anker noch in ihm noch um ihn herum, ist die Stelle verdeckt.
     */
    const istVerdeckt = (selektor: string, probe: Punkt): boolean => {
      const elemente = ankerElemente(selektor);
      const box = ankerRahmen(selektor);
      if (!box) return false;
      const links = Math.max(box.left, 0) + 2;
      const rechts = Math.min(box.right, window.innerWidth) - 2;
      const oben = Math.max(box.top, 0) + 2;
      const unten = Math.min(box.bottom, window.innerHeight) - 2;
      if (links > rechts || oben > unten) return false;
      const x = Math.min(Math.max(probe.x, links), rechts);
      const y = Math.min(Math.max(probe.y, oben), unten);
      const oberstes = document
        .elementsFromPoint(x, y)
        .find((el) => !el.closest(`[${OVERLAY_ATTR}],[data-ki-ui]`));
      if (!oberstes) return false;
      return !elemente.some((anker) => anker.contains(oberstes) || oberstes.contains(anker));
    };
    /** Ergebnis je Anmerkung, höchstens alle 150 ms neu: Treffertests kosten Layout. */
    const verdeckt = new Map<string, boolean>();
    let geprueft = 0;

    const setzen = () => {
      const offenId = offenRef.current;
      const fenster = document.querySelector<HTMLElement>("[data-anmerkung-fenster]");
      // Erst alle Positionen schreiben, dann die Linien messen: so kostet
      // ein Bild genau ein Layout, nicht eins je Zettel.
      const linien: { id: string; p: Versatz; ziel: HTMLElement | null }[] = [];
      const neuPruefen = performance.now() - geprueft > 150;
      if (neuPruefen) geprueft = performance.now();

      for (const notiz of notizenRef.current) {
        const knoten = markenRef.current.get(notiz.id);
        if (!knoten) continue;
        const lage = aktuellePunkte(notiz);
        const zettel = zettelRef.current.get(notiz.id);

        if (!lage) {
          // Kein Anker, kein Notnagel: nur in der Liste.
          verstecke(knoten);
          if (zettel) verstecke(zettel);
          linien.push({ id: notiz.id, p: { x: 0, y: 0 }, ziel: null });
          continue;
        }
        const { punkte, verankert } = lage;
        if (neuPruefen) {
          const probe =
            notiz.shape === "pin"
              ? punkte[0]
              : (() => {
                  const r = rahmenVon(punkte);
                  return { x: (r.links + r.rechts) / 2, y: (r.oben + r.unten) / 2 };
                })();
          verdeckt.set(notiz.id, verankert && istVerdeckt(notiz.anchor_selector, probe));
        }
        if (verdeckt.get(notiz.id) && offenId !== notiz.id) {
          verstecke(knoten);
          if (zettel) verstecke(zettel);
          linien.push({ id: notiz.id, p: { x: 0, y: 0 }, ziel: null });
          continue;
        }
        const absetz = punkte[punkte.length - 1];
        const ziel = offenId === notiz.id ? fenster : (zettel ?? null);
        linien.push({ id: notiz.id, p: absetz, ziel });

        if (notiz.shape === "pin") {
          const zug = punktZugRef.current;
          const p = zug && zug.id === notiz.id ? zug.p : punkte[0];
          const el = knoten as HTMLElement;
          el.style.transform = `translate3d(${Math.round(p.x)}px, ${Math.round(p.y)}px, 0)`;
          const drin = p.y > -40 && p.y < window.innerHeight + 40;
          el.style.opacity = drin ? "1" : "0";
          el.style.pointerEvents = drin ? "auto" : "none";
          el.dataset.lose = verankert ? "nein" : "ja";
        } else {
          const g = knoten as SVGGElement;
          g.style.opacity = "1";
          // `verstecke` nimmt die Trefferfläche weg; sichtbar gibt es sie zurück.
          g.style.pointerEvents = "stroke";
          const d = alsPfad(punkte);
          for (const kind of Array.from(g.children)) {
            (kind as SVGPathElement).setAttribute("d", d);
          }
          g.dataset.lose = verankert ? "nein" : "ja";

          // Der Zettel sitzt am Absetzpunkt des Zuges — dort schaut man hin —,
          // oder dort, wohin ihn jemand gezogen hat, im Radius um den Kreis.
          if (zettel) {
            const v = versatzRef.current[notiz.id];
            const d = v
              ? begrenzen(absetz, v, rahmenVon(punkte), zettelGroesseRef.current.get(notiz.id))
              : { x: 0, y: 0 };
            const p = { x: absetz.x + d.x, y: absetz.y + d.y };
            const drin = p.y > -60 && p.y < window.innerHeight + 60;
            zettel.style.transform = `translate3d(${Math.round(p.x)}px, ${Math.round(p.y)}px, 0)`;
            zettel.style.opacity = drin ? "1" : "0";
            zettel.style.pointerEvents = drin ? "auto" : "none";
          }
        }
      }

      // Das offene Fenster folgt seiner Marke. Am Rand kippt es nach innen.
      // Verschoben liegt seine Ecke dort, wo auch der Zettel läge.
      if (offenId && fenster) {
        const notiz = notizenRef.current.find((n) => n.id === offenId);
        const lage = notiz ? aktuellePunkte(notiz) : null;
        const box = fenster.getBoundingClientRect();
        const v = notiz ? versatzRef.current[notiz.id] : undefined;
        if (lage && v) {
          const p = lage.punkte[lage.punkte.length - 1];
          const d = begrenzen(p, v, rahmenVon(lage.punkte), { w: box.width, h: box.height });
          const x = Math.min(Math.max(p.x + d.x + 6, 12), Math.max(12, window.innerWidth - box.width - 12));
          const y = Math.min(Math.max(p.y + d.y + 6, 12), Math.max(12, window.innerHeight - box.height - 12));
          fenster.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
        } else if (lage) {
          const p = lage.punkte[lage.punkte.length - 1];
          const x = Math.min(Math.max(p.x - 24, 12), Math.max(12, window.innerWidth - box.width - 12));
          const untenPlatz = p.y + 24 + box.height <= window.innerHeight - 12;
          const y = untenPlatz ? p.y + 24 : Math.max(12, p.y - box.height - 16);
          fenster.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
        } else {
          // Ohne Stelle: in die Mitte, statt an einer geratenen Position.
          const x = Math.max(12, (window.innerWidth - box.width) / 2);
          const y = Math.max(12, (window.innerHeight - box.height) / 2);
          fenster.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
        }
      }

      const roh = entwurfRef.current;
      if (roh?.zug && entwurfPfadRef.current) {
        const lage = aktuellePunkte({
          anchor_selector: roh.anchor_selector,
          points: roh.zug.points,
          fallback: roh.zug.fallback,
        });
        if (lage) entwurfPfadRef.current.setAttribute("d", alsPfad(lage.punkte));
      }

      // Die Linie hält die Zuordnung, sobald ein Zettel oder Fenster nicht
      // mehr an seiner Marke klebt: vom Absetzpunkt zum nächsten Rand.
      for (const { id: notizId, p, ziel } of linien) {
        const linie = linienRef.current.get(notizId);
        if (!linie) continue;
        const box = ziel && ziel.style.opacity !== "0" ? ziel.getBoundingClientRect() : null;
        if (!box || box.width === 0) {
          linie.style.opacity = "0";
          continue;
        }
        if (ziel !== fenster) zettelGroesseRef.current.set(notizId, { w: box.width, h: box.height });
        const nah = {
          x: Math.min(Math.max(p.x, box.left), box.right),
          y: Math.min(Math.max(p.y, box.top), box.bottom),
        };
        const weit = Math.hypot(nah.x - p.x, nah.y - p.y) > 28;
        linie.style.opacity = weit ? "1" : "0";
        if (!weit) continue;
        linie.setAttribute("x1", String(Math.round(p.x)));
        linie.setAttribute("y1", String(Math.round(p.y)));
        linie.setAttribute("x2", String(Math.round(nah.x)));
        linie.setAttribute("y2", String(Math.round(nah.y)));
      }

      id = requestAnimationFrame(setzen);
    };

    id = requestAnimationFrame(setzen);
    return () => cancelAnimationFrame(id);
  }, []);

  // ── Tastatur ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const beiTaste = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (aendern) setAendern(null);
      else if (entwurf) setEntwurf(null);
      else if (offen) setOffen(null);
      else if (listeAuf) setListeAuf(false);
      else if (modus !== "ansehen") setModus("ansehen");
    };
    window.addEventListener("keydown", beiTaste);
    return () => window.removeEventListener("keydown", beiTaste);
  }, [aendern, entwurf, offen, listeAuf, modus]);

  // Handy: Das Fenster liegt unten als Blatt. Säße die Stelle dahinter, rückt sie nach oben.
  useEffect(() => {
    if (!istSchmal()) return;
    const y = offen
      ? (() => {
          const n = notizenRef.current.find((x) => x.id === offen);
          const lage = n ? aktuellePunkte(n) : null;
          return lage ? Math.min(...lage.punkte.map((p) => p.y)) : null;
        })()
      : (entwurf?.y ?? null);
    if (y === null || (y > 70 && y < window.innerHeight * 0.4)) return;
    window.scrollBy({ top: y - 140, behavior: "smooth" });
    // Nur beim Öffnen; danach scrollt die Person selbst.
  }, [offen, entwurf !== null]);

  // ── Klick daneben schließt das Fenster einer Anmerkung (0.13.0) ──────────
  // Wie jedes kleine Popup: Wer woandershin klickt, will es los sein (Lenny,
  // 2026-10-15). Ausgenommen sind das Fenster selbst, Marken und Zettel (die
  // öffnen dann ihre eigene Anmerkung) und die Liste (sie springt zu einer).
  // `pointerdown` in der Einfangphase: Die Seite darunter bekommt den Klick
  // trotzdem, nichts wird verschluckt.
  useEffect(() => {
    if (!offen) return;
    const beiDruck = (e: PointerEvent) => {
      const ziel = e.target instanceof Element ? e.target : null;
      if (ziel?.closest("[data-anmerkung-fenster],[data-gcf-marke],[data-gcf-liste]")) return;
      setOffen(null);
    };
    document.addEventListener("pointerdown", beiDruck, true);
    return () => document.removeEventListener("pointerdown", beiDruck, true);
  }, [offen]);

  // ── Sprung auf eine andere Seite ─────────────────────────────────────────
  // Das Overlay hängt im Layout und überlebt den Seitenwechsel. Erst wenn die
  // neue Seite steht, wird geöffnet und hingescrollt — vorher gibt es den
  // Anker noch nicht.
  useEffect(() => {
    if (!sprung || normPfad(sprung.path) !== pfad) return;
    const id = window.setTimeout(() => {
      setOffen(sprung.id);
      findeAnker(sprung.anchor_selector)?.scrollIntoView({ block: "center", behavior: "smooth" });
      setSprung(null);
    }, 150);
    return () => window.clearTimeout(id);
  }, [sprung, pfad]);

  // ── Anlegen ──────────────────────────────────────────────────────────────

  /**
   * Anker und beide Koordinatensätze für einen Zug in Viewport-Punkten. `bezug`
   * bestimmt das Element: sonst der Anfang des Zugs, bei einer geglätteten Form
   * ihre Mitte — dort liegt, was eingekreist wurde.
   */
  const verankere = (punkte: Punkt[], bezug: Punkt = punkte[0]) => {
    const getroffen = elementUnter(bezug.x, bezug.y);
    const anker = sektionsWurzel(getroffen);
    const box = anker?.getBoundingClientRect() ?? new DOMRect(0, 0, 1, 1);
    return {
      anchor_selector: selektorPfad(anker) || "body",
      anchor_label: stellenLabel(getroffen, anker, einstellung.datensparsam),
      global: istSeitenweit(anker),
      points: punkte.map((p) => zuAnkerAnteil(p.x, p.y, box)),
      fallback: punkte.map((p) => zuDokumentAnteil(p.x, p.y)),
    };
  };

  const speichere = async (eingabe: NeueAnmerkung) => {
    setLaeuft(true);
    // Umgebung immer (nur Gerät und Seite, nichts Persönliches), Bild nur, wenn die Sammelstelle
    // es annimmt, die App nicht datensparsam ist und es keine Anmerkung von Lenny ist (0.17.0).
    let ergaenzt: NeueAnmerkung = { ...eingabe, umgebung: ermittleUmgebung() };
    // 0.20.0: das „Vorher“ für den Prüfmodus, der Text der Stelle in diesem Moment.
    if (pruefung && !eingabe.vorher_text) {
      const vorher = textDerStelle(eingabe, Boolean(einstellung.datensparsam));
      if (vorher) ergaenzt = { ...ergaenzt, vorher_text: vorher };
    }
    // Auf Verwaltungsseiten nie ein Bild (0.20.0): Dort stehen Daten anderer Menschen.
    if (bild && !eingabe.aenderung && !einstellung.datensparsam && !lenny && !istVerwaltung() && eingabe.anchor_selector !== "body") {
      const anker = findeAnker(eingabe.anchor_selector);
      const screenshot = anker ? await stelleAlsBild(anker) : null;
      if (screenshot) ergaenzt = { ...ergaenzt, screenshot };
    }
    const antwort = await feedbackApi.anlegen(ergaenzt);
    setLaeuft(false);
    if (!antwort.ok) {
      setMeldung(antwort.fehler);
      return false;
    }

    // ⚠️ Erst lokal anhängen, DANN nachladen — sonst erscheint die Marke erst
    // nach dem Roundtrip, und im Termin klickt jemand ein zweites Mal.
    const neu = antwort.daten.anmerkung;
    setAlle((alt) => (alt.some((n) => n.id === neu.id) ? alt : [...alt, neu]));
    await neuLaden();
    return true;
  };

  /**
   * Im Kommentar- und Zeichenmodus liegt die Fläche über der ganzen Seite,
   * auch über dem `?` in der Navigation. Ein Klick darauf soll die Leiste
   * schließen und keine Anmerkung setzen.
   */
  const trifftKnopf = (x: number, y: number) =>
    document.elementsFromPoint(x, y).some((el) => el.closest(".gcf-frage"));

  const beiKlick = (e: React.MouseEvent) => {
    if (modus === "aendern") {
      if (aendern) return;
      if (trifftKnopf(e.clientX, e.clientY)) {
        setLeisteOffen(false);
        return;
      }
      const ziel = zielBei(e.clientX, e.clientY);
      if (!ziel) {
        setMeldung("Hier lässt sich nichts direkt ändern. Mit „Kommentieren“ kannst du es beschreiben.");
        return;
      }
      setOffen(null);
      const da = ziel.text ? anzeige.an(ziel.text) : null;
      setAendern({
        ziel,
        punkt: { x: e.clientX, y: e.clientY },
        start: da?.art === "text" ? (da.neu ?? undefined) : undefined,
      });
      return;
    }
    if (modus !== "kommentar") return;
    // Ein Punkt wurde gerade gezogen und daneben losgelassen: kein neuer Kommentar.
    if (geradeGezogenRef.current) {
      geradeGezogenRef.current = false;
      return;
    }
    if (trifftKnopf(e.clientX, e.clientY)) {
      setLeisteOffen(false);
      return;
    }
    if (entwurf) return;
    setEntwurf({ x: e.clientX, y: e.clientY, ...stelleBei(e.clientX, e.clientY) });
  };

  /** Anker, Beschriftung, Anteil und Notnagel für einen Bildschirmpunkt, jetzt gemessen. */
  const stelleBei = (x: number, y: number) => {
    const getroffen = elementUnter(x, y);
    const anker = sektionsWurzel(getroffen);
    const anchor_selector = selektorPfad(anker) || "body";
    const box = ankerRahmen(anchor_selector);
    return {
      anchor_selector,
      anchor_label: stellenLabel(getroffen, anker, einstellung.datensparsam),
      global: istSeitenweit(anker),
      punkt: box ? zuAnkerAnteil(x, y, box) : { x: 0, y: 0 },
      notnagel: zuDokumentAnteil(x, y),
    };
  };

  /**
   * Nach dem Speichern zurück auf „Ansehen" (Lenny, 2026-10-01): Wer eine
   * Anmerkung gesetzt hat, will danach meist wieder klicken und lesen —
   * und nicht aus Versehen gleich die nächste setzen.
   */
  const fertig = () => {
    setEntwurf(null);
    setModus("ansehen");
  };

  const entwurfAbschicken = async (text: string, name: string) => {
    if (!entwurf) return;
    if (!einstellung.ohneName && !lenny) nameMerken(name);

    const gemeinsam = {
      path: entwurf.global ? ALLE_SEITEN : pfad,
      anchor_selector: entwurf.anchor_selector,
      anchor_label: entwurf.anchor_label,
      color: zeichenFarbe,
      viewport_width: window.innerWidth,
      ...(lenny ? { kind: lennyArt } : {}),
    };

    // Gezeichnet: Der Zug IST die Marke, der Text hängt daran und darf fehlen.
    if (entwurf.zug) {
      const ok = await speichere({
        ...gemeinsam,
        shape: "stroke",
        body: text.trim() ? text.trim() : null,
        points: entwurf.zug.points,
        fallback: entwurf.zug.fallback,
      });
      if (ok) fertig();
      return;
    }

    const box = entwurf.punkt ? null : ankerRahmen(entwurf.anchor_selector);
    const ok = await speichere({
      ...gemeinsam,
      shape: "pin",
      body: text,
      points: [entwurf.punkt ?? (box ? zuAnkerAnteil(entwurf.x, entwurf.y, box) : { x: 0, y: 0 })],
      fallback: [entwurf.notnagel ?? zuDokumentAnteil(entwurf.x, entwurf.y)],
    });
    if (ok) fertig();
  };

  /**
   * Einen Änderungsvorschlag speichern (0.21.0). Er ist eine gewöhnliche Punktmarke an der
   * oberen rechten Ecke der Stelle, deren Text Lenny auch ohne die neuen Felder versteht.
   * Danach bleibt „Ändern“ an: Wer Texte durchgeht, hat selten nur einen.
   */
  const aenderungSpeichern = async (e: AenderErgebnis, name: string) => {
    // Text gelassen, aber etwas beschrieben („andere Farbe“): eine gewöhnliche Anmerkung an dieser Stelle.
    const nurHinweis = e.art === "text" && e.neu === e.alt;
    if (nurHinweis && !e.hinweis.trim()) return;
    if (mitNamen) nameMerken(name);
    const anker = sektionsWurzel(e.el);
    const anchor_selector = selektorPfad(anker) || "body";
    const box = e.el.getBoundingClientRect();
    const rahmen = ankerRahmen(anchor_selector);
    const global = istSeitenweit(anker);
    const selektor = zielSelektor(e.el);
    const path = global ? ALLE_SEITEN : pfad;
    const aenderung = { art: e.art, selektor, alt: e.alt, neu: e.neu };
    const ersetzt = nurHinweis ? [] : alle.filter(
      (n) => n.eigen && !n.done && n.path === path && n.aenderung?.selektor === selektor && n.aenderung.alt === e.alt,
    );
    const ok = await speichere({
      path,
      shape: "pin",
      body: nurHinweis ? e.hinweis.trim() : aenderungAlsText(aenderung, e.wasWeg, e.hinweis),
      anchor_selector,
      anchor_label: stellenLabel(e.el, anker),
      points: [rahmen ? zuAnkerAnteil(box.right, box.top, rahmen) : { x: 0, y: 0 }],
      fallback: [zuDokumentAnteil(box.right, box.top)],
      color: farbe,
      viewport_width: window.innerWidth,
      vorher_text: e.alt || undefined,
      ...(nurHinweis ? {} : { aenderung }),
    });
    // Bei einem Fehler bleibt das Feld offen, damit nichts Geschriebenes verloren geht.
    if (!ok) return;
    setAendern(null);
    if (!nurHinweis) setZeigeVorschlaege(true);
    setMeldung(nurHinweis ? "Anmerkung gespeichert." : "Vorschlag gespeichert. Live geht er erst, wenn Lenny zustimmt.");
    // Der eigene ältere Vorschlag für dieselbe Stelle ist damit überholt.
    for (const n of ersetzt) await feedbackApi.loeschen(n.id);
    if (ersetzt.length) await neuLaden();
  };

  // ── Freihand ─────────────────────────────────────────────────────────────
  const beiZeigerAb = (e: React.PointerEvent) => {
    if (modus !== "zeichnen") return;
    if (trifftKnopf(e.clientX, e.clientY)) {
      setLeisteOffen(false);
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    zugRef.current = [{ x: e.clientX, y: e.clientY }];
    setZeichnetGerade(true);
  };

  const beiZeigerZug = (e: React.PointerEvent) => {
    if (modus !== "zeichnen" || zugRef.current.length === 0) return;
    const letzter = zugRef.current[zugRef.current.length - 1];
    if (Math.hypot(e.clientX - letzter.x, e.clientY - letzter.y) < 2) return;
    zugRef.current.push({ x: e.clientX, y: e.clientY });
    liveZugRef.current?.setAttribute("d", alsPfad(zugRef.current));
  };

  const beiZeigerAuf = () => {
    if (modus !== "zeichnen") return;
    const zug = ausduennen(zugRef.current);
    zugRef.current = [];
    setZeichnetGerade(false);
    liveZugRef.current?.setAttribute("d", "");
    // Ein einzelner Punkt ist ein Klick, kein Strich.
    if (zug.length < 2) return;

    // Geschlossen gezeichnet → ordentliche Form (wie Apple Notizen). Beide
    // Fassungen am selben Anker, damit „Freihand zurück“ nur die Punkte tauscht.
    const glatt = glaetteZug(zug);
    if (glatt) {
      const mitte = {
        x: glatt.punkte.reduce((s, p) => s + p.x, 0) / glatt.punkte.length,
        y: glatt.punkte.reduce((s, p) => s + p.y, 0) / glatt.punkte.length,
      };
      const geglaettet = verankere(glatt.punkte, mitte);
      const roh = verankere(zug, mitte);
      // Das Feld rechts neben die Form statt mitten hinein: Man soll sehen, was
      // eingekreist ist, während man schreibt. Ohne Platz rechts rückt es ein.
      const oben = {
        x: Math.max(...glatt.punkte.map((p) => p.x)) + 16,
        y: Math.min(...glatt.punkte.map((p) => p.y)) - 14,
      };
      // Dasselbe Objekt in `zug` und `geglaettet`: Der Umschalter erkennt an der
      // Identität, welche Fassung gerade gilt.
      const form = { points: geglaettet.points, fallback: geglaettet.fallback };
      setEntwurf({
        x: oben.x,
        y: oben.y,
        anchor_selector: geglaettet.anchor_selector,
        anchor_label: geglaettet.anchor_label,
        global: geglaettet.global,
        zug: form,
        form: glatt.form,
        geglaettet: form,
        freihand: { points: roh.points, fallback: roh.fallback },
      });
      return;
    }

    const ende = zug[zug.length - 1];
    const { anchor_selector, anchor_label, global, points, fallback } = verankere(zug);
    setEntwurf({ x: ende.x, y: ende.y, anchor_selector, anchor_label, global, zug: { points, fallback } });
  };

  // ── Verschieben ──────────────────────────────────────────────────────────

  /** Absetzpunkt und Umriss einer Marke jetzt gerade, oder `null` ohne Stelle. */
  const markeVon = (n: Anmerkung): { p: Versatz; rahmen: Rahmen } | null => {
    const lage = aktuellePunkte(n);
    if (!lage) return null;
    return { p: lage.punkte[lage.punkte.length - 1], rahmen: rahmenVon(lage.punkte) };
  };

  /**
   * Der Versatz, der gerade gilt. Für ein offenes Fenster ohne eigenen
   * Versatz ist es seine Lage am Bildschirm — sonst spränge es beim ersten
   * Zug an den Zettelplatz.
   */
  /** Das Element, das gerade für die Anmerkung steht: offenes Fenster oder Zettel. */
  const fensterOderZettel = (n: Anmerkung): HTMLElement | null =>
    offen === n.id
      ? document.querySelector<HTMLElement>("[data-anmerkung-fenster]")
      : (zettelRef.current.get(n.id) ?? null);

  const groesseVon = (n: Anmerkung) => {
    const box = fensterOderZettel(n)?.getBoundingClientRect();
    return box ? { w: box.width, h: box.height } : undefined;
  };

  const versatzJetzt = (n: Anmerkung, p: Versatz, rahmen: Rahmen): Versatz => {
    const v = versatzRef.current[n.id];
    if (v) return begrenzen(p, v, rahmen, groesseVon(n));
    const fenster = offen === n.id ? fensterOderZettel(n) : null;
    if (fenster) {
      const box = fenster.getBoundingClientRect();
      return begrenzen(p, { x: box.left - 6 - p.x, y: box.top - 6 - p.y }, rahmen, groesseVon(n));
    }
    return { x: 0, y: 0 };
  };

  /** Ins Gedächtnis schreiben, und dabei Versätze gelöschter Anmerkungen wegräumen. */
  const versatzMerken = (id: string, v: Versatz | null) => {
    const ids = new Set(alle.map((n) => n.id));
    const neu: Record<string, Versatz> = {};
    for (const [k, w] of Object.entries(versatzRef.current)) if (ids.has(k)) neu[k] = w;
    if (v) neu[id] = v;
    else delete neu[id];
    versatzRef.current = neu;
    setVersaetze(neu);
  };

  /** Ein Zug an Zettel oder Fenster. Gibt `true` zurück, wenn wirklich gezogen wurde. */
  const verschieben = (n: Anmerkung, e: React.PointerEvent, nachher?: (bewegt: boolean) => void) => {
    const marke = markeVon(n);
    if (!marke) return;
    const start = versatzJetzt(n, marke.p, marke.rahmen);
    ziehenStarten(e, {
      beiZug: (d) => {
        versatzRef.current = { ...versatzRef.current, [n.id]: { x: start.x + d.x, y: start.y + d.y } };
      },
      beiEnde: (d, bewegt) => {
        if (bewegt) {
          const jetzt = markeVon(n) ?? marke;
          versatzMerken(
            n.id,
            begrenzen(jetzt.p, { x: start.x + d.x, y: start.y + d.y }, jetzt.rahmen, groesseVon(n)),
          );
        }
        nachher?.(bewegt);
      },
    });
  };

  /** Pfeiltasten am Griff des Fensters — Verschieben ohne Maus. */
  const verschiebenPerTaste = (n: Anmerkung, d: Versatz) => {
    const marke = markeVon(n);
    if (!marke) return;
    const start = versatzJetzt(n, marke.p, marke.rahmen);
    versatzMerken(
      n.id,
      begrenzen(marke.p, { x: start.x + d.x, y: start.y + d.y }, marke.rahmen, groesseVon(n)),
    );
  };

  /** Nach einem Zug am Zettel kommt ein `click` — der soll ihn nicht öffnen. */
  const geradeGezogenRef = useRef(false);

  // ── Punkt an eine neue Stelle (0.19.0) ───────────────────────────────────
  // Anders als beim Zettel wandert hier die Stelle selbst: Wo der Punkt
  // losgelassen wird, wird neu verankert (Element, Anteil, Notnagel) und
  // gespeichert. Besucher nur ihre eigenen Punkte; Lenny mit Zugang JEDEN
  // (0.19.1, Lenny 2026-11-26: Ein Kundenpunkt an der falschen Stelle ist
  // genau der Fall, den er korrigieren will). Die Sammelstelle prüft es noch einmal.
  const darfVerschieben = (n: Anmerkung) => kannVerschieben && n.shape === "pin" && (n.eigen || Boolean(lenny));

  const punktZiehen = (n: Anmerkung, e: React.PointerEvent) => {
    const lage = aktuellePunkte(n);
    const start = lage?.punkte[0];
    if (!start) return;
    ziehenStarten(e, {
      beiZug: (d) => {
        punktZugRef.current = { id: n.id, p: { x: start.x + d.x, y: start.y + d.y } };
      },
      beiEnde: (d, bewegt) => {
        geradeGezogenRef.current = bewegt;
        if (!bewegt) {
          punktZugRef.current = null;
          return;
        }
        // Der `click` nach dem Loslassen landet auf dem Punkt ODER (losgelassen
        // daneben) auf der Fläche; beide schlucken ihn. Kommt keiner, gilt der
        // nächste Klick wieder.
        window.setTimeout(() => {
          geradeGezogenRef.current = false;
        }, 0);
        const x = Math.min(Math.max(start.x + d.x, 0), window.innerWidth - 1);
        const y = Math.min(Math.max(start.y + d.y, 0), window.innerHeight - 1);
        const stelle = stelleBei(x, y);
        const neu: NeueLage = {
          anchor_selector: stelle.anchor_selector,
          anchor_label: stelle.anchor_label,
          points: [stelle.punkt],
          fallback: [stelle.notnagel],
        };
        void punktSpeichern(n, neu);
      },
    });
  };

  const punktSpeichern = async (n: Anmerkung, lage: NeueLage) => {
    // Sofort an der neuen Stelle zeigen, bei einem Fehler zurück.
    setAlle((alt) => alt.map((x) => (x.id === n.id ? { ...x, ...lage } : x)));
    punktZugRef.current = null;
    const antwort = await feedbackApi.verschieben(n.id, lage);
    if (!antwort.ok) {
      setAlle((alt) => alt.map((x) => (x.id === n.id ? n : x)));
      setMeldung(antwort.fehler);
    }
  };

  // ── Ändern ───────────────────────────────────────────────────────────────
  const mitMeldung = async (aufruf: Promise<{ ok: true } | { ok: false; fehler: string }>) => {
    setLaeuft(true);
    const antwort = await aufruf;
    setLaeuft(false);
    if (!antwort.ok) {
      setMeldung(antwort.fehler);
      return false;
    }
    await neuLaden();
    return true;
  };

  const exportieren = async () => {
    const text = alsMarkdown(alle, `Anmerkungen ${projekt}`);
    try {
      await navigator.clipboard.writeText(text);
      setMeldung(`${alle.length} Anmerkungen als Text kopiert — jetzt einfügen.`);
    } catch {
      // Ohne Zwischenablage-Recht: als Datei. Ein Export, der still nichts
      // tut, ist schlimmer als einer, der einen Download auslöst.
      const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "anmerkungen.md";
      a.click();
      URL.revokeObjectURL(url);
      setMeldung(`${alle.length} Anmerkungen als Datei geladen.`);
    }
  };

  // ── Darstellung ──────────────────────────────────────────────────────────
  const pins = sichtbare.filter((n) => n.shape === "pin");
  const striche = sichtbare.filter((n) => n.shape === "stroke");
  const offeneNotiz = leisteOffen ? (notizen.find((n) => n.id === offen) ?? null) : null;
  const nummerVon = (n: Anmerkung) => pins.findIndex((p) => p.id === n.id) + 1;

  return (
    <>
      {/* Die Fläche, die Klicks und Striche annimmt.
          ⚠️ `aside` statt `div` (axe `region`), und KEIN aria-hidden: Die
          Marken darin sind Schaltflächen (Katalognote, Entscheidung 4). */}
      <aside
        aria-label="Anmerkungen auf der Seite"
        {...{ [OVERLAY_ATTR]: "" }}
        onClick={beiKlick}
        onPointerDown={beiZeigerAb}
        onPointerMove={(e) => {
          if (modus === "aendern" && !aendern) beiSchweben(e.clientX, e.clientY);
          else beiZeigerZug(e);
        }}
        onPointerUp={beiZeigerAuf}
        onPointerCancel={beiZeigerAuf}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: EBENE,
          // Im Ansehen-Modus ist die Seite ganz normal bedienbar; die Marken
          // schalten `pointerEvents` einzeln an.
          pointerEvents: modus === "ansehen" || aendern ? "none" : "auto",
          // Zeichnen braucht die Geste; ohne `pan-y` ließe sich auf dem Handy
          // im Kommentarmodus nicht mehr scrollen.
          touchAction: modus === "zeichnen" ? "none" : "pan-y",
          cursor: modus === "ansehen" ? "auto" : modus === "aendern" ? "text" : "crosshair",
          background: modus === "ansehen" ? "transparent" : "rgba(18,18,18,0.03)",
        }}
      >
        <svg
          width="100%"
          height="100%"
          style={{ position: "absolute", inset: 0, overflow: "visible", pointerEvents: "none" }}
        >
          {striche.map((n) => (
            <g
              key={n.id}
              ref={(el) => {
                if (el) markenRef.current.set(n.id, el);
                else markenRef.current.delete(n.id);
              }}
              data-gcf-marke=""
              style={{ pointerEvents: "stroke", cursor: "pointer", opacity: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                setOffen(n.id);
              }}
            >
              {/* Breiter, unsichtbarer Trefferpfad — eine 3-px-Linie zu treffen ist Glückssache. */}
              <path fill="none" stroke="transparent" strokeWidth={18} strokeLinecap="round" />
              <path
                fill="none"
                stroke={FARBWERT[n.color]}
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={n.done ? 0.3 : 0.9}
                strokeDasharray={n.done ? "6 5" : n.from_agency ? "10 4" : undefined}
              />
            </g>
          ))}
          {sichtbare.map((n) => (
            <line
              key={`linie-${n.id}`}
              className="gcf-linie"
              ref={(el) => {
                if (el) linienRef.current.set(n.id, el);
                else linienRef.current.delete(n.id);
              }}
              stroke={FARBWERT[n.color]}
              strokeWidth={1.5}
              strokeDasharray="4 4"
              strokeOpacity={n.done ? 0.4 : 0.85}
              style={{ opacity: 0 }}
            />
          ))}
          {entwurf?.zug && (
            <path
              ref={entwurfPfadRef}
              fill="none"
              stroke={FARBWERT[zeichenFarbe]}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.9}
            />
          )}
          {zeichnetGerade && (
            <path
              ref={liveZugRef}
              fill="none"
              stroke={FARBWERT[zeichenFarbe]}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>

        {/* Die Zettel an den eingekreisten Bereichen, zugleich die Trefferfläche. */}
        {striche.map((n) => (
          <button
            key={`zettel-${n.id}`}
            type="button"
            ref={(el) => {
              if (el) zettelRef.current.set(n.id, el);
              else zettelRef.current.delete(n.id);
            }}
            onPointerDown={(e) => {
              // Sonst beginnt im Einkreisen-Modus ein Strich unter dem Zettel.
              e.stopPropagation();
              verschieben(n, e, (bewegt) => {
                geradeGezogenRef.current = bewegt;
              });
            }}
            data-gcf-marke=""
            onClick={(e) => {
              e.stopPropagation();
              if (geradeGezogenRef.current) {
                geradeGezogenRef.current = false;
                return;
              }
              setOffen(offen === n.id ? null : n.id);
            }}
            title="Klicken zum Öffnen, ziehen zum Verschieben"
            aria-label={`${wer(n)}, eingekreist: ${n.body ?? "ohne Text"}${n.done ? ", erledigt" : ""}${
              n.replies.length ? `, ${n.replies.length} Antwort${n.replies.length === 1 ? "" : "en"}` : ""
            }`}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              opacity: 0,
              maxWidth: 240,
              textAlign: "left",
              margin: "6px 0 0 6px",
              padding: "5px 8px",
              borderRadius: 7,
              border: `1px solid ${FARBWERT[n.color]}`,
              borderLeftWidth: 3,
              background: T.flaeche,
              color: T.text,
              font: `400 12px/1.35 ${T.schrift}`,
              boxShadow: "0 2px 10px rgba(0,0,0,.18)",
              cursor: "grab",
              touchAction: "none",
              display: offen === n.id ? "none" : "block",
              textDecoration: n.done ? "line-through" : "none",
            }}
          >
            {/* Die Begrenzung auf drei Zeilen sitzt INNEN: Am Knopf selbst schaute die
                vierte Zeile durch den Innenabstand unten heraus (gesehen 2026-10-15). */}
            <span
              style={{
                display: "-webkit-box",
                WebkitLineClamp: 3,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {n.from_agency && (
                // Text in Vordergrundfarbe, nicht in Blau: Blau auf dem dunklen
                // Grund fällt unter 4,5:1 (axe, 27.09.2026). Die Farbe trägt
                // der linke Rand.
                <strong style={{ fontWeight: 600 }}>{agenturArt(n.kind, n.author_label)}: </strong>
              )}
              {n.body ?? "✎ ohne Text"}
            </span>
            {n.replies.some((a) => a.from_agency) && !n.from_agency && (
              <span style={{ display: "block", marginTop: 3, color: T.leise, fontWeight: 600 }}>
                ↳ Antwort von {vorname(n.replies.find((a) => a.from_agency)?.author_label) ?? "Lenny"}
              </span>
            )}
          </button>
        ))}

        {pins.map((n) => (
          <button
            key={n.id}
            type="button"
            ref={(el) => {
              if (el) markenRef.current.set(n.id, el);
              else markenRef.current.delete(n.id);
            }}
            data-gcf-marke=""
            onPointerDown={(e) => {
              if (!darfVerschieben(n)) return;
              // Sonst setzt der Kommentar-Modus unter dem Punkt eine neue Anmerkung.
              e.stopPropagation();
              punktZiehen(n, e);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (geradeGezogenRef.current) {
                geradeGezogenRef.current = false;
                return;
              }
              setOffen(offen === n.id ? null : n.id);
            }}
            aria-label={`${wer(n)} ${nummerVon(n)}${n.done ? ", erledigt" : ""}${
              n.replies.length ? `, ${n.replies.length} Antwort${n.replies.length === 1 ? "" : "en"}` : ""
            }: ${n.body ?? ""}`}
            title={
              darfVerschieben(n)
                ? `${n.body ?? ""}\n(Klicken zum Öffnen, ziehen zum Verschieben)`
                : (n.body ?? undefined)
            }
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              opacity: 0,
              width: 26,
              height: 26,
              marginLeft: -13,
              marginTop: -13,
              borderRadius: n.from_agency ? 7 : "50%",
              border: "2px solid #fff",
              background: n.done ? "#7c776d" : FARBWERT[n.color],
              color: "#fff",
              font: `600 12px/1 ${T.schrift}`,
              boxShadow: "0 1px 6px rgba(0,0,0,.35)",
              cursor: darfVerschieben(n) ? "grab" : "pointer",
              // Am Handy: Ein Zug am eigenen Punkt verschiebt ihn, statt die Seite zu scrollen.
              touchAction: darfVerschieben(n) ? "none" : undefined,
              textDecoration: n.done ? "line-through" : "none",
            }}
          >
            {nummerVon(n)}
            {/* Ein Punkt am Rand: Hier hat jemand geantwortet. */}
            {n.replies.length > 0 && (
              <span
                aria-hidden
                style={{
                  position: "absolute",
                  top: -4,
                  right: -4,
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: T.primaer,
                  border: "2px solid #fff",
                }}
              />
            )}
          </button>
        ))}
      </aside>

      {modus === "aendern" && !aendern && (
        <div
          ref={schwebeRef}
          aria-hidden
          {...{ [OVERLAY_ATTR]: "" }}
          style={{
            position: "fixed",
            left: 0,
            top: 0,
            opacity: 0,
            zIndex: EBENE,
            pointerEvents: "none",
            boxSizing: "border-box",
            border: `2px dashed ${FARBWERT.gruen}`,
            borderRadius: 6,
          }}
        />
      )}

      {aendern && (
        <AenderFeld
          key={`${aendern.punkt.x}:${aendern.punkt.y}`}
          entwurf={aendern}
          mitNamen={mitNamen}
          personen={personen ?? []}
          hinweisZeile={einstellung.hinweis}
          mitKi={umschreiben}
          stelle={aendern.ziel.text ? stellenLabel(aendern.ziel.text, sektionsWurzel(aendern.ziel.text)).slice(0, 120) : "Text"}
          laeuft={laeuft}
          onAbbruch={() => setAendern(null)}
          onSpeichern={aenderungSpeichern}
        />
      )}

      {entwurf && (
        <EntwurfsFeld
          einstellung={lenny ? { ...einstellung, autorName: lenny.name } : einstellung}
          personen={personen ?? []}
          entwurf={entwurf}
          farbe={zeichenFarbe}
          lennyArt={lenny ? lennyArt : undefined}
          laeuft={laeuft}
          nachfrageMoeglich={nachfrage && kiErlaubt && !lenny}
          onAbbruch={() => setEntwurf(null)}
          onSpeichern={entwurfAbschicken}
          onNachfragen={(text) =>
            feedbackApi.nachfrage({ text: text || null, seite: pfad, stelle: entwurf.anchor_label })
          }
          onFormTauschen={
            entwurf.geglaettet && entwurf.freihand
              ? () =>
                  setEntwurf({
                    ...entwurf,
                    zug: entwurf.zug === entwurf.geglaettet ? entwurf.freihand : entwurf.geglaettet,
                  })
              : undefined
          }
        />
      )}

      {offeneNotiz && (
        <NotizFenster
          notiz={offeneNotiz}
          nummer={nummerVon(offeneNotiz)}
          laeuft={laeuft}
          darfLoeschen={offeneNotiz.eigen || Boolean(lenny && offeneNotiz.from_agency)}
          alsLenny={Boolean(lenny)}
          onSchliessen={() => setOffen(null)}
          onAbhaken={() => void mitMeldung(feedbackApi.erledigt(offeneNotiz.id, !offeneNotiz.done))}
          onLoeschen={async () => {
            if (await mitMeldung(feedbackApi.loeschen(offeneNotiz.id))) setOffen(null);
          }}
          onAntworten={(text) => mitMeldung(feedbackApi.antworten(offeneNotiz.id, text))}
          onZiehen={(e) => verschieben(offeneNotiz, e)}
          onPfeil={(d) => verschiebenPerTaste(offeneNotiz, d)}
          onZurueck={() => versatzMerken(offeneNotiz.id, null)}
        />
      )}

      <Leiste
        modus={modus}
        setModus={(m) => {
          setModus(m);
          setEntwurf(null);
          setAendern(null);
          setOffen(null);
        }}
        kannAendern={kannAendern}
        vorschlaege={vorschlaege.length}
        zeigeVorschlaege={zeigeVorschlaege}
        setZeigeVorschlaege={(an) => {
          setAendern(null);
          setZeigeVorschlaege(an);
        }}
        farbe={farbe}
        setFarbe={setFarbe}
        lenny={lenny}
        lennyArt={lennyArt}
        setLennyArt={setLennyArt}
        zeigeErledigte={zeigeErledigte}
        setZeigeErledigte={setZeigeErledigte}
        offeneAnzahl={offeneAnzahl}
        listeAuf={listeAuf}
        setListeAuf={setListeAuf}
        pruefbar={Boolean(lenny && pruefung)}
        pruefAuf={pruefAuf}
        setPruefAuf={(auf) => {
          setPruefAuf(auf);
          if (auf) {
            setListeAuf(false);
            setIdeeAuf(false);
          }
        }}
        ideen={ideen}
        ideeAuf={ideeAuf}
        setIdeeAuf={(auf) => {
          setIdeeAuf(auf);
          if (auf) {
            setEntwurf(null);
            setOffen(null);
            setListeAuf(false);
          }
        }}
      />

      {ideeAuf && (
        <IdeeFeld
          einstellung={einstellung}
          personen={personen ?? []}
          onAbbruch={() => setIdeeAuf(false)}
          onSenden={async (idee, name) => {
            if (!einstellung.ohneName && name.trim()) nameMerken(name);
            const antwort = await feedbackApi.idee({ ...idee, seite: pfad });
            if (!antwort.ok) {
              setMeldung(antwort.fehler);
              return false;
            }
            setIdeeAuf(false);
            setMeldung("Idee an Lenny geschickt. Er entscheidet, ob daraus eine Aufgabe wird.");
            return true;
          }}
        />
      )}

      {listeAuf && (
        <SeitenListe
          alle={alle}
          pfad={pfad}
          zeigeErledigte={zeigeErledigte}
          nummerVon={nummerVon}
          onSchliessen={() => setListeAuf(false)}
          onSpringen={(n) => {
            if (n.path !== ALLE_SEITEN && normPfad(n.path) !== pfad) {
              setOffen(null);
              setSprung(n);
              router.push(n.path);
              return;
            }
            setOffen(n.id);
            findeAnker(n.anchor_selector)?.scrollIntoView({ block: "center", behavior: "smooth" });
          }}
          onAbhaken={(n) => void mitMeldung(feedbackApi.erledigt(n.id, !n.done))}
          onKopieren={() => void exportieren()}
        />
      )}

      {pruefAuf && lenny && pruefung && (
        <PruefLeiste
          pfad={pfad}
          alle={alle}
          onSchliessen={() => setPruefAuf(false)}
          onMeldung={setMeldung}
          onNeuLaden={() => void neuLaden()}
          onSeite={(ziel) => {
            setOffen(null);
            router.push(ziel);
          }}
        />
      )}

      {meldung && (
        <div
          {...{ [OVERLAY_ATTR]: "" }}
          role="status"
          className="gcf-meldung"
          onClick={() => setMeldung(null)}
          style={{
            position: "fixed",
            bottom: 84,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: EBENE + 3,
            background: T.text,
            color: T.flaeche,
            padding: "8px 14px",
            borderRadius: 999,
            font: `500 13px/1.4 ${T.schrift}`,
            cursor: "pointer",
            maxWidth: "min(90vw, 420px)",
          }}
        >
          {meldung}
        </div>
      )}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

function Leiste(props: {
  modus: Modus;
  setModus: (m: Modus) => void;
  farbe: KundenFarbe;
  setFarbe: (f: KundenFarbe) => void;
  kannAendern: boolean;
  vorschlaege: number;
  zeigeVorschlaege: boolean;
  setZeigeVorschlaege: (an: boolean) => void;
  zeigeErledigte: boolean;
  setZeigeErledigte: (b: boolean) => void;
  offeneAnzahl: number;
  listeAuf: boolean;
  setListeAuf: (b: boolean) => void;
  pruefbar: boolean;
  pruefAuf: boolean;
  setPruefAuf: (b: boolean) => void;
  ideen: boolean;
  ideeAuf: boolean;
  setIdeeAuf: (b: boolean) => void;
  lenny: Agentur | null;
  lennyArt: LennyArt;
  setLennyArt: (a: LennyArt) => void;
}) {
  // Gemerkt, weil die Leiste im Alltag stört und im Termin gebraucht wird —
  // beides soll man einmal einstellen, nicht auf jeder Seite. Standard: zu.
  // Der Einstieg ist der `?`-Knopf in der Navigation (knopf.tsx).
  const [offen, setOffen] = useLeisteOffen();
  const eingeklappt = !offen;
  const { knoepfe } = useEinstieg();
  const schmal = useSchmal();
  const [mehr, setMehr] = useState(false);

  // Verschiebbar (Lenny, 2026-10-01): Die Leiste liegt sonst unten in der
  // Mitte — genau dort, wo auf vielen Seiten der Inhalt steht, um den es
  // geht. `null` = Standardplatz; gemerkt je Browser, für alle Seiten.
  const [lage, setLage] = useLocalStorageState<Versatz | null>("gcf-leiste-lage", null);
  const leisteRef = useRef<HTMLElement>(null);
  const [, neuZeichnen] = useState(0);
  useEffect(() => {
    // Wird das Fenster kleiner, rückt die Leiste mit, statt herauszufallen.
    const beiGroesse = () => neuZeichnen((n) => n + 1);
    window.addEventListener("resize", beiGroesse);
    return () => window.removeEventListener("resize", beiGroesse);
  }, []);

  /** Hält die Leiste ganz im Fenster. */
  const einpassen = (v: Versatz): Versatz => {
    const box = leisteRef.current?.getBoundingClientRect();
    const breite = box?.width ?? 320;
    const hoehe = box?.height ?? 56;
    return {
      x: Math.round(Math.min(Math.max(v.x, 8), Math.max(8, window.innerWidth - breite - 8))),
      y: Math.round(Math.min(Math.max(v.y, 8), Math.max(8, window.innerHeight - hoehe - 8))),
    };
  };

  const ziehen = (e: React.PointerEvent) => {
    const el = leisteRef.current;
    if (!el) return;
    e.preventDefault();
    const box = el.getBoundingClientRect();
    const start = { x: box.left, y: box.top };
    // Während des Zuges direkt am Element, gespeichert wird beim Loslassen —
    // ein Speicher-Schreibvorgang je Mausbewegung wäre zäh.
    ziehenStarten(e, {
      beiZug: (d) => {
        const v = einpassen({ x: start.x + d.x, y: start.y + d.y });
        el.style.left = `${v.x}px`;
        el.style.top = `${v.y}px`;
        el.style.bottom = "auto";
        el.style.transform = "none";
      },
      beiEnde: (d, bewegt) => {
        if (bewegt) setLage(einpassen({ x: start.x + d.x, y: start.y + d.y }));
      },
    });
  };

  const perTaste = (d: Versatz) => {
    const box = leisteRef.current?.getBoundingClientRect();
    if (!box) return;
    setLage(einpassen({ x: box.left + d.x, y: box.top + d.y }));
  };

  const platz: React.CSSProperties = lage
    ? (() => {
        const v = einpassen(lage);
        return { left: v.x, top: v.y, bottom: "auto", transform: "none" };
      })()
    : { bottom: 16, left: "50%", transform: "translateX(-50%)" };

  // Der KI-Knopf sitzt auf dem Handy über der Leiste (0.13.0). Deren Höhe
  // schwankt mit dem Umbruch (mit „Idee“ zwei Zeilen), deshalb gemessen und
  // als `--gcf-leiste-hoehe` an <html> gemeldet (styles.css).
  useEffect(() => {
    const el = leisteRef.current;
    const html = document.documentElement;
    if (!el || eingeklappt) {
      html.style.removeProperty("--gcf-leiste-hoehe");
      return;
    }
    const melden = () => html.style.setProperty("--gcf-leiste-hoehe", `${Math.round(el.getBoundingClientRect().height)}px`);
    melden();
    const beobachter = new ResizeObserver(melden);
    beobachter.observe(el);
    return () => {
      beobachter.disconnect();
      html.style.removeProperty("--gcf-leiste-hoehe");
    };
  }, [eingeklappt, knoepfe, schmal]);

  // Die KI-Hilfe rückt auf dem Handy nach unten, sobald die Leiste nur noch
  // ein Stift ist (styles.css). Ein Attribut statt geteiltem State: Die beiden
  // Teile des Werkzeugs sind getrennt eingebunden.
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.gcfLeiste = eingeklappt ? "zu" : "auf";
    return () => {
      delete html.dataset.gcfLeiste;
    };
  }, [eingeklappt]);

  const modi: { wert: Modus; label: string; hinweis: string }[] = [
    { wert: "ansehen", label: "Ansehen", hinweis: "Seite normal bedienen" },
    ...(props.kannAendern
      ? [{ wert: "aendern" as const, label: "Ändern", hinweis: "Text anklicken und direkt umschreiben oder löschen lassen" }]
      : []),
    { wert: "kommentar", label: "Kommentieren", hinweis: "Irgendwohin klicken und schreiben" },
    { wert: "zeichnen", label: "Einkreisen", hinweis: "Mit gedrückter Maus einen Bereich einkreisen" },
  ];

  // Eingeklappt mit `?`-Knopf in der Navigation: nichts. Nichts schwebt über
  // der Seite, solange niemand anmerken will.
  if (eingeklappt && knoepfe > 0) return null;

  // Eingeklappt ohne Knopf: der Stift unten links als Notnagel — sonst gäbe
  // es keinen Weg hinein. Auf dem Handy verdeckt eine Leiste in der Mitte
  // genau die Stelle, die man gerade prüfen will.
  if (eingeklappt) {
    return (
      <aside {...{ [OVERLAY_ATTR]: "" }} aria-label="Anmerkungen" className="gcf-stift-ecke">
        <button
          type="button"
          className="gcf-stift"
          onClick={() => setOffen(true)}
          aria-expanded={false}
          aria-label={`Anmerkungen öffnen, ${props.offeneAnzahl} offen auf dieser Seite`}
          title="Anmerkungen öffnen"
        >
          <Stift size={20} />
          {props.offeneAnzahl > 0 && (
            <span aria-hidden className="gcf-stift-zahl">
              {props.offeneAnzahl > 99 ? "99+" : props.offeneAnzahl}
            </span>
          )}
        </button>
      </aside>
    );
  }

  if (schmal) {
    const zeichen: Record<Modus, React.ReactNode> = {
      ansehen: <Auge size={22} />,
      aendern: <TextStift size={22} />,
      kommentar: <Blase size={22} />,
      zeichnen: <Kringel size={22} />,
    };
    const kurz: Record<Modus, string> = { ansehen: "Ansehen", aendern: "Ändern", kommentar: "Notiz", zeichnen: "Einkreisen" };
    const tipp: Record<Modus, string | null> = {
      ansehen: null,
      aendern: "Tippe auf einen Text zum Ändern oder Löschen.",
      kommentar: "Tippe auf die Stelle, um die es geht.",
      zeichnen: "Kreise die Stelle mit dem Finger ein. Zum Scrollen auf „Ansehen“ wechseln.",
    };
    return (
      <aside ref={leisteRef} {...{ [OVERLAY_ATTR]: "" }} aria-label="Anmerkungen" className="gcf-leiste gcf-handy" style={{ zIndex: EBENE + 2 }}>
        {mehr && (
          <div className="gcf-handy-mehr" id="gcf-handy-mehr">
            {props.lenny ? (
              <div role="radiogroup" aria-label="Art" className="gcf-handy-reihe">
                {LENNY_ARTEN.map((a) => (
                  <button key={a.wert} type="button" role="radio" aria-checked={props.lennyArt === a.wert} className="gcf-handy-knopf" onClick={() => props.setLennyArt(a.wert)}>
                    {a.label}
                  </button>
                ))}
              </div>
            ) : (
              <div role="radiogroup" aria-label="Farbe der Markierung" className="gcf-handy-reihe">
                {KUNDEN_FARBEN.map((f) => (
                  <button key={f} type="button" role="radio" aria-checked={props.farbe === f} className="gcf-handy-knopf" onClick={() => props.setFarbe(f)}>
                    <span aria-hidden style={{ width: 16, height: 16, borderRadius: "50%", background: FARBWERT[f], flex: "none" }} />
                    {f === "rot" ? "Muss geändert werden" : "Alles andere"}
                  </button>
                ))}
              </div>
            )}
            <div className="gcf-handy-reihe">
              <button
                type="button"
                className="gcf-handy-knopf"
                aria-label={`Liste der Anmerkungen, ${props.offeneAnzahl} offen`}
                onClick={() => {
                  setMehr(false);
                  props.setListeAuf(true);
                }}
              >
                Alle ansehen ({props.offeneAnzahl})
              </button>
              {props.ideen && !props.lenny && (
                <button
                  type="button"
                  className="gcf-handy-knopf"
                  onClick={() => {
                    setMehr(false);
                    props.setIdeeAuf(true);
                  }}
                >
                  Idee schicken
                </button>
              )}
              {props.pruefbar && (
                <button
                  type="button"
                  className="gcf-handy-knopf"
                  aria-pressed={props.pruefAuf}
                  onClick={() => {
                    setMehr(false);
                    props.setPruefAuf(!props.pruefAuf);
                  }}
                >
                  Prüfen
                </button>
              )}
            </div>
            <label className="gcf-haken gcf-handy-knopf">
              <input type="checkbox" checked={props.zeigeErledigte} onChange={(e) => props.setZeigeErledigte(e.target.checked)} />
              <span aria-hidden className="gcf-haken-kasten">
                <Haken size={11} />
              </span>
              Erledigte auch zeigen
            </label>
            <div className="gcf-handy-reihe">
              {props.lenny && (
                <button
                  type="button"
                  className="gcf-handy-knopf"
                  onClick={() => {
                    if (window.confirm(`Als ${vorname(props.lenny?.name) ?? "Lenny"} abmelden?`)) agenturAbmelden();
                  }}
                >
                  Als {vorname(props.lenny.name) ?? "Lenny"} abmelden
                </button>
              )}
              <button
                type="button"
                className="gcf-handy-knopf"
                onClick={() => {
                  setMehr(false);
                  props.setModus("ansehen");
                  props.setListeAuf(false);
                  setOffen(false);
                }}
              >
                Werkzeug schließen
              </button>
            </div>
          </div>
        )}
        {!mehr && tipp[props.modus] && <p className="gcf-handy-tipp">{tipp[props.modus]}</p>}
        {!mehr && props.vorschlaege > 0 && (
          <div role="group" aria-label="Welche Fassung der Seite" className="gcf-handy-fassung">
            {([false, true] as const).map((an) => (
              <button key={String(an)} type="button" aria-pressed={props.zeigeVorschlaege === an} onClick={() => props.setZeigeVorschlaege(an)}>
                {an ? `Vorschläge (${props.vorschlaege})` : "Original"}
              </button>
            ))}
          </div>
        )}
        <div className="gcf-handy-tabs">
          <div role="radiogroup" aria-label="Werkzeug">
            {modi.map((m) => (
              <button
                key={m.wert}
                type="button"
                role="radio"
                aria-checked={props.modus === m.wert}
                aria-label={m.label}
                onClick={() => {
                  setMehr(false);
                  props.setModus(m.wert);
                }}
              >
                {zeichen[m.wert]}
                <span aria-hidden>{kurz[m.wert]}</span>
              </button>
            ))}
          </div>
          <button type="button" aria-expanded={mehr} aria-controls="gcf-handy-mehr" onClick={() => setMehr(!mehr)}>
            <Mehr size={22} />
            <span>Mehr</span>
          </button>
        </div>
      </aside>
    );
  }

  // ⚠️ Landmark AUSSEN, Werkzeugleiste INNEN (Katalognote, Entscheidung 4).
  return (
    <aside
      ref={leisteRef}
      {...{ [OVERLAY_ATTR]: "" }}
      aria-label="Anmerkungen"
      // Ab 768 px bleibt rechts Platz für den Knopf der KI-Hilfe (styles.css).
      className="gcf-leiste"
      data-verschoben={lage ? "" : undefined}
      style={{
        position: "fixed",
        ...platz,
        zIndex: EBENE + 2,
        minWidth: 0,
      }}
    >
      <div
        role="toolbar"
        className="gcf-balken"
        aria-label="Werkzeuge für Anmerkungen"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
          justifyContent: "center",
          background: T.leiste,
          border: `1px solid ${T.kante}`,
          borderRadius: 12,
          padding: 8,
          boxShadow: "0 6px 24px rgba(0,0,0,.18)",
        }}
      >
        <button
          type="button"
          className="gcf-griff"
          onPointerDown={ziehen}
          onKeyDown={(e) => {
            const d = pfeilVersatz(e);
            if (!d) return;
            e.preventDefault();
            perTaste(d);
          }}
          onDoubleClick={() => setLage(null)}
          aria-label="Leiste verschieben (Pfeiltasten), Doppelklick legt sie zurück nach unten in die Mitte"
          title="Ziehen zum Verschieben · Doppelklick: zurück nach unten"
        >
          <Griff size={16} />
        </button>

        <div role="radiogroup" aria-label="Werkzeug" style={{ display: "flex", gap: 4 }}>
          {modi.map((m) => (
            <button
              key={m.wert}
              type="button"
              role="radio"
              className="gcf-lb"
              aria-checked={props.modus === m.wert}
              title={m.hinweis}
              onClick={() => props.setModus(m.wert)}
              style={{
                ...knopfStil,
                background: props.modus === m.wert ? T.primaer : T.flaeche,
                color: props.modus === m.wert ? T.primaerText : T.text,
                fontWeight: props.modus === m.wert ? 600 : 500,
              }}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* „Idee“ gehört zu den Werkzeugen, nicht zur Ansicht (Lenny, 2026-10-15). */}
        {props.ideen && !props.lenny && (
          <button
            type="button"
            className="gcf-lb"
            style={knopfStil}
            aria-pressed={props.ideeAuf}
            title="Eine Idee oder einen Wunsch an Lenny schicken — ohne bestimmte Stelle"
            onClick={() => props.setIdeeAuf(!props.ideeAuf)}
          >
            Idee
          </button>
        )}

        {props.lenny ? (
          // Lenny zeichnet immer in seiner Farbe; er wählt die Art (0.15.0).
          <div
            role="radiogroup"
            aria-label="Art"
            style={{ display: "flex", gap: 3, paddingLeft: 6, borderLeft: `1px solid ${T.kante}` }}
          >
            {LENNY_ARTEN.map((a) => (
              <button
                key={a.wert}
                type="button"
                role="radio"
                aria-checked={props.lennyArt === a.wert}
                title={a.hinweis}
                onClick={() => props.setLennyArt(a.wert)}
                style={{
                  ...knopfStil,
                  borderColor: FARBWERT.blau,
                  background: props.lennyArt === a.wert ? FARBWERT.blau : T.flaeche,
                  color: props.lennyArt === a.wert ? "#fff" : FARBWERT.blau,
                  fontWeight: 600,
                }}
              >
                {a.label}
              </button>
            ))}
          </div>
        ) : (
          <div
            role="radiogroup"
            aria-label="Farbe"
            style={{ display: "flex", gap: 3, paddingLeft: 6, borderLeft: `1px solid ${T.kante}` }}
          >
            {KUNDEN_FARBEN.map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={props.farbe === f}
                aria-label={FARBNAME[f]}
                title={f === "rot" ? "Rot: muss geändert werden" : "Grün: alles andere"}
                onClick={() => props.setFarbe(f)}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: "50%",
                  background: FARBWERT[f],
                  border: props.farbe === f ? `3px solid ${T.text}` : `1px solid ${T.kante}`,
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
        )}

        <div style={{ display: "flex", gap: 4, paddingLeft: 6, borderLeft: `1px solid ${T.kante}` }}>
          <button
            type="button"
            className="gcf-lb"
            style={knopfStil}
            aria-pressed={props.listeAuf}
            aria-label={`Liste der Anmerkungen, ${props.offeneAnzahl} offen`}
            onClick={() => props.setListeAuf(!props.listeAuf)}
          >
            {props.offeneAnzahl} offen
          </button>

          {/* Ein echtes Kästchen, nur neu gezeichnet: Tastatur, Leertaste und
              Screenreader kommen vom Browser (styles.css, `.gcf-haken`). */}
          <label className="gcf-haken gcf-lb" style={{ ...knopfStil, color: props.zeigeErledigte ? T.text : T.leise }}>
            <input
              type="checkbox"
              checked={props.zeigeErledigte}
              onChange={(e) => props.setZeigeErledigte(e.target.checked)}
            />
            <span aria-hidden className="gcf-haken-kasten">
              <Haken size={11} />
            </span>
            Erledigte
          </label>

          {props.vorschlaege > 0 && (
            <div
              role="group"
              aria-label="Welche Fassung der Seite"
              style={{ display: "flex", gap: 2, padding: 2, border: `1px solid ${T.kante}`, borderRadius: 8 }}
            >
              {([false, true] as const).map((an) => (
                <button
                  key={String(an)}
                  type="button"
                  aria-pressed={props.zeigeVorschlaege === an}
                  title={an ? "Die Seite mit den vorgeschlagenen Änderungen" : "Die Seite, wie sie wirklich ist"}
                  onClick={() => props.setZeigeVorschlaege(an)}
                  style={{
                    ...knopfStil,
                    padding: "5px 9px",
                    border: "none",
                    background: props.zeigeVorschlaege === an ? T.primaer : "transparent",
                    color: props.zeigeVorschlaege === an ? T.primaerText : T.text,
                  }}
                >
                  {an ? `Vorschläge (${props.vorschlaege})` : "Original"}
                </button>
              ))}
            </div>
          )}

          {props.pruefbar && (
            <button
              type="button"
              className="gcf-lb"
              style={{ ...knopfStil, ...(props.pruefAuf ? { background: T.primaer, color: T.primaerText } : {}) }}
              aria-pressed={props.pruefAuf}
              title="Erledigte Anmerkungen prüfen: vorher, was geändert wurde, jetzt"
              onClick={() => props.setPruefAuf(!props.pruefAuf)}
            >
              Prüfen
            </button>
          )}
        </div>

        {props.lenny && (
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Als ${vorname(props.lenny?.name) ?? "Lenny"} abmelden? In diesem Browser zeichnest du danach wieder als Besucher.`)) agenturAbmelden();
            }}
            title={`Angemeldet als ${props.lenny.name} bis ${new Date(props.lenny.bis).toLocaleDateString("de-DE")} · Klicken zum Abmelden`}
            style={{
              ...knopfStil,
              background: FARBWERT.blau,
              color: "#fff",
              border: "none",
              fontWeight: 600,
            }}
          >
            Als {vorname(props.lenny.name) ?? "Lenny"} ✕
          </button>
        )}

        {/* Mit `?` in der Navigation schließt das `?` die Leiste — ein zweiter
            Knopf dafür wäre doppelt. Ohne ihn bleibt „Einklappen" der Weg. */}
        {knoepfe === 0 && (
          <button
            type="button"
            className="gcf-lb"
            style={{ ...knopfStil, display: "inline-flex", alignItems: "center", gap: 4 }}
            onClick={() => {
              props.setModus("ansehen");
              props.setListeAuf(false);
              setOffen(false);
            }}
            aria-expanded
            aria-label="Leiste einklappen"
            title="Leiste einklappen — der Stift unten links holt sie zurück"
          >
            <Runter size={14} />
            <span className="gcf-nur-breit">Einklappen</span>
          </button>
        )}
      </div>
    </aside>
  );
}

/** Wert der Auswahl „Jemand anderes …" — kein Name kann so heißen (Steuerzeichen). */
const ANDERE = "\u0000andere";

/**
 * Eine Idee an Lenny (0.12.0): alles, was keine Änderung an einer bestimmten
 * Stelle ist — neue Funktion, neue Seite, anderer Ablauf. Wird im Projektraum
 * ein Vorschlag, über den Lenny entscheidet.
 */
function IdeeFeld(props: {
  einstellung: OverlayModus;
  personen: string[];
  onAbbruch: () => void;
  onSenden: (idee: Omit<NeueIdee, "seite">, name: string) => Promise<boolean>;
}) {
  const [titel, setTitel] = useState("");
  const [beschreibung, setBeschreibung] = useState("");
  const [name, setName] = useState(gespeicherterName);
  const [laeuft, setLaeuft] = useState(false);
  const mitNamen = !props.einstellung.ohneName && !props.einstellung.autorName;
  const mitAuswahl = mitNamen && props.personen.length > 0;
  const darf = Boolean(titel.trim()) && (!mitAuswahl || Boolean(name.trim())) && !laeuft;
  const feldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    feldRef.current?.focus();
  }, []);

  const feldStil: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    font: `400 14px/1.45 ${T.schrift}`,
    color: T.text,
    background: T.grund,
    padding: 8,
    border: `1px solid ${T.kante}`,
    borderRadius: 6,
  };

  const senden = async () => {
    if (!darf) return;
    setLaeuft(true);
    await props.onSenden({ titel: titel.trim(), beschreibung: beschreibung.trim() || null }, name);
    setLaeuft(false);
  };

  return (
    <aside
      {...{ [OVERLAY_ATTR]: "" }}
      role="dialog"
      className="gcf-blatt"
      aria-labelledby="gcf-idee-titel"
      style={{
        position: "fixed",
        left: "50%",
        bottom: 96,
        transform: "translateX(-50%)",
        width: "min(340px, calc(100vw - 24px))",
        zIndex: EBENE + 3,
        background: T.flaeche,
        color: T.text,
        border: `1px solid ${T.kante}`,
        borderRadius: 10,
        padding: 12,
        boxShadow: "0 8px 30px rgba(0,0,0,.2)",
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") props.onAbbruch();
      }}
    >
      <p id="gcf-idee-titel" style={{ ...kleinStil, fontWeight: 600, color: T.text, marginBottom: 2 }}>
        Idee an Lenny
      </p>
      <p style={{ ...kleinStil, marginBottom: 8 }}>
        Neue Funktion, neue Seite, anderer Ablauf. Lenny entscheidet, ob daraus eine Aufgabe wird.
      </p>
      <label htmlFor="gcf-idee-kurz" className="gcf-sr">
        Die Idee in einem Satz
      </label>
      <input
        id="gcf-idee-kurz"
        ref={feldRef}
        value={titel}
        maxLength={200}
        placeholder="Die Idee in einem Satz"
        onChange={(e) => setTitel(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void senden();
          }
        }}
        style={feldStil}
      />
      <label htmlFor="gcf-idee-mehr" className="gcf-sr">
        Mehr dazu (optional)
      </label>
      <textarea
        id="gcf-idee-mehr"
        value={beschreibung}
        maxLength={4000}
        rows={3}
        placeholder="Mehr dazu (optional)"
        onChange={(e) => setBeschreibung(e.target.value)}
        style={{ ...feldStil, marginTop: 6, resize: "vertical" }}
      />
      {props.einstellung.hinweis && (
        <p style={{ margin: "6px 0 0", font: `400 12px/1.4 ${T.schrift}`, color: T.leise }}>{props.einstellung.hinweis}</p>
      )}
      {mitAuswahl ? (
        <>
          <label htmlFor="gcf-idee-person" style={{ ...kleinStil, display: "block", marginTop: 8, marginBottom: 4 }}>
            Wer sind Sie?
          </label>
          <select
            id="gcf-idee-person"
            value={props.personen.includes(name) ? name : ""}
            onChange={(e) => setName(e.target.value)}
            style={{ ...feldStil, font: `400 13px/1.4 ${T.schrift}`, padding: "6px 8px" }}
          >
            <option value="" disabled>
              Bitte auswählen
            </option>
            {props.personen.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </>
      ) : (
        mitNamen &&
        !gespeicherterName() && (
          <input
            aria-label="Ihr Name (optional)"
            placeholder="Ihr Name (optional)"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            style={{ ...feldStil, marginTop: 6, font: `400 13px/1.4 ${T.schrift}`, padding: "6px 8px" }}
          />
        )
      )}
      <div className="gcf-fuss" style={{ display: "flex", gap: 6, marginTop: 8, justifyContent: "flex-end" }}>
        <button type="button" style={knopfStil} onClick={props.onAbbruch}>
          Abbrechen
        </button>
        <button
          type="button"
          disabled={!darf}
          onClick={() => void senden()}
          style={{
            ...knopfStil,
            background: T.primaer,
            color: T.primaerText,
            border: "none",
            fontWeight: 600,
            opacity: darf ? 1 : 0.5,
            cursor: darf ? "pointer" : "not-allowed",
          }}
        >
          {laeuft ? "Schickt…" : "Abschicken"}
        </button>
      </div>
    </aside>
  );
}

/** Das Textfeld für einen neuen Kommentar, direkt an der geklickten Stelle. */
function EntwurfsFeld(props: {
  einstellung: OverlayModus;
  personen: string[];
  entwurf: Entwurf;
  farbe: KundenFarbe | "blau";
  laeuft: boolean;
  /** 0.17.0: Die Sammelstelle fragt bei knappen Anmerkungen nach, und die Person hat der KI zugestimmt. */
  nachfrageMoeglich?: boolean;
  onNachfragen?: (text: string) => Promise<string[]>;
  onAbbruch: () => void;
  onSpeichern: (text: string, name: string) => void | Promise<void>;
  /** Nur bei geglätteter Form: zwischen Form und Freihand wechseln (0.13.0). */
  onFormTauschen?: () => void;
  /** Lenny mit Zugang (0.15.0): was er gerade setzt. */
  lennyArt?: LennyArt;
}) {
  const [text, setText] = useState("");
  const [name, setName] = useState(gespeicherterName);
  const mitNamen = !props.einstellung.ohneName && !props.einstellung.autorName;
  // Mit Personenliste (0.9.0) steht die Auswahl immer da, vorbelegt mit dem gemerkten Namen:
  // An einem geteilten Rechner wechselt so die Person, ohne den Browser-Speicher zu leeren.
  const mitAuswahl = mitNamen && props.personen.length > 0;
  // Ohne eigene Wahl: „Jemand anderes", wenn der gemerkte Name nicht in der Liste steht. Abgeleitet
  // statt beim Öffnen festgelegt, weil die Liste nach dem Feld ankommen kann.
  const [andereWahl, setAndere] = useState<boolean | null>(null);
  const andere = andereWahl ?? (Boolean(name.trim()) && !props.personen.includes(name));
  const auswahl = andere ? ANDERE : props.personen.includes(name) ? name : "";
  const nameFehlt = mitNamen && !mitAuswahl && !gespeicherterName();
  const feldRef = useRef<HTMLTextAreaElement>(null);

  // Rückfragen bei knappen Anmerkungen (0.17.0). Einmal je Entwurf; danach speichert jeder Klick,
  // auch unverändert („Trotzdem speichern“) — die Fragen sind ein Angebot, keine Hürde.
  const [fragen, setFragen] = useState<string[]>([]);
  const [fragtGerade, setFragtGerade] = useState(false);
  const [gefragt, setGefragt] = useState(false);
  const [textBeiFragen, setTextBeiFragen] = useState<string | null>(null);

  useEffect(() => {
    feldRef.current?.focus();
  }, []);

  const speichern = async () => {
    const t = text.trim();
    const nurEinkreisen = Boolean(props.entwurf.zug) && !t;
    if (props.nachfrageMoeglich && props.onNachfragen && !gefragt && !nurEinkreisen && istKnapp(t)) {
      setGefragt(true);
      setFragtGerade(true);
      const liste = await props.onNachfragen(t).catch(() => []);
      setFragtGerade(false);
      if (liste.length > 0) {
        setFragen(liste);
        setTextBeiFragen(t);
        feldRef.current?.focus();
        return;
      }
    }
    await props.onSpeichern(t, name);
  };

  // Lage (0.17.1): Das Fenster liegt immer ganz im sichtbaren Bereich, auch wenn es durch Rückfragen
  // wächst, und lässt sich über den Griff oben rechts verschieben. Kopf (mit Griff) und Knöpfe stehen
  // außerhalb der Scrollfläche, damit beides immer erreichbar bleibt.
  const breite = Math.min(290, window.innerWidth - 16);
  const asideRef = useRef<HTMLElement>(null);
  const [lage, setLage] = useState<Versatz | null>(null);
  const lageRef = useRef<Versatz | null>(null);
  lageRef.current = lage;

  const einpassen = (p: Versatz): Versatz => {
    const box = asideRef.current?.getBoundingClientRect();
    const w = box?.width ?? breite;
    const h = box?.height ?? 0;
    return {
      x: Math.round(Math.min(Math.max(p.x, 8), Math.max(8, window.innerWidth - w - 8))),
      y: Math.round(Math.min(Math.max(p.y, 8), Math.max(8, window.innerHeight - h - 8))),
    };
  };
  /** Wo es ohne Zug stehen würde: unter dem Absetzpunkt, am unteren Rand darüber. */
  const grundLage = (): Versatz => {
    const h = asideRef.current?.getBoundingClientRect().height ?? 240;
    const unten = props.entwurf.y + 14 + h <= window.innerHeight - 8;
    return einpassen({ x: props.entwurf.x - 10, y: unten ? props.entwurf.y + 14 : props.entwurf.y - h - 14 });
  };

  useLayoutEffect(() => {
    setLage(grundLage());
    const el = asideRef.current;
    if (!el) return;
    const nachmessen = () => setLage((l) => (l ? einpassen(l) : l));
    const beobachter = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(nachmessen);
    beobachter?.observe(el);
    window.addEventListener("resize", nachmessen);
    return () => {
      beobachter?.disconnect();
      window.removeEventListener("resize", nachmessen);
    };
    // Nur beim Öffnen: Danach bestimmt die Person die Lage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ziehen = (e: React.PointerEvent) => {
    const start = lageRef.current ?? grundLage();
    ziehenStarten(e, { beiZug: (d) => setLage(einpassen({ x: start.x + d.x, y: start.y + d.y })) });
  };
  const darf = Boolean(text.trim() || props.entwurf.zug) && (!mitAuswahl || Boolean(name.trim()));

  return (
    <aside
      ref={asideRef}
      className="gcf-blatt"
      {...{ [OVERLAY_ATTR]: "" }}
      role="dialog"
      aria-label="Neue Anmerkung"
      style={{
        position: "fixed",
        left: lage?.x ?? 12,
        top: lage?.y ?? 12,
        visibility: lage ? "visible" : "hidden",
        width: breite,
        maxHeight: "calc(100vh - 16px)",
        display: "flex",
        flexDirection: "column",
        zIndex: EBENE + 3,
        background: T.flaeche,
        color: T.text,
        border: `1px solid ${T.kante}`,
        borderTop: `3px solid ${FARBWERT[props.farbe]}`,
        borderRadius: 10,
        boxShadow: "0 8px 30px rgba(0,0,0,.2)",
      }}
    >
      {/* Kopfzeile mit Griff oben rechts: Ziehen verschiebt, Pfeiltasten am Griff auch, Doppelklick legt zurück. */}
      <div
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button")) return;
          e.preventDefault();
          ziehen(e);
        }}
        style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "10px 12px 6px", cursor: "grab", touchAction: "none" }}
      >
        <p style={{ ...kleinStil, fontWeight: 600, flex: 1, margin: 0 }}>
          {props.entwurf.zug ? "Eingekreist · " : ""}
          {props.entwurf.anchor_label}
        </p>
        <button
          type="button"
          className="gcf-ziehgriff"
          aria-label="Fenster verschieben (Pfeiltasten), Doppelklick legt es zurück"
          title="Ziehen zum Verschieben · Doppelklick: zurück"
          onPointerDown={(e) => {
            e.preventDefault();
            ziehen(e);
          }}
          onKeyDown={(e) => {
            const d = pfeilVersatz(e);
            if (!d) return;
            e.preventDefault();
            const von = lageRef.current ?? grundLage();
            setLage(einpassen({ x: von.x + d.x, y: von.y + d.y }));
          }}
          onDoubleClick={() => setLage(grundLage())}
          style={{
            ...knopfStil,
            border: "none",
            background: "transparent",
            padding: 4,
            color: T.leise,
            cursor: "grab",
            alignSelf: "flex-start",
            touchAction: "none",
          }}
        >
          <Griff size={16} />
        </button>
      </div>
      <div style={{ padding: "0 12px", overflowY: "auto", minHeight: 0, flex: "1 1 auto" }}>
      {props.entwurf.global && (
        <p style={{ ...kleinStil, marginTop: -2, marginBottom: 6 }}>Kopf- oder Fußbereich: steht auf allen Seiten.</p>
      )}
      {props.onFormTauschen && (
        <p style={{ ...kleinStil, marginTop: -2, marginBottom: 6 }}>
          {props.entwurf.zug === props.entwurf.geglaettet
            ? props.entwurf.form === "rechteck"
              ? "Zum Rechteck geglättet · "
              : "Zum Kreis geglättet · "
            : "Freihand · "}
          <button
            type="button"
            onClick={props.onFormTauschen}
            style={{ font: "inherit", color: T.text, background: "none", border: "none", padding: 0, textDecoration: "underline", cursor: "pointer" }}
          >
            {props.entwurf.zug === props.entwurf.geglaettet ? "Freihand zurück" : "Wieder glätten"}
          </button>
        </p>
      )}
      <label htmlFor="anmerkung-text" className="gcf-sr">
        Was fällt an dieser Stelle auf?
      </label>
      <textarea
        id="anmerkung-text"
        ref={feldRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          props.lennyArt
            ? LENNY_PLATZHALTER[props.lennyArt]
            : props.entwurf.zug
              ? "Was ist mit diesem Bereich?"
              : "Was fällt hier auf?"
        }
        rows={3}
        maxLength={4000}
        onKeyDown={(e) => {
          // Enter speichert, Umschalt+Enter macht einen Absatz.
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (darf && !fragtGerade) void speichern();
          }
        }}
        style={{
          width: "100%",
          boxSizing: "border-box",
          font: `400 14px/1.45 ${T.schrift}`,
          color: T.text,
          background: T.grund,
          padding: 8,
          border: `1px solid ${T.kante}`,
          borderRadius: 6,
          resize: "vertical",
        }}
      />
      {/* Aus der Rückfrage wird kein Pflichtfeld: Wer nichts ergänzt, speichert so, wie es ist. */}
      <div role="status" aria-live="polite">
        {fragtGerade && <p style={{ ...kleinStil, marginTop: 6 }}>Die KI überlegt, was noch fehlen könnte …</p>}
        {fragen.length > 0 && (
          <div className="gcf-rueckfragen">
            <p className="gcf-rueckfragen-titel">Kurze Rückfrage (die KI hilft beim Formulieren):</p>
            <ul>
              {fragen.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            <p className="gcf-klein">Ergänze es oben, oder speichere so, wie es ist.</p>
          </div>
        )}
      </div>
      {props.einstellung.hinweis && (
        <p style={{ margin: "6px 0 0", font: `400 12px/1.4 ${T.schrift}`, color: T.leise }}>{props.einstellung.hinweis}</p>
      )}
      {props.einstellung.autorName && (
        <p style={{ margin: "6px 0 0", font: `400 12px/1.4 ${T.schrift}`, color: T.text }}>
          Als: <strong style={{ fontWeight: 600 }}>{props.einstellung.autorName}</strong>
        </p>
      )}
      {mitAuswahl && (
        <>
          <label htmlFor="anmerkung-person" style={{ ...kleinStil, display: "block", marginTop: 8, marginBottom: 4 }}>
            Wer sind Sie?
          </label>
          <select
            id="anmerkung-person"
            value={auswahl}
            onChange={(e) => {
              const wert = e.target.value;
              setAndere(wert === ANDERE);
              setName(wert === ANDERE ? "" : wert);
            }}
            style={{
              width: "100%",
              boxSizing: "border-box",
              font: `400 13px/1.4 ${T.schrift}`,
              color: T.text,
              background: T.grund,
              padding: "6px 8px",
              border: `1px solid ${T.kante}`,
              borderRadius: 6,
            }}
          >
            <option value="" disabled>
              Bitte auswählen
            </option>
            {props.personen.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            <option value={ANDERE}>Jemand anderes …</option>
          </select>
        </>
      )}
      {(nameFehlt || (mitAuswahl && andere)) && (
        <input
          aria-label={mitAuswahl ? "Ihr Name" : "Ihr Name (optional)"}
          placeholder={mitAuswahl ? "Ihr Name" : "Ihr Name (optional)"}
          value={name}
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
          style={{
            width: "100%",
            boxSizing: "border-box",
            marginTop: 6,
            font: `400 13px/1.4 ${T.schrift}`,
            color: T.text,
            background: T.grund,
            padding: "6px 8px",
            border: `1px solid ${T.kante}`,
            borderRadius: 6,
          }}
        />
      )}
      </div>
      <div className="gcf-fuss" style={{ display: "flex", gap: 6, padding: "8px 12px 12px", justifyContent: "flex-end" }}>
        <button type="button" style={knopfStil} onClick={props.onAbbruch}>
          {props.entwurf.zug ? "Verwerfen" : "Abbrechen"}
        </button>
        <button
          type="button"
          disabled={!darf || props.laeuft || fragtGerade}
          onClick={() => void speichern()}
          style={{
            ...knopfStil,
            background: T.primaer,
            color: T.primaerText,
            border: "none",
            fontWeight: 600,
            opacity: darf ? 1 : 0.5,
            cursor: darf ? "pointer" : "not-allowed",
          }}
        >
          {props.laeuft
            ? "Speichert…"
            : fragtGerade
              ? "Einen Moment …"
              : fragen.length > 0 && text.trim() === textBeiFragen
                ? "Trotzdem speichern"
                : props.entwurf.zug && !text.trim()
                  ? "Nur einkreisen"
                  : "Speichern"}
        </button>
      </div>
    </aside>
  );
}

function zeit(iso: string): string {
  return new Date(iso).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Was an einer bestehenden Marke hängt: Text, Antworten, Haken, Löschen. */
function NotizFenster(props: {
  notiz: Anmerkung;
  nummer: number;
  laeuft: boolean;
  /** Eigene Anmerkung, oder Lenny mit Zugang bei einer GrowCore-Anmerkung (0.15.0). */
  darfLoeschen: boolean;
  /** Lenny schaut zu: Er beantwortet, er wird nicht gefragt. */
  alsLenny: boolean;
  onSchliessen: () => void;
  onAbhaken: () => void;
  onLoeschen: () => void;
  onAntworten: (text: string) => Promise<boolean>;
  onZiehen: (e: React.PointerEvent) => void;
  onPfeil: (d: Versatz) => void;
  onZurueck: () => void;
}) {
  const { notiz } = props;
  const [entwurf, setEntwurf] = useState("");
  const gefunden = Boolean(findeAnker(notiz.anchor_selector)) || notiz.fallback.length > 0;

  const abschicken = async () => {
    if (!entwurf.trim()) return;
    if (await props.onAntworten(entwurf.trim())) setEntwurf("");
  };

  return (
    <aside
      className="gcf-blatt"
      {...{ [OVERLAY_ATTR]: "", "data-anmerkung-fenster": "" }}
      role="dialog"
      aria-label={`${wer(notiz)}${props.nummer ? ` ${props.nummer}` : ""}`}
      style={{
        // Position aus der rAF-Schleife: `top/left: 0` plus `transform`.
        position: "fixed",
        top: 0,
        left: 0,
        width: "min(340px, calc(100vw - 32px))",
        maxHeight: "calc(100vh - 110px)",
        overflowY: "auto",
        zIndex: EBENE + 3,
        background: T.flaeche,
        color: T.text,
        border: `1px solid ${T.kante}`,
        borderTop: `3px solid ${FARBWERT[notiz.color]}`,
        borderRadius: 10,
        padding: 12,
        boxShadow: "0 8px 30px rgba(0,0,0,.2)",
      }}
    >
      {/* Die Kopfzeile ist der Griff: dort ziehen verschiebt das Fenster. */}
      <div
        onPointerDown={(e) => {
          if ((e.target as Element).closest("button:not([data-griff])")) return;
          e.preventDefault();
          props.onZiehen(e);
        }}
        style={{ display: "flex", justifyContent: "space-between", gap: 8, cursor: "grab", touchAction: "none" }}
      >
        <button
          type="button"
          className="gcf-ziehgriff"
          data-griff=""
          aria-label="Fenster verschieben (Pfeiltasten), Doppelklick legt es zurück an die Stelle"
          title="Ziehen zum Verschieben · Doppelklick: zurück an die Stelle"
          onKeyDown={(e) => {
            const d = pfeilVersatz(e);
            if (!d) return;
            e.preventDefault();
            props.onPfeil(d);
          }}
          onDoubleClick={props.onZurueck}
          style={{
            ...knopfStil,
            border: "none",
            background: "transparent",
            padding: 2,
            margin: "-2px -4px 0 -6px",
            color: T.leise,
            cursor: "grab",
            alignSelf: "flex-start",
          }}
        >
          <Griff size={14} />
        </button>
        <p style={{ ...kleinStil, fontWeight: 600, flex: 1 }}>
          <span style={{ color: notiz.from_agency ? T.text : T.leise }}>
            {wer(notiz)}
          </span>{" "}
          · {notiz.anchor_label}
        </p>
        <button
          type="button"
          onClick={props.onSchliessen}
          aria-label="Schließen"
          style={{ ...knopfStil, border: "none", background: "transparent", padding: 2 }}
        >
          ✕
        </button>
      </div>

      {!gefunden && (
        <p style={{ ...kleinStil, marginTop: 6 }}>
          Stelle auf dieser Fassung der Seite nicht gefunden — die Anmerkung gilt trotzdem.
        </p>
      )}

      <p
        style={{
          font: `400 14px/1.5 ${T.schrift}`,
          margin: "8px 0 4px",
          whiteSpace: "pre-wrap",
          textDecoration: notiz.done ? "line-through" : "none",
        }}
      >
        {notiz.body ?? <em style={{ color: T.leise }}>Ohne Text — nur eingekreist.</em>}
      </p>
      {notiz.aenderung?.art === "text" && (
        <p style={{ font: `400 12px/1.45 ${T.schrift}`, color: T.leise, margin: "0 0 6px", overflowWrap: "anywhere" }}>
          Bisher: „{notiz.aenderung.alt}“
        </p>
      )}
      {notiz.abgelehnt && (
        <p style={{ font: `600 12px/1.45 ${T.schrift}`, margin: "0 0 6px" }}>Wird nicht übernommen.</p>
      )}
      <p style={{ ...kleinStil, marginBottom: 12 }}>{zeit(notiz.created_at)}</p>

      {/* Der Rückkanal. Eine Anmerkung ist der Anfang eines Gesprächs. */}
      {notiz.replies?.length > 0 && (
        <ul
          style={{
            listStyle: "none",
            margin: "0 0 10px",
            padding: "0 0 0 10px",
            borderLeft: `2px solid ${T.kante}`,
            display: "grid",
            gap: 8,
          }}
        >
          {notiz.replies.map((a) => (
            <li key={a.id}>
              <p style={{ font: `400 13px/1.45 ${T.schrift}`, margin: 0, whiteSpace: "pre-wrap" }}>{a.body}</p>
              <span style={kleinStil}>
                {a.from_agency ? "Lenny" : (a.author_label ?? "Gast")} · {zeit(a.created_at)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <label htmlFor={`antwort-${notiz.id}`} className="gcf-sr">
        Antwort auf diese Anmerkung
      </label>
      <textarea
        id={`antwort-${notiz.id}`}
        value={entwurf}
        onChange={(e) => setEntwurf(e.target.value)}
        placeholder={
          props.alsLenny ? "Antworten als Lenny…" : notiz.kind === "question" ? "Ihre Antwort an Lenny…" : "Antworten…"
        }
        // Eine offene Frage von Lenny: Wer sie öffnet, soll gleich antworten können.
        autoFocus={!props.alsLenny && notiz.from_agency && notiz.kind === "question" && !notiz.done}
        rows={2}
        maxLength={4000}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void abschicken();
          }
        }}
        style={{
          width: "100%",
          boxSizing: "border-box",
          font: `400 13px/1.45 ${T.schrift}`,
          color: T.text,
          background: T.grund,
          padding: 7,
          border: `1px solid ${T.kante}`,
          borderRadius: 6,
          resize: "vertical",
        }}
      />
      {entwurf.trim() && (
        <button
          type="button"
          disabled={props.laeuft}
          onClick={() => void abschicken()}
          style={{
            ...knopfStil,
            width: "100%",
            marginTop: 6,
            background: T.primaer,
            color: T.primaerText,
            border: "none",
            fontWeight: 600,
          }}
        >
          {props.laeuft ? "Sendet…" : "Antwort speichern"}
        </button>
      )}

      <div style={{ display: "flex", gap: 6, marginTop: 10, borderTop: `1px solid ${T.kante}`, paddingTop: 10 }}>
        <button
          type="button"
          disabled={props.laeuft}
          onClick={props.onAbhaken}
          style={{
            ...knopfStil,
            flex: 1,
            background: notiz.done ? T.flaeche : T.primaer,
            color: notiz.done ? T.text : T.primaerText,
            border: notiz.done ? `1px solid ${T.kante}` : "none",
            fontWeight: 600,
          }}
        >
          {notiz.done ? "Wieder öffnen" : "Erledigt"}
        </button>
        {/* Löschen nur, was man selbst geschrieben hat — der Eingang prüft es ein zweites Mal. */}
        {props.darfLoeschen && (
          <button
            type="button"
            disabled={props.laeuft}
            onClick={props.onLoeschen}
            style={{ ...knopfStil, color: T.gefahr }}
          >
            Löschen
          </button>
        )}
      </div>
    </aside>
  );
}

/**
 * Die Liste: diese Seite oder alle Seiten. „Alle Seiten" ist der Weg zu
 * Anmerkungen, die man auf der aktuellen Seite nicht sieht — ein Klick
 * wechselt die Seite und öffnet die Anmerkung dort.
 */
function SeitenListe(props: {
  alle: Anmerkung[];
  pfad: string;
  zeigeErledigte: boolean;
  nummerVon: (n: Anmerkung) => number;
  onSchliessen: () => void;
  onSpringen: (n: Anmerkung) => void;
  onAbhaken: (n: Anmerkung) => void;
  onKopieren: () => void;
}) {
  const [bereich, setBereich] = useLocalStorageState<"seite" | "alle">("gcf-liste-bereich", "seite");
  const sichtbar = props.alle.filter((n) => props.zeigeErledigte || !n.done);
  const hier = sichtbar.filter((n) => normPfad(n.path) === props.pfad);
  const offenAlle = props.alle.filter((n) => !n.done).length;

  // Gruppiert nach Seite, die aktuelle zuerst.
  const seiten = [...new Set(sichtbar.map((n) => normPfad(n.path)))].sort((a, b) =>
    a === props.pfad ? -1 : b === props.pfad ? 1 : a.localeCompare(b),
  );
  const gruppen: [string, Anmerkung[]][] =
    bereich === "seite"
      ? [[props.pfad, hier]]
      : seiten.map((s) => [s, sichtbar.filter((n) => normPfad(n.path) === s)]);

  const reiter = (wert: "seite" | "alle", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={bereich === wert}
      onClick={() => setBereich(wert)}
      style={{
        ...knopfStil,
        flex: 1,
        background: bereich === wert ? T.primaer : T.flaeche,
        color: bereich === wert ? T.primaerText : T.text,
        fontWeight: bereich === wert ? 600 : 500,
      }}
    >
      {label}
    </button>
  );

  return (
    <aside
      {...{ [OVERLAY_ATTR]: "" }}
      data-gcf-liste=""
      className="gcf-blatt gcf-blatt-hoch"
      aria-label="Liste der Anmerkungen"
      style={{
        // Links: Rechts liegt die KI-Hilfe, beide sollen gleichzeitig offen sein können.
        position: "fixed",
        left: 16,
        top: 16,
        bottom: 78,
        width: "min(340px, calc(100vw - 32px))",
        zIndex: EBENE + 2,
        display: "flex",
        flexDirection: "column",
        background: T.leiste,
        color: T.text,
        border: `1px solid ${T.kante}`,
        borderRadius: 12,
        boxShadow: "0 8px 30px rgba(0,0,0,.18)",
      }}
    >
      <div style={{ padding: "12px 12px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ font: `600 13px/1.3 ${T.schrift}`, margin: 0 }}>Anmerkungen</h2>
          <button
            type="button"
            onClick={props.onSchliessen}
            aria-label="Liste schließen"
            style={{ ...knopfStil, border: "none", background: "transparent", padding: 2 }}
          >
            ✕
          </button>
        </div>
        <div role="tablist" aria-label="Welche Anmerkungen" style={{ display: "flex", gap: 4, marginTop: 8 }}>
          {reiter("seite", `Diese Seite · ${hier.length}`)}
          {reiter("alle", `Alle Seiten · ${sichtbar.length}`)}
        </div>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {(bereich === "seite" ? hier.length : sichtbar.length) === 0 && (
          <p style={{ font: `400 13px/1.5 ${T.schrift}`, color: T.leise, margin: 0 }}>
            {bereich === "seite"
              ? "Auf dieser Seite noch nichts angemerkt. „Kommentieren“ wählen und irgendwohin klicken."
              : "Noch nichts angemerkt."}
          </p>
        )}

        {gruppen.map(([seite, liste]) =>
          liste.length === 0 ? null : (
            <section key={seite} style={{ marginBottom: 12 }}>
              {bereich === "alle" && (
                <h3 style={{ ...kleinStil, fontWeight: 600, margin: "0 0 6px" }}>
                  {seite === ALLE_SEITEN ? "Alle Seiten (Kopf- und Fußbereich)" : seite === props.pfad ? `${seite} (hier)` : seite}
                </h3>
              )}
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
                {liste.map((n) => {
                  const hierSeite = normPfad(n.path) === props.pfad;
                  const gefunden = !hierSeite || Boolean(findeAnker(n.anchor_selector)) || n.fallback.length > 0;
                  const nr = hierSeite ? props.nummerVon(n) : 0;
                  return (
                    <li
                      key={n.id}
                      style={{
                        background: T.flaeche,
                        border: `1px solid ${T.kante}`,
                        borderLeft: `3px solid ${FARBWERT[n.color]}`,
                        borderRadius: 6,
                        padding: 8,
                        opacity: n.done ? 0.6 : 1,
                      }}
                    >
                      <p style={{ ...kleinStil, fontWeight: 600, marginBottom: 2 }}>{wer(n)}</p>
                      <button
                        type="button"
                        onClick={() => props.onSpringen(n)}
                        style={{
                          font: `400 13px/1.45 ${T.schrift}`,
                          color: T.text,
                          background: "none",
                          border: "none",
                          padding: 0,
                          textAlign: "left",
                          cursor: "pointer",
                          textDecoration: n.done ? "line-through" : "none",
                        }}
                      >
                        <strong style={{ color: T.leise, fontWeight: 600 }}>
                          {n.shape === "pin" ? `${nr || "•"} ` : "✎ "}
                        </strong>
                        {n.body ?? <em style={{ color: T.leise }}>nur eingekreist</em>}
                      </button>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4 }}>
                        <span style={kleinStil}>
                          {n.anchor_label}
                          {hierSeite ? "" : " · andere Seite, Klick wechselt dorthin"}
                          {gefunden ? "" : " · Stelle nicht gefunden"}
                          {n.replies.length > 0
                            ? ` · ${n.replies.length} Antwort${n.replies.length === 1 ? "" : "en"}`
                            : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => props.onAbhaken(n)}
                          style={{
                            ...kleinStil,
                            fontWeight: 600,
                            // Nicht die Akzentfarbe: Gold auf Weiß ist nicht lesbar.
                            color: n.done ? T.leise : T.text,
                            textDecoration: "underline",
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            padding: 0,
                          }}
                        >
                          {n.done ? "wieder öffnen" : "erledigt"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ),
        )}
      </div>

      {/* Früher „Export" in der Leiste — niemand wusste, was er tut. Jetzt
          steht es dran, und es steht dort, wo man die Liste schon vor sich hat. */}
      <div style={{ borderTop: `1px solid ${T.kante}`, padding: "10px 12px" }}>
        <button type="button" onClick={props.onKopieren} style={{ ...knopfStil, width: "100%" }}>
          Alle {props.alle.length} als Text kopieren
        </button>
        <p style={{ ...kleinStil, marginTop: 6 }}>
          Für eine E-Mail oder ein Dokument: alle Seiten, mit Antworten, {offenAlle} davon offen.
        </p>
      </div>
    </aside>
  );
}

// ─────────────────────────────────────────────────────────────────────────────

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Prüfmodus (0.20.1, Lenny): eine schmale Leiste unten statt einer Seitenleiste. Je
 * erledigter Anmerkung springt die Seite zur Stelle und rahmt sie ein; daneben eine kleine
 * Karte mit Kommentar und Änderungsnotiz. Der Umschalter „Vorher | Jetzt“ zeigt den alten
 * Stand direkt auf der Seite: das gespeicherte Bild passgenau über der Stelle, sonst den
 * alten Text an Ort und Stelle (`vorherEinsetzen`). Pfeiltasten blättern, V schaltet um.
 */
function PruefLeiste(props: {
  pfad: string;
  alle: Anmerkung[];
  onSchliessen: () => void;
  onMeldung: (m: string) => void;
  onNeuLaden: () => void;
  onSeite: (pfad: string) => void;
}) {
  const [eintraege, setEintraege] = useState<PruefEintrag[] | null>(null);
  const [filter, setFilter] = useLocalStorageState<"offen" | "alle">("gcf-pruef-filter", "offen");
  const [aktuellId, setAktuellId] = useState<string | null>(null);
  const [ansicht, setAnsicht] = useState<"jetzt" | "vorher">("jetzt");
  const [karte, setKarte] = useState(true);
  const [rahmen, setRahmen] = useState<DOMRect | null>(null);
  const [fehlt, setFehlt] = useState(false);
  const elRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    void (async () => {
      const antwort = await feedbackApi.pruefung();
      if (!antwort.ok) {
        props.onMeldung(antwort.fehler);
        setEintraege([]);
        return;
      }
      setEintraege(antwort.daten.eintraege);
    })();
  }, []);

  const liste = (eintraege ?? []).filter((e) => (filter === "offen" ? e.review_status === null : true));
  const idx = Math.max(0, liste.findIndex((e) => e.id === aktuellId));
  const e: PruefEintrag | undefined = liste[idx];
  const n = e ? props.alle.find((x) => x.id === e.id) : undefined;
  const hierSeite = e ? normPfad(e.path) === props.pfad : false;

  // Erster Eintrag, sobald die Liste da ist; bei Filterwechsel den ersten passenden.
  useEffect(() => {
    if (liste.length && !liste.some((x) => x.id === aktuellId)) setAktuellId(liste[0].id);
  }, [liste, aktuellId]);

  // Auf die richtige Seite wechseln.
  useEffect(() => {
    setAnsicht("jetzt");
    if (e && !hierSeite) props.onSeite(e.path);
  }, [e?.id]);

  // Stelle suchen (die Seite kann nach einem Wechsel noch laden), hinscrollen, Rahmen mitführen.
  useEffect(() => {
    elRef.current = null;
    setRahmen(null);
    setFehlt(false);
    if (!e || !hierSeite) return;
    let versuche = 0;
    let warten = 0;
    let rahmenFrame = 0;
    const messen = () => {
      if (elRef.current) setRahmen(elRef.current.getBoundingClientRect());
    };
    const beiBewegung = () => {
      cancelAnimationFrame(rahmenFrame);
      rahmenFrame = requestAnimationFrame(messen);
    };
    const suchen = () => {
      const quelle = n ?? { anchor_selector: e.anchor_selector, points: [], fallback: [] };
      const el = stelleFinden(quelle);
      if (!el && versuche++ < 15) {
        warten = window.setTimeout(suchen, 200);
        return;
      }
      if (!el) return setFehlt(true);
      elRef.current = el;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      window.setTimeout(messen, 450);
      messen();
    };
    warten = window.setTimeout(suchen, 250);
    window.addEventListener("scroll", beiBewegung, true);
    window.addEventListener("resize", beiBewegung);
    return () => {
      window.clearTimeout(warten);
      cancelAnimationFrame(rahmenFrame);
      window.removeEventListener("scroll", beiBewegung, true);
      window.removeEventListener("resize", beiBewegung);
    };
  }, [e?.id, hierSeite, props.pfad]);

  // Vorher als Text an Ort und Stelle (ohne Bild). Zurückstellen beim Umschalten und Weiterblättern.
  useEffect(() => {
    const el = elRef.current;
    if (ansicht !== "vorher" || !e || !el || e.bild_url || !e.before_text) return;
    const zurueck = vorherEinsetzen(el, e.before_text);
    requestAnimationFrame(() => setRahmen(el.getBoundingClientRect()));
    return () => {
      zurueck();
      requestAnimationFrame(() => elRef.current && setRahmen(elRef.current.getBoundingClientRect()));
    };
  }, [ansicht, e, rahmen === null]);

  const blaettern = (d: number) => {
    if (!liste.length) return;
    setAktuellId(liste[(idx + d + liste.length) % liste.length].id);
  };
  const pruefen = async (status: "passt" | "nochmal") => {
    if (!e) return;
    const antwort = await feedbackApi.pruefen(e.id, status);
    if (!antwort.ok) return props.onMeldung(antwort.fehler);
    const naechster = liste[(idx + 1) % Math.max(liste.length, 1)]?.id ?? null;
    setEintraege((alt) => (alt ?? []).map((x) => (x.id === e.id ? { ...x, review_status: status } : x)));
    if (filter === "alle" || naechster === e.id) blaettern(1);
    else setAktuellId(naechster);
    if (status === "nochmal") props.onNeuLaden();
    props.onMeldung(status === "passt" ? "Abgenommen." : "Wieder geöffnet.");
  };

  // Tastatur: ← → blättern, V schaltet Vorher/Jetzt. Nicht, während jemand tippt.
  useEffect(() => {
    const taste = (ev: KeyboardEvent) => {
      const ziel = ev.target as HTMLElement | null;
      if (ziel && (ziel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ziel.tagName))) return;
      if (ev.key === "ArrowRight") blaettern(1);
      else if (ev.key === "ArrowLeft") blaettern(-1);
      else if (ev.key.toLowerCase() === "v") setAnsicht((a) => (a === "jetzt" ? "vorher" : "jetzt"));
      else return;
      ev.preventDefault();
    };
    window.addEventListener("keydown", taste);
    return () => window.removeEventListener("keydown", taste);
  });

  const hatVorher = Boolean(e?.bild_url || e?.before_text);
  const segment = (wert: "vorher" | "jetzt", label: string) => (
    <button
      type="button"
      aria-pressed={ansicht === wert}
      disabled={wert === "vorher" && !hatVorher}
      onClick={() => setAnsicht(wert)}
      style={{
        ...knopfStil,
        border: "none",
        borderRadius: 6,
        background: ansicht === wert ? T.primaer : "transparent",
        color: ansicht === wert ? T.primaerText : T.text,
        opacity: wert === "vorher" && !hatVorher ? 0.4 : 1,
        fontWeight: 600,
      }}
    >
      {label}
    </button>
  );

  // Karte unter dem Rahmen, sonst darüber; nie aus dem Bild.
  const kartenStil = (): React.CSSProperties => {
    const breite = Math.min(360, window.innerWidth - 24);
    if (!rahmen) return { left: 12, top: 12, width: breite };
    const left = Math.min(Math.max(12, rahmen.left), window.innerWidth - breite - 12);
    const unten = rahmen.bottom + 10;
    return unten + 170 < window.innerHeight - 140
      ? { left, top: unten, width: breite }
      : { left, top: Math.max(12, rahmen.top - 10 - 170), width: breite };
  };

  const datum = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) : "");

  return (
    <>
      {/* Rahmen um die Stelle */}
      {rahmen && hierSeite && (
        <div
          {...{ [OVERLAY_ATTR]: "" }}
          aria-hidden
          style={{
            position: "fixed",
            left: rahmen.left - 6,
            top: rahmen.top - 6,
            width: rahmen.width + 12,
            height: rahmen.height + 12,
            border: `2px solid ${ansicht === "vorher" ? "#d97706" : FARBWERT.blau}`,
            borderRadius: 8,
            pointerEvents: "none",
            zIndex: EBENE + 1,
            boxShadow: "0 0 0 9999px rgba(0,0,0,.12)",
          }}
        >
          <span
            style={{
              position: "absolute",
              top: -11,
              left: 8,
              padding: "1px 7px",
              borderRadius: 999,
              background: ansicht === "vorher" ? "#d97706" : FARBWERT.blau,
              color: "#fff",
              font: `600 11px/1.6 ${T.schrift}`,
            }}
          >
            {ansicht === "vorher" ? "Vorher" : "Jetzt"}
          </span>
        </div>
      )}

      {/* Vorher als Bild, passgenau über der Stelle */}
      {ansicht === "vorher" && e?.bild_url && rahmen && hierSeite && (
        <img
          {...{ [OVERLAY_ATTR]: "" }}
          src={e.bild_url}
          alt="Die Stelle beim Setzen der Anmerkung"
          style={{
            position: "fixed",
            left: rahmen.left,
            top: rahmen.top,
            width: rahmen.width,
            height: "auto",
            zIndex: EBENE + 1,
            pointerEvents: "none",
            boxShadow: "0 4px 18px rgba(0,0,0,.25)",
          }}
        />
      )}

      {/* Karte mit Kommentar und Notiz */}
      {e && karte && (
        <div
          {...{ [OVERLAY_ATTR]: "" }}
          style={{
            position: "fixed",
            ...kartenStil(),
            zIndex: EBENE + 2,
            background: T.leiste,
            color: T.text,
            border: `1px solid ${T.kante}`,
            borderRadius: 10,
            boxShadow: "0 8px 26px rgba(0,0,0,.18)",
            padding: "9px 11px",
            font: `400 13px/1.45 ${T.schrift}`,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <p style={{ ...kleinStil }}>
              {e.from_agency ? "Lenny" : (e.author_label ?? "Kunde")} · {datum(e.created_at)} · {normPfad(e.path)}
              {e.review_status === "passt" ? " · ✓ abgenommen" : ""}
            </p>
            <button
              type="button"
              aria-label="Karte ausblenden"
              onClick={() => setKarte(false)}
              style={{ ...knopfStil, border: "none", background: "transparent", padding: 0, fontSize: 12 }}
            >
              ✕
            </button>
          </div>
          <p style={{ margin: "4px 0 0", overflowWrap: "anywhere" }}>{e.body ?? "(eingekreist, ohne Text)"}</p>
          <p style={{ margin: "6px 0 0", color: T.primaer, overflowWrap: "anywhere" }}>
            <strong style={{ fontWeight: 600 }}>Geändert: </strong>
            {e.change_note ?? <span style={{ color: T.leise }}>keine Notiz</span>}
          </p>
          {!hierSeite && <p style={{ ...kleinStil, marginTop: 6 }}>Seite wird geöffnet …</p>}
          {fehlt && <p style={{ ...kleinStil, marginTop: 6, color: T.gefahr }}>Die Stelle gibt es auf dieser Fassung der Seite nicht mehr.</p>}
          {!hatVorher && <p style={{ ...kleinStil, marginTop: 6 }}>Kein Vorher gespeichert (Anmerkung vor dem Prüfmodus).</p>}
        </div>
      )}

      {/* Prüfleiste unten */}
      <div
        {...{ [OVERLAY_ATTR]: "" }}
        role="toolbar"
        aria-label="Prüfmodus"
        style={{
          position: "fixed",
          left: "50%",
          bottom: 78,
          transform: "translateX(-50%)",
          zIndex: EBENE + 2,
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: 6,
          background: T.leiste,
          border: `1px solid ${T.kante}`,
          borderRadius: 12,
          boxShadow: "0 8px 30px rgba(0,0,0,.2)",
          maxWidth: "calc(100vw - 16px)",
          flexWrap: "wrap",
          justifyContent: "center",
        }}
      >
        <button type="button" style={knopfStil} aria-label="Vorherige (Pfeil links)" onClick={() => blaettern(-1)}>
          ‹
        </button>
        <span style={{ font: `600 13px/1 ${T.schrift}`, minWidth: 64, textAlign: "center" }}>
          {eintraege === null ? "…" : liste.length ? `${idx + 1} / ${liste.length}` : "0"}
        </span>
        <button type="button" style={knopfStil} aria-label="Nächste (Pfeil rechts)" onClick={() => blaettern(1)}>
          ›
        </button>
        <div role="group" aria-label="Vorher oder jetzt (Taste V)" style={{ display: "flex", gap: 2, padding: 2, border: `1px solid ${T.kante}`, borderRadius: 8 }}>
          {segment("vorher", "Vorher")}
          {segment("jetzt", "Jetzt")}
        </div>
        <button type="button" style={{ ...knopfStil, background: T.primaer, color: T.primaerText }} disabled={!e} onClick={() => void pruefen("passt")}>
          Passt
        </button>
        <button type="button" style={{ ...knopfStil, color: T.gefahr }} disabled={!e} onClick={() => void pruefen("nochmal")}>
          Nochmal
        </button>
        {!karte && (
          <button type="button" style={knopfStil} onClick={() => setKarte(true)}>
            Notiz
          </button>
        )}
        <button
          type="button"
          style={knopfStil}
          title="Nur ungeprüfte oder alle erledigten"
          onClick={() => setFilter(filter === "offen" ? "alle" : "offen")}
        >
          {filter === "offen" ? "Ungeprüft" : "Alle"}
        </button>
        <button type="button" style={{ ...knopfStil, border: "none", background: "transparent" }} aria-label="Prüfmodus schließen" onClick={props.onSchliessen}>
          ✕
        </button>
      </div>
    </>
  );
}
