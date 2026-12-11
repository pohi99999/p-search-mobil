import { assert } from "https://deno.land/std@0.168.0/testing/asserts.ts";
import { addressesFormally, PLAN_TEGEZES_RULE, TEGEZES_REMINDER, TEGEZES_RULE } from "./address.ts";
import { answerTask, grantAnswer } from "./eligibility-answer.ts";

Deno.test("the polite form is noticed where a step uses it", () => {
  for (const t of [
    "- Készítse elő a költségvetést",
    "1. **Gyűjtse össze** a beszámolókat",
    "### 2. Vegye fel a kapcsolatot a bankkal",
    "**Árajánlat:** Kérjen legalább két ajánlatot",
    "A határidő január. Nyújtsa be addig.",
    "Az Ön cége 12 fős.",
    "Ezt Önnek kell aláírnia",
    "Az Önre vonatkozó feltételek",
    "- [ ] Gyűjtse össze a mellékleteket",
    "Forduljon a könyvelőjéhez",
    "Pályázzon időben",
    "Küldjön be hiánypótlást",
    "Kérjük, adja meg a TEÁOR kódot",
    "Javasoljuk, hogy készítse el a tervet",
  ]) assert(addressesFormally(t), t);
});

Deno.test("tegezés and other words are left alone", () => {
  for (const t of [
    "- Készítsd elő a költségvetést",
    "Önálló telephely kell hozzá. Önerő: 30%.",
    "A könyvelő készítse el a mérleget",
    "Készítsetek közös tervet",
    "Az önkormányzat igazolása",
    "Írjatok alá mindent",
    "Vegyes finanszírozás",
    "- [ ] Gyűjtsd össze a mellékleteket",
    "Kérjük, add meg a TEÁOR kódot",
    "Javasoljuk, hogy a könyvelő készítse el a mérleget",
    "A bank kérje be a fedezet iratait",
  ]) assert(!addressesFormally(t), t);
  for (const t of [answerTask(grantAnswer({}, null, null))]) assert(!addressesFormally(`${t.title}\n${t.description}`), "our own first task");
  for (const rule of [TEGEZES_RULE, PLAN_TEGEZES_RULE, TEGEZES_REMINDER]) assert(/tegez/i.test(rule));
});
