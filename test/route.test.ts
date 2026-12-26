import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { feedbackRoute } from "../src/next/route.ts";
import { assistentUeberProjektraum } from "../src/next/speicher.ts";
import { leseAntwort } from "../src/core/ki-antwort.ts";

const REF = "11111111-2222-3333-4444-555555555555";
const FREMD = "99999999-8888-7777-6666-555555555555";
const ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

const zeile = (author_ref: string | null, from_agency = false) => ({
  id: ID,
  path: "/",
  shape: "pin",
  kind: from_agency ? "question" : "note",
  body: "Text",
  anchor_selector: "#start",
  anchor_label: "Start",
  points: [{ x: 0.5, y: 0.5 }],
  fallback: [{ x: 0.1, y: 0.1 }],
  color: "rot",
  viewport_width: 1200,
  from_agency,
  author_label: "Nadine",
  author_ref,
  done: false,
  created_at: "2026-09-28T10:00:00Z",
  replies: [{ id: "r1", body: "Antwort", from_agency: false, author_label: "Nadine", author_ref: REF, created_at: "2026-09-28T10:01:00Z" }],
});

let aufrufe: Array<{ url: string; init: RequestInit }> = [];
let antwortVomEingang: () => Response;
/** Der Schalter der Sammelstelle (0.7.0) — getrennt gezählt, `aufrufe` bleibt bei den Daten. */
let statusVomEingang: () => Response;
let statusAufrufe = 0;
const echtesFetch = globalThis.fetch;

beforeEach(() => {
  process.env.FEEDBACK = "1";
  process.env.GROWCORE_FEEDBACK_KEY = "gcf_test";
  aufrufe = [];
  statusAufrufe = 0;
  antwortVomEingang = () => Response.json({ anmerkungen: [zeile(REF), zeile(FREMD), zeile(null, true)] });
  statusVomEingang = () => Response.json({ an: true, assistent: true, ideen: true });
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url).endsWith("/api/feedback/status")) {
      statusAufrufe++;
      return statusVomEingang();
    }
    aufrufe.push({ url: String(url), init });
    return antwortVomEingang();
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = echtesFetch;
});

const anfrage = (pfad: string, init: RequestInit & { ref?: string | null } = {}) => {
  const headers = new Headers(init.headers);
  if (init.ref !== null) headers.set("x-gcf-autor", init.ref ?? REF);
  headers.set("x-forwarded-for", `10.0.0.${Math.floor(Math.random() * 250)}`);
  return new Request(`https://kunde.test/api/feedback${pfad}`, { ...init, headers });
};

test("ohne FEEDBACK=1 gibt es die Route nicht", async () => {
  process.env.FEEDBACK = "";
  const { GET } = feedbackRoute();
  assert.equal((await GET(anfrage("/anmerkungen"))).status, 404);
  assert.equal(aufrufe.length, 0);
});

test("GET: author_ref verlässt den Server nie, eigen stimmt", async () => {
  const { GET } = feedbackRoute();
  const antwort = await GET(anfrage("/anmerkungen"));
  const text = await antwort.text();
  assert.ok(!text.includes(REF) && !text.includes(FREMD), "Kennungen dürfen nicht im Browser landen");
  assert.ok(!text.includes("author_ref"));
  const { anmerkungen } = JSON.parse(text);
  assert.deepEqual(anmerkungen.map((a: { eigen: boolean }) => a.eigen), [true, false, false]);
  assert.equal(aufrufe[0]?.url, "https://www.lennys-projekte.de/api/feedback/anmerkungen");
  assert.equal(new Headers(aufrufe[0]?.init.headers).get("authorization"), "Bearer gcf_test");
});

test("POST ohne Kennung wird abgewiesen, ohne den Eingang zu fragen", async () => {
  const { POST } = feedbackRoute();
  const antwort = await POST(anfrage("/anmerkungen", { method: "POST", body: "{}", ref: null }));
  assert.equal(antwort.status, 400);
  assert.equal(aufrufe.length, 0);
});

