import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function isValidUUID(id: string | undefined | null): boolean {
  if (!id) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

/**
 * Convenzione (self-serve): un sito "rimosso/dismesso" si marca aggiungendo
 * `(Closed)` o `(Removed)` al nome dall'admin (riusa la convenzione gia' nel DB,
 * es. "...Towers South (Closed)"). Aprendolo in piattaforma mostra l'avviso
 * "progetto rimosso" al posto del dashboard — vedi ProjectRemovedNotice.
 */
const REMOVED_MARKER = /\(\s*(closed|removed|rimoss[oa])\s*\)/i;

export function isRemovedSiteName(name: string | undefined | null): boolean {
  return !!name && REMOVED_MARKER.test(name);
}

/** Nome senza il marcatore `(Closed)`/`(Removed)`, per mostrarlo pulito. */
export function stripRemovedMarker(name: string | undefined | null): string {
  return (name || "").replace(REMOVED_MARKER, "").replace(/\s{2,}/g, " ").trim();
}
