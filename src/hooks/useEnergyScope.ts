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
