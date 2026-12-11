import { assertEquals, assert } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { extractNextSteps, stripMarkdownFence, cleanInline, cutAtWord } from "./tasks.ts";

// The structure Gemini gave on 2026-10-07 (action_plans e63b0304, card a815756f): a fenced markdown,
// "Célok" as "*   **Title:** text" bullets, "Következő Lépések" as numbered items with indented
// sub-bullets. The old /^[*-]\s+(.+)$/gm took the first five bullets of the whole text: the GOALS.
// (Made-up wording; the real plan stays in the database.)
const PLAN = [
  "```markdown",
  "# Pályázati Akcióterv – Minta Kft",
  "",
  "## 1. Célok (Goals)",
  "",
  "*   **Innováció felgyorsítása:** Külső kutatói kapacitás igénybevétele a fejlesztéshez.",
  "*   **Kockázatcsökkentés:** A belső fejlesztések kockázatának mérséklése.",
  "*   **Versenyképesség növelése:** Új termékek gyorsabb piacra vitele.",
  "",
  "## 2. Javasolt Pályázatok (Recommended Grants)",
  "",
  "## 3. Következő Lépések (Next Steps)",
  "",
  "1.  **Részletes Jogosultsági Ellenőrzés:**",
  "    *   Áttekinteni a felhívás teljes dokumentációját.",
  "    *   Ellenőrizni a KKV-státuszt és a TEÁOR-kódot.",
  "",
  "2.  **Projektötlet Pontos Meghatározása:**",
  "    *   Kidolgozni a konkrét fejlesztési ötletet.",
  "",
  "3.  **Kapcsolatfelvétel a Kutatóközponttal:**",
  "    *   Egyeztetni az együttműködés formájáról.",
  "",
  "4.  **Pályázati Anyag Összeállítása:**",
  "    *   Összegyűjteni a mellékleteket.",
  "",
  "5.  **Belső Felülvizsgálat:**",
  "    *   Vezetői jóváhagyás.",
  "",
  "6.  **Pályázat Benyújtása:**",
  "    *   Határidőn belül benyújtani.",
  "```",
].join("\n");

Deno.test("tasks come from 'Következő lépések', never from the goals (the 2026-10-07 bug)", () => {
  const tasks = extractNextSteps(PLAN);
  assertEquals(tasks.map((t) => t.title), [
    "Részletes Jogosultsági Ellenőrzés",
    "Projektötlet Pontos Meghatározása",
    "Kapcsolatfelvétel a Kutatóközponttal",
    "Pályázati Anyag Összeállítása",
    "Belső Felülvizsgálat",
  ], "the first five next steps, in order, at most five");
  assert(!tasks.some((t) => /Innováció|Kockázat|Versenyképesség/.test(t.title)), "no goal became a task");
});

