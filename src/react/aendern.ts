"use client";

import { OVERLAY_ATTR, sektionsWurzel, selektorPfad } from "../core/anker.ts";
import { AENDERUNG_MAX, neueStellen, normText, verteile, type Aenderung } from "../core/aenderung.ts";

/**
 * Änderungsvorschläge auf der Seite (0.21.0): Text finden, bearbeiten, Vorschläge zeigen.
 *
 * ⚠️ Die Seite gehört React. Zwei Wege, ihm nicht in die Quere zu kommen:
 * - **Zeigen** ändert nur den Wert vorhandener Textknoten. Es kommt kein Knoten dazu und
 *   keiner weg, also kann React beim nächsten Rendern an nichts scheitern.
 * - **Bearbeiten** tauscht die Kinder des Elements für die Dauer gegen Kopien. Der Browser
 *   darf darin löschen, was er will; am Ende kommen genau die alten Knoten zurück.
 */

const UEBERSCHRIFT = "h1,h2,h3,h4,h5,h6";
const ABSATZ = `p,li,${UEBERSCHRIFT},td,th,dt,dd,blockquote,figcaption,summary,caption,legend`;
const TEXTBLOCK = `${ABSATZ},label,button,a`;
/** Enthält ein Element so etwas, ist es ein Behälter und kein einzelner Text. */
const BEHAELTER = `${ABSATZ},div,section,article,ul,ol,dl,table,form,img,video,iframe,input,textarea,select`;
const TABU = "input,textarea,select,option,iframe,video,audio,canvas,svg,[contenteditable]";
const TRENNT = new Set("DIV P LI UL OL H1 H2 H3 H4 H5 H6 SECTION ARTICLE HEADER FOOTER NAV ASIDE FIGURE FIGCAPTION TABLE TR TD TH DL DT DD BLOCKQUOTE FORM BUTTON".split(" "));

/** Was in einem gerade geänderten Textknoten wirklich steht. */
const originale = new WeakMap<Text, string>();

type Stueck = { knoten: Text | null; text: string };

/** Die Textstücke eines Elements, Leerraum über Knotengrenzen hinweg zusammengefasst. */
function stuecke(el: Element, original = true): Stueck[] {
  const liste: Stueck[] = [];
  let nachLeer = true;
  const trenner = () => {
    if (nachLeer) return;
    liste.push({ knoten: null, text: " " });
    nachLeer = true;
  };
  const lauf = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const knoten = n as Text;
      let text = ((original ? originale.get(knoten) : undefined) ?? knoten.data).replace(/\s+/g, " ");
      if (nachLeer) text = text.replace(/^ /, "");
      if (!text) return;
      nachLeer = text.endsWith(" ");
      liste.push({ knoten, text });
      return;
    }
    if (!(n instanceof Element)) return;
    if (n.tagName === "BR") return trenner();
    if (n.matches(`script,style,noscript,template,svg,[${OVERLAY_ATTR}]`)) return;
    const grenze = n !== el && TRENNT.has(n.tagName);
    if (grenze) trenner();
    n.childNodes.forEach(lauf);
    if (grenze) trenner();
  };
  lauf(el);
  // Leerraum am Ende gehört nicht zum Text.
  while (liste.length) {
    const letztes = liste[liste.length - 1];
    letztes.text = letztes.text.replace(/ $/, "");
    if (letztes.text) break;
    liste.pop();
  }
  return liste;
}

/** Der Text eines Elements, wie er im Code steht (ohne Großschreibung per CSS), vor jedem Vorschlag. */
export function leseText(el: Element, original = true): string {
  return normText(stuecke(el, original).map((s) => s.text).join(""));
}

/** Schreibt Text in die vorhandenen Knoten; gibt zurück, was das wieder aufhebt. */
function setzeText(el: Element, neu: string): { zurueck: () => void; steht: () => boolean } {
  const teile = stuecke(el);
  const werte = verteile(teile.map((s) => (s.knoten ? s.text : null)), neu);
  const geaendert: { knoten: Text; alt: string; neu: string }[] = [];
  teile.forEach((s, i) => {
    const wert = werte[i];
    if (!s.knoten || wert === null || wert === s.text) return;
    const alt = originale.get(s.knoten) ?? s.knoten.data;
    geaendert.push({ knoten: s.knoten, alt, neu: wert });
    originale.set(s.knoten, alt);
    s.knoten.data = wert;
  });
  return {
    zurueck: () =>
      geaendert.forEach((g) => {
        originale.delete(g.knoten);
        // Hat die Seite den Text inzwischen selbst geändert, gilt ihrer.
        if (g.knoten.data === g.neu) g.knoten.data = g.alt;
      }),
    steht: () => geaendert.every((g) => g.knoten.isConnected && g.knoten.data === g.neu),
  };
}

