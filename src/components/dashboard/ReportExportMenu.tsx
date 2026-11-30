import { ReactNode } from "react";
import { Eye, Download } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type ReportExportMode = "download" | "view";

/**
 * Menu dell'export del report con due azioni:
 *  - "See report"      -> apre il report (HTML, look reference) in una scheda.
 *  - "Download as PDF" -> scarica il PDF (immagini A4 nitide, lato client).
 *
 * La scheda di "See report" viene aperta SUL CLICK (gesto utente) e passata al
 * callback: aprirla dopo gli await del fetch dati la farebbe bloccare dal popup.
 */
export function ReportExportMenu({
  onExport,
  disabled,
  align = "end",
  children,
}: {
  onExport: (mode: ReportExportMode, viewWindow?: Window | null) => void;
  disabled?: boolean;
  align?: "start" | "center" | "end";
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="min-w-[11rem]">
        <DropdownMenuItem
          onClick={() => {
            const w = typeof window !== "undefined" ? window.open("", "_blank") : null;
            onExport("view", w);
          }}
        >
          <Eye className="w-4 h-4 mr-2" />
          See report
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onExport("download")}>
          <Download className="w-4 h-4 mr-2" />
          Download as PDF
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
