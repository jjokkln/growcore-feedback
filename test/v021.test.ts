import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { aenderungAlsText, neueStellen, normText, verteile } from "../src/core/aenderung.ts";
import { feedbackRoute } from "../src/next/route.ts";

// Neu in 0.21.0: Änderungsvorschläge (Text umschreiben, Bereich löschen).

const zusammen = (s: (string | null)[]) => s.map((x) => x ?? " ").join("");

test("verteile: ein Textstück wird ersetzt", () => {
  assert.deepEqual(verteile(["Messbar alle vier Monate"], "Messbar alle drei Monate"), ["Messbar alle drei Monate"]);
});

test("verteile: Fettes und Links bleiben in ihrem Stück", () => {
  assert.deepEqual(verteile(["Wir ", "helfen", " Ihnen gern"], "Wir helfen dir gern"), ["Wir ", "helfen", " dir gern"]);
  assert.deepEqual(verteile(["Wir ", "helfen", " Ihnen"], "Wir beraten Ihnen"), ["Wir ", "beraten", " Ihnen"]);
});

test("verteile: Anhängen, Einfügen, Kürzen und fester Zeilenumbruch", () => {
  assert.deepEqual(verteile(["Knieschmerzen"], "Knieschmerzen und Fehlstatik"), ["Knieschmerzen und Fehlstatik"]);
  assert.deepEqual(verteile(["Bewegung.", null, "Mitten im Alltag"], "Bewegung. Mitten im Leben"), ["Bewegung.", null, "Mitten im Leben"]);
  assert.deepEqual(verteile(["Eins ", "zwei", " drei"], "Eins drei"), ["Eins ", "", "drei"]);
});

test("verteile: zusammengesetzt ergibt sich immer der neue Text", () => {
  const stuecke = ["Unsere ", "Praxis", " in Düsseldorf ", "hilft", " Ihnen."];
  for (const neu of ["Praxis", "Ganz anders", "Unsere Praxis in Köln hilft Ihnen.", "Unsere Praxis in Düsseldorf hilft Ihnen. Sofort!", "aa", "Ihnen."])
    assert.equal(zusammen(verteile(stuecke, neu)), neu);
});

test("neueStellen: nur die neuen Wörter", () => {
  const worte = (alt: string, neu: string) => neueStellen(alt, neu).map(([a, b]) => neu.slice(a, b));
  assert.deepEqual(worte("Messbar alle vier Monate", "Messbar alle drei Monate"), ["drei"]);
  assert.deepEqual(worte("Eins zwei drei vier", "Eins neu drei ganz anders"), ["neu", "ganz anders"]);
  assert.deepEqual(worte("Knieschmerzen", "Knieschmerzen und Fehlstatik"), ["und Fehlstatik"]);
  assert.deepEqual(worte("Eins zwei drei", "Eins drei"), []);
});

test("normText: Umbrüche und geschützte Leerzeichen", () => {
  assert.equal(normText("  z.\u00a0B.\n  so "), "z. B. so");
});

test("aenderungAlsText ist ohne die neuen Felder verständlich", () => {
  assert.equal(aenderungAlsText({ art: "text", selektor: "p", alt: "a", neu: "b" }, "", " kurz "), "Neuer Text: „b“\nkurz");
  assert.equal(aenderungAlsText({ art: "weg", selektor: "p", alt: "Alt" }, "Dieser Absatz"), "Bitte löschen: Dieser Absatz („Alt“)");
});

let gesendet: Record<string, unknown>[] = [];
let kann = true;
let kiAntwort: unknown = { text: "Kurz.", neue_zahlen: [], hinweis: "Weggelassen." };
const echtesFetch = globalThis.fetch;
beforeEach(() => {
  process.env.FEEDBACK = "1";
  process.env.GROWCORE_FEEDBACK_KEY = "gcf_test";
  gesendet = [];
  kann = true;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url).endsWith("/status")) return Response.json({ an: true, ...(kann ? { aenderungen: true, umschreiben: true } : {}) });
    if (String(url).endsWith("/umschreiben")) return Response.json(kiAntwort);
    gesendet.push(JSON.parse(String(init.body)));
    return Response.json({ anmerkung: { id: "x", replies: [] } }, { status: 201 });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = echtesFetch;
});

const post = (aenderung: unknown) =>
  new Request("https://kunde.test/api/feedback/anmerkungen", {
    method: "POST",
    headers: { "x-gcf-autor": "11111111-2222-3333-4444-555555555555", "x-forwarded-for": `10.3.0.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify({
      path: "/", shape: "pin", body: "Neuer Text: „b“", anchor_selector: "p", anchor_label: "Start",
      points: [{ x: 1, y: 0 }], fallback: [{ x: 1, y: 0 }], color: "rot", viewport_width: 1200, aenderung,
    }),
  });

test("Ein Vorschlag geht mit Alt und Neu an den Eingang", async () => {
  const aenderung = { art: "text", selektor: "main > p", alt: "a", neu: "b" };
  assert.equal((await feedbackRoute().POST(post(aenderung))).status, 201);
  assert.deepEqual(gesendet[0].aenderung, aenderung);
});

test("Eine ältere Sammelstelle bekommt keinen Vorschlag, der Status meldet es", async () => {
  kann = false;
  const route = feedbackRoute();
  const status = await route.GET(new Request("https://kunde.test/api/feedback/status"));
  assert.equal((await status.json()).aenderungen, false);
  assert.equal((await route.POST(post({ art: "weg", selektor: "p", alt: "a" }))).status, 501);
  assert.equal(gesendet.length, 0);
});

test("Ungültige Vorschläge werden abgewiesen", async () => {
  for (const a of [
    { art: "text", selektor: "p", alt: "a" },
    { art: "text", selektor: "p", alt: "a", neu: "a" },
    { art: "text", selektor: "p", alt: "", neu: "b" },
    { art: "text", selektor: "p", alt: "a", neu: "b".repeat(2001) },
  ])
    assert.equal((await feedbackRoute().POST(post(a))).status, 400);
});

// Neu in 0.22.0: Die KI schreibt einen Text um.
const ki = (body: unknown) =>
  new Request("https://kunde.test/api/feedback/umschreiben", {
    method: "POST",
    headers: { "x-gcf-autor": "11111111-2222-3333-4444-555555555555", "x-forwarded-for": `10.4.0.${Math.floor(Math.random() * 250)}` },
    body: JSON.stringify(body),
  });

test("Umschreiben reicht den neuen Text durch und prüft die Antwort", async () => {
  const eingabe = { text: "Ein langer Text.", wunsch: "Kürzer", stelle: "Start" };
  const gut = await feedbackRoute().POST(ki(eingabe));
  assert.deepEqual(await gut.json(), { text: "Kurz.", neue_zahlen: [], hinweis: "Weggelassen." });
  kiAntwort = { text: "" };
  assert.equal((await feedbackRoute().POST(ki(eingabe))).status, 502);
  kiAntwort = { text: "Kurz.", neue_zahlen: [] };
  assert.equal((await feedbackRoute().POST(ki({ ...eingabe, wunsch: "" }))).status, 400);
});

test("Umschreiben ist aus, wenn die Sammelstelle oder die App es abstellt", async () => {
  const eingabe = { text: "Text", wunsch: "Kürzer", stelle: "Start" };
  process.env.FEEDBACK_KI = "0";
  assert.equal((await feedbackRoute().POST(ki(eingabe))).status, 404);
  delete process.env.FEEDBACK_KI;
  kann = false;
  assert.equal((await feedbackRoute().POST(ki(eingabe))).status, 404);
});
