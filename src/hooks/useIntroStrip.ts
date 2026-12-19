/**
 * Dati REALI per la striscia «FGB × cliente» dell'intro (SPEC §3).
 * Ogni card ha una fonte e un fallback esplicito; il perimetro e' quello
 * dell'RLS gia' in produzione (nessuna nuova logica di autorizzazione):
 * un utente Fendi vede Fendi, una membership su un sito vede quel sito.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { classifyCertState, onePerSiteScheme } from '@/hooks/useCertificationsOverview';
import { fetchAllPaged } from '@/lib/api';

const SIX_MONTHS_MS = 183 * 24 * 3600 * 1000;
const NOT_BUILDING = new Set(['Energy', 'Air']);
/** Schemes that award a level; an achieved one with no level on file is "TBD". */
const RATED_SCHEMES = new Set(['LEED', 'WELL', 'BREEAM']);
const ENERGY_CATEGORIES = new Set(['general', 'hvac', 'lighting', 'plugs']);

/** Reads every row. PostgREST caps a response at 1000 rows whatever .limit()
 *  asks for, and drops the rest without an error: the energy card was being
 *  computed on an arbitrary 1000 of 3-4k rows for the larger clients. */
async function readAll<T>(makeQuery: Parameters<typeof fetchAllPaged>[0]): Promise<T[]> {
  const { data, error } = await fetchAllPaged<T>(makeQuery);
  if (error) throw error;
  return data;
}

export interface IntroStripData {
  /** null → card nascosta (0 siti nel perimetro).
   *  energy / air = sites with INSTALLED devices of that domain (online or
   *  not is shown inside the site); pipeline = sites where monitoring is
   *  planned (site label or certification project) but not installed yet. */
  portfolio: {
    /** Sites FGB follows: every site in the perimeter except the canceled ones. */
    sites: number;
    /** Sites with at least one achieved building certification. */
    certified: number;
    energy: number; air: number; pipeline: number;
    /** Sites waiting for energy meters / for air monitors (a site can be in both). */
    pipelineEnergy: number; pipelineAir: number;
  } | null;
  /** null → card nascosta (0 achieved E 0 in progress) */
  certs: {
    achieved: number; platinum: number; gold: number; inProgress: number; potential: number;
    /** Every achieved certification, grouped so that the groups add up to
     *  `achieved`: by level (Gold, Platinum, …), "TBD" for a rated scheme whose
     *  level is not on file yet, and by scheme name for schemes with no level
     *  (LIFE). Most frequent first. */
    breakdown: { label: string; n: number }[];
  } | null;
  latestAward: { certType: string; level: string | null; siteId: string; date: string | null } | null;
  expiry: {
    count: number; // in scadenza < 6 mesi
    first: { siteId: string; date: string } | null;       // prima scadenza nella finestra
    firstBeyond: { siteId: string; date: string } | null; // prima oltre i 6 mesi (fallback)
  };
  /** null → card nascosta (nessun sito energy con dati) */
  energy: { siteId: string; deltaPct: number | null; kwh30: number } | null;
}

