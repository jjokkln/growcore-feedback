"use client";

import { useEffect, useRef, useState } from "react";

import { OVERLAY_ATTR } from "../core/anker.ts";
import { AENDERUNG_MAX, type AenderungArt } from "../core/aenderung.ts";
import { bearbeitenStarten, leseText, type Bearbeitung, type Bereich, type Ziel } from "./aendern.ts";
import { feedbackApi, gespeicherterName } from "./client.ts";
import { UMSCHREIBEN_EINWILLIGUNG, UMSCHREIBEN_STAND } from "./einwilligung.ts";
import { istSchmal, useSchmal } from "./handy.ts";
import { useLocalStorageState } from "./hooks.ts";
import { EBENE, T, kleinStil, knopfStil } from "./stil.ts";

/** Was gerade geändert wird: gesetzt beim Klick, bis gespeichert oder verworfen ist. */
export type AenderEntwurf = {
  ziel: Ziel;
  punkt: { x: number; y: number };
  /** Text, mit dem begonnen wird, wenn hier schon ein Vorschlag steht. */
  start?: string;
};

export type AenderErgebnis = { art: AenderungArt; el: HTMLElement; alt: string; neu: string | null; wasWeg: string; hinweis: string };

/** Die häufigsten Wünsche als Knopf; alles andere schreibt man ins Feld. */
const WUENSCHE = [
  { label: "Kürzer", wunsch: "Kürzer und auf den Punkt, ohne Inhalt zu verlieren." },
  { label: "Freundlicher", wunsch: "Freundlicher und persönlicher im Ton, gleich lang." },
  { label: "Einfacher", wunsch: "In einfacheren Worten, für Laien verständlich." },
  { label: "Fehler korrigieren", wunsch: "Nur Rechtschreibung, Zeichensetzung und Grammatik korrigieren, sonst nichts ändern." },
];

/** So viel Höhe braucht das Fenster samt offener Zustimmung und Abstand. */
const PLATZ = 520;

const ROT = "#c02c27";
const GRUEN = "#2a7547";

/**
 * Das kleine Fenster neben der Stelle (0.21.0). Geschrieben wird im Text der Seite selbst;
 * hier stehen nur Speichern, Abbrechen und der Wechsel zu „löschen“.
 */
