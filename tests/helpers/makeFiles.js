// ============================================================
//  makeFiles.js makes small PDF and Word files for the tests.
// ============================================================

import { strToU8, zipSync } from 'fflate';

const LINES_PER_PAGE = 45; // PDF.js ignores the text outside the page

// Takes:   lines -> the text, one line for each item. Many lines make many pages.
//          link  -> the hidden address of a button on each page (optional)
// Returns: the bytes of a PDF
export function makePdf(lines, link) {
  const pageCount = Math.max(1, Math.ceil(lines.length / LINES_PER_PAGE));
  const annotation = link
    ? `/Annots [<< /Type /Annot /Subtype /Link /Rect [50 700 200 720] /A << /S /URI /URI (${link}) >> >>]`
    : '';
  // Objects 1 to 3 are the same for all pages. Then each page has two: the page and its text.
  const pages = Array.from({ length: pageCount }, (_, i) => {
    const text = lines
      .slice(i * LINES_PER_PAGE, (i + 1) * LINES_PER_PAGE)
      .map((line) => `(${line.replace(/[\\()]/g, '\\$&')}) Tj T*`)
      .join(' ');
    const stream = `BT /F1 12 Tf 14 TL 50 750 Td ${text} ET`;
    return [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> ${annotation} >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ];
  });
  const pageNumbers = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageNumbers}] /Count ${pageCount} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flat(),
  ];

  // The end of a PDF is a table with the position of each object.
  let pdf = '%PDF-1.4\n';
  const positions = objects.map((object, i) => {
    const position = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(position).padStart(10, '0')} 00000 n \n`;
  });
  const tableStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${positions.join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${tableStart}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}

// A .docx file is a zip with XML files inside.
export function makeDocx(documentXml, relationshipsXml = '') {
  return zipSync({
    'word/document.xml': strToU8(`<w:document><w:body>${documentXml}</w:body></w:document>`),
    'word/_rels/document.xml.rels': strToU8(`<Relationships>${relationshipsXml}</Relationships>`),
  });
}
