import { assert, assertEquals } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { actionPlanHint, callsItSupport, fundingLabel, grantKind } from "./grant-kind.ts";

// Every grant_type spelling in the live grants table on 2026-10-19 (card e388efe1), with its kind.
Deno.test("the live grant_type spellings map to their kind", () => {
  const live: [string, string][] = [
    ["Vissza nem térítendő támogatás (VNT)", "grant"],
    ["vissza nem térítendő", "grant"],
    ["Pénzügyi eszköz– hitel", "loan"],
    ["hitel", "loan"],
    ["Pénzügyi eszköz – kockázati tőke", "equity"],
    ["Vissza nem térítendő és hitel", "hybrid"],
    ["Vissza nem térítendő és hitel hibrid", "hybrid"],
  ];
  for (const [text, kind] of live) assertEquals(grantKind(text), kind, text);
});

Deno.test("empty or unknown grant_type keeps the grant material", () => {
  for (const t of [null, undefined, "", "  ", "Egyéb"]) assertEquals(grantKind(t), "grant", String(t));
});

Deno.test("the action-plan hint: loan and hybrid get their steps, a grant gets nothing extra", () => {
  const loan = actionPlanHint("loan"), hybrid = actionPlanHint("hybrid");
  for (const w of ["hitel", "saját erő", "fedezet", "törlesztési terv"]) assert(loan.includes(w), w);
  assert(hybrid.includes("pályázati teendők") && hybrid.includes("törlesztési terv"), "hybrid: both");
  assertEquals(actionPlanHint("grant"), "");
  const equity = actionPlanHint("equity");
  for (const w of ["befektetésnek", "befektetői bemutató", "tulajdonosi tábla", "cégértékelés"]) assert(equity.includes(w), w);
});

Deno.test("the word for the money follows the kind", () => {
  assertEquals((["grant", "loan", "hybrid", "equity"] as const).map(fundingLabel), ["Támogatás", "Hitel", "Támogatás és hitel", "Befektetés"]);
});

Deno.test("an investment or a loan called support is noticed; its own name, a denial and a compound are not", () => {
  const names = ["Magvető támogatási alap", null, ""];
  for (const t of ["A támogatás összege 300 millió Ft.", "Készítsd elő a **támogatási** kérelmet", "Támogatásra pályázhatsz", "Ez vissza nem térítendő támogatás.", "Ez hitel, nem teher: a támogatás jár.", "Ez a támogatás 100 millió Ft.", "A támogatást a döntés után folyósítják.", "Támogatás összege: 5 millió Ft", "A támogatásnak vége.", "Állami támogatást kapsz."]) {
    assert(callsItSupport(t, "equity", names) && callsItSupport(t, "loan", names), t);
    assert(!callsItSupport(t, "grant", names) && !callsItSupport(t, "hybrid", names), `a grant is support: ${t}`);
  }
  for (const t of ["A Magvető támogatási alap befektetése.", "Ez befektetés, nem támogatás.", "Ez **nem támogatás**", "Ez hitel, nem vissza nem térítendő támogatás.", "kamattámogatás", "államilag támogatott hitel",
    "Ez nem **támogatás**.", "Ez nem egy támogatás.", "A hitel nem minősül vissza nem térítendő támogatásnak.", "Befektetés és nem pedig támogatás.",
    "A kedvezmény csekély összegű (de minimis) támogatásnak minősül.", "A de minimis támogatás kerete", "Állami támogatási szabályok vonatkoznak rá.", "A hitel támogatástartalma", "Ez **nem** támogatás, hanem befektetés.", "Se nem támogatás, se nem hitel.", "A kamattámogatás külön program."]) {
    assert(!callsItSupport(t, "equity", names), t);
  }
});
