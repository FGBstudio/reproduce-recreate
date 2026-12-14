/**
 * Hooks for fetching real-time project and site data with React Query
 * Falls back to mock data when Supabase is not configured
 */

import { useMemo } from 'react';
import {
  useSites,
  useBrands,
  useHoldings,
  useDevices,
  useLatestTelemetry,
  ApiSite,
  ApiBrand,
  ApiHolding,
} from '@/lib/api';
import { isSupabaseConfigured } from '@/lib/supabase';
import { siteDisplayName } from '@/lib/siteDisplayName';
import {
  Project,
  Brand,
  Holding,
  ProjectData,
  MonitoringType,
  projects as mockProjects,
  brands as mockBrands,
  holdings as mockHoldings,
} from '@/lib/data';

// =============================================================================
// Transformation Helpers
// =============================================================================

/**
 * Convert API holding to frontend Holding type
 */
function transformHolding(apiHolding: ApiHolding): Holding {
  return {
    id: apiHolding.id,
    name: apiHolding.name,
    logo: apiHolding.logo_url || 'https://via.placeholder.com/128?text=' + encodeURIComponent(apiHolding.name.substring(0, 2)),
  };
}

/**
 * Convert API brand to frontend Brand type
 */
function transformBrand(apiBrand: ApiBrand): Brand {
  return {
    id: apiBrand.id,
    name: apiBrand.name,
    holdingId: apiBrand.holding_id,
    logo: apiBrand.logo_url || 'https://via.placeholder.com/128?text=' + encodeURIComponent(apiBrand.name.substring(0, 2)),
  };
}

/**
 * Convert API site to frontend Project type
 * Sites from DB are given negative IDs to distinguish from mock projects
 */
/**
 * Map DB monitoring_types values to frontend MonitoringType
 * DB stores: "energy_monitor", "air_quality", "water_monitor"
 * Frontend uses: "energy", "air", "water"
 */
function mapDbMonitoringTypeToFrontend(dbType: string): MonitoringType | null {
  const mapping: Record<string, MonitoringType> = {
    'energy_monitor': 'energy',
    'air_quality': 'air',
    'water_monitor': 'water',
    // Also support direct frontend values for backward compatibility
    'energy': 'energy',
    'air': 'air',
    'water': 'water',
  };
  return mapping[dbType] || null;
}

/**
 * Convert API site to frontend Project type
 * Sites from DB are given negative IDs to distinguish from mock projects
 */
function transformSite(
  apiSite: ApiSite,
  latestData?: Record<string, number>,
  brandNameById?: Map<string, string>,
): Project {
  // Calculate ProjectData from latest telemetry or use defaults
  const data: ProjectData = {
    // Se il breakdown non arriva dalla telemetria resta null: questi sono
    // siti REALI del DB, mai valori estratti a sorte (prima: 20-60 kW random).
    hvac: latestData?.['energy.hvac_kw'] ?? null,
    light: latestData?.['energy.lighting_kw'] ?? null,
    total: latestData?.['energy.power_kw'] ?? null,
    co2: latestData?.['iaq.co2'] ?? null,
    temp: latestData?.['env.temperature'] ?? null,
    humidity: latestData?.['env.humidity'] ?? null,
    alerts: 0, // Would come from events table
    aq: latestData?.['iaq.co2'] ? calculateAqIndex(latestData['iaq.co2']) : '—',
  };

  // Map monitoring_types from DB to frontend MonitoringType
  // DB values: "energy_monitor", "air_quality", "water_monitor"
  // Frontend values: "energy", "air", "water"
  const monitoring: MonitoringType[] = (apiSite.monitoring_types || [])
    .map(mapDbMonitoringTypeToFrontend)
    .filter((t): t is MonitoringType => t !== null);

  // Map region from DB (or derive from country)
  const region = mapRegion(apiSite.region || apiSite.country);

  // Generate a unique numeric ID from UUID for legacy compatibility (32-bit hex hash to prevent collisions)
  const numericId = parseInt(apiSite.id.replace(/-/g, '').substring(0, 8), 16);

  // Il client e' il brand del sito. Quando la lista dei brand non e' ancora
  // arrivata l'etichetta si compone senza: meglio "HOUSTON Galleria" per un
  // istante che il nome grezzo che poi salta.
  const client = (apiSite.brand_id ? brandNameById?.get(apiSite.brand_id) : undefined) || undefined;
  const city = apiSite.city || undefined;

  return {
    id: -numericId, // Negative ID for real data
    name: apiSite.name,
    displayName: siteDisplayName(apiSite.name, client, city),
    client,
    city,
    region,
    lat: apiSite.lat ?? 0,
    lng: apiSite.lng ?? 0,
    address: [apiSite.city, apiSite.country].filter(Boolean).join(', ') || apiSite.address || '',

    // Se l'immagine manca, è undefined per attivare il pattern del brand
    img: apiSite.image_url || undefined,

    data,
    monitoring: monitoring.length > 0 ? monitoring : ['energy'], // Default to energy if empty
    brandId: apiSite.brand_id,
    siteId: apiSite.id, // Store original site_id for API calls and telemetry
    area_m2: apiSite.area_m2,
    energy_price_kwh: apiSite.energy_price_kwh,
    currency: (apiSite as any).currency || 'EUR',
    timezone: apiSite.timezone || 'UTC',
  };
}

