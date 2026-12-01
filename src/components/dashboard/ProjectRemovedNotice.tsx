import { Archive } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import type { Project } from "@/lib/data";
import { stripRemovedMarker } from "@/lib/utils";

/**
 * Schermata mostrata quando si apre un sito marcato come rimosso/dismesso
 * (nome con `(Closed)`/`(Removed)` — vedi isRemovedSiteName). Sostituisce il
 * dashboard: niente fetch dati, solo l'avviso + ritorno alla mappa.
 * Tono NEUTRO (teal del brand), non è un errore → niente rosso/rosa.
 */
export default function ProjectRemovedNotice({
  project,
  onClose,
}: {
  project: Project;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const name = stripRemovedMarker(project.name);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gradient-to-b from-white to-[#E6F0F0] p-6"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl border border-[#D9E5E5]">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[#9fd5d9]/30 text-[#016368]">
          <Archive className="h-8 w-8" />
        </div>
        {name && (
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-gray-400">
            {name}
          </div>
        )}
        <h1 className="mb-2 text-2xl font-semibold text-[#016368]">
          {t("pd.removed_title")}
        </h1>
        <p className="mb-7 leading-relaxed text-gray-600">
          {t("pd.removed_body")}
        </p>
        <Button
          onClick={onClose}
          className="rounded-full bg-[#016368] px-6 text-white hover:bg-[#009193]"
        >
          {t("ovm.back_to_map")}
        </Button>
      </div>
    </div>
  );
}