// ─── Neues hervorheben ─────────────────────────────────────────────────────

/** Stelle im zusammengefassten Text eines Stücks → Stelle im Textknoten mit seinem echten Leerraum. */
function rohStelle(roh: string, text: string, bis: number): number {
  let r = 0;
  for (let i = 0; i < bis; i += 1) {
    if (text[i] === " ") while (r < roh.length && /\s/.test(roh[r])) r += 1;
    else {
      while (r < roh.length && /\s/.test(roh[r])) r += 1;
      r += 1;
    }
  }
  return Math.min(r, roh.length);
}

/**
 * Markiert die neuen Wörter über die CSS Custom Highlight API: Sie färbt Bereiche, ohne ein
 * Element einzufügen, das React fremd wäre. Kennt der Browser sie nicht oder wurde nur gekürzt,
 * bekommt das ganze Element eine Unterlegung.
 */
function hervorheben(el: HTMLElement, alt: string, neu: string): () => void {
  const stellen = neueStellen(alt, neu);
  const kann = typeof Highlight !== "undefined" && typeof CSS !== "undefined" && "highlights" in CSS;
  if (!kann || !stellen.length) {
    el.setAttribute("data-gcf-geaendert", "");
    return () => el.removeAttribute("data-gcf-geaendert");
  }
  let marker = CSS.highlights.get("gcf-neu");
  if (!marker) {
    marker = new Highlight();
    CSS.highlights.set("gcf-neu", marker);
  }
  const bereiche: Range[] = [];
  let pos = 0;
  for (const s of stuecke(el, false)) {
    const ende = pos + s.text.length;
    if (s.knoten) {
      for (const [von, bis] of stellen) {
        const a = Math.max(von, pos);
        const b = Math.min(bis, ende);
        if (a >= b) continue;
        const r = document.createRange();
        // Führender Leerraum gehört nicht zur Markierung, deshalb der Anfang des nächsten Zeichens.
        r.setStart(s.knoten, Math.max(0, rohStelle(s.knoten.data, s.text, a - pos + 1) - 1));
        r.setEnd(s.knoten, rohStelle(s.knoten.data, s.text, b - pos));
        bereiche.push(r);
        marker.add(r);
      }
    }
    pos = ende;
  }
  return () => bereiche.forEach((r) => marker.delete(r));
}

// ─── Was wurde angeklickt? ─────────────────────────────────────────────────

function istText(el: Element): boolean {
  if (el.matches(TABU) || el.closest("[contenteditable]")) return false;
  if (el.querySelector(BEHAELTER)) return false;
  const laenge = leseText(el).length;
  return laenge > 0 && laenge <= AENDERUNG_MAX;
}

/** Der kleinste vollständige Text um ein Element: der Satz, nicht nur der Link darin. */
export function textUm(el: Element): HTMLElement | null {
  if (el.closest(TABU)) return null;
  const block = el.closest(TEXTBLOCK);
  if (block && istText(block)) {
    const absatz = block.matches("a,button,label") ? block.parentElement?.closest(ABSATZ) : null;
    if (absatz && istText(absatz) && leseText(absatz) !== leseText(block)) return absatz as HTMLElement;
    return block as HTMLElement;
  }
  // Text ohne eigenes Text-Element, z. B. direkt in einem `div`.
  for (let a: Element | null = el, i = 0; a && i < 3 && a.tagName !== "BODY"; a = a.parentElement, i += 1) {
    const direkt = Array.from(a.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && normText((n as Text).data));
    if (direkt && istText(a)) return a as HTMLElement;
  }
  return null;
}

export type Bereich = { el: HTMLElement; label: string };
export type Ziel = { text: HTMLElement | null; bereiche: Bereich[] };

function bereichsName(el: Element): string | null {
  if (el.matches(UEBERSCHRIFT)) return "Diese Überschrift";
  if (el.matches("li")) return "Dieser Listenpunkt";
  if (el.matches("p,blockquote,figcaption")) return "Dieser Absatz";
  if (el.matches("a,button")) return "Dieser Knopf oder Link";
  if (el.matches("img,picture,figure,video")) return "Dieses Bild";
  if (el.matches("tr")) return "Diese Zeile";
  if (el.matches("article,[data-slot=card]")) return "Diese Karte";
  if (el.matches("section,aside,form")) return "Ganzer Abschnitt";
  return null;
}

/**
 * Text und löschbare Bereiche unter einem Bildschirmpunkt. Liegt eine leere Fläche über dem
 * Text (Farbverlauf über einem Bild), wird darunter weitergesucht, aber nur im selben Abschnitt:
 * Bei Vorhang-Effekten liegt sonst ein ganz anderer Bereich darunter.
 */
