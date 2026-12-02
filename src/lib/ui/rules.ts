/** Rules are typed as a numbered list ("1. …", "2. …"); helpers shared by the editor and the display. */
const NUM = /^\s*(\d{1,3})[.)]\s?/;

/** Enter at the end of "3. Pay before 6pm" -> new line "4. ". Enter on an empty item ("4. ") ends the list. */
export function continueList(text: string, caret: number): { text: string; caret: number } | null {
  const start = text.lastIndexOf('\n', caret - 1) + 1, line = text.slice(start, caret), m = NUM.exec(line);
  if (!m) return null;
  if (line.slice(m[0].length).trim() === '') {                  // empty item: remove it, stop numbering
    const t = text.slice(0, start) + text.slice(caret);
    return { text: t, caret: start };
  }
  const ins = `\n${Number(m[1]) + 1}. `;
  return { text: text.slice(0, caret) + ins + text.slice(caret), caret: caret + ins.length };
}

/** Lines for display: numbered items become a list; free text stays as paragraphs. */
export function ruleItems(text: string): { list: boolean; items: string[] } {
  const lines = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  const numbered = lines.filter((l) => NUM.test(l)).length;
  if (lines.length && numbered >= Math.ceil(lines.length / 2)) return { list: true, items: lines.map((l) => l.replace(NUM, '').trim()).filter(Boolean) };
  return { list: false, items: lines };
}