test("POST mit ungültiger Anmerkung kommt nicht beim Eingang an", async () => {
  const { POST } = feedbackRoute();
  const antwort = await POST(anfrage("/anmerkungen", { method: "POST", body: JSON.stringify({ path: "/", shape: "pin" }) }));
  assert.equal(antwort.status, 400);
  assert.equal(aufrufe.length, 0);
});

test("POST gültig: Autor aus den Kopfzeilen, Farbe blau ist nicht wählbar", async () => {
  antwortVomEingang = () => Response.json({ anmerkung: zeile(REF) }, { status: 201 });
  const { POST } = feedbackRoute();
  const koerper = {
    path: "/partner",
    shape: "pin",
    body: "Bitte ändern",
    anchor_selector: "#justiz",
    anchor_label: "Justiz",
    points: [{ x: 0.2, y: 0.3 }],
    fallback: [{ x: 0.1, y: 0.2 }],
    color: "rot",
    viewport_width: 390,
  };
  const ok = await POST(
    anfrage("/anmerkungen", {
      method: "POST",
      body: JSON.stringify(koerper),
      headers: { "x-gcf-name": encodeURIComponent("Nadine P.") },
    }),
  );
  assert.equal(ok.status, 201);
  const gesendet = JSON.parse(String(aufrufe[0]?.init.body));
  assert.deepEqual(gesendet.author, { label: "Nadine P.", ref: REF });
  assert.ok(!(await ok.text()).includes(REF));

  // Blau und `kind` gehen durch (0.15.0): Ob sie gelten, entscheidet die Sammelstelle am Zugang.
  const blau = await POST(anfrage("/anmerkungen", { method: "POST", body: JSON.stringify({ ...koerper, color: "blau" }) }));
  assert.equal(blau.status, 201);
  assert.equal(JSON.parse(String(aufrufe.at(-1)?.init.body)).agentur, undefined);
  const gelb = await POST(anfrage("/anmerkungen", { method: "POST", body: JSON.stringify({ ...koerper, color: "gold" }) }));
  assert.equal(gelb.status, 400);
});

test("Lennys Zugang aus x-gcf-agentur geht an die Sammelstelle, Unförmiges nicht", async () => {
  const { POST } = feedbackRoute();
  const koerper = {
    path: "/",
    shape: "pin",
    body: "Welche Telefonnummer soll hier stehen?",
    anchor_selector: "#kontakt",
    anchor_label: "Kontakt",
    points: [{ x: 0.5, y: 0.5 }],
    fallback: [{ x: 0.1, y: 0.2 }],
    color: "blau",
    viewport_width: 1280,
    kind: "question",
  };
  const zugang = "gcl_eyJwIjoiMSJ9.abcdefghijklmnopqrstuvwxyz";
  await POST(anfrage("/anmerkungen", { method: "POST", body: JSON.stringify(koerper), headers: { "x-gcf-agentur": zugang } }));
  const gesendet = JSON.parse(String(aufrufe.at(-1)?.init.body));
  assert.equal(gesendet.agentur, zugang);
  assert.equal(gesendet.kind, "question");
  await POST(anfrage("/anmerkungen", { method: "POST", body: JSON.stringify(koerper), headers: { "x-gcf-agentur": "<script>" } }));
  assert.equal(JSON.parse(String(aufrufe.at(-1)?.init.body)).agentur, undefined);
  await POST(anfrage(`/anmerkungen/${ID}/antworten`, { method: "POST", body: '{"body":"Ja"}', headers: { "x-gcf-agentur": zugang } }));
  assert.equal(JSON.parse(String(aufrufe.at(-1)?.init.body)).agentur, zugang);
});

test("DELETE und PATCH nur mit gültiger Id", async () => {
  const { DELETE, PATCH } = feedbackRoute();
  assert.equal((await DELETE(anfrage("/anmerkungen/../../x", { method: "DELETE" }))).status, 404);
  assert.equal((await PATCH(anfrage("/anmerkungen/keine-uuid", { method: "PATCH", body: '{"done":true}' }))).status, 404);
  antwortVomEingang = () => Response.json({ ok: true });
  assert.equal((await DELETE(anfrage(`/anmerkungen/${ID}`, { method: "DELETE" }))).status, 200);
  assert.equal(aufrufe.at(-1)?.url, `https://www.lennys-projekte.de/api/feedback/anmerkungen/${ID}`);
});

