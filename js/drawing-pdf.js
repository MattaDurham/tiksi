// Translate Tiksi's sheet SVG in paper points and attach callouts to placed drawings.
let libraries;
function loadScript(relative, globalName) {
  if (globalThis[globalName]) return Promise.resolve(globalThis[globalName]);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL(relative, import.meta.url).href;
    script.onload = () => { script.remove(); resolve(globalThis[globalName]); };
    script.onerror = () => { script.remove(); reject(new Error('Could not load the drawing PDF exporter.')); };
    document.head.append(script);
  });
}
async function loadFont(face) {
  const response = await fetch(new URL('../vendor/pdfjs/standard_fonts/LiberationSans-' + face + '.ttf', import.meta.url));
  if (!response.ok) throw new Error('Could not load the drawing font.');
  return response.arrayBuffer();
}

export async function drawingPdf({ title, date, size, pages }) {
  libraries ||= Promise.all([
    loadScript('../vendor/drawing-pdf/pdfkit.js', 'PDFDocument'),
    loadScript('../vendor/drawing-pdf/svg-to-pdfkit.js', 'SVGtoPDF'),
    loadFont('Regular'), loadFont('Bold'),
  ]).catch(error => { libraries = null; throw error; });
  const [PDFDocument, SVGtoPDF, regular, bold] = await libraries;
  const pdf = new PDFDocument({ autoFirstPage: false, size, margin: 0,
    info: { Title: title, Producer: 'Tiksi', CreationDate: new Date(date) } });
  pdf.registerFont('Tiksi Regular', regular);
  pdf.registerFont('Tiksi Bold', bold);
  // SVG coordinates and link rectangles are in paper points, with the origin at top left.
  for await (const page of pages) {
    pdf.addPage();
    for (const v of page.drawings) pdf.addNamedDestination(v.id, 'XYZ', v.x, v.y, null);
    SVGtoPDF(pdf, page.svg, 0, 0, {
      assumePt: true, width: size[0], height: size[1],
      fontCallback: (_, isBold) => isBold ? 'Tiksi Bold' : 'Tiksi Regular',
      warningCallback: message => { throw new Error(page.number + ' · ' + message); },
    });
    for (const link of page.links) {
      if (link.url) pdf.link(link.x, link.y, link.w, link.h, link.url);
      else pdf.goTo(link.x, link.y, link.w, link.h, link.targetId);
    }
  }
  const blob = await new Promise((resolve, reject) => {
    const chunks = [];
    pdf.on('data', chunk => chunks.push(chunk));
    pdf.on('error', reject);
    pdf.on('end', () => resolve(new Blob(chunks, { type: 'application/pdf' })));
    pdf.end();
  });
  return new Uint8Array(await blob.arrayBuffer());
}