/**
 * Calculate AQ index from CO2 level
 */
function calculateAqIndex(co2?: number): string {
  if (!co2) return 'GOOD';
  if (co2 < 600) return 'EXCELLENT';
  if (co2 < 800) return 'GOOD';
  if (co2 < 1000) return 'MODERATE';
  if (co2 < 1500) return 'POOR';
  return 'CRITICAL';
}

/**
 * Map country/region string to dashboard region code
 */
export function mapRegion(regionOrCountry?: string): string {
  if (!regionOrCountry) return 'EU';

  const lower = regionOrCountry.toLowerCase();

  // Europe
  if (['italy', 'france', 'uk', 'germany', 'spain', 'eu', 'europe'].some(c => lower.includes(c))) {
    return 'EU';
  }
  // Americas
  if (['usa', 'canada', 'mexico', 'brazil', 'america', 'amer'].some(c => lower.includes(c))) {
    return 'AMER';
  }
  // Asia Pacific
  if (['japan', 'china', 'korea', 'australia', 'singapore', 'hong kong', 'asia', 'apac'].some(c => lower.includes(c))) {
    return 'APAC';
  }
  // Middle East & Africa
  if (['uae', 'dubai', 'saudi', 'africa', 'mea', 'middle east'].some(c => lower.includes(c))) {
    return 'MEA';
  }

  return 'EU';
}

// =============================================================================
// Combined Data Hooks
// =============================================================================

/**
 * I dati mock sono la vetrina dimostrativa del brand FGB: vanno mostrati solo a
 * chi ha accesso a quel brand (account demo e staff FGB). Un cliente reale deve
 * vedere esclusivamente i propri dati — mai siti inventati accanto ai suoi.
 *
 * Il perimetro arriva gia' filtrato dalle RLS: se fra le entita' visibili c'e'
 * FGB, l'utente e' autorizzato alla vetrina. Senza Supabase configurato
 * (modalita' demo locale) i mock restano sempre visibili.
 */
const FGB_SHOWCASE_NAMES = ['fgb', 'fgb holding'];

function canSeeMockShowcase(entities?: Array<{ name?: string | null }> | null): boolean {
  if (!isSupabaseConfigured) return true;
  return (entities || []).some(
    e => e?.name && FGB_SHOWCASE_NAMES.includes(e.name.trim().toLowerCase())
  );
}

/**
 * Hook to get all holdings (real + mock) with loading/error states
 */
export function useAllHoldings() {
  const { data: realHoldings, isLoading, error, refetch } = useHoldings();

  return useMemo(() => {
    const transformed = realHoldings?.map(transformHolding) || [];

    // Combine real holdings with mock holdings (avoiding duplicates by name)
    const realNames = new Set(transformed.map(h => h.name.toLowerCase()));
    const combined = canSeeMockShowcase(realHoldings)
      ? [
          ...transformed,
          ...mockHoldings.filter(h => !realNames.has(h.name.toLowerCase())),
        ]
      : transformed;

    return {
      holdings: combined,
      isLoading,
      error: error as Error | null,
      hasRealData: isSupabaseConfigured && transformed.length > 0,
      refetch,
    };
  }, [realHoldings, isLoading, error, refetch]);
}

