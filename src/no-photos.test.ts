import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RASTER = /\.(jpe?g|png|webp|avif|gif|heic)$/i;

/** Raster files under `dir`, as repo-relative paths with forward slashes. */
function rasterFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .map((name) => `${dir}/${name.replaceAll("\\", "/")}`)
    .filter((path) => RASTER.test(path));
}

describe("DESIGN.md: no photographs", () => {
  // If this fails: a picture other than the forest textures is being shipped.
  it("ships no raster image besides the textures", () => {
    const unexpected = [...rasterFiles("public"), ...rasterFiles("src")].filter(
      (path) => !path.startsWith("public/textures/") && path !== "src/pdf/bark-strip.jpg",
    );

    expect(unexpected).toEqual([]);
  });
});
