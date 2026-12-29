/** The Download PDF button: renders the session export and downloads it. */
"use client";

import { useState } from "react";
import type { Session } from "@/engine/session";
import { apiErrorMessage } from "@/lib/http-client";
import { downloadSessionPdf } from "@/pdf/download";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { glassCornerClass } from "@/components/ui";
import { toast } from "@/components/liquid-glass/glass-toast";

/**
 * Downloads `session` as a PDF, reporting failure as a toast.
 * @postcondition the button is disabled exactly while rendering.
 */
export function PdfButton({ session }: { session: Session }) {
  const [pdfBusy, setPdfBusy] = useState(false);

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      await downloadSessionPdf(session);
      toast.success("PDF downloaded.");
    } catch (err) {
      toast.error(apiErrorMessage(err));
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <GlassButton disabled={pdfBusy} className={glassCornerClass} onClick={() => void downloadPdf()}>
      {pdfBusy ? "Making PDF…" : "Download PDF"}
    </GlassButton>
  );
}
