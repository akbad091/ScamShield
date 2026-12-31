// ============================================================
//  fileImage.js prepares images for the AI, in the browser.
//  A photo of a phone is often 3 to 10 MB. We draw it smaller and save it
//  as JPEG, so it is about 100 to 400 KB and the text is still easy to read.
//  It has three functions:
//    1. fitSize         -> calculate the new size
//    2. shrinkImage     -> make a photo small
//    3. drawPdfPages    -> make images from a scanned PDF
// ============================================================

const MAX_SIDE = 1600;            // the longest side, in pixels
const MAX_IMAGE_LENGTH = 1000000; // characters. The server refuses more than 1,400,000.
const QUALITIES = [0.8, 0.6, 0.4]; // JPEG quality: we try the best one first
export const MAX_SCANNED_PAGES = 2; // each page is one image: about 2000 tokens

// ---------- FUNCTION 1: fitSize ----------
// Job:     make the longest side MAX_SIDE, and keep the shape.
// Takes:   canGrow -> true for a PDF page (we can draw it bigger), false for a photo
// Example: 4000 x 3000 gives 1600 x 1200
export function fitSize(width, height, canGrow = false) {
  const ratio = MAX_SIDE / Math.max(width, height);
  const scale = canGrow ? ratio : Math.min(1, ratio);
  return {
    scale,
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// A canvas is a drawing area. JPEG has no transparent color, so we paint it white first.
function newCanvas({ width, height }) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const context = canvas.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, width, height);
  return { canvas, context };
}

// Returns: the image as a text ("data:image/jpeg;base64,...")
function toJpeg(canvas) {
  let image;
  for (const quality of QUALITIES) {
    image = canvas.toDataURL('image/jpeg', quality);
    if (image.length <= MAX_IMAGE_LENGTH) break;
  }
  return image;
}

// ---------- FUNCTION 2: shrinkImage ----------
// Takes:   file -> the photo
// Returns: a small JPEG
export async function shrinkImage(file) {
  const bitmap = await createImageBitmap(file); // also turns the photo the right way
  try {
    const size = fitSize(bitmap.width, bitmap.height);
    const { canvas, context } = newCanvas(size);
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    return toJpeg(canvas);
  } finally {
    bitmap.close(); // free the memory
  }
}

// ---------- FUNCTION 3: drawPdfPages ----------
// Takes:   pdfjs -> the PDF library, options -> the file and the settings
// Returns: { images, hasMorePages }
export async function drawPdfPages(pdfjs, options) {
  const task = pdfjs.getDocument(options);
  try {
    const pdf = await task.promise;
    const images = [];
    for (let number = 1; number <= Math.min(pdf.numPages, MAX_SCANNED_PAGES); number++) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const size = fitSize(width, height, true);
      const { canvas } = newCanvas(size);
      await page.render({ canvas, viewport: page.getViewport({ scale: size.scale }) }).promise;
      images.push(toJpeg(canvas));
    }
    return { images, hasMorePages: pdf.numPages > MAX_SCANNED_PAGES };
  } finally {
    await task.destroy(); // free the memory
  }
}
