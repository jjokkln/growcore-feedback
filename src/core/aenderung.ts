/**
 * Änderungsvorschläge (0.21.0): Der Kunde schreibt einen Text direkt auf der Seite um
 * oder schlägt vor, einen Bereich zu löschen. Die Website selbst ändert sich nicht;
 * gespeichert wird Alt und Neu an einer gewöhnlichen Anmerkung.
 *
 * Hier nur die Regeln ohne DOM und ohne zod, damit Browser und Tests sie teilen.
 */

export const AENDERUNG_MAX = 2000;

export type AenderungArt = "text" | "weg";

export type Aenderung = {
  art: AenderungArt;
  /** CSS-Pfad des Elements selbst (nicht des größeren Ankers der Marke). */
  selektor: string;
  /** Text der Stelle beim Anlegen, Leerraum zusammengefasst. Leer nur bei Bildern. */
  alt: string;
  /** Nur bei `text`. */
  neu?: string | null;
};

/** Leerraum zusammenfassen: Umbrüche im Markup und geschützte Leerzeichen zählen nicht als Unterschied. */
export function normText(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Den neuen Text auf die vorhandenen Textstücke verteilen, sodass Fettes, Links und Symbole
 * stehen bleiben: Nur das Stück zwischen gemeinsamem Anfang und gemeinsamem Ende wird ersetzt.
 * `null` steht für einen festen Trenner (Zeilenumbruch), der ein Leerzeichen zählt.
 * Gibt je Textstück den neuen Wert zurück (für Trenner `null`).
 */
export function verteile(stuecke: (string | null)[], neu: string): (string | null)[] {
  const alt = stuecke.map((s) => s ?? " ").join("");
  let vorne = 0;
  while (vorne < alt.length && vorne < neu.length && alt[vorne] === neu[vorne]) vorne += 1;
  let hinten = 0;
  while (
    hinten < alt.length - vorne &&
    hinten < neu.length - vorne &&
    alt[alt.length - 1 - hinten] === neu[neu.length - 1 - hinten]
  )
    hinten += 1;
  // Nur ganze Wörter: Aus „helfen“ (fett) wird „beraten“ (fett), nicht „berat“ + fettes „en“.
  const leer = (z: string | undefined) => z === undefined || z === " ";
  while (vorne > 0 && !leer(alt[vorne - 1]) && !(leer(alt[vorne]) && leer(neu[vorne]))) vorne -= 1;
  while (
    hinten > 0 &&
    !leer(alt[alt.length - hinten]) &&
    !(leer(alt[alt.length - hinten - 1]) && leer(neu[neu.length - hinten - 1]))
  )
    hinten -= 1;
  const bis = alt.length - hinten;
  const einschub = neu.slice(vorne, neu.length - hinten);

  let pos = 0;
  let traeger = -1;
  stuecke.forEach((s, i) => {
    const ende = pos + (s ?? " ").length;
    // Wird etwas ersetzt, trägt es das Stück, in dem das Ersetzte beginnt; reines Einfügen das davor.
    const hier = bis > vorne ? vorne >= pos && vorne < ende : vorne >= pos && vorne <= ende;
    if (s !== null && traeger === -1 && hier) traeger = i;
    pos = ende;
  });
  if (traeger === -1) traeger = stuecke.findIndex((s) => s !== null);

  pos = 0;
  return stuecke.map((s, i) => {
    const text = s ?? " ";
    const von = pos;
    pos += text.length;
    if (s === null) return null;
    const anfang = text.slice(0, Math.max(0, Math.min(text.length, vorne - von)));
    const rest = text.slice(Math.max(0, Math.min(text.length, bis - von)));
    return anfang + (i === traeger ? einschub : "") + rest;
  });
}

/**
 * Welche Stellen des neuen Textes neu sind, als [von, bis) in Zeichen, wortweise verglichen.
 * Benachbarte neue Wörter werden eine Stelle. Leer, wenn nur gekürzt wurde.
 */
export function neueStellen(alt: string, neu: string): [number, number][] {
  const a = alt.split(" ");
  const b = neu.split(" ");
  // Längste gemeinsame Wortfolge; bei höchstens 2000 Zeichen je Seite bleibt die Tabelle klein.
  const l = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      l[i][j] = a[i] === b[j] ? l[i + 1][j + 1] + 1 : Math.max(l[i + 1][j], l[i][j + 1]);
  const stellen: [number, number][] = [];
  let i = 0;
  let pos = 0;
  let vorigesNeu = false;
  b.forEach((wort, j) => {
    while (i < a.length && a[i] !== wort && l[i + 1][j] >= l[i][j + 1]) i += 1;
    const gleich = i < a.length && a[i] === wort;
    if (gleich) i += 1;
    else if (vorigesNeu) stellen[stellen.length - 1][1] = pos + wort.length;
    else stellen.push([pos, pos + wort.length]);
    vorigesNeu = !gleich;
    pos += wort.length + 1;
  });
  return stellen;
}

/** Was in Listen, Mails und Export steht, auch dort, wo niemand Änderungsvorschläge kennt. */
export function aenderungAlsText(a: Aenderung, wasWeg: string, hinweis = ""): string {
  const kern =
    a.art === "text"
      ? `Neuer Text: „${a.neu ?? ""}“`
      : `Bitte löschen: ${wasWeg}${a.alt ? ` („${a.alt.length > 80 ? `${a.alt.slice(0, 79).trimEnd()}…` : a.alt}“)` : ""}`;
  const zusatz = hinweis.trim();
  return zusatz ? `${kern}\n${zusatz}` : kern;
}
