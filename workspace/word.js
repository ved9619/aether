import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
export async function word(title, root, refs) {
  const blocks = [new Paragraph({ text: title, heading: HeadingLevel.TITLE })];
  function runs(el, opts = {}) {
    if (el.nodeType === 3)
      return [new TextRun({ ...opts, text: el.textContent })];
    if (el.tagName === "BR") return [new TextRun({ break: 1 })];
    const o = { ...opts };
    if (["STRONG", "B"].includes(el.tagName)) o.bold = true;
    if (["I", "EM"].includes(el.tagName)) o.italics = true;
    return [...el.childNodes].flatMap((c) => runs(c, o));
  }
  for (const el of root.childNodes) {
    if (["UL", "OL"].includes(el.tagName)) {
      for (const li of el.children)
        blocks.push(
          new Paragraph({ children: runs(li), bullet: { level: 0 } }),
        );
    } else
      blocks.push(
        new Paragraph({
          children: runs(el),
          heading: /^H/.test(el.tagName) ? HeadingLevel.HEADING_2 : undefined,
        }),
      );
  }
  if (refs.length)
    blocks.push(
      new Paragraph({ text: "References", heading: HeadingLevel.HEADING_1 }),
      ...refs.map((text) => new Paragraph(text)),
    );
  return Packer.toBlob(new Document({ sections: [{ children: blocks }] }));
}
