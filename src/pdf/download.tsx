/**
 * Browser entry point for PDF export. The renderer and document are loaded
 * lazily so the (large) react-pdf bundle and fonts are only fetched when the
 * user actually exports.
 */
import type { Session } from "../engine/session";

/** A filesystem-safe file name from the starting prompt and creation date. */
function exportFileName(session: Session): string {
  const slug = session.prompt
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  const date = session.createdAt.slice(0, 10);
  return slug.length > 0 ? `ideator-${slug}-${date}.pdf` : `ideator-brainstorm-${date}.pdf`;
}

/**
 * Render `session` to a PDF and download it in the browser.
 * @precondition called in a browser (uses `document` and object URLs).
 * @throws whatever the renderer throws when a font or image cannot load;
 *   the caller should surface it rather than retry silently.
 */
export async function downloadSessionPdf(session: Session): Promise<void> {
  const [{ pdf }, { SessionDocument }] = await Promise.all([import("@react-pdf/renderer"), import("./SessionDocument")]);
  const blob = await pdf(<SessionDocument session={session} />).toBlob();
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = exportFileName(session);
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