export function useIntroStrip() {
  return useQuery<IntroStripData | null>({
    queryKey: ['intro-strip'],
    queryFn: async () => {
      if (!supabase) return null;

      /* ── certificazioni: portafoglio, livelli, award, scadenze ── */
      const certRows = await readAll<CertRow>(() => supabase!
        .from('certifications')
        .select('site_id, cert_type, status, cert_level, issued_date, expiry_date, created_at, has_energy_monitoring, has_iaq_monitoring')
        .order('id'));
      // Monitoring planned by a certification project (pipeline, see below).
      const certPlansEnergy = new Set<string>();
      const certPlansAir = new Set<string>();

      const now = Date.now();
      let achieved = 0, platinum = 0, gold = 0, inProgress = 0, potential = 0;
      const achievedGroups = new Map<string, number>();
      const certifiedSites = new Set<string>();
      let latestAward: IntroStripData['latestAward'] = null;
      let lastTs = 0;
      let expCount = 0;
      let first: IntroStripData['expiry']['first'] = null;
      let firstBeyond: IntroStripData['expiry']['firstBeyond'] = null;

      interface CertRow {
        site_id: string; cert_type: string | null; status: string | null; cert_level: string | null;
        issued_date: string | null; expiry_date: string | null; created_at: string | null;
        has_energy_monitoring: boolean | null; has_iaq_monitoring: boolean | null;
      }
      for (const r of certRows) {
        const state = classifyCertState(r.status);
        if (!state || !r.cert_type) continue; // canceled: out of everything
        if (r.cert_type === 'Energy' || r.has_energy_monitoring) certPlansEnergy.add(r.site_id);
        if (r.cert_type === 'Air' || r.has_iaq_monitoring) certPlansAir.add(r.site_id);
      }

      // Certifications: one per (site, scheme) — a site with two LEED projects
      // has one LEED certification (owner's counting rule, 14/12/2026).
      const perSiteScheme = onePerSiteScheme(certRows, r => ({
        siteId: r.site_id, scheme: r.cert_type, state: classifyCertState(r.status), level: r.cert_level,
      }));
      for (const r of perSiteScheme) {
        const state = classifyCertState(r.status);
        if (!state || !r.cert_type) continue;
        if (NOT_BUILDING.has(r.cert_type)) continue; // il resto conta solo gli schemi edificio

        if (state === 'achieved') {
          achieved++;
          certifiedSites.add(r.site_id);
          const lvl = (r.cert_level || '').toLowerCase();
          if (lvl.includes('platinum')) platinum++;
          else if (lvl.includes('gold')) gold++;
          const group = lvl.includes('platinum') ? 'Platinum'
            : lvl.includes('gold') ? 'Gold'
            : r.cert_level ? r.cert_level.trim()
            : RATED_SCHEMES.has(r.cert_type) ? 'TBD'
            : r.cert_type;
          achievedGroups.set(group, (achievedGroups.get(group) || 0) + 1);
          const ts = new Date(r.issued_date || r.created_at || 0).getTime();
          if (ts > lastTs) {
            lastTs = ts;
            latestAward = { certType: r.cert_type, level: r.cert_level || null, siteId: r.site_id, date: r.issued_date || r.created_at };
          }
          if (r.expiry_date) {
            const exp = new Date(r.expiry_date).getTime();
            if (exp > now && exp - now < SIX_MONTHS_MS) {
              expCount++;
              if (!first || exp < new Date(first.date).getTime()) first = { siteId: r.site_id, date: r.expiry_date };
            } else if (exp > now) {
              if (!firstBeyond || exp < new Date(firstBeyond.date).getTime()) firstBeyond = { siteId: r.site_id, date: r.expiry_date };
            }
          }
        } else if (state === 'potential') potential++;
        // In progress = in corso + quotate + "completato": for the owner
        // "completato" means the fit-out is finished, not that the certificate
        // has been awarded (decision of 19/12/2026).
        else inProgress++;
      }

      /* ── energia: delta 30gg vs 30 precedenti sul sito col consumo maggiore.
            Precedenza al contatore generale, come nel resto dell'app. ── */
      // Devices decide the portfolio counts, so a failed read fails the strip
      // (cards hidden) instead of showing a smaller number.
      const devs = await readAll<{ id: string; site_id: string | null; category: string | null; device_type: string | null }>(
        () => supabase!.from('devices').select('id, site_id, category, device_type').order('id'));

      let energy: IntroStripData['energy'] = null;
      try {
        const since = new Date(now - 60 * 86400000).toISOString().slice(0, 10);
        const daily = await readAll<{ site_id: string | null; device_id: string; ts_day: string; value_sum: number | null }>(
          () => supabase!
            .from('energy_daily')
            .select('site_id, device_id, ts_day, value_sum')
            .eq('metric', 'energy.active_energy')
            .gte('ts_day', since)
            .order('id'));
        const generalBySite = new Map<string, Set<string>>();
        for (const d of devs) {
          if (d.category === 'general' && d.site_id) {
            if (!generalBySite.has(d.site_id)) generalBySite.set(d.site_id, new Set());
            generalBySite.get(d.site_id)!.add(d.id);
          }
        }
        const cut = now - 30 * 86400000;
        const acc = new Map<string, { last: number; prev: number }>();
        for (const r of daily) {
          if (!r.site_id || !Number.isFinite(Number(r.value_sum))) continue;
          const gens = generalBySite.get(r.site_id);
          if (gens && gens.size > 0 && !gens.has(r.device_id)) continue;
          const e = acc.get(r.site_id) || { last: 0, prev: 0 };
          if (new Date(r.ts_day).getTime() >= cut) e.last += Number(r.value_sum);
          else e.prev += Number(r.value_sum);
          acc.set(r.site_id, e);
        }
        let top: { siteId: string; last: number; prev: number } | null = null;
        for (const [siteId, e] of acc) {
          if (e.last > 0 && (!top || e.last > top.last)) top = { siteId, last: e.last, prev: e.prev };
        }
        if (top) {
          energy = {
            siteId: top.siteId,
            deltaPct: top.prev > 0 ? ((top.last - top.prev) / top.prev) * 100 : null,
            kwh30: top.last,
          };
        }
      } catch { energy = null; /* card nascosta, mai un numero inventato */ }

      /* ── portfolio (owner's rules, 13/12/2026). RLS sets the perimeter.
            energy / air = sites with installed devices of that domain — the
              label alone over-counted (632 "air" sites, 431 with a monitor);
            pipeline     = monitoring planned (site label or certification
              project) for a domain that has no device yet. It used to be
              "neither label", which put every certification-only site there. ── */
      // Canceled sites are out of every count (owner, 19/12/2026): they were
      // 13 of Fendi's 144. A site with no project and no device stays in (it
      // can be an energy audit).
      const everySite = await readAll<{ id: string; monitoring_types: string[] | null; status: string | null }>(
        () => supabase!.from('sites').select('id, monitoring_types, status').order('id'));
      const allSites = everySite.filter(s => (s.status || '').toLowerCase() !== 'canceled');
      const installedEnergy = new Set<string>();
      const installedAir = new Set<string>();
      for (const d of devs) {
        if (!d.site_id) continue;
        if ((d.category != null && ENERGY_CATEGORIES.has(d.category)) || d.device_type === 'energy_monitor') installedEnergy.add(d.site_id);
        if (d.device_type === 'air_quality') installedAir.add(d.site_id);
      }
      const hasType = (mt: string[] | null, re: RegExp) => Array.isArray(mt) && mt.some(t => re.test(t));
      const energyN = allSites.filter(s => installedEnergy.has(s.id)).length;
      const airN = allSites.filter(s => installedAir.has(s.id)).length;
      const waitsEnergy = (s: { id: string; monitoring_types: string[] | null }) =>
        (hasType(s.monitoring_types, /energy/i) || certPlansEnergy.has(s.id)) && !installedEnergy.has(s.id);
      const waitsAir = (s: { id: string; monitoring_types: string[] | null }) =>
        (hasType(s.monitoring_types, /air/i) || certPlansAir.has(s.id)) && !installedAir.has(s.id);
      const pipelineN = allSites.filter(s => waitsEnergy(s) || waitsAir(s)).length;
      const pipelineEnergyN = allSites.filter(waitsEnergy).length;
      const pipelineAirN = allSites.filter(waitsAir).length;
      const certifiedN = allSites.filter(s => certifiedSites.has(s.id)).length;

      return {
        portfolio: allSites.length > 0
          ? {
              sites: allSites.length, certified: certifiedN, energy: energyN, air: airN,
              pipeline: pipelineN, pipelineEnergy: pipelineEnergyN, pipelineAir: pipelineAirN,
            }
          : null,
        certs: achieved > 0 || inProgress > 0
          ? {
              achieved, platinum, gold, inProgress, potential,
              breakdown: [...achievedGroups.entries()].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n),
            }
          : null,
        latestAward,
        expiry: { count: expCount, first, firstBeyond },
        energy,
      };
    },
    enabled: isSupabaseConfigured,
    staleTime: 10 * 60 * 1000,
  });
}