Deno.test("titles carry no markdown and no trailing colon; the description is the step's own content", () => {
  const [first] = extractNextSteps(PLAN);
  assert(!/[*_`]/.test(first.title));
  assertEquals(first.description, "Áttekinteni a felhívás teljes dokumentációját.\nEllenőrizni a KKV-státuszt és a TEÁOR-kódot.");
  assert(!/Automatikusan generált/.test(first.description));
});

Deno.test("a bullet-style next step '* **Title:** text' splits into title and description", () => {
  const md = "## Következő lépések\n\n* **Kapcsolatfelvétel:** Felhívni a kiíró ügyfélszolgálatát.\n- Dokumentumok összegyűjtése";
  assertEquals(extractNextSteps(md), [
    { title: "Kapcsolatfelvétel", description: "Felhívni a kiíró ügyfélszolgálatát." },
    { title: "Dokumentumok összegyűjtése", description: "" },
  ]);
});

Deno.test("the section ends at the next heading; a bold pseudo-heading is accepted", () => {
  const md = "**3. Következő lépések**\n1. Első lépés\n2. Második lépés\n## 4. Kockázatok\n* Nem feladat";
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Első lépés", "Második lépés"]);
});

// The three shapes Claude (claude-haiku-5-5, the live provider path) gave on 2026-12-05 for a grant, a loan and a
// hybrid (P-Search round 12-05): the steps are grouped under "### A) ..." sub-headings, which the old parser took
// for the end of the section, so every plan got 0 tasks. Made-up wording, the real structure.
const GROUPED_CHECKBOX = [
  "## 3. Következő Lépések (Next Steps)",
  "",
  "### A) Jogosultság és feltételek ellenőrzése",
  "- [ ] **Felhívás 1.1 pontjának áttekintése:** Megerősíteni, hogy a cég megfelel.",
  "- [ ] **Egyéb kritériumok igazolása:** A cég adatainak összevetése a felhívással.",
  "",
  "### B) Projekt tervezése",
  "- [ ] **Foglalkoztatási terv elkészítése:** Az új munkahelyek betöltésének módja.",
  "- [ ] **Költségvetés összeállítása:** A beruházás tételes költségei.",
  "- [ ] **Ütemterv:** A megvalósítás mérföldkövei.",
  "- [ ] **Hatodik lépés:** Nem fér bele az ötbe.",
  "",
  "---",
  "",
  "## 4. Kockázatok",
  "- [ ] **Nem feladat:** a következő szakasz.",
].join("\n");

const GROUPED_NUMBERED = [
  "## 3. Következő lépések",
  "",
  "A lépéseket a **beadási határidőhöz** igazítva javasoljuk.",
  "",
  "### A) Előkészítő szakasz",
  "",
  "1. **Pénzügyi helyzet felmérése**",
  "   - A lezárt üzleti évek beszámolóinak összegyűjtése.",
  "   - A likviditás értékelése.",
  "",
  "2. **Saját erő igazolásának előkészítése**",
  "   - A saját forrás mértékének meghatározása.",
  "",
  "### B) Benyújtás",
  "",
  "Ez a bekezdés egy csoport bevezetője, nem egy lépés leírása.",
  "",
  "3. **Hitelkérelem benyújtása**",
  "   - A bank formanyomtatványának kitöltése.",
].join("\n");

const GROUPED_BOLD = [
  "## 3. Következő lépések (Next Steps)",
  "",
  "### A) Pályázati teendők",
  "",
  "**1. Projektterv véglegesítése**",
  "- A gépsor műszaki paramétereinek meghatározása.",
  "- *Határidő: a beadási határidőig*",
  "",
  "**2. Kritériumok igazolása:** Cégkivonat és létszámadatok.",
  "- A beszámolók összegyűjtése.",
  "",
  "### B) Hitel teendők",
  "",
  "**3. Bankválasztás**",
  "- Ajánlatkérés két banktól.",
].join("\n");

Deno.test("steps grouped under '### A)' sub-headings are all found; the section ends at the next '##' (12-05 bug)", () => {
  assertEquals(extractNextSteps(GROUPED_CHECKBOX).map((t) => t.title), [
    "Felhívás 1.1 pontjának áttekintése",
    "Egyéb kritériumok igazolása",
    "Foglalkoztatási terv elkészítése",
    "Költségvetés összeállítása",
    "Ütemterv",
  ]);
  const [first] = extractNextSteps(GROUPED_CHECKBOX);
  assertEquals(first.description, "Megerősíteni, hogy a cég megfelel.");
  assert(!extractNextSteps(GROUPED_CHECKBOX).some((t) => /\[ \]|Nem feladat/.test(t.title + t.description)));
});

Deno.test("numbered steps across groups keep their own sub-points; a group's intro text joins no step", () => {
  assertEquals(extractNextSteps(GROUPED_NUMBERED), [
    { title: "Pénzügyi helyzet felmérése", description: "A lezárt üzleti évek beszámolóinak összegyűjtése.\nA likviditás értékelése." },
    { title: "Saját erő igazolásának előkészítése", description: "A saját forrás mértékének meghatározása." },
    { title: "Hitelkérelem benyújtása", description: "A bank formanyomtatványának kitöltése." },
  ]);
});

Deno.test("under a markdown section title a '**1. Title**' line is a step and the bullets after it are its description", () => {
  assertEquals(extractNextSteps(GROUPED_BOLD), [
    { title: "Projektterv véglegesítése", description: "A gépsor műszaki paramétereinek meghatározása.\nHatáridő: a beadási határidőig" },
    { title: "Kritériumok igazolása", description: "Cégkivonat és létszámadatok.\nA beszámolók összegyűjtése." },
    { title: "Bankválasztás", description: "Ajánlatkérés két banktól." },
  ]);
});

// Two more shapes from the live re-measure of #320 (2026-12-05, v27): a grant plan with the steps in a table, and a
// loan plan whose steps are numbered "### N. lépés: ..." headings with task-list bullets under them. Made-up wording.
const TABLE_STEPS = [
  "## 3. Következő lépések",
  "",
  "| # | Feladat | Határidő |",
  "|---|---|---|",
  "| 1 | A felhívás **1.1** pontjában szereplő feltételek áttekintése és a jogosultság rögzítése | Azonnal |",
  "| 2 | Költségterv | Beadás előtt |",
  "| 3 | A pályázat benyújtása | **2026. 11. 30.** |",
  "",
  "## 4. Kockázatok",
  "| # | Feladat | Határidő |",
  "|---|---|---|",
  "| 1 | Nem feladat | - |",
].join("\n");

const STEP_HEADINGS = [
  "## 3. Következő lépések",
  "",
  "A lépések a beadási határidőhöz igazodnak.",
  "",
  "### 1. lépés: Projekt- és igényfelmérés",
  "- [ ] Döntés a telephelyről.",
  "- [ ] A hitelösszeg meghatározása.",
  "",
  "### 2. lépés: Pénzügyi dokumentumok",
  "- [ ] Beszámolók összegyűjtése.",
  "",
  "### 3. Fedezet biztosítása",
  "- [ ] Értékbecslés.",
].join("\n");

Deno.test("a table that opens the section: one step per row, the task column is the title, the deadline is described", () => {
  const tasks = extractNextSteps(TABLE_STEPS);
  assertEquals(tasks.map((t) => t.title), [
    "A felhívás 1.1 pontjában szereplő feltételek áttekintése és…",
    "Költségterv",
    "A pályázat benyújtása",
  ]);
  assertEquals(tasks[0].description, "A felhívás 1.1 pontjában szereplő feltételek áttekintése és a jogosultság rögzítése\nHatáridő: Azonnal");
  assertEquals(tasks[2].description, "Határidő: 2026. 11. 30.");
});

Deno.test("in '| Lépés | Feladat |' the task column wins over the step number", () => {
  const md = "## Következő lépések\n| Lépés | Feladat |\n|---|---|\n| 1 | Kapcsolatfelvétel |\n| 2 | Beadás |";
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Kapcsolatfelvétel", "Beadás"]);
});

Deno.test("a summary table after the steps adds no steps", () => {
  const md = "## Következő lépések\n1. Első\n2. Második\n\n| Feladat | Határidő |\n|---|---|\n| Összefoglaló sor | x |";
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Első", "Második"]);
});

Deno.test("numbered '### N. lépés: Title' headings are the steps; the task-list bullets under them are the description", () => {
  assertEquals(extractNextSteps(STEP_HEADINGS), [
    { title: "Projekt- és igényfelmérés", description: "Döntés a telephelyről.\nA hitelösszeg meghatározása." },
    { title: "Pénzügyi dokumentumok", description: "Beszámolók összegyűjtése." },
    { title: "Fedezet biztosítása", description: "Értékbecslés." },
  ]);
});

// Ellenőr 10513, measured edge cases of #321 (none of them in the three live v27 answers).
Deno.test("a) '| Lépés | Leírás | Határidő |': the title is the text, not the step number", () => {
  const md = "## Következő lépések\n| Lépés | Leírás | Határidő |\n|---|---|---|\n| 1 | Kapcsolatfelvétel a kiíróval | Azonnal |\n| 2 | Beadás | Jan. 15. |";
  assertEquals(extractNextSteps(md).map((t) => [t.title, t.description]), [
    ["Kapcsolatfelvétel a kiíróval", "Határidő: Azonnal"],
    ["Beadás", "Határidő: Jan. 15."],
  ]);
  const noTaskHeader = "## Következő lépések\n| Lépés | Mi | Határidő |\n|---|---|---|\n| 1. | Kapcsolatfelvétel | Azonnal |";
  assertEquals(extractNextSteps(noTaskHeader).map((t) => t.title), ["Kapcsolatfelvétel"], "a number-only step column falls back to the text");
});

Deno.test("b) a delimiter row with one or two hyphens is not a step", () => {
  for (const d of ["|:--|:--|", "|--|--|", "|-|-|"]) {
    const md = `## Következő lépések\n| Feladat | Határidő |\n${d}\n| Beadás | Jan. 15. |`;
    assertEquals(extractNextSteps(md).map((t) => t.title), ["Beadás"], d);
  }
});

Deno.test("c) two groups with a table each: the steps of both tables", () => {
  const md = [
    "## Következő lépések", "### A) Pályázat", "| Feladat | Határidő |", "|---|---|", "| A1 | x |", "| A2 | x |",
    "", "### B) Hitel", "| Feladat | Határidő |", "|---|---|", "| B1 | y |", "| B2 | y |",
  ].join("\n");
  assertEquals(extractNextSteps(md).map((t) => t.title), ["A1", "A2", "B1", "B2"]);
});

Deno.test("c) a summary table that opens the section adds no steps when heading steps follow", () => {
  const md = [
    "## Következő lépések", "| Feladat | Határidő |", "|---|---|", "| Összefoglaló sor | x |", "",
    "### 1. lépés: Jogosultság", "- [ ] Ellenőrzés.", "### 2. lépés: Beadás", "- [ ] Feltöltés.",
  ].join("\n");
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Jogosultság", "Beadás"]);
});

Deno.test("c) a step table followed by note bullets: the table rows are the steps", () => {
  const md = [
    "## Következő lépések", "| # | Feladat | Határidő |", "|---|---|---|", "| 1 | Jogosultság | Azonnal |", "| 2 | Beadás | Jan. 15. |",
    "", "**Megjegyzés:**", "- A saját erőt előre igazolni kell.",
  ].join("\n");
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Jogosultság", "Beadás"]);
  const listFirst = "## Következő lépések\n- Jogosultság\n- Beadás\n\n| Feladat | Határidő |\n|---|---|\n| Összegzés | x |";
  assertEquals(extractNextSteps(listFirst).map((t) => t.title), ["Jogosultság", "Beadás"], "a summary table after the list adds none");
});

Deno.test("d) a note or summary heading is not a step and its bullets add none", () => {
  const md = [
    "## Következő lépések", "### 1. lépés: Jogosultság", "- Ellenőrzés.", "### 2. Megjegyzések", "- Ez nem lépés.",
    "### 3. Beadás", "- Feltöltés.", "### Összefoglaló ütemezés", "- Ez sem.", "| Feladat | Határidő |", "|---|---|", "| Ez sem | x |",
  ].join("\n");
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Jogosultság", "Beadás"]);
});

Deno.test("d) a year heading is a group label: the bullets under it are the steps", () => {
  const md = "## Következő lépések\n### 2026. december\n- Jogosultság ellenőrzése\n- Ajánlatkérés\n### 2027. január\n- Beadás";
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Jogosultság ellenőrzése", "Ajánlatkérés", "Beadás"]);
});

// Ellenőr 10534: the note rule matched on the prefix, so step headings starting with "Fontos", "Forrás...", "Ütemezés",
// "Kockázatok", "Tippek" gave 0 tasks. A note heading is the whole note word and names no action.
Deno.test("d2) step headings that start like a note are steps; real note headings still are not", () => {
  const steps = [
    "## Következő lépések",
    "### 1. Fontos dokumentumok beszerzése",
    "- cégkivonat",
    "### 2. Forrásigény felmérése",
    "- költségterv",
    "### 3. Ütemezés egyeztetése a bankkal",
    "- időpont",
  ].join("\n");
  assertEquals(extractNextSteps(steps).map((t) => [t.title, t.description]), [
    ["Fontos dokumentumok beszerzése", "cégkivonat"],
    ["Forrásigény felmérése", "költségterv"],
    ["Ütemezés egyeztetése a bankkal", "időpont"],
  ]);
  const groups = "## Következő lépések\n### Kockázatok felmérése\n- a\n### Tippek begyűjtése\n- b";
  assertEquals(extractNextSteps(groups).map((t) => t.title), ["a", "b"]);
  for (const note of ["### 2. Megjegyzések", "### Összefoglaló ütemezés", "### C. Ütemezés a beadási határidőhöz", "### Fontos tudnivalók", "### Kockázatok"]) {
    const md = `## Következő lépések\n### 1. lépés: Jogosultság\n- ellenőrzés\n${note}\n- nem lépés\n| Mi | Mikor |\n|---|---|\n| x | y |`;
    assertEquals(extractNextSteps(md).map((t) => [t.title, t.description]), [["Jogosultság", "ellenőrzés"]], note);
  }
});

// Péter's phone test 12-05 15:08 (Marveen 10532): "### N. fázis – ..." headings over "- [ ] **Step** text" bullets
// gave the three phase headings as tasks ("fázis – Azonnali teendők") and dropped the steps.
const PHASES = [
  "## 3. Következő lépések (Next Steps)",
  "",
  "### 1. fázis – Azonnali teendők",
  "",
  "- [ ] **Lezárt üzleti év adatainak összegyűjtése** és a jogosultság dokumentálása.",
  "- [ ] **Tanácsadó kiválasztása**, aki segíti a folyamatok feltérképezését.",
  "",
  "### 2. fázis – Projektkidolgozás a beadási határidő előtt",
  "",
  "- [ ] **Részletes projektleírás elkészítése**: célok, mérföldkövek.",
  "",
  "### 3. fázis – Benyújtás",
  "",
  "- [ ] **Kérelem benyújtása a beadási határidőig: 2027. 05. 04.**",
].join("\n");

Deno.test("phase headings ('### 1. fázis – ...') are groups: the bullets under them are the steps", () => {
  assertEquals(extractNextSteps(PHASES).map((t) => [t.title, t.description]), [
    ["Lezárt üzleti év adatainak összegyűjtése", "Lezárt üzleti év adatainak összegyűjtése és a jogosultság dokumentálása."],
    ["Tanácsadó kiválasztása", "Tanácsadó kiválasztása, aki segíti a folyamatok feltérképezését."],
    ["Részletes projektleírás elkészítése", "Célok, mérföldkövek."],
    ["Kérelem benyújtása a beadási határidőig: 2027. 05. 04.", ""],
  ]);
  for (const h of ["### 2. szakasz: Előkészítés", "### 1. hét", "### Phase 2 – Build", "### Fázis 3"]) {
    const md = `## Következő lépések\n${h}\n- Első lépés\n- Második lépés`;
    assertEquals(extractNextSteps(md).map((t) => t.title), ["Első lépés", "Második lépés"], h);
  }
  // a numbered step heading is still a step
  assertEquals(extractNextSteps("## Következő lépések\n### 1. lépés: Jogosultság\n- [ ] Ellenőrzés").map((t) => t.title), ["Jogosultság"]);
});

Deno.test("e) a table without the outer pipes is read like one with them", () => {
  const md = "## Következő lépések\nFeladat | Határidő\n---|---\nKapcsolatfelvétel | Azonnal\nBeadás | Jan. 15.\n\n## 4. Kockázatok\n- Nem feladat";
  assertEquals(extractNextSteps(md).map((t) => [t.title, t.description]), [
    ["Kapcsolatfelvétel", "Határidő: Azonnal"],
    ["Beadás", "Határidő: Jan. 15."],
  ]);
});

// Ellenőr 10509: the "## 4." and "**4." endings were covered only past MAX_TASKS, where the cut hid a leak.
Deno.test("fewer than five steps: the next '##' section still ends the list", () => {
  const md = "## 3. Következő lépések\n- Első\n- Második\n- Harmadik\n\n## 4. Kockázatok\n- Nem feladat";
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Első", "Második", "Harmadik"]);
});

Deno.test("a bold pseudo-heading section ends at the next '**4. ...**' line", () => {
  const md = "**3. Következő lépések**\n- a\n- b\n**4. Összegzés**\n- Nem feladat";
  assertEquals(extractNextSteps(md).map((t) => t.title), ["a", "b"]);
});

Deno.test("no 'Következő lépések' section: no tasks (the caller falls back to 'Akcióterv áttekintése')", () => {
  assertEquals(extractNextSteps("## 1. Célok\n* **Cél:** valami\n* másik cél"), []);
});

Deno.test("the code fence around the whole answer is removed", () => {
  assertEquals(stripMarkdownFence("```markdown\n# Cím\nszöveg\n```"), "# Cím\nszöveg");
  assertEquals(stripMarkdownFence("# Cím\nszöveg"), "# Cím\nszöveg");
});

Deno.test("long titles are cut at a word boundary, not mid-word", () => {
  const t = cutAtWord("Kapcsolatfelvétel a kutatóközpont illetékes munkatársaival a pályázatban megjelölt elérhetőségeken", 60);
  assert(t.length <= 61, t);
  assert(t.endsWith("…"));
  assertEquals(t, "Kapcsolatfelvétel a kutatóközpont illetékes munkatársaival…");
  assertEquals(cleanInline("**Cím:** `kód` és __kiemelés__"), "Cím: kód és kiemelés");
});

// A numbered period word is a group label whatever follows it, as on master (Ellenőr 10619: a step named after a period
// cannot be told from a phase); a longer word is not a period; a phase heading with no bullets under it is not lost.
Deno.test("a period word makes a group, 'Hétfői' does not; a phase without bullets is the step itself", () => {
  for (const h of ["2. Hónap végi zárás előkészítése", "2. Hét napon belül: dokumentumok", "2. Szakasz-átadás előkészítése", "2. Ütem egyeztetése a szállítóval"]) {
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n- b`).map((t) => t.title), ["b"], h);
  }
  assertEquals(extractNextSteps("## Következő lépések\n### 2. Hétfői egyeztetés\n- b").map((t) => [t.title, t.description]), [["Hétfői egyeztetés", "b"]]);
  // master's ASCII word boundary, on both sides (Ellenőr 10649): a digit after the word is no period, an accented
  // letter is
  assertEquals(extractNextSteps("## Következő lépések\n### 1. hét2\n- b").map((t) => t.title), ["hét2"]);
  for (const h of ["1. fázisú terv", "1. hónapé"]) {
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n- b`).map((t) => t.title), ["b"], h);
  }
  for (const h of ["1. fázis – Azonnali teendők", "2. szakasz: Előkészítés", "1. hét", "Phase 2: Setup", "Phase 2 – Build", "Fázis 3", "1. negyedév", "2. Stage - Pilot", "3. hónap."]) {
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n- Első lépés`).map((t) => t.title), ["Első lépés"], h);
  }
  // only running text under the phases: each phase heading is a step, "N. fázis" kept
  const prose = "## Következő lépések\n### 1. fázis – Előkészítés\nA dokumentumok összegyűjtése.\n### 2. fázis – Benyújtás\nA kérelem beadása.";
  assertEquals(extractNextSteps(prose).map((t) => [t.title, t.description]), [
    ["1. fázis – Előkészítés", "A dokumentumok összegyűjtése."],
    ["2. fázis – Benyújtás", "A kérelem beadása."],
  ]);
  // a phase with bullets next to one without: the bullets, and the bare phase in its place
  const mixed = "## Következő lépések\n### 1. fázis – Előkészítés\n- a\n- b\n### 2. fázis – Benyújtás\nA kérelem beadása.";
  assertEquals(extractNextSteps(mixed).map((t) => t.title), ["a", "b", "2. fázis – Benyújtás"]);
});

// Ellenőr 10543, point 9 (mutants no test caught): the whole-word note rule, and the singular "Tipp".
Deno.test("note words only as whole words: 'Forrásigény és megtérülés' is a step; 'Tipp' is a note", () => {
  assertEquals(extractNextSteps("## Következő lépések\n### 2. Forrásigény és megtérülés\n- számítás").map((t) => t.title), ["Forrásigény és megtérülés"]);
  const md = "## Következő lépések\n### 1. lépés: Jogosultság\n- ellenőrzés\n### Tipp\n- nem lépés";
  assertEquals(extractNextSteps(md).map((t) => t.title), ["Jogosultság"]);
});

// Péter's plan 12-05 15:28 (Marveen 10562): "**Vállalkozási kategória megerősítése** a hivatalos besorolás alapján."
// gave the description "a hivatalos besorolás alapján.", a fragment cut mid-sentence; after a colon it started lower-case.
Deno.test("a bold title that goes on as a sentence gives the whole sentence; after a colon the text is capitalised", () => {
  const md = [
    "## 3. Következő lépések",
    "### A) Jogosultság ellenőrzése",
    "1. **Vállalkozási kategória megerősítése** a hivatalos besorolás alapján.",
    "2. **Beruházási és költségterv összeállítása:** a megoldások beszerzési költségei.",
    "3. **Fedezet előkészítése**: a fedezeti eszközök azonosítása.",
    "4. **Saját erő igazolása** (bankszámlakivonattal).",
    "5. **Üzleti terv** Ezt a bank kéri.",
  ].join("\n");
  assertEquals(extractNextSteps(md).map((t) => [t.title, t.description]), [
    ["Vállalkozási kategória megerősítése", "Vállalkozási kategória megerősítése a hivatalos besorolás alapján."],
    ["Beruházási és költségterv összeállítása", "A megoldások beszerzési költségei."],
    ["Fedezet előkészítése", "A fedezeti eszközök azonosítása."],
    ["Saját erő igazolása", "(bankszámlakivonattal)."],
    ["Üzleti terv", "Ezt a bank kéri."],
  ]);
  const numbered = "## Következő lépések\n**1. Jogosultság ellenőrzése:** a felhívás alapján\n- részletek\n**2. Pályázat összeállítása** a határidőig";
  assertEquals(extractNextSteps(numbered).map((t) => t.description), [
    "A felhívás alapján\nrészletek",
    "Pályázat összeállítása a határidőig",
  ]);
});

// Ellenőr 10558 E1: a period word followed by "(", ",", an unspaced dash or a capitalised word is still a group label.
Deno.test("E1: '### 1. fázis (azonnal)', ', azonnal', '–Azonnali', ' Azonnali teendők' are groups", () => {
  for (const h of ["1. fázis (azonnal)", "1. fázis, azonnal", "1. fázis–Azonnali", "1. fázis Azonnali teendők", "1. fázis-Azonnali", "2. hét (december)"]) {
    const md = `## Következő lépések\n### ${h}\n- a\n- b\n### 2. fázis (később)\n- c`;
    assertEquals(extractNextSteps(md).map((t) => t.title), ["a", "b", "c"], h);
  }
});

