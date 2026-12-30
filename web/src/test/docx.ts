import { downloadZip } from "client-zip";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const run = (text: string, props = "") => `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
const cell = (text: string) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p>${run(text)}</w:p></w:tc>`;
const item = (text: string, list: number) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list}"/></w:numPr></w:pPr>${run(text)}</w:p>`;
/** Word's own bullets: codes in its symbol fonts (Private Use Area), or a letter in Courier New. */
const BULLETS = [["\uf0b7", "Symbol"], ["\uf0a7", "Wingdings"], ["\uf0fc", "Wingdings"], ["\uf04a", "Wingdings"], ["o", "Courier New"]] as const;
const image = (rel: string) =>
  `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="952500" cy="952500"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr/><pic:blipFill><a:blip r:embed="${rel}"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run("Dear Grandma")}</w:p>
<w:p>${run("Some ")}${run("bold words", "<w:b/>")}${run(" and ")}${run("italic words", "<w:i/>")}${run(".")}</w:p>
<w:p><w:hyperlink r:id="rScript">${run("a link")}</w:hyperlink>${run(" and ")}<w:hyperlink r:id="rWeb">${run("another")}</w:hyperlink></w:p>
<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cell("Apples")}${cell("12")}</w:tr></w:tbl>
${BULLETS.map((_, i) => item(`Point ${i + 1}`, i + 1)).join("")}
<w:p>${run("Done ")}${run("\uf0fc", `<w:rFonts w:ascii="Wingdings" w:hAnsi="Wingdings"/>`)}</w:p>
${image("rImage")}${image("rOutside")}<w:altChunk r:id="rPage"/>
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;

const rels = (list: string) => `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list}</Relationships>`;

/** A small .docx: a heading, formatting, a table and an image, plus things a hostile file might try. */
export async function docxFile(): Promise<Uint8Array<ArrayBuffer>> {
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="html" ContentType="text/html"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`,
    "_rels/.rels": rels(`<Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/>`),
    "word/document.xml": DOCUMENT,
    "word/styles.xml": `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style></w:styles>`,
    "word/numbering.xml": `<?xml version="1.0" encoding="UTF-8"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${BULLETS.map(([char, font], i) => `<w:abstractNum w:abstractNumId="${i}"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="${char}"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:hint="default"/></w:rPr></w:lvl></w:abstractNum>`).join("")}${BULLETS.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`).join("")}</w:numbering>`,
    "word/_rels/document.xml.rels": rels(
      `<Relationship Id="rNumbering" Type="${REL}/numbering" Target="numbering.xml"/>` +
        `<Relationship Id="rStyles" Type="${REL}/styles" Target="styles.xml"/>` +
        `<Relationship Id="rImage" Type="${REL}/image" Target="media/dot.png"/>` +
        `<Relationship Id="rOutside" Type="${REL}/image" Target="https://evil.test/track.png" TargetMode="External"/>` +
        `<Relationship Id="rScript" Type="${REL}/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>` +
        `<Relationship Id="rWeb" Type="${REL}/hyperlink" Target="https://evil.test/" TargetMode="External"/>` +
        `<Relationship Id="rPage" Type="${REL}/aFChunk" Target="page.html"/>`,
    ),
    "word/page.html": `<script>parent.parent.__ran = true</script><img src="https://evil.test/chunk.png">`,
    "word/media/dot.png": Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0)),
  };
  const zip = downloadZip(Object.entries(files).map(([name, content]) => ({ name, input: new Response(content) })));
  return new Uint8Array(await zip.arrayBuffer());
}
