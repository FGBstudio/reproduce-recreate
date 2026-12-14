import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/**
 * Per-user limit on ENERGY data (table `user_energy_scope`).
 *
 * A user with a row there reads energy only for the listed sites, even when
 * their membership covers a whole brand (certifications and air stay open).
 * The database enforces it (RLS on every energy table); this hook only lets
 * the interface say "not included in your access" instead of showing an
 * empty energy dashboard. No row, or any error = no limit in the interface:
 * the database still decides what is returned.
 */
export function useEnergyScope() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["user-energy-scope", user?.id],
    enabled: !!user?.id,
    staleTime: 10 * 60 * 1000,
    retry: 1,
    queryFn: async (): Promise<string[] | null> => {
      // table not in the generated types yet
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: row, error } = await (supabase as any)
        .from("user_energy_scope")
        .select("site_ids")
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return row ? ((row.site_ids as string[] | null) ?? []) : null;
    },
  });
  const siteIds = data ?? null;
  return {
    restricted: siteIds !== null,
    /** false only when the user is limited and this site is not in their list */
    canSeeEnergy: (siteId: string | null | undefined) =>
      siteIds === null || (!!siteId && siteIds.includes(siteId)),
  };
}

/**
 * Whether a site is transmitting energy readings, for a user who may not
 * read the readings themselves. Asks the database only for the time of the
 * last reading (`site_energy_last_seen`), never for a value.
 * null = unknown (loading, error, or not asked).
 */
export function useSiteEnergyLive(siteId: string | null | undefined, enabled: boolean): boolean | null {
  const { data } = useQuery({
    queryKey: ["site-energy-last-seen", siteId],
    enabled: enabled && !!siteId,
    staleTime: 5 * 60 * 1000,
    refetchInterval: 10 * 60 * 1000,
    retry: 1,
    queryFn: async (): Promise<string | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: ts, error } = await (supabase as any).rpc("site_energy_last_seen", { _site_id: siteId });
      if (error) throw error;
      return (ts as string | null) ?? null;
    },
  });
  if (!enabled || data === undefined) return null;
  // Meters loaded in batches arrive some hours late: 12 h, as elsewhere.
  return data !== null && Date.now() - new Date(data).getTime() < 12 * 3600e3;
}