/**
 * Hook to get all brands (real + mock) with loading/error states
 */
export function useAllBrands() {
  const { data: realBrands, isLoading, error, refetch } = useBrands();
  const { data: realHoldings } = useHoldings();

  return useMemo(() => {
    const transformed = realBrands?.map(transformBrand) || [];

    // Combine real brands with mock brands
    const realNames = new Set(transformed.map(b => b.name.toLowerCase()));

    // Build mock-holding-name -> real-holding-id map so mock brands (kept
    // because they have no real twin) can be re-parented to real holdings.
    const realHoldingIdByName = new Map<string, string>();
    (realHoldings || []).forEach(h => realHoldingIdByName.set(h.name.toLowerCase(), h.id));
    const mockHoldingNameById = new Map<string, string>();
    mockHoldings.forEach(h => mockHoldingNameById.set(h.id, h.name.toLowerCase()));

    const remappedMockBrands = mockBrands
      .filter(b => !realNames.has(b.name.toLowerCase()))
      .map(b => {
        const holdingName = mockHoldingNameById.get(b.holdingId);
        const realHoldingId = holdingName ? realHoldingIdByName.get(holdingName) : undefined;
        return realHoldingId ? { ...b, holdingId: realHoldingId } : b;
      });

    const combined = canSeeMockShowcase(realBrands)
      ? [...transformed, ...remappedMockBrands]
      : transformed;

    return {
      brands: combined,
      isLoading,
      error: error as Error | null,
      hasRealData: isSupabaseConfigured && transformed.length > 0,
      refetch,
    };
  }, [realBrands, realHoldings, isLoading, error, refetch]);
}

/**
 * Hook to get all projects/sites (real + mock) with loading/error states
 */
export function useAllProjects() {
  const { data: realSites, isLoading: sitesLoading, error: sitesError, refetch: refetchSites } = useSites();
  const { data: realBrands } = useBrands();

  // Get latest telemetry for all sites to populate project data
  const siteIds = realSites?.map(s => s.id) || [];
  const { data: latestData, refetch: refetchTelemetry } = useLatestTelemetry(
    siteIds.length > 0 ? { site_id: siteIds } : undefined,
    { enabled: siteIds.length > 0 }
  );

  return useMemo(() => {
    // Il nome del brand serve a comporre l'etichetta del sito: in `sites` c'e'
    // solo brand_id.
    const brandNameById = new Map<string, string>();
    (realBrands || []).forEach(b => brandNameById.set(b.id, b.name));

    // Build a lookup of latest values by device
    const latestByDevice: Record<string, Record<string, number>> = {};
    if (latestData?.data) {
      Object.entries(latestData.data).forEach(([deviceId, metrics]) => {
        latestByDevice[deviceId] = {};
        metrics.forEach(m => {
          latestByDevice[deviceId][m.metric] = m.value;
        });
      });
    }

    const transformed = realSites?.map(site => {
      // Find telemetry for THIS specific site
      const siteMetrics: Record<string, number> = {};
      if (latestData?.data) {
        Object.entries(latestData.data).forEach(([deviceId, metrics]) => {
          // Check if this device belongs to this site
          // Note: In some versions, the API response might already group by site.
          // In lib/api.ts, fetchLatestApi groups by device_id.
          // We need help here to know which device belongs to which site.
          // However, transformSite takes a flat Record<string, number>.

          // Actually, our API fetchLatestApi joins with devices table to get site_id.
          // BUT the response 'data' is still keyed by device_id.

          // FOR NOW: We can sum across devices for the same site if we have that mapping.
          // But since transformSite is for a single "Project", we need the site's aggregate.
        });
      }
      return transformSite(site, undefined, brandNameById);
    }) || [];

    // Combine real sites with mock projects.
    // Remap mock projects' brandId to the real brand id when a brand with the
    // same name exists in DB, so holding/brand filters (which use real IDs)
    // still match demo mockup sites.
    const realBrandIdByName = new Map<string, string>();
    (realBrands || []).forEach(b => realBrandIdByName.set(b.name.toLowerCase(), b.id));
    const mockBrandNameById = new Map<string, string>();
    mockBrands.forEach(b => mockBrandNameById.set(b.id, b.name.toLowerCase()));

    const realNames = new Set(transformed.map(p => p.name.toLowerCase()));
    const remappedMockProjects = mockProjects
      .filter(p => !realNames.has(p.name.toLowerCase()))
      .map(p => {
        const brandName = mockBrandNameById.get(p.brandId);
        const realBrandId = brandName ? realBrandIdByName.get(brandName) : undefined;
        const remapped = realBrandId ? { ...p, brandId: realBrandId } : { ...p };
        // Anche i siti vetrina passano dalla stessa regola, altrimenti in
        // mezzo agli altri si riconoscerebbero dall'etichetta piu' corta. Il
        // loro client e' il brand mock, la citta' la prima parte di `address`.
        const client = realBrandId
          ? (realBrands || []).find(b => b.id === realBrandId)?.name
          : mockBrands.find(b => b.id === p.brandId)?.name;
        const city = (p.address || "").split(",")[0]?.trim() || undefined;
        remapped.client = client || undefined;
        remapped.city = city;
        remapped.displayName = siteDisplayName(p.name, client, city);
        return remapped;
      });
    const combined = canSeeMockShowcase(realBrands)
      ? [...transformed, ...remappedMockProjects]
      : transformed;

    const refetch = () => {
      refetchSites();
      refetchTelemetry();
    };

    return {
      projects: combined,
      isLoading: sitesLoading,
      error: sitesError as Error | null,
      hasRealData: isSupabaseConfigured && transformed.length > 0,
      refetch,
    };
  }, [realSites, realBrands, latestData, sitesLoading, sitesError, refetchSites, refetchTelemetry]);
}

