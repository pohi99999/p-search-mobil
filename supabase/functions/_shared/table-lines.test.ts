// Marveen 11541: the chat bubble showed a markdown table with raw | signs.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { tablesToLines } from './table-lines.ts';

Deno.test('two columns: the first names the line', () => {
  assertEquals(tablesToLines('| Feltétel | Érték |\n| :--- | ---: |\n| Önerő | 30% |\n| **Határidő:** | **2027. 05. 03.** |'), '- **Önerő:** 30%\n- **Határidő:** **2027. 05. 03.**');
});

Deno.test('more columns: every value with its heading, an empty cell left out', () => {
  assertEquals(
    tablesToLines('Nézd:\n| Feltétel | **A kiírásban** | A cégnél |\n|---|---|---|\n| Létszám | legalább 3 fő | 4 fő |\n| Megye | Vas |  |\n|  | x | y |\nEnnyi.'),
    'Nézd:\n- **Létszám:** A kiírásban: legalább 3 fő; A cégnél: 4 fő\n- **Megye:** A kiírásban: Vas\n- A kiírásban: x; A cégnél: y\nEnnyi.',
  );
});

Deno.test('no heading, one column, an escaped sign, two tables', () => {
  assertEquals(tablesToLines('| Önerő | 30% |'), '- **Önerő:** 30%');
  assertEquals(tablesToLines('| Önerő | 30% | saját |'), '- **Önerő:** 30%; saját');
  assertEquals(tablesToLines('| Mellékletek |\n|---|\n| Beszámoló |\n| |'), '- Beszámoló');
  assertEquals(tablesToLines('| A | B |\n|---|---|\n| x \\| y | z |'), '- **x | y:** z');
  assertEquals(tablesToLines('| A | B |\n|---|---|\n| a | 1 |\n\n| C | D |\n|---|---|\n| c | 2 |'), '- **a:** 1\n\n- **c:** 2');
});

Deno.test('anything else stays as it was', () => {
  for (const t of ['', 'Sima szöveg.\n\n- pont\n- **másik**\n', 'A vagy B | C', '---', '2024-2027 | 3 év\nvége']) assertEquals(tablesToLines(t), t);
});
