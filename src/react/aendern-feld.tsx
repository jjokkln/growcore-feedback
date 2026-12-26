"use client";

import { useEffect, useRef, useState } from "react";

import { OVERLAY_ATTR } from "../core/anker.ts";
import { AENDERUNG_MAX, type AenderungArt } from "../core/aenderung.ts";
import { bearbeitenStarten, leseText, type Bearbeitung, type Bereich, type Ziel } from "./aendern.ts";
import { gespeicherterName } from "./client.ts";
import { EBENE, T, kleinStil, knopfStil } from "./stil.ts";

/** Was gerade geändert wird: gesetzt beim Klick, bis gespeichert oder verworfen ist. */
export type AenderEntwurf = {
  ziel: Ziel;
  punkt: { x: number; y: number };
  /** Text, mit dem begonnen wird, wenn hier schon ein Vorschlag steht. */
  start?: string;
};

export type AenderErgebnis = { art: AenderungArt; el: HTMLElement; alt: string; neu: string | null; wasWeg: string; hinweis: string };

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
  const fensterRef = useRef<HTMLElement>(null);
  const rahmenRef = useRef<HTMLDivElement>(null);

  const speichern = () => {
    if (props.laeuft) return;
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
      onFertig: () => speichernRef.current(),
      onAbbruch: () => abbruchRef.current(),
    });
    bearbeitungRef.current = b;
    return () => {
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
    if (window.innerWidth < 768) {
      const box = el.getBoundingClientRect();
      window.scrollBy({ top: box.top - 90, behavior: "instant" as ScrollBehavior });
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
        if (window.innerWidth < 768) {
          // Am unteren Rand des sichtbaren Bereichs, also über der Bildschirmtastatur.
          const sicht = window.visualViewport;
          const rand = sicht ? sicht.offsetTop + sicht.height : window.innerHeight;
          f.style.transform = `translate3d(8px, ${Math.round(Math.max(8, rand - m.height - 8))}px, 0)`;
          f.style.visibility = "visible";
          id = requestAnimationFrame(setzen);
          return;
        }
        const x = Math.min(Math.max(box.left, 8), Math.max(8, window.innerWidth - m.width - 8));
        const unten = box.bottom + 14;
        const oben = box.top - m.height - 14;
        // Darunter, sonst darüber; ist beides kein Platz (großer Abschnitt), unten ins Bild.
        const y = unten + m.height <= window.innerHeight - 8 ? unten : oben >= 8 ? oben : window.innerHeight - m.height - 84;
        f.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(Math.max(8, y))}px, 0)`;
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
        className="gcf-aendern"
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
          <div role="radiogroup" aria-label="Was soll passieren?" style={{ display: "flex", gap: 4 }}>
            {reiter("text", "Text ändern")}
            {reiter("weg", "Löschen")}
          </div>
        )}
        {art === "text" ? (
          <p className="gcf-nur-breit" style={{ ...kleinStil, fontSize: 12 }}>Schreib den Text direkt auf der Seite um, oder beschreib hier, was anders sein soll.</p>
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
        {mitAuswahl && (
          <select
            className={props.personen.includes(name) ? "gcf-nur-breit" : undefined}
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
        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
          <button type="button" style={knopfStil} onClick={props.onAbbruch}>
            Abbrechen
          </button>
          <button
            type="button"
            disabled={props.laeuft}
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