// Ellenőr 10558 E2: a prose phase, then a phase whose steps are a table: the table rows are steps, after the phase.
Deno.test("E2: a table that opens a phase holds its steps; a table after a phase's bullets is still a summary", () => {
  const md = [
    "## Következő lépések",
    "### 1. fázis – Előkészítés",
    "Csak szöveg az első fázisról.",
    "### 2. fázis – Beadás",
    "| Feladat | Határidő |",
    "|---|---|",
    "| Táblás A | jan. 10. |",
    "| Táblás B | jan. 20. |",
  ].join("\n");
  assertEquals(extractNextSteps(md).map((t) => t.title), ["1. fázis – Előkészítés", "Táblás A", "Táblás B"]);
  const summary = "## Következő lépések\n### 1. fázis – Indulás\n- Első\n- Második\n\n| Feladat | Határidő |\n|---|---|\n| Összefoglaló sor | x |";
  assertEquals(extractNextSteps(summary).map((t) => t.title), ["Első", "Második"]);
});

// Ellenőr 10574 U1 and U3/U4.
Deno.test("U1: no leading comma before a capital or a number; U3/U4: only a plain lower-case word is capitalised", () => {
  const md = [
    "## Következő lépések",
    "1. **Pénzügyi vezető**, Kovács Anna készíti elő",
    "2. **Ügyvezető**, 2026. december 31-ig aláírja",
    "3. **Online felület:** https://palyazat.example.hu/urlap",
    "4. **Mail:** info@ceg.hu",
  ].join("\n");
  const more = "## Következő lépések\n1. **Beadás:** www.palyazat.hu\n2. **Bejelentés:** eKAER rendszerben\n3. **Keret:** kb. 5 millió\n4. **Eszköz:** iPhone a terepre\n5. **Határidő:** december 31.";
  assertEquals(extractNextSteps(md).map((t) => t.description), [
    "Kovács Anna készíti elő",
    "2026. december 31-ig aláírja",
    "https://palyazat.example.hu/urlap",
    "info@ceg.hu",
  ]);
  assertEquals(extractNextSteps(more).map((t) => t.description), ["www.palyazat.hu", "eKAER rendszerben", "kb. 5 millió", "iPhone a terepre", "December 31."]);
});