test("Fehler des Eingangs: 403 bleibt 403, falscher Schlüssel wird 503 ohne Details", async () => {
  const { DELETE, GET } = feedbackRoute();
  antwortVomEingang = () => Response.json({ fehler: "Nur eigene Anmerkungen lassen sich löschen." }, { status: 403 });
  const verboten = await DELETE(anfrage(`/anmerkungen/${ID}`, { method: "DELETE" }));
  assert.equal(verboten.status, 403);
  antwortVomEingang = () => Response.json({ fehler: "Schlüssel ungültig." }, { status: 401 });
  const schluessel = await GET(anfrage("/anmerkungen"));
  assert.equal(schluessel.status, 503);
  assert.ok(!(await schluessel.text()).includes("Schlüssel ungültig"));
});

test("Assistent: aus ohne KI_HILFE=1 oder ohne Wissen, sonst Strom vom Eingang durchgereicht", async () => {
  const ki = { produkt: "Testseite", wissen: "Nichts.", ziele: { kontakt: { name: "Kontakt", selektoren: [{ css: "#k" }] } } };
  const koerper = JSON.stringify({
    seite: "/",
    nachrichten: [{ rolle: "nutzer", text: "Hallo?" }],
    stellen: [{ id: "s1", art: "Abschnitt", label: "Start" }],
  });
  process.env.KI_HILFE = "";
  assert.equal((await feedbackRoute({ ki }).POST(anfrage("/assistent", { method: "POST", body: koerper }))).status, 503);
  process.env.KI_HILFE = "1";
  assert.equal((await feedbackRoute().POST(anfrage("/assistent", { method: "POST", body: koerper }))).status, 503);
  assert.equal(aufrufe.length, 0);

  const zeilen = '{"typ":"text","text":"Hi"}\n{"typ":"ende","text":"Hi"}\n';
  antwortVomEingang = () => new Response(zeilen, { headers: { "content-type": "application/x-ndjson" } });
  const antwort = await feedbackRoute({ ki }).POST(anfrage("/assistent", { method: "POST", body: koerper }));
  assert.equal(antwort.status, 200);
  assert.equal(await antwort.text(), zeilen);
  assert.ok(aufrufe[0]?.url.endsWith("/api/feedback/assistent"));
  const gesendet = JSON.parse(String(aufrufe[0]?.init.body)) as Record<string, unknown>;
  // Ohne Namen (Kopfzeile fehlt → „Gast“) geht kein Name an die KI.
  assert.equal(gesendet.autor, null);
  assert.deepEqual(gesendet.stellen, [{ id: "s1", art: "Abschnitt", label: "Start" }]);
  assert.deepEqual((gesendet.wissen as { ziele: unknown }).ziele, [{ id: "kontakt", name: "Kontakt" }]);
  process.env.KI_HILFE = "";
});

test("Assistent: Fehler des Eingangs vor dem Strom kommen als Satz, nicht als Strom", async () => {
  process.env.KI_HILFE = "1";
  const ki = { produkt: "Testseite", wissen: "Nichts.", ziele: {} };
  antwortVomEingang = () => Response.json({ fehler: "Der KI-Assistent ist für diesen Monat ausgelastet." }, { status: 429 });
  const koerper = JSON.stringify({ seite: "/", nachrichten: [{ rolle: "nutzer", text: "Hallo?" }] });
  const antwort = await feedbackRoute({ ki }).POST(anfrage("/assistent", { method: "POST", body: koerper }));
  assert.equal(antwort.status, 429);
  assert.match(((await antwort.json()) as { fehler: string }).fehler, /ausgelastet/);
  process.env.KI_HILFE = "";
});