export function zielBei(x: number, y: number): Ziel | null {
  const treffer = document.elementsFromPoint(x, y).filter((el) => !el.closest(`[${OVERLAY_ATTR}],[data-ki-ui]`));
  const oben = treffer[0];
  if (!oben || oben.matches("html,body")) return null;
  // Cookie-Fenster und andere Dialoge liegen über der Seite und sind nicht gemeint.
  if (oben.closest("[role=dialog],[role=alertdialog],[aria-modal=true],dialog")) return null;
  const abschnitt = sektionsWurzel(oben);
  const imAbschnitt = treffer.filter((el) => el === oben || Boolean(abschnitt?.contains(el)));

  let text: HTMLElement | null = null;
  for (const el of imAbschnitt.slice(0, 8)) {
    text = textUm(el);
    // Ein Bild liegt obenauf: gemeint ist das Bild, nicht Text dahinter.
    if (text || el.matches("img,picture,video")) break;
  }

  const bereiche: Bereich[] = [];
  const nimm = (el: Element) => {
    const label = bereichsName(el);
    if (!label || bereiche.some((b) => b.label === label || b.el === el)) return;
    if (el.querySelector("main,h1") && el.matches("section,aside,form") === false) return;
    bereiche.push({ el: el as HTMLElement, label });
  };
  const bild = imAbschnitt.find((el) => el.matches("img,picture,video"));
  if (!text && bild) nimm(bild);
  for (let a: Element | null = text ?? oben; a && !a.matches("body,html,main"); a = a.parentElement) nimm(a);
  // Eine namenlose Fläche bietet nichts an: Niemand wüsste, was da verschwindet.
  if (!bereiche.length && text) bereiche.push({ el: text, label: "Dieser Text" });
  if (!bereiche.length) return null;
  return { text, bereiche };
}

/** Der Pfad des Elements; `nth-of-type` allein kann mehrdeutig sein, deshalb zählt beim Wiederfinden auch der Text. */
export function zielSelektor(el: Element): string {
  return selektorPfad(el, 12) || "body";
}

// ─── Bearbeiten ────────────────────────────────────────────────────────────

export type Bearbeitung = { lesen: () => string; setzen: (text: string) => void; ende: () => void };