// Ellenőr 10591 (repro331_lowercase_phase.ts): a lower-case period word followed by a lower-case word was a group on
// master and became a single step; with a table under it the rows were lost.
Deno.test("a period word in any case, followed by anything, is a group, with bullets or a table under it", () => {
  const table = "| # | Feladat | Határidő |\n|---|---|---|\n| 1 | Első | h1 |\n| 2 | Második | h2 |";
  for (const h of ["1. fázis azonnali teendők", "1. fázis előkészítés", "1. hét első teendői", "2. hónap alapozás", "1. fázis 1-2. hét"]) {
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n- a1\n- a2`).map((t) => t.title), ["a1", "a2"], h);
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n${table}`).map((t) => t.title), ["Első", "Második"], `${h} + table`);
  }
  for (const h of ["1. Fázis előkészítés", "2. Phase setup"]) {
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n- a1\n- a2`).map((t) => t.title), ["a1", "a2"], h);
  }
  // a capitalised non-phase period word is read by what follows it (E1)
  for (const h of ["2. Hét (december)", "1. Hónap: alapozás", "1. Szakasz – Indulás", "1. Szakasz–Indulás", "1. Hónap, eleje", "1. Hónap Indulás", "3. Negyedév", "1. Ütem - Indulás"]) {
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n- a1\n- a2`).map((t) => t.title), ["a1", "a2"], h);
  }
  // Ellenőr 10619: a capitalised period word with a lower-case word after it was a group on master; the rows of a table
  // under it were lost when it became a step
  for (const h of ["1. Hónap alapozás", "2. Hét eleje", "1. Szakasz előkészítése", "1. Ütem első fele", "3. Negyedév vége", "1. Hét teendői", "2. Month end close", "1. Week preparation", "2. Hónap végi zárás"]) {
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n- a1\n- a2`).map((t) => t.title), ["a1", "a2"], h);
    assertEquals(extractNextSteps(`## Következő lépések\n### ${h}\n${table}`).map((t) => t.title), ["Első", "Második"], `${h} + table`);
  }
});