test("Status meldet Assistent und Ideen; Idee geht mit Autor an den Eingang", async () => {
  process.env.KI_HILFE = "1";
  const ki = { produkt: "Testseite", wissen: "Nichts.", ziele: {} };
  const status = (await (await feedbackRoute({ ki }).GET(anfrage("/status", { ref: null }))).json()) as Record<string, unknown>;
  assert.deepEqual(status, { an: true, assistent: true, ideen: true, bild: false, nachfrage: false, verschieben: false, pruefung: false, aenderungen: false, umschreiben: false });
  const ohneKi = (await (await feedbackRoute().GET(anfrage("/status", { ref: null }))).json()) as Record<string, unknown>;
  assert.equal(ohneKi.assistent, false);
  process.env.KI_HILFE = "";

  antwortVomEingang = () => Response.json({ idee: { id: ID } }, { status: 201 });
  const { POST } = feedbackRoute();
  assert.equal((await POST(anfrage("/ideen", { method: "POST", body: JSON.stringify({ titel: "" }) }))).status, 400);
  const ok = await POST(anfrage("/ideen", { method: "POST", body: JSON.stringify({ titel: "Newsletter", seite: "/" }) }));
  assert.equal(ok.status, 201);
  const gesendet = JSON.parse(String(aufrufe.at(-1)?.init.body)) as Record<string, unknown>;
  assert.equal(gesendet.titel, "Newsletter");
  assert.deepEqual(gesendet.author, { label: "Gast", ref: REF });
});

test("Antwortparser: unbekannte Ziele fallen weg, halbe Marken blitzen nicht auf", () => {
  const a = leseAntwort("So geht es.\n1. Oben „Spenden\" [ziel:spenden]\n2. Dann weiter [ziel:erfunden]\n3. Halb [zi", (id) => id === "spenden");
  assert.equal(a.einleitung, "So geht es.");
  assert.deepEqual(a.schritte.map((s) => s.ziel), ["spenden", null, null]);
  assert.equal(a.schritte[2]?.text, "Halb");
});

test("Sammelstelle ohne Assistent und Ideen (galdora-network): weder Knopf noch Pfad (0.16.2)", async () => {
  process.env.KI_HILFE = "1";
  statusVomEingang = () => Response.json({ an: true });
  const ki = { produkt: "Testseite", wissen: "Nichts.", ziele: {} };
  const route = feedbackRoute({ ki });
  assert.deepEqual(await (await route.GET(anfrage("/status", { ref: null }))).json(), { an: true, assistent: false, ideen: false, bild: false, nachfrage: false, verschieben: false, pruefung: false, aenderungen: false, umschreiben: false });
  assert.equal((await route.POST(anfrage("/ideen", { method: "POST", body: JSON.stringify({ titel: "X", seite: "/" }) }))).status, 404);
  assert.equal((await route.POST(anfrage("/assistent", { method: "POST", body: "{}" }))).status, 503);
  assert.equal(aufrufe.length, 0);
  // Eigener Speicher, der nur `true` meldet: wie bisher, der Speicher entscheidet.
  const eigen = { liste: async () => [], anlegen: async () => { throw new Error(); }, antworten: async () => {}, erledigt: async () => {}, loeschen: async () => {}, idee: async () => {}, status: async () => true };
  assert.deepEqual(await (await feedbackRoute({ speicher: eigen }).GET(anfrage("/status", { ref: null }))).json(), { an: true, assistent: false, ideen: true, bild: false, nachfrage: false, verschieben: false, pruefung: false, aenderungen: false, umschreiben: false });
  process.env.KI_HILFE = "";
});

test("Assistent über den Projektraum bei eigener Sammelstelle (0.16.4)", async () => {
  assert.equal(assistentUeberProjektraum({ schluessel: " " }), undefined);
  process.env.KI_HILFE = "1";
  antwortVomEingang = () => new Response('{"art":"ende"}\n', { headers: { "content-type": "application/x-ndjson" } });
  const leer = { liste: async () => [], anlegen: async () => { throw new Error(); }, antworten: async () => {}, erledigt: async () => {}, loeschen: async () => {} };
  const speicher = { ...leer, assistent: assistentUeberProjektraum({ schluessel: "gcf_ki", url: "https://raum.example/" }) };
  const ki = { produkt: "App", wissen: "Nichts.", ziele: {} };
  const route = feedbackRoute({ speicher, ki, identitaet: async () => ({ ref: "u1", label: "Teamleitung" }) });
  assert.equal(((await (await route.GET(anfrage("/status"))).json()) as { assistent: boolean }).assistent, true);
  const antwort = await route.POST(anfrage("/assistent", { method: "POST", body: JSON.stringify({ seite: "/", nachrichten: [{ rolle: "nutzer", text: "Wo?" }], stellen: [] }) }));
  assert.equal(antwort.status, 200);
  assert.equal(aufrufe.at(-1)?.url, "https://raum.example/api/feedback/assistent");
  assert.equal(new Headers(aufrufe.at(-1)?.init.headers).get("authorization"), "Bearer gcf_ki");
  process.env.KI_HILFE = "";
});

