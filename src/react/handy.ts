"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Handy-Fassung (0.23.0). Dieselbe Bedingung steht in `feedback.css`; beide zusammen ändern.
 * Quer gehaltene Telefone sind breiter als 767 px, aber zu flach für schwebende Fenster.
 */
export const SCHMAL = "(max-width: 767px), (pointer: coarse) and (max-height: 500px)";

export function istSchmal(): boolean {
  return typeof window !== "undefined" && window.matchMedia(SCHMAL).matches;
}

function abonnieren(h: () => void) {
  const m = window.matchMedia(SCHMAL);
  m.addEventListener("change", h);
  return () => m.removeEventListener("change", h);
}

export function useSchmal(): boolean {
  return useSyncExternalStore(abonnieren, istSchmal, () => false);
}

/**
 * Meldet die Höhe der Bildschirmtastatur als `--gcf-tastatur` und `data-gcf-tastatur` an <html>.
 * Auf dem iPhone bleibt `position: fixed; bottom: 0` hinter der Tastatur liegen; die Blätter
 * rechnen den Wert deshalb auf ihren unteren Abstand.
 */
export function useTastatur(an: boolean): void {
  useEffect(() => {
    const sicht = window.visualViewport;
    if (!an || !sicht) return;
    const html = document.documentElement;
    const messen = () => {
      // Vergrößert (Zwei-Finger-Zoom) ist der sichtbare Teil auch kleiner, aber ohne Tastatur.
      const hoehe = sicht.scale > 1.05 ? 0 : Math.max(0, Math.round(window.innerHeight - sicht.height - sicht.offsetTop));
      html.style.setProperty("--gcf-tastatur", `${hoehe}px`);
      // Unter 120 px ist es nur die Browserleiste.
      html.toggleAttribute("data-gcf-tastatur", hoehe > 120);
    };
    messen();
    sicht.addEventListener("resize", messen);
    sicht.addEventListener("scroll", messen);
    return () => {
      sicht.removeEventListener("resize", messen);
      sicht.removeEventListener("scroll", messen);
      html.style.removeProperty("--gcf-tastatur");
      html.removeAttribute("data-gcf-tastatur");
    };
  }, [an]);
}