Deno.test('clean: the rest of a title stays with its sub-points, a step with nothing left goes with them', () => {
  const clean = (s: string) => s.split(/(?<=\.)\s+/).filter((x) => !x.includes('ROSSZ')).join(' ');
  const steps = (...lines: string[]) => extractNextSteps(`## Következő lépések\n${lines.join('\n')}`, clean);
  const long = 'Gyűjtsd össze a mellékleteket a könyvelőddel, és kérd el a mérleget is';
  assertEquals(steps('- Ez ROSSZ. Ezeket csatold a pályázathoz: mérleg, nyilatkozat.', '  - Ez is ROSSZ. Kérj igazolást.', '- Ez ROSSZ', '  - elveszik', '- Ez ROSSZ. Igen.', '- Rövid', `- ${long}, ROSSZ`), [
    { title: 'Ezeket csatold a pályázathoz: mérleg, nyilatkozat.', description: 'Kérj igazolást.' },
    { title: 'Rövid', description: '' },
    { title: 'Gyűjtsd össze a mellékleteket a könyvelőddel, és kérd el a…', description: '' },
  ]);
});

Deno.test('clean: how short a rest can be, the cuts come after it, and the description goes on from the title', () => {
  const clean = (s: string) => s.split(/(?<=\.)\s+/).filter((x) => !x.includes('ROSSZ')).join(' ');
  const steps = (line: string, sub: string, c: (s: string, before?: string) => string = clean) => extractNextSteps(`## Következő lépések\n- ${line}\n  - ${sub}`, c);
  assertEquals(steps('Ez ROSSZ. Kérd el ma.', 'a').map((t) => t.title), [], '11 characters');
  assertEquals(steps('Ez ROSSZ. Kérd el már.', 'a').map((t) => t.title), ['Kérd el már.'], '12 characters');
  const long = 'Gyűjtsd össze a mellékleteket a könyvelőddel, és kérd el a mérleget is.';
  const fill = 'Kérj igazolást. '.repeat(31);
  assertEquals(steps(`Ez ROSSZ. ${long}`, `${fill}Ez itt nagyon ROSSZ.`), [{ title: 'Gyűjtsd össze a mellékleteket a könyvelőddel, és kérd el a…', description: fill.trim() }]);
  const seen: unknown[] = [];
  steps(long, 'Kérj igazolást.', (s, before) => (seen.push([s, before]), s));
  assertEquals(seen.at(-1), ['Kérj igazolást.', long], 'the whole title, not the cut one');
});

