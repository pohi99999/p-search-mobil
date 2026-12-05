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
