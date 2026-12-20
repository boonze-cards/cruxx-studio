/**
 * Hosted functions accept request bodies up to 4.5 MB, so larger photos are
 * reduced in the browser before they are sent. Cards are drawn far smaller
 * than this, so nothing visible is lost.
 */
const MAX_BYTES = 4_000_000;
const MAX_SIDES = [2400, 1800, 1200];

function encode(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.92));
}

export async function shrinkPhoto(file: File): Promise<File> {
  if (file.size <= MAX_BYTES) return file;

  // Applies the photo's EXIF rotation, which re-encoding would drop.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) throw new Error("This file could not be read as an image");

  try {
    for (const maxSide of MAX_SIDES) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      // WebP keeps transparency. Browsers that cannot write it return a PNG.
      for (const type of ["image/webp", "image/jpeg"]) {
        const blob = await encode(canvas, type);
        if (blob && blob.type === type && blob.size <= MAX_BYTES) {
          const name = file.name.replace(/\.[^.]*$/, "") || "photo";
          return new File([blob], `${name}.${type.split("/")[1]}`, { type });
        }
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error("This photo is too large. Try one under 4 MB");
}