Deno.test("only a step about going through the conditions or the call repeats the check", async () => {
  const { joinCheckSteps } = await import("./tasks.ts");
  const first = { title: "Nézd át a jogosultsági feltételeket", description: "A" };
  const titles = (t: string) => joinCheckSteps(first, [{ title: t, description: "B" }]).steps.length;
  for (const t of ["Jogosultság ellenőrzése", "Nézd át a felhívást", "Olvasd el a teljes kiírást", "Pályázati feltételek áttekintése", "A pályázati útmutató áttanulmányozása",
    "Ellenőrizd a hitelprogram jogosultsági feltételeit", "Nézd át a befektetési program feltételeit", "Ellenőrizd a befektetésre való jogosultságot",
    "Ismerd meg a kockázati tőke program feltételeit", "Ellenőrizd, hogy megfelelsz-e a feltételeknek", "Ellenőrizd a céged jogosultságát", "Olvasd el a pályázati dokumentációt",
  ]) {
    assertEquals(titles(t), 0, t);
  }
  for (const t of [
    "Gyűjtsd össze a feltételekhez kért igazolásokat", "Nézd át a támogatási szerződés feltételeit", "Ellenőrizd a bank hitelfeltételeit",
    "Nézd meg, megváltozhat-e a kizáró ok", "Ellenőrizd a költségvetést", "Keress más felhívást", "A befektetési feltételek tisztázása",
    // more than the check, or another subject: the step stays whole (Ellenőr 11856)
    "Nézd át a felhívást, és gyűjtsd össze a mellékleteket", "Ellenőrizd a feltételeket és kérj árajánlatot a szállítótól", "Olvasd el a kiírást, majd regisztrálj az EPTK felületen",
    "Ellenőrizd, hogy a telephely megfelel-e a műszaki feltételeknek", "Tisztázd a szállítóval a fizetési feltételeket", "Ellenőrizd a hitel feltételeit", "Ellenőrizd a jogosultsági dokumentációt",
    "Nézd át a felhívást és a feltételeket…", "Pályázati feltételek", "Nézd át a felhívás 3. feltételét", "Nézd át a Magvető Alap feltételeit",
  ]) assertEquals(titles(t), 1, t);
  const named = [{ title: "Nézd át a Magvető Alap feltételeit", description: "B" }];
  assertEquals(joinCheckSteps(first, named, [null, "", "Magvető Alap"]).steps, [], "the programme's own title is no other subject");
  assertEquals(joinCheckSteps(first, [{ title: "Jogosultság ellenőrzése", description: "" }]),
    { first: { ...first, description: "A\nJogosultság ellenőrzése" }, joined: "Jogosultság ellenőrzése", steps: [] });
  // The reviewer's sentences (Ellenőr 11856), both directions.
  for (const t of [
    "Ellenőrizd a jogosultsági feltételeket", "Nézd át a pályázati felhívást", "Tanulmányozd a kiírást", "Olvasd el figyelmesen a felhívást",
    "A felhívás áttekintése", "Tisztázd a részvételi feltételeket", "Olvasd át a Hitelprogram felhívását",
  ]) {
    const r = joinCheckSteps(first, [{ title: t, description: "B" }]);
    assertEquals([r.steps.length, r.first?.description], [0, `A\n${t}\nB`], t);
  }
  for (const t of [
    "Nézd át a felhívást, és gyűjtsd össze a kötelező mellékleteket", "Kérj árajánlatot a feltételek egyeztetésével", "Nézd át a bank szerződéses feltételeit",
    "Egyeztesd a fedezet feltételeit", "Gyűjtsd össze a kötelező mellékleteket", "Ellenőrizd a pénzügyi beszámolókat",
    "Készítsd elő a műszaki feltételeket biztosító telephelyet",
  ]) assertEquals(titles(t), 1, t);
  const alone = [{ title: "Jogosultság ellenőrzése", description: "B" }];
  assertEquals(joinCheckSteps(null, alone), { first: null, joined: "", steps: alone });
});