export function bearbeitenStarten(
  el: HTMLElement,
  opt: { start?: string; punkt?: { x: number; y: number }; fokus?: boolean; onFertig: () => void; onAbbruch: () => void },
): Bearbeitung {
  const kinder = Array.from(el.childNodes);
  const vorher = el.getAttribute("contenteditable");
  el.replaceChildren(...kinder.map((k) => k.cloneNode(true)));
  if (opt.start !== undefined) setzeText(el, opt.start);
  el.setAttribute("data-gcf-editor", "");
  el.setAttribute("enterkeyhint", "done");
  try {
    el.contentEditable = "plaintext-only";
  } catch {
    el.contentEditable = "true";
  }

  const einfuegen = (text: string) => {
    // `execCommand` hält Cursor und Rückgängig in Ordnung; einen Ersatz dafür gibt es nicht.
    document.execCommand("insertText", false, text);
  };
  const taste = (e: KeyboardEvent) => {
    // Kürzel der Seite (Karussell, Menü) sollen beim Tippen nichts auslösen.
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      opt.onFertig();
    } else if (e.key === "Escape") {
      e.preventDefault();
      opt.onAbbruch();
    } else if (e.key === " " && el.closest("button,summary,a")) {
      // Ein Knopf verschluckt die Leertaste (sie drückt ihn), deshalb selbst einsetzen.
      e.preventDefault();
      einfuegen(" ");
    }
  };
  const halt = (e: Event) => e.stopPropagation();
  const vorEingabe = (e: InputEvent) => {
    if (/^(insertParagraph|insertLineBreak|format)/.test(e.inputType)) e.preventDefault();
  };
  const einkleben = (e: ClipboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    einfuegen((e.clipboardData?.getData("text/plain") ?? "").replace(/\s+/g, " "));
  };
  const nichtFallen = (e: Event) => e.preventDefault();
  // Solange bearbeitet wird, führt kein Klick auf der Seite irgendwohin.
  const klick = (e: Event) => {
    const ziel = e.target instanceof Element ? e.target : null;
    if (ziel?.closest(`[${OVERLAY_ATTR}],[data-ki-ui]`)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  el.addEventListener("keydown", taste);
  el.addEventListener("keyup", halt);
  el.addEventListener("beforeinput", vorEingabe);
  el.addEventListener("paste", einkleben);
  el.addEventListener("drop", nichtFallen);
  document.addEventListener("click", klick, true);

  // Den Cursor dorthin, wo geklickt wurde; erst im nächsten Bild liegt die Fläche nicht mehr darüber.
  const bild = requestAnimationFrame(() => {
    if (opt.fokus === false) return;
    el.focus({ preventScroll: true });
    const auswahl = window.getSelection();
    if (!auswahl) return;
    let bereich: Range | null = null;
    if (opt.punkt && document.caretRangeFromPoint) {
      bereich = document.caretRangeFromPoint(opt.punkt.x, opt.punkt.y);
    }
    if (!bereich || !el.contains(bereich.startContainer)) {
      bereich = document.createRange();
      bereich.selectNodeContents(el);
      bereich.collapse(false);
    }
    auswahl.removeAllRanges();
    auswahl.addRange(bereich);
  });

  let offen = true;
  return {
    lesen: () => leseText(el, false),
    // Immer von den Originalen aus, damit Fettes und Links beim richtigen Wort bleiben.
    setzen: (text) => {
      if (!offen) return;
      el.replaceChildren(...kinder.map((k) => k.cloneNode(true)));
      setzeText(el, text);
    },
    ende: () => {
      if (!offen) return;
      offen = false;
      cancelAnimationFrame(bild);
      el.removeEventListener("keydown", taste);
      el.removeEventListener("keyup", halt);
      el.removeEventListener("beforeinput", vorEingabe);
      el.removeEventListener("paste", einkleben);
      el.removeEventListener("drop", nichtFallen);
      document.removeEventListener("click", klick, true);
      el.removeAttribute("data-gcf-editor");
      el.removeAttribute("enterkeyhint");
      if (vorher === null) el.removeAttribute("contenteditable");
      else el.setAttribute("contenteditable", vorher);
      el.replaceChildren(...kinder);
    },
  };
}

// ─── Vorschläge zeigen ─────────────────────────────────────────────────────

export type Vorschlag = Aenderung & { id: string };

function findeZiel(v: Vorschlag): HTMLElement | null {
  let nahe: Element[] = [];
  try {
    nahe = Array.from(document.querySelectorAll(v.selektor));
  } catch {
    // Selektor aus einer anderen Fassung der Seite: dann zählt nur der Text.
  }
  const passt = (el: Element) => leseText(el).slice(0, AENDERUNG_MAX) === v.alt;
  // Ohne Text (Bild) gibt es nichts zu vergleichen: nur ein eindeutiger Treffer zählt.
  if (!v.alt) return nahe.length === 1 && !leseText(nahe[0]) ? (nahe[0] as HTMLElement) : null;
  const direkt = nahe.find(passt);
  if (direkt) return direkt as HTMLElement;
  if (v.art !== "text") return null;
  // Die Stelle ist gewandert: derselbe Wortlaut, wenn er genau einmal vorkommt.
  const gleiche = Array.from(document.querySelectorAll(TEXTBLOCK)).filter(
    (el) => !el.closest(`[${OVERLAY_ATTR}]`) && passt(el) && istText(el),
  );
  return gleiche.length === 1 ? (gleiche[0] as HTMLElement) : null;
}

/**
 * Hält die Vorschläge auf der Seite. `abgleichen` darf beliebig oft laufen: Was steht, bleibt;
 * was die Seite neu gerendert hat, wird nachgezogen; was wegfällt, wird zurückgestellt.
 */
export class VorschlagsAnzeige {
  private aktiv = new Map<string, { v: Vorschlag; el: HTMLElement; zurueck: () => void; steht: () => boolean }>();

  abgleichen(liste: Vorschlag[]): void {
    const soll = new Map(liste.map((v) => [v.id, v]));
    for (const [id, a] of this.aktiv) {
      const v = soll.get(id);
      if (v && v.neu === a.v.neu && a.el.isConnected && a.steht()) continue;
      a.zurueck();
      this.aktiv.delete(id);
    }
    for (const v of liste) {
      if (this.aktiv.has(v.id)) continue;
      const el = findeZiel(v);
      if (!el || el.hasAttribute("data-gcf-editor") || el.querySelector("[data-gcf-editor]")) continue;
      if ([...this.aktiv.values()].some((a) => a.el === el)) continue;
      if (v.art === "text") {
        const gesetzt = setzeText(el, v.neu ?? "");
        const farbeWeg = hervorheben(el, v.alt, v.neu ?? "");
        this.aktiv.set(v.id, {
          v,
          el,
          steht: gesetzt.steht,
          zurueck: () => {
            farbeWeg();
            gesetzt.zurueck();
          },
        });
      } else {
        el.setAttribute("data-gcf-weg", "");
        this.aktiv.set(v.id, {
          v,
          el,
          zurueck: () => el.removeAttribute("data-gcf-weg"),
          steht: () => el.hasAttribute("data-gcf-weg"),
        });
      }
    }
  }

  /** Der Vorschlag, der gerade an diesem Element zu sehen ist. */
  an(el: Element): Vorschlag | null {
    for (const a of this.aktiv.values()) if (a.el === el) return a.v;
    return null;
  }

  leeren(): void {
    this.abgleichen([]);
  }
}
