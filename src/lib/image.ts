/**
 * Image downscaling so photos fit MAX_IMAGE_CHARS before they are stored.
 */
import { MAX_IMAGE_CHARS } from "@/engine/formats";

/**
 * Downscale an image file to a JPEG data URL no longer than `maxChars`.
 * @throws Error when the file cannot be decoded as an image, or when even
 *   the smallest attempted size exceeds `maxChars`.
 */
export async function downscaleImage(file: File, maxChars: number = MAX_IMAGE_CHARS): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    let scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 8; attempt++) {
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not read the image.");
      ctx.drawImage(bitmap, 0, 0, width, height);
      const url = canvas.toDataURL("image/jpeg", 0.75);
      if (url.length <= maxChars) return url;
      scale *= 0.7;
    }
    throw new Error("That photo is too large to shrink enough. Try a smaller one.");
  } finally {
    bitmap.close();
  }
}