// ─── Fernschalter (0.7.0) ───────────────────────────────────────────────────

test("Schalter an: /status sagt an, der Rest läuft wie bisher", async () => {
  const { GET } = feedbackRoute();
  const antwort = await GET(anfrage("/status", { ref: null }));
  assert.equal(antwort.status, 200);
  assert.deepEqual(await antwort.json(), { an: true, assistent: false, ideen: true, bild: false, nachfrage: false, verschieben: false, pruefung: false, aenderungen: false, umschreiben: false });
  assert.equal((await GET(anfrage("/anmerkungen"))).status, 200);
  // 30 s gemerkt: zweimal gefragt, einmal bei der Sammelstelle.
  assert.equal(statusAufrufe, 1);
});

test("Schalter aus: /status sagt aus, alle anderen Pfade 404, kein Datenaufruf", async () => {
  statusVomEingang = () => Response.json({ an: false });
  const { GET, POST } = feedbackRoute();
  assert.deepEqual(await (await GET(anfrage("/status", { ref: null }))).json(), { an: false });
  assert.equal((await GET(anfrage("/anmerkungen"))).status, 404);
  const neu = { path: "/", shape: "pin", body: "x", anchor_selector: "#a", anchor_label: "A", points: [{ x: 0, y: 0 }], fallback: [{ x: 0, y: 0 }], color: "rot" };
  assert.equal((await POST(anfrage("/anmerkungen", { method: "POST", body: JSON.stringify(neu) }))).status, 404);
  assert.equal(aufrufe.length, 0);
});

test("Sammelstelle ohne Schalter (404) gilt als an, nicht erreichbar oder abgewiesen als aus", async () => {
  statusVomEingang = () => Response.json({ fehler: "Nicht gefunden." }, { status: 404 });
  assert.deepEqual(await (await feedbackRoute().GET(anfrage("/status", { ref: null }))).json(), { an: true, assistent: false, ideen: false, bild: false, nachfrage: false, verschieben: false, pruefung: false, aenderungen: false, umschreiben: false });

  statusVomEingang = () => Response.json({ fehler: "Schlüssel ungültig." }, { status: 401 });
  assert.deepEqual(await (await feedbackRoute().GET(anfrage("/status", { ref: null }))).json(), { an: false });

  statusVomEingang = () => {
    throw new TypeError("fetch failed");
  };
  assert.deepEqual(await (await feedbackRoute().GET(anfrage("/status", { ref: null }))).json(), { an: false });
});

test("ohne Schlüssel ist das Werkzeug aus, ohne die Sammelstelle zu fragen", async () => {
  process.env.GROWCORE_FEEDBACK_KEY = "";
  assert.deepEqual(await (await feedbackRoute().GET(anfrage("/status", { ref: null }))).json(), { an: false });
  assert.equal(statusAufrufe, 0);
});

test("eigener Speicher ohne status(): an; mit status(): dessen Antwort", async () => {
  const leer = { liste: async () => [], anlegen: async () => { throw new Error(); }, antworten: async () => {}, erledigt: async () => {}, loeschen: async () => {} };
  assert.deepEqual(await (await feedbackRoute({ speicher: leer }).GET(anfrage("/status", { ref: null }))).json(), { an: true, assistent: false, ideen: false, bild: false, nachfrage: false, verschieben: false, pruefung: false, aenderungen: false, umschreiben: false });
  const aus = { ...leer, status: async () => false };
  const route = feedbackRoute({ speicher: aus });
  assert.deepEqual(await (await route.GET(anfrage("/status", { ref: null }))).json(), { an: false });
  assert.equal((await route.GET(anfrage("/anmerkungen"))).status, 404);
});