/**
 * Hook to get devices for a specific site
 */
export function useSiteDevices(siteId?: string) {
  const { data, isLoading, error } = useDevices(
    siteId ? { site_id: siteId } : undefined,
    { enabled: !!siteId }
  );

  return {
    devices: data?.data || [],
    total: data?.meta.total || 0,
    isLoading,
    error,
  };
}

/**
 * Hook to get latest telemetry for a specific site
 */
export function useSiteLatestTelemetry(siteId?: string) {
  const { data, isLoading, error, refetch } = useLatestTelemetry(
    siteId ? { site_id: siteId } : undefined,
    { enabled: !!siteId }
  );

  return useMemo(() => {
    // Flatten and aggregate metrics across all devices
    const aggregated: Record<string, { value: number; count: number; unit?: string }> = {};

    if (data?.data) {
      Object.values(data.data).forEach(deviceMetrics => {
        deviceMetrics.forEach(m => {
          if (!aggregated[m.metric]) {
            aggregated[m.metric] = { value: 0, count: 0, unit: m.unit };
          }
          aggregated[m.metric].value += m.value;
          aggregated[m.metric].count += 1;
        });
      });
    }

    // Calculate averages for certain metrics
    const result: Record<string, number> = {};
    Object.entries(aggregated).forEach(([metric, agg]) => {
      // Sum for energy metrics, average for others
      if (metric.startsWith('energy.')) {
        result[metric] = agg.value;
      } else {
        result[metric] = agg.count > 0 ? agg.value / agg.count : 0;
      }
    });

    return {
      metrics: result,
      raw: data?.data || {},
      isLoading,
      error,
      refetch,
    };
  }, [data, isLoading, error, refetch]);
}

// =============================================================================
// Helper to get site ID from Project
// =============================================================================

/**
 * Extract the real site_id from a Project (if it's a real project)
 */
export function getProjectSiteId(project: Project): string | undefined {
  // Use siteId field directly (set for both real DB projects and some mock projects)
  return project.siteId;
}

/**
 * Check if a project is from real data
 */
export function isRealProject(project: Project): boolean {
  return project.id < 0; // Real projects have negative IDs
}