export function AenderFeld(props: {
  entwurf: AenderEntwurf;
  mitNamen: boolean;
  personen: string[];
  hinweisZeile?: string;
  /** 0.22.0: Die KI darf Texte umschreiben. */
  mitKi: boolean;
  /** Name der Stelle für die KI („Überblick → Überschrift“). */
  stelle: string;
  laeuft: boolean;
  onAbbruch: () => void;
  onSpeichern: (e: AenderErgebnis, name: string) => void | Promise<void>;
}) {
  const { ziel } = props.entwurf;
  const [art, setArt] = useState<AenderungArt>(ziel.text ? "text" : "weg");
  const [wahl, setWahl] = useState(0);
  const [hinweis, setHinweis] = useState("");
  const [fehler, setFehler] = useState<string | null>(null);
  const [name, setName] = useState(gespeicherterName);
  const mitAuswahl = props.mitNamen && props.personen.length > 0;
  const [andere, setAndere] = useState(false);
  const nameFrei = props.mitNamen && (mitAuswahl ? andere : !gespeicherterName());
  const bereich: Bereich = ziel.bereiche[wahl] ?? ziel.bereiche[0];
  const el = art === "text" && ziel.text ? ziel.text : bereich.el;

  const bearbeitungRef = useRef<Bearbeitung | null>(null);

  // KI (0.22.0): schreibt in denselben Text auf der Seite; „Zurück“ holt die Fassung davor.
  const [schreibt, setSchreibt] = useState(false);
  const schmal = useSchmal();
  const [kiLaeuft, setKiLaeuft] = useState(false);
  const [kiMeldung, setKiMeldung] = useState<string | null>(null);
  const [davor, setDavor] = useState<string | null>(null);
  const [zugestimmt, setZugestimmt] = useLocalStorageState<string | null>(UMSCHREIBEN_EINWILLIGUNG, null);
  /** Der Wunsch, der auf die Zustimmung wartet: Danach läuft er ohne zweiten Klick. */
  const [wartet, setWartet] = useState<string | null>(null);
  const wuenschen = (wunsch: string) => (zugestimmt === UMSCHREIBEN_STAND ? void umschreiben(wunsch) : setWartet(wunsch));
  const daRef = useRef(true);
  useEffect(() => {
    daRef.current = true;
    return () => {
      daRef.current = false;
    };
  }, []);
  const umschreiben = async (wunsch: string) => {
    const b = bearbeitungRef.current;
    const text = b?.lesen() ?? "";
    if (!b || kiLaeuft) return;
    if (!text) return setFehler("Der Text ist leer, die KI braucht etwas zum Umschreiben.");
    setFehler(null);
    setKiMeldung(null);
    setKiLaeuft(true);
    const antwort = await feedbackApi.umschreiben({ text: text.slice(0, AENDERUNG_MAX), wunsch, stelle: props.stelle });
    if (!daRef.current) return;
    setKiLaeuft(false);
    if (!antwort.ok) return setFehler(antwort.fehler);
    // Inzwischen auf „Löschen“ gewechselt oder selbst weitergeschrieben: nichts überschreiben.
    if (bearbeitungRef.current !== b || b.lesen() !== text) return;
    const { hinweis: weggelassen } = antwort.daten;
    if (antwort.daten.text === text) return setKiMeldung(weggelassen || "Die KI würde hier nichts ändern.");
    b.setzen(antwort.daten.text);
    setDavor(text);
    const zahlen = antwort.daten.neue_zahlen;
    setKiMeldung(
      [
        weggelassen,
        zahlen.length ? `Bitte prüfen, neu im Text: ${zahlen.join(", ")}.` : null,
        weggelassen || zahlen.length ? null : "Von der KI umgeschrieben. Bitte kurz lesen, dann speichern.",
      ]
        .filter(Boolean)
        .join(" "),
    );
  };
  const fensterRef = useRef<HTMLElement>(null);
  const rahmenRef = useRef<HTMLDivElement>(null);

  const speichern = () => {
    if (props.laeuft || kiLaeuft) return;
    if (mitAuswahl && !name.trim()) return setFehler("Bitte noch auswählen, wer du bist.");
    if (art === "weg") {
      void props.onSpeichern(
        { art, el: bereich.el, alt: leseText(bereich.el).slice(0, AENDERUNG_MAX), neu: null, wasWeg: bereich.label, hinweis },
        name,
      );
      return;
    }
    const neu = bearbeitungRef.current?.lesen() ?? "";
    if (!neu) return setFehler("Der Text ist leer. Soll die Stelle ganz weg? Dann wähle „Löschen“.");
    if (neu.length > AENDERUNG_MAX) return setFehler(`Der Text ist zu lang (höchstens ${AENDERUNG_MAX} Zeichen).`);
    if (neu === altRef.current && !hinweis.trim()) {
      return setFehler("Noch nichts geändert. Schreib den Text um oder beschreib im Feld, was anders sein soll.");
    }
    void props.onSpeichern({ art, el, alt: altRef.current, neu, wasWeg: "", hinweis }, name);
  };
  // Die Tastatur im Text ruft immer die aktuelle Fassung auf, ohne die Bearbeitung neu zu starten.
  const speichernRef = useRef(speichern);
  const abbruchRef = useRef(props.onAbbruch);
  useEffect(() => {
    speichernRef.current = speichern;
    abbruchRef.current = props.onAbbruch;
  });

  const altRef = useRef("");
  useEffect(() => {
    if (art !== "text" || !ziel.text) return;
    altRef.current = leseText(ziel.text);
    const b = bearbeitenStarten(ziel.text, {
      start: props.entwurf.start,
      punkt: props.entwurf.punkt,
      // Am Handy erst die Auswahl zeigen, nicht gleich die Tastatur: Viele wollen „Löschen“ oder die KI.
      fokus: !istSchmal(),
      onFertig: () => speichernRef.current(),
      onAbbruch: () => abbruchRef.current(),
    });
    bearbeitungRef.current = b;
    // Solange im Text geschrieben wird, macht das Blatt am Handy Platz (feedback.css).
    const text = ziel.text;
    const an = () => setSchreibt(true);
    const aus = () => setSchreibt(false);
    text.addEventListener("focus", an);
    text.addEventListener("blur", aus);
    return () => {
      text.removeEventListener("focus", an);
      text.removeEventListener("blur", aus);
      b.ende();
      bearbeitungRef.current = null;
    };
    // Ein neuer Klick hängt eine neue Komponente ein (key), der Entwurf bleibt also gleich.
  }, [art, ziel.text]);

  // Handy: Der Balken unten macht Platz (feedback.css), und die Stelle rückt nach oben, damit
  // Text, Tastatur und Fenster zusammen ins Bild passen.
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.gcfAendert = "";
    const box = el.getBoundingClientRect();
    if (istSchmal()) {
      window.scrollBy({ top: box.top - 90, behavior: "instant" as ScrollBehavior });
    } else if (box.bottom + PLATZ > window.innerHeight && box.top < PLATZ) {
      // Weder darunter noch darüber ist Platz: Die Stelle rückt nach oben, das Fenster passt darunter.
      window.scrollBy({ top: box.top - 110, behavior: "instant" as ScrollBehavior });
    }
    return () => {
      delete html.dataset.gcfAendert;
    };
  }, [el]);

  // Fenster und Rahmen folgen der Stelle beim Scrollen und wenn der Text länger wird.
  useEffect(() => {
    let id = 0;
    const setzen = () => {
      const box = el.getBoundingClientRect();
      const f = fensterRef.current;
      const r = rahmenRef.current;
      if (r) {
        r.style.transform = `translate3d(${Math.round(box.left - 5)}px, ${Math.round(box.top - 5)}px, 0)`;
        r.style.width = `${Math.round(box.width + 10)}px`;
        r.style.height = `${Math.round(box.height + 10)}px`;
      }
      if (f) {
        const m = f.getBoundingClientRect();
        if (istSchmal()) {
          // Als Blatt am unteren Rand, die Lage kommt aus feedback.css.
          f.style.visibility = "visible";
          id = requestAnimationFrame(setzen);
          return;
        }
        const x = Math.min(Math.max(box.left, 8), Math.max(8, window.innerWidth - m.width - 8));
        const unten = box.bottom + 14;
        const oben = box.top - m.height - 14;
        // Darunter, sonst darüber; ist beides kein Platz (großer Abschnitt), unten ins Bild.
        const passt = unten + m.height <= window.innerHeight - 8 || oben >= 8;
        const y = unten + m.height <= window.innerHeight - 8 ? unten : oben >= 8 ? oben : window.innerHeight - m.height - 84;
        // Passt es nirgends (großer Abschnitt), dann an den rechten Rand statt auf den Zeilenanfang.
        const links = passt ? x : window.innerWidth - m.width - 8;
        f.style.transform = `translate3d(${Math.round(links)}px, ${Math.round(Math.max(8, y))}px, 0)`;
        f.style.visibility = "visible";
      }
      id = requestAnimationFrame(setzen);
    };
    id = requestAnimationFrame(setzen);
    return () => cancelAnimationFrame(id);
  }, [el]);

  const feldStil: React.CSSProperties = {
    width: "100%",
    boxSizing: "border-box",
    font: `400 13px/1.4 ${T.schrift}`,
    color: T.text,
    background: T.grund,
    padding: "6px 8px",
    border: `1px solid ${T.kante}`,
    borderRadius: 6,
  };
  const farbe = art === "text" ? GRUEN : ROT;
  const reiter = (wert: AenderungArt, label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={art === wert}
      onClick={() => {
        setArt(wert);
        setFehler(null);
        setDavor(null);
        setKiMeldung(null);
        setWartet(null);
      }}
      style={{
        ...knopfStil,
        flex: 1,
        background: art === wert ? T.primaer : T.flaeche,
        color: art === wert ? T.primaerText : T.text,
        fontWeight: art === wert ? 600 : 500,
      }}
    >
      {label}
    </button>
  );

  return (
    <>
      <div
        ref={rahmenRef}
        aria-hidden
        {...{ [OVERLAY_ATTR]: "" }}
        style={{
          position: "fixed",
          left: 0,
          top: 0,
          zIndex: EBENE + 1,
          pointerEvents: "none",
          boxSizing: "border-box",
          border: `2px ${art === "text" ? "solid" : "dashed"} ${farbe}`,
          borderRadius: 6,
          background: art === "weg" ? "rgba(192,44,39,.14)" : "transparent",
        }}
      />
      <aside
        ref={fensterRef}
        {...{ [OVERLAY_ATTR]: "" }}
        role="dialog"
        className="gcf-aendern gcf-blatt"
        data-schreibt={schreibt ? "" : undefined}
        aria-label={art === "text" ? "Text ändern" : "Bereich löschen"}
        style={{
          position: "fixed",
          left: 0,
          top: 0,
          visibility: "hidden",
          boxSizing: "border-box",
          maxHeight: "calc(100vh - 16px)",
          overflowY: "auto",
          zIndex: EBENE + 3,
          background: T.flaeche,
          color: T.text,
          border: `1px solid ${T.kante}`,
          borderTop: `3px solid ${farbe}`,
          borderRadius: 10,
          padding: 12,
          boxShadow: "0 8px 30px rgba(0,0,0,.2)",
          display: "grid",
          gap: 8,
        }}
      >
        {ziel.text && (
          <div role="radiogroup" aria-label="Was soll passieren?" className="gcf-schreib-weg" style={{ display: "flex", gap: 4 }}>
            {reiter("text", "Text ändern")}
            {reiter("weg", "Löschen")}
          </div>
        )}
        {art === "text" ? (
          <p className="gcf-schreib-weg" style={{ ...kleinStil, fontSize: 12 }}>{schmal ? "Tippe oben in den Text und schreib ihn um. Oder:" : "Schreib den Text direkt auf der Seite um, oder beschreib hier, was anders sein soll."}</p>
        ) : ziel.bereiche.length > 1 ? (
          <fieldset style={{ border: "none", margin: 0, padding: 0, display: "grid", gap: 2 }}>
            <legend style={{ ...kleinStil, padding: 0, marginBottom: 4 }}>Was soll weg?</legend>
            {ziel.bereiche.map((b, i) => (
              <label key={b.label} style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 26, font: `400 13px/1.3 ${T.schrift}`, cursor: "pointer" }}>
                <input type="radio" name="gcf-bereich" checked={wahl === i} onChange={() => setWahl(i)} />
                {b.label}
              </label>
            ))}
          </fieldset>
        ) : (
          <p style={{ font: `400 13px/1.4 ${T.schrift}`, margin: 0 }}>{bereich.label} löschen?</p>
        )}
        <input
          className="gcf-schreib-weg"
          aria-label={art === "text" ? "Oder beschreiben, z. B. andere Farbe" : "Hinweis an Lenny (optional)"}
          placeholder={art === "text" ? "Oder beschreiben, z. B. andere Farbe" : "Hinweis an Lenny (optional)"}
          value={hinweis}
          maxLength={500}
          onChange={(e) => {
            setHinweis(e.target.value);
            setFehler(null);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            speichern();
          }}
          style={feldStil}
        />
        {props.mitKi && art === "text" && (
          <div role="group" aria-label="Von der KI umschreiben lassen" className="gcf-schreib-weg" style={{ display: "grid", gap: 5 }}>
            <span style={{ ...kleinStil, fontSize: 12 }}>KI schreibt für dich um:</span>
            <div className="gcf-ki-wuensche">
              {hinweis.trim() && (
                <button
                  type="button"
                  disabled={kiLaeuft}
                  onClick={() => wuenschen(hinweis.trim())}
                  style={{ ...knopfStil, padding: "6px 9px", fontSize: 12, borderColor: T.primaer, fontWeight: 600 }}
                >
                  Wie beschrieben
                </button>
              )}
              {WUENSCHE.map((w) => (
                <button
                  key={w.label}
                  type="button"
                  disabled={kiLaeuft}
                  onClick={() => wuenschen(w.wunsch)}
                  style={{ ...knopfStil, padding: "6px 9px", fontSize: 12, opacity: kiLaeuft ? 0.6 : 1 }}
                >
                  {w.label}
                </button>
              ))}
            </div>
            {wartet !== null && (
              <div role="group" aria-label="Zustimmung zur KI" style={{ border: `1px solid ${T.kante}`, borderRadius: 6, padding: 8, display: "grid", gap: 6 }}>
                <p style={{ margin: 0, font: `400 12px/1.45 ${T.schrift}` }}>
                  Dein Text und dein Wunsch gehen dafür an die KI Claude von Anthropic in den USA. Wir speichern davon nichts. Bitte keine Namen oder
                  Patientendaten eintragen.
                </p>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => {
                      const wunsch = wartet;
                      setZugestimmt(UMSCHREIBEN_STAND);
                      setWartet(null);
                      void umschreiben(wunsch);
                    }}
                    style={{ ...knopfStil, padding: "6px 9px", fontSize: 12 }}
                  >
                    Einverstanden
                  </button>
                  <button type="button" onClick={() => setWartet(null)} style={{ ...knopfStil, padding: "6px 9px", fontSize: 12 }}>
                    Lieber nicht
                  </button>
                </div>
              </div>
            )}
            <div role="status" style={{ display: "flex", gap: 8, alignItems: "baseline", font: `400 12px/1.4 ${T.schrift}` }}>
              {kiLaeuft ? "Die KI schreibt …" : kiMeldung}
              {davor !== null && !kiLaeuft && (
                <button
                  type="button"
                  onClick={() => {
                    bearbeitungRef.current?.setzen(davor);
                    setDavor(null);
                    setKiMeldung(null);
                  }}
                  style={{ font: "inherit", color: T.text, background: "none", border: "none", padding: "4px 0", textDecoration: "underline", cursor: "pointer" }}
                >
                  Zurück
                </button>
              )}
            </div>
          </div>
        )}
        {mitAuswahl && (
          <select
            className={props.personen.includes(name) ? "gcf-nur-breit" : "gcf-schreib-weg"}
            aria-label="Wer sind Sie?"
            value={andere ? "\u0000" : props.personen.includes(name) ? name : ""}
            onChange={(e) => {
              const frei = e.target.value === "\u0000";
              setAndere(frei);
              setName(frei ? "" : e.target.value);
              setFehler(null);
            }}
            style={feldStil}
          >
            <option value="" disabled>
              Wer sind Sie?
            </option>
            {props.personen.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            <option value={"\u0000"}>Jemand anderes …</option>
          </select>
        )}
        {nameFrei && (
          <input
            aria-label={mitAuswahl ? "Ihr Name" : "Ihr Name (optional)"}
            placeholder={mitAuswahl ? "Ihr Name" : "Ihr Name (optional)"}
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
            style={feldStil}
          />
        )}
        {props.hinweisZeile && <p style={{ ...kleinStil, fontSize: 12 }}>{props.hinweisZeile}</p>}
        {fehler && (
          <p role="alert" style={{ margin: 0, font: `500 12px/1.4 ${T.schrift}`, color: T.gefahr }}>
            {fehler}
          </p>
        )}
        <div className="gcf-fuss" style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
          <button type="button" style={knopfStil} onClick={props.onAbbruch}>
            Abbrechen
          </button>
          <button
            type="button"
            disabled={props.laeuft || kiLaeuft}
            onClick={speichern}
            style={{ ...knopfStil, background: T.primaer, color: T.primaerText, border: "none", fontWeight: 600 }}
          >
            {props.laeuft ? "Speichert…" : art === "text" ? "Speichern" : "Vorschlagen"}
          </button>
        </div>
      </aside>
    </>
  );
}