test("ohne FEEDBACK=1 gibt es auch /status nicht", async () => {
  process.env.FEEDBACK = "";
  assert.equal((await feedbackRoute().GET(anfrage("/status", { ref: null }))).status, 404);
  assert.equal(statusAufrufe, 0);
});

test("Personenliste (0.9.0): vom Eingang geprüft durchgereicht, Fremdes und Altes ergibt []", async () => {
  antwortVomEingang = () => Response.json({ personen: ["Hildegard", "Nadine"] });
  const route = feedbackRoute();
  assert.deepEqual(await (await route.GET(anfrage("/personen"))).json(), { personen: ["Hildegard", "Nadine"] });
  assert.ok(aufrufe[0]?.url.endsWith("/api/feedback/personen"));

  // Eine Sammelstelle ohne den Pfad (404) oder mit Unsinn: freies Namensfeld statt Fehler.
  antwortVomEingang = () => Response.json({ fehler: "Nicht gefunden." }, { status: 404 });
  assert.deepEqual(await (await feedbackRoute().GET(anfrage("/personen"))).json(), { personen: [] });
  antwortVomEingang = () => Response.json({ personen: [42, ""] });
  assert.deepEqual(await (await feedbackRoute().GET(anfrage("/personen"))).json(), { personen: [] });
});

test("Personenliste: bei ausgeschaltetem Werkzeug 404, ohne Sitzung 401", async () => {
  statusVomEingang = () => Response.json({ an: false });
  assert.equal((await feedbackRoute().GET(anfrage("/personen"))).status, 404);
  statusVomEingang = () => Response.json({ an: true });
  const mitKonto = feedbackRoute({ identitaet: async () => null });
  assert.equal((await mitKonto.GET(anfrage("/personen"))).status, 401);
});

test("Personenliste: eigener Speicher ohne personen() liefert []", async () => {
  const route = feedbackRoute({
    speicher: {
      liste: async () => [],
      anlegen: async () => { throw new Error("nicht gebraucht"); },
      antworten: async () => {},
      erledigt: async () => {},
      loeschen: async () => {},
    },
  });
  assert.deepEqual(await (await route.GET(anfrage("/personen"))).json(), { personen: [] });
});

// 0.20.0: Prüfmodus — nur mit Lennys Zugang, und nur wenn die Sammelstelle ihn meldet.
test("Prüfmodus: ohne Zugang 403, mit Zugang die Liste der Sammelstelle; Abnahme mit Zugang", async () => {
  statusVomEingang = () => Response.json({ an: true, pruefung: true });
  antwortVomEingang = () => Response.json({ eintraege: [{ id: "x" }], ok: true });
  const route = feedbackRoute();
  const ohne = await route.POST(anfrage("/pruefung", { method: "POST", body: "{}" }));
  assert.equal(ohne.status, 403);
  assert.equal(aufrufe.length, 0);

  const kopf = { "x-gcf-agentur": "gcl_testzugang.signatur1234" };
  const mit = await route.POST(anfrage("/pruefung", { method: "POST", body: "{}", headers: kopf }));
  assert.equal(mit.status, 200);
  assert.deepEqual(await mit.json(), { eintraege: [{ id: "x" }] });
  assert.ok(aufrufe[0].url.endsWith("/api/feedback/pruefung"));
  assert.deepEqual(JSON.parse(String(aufrufe[0].init.body)), { agentur: "gcl_testzugang.signatur1234" });

  const id = "11111111-1111-4111-8111-111111111111";
  const ohneAb = await route.PATCH(anfrage(`/anmerkungen/${id}`, { method: "PATCH", body: JSON.stringify({ pruefung: "passt" }) }));
  assert.equal(ohneAb.status, 403);
  const ab = await route.PATCH(anfrage(`/anmerkungen/${id}`, { method: "PATCH", body: JSON.stringify({ pruefung: "passt" }), headers: kopf }));
  assert.equal(ab.status, 200);
  const gesendet = JSON.parse(String(aufrufe.at(-1)!.init.body));
  assert.equal(gesendet.pruefung, "passt");
  assert.equal(gesendet.agentur, "gcl_testzugang.signatur1234");
});
