/** Gemeinsame Stilwerte der Overlay-Teile (0.21.0 aus overlay.tsx herausgezogen). */

/**
 * Über allem, aber unterhalb des Maximums — damit ein Dialog notfalls drüber kann.
 * Seit 0.16.3 auch über dem Barrierefreiheits-Knopf unserer Seiten
 * (`.gc-a11y-trigger`, 2147483000): Am Handy lag er unten links über „Idee“.
 */
export const EBENE = 2147483100;

export const T = {
  flaeche: "var(--gcf-flaeche)",
  text: "var(--gcf-text)",
  leise: "var(--gcf-leise)",
  kante: "var(--gcf-kante)",
  leiste: "var(--gcf-leiste)",
  primaer: "var(--gcf-primaer)",
  primaerText: "var(--gcf-primaer-text)",
  gefahr: "var(--gcf-gefahr)",
  grund: "var(--gcf-grund)",
  schrift: "var(--gcf-schrift)",
};

export const knopfStil: React.CSSProperties = {
  font: `500 13px/1 ${T.schrift}`,
  padding: "7px 11px",
  borderRadius: 7,
  border: `1px solid ${T.kante}`,
  background: T.flaeche,
  color: T.text,
  cursor: "pointer",
};

export const kleinStil: React.CSSProperties = {
  font: `400 11px/1.3 ${T.schrift}`,
  color: T.leise,
  margin: 0,
};
