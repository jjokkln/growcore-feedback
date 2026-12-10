"use client";

import { ausDokumentAnteil, elementUnter, findeAnker } from "../core/anker.ts";
import type { Punkt } from "../core/konstanten.ts";

/**
 * Das „Vorher“ einer Anmerkung (0.20.0): der Text, der an der markierten Stelle steht,
 * im Moment des Setzens. Im Prüfmodus steht er neben der Seite, wie sie jetzt ist.
 *
 * Genommen wird der kleinste Textblock unter der Marke (Absatz, Listenpunkt, Überschrift,
 * Zelle, Knopf …), bei einem eingekreisten Bereich der unter seiner Mitte. Ist der leer,
 * der Text des Ankers. Auf Verwaltungsseiten (`/admin`) nur der Block selbst und höchstens
 * 300 Zeichen: Dort stehen Daten anderer Menschen, und ein ganzer Abschnitt gehört nicht
 * in eine Anmerkung. In datensparsamen Apps gar nichts.
 */
const BLOCK = "p,li,h1,h2,h3,h4,h5,h6,td,th,dt,dd,blockquote,figcaption,label,button,a,summary,caption,legend";

export function istVerwaltung(pfad = typeof window !== "undefined" ? window.location.pathname : ""): boolean {
  return /^\/admin(\/|$)/.test(pfad);
}

export function textDerStelle(
  eingabe: { anchor_selector: string; fallback: Punkt[] },
  datensparsam: boolean,
): string | undefined {
  if (datensparsam || !eingabe.fallback.length) return undefined;
  const verwaltung = istVerwaltung();
  const max = verwaltung ? 300 : 2000;
  const mitte = eingabe.fallback.reduce((s, p) => ({ x: s.x + p.x / eingabe.fallback.length, y: s.y + p.y / eingabe.fallback.length }), { x: 0, y: 0 });
  const punkt = ausDokumentAnteil(mitte);
  const getroffen = elementUnter(punkt.x, punkt.y);
  const block = (getroffen?.closest(BLOCK) ?? getroffen) as HTMLElement | null;
  const sauber = (t: string | undefined | null) => (t ?? "").replace(/\s+/g, " ").trim();
  let text = sauber(block?.innerText);
  if (text.length < 2 && !verwaltung) text = sauber((findeAnker(eingabe.anchor_selector) as HTMLElement | null)?.innerText);
  return text.length >= 2 ? text.slice(0, max) : undefined;
}
