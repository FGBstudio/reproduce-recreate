import { useState, useMemo, useRef, ReactNode, useCallback, TouchEvent, useEffect, Fragment, Children } from "react";
import { hapticLight } from "@/lib/native";
import { energyBucket, otherRemainder } from "@/lib/energyCategories";
import { SystemConsumptionTooltip } from "@/components/dashboard/SystemConsumptionTooltip";
import { ENERGY_CATEGORY_COLORS } from "@/lib/energyCategoryColors";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Wind, Thermometer, Droplet, Droplets, Award, Lightbulb, Cloud, Image, FileJson, FileSpreadsheet, Maximize2, X, Building2, Tag, FileText, Loader2, LayoutDashboard, Activity, Gauge, Sparkles, Settings, Zap, Receipt, Info, AlertTriangle, Sun, Moon, Ruler } from "lucide-react";
// MODIFICA 1: Import aggiornati per supportare dati reali
import { Project, getHoldingById } from "@/lib/data"; // Rimossa getBrandById statica
import { useAllBrands } from "@/hooks/useRealTimeData"; // Aggiunto hook dati reali
import { useWrapped } from "@/components/wrapped/WrappedContext";
import { formatChartLabel, resolveTimezone, getPartsInTz } from "@/lib/timezoneUtils";
import { eachHourOfInterval, eachDayOfInterval, eachMonthOfInterval, subDays, startOfDay, startOfYear } from "date-fns";

import {
  LineChart, Line, BarChart, Bar, AreaChart, Area, ReferenceArea, 
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  PieChart, Pie, Cell, ComposedChart,
} from "recharts";
import { ZoomableChart } from "@/components/ui/ZoomableChart";
// html2canvas: import dinamico (usato solo per export screenshot)
import { createPortal } from "react-dom";
import { TimePeriodSelector, TimePeriod } from "./TimePeriodSelector";
import { 
  DateRange, 
  useEnergyData, 
  useDeviceData,
  useWaterData,
  useEnergyWeatherAnalysis,
  getPeriodLabel 
} from "@/hooks/useTimeFilteredData";
import { useRealTimeEnergyData, useProjectTelemetry } from "@/hooks/useRealTimeTelemetry";
// PDF: caricato on-demand solo quando l'utente genera un report (risparmia ~600KB all'avvio)
import { Button } from "@/components/ui/button";
import { ReportExportMenu } from "./ReportExportMenu";
import { ProjectSettingsDialog } from "./ProjectSettingsDialog";
import { ModuleGate } from "@/components/modules/ModuleGate";
import { useProjectModuleConfig } from "@/hooks/useProjectModuleConfig";
import { EnergyDemoContent, AirDemoContent, WaterDemoContent } from "@/components/modules/DemoDashboards";
import { getSupportedMetricsForDevices, isLeedMonitor, type AirMetric } from "@/lib/airMonitorType";
import { OverviewSection } from "./OverviewSection";
import MobileModuleDashboard from "./mobile-dash/MobileModuleDashboard";
import CertificationsMobile from "./mobile-dash/CertificationsMobile";
import { DataSourceBadge } from "./DataSourceBadge";
import { useEnergyScope } from "@/hooks/useEnergyScope";
import { AirDeviceSelector } from "@/components/dashboard/AirDeviceSelector";
import { useDevices, useLatestTelemetry, useTimeseries, useEnergyTimeseries, useEnergyLatest, useWeatherTimeseries, parseTimestamp, sumPointsAsKwh, type ApiTimeseriesPoint } from "@/lib/api";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import { co2Level, computeAirIndex, airBand, comfortStatus, SHOW_COMFORT_WARNINGS } from "@/lib/airQuality";
import { SITE_MATERIAL_SKIN } from "@/lib/siteTheme";
import SitePatternBackground from "./SitePatternBackground";
import { useSiteArea } from "@/hooks/useSiteArea";
import { usePeerEnergyDensity, useSiteEuiTarget } from "@/hooks/usePeerEnergyDensity";
import { areaBasisLabel } from "@/lib/areaBasis";
import { useWellCertification } from "@/hooks/useCertifications";
import { useLeedCertification } from "@/hooks/useLeedCertification";
import { useSiteThresholds } from "@/hooks/useSiteThresholds";
import {
  horizonForPeriod,
  buildReportSeries,
  reportEnumerationEnd,
  granularityNote as buildGranularityNote,
  type ReportTables,
  type ReportTablePayload,
  type ReportAlarmRow,
  type ReportLang,
} from "@/lib/report/granularity";
import { useProjectCertifications } from "@/hooks/useProjectCertifications";
import { LEEDCertificationWidget } from "./LEEDCertificationWidget";
import { BillAnalysisModule } from "./BillAnalysisModule";
import { useEnergyPowerByCategory } from "@/hooks/useEnergyPowerByCategory";
import { useLanguage } from "@/contexts/LanguageContext";
import { useThresholdAlerts } from "@/hooks/useThresholdAlerts";
import { useRealTimeLatestData } from "@/hooks/useRealTimeTelemetry";
import {
  getDemoProfile,
  generateDemoAirTimeseries,
  generateDemoLatestMetrics,
  getDemoAirDevices,
  getDemoAirDeviceId,
} from "@/lib/data/demoSiteMocks";
import { useIsMobile } from "@/hooks/use-mobile";
import { SiteAlertsWidget, filterAlertsByModule } from "./SiteAlertsWidget";
import { SensorHealthWidget } from "./SensorHealthWidget";
import EnergyWeatherCorrelation from "./EnergyWeatherCorrelation";
import { Money } from "@/components/Money";
import { useCurrency } from "@/contexts/CurrencyContext";
import { isSupportedCurrency, getCurrencySymbol } from "@/lib/currency";
import { useSiteCurrency } from "@/hooks/useSiteCurrency";
import { useSiteEnergyPriceHistory } from "@/hooks/useSiteEnergyPriceHistory";
import { BuildingOverview, AirHeatmap } from "./AirCustomComponents";

const seededRandom = (seed: number) => {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

function getDiurnalFactor(date: Date): { occupancy: number; isWeekend: boolean } {
  const day = date.getDay();
  const isWeekend = day === 0 || day === 6;
  const hour = date.getHours() + date.getMinutes() / 60;
  if (isWeekend) return { occupancy: 0.15, isWeekend: true };
  let occupancy = 0.15;
  if (hour >= 7 && hour < 9) occupancy = 0.15 + ((hour - 7) / 2) * 0.70;
  else if (hour >= 9 && hour <= 17) occupancy = 0.85 + Math.sin(((hour - 9) / 8) * Math.PI) * 0.15;
  else if (hour > 17 && hour <= 20) occupancy = 0.85 - ((hour - 17) / 3) * 0.65;
  return { occupancy, isWeekend: false };
}
// Funzione helper per generare i gradienti di criticità IAQ (Termometri CSS)
const getIAQGradient = (type: string) => {
  switch (type) {
    case 'temperature':
      return "linear-gradient(to top, #3b82f6 0%, #3b82f6 32%, #10b981 32%, #10b981 64%, #ef4444 64%, #ef4444 100%)";
    case 'humidity':
      return "linear-gradient(to top, #eab308 0%, #eab308 30%, #10b981 30%, #10b981 60%, #ef4444 60%, #ef4444 100%)";
    case 'co2':
      return "linear-gradient(to top, #10b981 0%, #10b981 25%, #eab308 25%, #eab308 37.5%, #ef4444 37.5%, #ef4444 100%)";
    case 'tvoc':
      return "linear-gradient(to top, #10b981 0%, #10b981 25%, #eab308 25%, #eab308 50%, #ef4444 50%, #ef4444 100%)";
    case 'pm25':
      return "linear-gradient(to top, #10b981 0%, #10b981 30%, #eab308 30%, #eab308 50%, #ef4444 50%, #ef4444 100%)";
    case 'pm10':
      return "linear-gradient(to top, #10b981 0%, #10b981 25%, #eab308 25%, #eab308 50%, #ef4444 50%, #ef4444 100%)";
    case 'co':
      return "linear-gradient(to top, #10b981 0%, #10b981 20%, #eab308 20%, #eab308 45%, #ef4444 45%, #ef4444 100%)";
    case 'o3':
      return "linear-gradient(to top, #10b981 0%, #10b981 30%, #eab308 30%, #eab308 60%, #ef4444 60%, #ef4444 100%)";
    default:
      return "#e2e8f0";
  }
};

// Dashboard types
type DashboardType = "overview" | "energy" | "air" | "water" | "certification" | "bills";

// Chart axis styling
const axisStyle = {
  fontSize: 11,
  fontFamily: "'Futura', sans-serif",
  fill: '#94a3b8',
  fontWeight: 400
};

const gridStyle = {
  strokeDasharray: "3 6",
  stroke: "#f1f5f9",
  strokeOpacity: 0.8
};

// Custom tooltip style — Apple-inspired frosted glass
const tooltipStyle = {
  contentStyle: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
    border: '1px solid rgba(0,0,0,0.06)',
    borderRadius: '16px',
    boxShadow: '0 8px 32px rgba(0,0,0,0.08), 0 2px 8px rgba(0,0,0,0.04)',
    padding: '14px 18px',
    fontFamily: "'Futura', sans-serif"
  },
  itemStyle: { color: '#1e293b', fontWeight: 500, fontSize: 13 },
  labelStyle: { color: '#94a3b8', fontWeight: 600, marginBottom: 6, fontSize: 11, textTransform: 'uppercase' as const, letterSpacing: '0.05em' }
};

// Apple-style card class for air module
const airCardClass = "bg-white/[0.97] backdrop-blur-xl rounded-[20px] p-6 shadow-[0_2px_15px_-3px_rgba(0,0,0,0.07),0_10px_20px_-2px_rgba(0,0,0,0.04)] border border-black/[0.04] transition-shadow hover:shadow-[0_4px_25px_-5px_rgba(0,0,0,0.1),0_10px_30px_-5px_rgba(0,0,0,0.06)]";
const airKpiCardClass = "bg-gradient-to-br from-white/95 to-gray-50/90 backdrop-blur-xl rounded-2xl p-4 border border-black/[0.04] shadow-[0_1px_8px_rgba(0,0,0,0.04)]";
const airChartAxisLine = { stroke: '#f1f5f9', strokeWidth: 1 };
const airTickLine = { stroke: 'transparent' };

/**
 * Domain helper: keeps Recharts autoscaling but adds padding, and avoids [0,0]
 * (which can make lines appear “invisible” on small charts).
 */
const autoDomainWithPadding: [(dataMin: number) => number, (dataMax: number) => number] = [
  (dataMin: number) => {
    if (!Number.isFinite(dataMin)) return 0;
    if (dataMin === 0) return 0;
    // Expand downward slightly
    return dataMin < 0 ? dataMin * 1.05 : dataMin * 0.95;
  },
  (dataMax: number) => {
    if (!Number.isFinite(dataMax)) return 1;
    if (dataMax === 0) return 1;
    // Expand upward slightly
    return dataMax < 0 ? dataMax * 0.95 : dataMax * 1.05;
  },
];

// Export utilities
const exportAsImage = async (ref: React.RefObject<HTMLDivElement | null>, filename: string) => {
  if (!ref.current) return;
  try {
    const { default: html2canvas } = await import("html2canvas");
    const canvas = await html2canvas(ref.current, { backgroundColor: '#ffffff', scale: 2, windowWidth: 1200 });
    const link = document.createElement('a');
    link.download = `${filename}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  } catch (error) {
    console.error('Export image failed:', error);
  }
};

const exportAsCSV = (data: Record<string, unknown>[], filename: string) => {
  if (!data.length) return;
  const headers = Object.keys(data[0]);
  const csvContent = [headers.join(','), ...data.map(row => headers.map(h => row[h]).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${filename}.csv`;
  link.click();
};

const exportAsJSON = (data: Record<string, unknown>[], filename: string) => {
  const jsonContent = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonContent], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${filename}.json`;
  link.click();
};

// Fullscreen modal component
const ChartFullscreenModal = ({ 
  isOpen, 
  onClose, 
  title, 
  children 
}: { 
  isOpen: boolean; 
  onClose: () => void; 
  title: string; 
  children: ReactNode 
}) => {
  if (!isOpen) return null;
  
  return createPortal(
    <div 
      className="fixed inset-0 z-[100] bg-black/50 backdrop-blur-md flex items-center justify-center p-4 md:p-8 animate-fade-in"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-[24px] w-full max-w-6xl max-h-[90dvh] overflow-auto shadow-[0_25px_50px_-12px_rgba(0,0,0,0.25)] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 bg-foreground/95 backdrop-blur-xl z-10 flex justify-between items-center px-8 py-5 border-b border-gray-100/80">
          <h2 className="text-lg font-bold text-gray-800 tracking-tight">{title}</h2>
          <button onClick={onClose} className="p-2.5 hover:bg-gray-100 rounded-xl transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
        <div className="p-6 md:p-8" style={{ minHeight: '500px' }}>
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

interface ExportButtonsProps {
  chartRef: React.RefObject<HTMLDivElement | null>;
  data: Record<string, unknown>[];
  filename: string;
  onExpand?: () => void;
}

const ExportButtons = ({ chartRef, data, filename, onExpand }: ExportButtonsProps) => (
  <div className="flex gap-1">
    {onExpand && (
      <button onClick={onExpand} className="p-1.5 bg-gray-50 hover:bg-gray-100 rounded-lg transition-all duration-200" title="Fullscreen">
        <Maximize2 className="w-3.5 h-3.5 text-muted-foreground" />
      </button>
    )}
    <button onClick={() => exportAsImage(chartRef, filename)} className="p-1.5 bg-gray-50 hover:bg-gray-100 rounded-lg transition-all duration-200" title="Export PNG">
      <Image className="w-3.5 h-3.5 text-muted-foreground" />
    </button>
    <button onClick={() => exportAsCSV(data, filename)} className="p-1.5 bg-gray-50 hover:bg-gray-100 rounded-lg transition-all duration-200" title="Export CSV">
      <FileSpreadsheet className="w-3.5 h-3.5 text-muted-foreground" />
    </button>
    <button onClick={() => exportAsJSON(data, filename)} className="p-1.5 bg-gray-50 hover:bg-gray-100 rounded-lg transition-all duration-200" title="Export JSON">
      <FileJson className="w-3.5 h-3.5 text-muted-foreground" />
    </button>
  </div>
);

// Monta solo la slide attiva e le due adiacenti; per le altre lascia un
// placeholder vuoto della stessa larghezza, così il translateX del track non
// cambia. Evita di tenere montati (e animati) tutti i grafici del dashboard
// contemporaneamente — su mobile erano 19 SVG e 16 animazioni anche per slide
// fuori schermo. forceMount: l'export PDF cattura via ref card che possono
// stare su slide lontane, quindi durante la generazione si monta tutto.
const LazySlides = ({ current, forceMount, children }: { current: number; forceMount?: boolean; children: ReactNode }) => (
  <>
    {Children.toArray(children).map((child, i) =>
      forceMount || Math.abs(i - current) <= 1 ? (
        <Fragment key={i}>{child}</Fragment>
      ) : (
        <div key={i} className="w-full flex-shrink-0" aria-hidden="true" />
      )
    )}
  </>
);

interface ProjectDetailProps {
  project: Project | null;
  onClose: () => void;
  initialDashboard?: DashboardType;
}

// Fattore di emissione CO2e unico per tutti i siti: rete elettrica media
// (UK BEIS/DEFRA 2020, 0.233 kgCO2e/kWh). Un solo numero per confrontare i
// siti tra loro; fattori per paese sono un raffinamento futuro. Se cambia,
// aggiornare anche il testo esplicativo qui sotto.
const CO2_EMISSION_FACTOR = 0.233; // kgCO2e/kWh
const CO2_FACTOR_NOTE =
  'Emissions are estimated from metered electricity: kWh × 0.233 kgCO₂e per kWh — a grid-average emission factor (UK BEIS/DEFRA 2020). The same factor is applied to every site so they stay comparable; country-specific factors are a planned refinement.';

const ProjectDetail = ({ project, onClose, initialDashboard }: ProjectDetailProps) => {
  const [currentSlide, setCurrentSlide] = useState(0);
  const [activeDashboard, setActiveDashboard] = useState<DashboardType>(initialDashboard ?? "overview");

  const { convert } = useCurrency();

  // Live economic settings from DB — avoids stale values captured in the selected project prop.
  const { data: siteEconomicSettings } = useQuery({
    queryKey: ['site-economic-settings', project?.siteId],
    enabled: !!project?.siteId && isSupabaseConfigured && !!supabase,
    queryFn: async () => {
      const { data, error } = await supabase!
        .from('sites')
        .select('currency, energy_price_kwh')
        .eq('id', project!.siteId!)
        .maybeSingle();
      if (error) throw error;
      return {
        currency: ((data as any)?.currency ?? null) as string | null,
        energy_price_kwh: ((data as any)?.energy_price_kwh ?? null) as number | null,
      };
    },
  });
  const siteCurrencyFallback = useSiteCurrency(project?.siteId);
  const displayCurrency = isSupportedCurrency(siteEconomicSettings?.currency)
    ? siteEconomicSettings.currency
    : siteCurrencyFallback;
  const liveEnergyPriceEur = Number(siteEconomicSettings?.energy_price_kwh ?? project?.energy_price_kwh ?? 0);

  // Versioned price history — we use the price that was effective at each
  // timestamp so that changing the current price does NOT rewrite past costs.
  const { priceAt: priceAtDate, history: priceHistory } = useSiteEnergyPriceHistory(
    project?.siteId,
    liveEnergyPriceEur,
  );

  // Sync tab when initialDashboard prop changes (e.g. user clicks a different metric sphere on the map)
  useEffect(() => {
    if (initialDashboard) setActiveDashboard(initialDashboard);
  }, [initialDashboard, project?.id]);
  const [fullscreenChart, setFullscreenChart] = useState<string | null>(null);
  const [timePeriod, setTimePeriod] = useState<TimePeriod>("month");
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfProgress, setPdfProgress] = useState<string>("");
  const [energyViewMode, setEnergyViewMode] = useState<'category' | 'device'>('category');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customBgUrl, setCustomBgUrl] = useState<string | undefined>(undefined);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const { language, t } = useLanguage();
  const [expandedCert, setExpandedCert] = useState<string | null>(null);
  const [activeWidget, setActiveWidget] = useState<'active' | 'achieved' | 'progress' | 'audit' | null>(null);
  const { open: openWrapped } = useWrapped();

  // AI Virtual Split states
  const [isSimulationMode, setIsSimulationMode] = useState(false);
  const [siteTypology, setSiteTypology] = useState<string>('office');
  const [siteClimateZone, setSiteClimateZone] = useState<string>('4A');
  const [siteTimezone, setSiteTimezone] = useState<string>(project?.timezone || 'UTC');
  const [siteRegion, setSiteRegion] = useState<string>('EMEA');
  const [benchmarkMatrix, setBenchmarkMatrix] = useState<any[]>([]);

  // Sync siteTimezone when project changes initially
  useEffect(() => {
    setSiteTimezone(project?.timezone || 'UTC');
  }, [project?.id, project?.timezone]);

  // Query sites table for typology, climate zone, timezone, and region when siteId is active
  useEffect(() => {
    if (!project?.siteId || !isSupabaseConfigured || !supabase) {
      setSiteTypology('office');
      setSiteClimateZone('4A');
      setSiteTimezone(project?.timezone || 'UTC');
      setSiteRegion('EMEA');
      return;
    }
    supabase
      .from('sites')
      .select('typology, climate_zone, timezone, region')
      .eq('id', project.siteId)
      .single()
      .then(({ data, error }) => {
        if (!error && data) {
          if (data.typology) setSiteTypology(data.typology.toLowerCase());
          if (data.climate_zone) setSiteClimateZone(data.climate_zone);
          if (data.timezone) setSiteTimezone(data.timezone);
          if (data.region) setSiteRegion(data.region);
        }
      });
  }, [project?.siteId, project?.timezone]);

  // Fetch matching benchmark splits matrix from energy_benchmarks table
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !siteTypology || !siteClimateZone) {
      setBenchmarkMatrix([]);
      return;
    }
    supabase
      .from('energy_benchmarks')
      .select('month_num, day_type, hour_num, hvac_pct, lighting_pct, plugs_pct, other_pct')
      .eq('typology', siteTypology)
      .eq('climate_zone', siteClimateZone)
      .eq('region', siteRegion)
      .then(({ data, error }) => {
        if (!error && data) {
          setBenchmarkMatrix(data);
        }
      });
  }, [siteTypology, siteClimateZone, siteRegion]);

  // Memoized hourly index for O(1) lookups: key = "month|day_type|hour"
  const hourlyBenchmarksMap = useMemo(() => {
    const map = new Map<string, { hvac_pct: number; lighting_pct: number; plugs_pct: number; other_pct: number }>();
    benchmarkMatrix.forEach((row) => {
      const key = `${row.month_num}|${row.day_type}|${row.hour_num}`;
      map.set(key, {
        hvac_pct: Number(row.hvac_pct),
        lighting_pct: Number(row.lighting_pct),
        plugs_pct: Number(row.plugs_pct),
        other_pct: Number(row.other_pct),
      });
    });
    return map;
  }, [benchmarkMatrix]);

  // Memoized daily average index for O(1) lookups: key = "month|day_type"
  const dailyBenchmarksMap = useMemo(() => {
    const map = new Map<string, { hvac_pct: number; lighting_pct: number; plugs_pct: number; other_pct: number }>();
    
    // Group hourly values by month and day_type
    const groups = new Map<string, { hvac: number[]; lighting: number[]; plugs: number[]; other: number[] }>();
    benchmarkMatrix.forEach((row) => {
      const key = `${row.month_num}|${row.day_type}`;
      if (!groups.has(key)) {
        groups.set(key, { hvac: [], lighting: [], plugs: [], other: [] });
      }
      const g = groups.get(key)!;
      g.hvac.push(Number(row.hvac_pct));
      g.lighting.push(Number(row.lighting_pct));
      g.plugs.push(Number(row.plugs_pct));
      g.other.push(Number(row.other_pct));
    });

    // Compute average for each group
    groups.forEach((g, key) => {
      const count = g.hvac.length || 1;
      const hvac_avg = g.hvac.reduce((a, b) => a + b, 0) / count;
      const lighting_avg = g.lighting.reduce((a, b) => a + b, 0) / count;
      const plugs_avg = g.plugs.reduce((a, b) => a + b, 0) / count;
      const other_avg = g.other.reduce((a, b) => a + b, 0) / count;
      map.set(key, {
        hvac_pct: hvac_avg,
        lighting_pct: lighting_avg,
        plugs_pct: plugs_avg,
        other_pct: other_avg,
      });
    });

    return map;
  }, [benchmarkMatrix]);

  // Reset custom bg when project changes
  useEffect(() => {
    setCustomBgUrl(undefined);
  }, [project?.id]);

  // MODIFICA 2: Hook per recuperare i brand reali + mock
  const { brands } = useAllBrands();

  // Overview mobile a schermo intero: niente header/barre/frecce, la vista
  // gestisce da sé navigazione (CTA + chip) e controlli (barra glass in basso)
  const isMobile = useIsMobile();

  // Fetch latest outdoor temperature + humidity from weather_data
  // (l'umidità serve al cielo della facciata Energy, brief §5.4.1)
  const [outdoorTemp, setOutdoorTemp] = useState<number | null>(null);
  const [outdoorHumidity, setOutdoorHumidity] = useState<number | null>(null);
  useEffect(() => {
    if (!project?.siteId || !isSupabaseConfigured || !supabase) return;
    supabase
      .from('weather_data')
      .select('temperature_c, humidity_percent')
      .eq('site_id', project.siteId)
      .order('timestamp', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (data && data.length > 0 && data[0].temperature_c != null) {
          setOutdoorTemp(Math.round(data[0].temperature_c));
        }
        if (data && data.length > 0 && (data[0] as { humidity_percent?: number | null }).humidity_percent != null) {
          setOutdoorHumidity(Math.round((data[0] as { humidity_percent: number }).humidity_percent));
        }
      });
  }, [project?.siteId]);
  // WELL certification data
  const { wellCert, milestones: wellMilestones } = useWellCertification(project?.siteId);
  // LEED certification data
  const { leedCert, milestones: leedMilestones, timeline: leedTimeline } = useLeedCertification(project?.siteId);
  
  // Certifications configured in admin panel for this project
  const projectCertificationsReal = useProjectCertifications(project);
  const demoProfile = useMemo(() => getDemoProfile(project), [project]);

  // Superficie del sito + tipologia (per le "i" sui grafici kWh/m2):
  // dichiara su QUALE area si sta dividendo, impostata in Project Settings.
  const { data: siteAreaInfo } = useSiteArea(project?.siteId);
  const areaBasisNote = useMemo(() => {
    const basis = areaBasisLabel(siteAreaInfo?.basis);
    return basis
      ? `Divided by the site area set in Project Settings — ${basis}`
      : 'Divided by the site area set in Project Settings — area type not specified yet';
  }, [siteAreaInfo?.basis]);
  const projectCertifications = useMemo(() => {
    if (demoProfile?.certifications?.length) {
      const merged = new Set<string>([...projectCertificationsReal, ...demoProfile.certifications]);
      return Array.from(merged) as typeof projectCertificationsReal;
    }
    return projectCertificationsReal;
  }, [projectCertificationsReal, demoProfile]);
  const hasLEED = projectCertifications.includes('LEED') || !!leedCert;
  const hasBREEAM = projectCertifications.includes('BREEAM');
  const hasWELL = projectCertifications.includes('WELL') || !!wellCert;
  const hasCertifications = hasLEED || hasBREEAM || hasWELL;

  // Bill Analysis module enabled check
  const [hasBillAnalysis, setHasBillAnalysis] = useState(false);
  useEffect(() => {
    if (!project?.siteId || !isSupabaseConfigured || !supabase) return;
    supabase
      .from('sites')
      .select('module_bill_analysis_enabled')
      .eq('id', project.siteId)
      .single()
      .then(({ data }) => {
        setHasBillAnalysis(data?.module_bill_analysis_enabled ?? false);
      });
  }, [project?.siteId]);

  // Get module configuration for this project
  const moduleConfig = useProjectModuleConfig(project);

  // Device-type mapping (some DBs contain legacy/specific values like energy_single/energy_three_phase/water)
  const ENERGY_DEVICE_TYPES = useMemo(
    () => ["energy_monitor", "energy_single", "energy_three_phase", "hvac", "lighting"],
    []
  );
  const WATER_DEVICE_TYPES = useMemo(() => ["water_meter", "water"], []);
  
  // Touch/swipe handling
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);
  const touchEndY = useRef<number | null>(null);
  const touchOnChart = useRef(false);
  const minSwipeDistance = 50;
  
  // Dynamic data based on time period - use real-time data if available, otherwise mock
  // Fetch real-time telemetry for this project's site
  const realTimeEnergy = useRealTimeEnergyData(project?.siteId, timePeriod, dateRange, siteTimezone);
  const projectTelemetry = useProjectTelemetry(project?.siteId, timePeriod, dateRange, siteTimezone);

  // ---------------------------------------------------------------------------
  // Air module: multi-device selection (per ambiente/location)
  // ---------------------------------------------------------------------------
  const { data: airDevicesResp } = useDevices(
    project?.siteId ? { site_id: project.siteId, device_type: "air_quality" } : undefined,
    { enabled: !!project?.siteId }
  );
  const airDevices = useMemo(() => {
    const real = airDevicesResp?.data ?? [];
    if (real.length === 0 && demoProfile) {
      return getDemoAirDevices(demoProfile);
    }
    return real;
  }, [airDevicesResp, demoProfile]);
  const airDeviceIds = useMemo(() => airDevices.map((d) => d.id), [airDevices]);

  // Soglie del sito: alimentano i flag di allarme delle tabelle report e la
  // sezione Allarmi (generate dal sistema, non dall'AI). Assente → default del hook.
  const { thresholds: siteThresholds } = useSiteThresholds(project?.siteId);

  const [selectedAirDeviceIds, setSelectedAirDeviceIds] = useState<string[]>([]);
  const [activeAirHeatmapMetric, setActiveAirHeatmapMetric] = useState<string>("iaq.co2");

  // Default: all air devices selected (and reset when project changes)
  useEffect(() => {
    setSelectedAirDeviceIds(airDeviceIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.siteId, airDeviceIds.join(",")]);

  const selectedAirDevices = useMemo(
    () => airDevices.filter((d) => selectedAirDeviceIds.includes(d.id)),
    [airDevices, selectedAirDeviceIds]
  );

  const airDeviceLabelById = useMemo(() => {
    const map = new Map<string, string>();
    airDevices.forEach((d) => {
      map.set(d.id, d.location || d.name || d.device_id || d.id);
    });
    return map;
  }, [airDevices]);

  // FGB brand palette for air quality charts
  const FGB_PALETTE = useMemo(() => [
    "#009193", // teal primary
    "#006367", // teal dark
    "#911140", // burgundy
    "#e63f26", // orange-red
    "#a0d5d6", // teal light
    "#f8cbcc", // pink light
  ], []);

  const airColorById = useMemo(() => {
    const map = new Map<string, string>();
    airDeviceIds.forEach((id, idx) => map.set(id, FGB_PALETTE[idx % FGB_PALETTE.length]));
    return map;
  }, [airDeviceIds, FGB_PALETTE]);

  /**
   * Get time range parameters with FORCED bucket selection
   * Bucket is determined ONLY by the time range duration:
   *   - ≤24 hours: 15m granularity
   *   - >24h AND ≤30 days: 1h granularity
   *   - >30 days: 1d granularity
   */
  const getTimeRangeParams = useCallback((tp: TimePeriod, dr?: DateRange) => {
    const now = new Date();
    let start: Date;
    let end: Date = now;

    switch (tp) {
      case "today":
        // Today: from midnight to now (≤24h → 15m bucket)
        start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case "week":
        // Last 7 days (>24h, ≤30d → 1h bucket)
        start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
        break;
      case "month":
        // Last 30 days (>24h, ≤30d → 1h bucket)
        start = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
        break;
      case "mtd":
        // Month-to-date: dal 1° del mese ad oggi
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case "year":
        // Ultimi 12 mesi rolling (dal 1° del mese, 11 mesi fa)
        start = new Date(now.getFullYear(), now.getMonth() - 11, 1);
        break;
      case "ytd":
        // Year-to-date: dal 1° gennaio ad oggi
        start = new Date(now.getFullYear(), 0, 1);
        break;
      case "custom":
        if (!dr) {
          start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        } else {
          start = dr.from;
          end = dr.to;
        }
        break;
      default:
        start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    }

    // Calculate FORCED bucket based on duration (matching backend logic)
    const durationMs = end.getTime() - start.getTime();
    const durationHours = durationMs / (1000 * 60 * 60);
    
    let bucket: '15m' | '1h' | '1d';
    if (durationHours <= 24) {
      bucket = '15m';
    } else if (durationHours <= 24 * 31) {
      bucket = '1h';
    } else {
      bucket = '1d';
    }

    return { start, end, bucket };
  }, []);

  // IMPORTANT: stabilizza start/end/bucket.
  // Prima airEnd era ricalcolato ad ogni render (end = new Date()) => queryKey sempre diversa => refetch infinito.
  const timeRange = useMemo(
    () => getTimeRangeParams(timePeriod, dateRange),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getTimeRangeParams, timePeriod, dateRange?.from?.getTime(), dateRange?.to?.getTime()]
  );

  const { start: airStart, end: airEnd, bucket: airBucket } = timeRange;

  // Devices (all) for Energy timeseries
  const { data: siteDevicesResp } = useDevices(
    project?.siteId ? { site_id: project.siteId } : undefined,
    { enabled: !!project?.siteId }
  );
  const siteDevices = siteDevicesResp?.data ?? [];
  const siteDeviceIds = useMemo(() => siteDevices.map((d) => d.id), [siteDevices]);

  // Gating rule selector: check if site has ONLY general category meters
  const hasOnlyGeneralMeters = useMemo(() => {
    if (!siteDevices || siteDevices.length === 0) return false;
    const subMeterCategories = ['hvac', 'lighting', 'plugs', 'plug'];
    return !siteDevices.some((d) => {
      const cat = d.category ? d.category.toLowerCase() : '';
      return subMeterCategories.includes(cat);
    });
  }, [siteDevices]);

  // Safety guard: disable simulation mode if real sub-meters exist
  useEffect(() => {
    if (!hasOnlyGeneralMeters) {
      setIsSimulationMode(false);
    }
  }, [hasOnlyGeneralMeters]);

  // Creiamo una mappa per lookup istantaneo: ID -> { categoria, nome_circuito }
  const deviceMap = useMemo(() => {
    const map = new Map<string, { category: string; label: string }>();
    siteDevices.forEach((d) => {
      map.set(d.id, {
        // Normalizziamo la categoria (es. 'General' -> 'general')
        category: d.category ? d.category.toLowerCase() : 'other',
        // Se c'è un circuit_name usiamo quello, altrimenti il nome del device
        label: d.circuit_name || d.name || d.device_id,
      });
    });
    return map;
  }, [siteDevices]);

  // If modules are marked disabled in DB but devices exist, infer enablement from device types.
  // This fixes cases where DB auto-enable triggers didn't fire or legacy device_type values are used.
  const inferredHasEnergy = useMemo(
    () => siteDevices.some((d) => ENERGY_DEVICE_TYPES.includes(d.device_type)),
    [siteDevices, ENERGY_DEVICE_TYPES]
  );
  const inferredHasAir = useMemo(
    () => siteDevices.some((d) => d.device_type === "air_quality"),
    [siteDevices]
  );
  const inferredHasWater = useMemo(
    () => siteDevices.some((d) => WATER_DEVICE_TYPES.includes(d.device_type)),
    [siteDevices, WATER_DEVICE_TYPES]
  );

  // Per-user energy limit: on a site outside the user's energy list the
  // module is locked with an explicit notice, and never offers a demo.
  const energyScope = useEnergyScope();
  const energyBlockedForUser = !demoProfile && !energyScope.canSeeEnergy(project?.siteId);
  // "Not in your access" only where the site HAS energy monitoring. A site
  // with no meters stays what it is (not monitored / certified): marking
  // all of them as limited turned 103 Fendi sites without meters into
  // "Offline - energy not in your access".
  const siteHasEnergy = moduleConfig.energy.enabled || inferredHasEnergy;
  const resolvedModuleConfig = useMemo(
    () => ({
      energy: energyBlockedForUser && !siteHasEnergy
        ? { ...moduleConfig.energy, enabled: false, showDemo: false }
        : energyBlockedForUser
        ? {
            ...moduleConfig.energy,
            enabled: false,
            showDemo: false,
            accessLimited: true,
            lockCopy: {
              ...moduleConfig.energy.lockCopy,
              title: 'Energy is not included in your access',
              description: 'Your account can see energy data only for selected sites. Certifications and air quality are available for this site. Contact FGB to change your access.',
              ctaLabel: 'Contact FGB',
            },
          }
        : { ...moduleConfig.energy, enabled: moduleConfig.energy.enabled || inferredHasEnergy },
      air: { ...moduleConfig.air, enabled: moduleConfig.air.enabled || inferredHasAir },
      water: { ...moduleConfig.water, enabled: moduleConfig.water.enabled || inferredHasWater },
      certification: { enabled: true, ...(moduleConfig?.certification || {}) },
    }),
    [moduleConfig, inferredHasEnergy, inferredHasAir, inferredHasWater, energyBlockedForUser, siteHasEnergy]
  );
  const airMetrics = useMemo(
    () => [
      "iaq.co2",
      // DB stores VOC as 'iaq.voc' (canonical 'iaq.tvoc' maps to 'voc')
      "iaq.voc",
      "env.temperature",
      "env.humidity",
      "iaq.pm25",
      "iaq.pm10",
      "iaq.co",
      "iaq.o3",
    ],
    []
  );

  const airTimeseriesQuery = useTimeseries(
    {
      device_ids: selectedAirDeviceIds,
      metrics: airMetrics,
      start: airStart.toISOString(),
      end: airEnd.toISOString(),
      bucket: airBucket,
    },
    {
      enabled: isSupabaseConfigured && selectedAirDeviceIds.length > 0 && !demoProfile,
    }
  );
  const airTimeseriesRespReal = airTimeseriesQuery.data;
  const airTimeseriesResp = useMemo(() => {
    if (demoProfile) {
      // Always synthesise for demo sites — independent of selected devices.
      return generateDemoAirTimeseries(
        demoProfile,
        airStart.toISOString(),
        airEnd.toISOString(),
      );
    }
    return airTimeseriesRespReal;
  }, [demoProfile, airStart, airEnd, airTimeseriesRespReal]);

  // Energy timeseries (single query for all Energy charts)
  const energyMetrics = useMemo(
    () => [
      'energy.power_kw',
      'energy.hvac_kw',
      'energy.lighting_kw',
      'energy.plugs_kw',
      'energy.active_energy', // USE FOR EVERYTHING ELSE
      // optional
      'energy.co2_kg',
      'env.temperature',
    ],
    []
  );

  // Use dedicated energy tables for better performance
  const energyTimeseriesQuery = useEnergyTimeseries(
    {
      site_id: project?.siteId,
      device_ids: siteDeviceIds.length > 0 ? siteDeviceIds : undefined,
      metrics: energyMetrics,
      start: timeRange.start.toISOString(),
      end: timeRange.end.toISOString(),
      bucket: timeRange.bucket,
    },
    {
      enabled: isSupabaseConfigured && (!!project?.siteId || siteDeviceIds.length > 0),
    }
  );
  const energyTimeseriesResp = energyTimeseriesQuery.data;

  // Weather timeseries query to retrieve actual temperature and humidity
  const weatherTimeseriesQuery = useWeatherTimeseries(
    {
      site_id: project?.siteId || '',
      start: timeRange.start.toISOString(),
      end: timeRange.end.toISOString(),
    },
    {
      enabled: isSupabaseConfigured && !!project?.siteId && isSimulationMode && hasOnlyGeneralMeters,
    }
  );
  const weatherTimeseriesData = weatherTimeseriesQuery.data?.data;

  // Helper to find closest weather telemetry point in time (handling timezone offsets and sample mismatches)
  const findClosestWeather = useCallback((targetDate: Date) => {
    if (!weatherTimeseriesData || weatherTimeseriesData.length === 0) {
      return { temp: null, humidity: null };
    }

    const targetTime = targetDate.getTime();
    let closestPoint: { temp: number | null; humidity: number | null; time: number } | null = null;
    let minDiff = Infinity;

    // Group weather points by timestamp to avoid separate lookups
    const weatherPoints = new Map<string, { temp: number | null; humidity: number | null; time: number }>();
    weatherTimeseriesData.forEach((point) => {
      if (!point.ts_bucket) return;
      const ts = point.ts_bucket;
      const timeVal = new Date(ts).getTime();
      const existing = weatherPoints.get(ts) || { temp: null, humidity: null, time: timeVal };
      
      if (point.metric === 'weather.temperature') {
        existing.temp = point.value ?? point.value_avg ?? null;
      } else if (point.metric === 'weather.humidity') {
        existing.humidity = point.value ?? point.value_avg ?? null;
      }
      weatherPoints.set(ts, existing);
    });

    // Find the one with the smallest absolute time difference
    for (const wp of weatherPoints.values()) {
      const diff = Math.abs(wp.time - targetTime);
      if (diff < minDiff) {
        minDiff = diff;
        closestPoint = wp;
      }
    }

    // Only accept weather readings within a 2-hour window of the target date
    if (closestPoint && minDiff <= 2 * 60 * 60 * 1000) {
      return { temp: closestPoint.temp, humidity: closestPoint.humidity };
    }

    return { temp: null, humidity: null };
  }, [weatherTimeseriesData]);

  // --- PREVIOUS PERIOD: Equivalent PTD (Period-To-Date) comparison ---
  const prevPeriodRange = useMemo(() => {
    const now = timeRange.end; // current "now"

    let prevStart: Date;
    let prevEnd: Date;

    switch (timePeriod) {
      case 'today': {
        // Current: today 00:00 → now | Prev: yesterday 00:00 → yesterday same hour
        const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        prevStart = new Date(todayMidnight.getTime() - 24 * 60 * 60 * 1000);
        prevEnd = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      }
      case 'week': {
        // Current: this Monday 00:00 → now | Prev: last Monday 00:00 → last week same day/hour
        prevStart = new Date(timeRange.start.getTime() - 7 * 24 * 60 * 60 * 1000);
        prevEnd = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      }
      // NB: 'month' is a ROLLING 30 days and 'year' a rolling 12 months
      // (getTimeRangeParams). They used to be compared with "1st of last month
      // → same day" and "1 Jan last year → same day": 30 days against ~14,
      // which showed e.g. +144% on a store whose consumption was flat.
      // 'month' now falls to the default (the 30 days before), 'year' shifts
      // both ends back one year; the calendar comparisons stay on mtd / ytd.
      case 'mtd': {
        // Current: 1st of this month → now | Prev: 1st of last month → last month same day/hour
        const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        // Same day/time last month, clamped to end of prev month
        const prevMonthEnd = new Date(now);
        prevMonthEnd.setMonth(prevMonthEnd.getMonth() - 1);
        // Handle edge: e.g. March 31 → Feb 28/29
        if (prevMonthEnd.getMonth() !== ((now.getMonth() - 1 + 12) % 12)) {
          prevMonthEnd.setDate(0); // last day of the target month
        }
        prevStart = prevMonthStart;
        prevEnd = prevMonthEnd;
        break;
      }
      case 'year': {
        prevStart = new Date(timeRange.start);
        prevStart.setFullYear(prevStart.getFullYear() - 1);
        prevEnd = new Date(now);
        prevEnd.setFullYear(prevEnd.getFullYear() - 1);
        break;
      }
      case 'ytd': {
        // Current: Jan 1 this year → now | Prev: Jan 1 last year → last year same day/hour
        prevStart = new Date(now.getFullYear() - 1, 0, 1);
        const prevYearEnd = new Date(now);
        prevYearEnd.setFullYear(prevYearEnd.getFullYear() - 1);
        prevEnd = prevYearEnd;
        break;
      }
      default: {
        // custom / fallback: mirror duration
        const durationMs = timeRange.end.getTime() - timeRange.start.getTime();
        prevEnd = new Date(timeRange.start.getTime());
        prevStart = new Date(prevEnd.getTime() - durationMs);
        break;
      }
    }

    // Determine bucket based on prev period duration
    const durationHours = (prevEnd.getTime() - prevStart.getTime()) / (1000 * 60 * 60);
    let bucket: '15m' | '1h' | '1d';
    if (durationHours <= 24) bucket = '15m';
    else if (durationHours <= 24 * 31) bucket = '1h';
    else bucket = '1d';

    return { start: prevStart, end: prevEnd, bucket };
  }, [timeRange, timePeriod]);

  const { data: prevEnergyTimeseriesResp } = useEnergyTimeseries(
    {
      site_id: project?.siteId,
      device_ids: siteDeviceIds.length > 0 ? siteDeviceIds : undefined,
      metrics: energyMetrics,
      start: prevPeriodRange.start.toISOString(),
      end: prevPeriodRange.end.toISOString(),
      bucket: prevPeriodRange.bucket,
    },
    {
      enabled: isSupabaseConfigured && (!!project?.siteId || siteDeviceIds.length > 0),
    }
  );

  // Also fetch energy latest from dedicated table
  const { data: energyLatestResp } = useEnergyLatest(
    project?.siteId ? { site_id: project.siteId } : undefined,
    { enabled: isSupabaseConfigured && !!project?.siteId }
  );

  // Shared hook for Power Consumption widget (energy_latest + device categories)
  const energyPowerBreakdown = useEnergyPowerByCategory(project?.siteId);

  // Real-time telemetry for threshold alerts (with demo fallback)
  const pdLiveDataReal = useRealTimeLatestData(project?.siteId);
  const pdLiveData = useMemo(() => {
    if (demoProfile && !pdLiveDataReal.isRealData) {
      return {
        ...pdLiveDataReal,
        metrics: generateDemoLatestMetrics(demoProfile),
        isRealData: true,
        isStale: false,
        lastUpdate: new Date().toISOString(),
      };
    }
    return pdLiveDataReal;
  }, [pdLiveDataReal, demoProfile]);
  const pdStaleMsg = language === 'it' ? 'Sito offline (> 24h)' : 'Site offline (> 24h)';
  const pdAlertStatus = useThresholdAlerts(project?.siteId, pdLiveData.metrics, {
    isStale: energyPowerBreakdown.isStale,
    staleMessage: pdStaleMsg,
    devices: siteDevices as any[],
  });

  const { data: airLatestResp } = useLatestTelemetry(
    selectedAirDeviceIds.length
      ? {
          device_ids: selectedAirDeviceIds,
          metrics: airMetrics,
        }
      : undefined,
    {
      enabled: isSupabaseConfigured && selectedAirDeviceIds.length > 0,
    }
  );

  // ---------------------------------------------------------------------------
  // PERIOD-BASED AVERAGES (Calculated from timeseries data)
  // ---------------------------------------------------------------------------
  
  // Averages for EACH device (Building Overview) - Period Aware
  const devicePeriodAverages = useMemo(() => {
    const out: Record<string, any> = {};
    const points = airTimeseriesResp?.data;
    if (!points || !Array.isArray(points)) return out;

    // device_id -> metric -> { sum, count }
    const agg: Record<string, Record<string, { sum: number; count: number }>> = {};

    points.forEach((p) => {
      const devId = p.device_id;
      if (!agg[devId]) agg[devId] = {};
      if (!agg[devId][p.metric]) agg[devId][p.metric] = { sum: 0, count: 0 };
      
      const val = Number(p.value_avg ?? p.value ?? 0);
      if (Number.isFinite(val)) {
        agg[devId][p.metric].sum += val;
        agg[devId][p.metric].count += 1;
      }
    });

    Object.entries(agg).forEach(([devId, metrics]) => {
      out[devId] = {};
      Object.entries(metrics).forEach(([metric, { sum, count }]) => {
        out[devId][metric] = count > 0 ? sum / count : 0;
      });
    });

    return out;
  }, [airTimeseriesResp]);

  // Combined averages across ALL selected devices (Top KPIs) - Period Aware
  const airPeriodAverages = useMemo(() => {
    const out: Record<string, number> = {};
    const points = airTimeseriesResp?.data;
    if (!points || !Array.isArray(points)) return out;

    // metric -> { sum, count }
    const sum: Record<string, { total: number; count: number }> = {};
    
    points.forEach((p) => {
      const val = Number(p.value_avg ?? p.value ?? 0);
      if (Number.isFinite(val)) {
        if (!sum[p.metric]) sum[p.metric] = { total: 0, count: 0 };
        sum[p.metric].total += val;
        sum[p.metric].count += 1;
      }
    });

    Object.entries(sum).forEach(([metric, { total, count }]) => {
      out[metric] = count ? total / count : 0;
    });

    return out;
  }, [airTimeseriesResp]);

  const isToday = timePeriod === 'today';

  const isAirLatestStale = useMemo(() => {
    if (!isSupabaseConfigured) return false;
    if (!airLatestResp?.data) return true;
    let latestTs: string | undefined;
    Object.values(airLatestResp.data).forEach((deviceMetrics) => {
      deviceMetrics.forEach((m) => {
        if (m.ts && (!latestTs || m.ts > latestTs)) {
          latestTs = m.ts;
        }
      });
    });
    if (!latestTs) return true;
    const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;
    return Date.now() - new Date(latestTs).getTime() > TWO_DAYS_MS;
  }, [airLatestResp, isSupabaseConfigured]);

  const activeAirMetrics = useMemo(() => {
    if (isToday) {
      if (isAirLatestStale) {
        return {};
      }
      const hasPeriodData = Object.keys(airPeriodAverages).length > 0;
      if (hasPeriodData) {
        return airPeriodAverages;
      }
      const latestOut: Record<string, number> = {};
      if (airLatestResp?.data) {
        const sum: Record<string, { total: number; count: number }> = {};
        Object.values(airLatestResp.data).forEach((deviceMetrics) => {
          deviceMetrics.forEach((m) => {
            if (!sum[m.metric]) sum[m.metric] = { total: 0, count: 0 };
            sum[m.metric].total += m.value;
            sum[m.metric].count += 1;
          });
        });
        Object.entries(sum).forEach(([metric, { total, count }]) => {
          latestOut[metric] = count ? total / count : 0;
        });
      }
      return latestOut;
    } else {
      // Historical period: strictly use period averages (no fallback to latest)
      return airPeriodAverages;
    }
  }, [airPeriodAverages, airLatestResp, isToday, isAirLatestStale]);

  const activeDeviceAverages = useMemo(() => {
    if (isToday) {
      if (isAirLatestStale) {
        return {};
      }
      const hasPeriodData = Object.keys(devicePeriodAverages).length > 0;
      if (hasPeriodData) {
        return devicePeriodAverages;
      }
      const out: Record<string, any> = {};
      if (!airLatestResp?.data) return out;
      Object.entries(airLatestResp.data).forEach(([devId, sensors]) => {
        out[devId] = {};
        sensors.forEach(s => {
          out[devId][s.metric] = s.value;
        });
      });
      return out;
    } else {
      // Historical period: strictly use device period averages (no fallback to latest)
      return devicePeriodAverages;
    }
  }, [devicePeriodAverages, airLatestResp, isToday, isAirLatestStale]);

  // -------------------------------------------------------------------------
  // Air monitor family detection (WELL 8-metrics vs LEED 4-metrics)
  // Union of metrics actually reported by the currently selected devices.
  // Used to hide PM2.5/PM10/CO/O3 UI when no selected device supports them.
  // -------------------------------------------------------------------------
  const supportedAirMetrics = useMemo(() => {
    return getSupportedMetricsForDevices(
      selectedAirDevices as any,
      (activeDeviceAverages as any) || {}
    );
  }, [selectedAirDevices, activeDeviceAverages]);

  const supportsMetric = (metric: string) => supportedAirMetrics.has(metric as AirMetric);
  const deviceSupports = (device: any, metric: string) => {
    const key = device?.device_id || device?.id;
    const avg = key ? (activeDeviceAverages as any)?.[key] : undefined;
    if (isLeedMonitor(device, avg)) {
      return !(['iaq.pm25', 'iaq.pm10', 'iaq.co', 'iaq.o3'].includes(metric));
    }
    return true;
  };

  // If the currently selected heatmap metric is no longer supported by any
  // of the selected devices (e.g. all-LEED selection), fall back to CO2.
  useEffect(() => {
    if (!supportedAirMetrics.has(activeAirHeatmapMetric as AirMetric)) {
      setActiveAirHeatmapMetric('iaq.co2');
    }
  }, [supportedAirMetrics, activeAirHeatmapMetric]);

  // ENERGY PERIOD AVERAGES moved below energyConsumptionData to resolve dependency temporal dead zone

  // Heatmap logic for Air Dashboard
  const airHeatmapGrid = useMemo(() => {
    const rawData = airTimeseriesResp?.data || [];
    const tz = resolveTimezone(siteTimezone);
    const bucketMap = new Map<string, { sum: number; count: number }>();
    
    // Filter by active metric
    const filtered = rawData.filter(d => d.metric === activeAirHeatmapMetric);

    // Daily view (month-columns × day-rows) when range > 45 days (year / ytd / long custom)
    const durationDays = (airEnd.getTime() - airStart.getTime()) / (24 * 60 * 60 * 1000);
    const isYearView = durationDays > 45;

    filtered.forEach((d) => {
      const val = Number(d.value_avg ?? d.value ?? 0);
      if (!Number.isFinite(val)) return;
      
      const parsed = parseTimestamp(d.ts_bucket || d.ts);
      if (!parsed || parsed > new Date()) return;
      
      const p = getPartsInTz(parsed, tz);
      let bucketKey: string;
      if (isYearView) {
        // Cell = month(col) × day(row)
        const monthKey = `${p.year}-${String(p.month).padStart(2, '0')}`;
        bucketKey = `${p.day}_${monthKey}`;
      } else {
        const dateKey = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
        bucketKey = `${p.hour}_${dateKey}`;
      }

      // Average across devices for that hour/day cell
      const current = bucketMap.get(bucketKey) || { sum: 0, count: 0 };
      bucketMap.set(bucketKey, { sum: current.sum + val, count: current.count + 1 });
    });

    const valueMap = new Map<string, number>();
    bucketMap.forEach((v, k) => valueMap.set(k, v.sum / v.count));

    // Scale calculation
    const vals = Array.from(valueMap.values()).filter(v => v > 0).sort((a,b) => a-b);
    const min = vals.length ? vals[0] : 0;
    const max = vals.length ? vals[vals.length-1] : 0;

    // Grid axes
    let rows: number[];
    const cols: { key: string; label: string }[] = [];

    if (isYearView) {
      rows = Array.from({ length: 31 }, (_, i) => i + 1); // days 1-31
      const startMonth = new Date(airStart.getFullYear(), airStart.getMonth(), 1);
      const endMonth = new Date(airEnd.getFullYear(), airEnd.getMonth(), 1);
      const cursor = new Date(startMonth);
      while (cursor <= endMonth) {
        const y = cursor.getFullYear();
        const m = cursor.getMonth() + 1;
        const key = `${y}-${String(m).padStart(2, '0')}`;
        const monthLabel = cursor
          .toLocaleDateString('en-US', { month: 'short' })
          .toUpperCase();
        const label =
          startMonth.getFullYear() !== endMonth.getFullYear()
            ? `${monthLabel} ${String(y).slice(-2)}`
            : monthLabel;
        cols.push({ key, label });
        cursor.setMonth(cursor.getMonth() + 1);
      }
    } else {
      rows = Array.from({ length: 24 }, (_, i) => i);
      const dayMs = 24 * 60 * 60 * 1000;
      const cursor = new Date(airStart.getTime());
      while (cursor <= airEnd) {
        const cp = getPartsInTz(cursor, tz);
        const dateKey = `${cp.year}-${String(cp.month).padStart(2, '0')}-${String(cp.day).padStart(2, '0')}`;
        cols.push({
          key: dateKey,
          label: `${String(cp.day).padStart(2, '0')}/${String(cp.month).padStart(2, '0')}`,
        });
        cursor.setTime(cursor.getTime() + dayMs);
      }
    }

    return { rows, cols, valueMap, scale: { min, max }, isYearView };
  }, [airTimeseriesResp, activeAirHeatmapMetric, airStart, airEnd, siteTimezone]);

  // ---------------------------------------------------------------------------
  // Indoor averages from timeseries (time-period aware) for PM2.5, PM10, CO, O3
  // ---------------------------------------------------------------------------
  const airIndoorAvg = useMemo(() => {
    const out: Record<string, number | null> = { 'iaq.pm25': null, 'iaq.pm10': null, 'iaq.co': null, 'iaq.o3': null };
    const points = airTimeseriesResp?.data;
    if (!points || !Array.isArray(points)) return out;

    for (const metric of Object.keys(out)) {
      const vals = points.filter(p => p.metric === metric && p.value_avg != null).map(p => Number(p.value_avg));
      if (vals.length > 0) {
        out[metric] = vals.reduce((a, b) => a + b, 0) / vals.length;
      }
    }
    return out;
  }, [airTimeseriesResp]);

  // ---------------------------------------------------------------------------
  // Outdoor averages from weather_data (time-period aware) for PM2.5, PM10
  // ---------------------------------------------------------------------------
  const [outdoorAirAvg, setOutdoorAirAvg] = useState<{ pm2_5: number | null; pm10: number | null }>({ pm2_5: null, pm10: null });
  useEffect(() => {
    if (!project?.siteId || !isSupabaseConfigured || !supabase) return;
    const startStr = airStart.toISOString();
    const endStr = airEnd.toISOString();
    supabase
      .from('weather_data')
      .select('pm2_5, pm10')
      .eq('site_id', project.siteId)
      .gte('timestamp', startStr)
      .lte('timestamp', endStr)
      .then(({ data }) => {
        if (!data || data.length === 0) {
          setOutdoorAirAvg({ pm2_5: null, pm10: null });
          return;
        }
        let pm25Sum = 0, pm25Count = 0, pm10Sum = 0, pm10Count = 0;
        data.forEach(r => {
          if (r.pm2_5 != null) { pm25Sum += Number(r.pm2_5); pm25Count++; }
          if (r.pm10 != null) { pm10Sum += Number(r.pm10); pm10Count++; }
        });
        setOutdoorAirAvg({
          pm2_5: pm25Count > 0 ? pm25Sum / pm25Count : null,
          pm10: pm10Count > 0 ? pm10Sum / pm10Count : null,
        });
      });
  }, [project?.siteId, airStart.getTime(), airEnd.getTime()]);

  // Helper: quality label & color for PM/gas values
  const getAirQualityLabel = (value: number | null, limits: { good: number; moderate: number }) => {
    if (value == null) return { label: '—', color: 'text-muted-foreground' };
    if (value <= limits.good) return { label: t('pd.quality_excellent'), color: 'text-emerald-500' };
    if (value <= limits.moderate) return { label: t('pd.quality_moderate'), color: 'text-yellow-500' };
    return { label: t('pd.quality_poor'), color: 'text-red-500' };
  };

  const buildSeriesByMetric = useCallback(
    (metric: string, limitValue?: number, keySuffix?: string) => {
      // shape: { time: string, limit?: number, d_<id>[_suffix]: number }
      const keyOf = (id: string) => {
        const base = `d_${id.replace(/-/g, "")}`;
        return keySuffix ? `${base}_${keySuffix}` : base;
      };
      
      // Resolve site timezone for chart labels
      const siteTz = resolveTimezone(siteTimezone);

      /**
       * Label formatting using SITE timezone (not browser locale):
       *   - 15m bucket: "HH:MM" in site tz
       *   - 1h bucket: "dd/MM HH:00" for week/month, "HH:00" for today
       *   - 1d bucket: "dd/MM"
       */
      const labelOf = (ts: Date) => {
        return formatChartLabel(ts, timeRange.bucket, siteTz, timePeriod as any);
      };

      const points = airTimeseriesResp?.data ?? [];
      const filtered = points.filter((p) => p.metric === metric);
      if (filtered.length === 0) return [] as Array<Record<string, unknown>>;

      const map = new Map<string, Record<string, unknown>>();
      filtered.forEach((p) => {
        const t = labelOf(new Date(p.ts_bucket));
        if (!map.has(t)) map.set(t, { time: t });
        map.get(t)![keyOf(p.device_id)] = p.value_avg;
        if (typeof limitValue === "number") map.get(t)!.limit = limitValue;
      });

      return Array.from(map.values());
    },
    [airTimeseriesResp, timePeriod, timeRange.bucket, siteTimezone]
  );
  
  // Always call hooks unconditionally to comply with React rules
  const mockEnergyData = useEnergyData(timePeriod, dateRange);
  const filteredDeviceData = useDeviceData(timePeriod, dateRange);
  const filteredWaterData = useWaterData(timePeriod, dateRange);
  const periodLabel = getPeriodLabel(timePeriod, dateRange, language);
  
  // Use real data if available, otherwise fall back to mock generators
  // SICUREZZA DATI: i mock sono ammessi SOLO quando Supabase non è configurato
  // (ambiente demo/sviluppo). In produzione, se la telemetria non è disponibile,
  // mostriamo serie VUOTE (empty state), MAI dati finti spacciabili per reali.
  const filteredEnergyData = realTimeEnergy.isRealData
    ? realTimeEnergy.data
    : (!isSupabaseConfigured ? mockEnergyData : []);
  
  // Real-time indicator for charts
  const isRealTimeData = realTimeEnergy.isRealData || projectTelemetry.isRealData;
  
  // Different total slides based on dashboard
  const getTotalSlides = () => {
    switch (activeDashboard) {
      case "overview": return 1;
      case "energy": return 4;
      case "air": return 5;
      case "water": return 3;
      case "certification": return 1;
      case "bills": return 1;
      default: return 4;
    }
  };
  
  const totalSlides = getTotalSlides();

  // Chart refs for export
  const energyConsumptionRef = useRef<HTMLDivElement>(null);
  const energyDensityRef = useRef<HTMLDivElement>(null);
  const alertsRef = useRef<HTMLDivElement>(null);
  const periodRef = useRef<HTMLDivElement>(null);
  const heatmapRef = useRef<HTMLDivElement>(null);
  const actualVsAvgRef = useRef<HTMLDivElement>(null);
  const powerConsRef = useRef<HTMLDivElement>(null);
  const deviceConsRef = useRef<HTMLDivElement>(null);
  const carbonRef = useRef<HTMLDivElement>(null);
  const trendRef = useRef<HTMLDivElement>(null);
  const outdoorRef = useRef<HTMLDivElement>(null);
  const airQualityRef = useRef<HTMLDivElement>(null);
  
  // Air quality chart refs
  const co2TrendRef = useRef<HTMLDivElement>(null);
  const tvocTrendRef = useRef<HTMLDivElement>(null);
  const tempHumidityRef = useRef<HTMLDivElement>(null);
  const pm25Ref = useRef<HTMLDivElement>(null);
  const pm10Ref = useRef<HTMLDivElement>(null);
  const coO3Ref = useRef<HTMLDivElement>(null);

  // Water dashboard refs
  const waterConsumptionRef = useRef<HTMLDivElement>(null);
  const waterLeaksRef = useRef<HTMLDivElement>(null);
  const waterQualityRef = useRef<HTMLDivElement>(null);
  const waterTrendRef = useRef<HTMLDivElement>(null);
  const waterDistributionRef = useRef<HTMLDivElement>(null);
  const waterEfficiencyRef = useRef<HTMLDivElement>(null);

  // Heatmap 24x7 del modal fullscreen: livelli casuali, quindi ammessa SOLO
  // sui siti vetrina. Sui siti reali la griglia resta vuota (la heatmap vera,
  // calcolata dai bucket di telemetria, vive nella sezione energia).
  const heatmapData = useMemo(() => {
    if (!demoProfile) return [] as number[][];
    const hours = [];
    for (let h = 0; h < 24; h++) {
      const row = [];
      for (let d = 0; d < 7; d++) {
        const r = seededRandom(h * 7 + d + 1);
        row.push(r > 0.85 ? 4 : r > 0.6 ? 3 : r > 0.35 ? 2 : 1);
      }
      hours.push(row);
    }
    return hours;
  }, [demoProfile]);

  const heatmapExportData = useMemo(() => {
    const days = ['27-05', '28-05', '29-05', '30-05', '31-05', '01-06', '02-06'];
    return heatmapData.map((row, h) => {
      const obj: Record<string, unknown> = { hour: `${String(h).padStart(2, '0')}:00` };
      days.forEach((day, d) => obj[day] = row[d]);
      return obj;
    });
  }, [heatmapData]);

  // Monthly energy data
  const monthlyData = useMemo(() => [
    { month: 'Jan', actual: 850, expected: 900, average: 780, offHours: 120 },
    { month: 'Feb', actual: 720, expected: 850, average: 750, offHours: 100 },
    { month: 'Mar', actual: 680, expected: 800, average: 720, offHours: 90 },
    { month: 'Apr', actual: 590, expected: 750, average: 680, offHours: 80 },
    { month: 'May', actual: 480, expected: 600, average: 550, offHours: 70 },
    { month: 'Jun', actual: 420, expected: 500, average: 480, offHours: 60 },
    { month: 'Jul', actual: 380, expected: 450, average: 420, offHours: 55 },
    { month: 'Aug', actual: 410, expected: 480, average: 450, offHours: 65 },
    { month: 'Sep', actual: 520, expected: 600, average: 550, offHours: 75 },
    { month: 'Oct', actual: 650, expected: 750, average: 680, offHours: 90 },
    { month: 'Nov', actual: 780, expected: 850, average: 750, offHours: 110 },
    { month: 'Dec', actual: 890, expected: 950, average: 820, offHours: 130 },
  ], []);

  // Device consumption data
  const deviceData = useMemo(() => [
    { month: 'Jan', hvac: 8500, lighting: 4200, plugs: 2100 },
    { month: 'Feb', hvac: 7800, lighting: 3900, plugs: 2000 },
    { month: 'Mar', hvac: 6500, lighting: 3600, plugs: 1900 },
    { month: 'Apr', hvac: 5200, lighting: 3400, plugs: 1800 },
    { month: 'May', hvac: 4800, lighting: 3200, plugs: 1750 },
    { month: 'Jun', hvac: 6200, lighting: 3000, plugs: 1700 },
    { month: 'Jul', hvac: 7500, lighting: 2800, plugs: 1650 },
    { month: 'Aug', hvac: 7800, lighting: 2900, plugs: 1680 },
    { month: 'Sep', hvac: 6000, lighting: 3100, plugs: 1720 },
    { month: 'Oct', hvac: 4500, lighting: 3500, plugs: 1850 },
    { month: 'Nov', hvac: 6800, lighting: 3800, plugs: 1950 },
    { month: 'Dec', hvac: 8200, lighting: 4100, plugs: 2050 },
  ], []);

  // Carbon footprint data
  const carbonData = useMemo(() => [
    { week: 'W1', june: 450, july: 520, august: 480, september: 410 },
    { week: 'W2', june: 380, july: 490, august: 520, september: 390 },
    { week: 'W3', june: 420, july: 550, august: 490, september: 420 },
    { week: 'W4', june: 390, july: 480, august: 510, september: 380 },
  ], []);

  // Energy trend data
  const trendData = useMemo(() => [
    { day: 'Tue', general: 4.2, lights: 1.8, hvac: 2.1, plugs: 0.8 },
    { day: 'Wed', general: 8.5, lights: 2.2, hvac: 4.8, plugs: 1.2 },
    { day: 'Thu', general: 12.8, lights: 3.1, hvac: 7.2, plugs: 1.8 },
    { day: 'Fri', general: 18.5, lights: 4.2, hvac: 10.5, plugs: 2.4 },
  ], []);

  // Energy vs outdoor data
  const outdoorData = useMemo(() => [
    { day: 'Tue', hvacOffice: 3.2, temperature: 2.1 },
    { day: 'Wed', hvacOffice: 5.8, temperature: 4.2 },
    { day: 'Thu', hvacOffice: 8.5, temperature: 6.8 },
    { day: 'Fri', hvacOffice: 12.2, temperature: 9.5 },
  ], []);

  // Period table data
  const periodData = useMemo(() => [
    { period: 'Mar 2025', kWh: 4834.81, price: 'US$1,112.01', trend: 'down' },
    { period: 'Apr 2025', kWh: 5423.12, price: 'US$1,247.32', trend: 'down' },
    { period: 'May 2025', kWh: 5759.18, price: 'US$1,324.61', trend: 'down' },
    { period: 'Jun 2025', kWh: 757.51, price: 'US$174.23', trend: 'down' },
  ], []);

  // Donut chart data
  const donutData = useMemo(() => [
    { name: 'HVAC', value: 45, color: 'hsl(188, 100%, 19%)' },
    { name: 'Lighting', value: 35, color: 'hsl(338, 50%, 45%)' },
    { name: 'Plugs and Loads', value: 20, color: 'hsl(338, 50%, 75%)' },
  ], []);

  // Alert data for export
  const alertData = useMemo(() => [
    { type: 'Critical', count: 0 },
    { type: 'High', count: 0 },
    { type: 'Medium', count: 0 },
    { type: 'Low', count: 0 },
  ], []);

  // Air quality historical data
  const co2HistoryData = useMemo(() => [
    { time: '00:00', co2: 420, limit: 1000 },
    { time: '02:00', co2: 380, limit: 1000 },
    { time: '04:00', co2: 350, limit: 1000 },
    { time: '06:00', co2: 390, limit: 1000 },
    { time: '08:00', co2: 580, limit: 1000 },
    { time: '10:00', co2: 720, limit: 1000 },
    { time: '12:00', co2: 680, limit: 1000 },
    { time: '14:00', co2: 750, limit: 1000 },
    { time: '16:00', co2: 690, limit: 1000 },
    { time: '18:00', co2: 520, limit: 1000 },
    { time: '20:00', co2: 450, limit: 1000 },
    { time: '22:00', co2: 400, limit: 1000 },
  ], []);

  const tvocHistoryData = useMemo(() => [
    { time: '00:00', tvoc: 120, limit: 500 },
    { time: '02:00', tvoc: 95, limit: 500 },
    { time: '04:00', tvoc: 85, limit: 500 },
    { time: '06:00', tvoc: 110, limit: 500 },
    { time: '08:00', tvoc: 280, limit: 500 },
    { time: '10:00', tvoc: 350, limit: 500 },
    { time: '12:00', tvoc: 320, limit: 500 },
    { time: '14:00', tvoc: 380, limit: 500 },
    { time: '16:00', tvoc: 290, limit: 500 },
    { time: '18:00', tvoc: 180, limit: 500 },
    { time: '20:00', tvoc: 150, limit: 500 },
    { time: '22:00', tvoc: 130, limit: 500 },
  ], []);

  const tempHumidityData = useMemo(() => [
    { time: '00:00', temp: 21.5, humidity: 45 },
    { time: '02:00', temp: 21.0, humidity: 48 },
    { time: '04:00', temp: 20.5, humidity: 52 },
    { time: '06:00', temp: 20.8, humidity: 50 },
    { time: '08:00', temp: 22.0, humidity: 42 },
    { time: '10:00', temp: 23.5, humidity: 38 },
    { time: '12:00', temp: 24.0, humidity: 35 },
    { time: '14:00', temp: 24.5, humidity: 33 },
    { time: '16:00', temp: 24.0, humidity: 36 },
    { time: '18:00', temp: 23.0, humidity: 40 },
    { time: '20:00', temp: 22.0, humidity: 44 },
    { time: '22:00', temp: 21.5, humidity: 46 },
  ], []);

  const pm25Data = useMemo(() => [
    { day: 'Lun', indoor: 12, outdoor: 28, limit: 25 },
    { day: 'Mar', indoor: 15, outdoor: 35, limit: 25 },
    { day: 'Mer', indoor: 10, outdoor: 22, limit: 25 },
    { day: 'Gio', indoor: 18, outdoor: 42, limit: 25 },
    { day: 'Ven', indoor: 14, outdoor: 30, limit: 25 },
    { day: 'Sab', indoor: 8, outdoor: 18, limit: 25 },
    { day: 'Dom', indoor: 6, outdoor: 15, limit: 25 },
  ], []);

  const pm10Data = useMemo(() => [
    { day: 'Lun', indoor: 22, outdoor: 45, limit: 50 },
    { day: 'Mar', indoor: 28, outdoor: 58, limit: 50 },
    { day: 'Mer', indoor: 18, outdoor: 38, limit: 50 },
    { day: 'Gio', indoor: 32, outdoor: 65, limit: 50 },
    { day: 'Ven', indoor: 25, outdoor: 48, limit: 50 },
    { day: 'Sab', indoor: 15, outdoor: 32, limit: 50 },
    { day: 'Dom', indoor: 12, outdoor: 28, limit: 50 },
  ], []);

  const coO3Data = useMemo(() => [
    { time: '00:00', co: 0.8, o3: 15 },
    { time: '04:00', co: 0.5, o3: 12 },
    { time: '08:00', co: 1.2, o3: 25 },
    { time: '12:00', co: 0.9, o3: 45 },
    { time: '16:00', co: 1.1, o3: 38 },
    { time: '20:00', co: 0.7, o3: 20 },
  ], []);

  // ---------------------------------------------------------------------------
  // Air module: multi-device series (strictly real data — NO mock fallbacks)
  // When Supabase is configured, always return real data or empty array.
  // Empty array = device does not have this sensor. Never inject mock values.
  // ---------------------------------------------------------------------------
  const co2MultiSeries = useMemo(() => {
    const series = buildSeriesByMetric("iaq.co2", 1000);
    if (series && series.length > 0) return series;
    // §10.5: niente curve inventate sui siti reali — un buco resta un buco
    if (!demoProfile) return [];
    return co2HistoryData.map((pt, i) => ({
      time: pt.time,
      'Main Zone': Math.round(pt.co2 + (seededRandom(i * 17) - 0.5) * 40),
      Limit: 1000
    }));
  }, [buildSeriesByMetric, co2HistoryData]);

  const tvocMultiSeries = useMemo(() => {
    const series = buildSeriesByMetric("iaq.voc", 500);
    if (series && series.length > 0) return series;
    if (!demoProfile) return [];
    return tvocHistoryData.map((pt, i) => ({
      time: pt.time,
      'Main Zone': Math.round(pt.tvoc + (seededRandom(i * 13) - 0.5) * 30),
      Limit: 500
    }));
  }, [buildSeriesByMetric, tvocHistoryData]);

  const tempHumidityMultiSeries = useMemo(() => {
    const temp = buildSeriesByMetric("env.temperature", undefined, "temp");
    const hum = buildSeriesByMetric("env.humidity", undefined, "hum");

    const byTime = new Map<string, Record<string, unknown>>();
    [...temp, ...hum].forEach((row) => {
      const t = String(row.time);
      if (!byTime.has(t)) byTime.set(t, { time: t });
      Object.entries(row).forEach(([k, v]) => {
        if (k !== "time") byTime.get(t)![k] = v;
      });
    });

    const series = Array.from(byTime.values());
    if (series.length > 0) return series;
    if (!demoProfile) return [];
    return tempHumidityData.map((pt) => ({
      time: pt.time,
      'Temperature (°C)': pt.temp,
      'Humidity (%)': pt.humidity,
    }));
  }, [buildSeriesByMetric, tempHumidityData]);

  const coO3MultiSeries = useMemo(() => {
    const co = buildSeriesByMetric("iaq.co", undefined, "co");
    const o3 = buildSeriesByMetric("iaq.o3", undefined, "o3");

    const byTime = new Map<string, Record<string, unknown>>();
    [...co, ...o3].forEach((row) => {
      const t = String(row.time);
      if (!byTime.has(t)) byTime.set(t, { time: t });
      Object.entries(row).forEach(([k, v]) => {
        if (k !== "time") byTime.get(t)![k] = v;
      });
    });

    const series = Array.from(byTime.values());
    if (series.length > 0) return series;
    if (!demoProfile) return [];
    return coO3Data.map((pt) => ({
      time: pt.time,
      'CO (ppm)': pt.co,
      'O3 (ppb)': pt.o3,
    }));
  }, [buildSeriesByMetric, coO3Data]);

  const pm25MultiSeries = useMemo(() => {
    const series = buildSeriesByMetric('iaq.pm25', 25);
    if (series && series.length > 0) return series;
    if (!demoProfile) return [];
    return pm25Data.map(pt => ({
      time: pt.day,
      'Indoor PM2.5': pt.indoor,
      'Outdoor PM2.5': pt.outdoor,
      Limit: 25,
    }));
  }, [buildSeriesByMetric, pm25Data]);

  const pm10MultiSeries = useMemo(() => {
    const series = buildSeriesByMetric('iaq.pm10', 50);
    if (series && series.length > 0) return series;
    if (!demoProfile) return [];
    return pm10Data.map(pt => ({
      time: pt.day,
      'Indoor PM10': pt.indoor,
      'Outdoor PM10': pt.outdoor,
      Limit: 50,
    }));
  }, [buildSeriesByMetric, pm10Data]);

  // ---------------------------------------------------------------------------
  // Energy module: build real series from a single timeseries query
  // ---------------------------------------------------------------------------
  // --- NUOVO CALCOLO: ENERGY CONSUMPTION OVER TIME ---
  // --- FIX: ENERGY CONSUMPTION OVER TIME (Data Parsing Corretto) ---
  // --- 2. DATI GRAFICO: ENERGY CONSUMPTION OVER TIME (Sempre Potenza kW) ---
  const energyConsumptionData = useMemo(() => {
    const rawData = energyTimeseriesResp?.data;
    if (!rawData || !Array.isArray(rawData) || rawData.length === 0) {
      // Andamento dimostrativo riservato ai siti vetrina FGB. Per gli altri
      // la serie resta vuota: meglio un grafico senza dati che un grafico
      // con dati inventati indistinguibili da quelli reali.
      if (!demoProfile) return [];
      const basePower = demoProfile.basePowerKw;
      const siteTz = resolveTimezone(siteTimezone);
      const now = new Date();

      const dates: Date[] = [];
      if (timePeriod === 'today') {
        dates.push(...eachHourOfInterval({ start: startOfDay(now), end: now }));
      } else if (timePeriod === 'week') {
        dates.push(...eachDayOfInterval({ start: subDays(now, 6), end: now }));
      } else if (timePeriod === 'month') {
        dates.push(...eachDayOfInterval({ start: subDays(now, 29), end: now }));
      } else if (timePeriod === 'year') {
        dates.push(...eachMonthOfInterval({ start: startOfYear(now), end: now }));
      } else if (dateRange?.from && dateRange?.to) {
        const daysDiff = Math.ceil((dateRange.to.getTime() - dateRange.from.getTime()) / (1000 * 60 * 60 * 24));
        if (daysDiff <= 2) {
          dates.push(...eachHourOfInterval({ start: dateRange.from, end: dateRange.to }));
        } else if (daysDiff <= 31) {
          dates.push(...eachDayOfInterval({ start: dateRange.from, end: dateRange.to }));
        } else {
          dates.push(...eachMonthOfInterval({ start: dateRange.from, end: dateRange.to }));
        }
      } else {
        dates.push(...eachHourOfInterval({ start: startOfDay(now), end: now }));
      }

      return dates.map((d, i) => {
        const { occupancy } = getDiurnalFactor(d);
        const daySeed = (seededRandom(d.getTime() * (i + 1) + (project?.id || 1) * 97) - 0.5) * 0.15;
        const totalKw = Math.round(basePower * (0.3 + occupancy * 1.1 + daySeed));
        const hvac = Math.round(totalKw * 0.45);
        const lighting = Math.round(totalKw * 0.35);
        const plugs = Math.round(totalKw * 0.20);
        const label = formatChartLabel(d, timeRange.bucket, siteTz, timePeriod as any);
        return {
          ts: d.toISOString(),
          label,
          General: 0,
          HVAC: hvac,
          Lighting: lighting,
          Plugs: plugs,
          Other: 0,
        };
      });
    }

    const groupedMap = new Map<string, any>();

    rawData.forEach((d) => {
      // 1. Only power (kW) goes in this chart. The query also asks for
      // env.temperature and, when the energy tables are empty, falls back to
      // the generic telemetry of ALL the site's devices: the air probes'
      // temperatures were then summed and drawn as "Other" kW (3 probes at
      // 30 °C = a flat 90 kW line on a site whose meters are silent).
      if (typeof d.metric !== 'string' || !d.metric.startsWith('energy.') || !d.metric.endsWith('_kw')) return;
      const rawTs = d.ts_bucket || d.ts || d.ts_hour || d.ts_day;
      const dateObj = parseTimestamp(rawTs);

      if (!dateObj) return;

      // B. Info Device (Se non ho info sul device, lo ignoro per sicurezza)
      const deviceInfo = deviceMap.get(d.device_id);
      if (!deviceInfo) return; 

      // C. Chiave Raggruppamento Temporale
      const tsKey = dateObj.toISOString();
      const siteTz = resolveTimezone(siteTimezone);
      
      // Inizializza l'oggetto per questo timestamp se non esiste
      if (!groupedMap.has(tsKey)) {
        const label = formatChartLabel(dateObj, timeRange.bucket, siteTz, timePeriod as any);

        groupedMap.set(tsKey, {
          ts: tsKey,
          label: label,
          General: 0, HVAC: 0, Lighting: 0, Plugs: 0, Other: 0
        });
      }

      const entry = groupedMap.get(tsKey);

      // D. Valore (Sempre Potenza kW)
      const val = Number(d.value_avg ?? d.value);
      if (isNaN(val)) return;

    // E. Assegnazione Valori
      if (energyViewMode === 'category') {
        const isComponent = (deviceInfo.category || '').toLowerCase().includes('component') || 
                            (deviceInfo.label || '').toLowerCase().includes('component');
        
        // Skip components completely in Category View
        if (isComponent) {
            return; 
        }

        const cat = energyBucket(deviceInfo.category, deviceInfo.label);

        if (cat === 'general') {
            entry.General += val;
        } else if (cat === 'hvac') {
            entry.HVAC += val;
        } else if (cat === 'lighting') {
            entry.Lighting += val;
        } else if (cat === 'plugs') {
            entry.Plugs += val;
        } else {
            entry.Other += val;
        }
      } else {
        // Vista Device Singolo (Components WILL show here, which is correct)
        const circuitKey = deviceInfo.label;
        entry[circuitKey] = (entry[circuitKey] || 0) + val;
      }
    });

    // "Other" is what the general meter measures beyond the sub-metered
    // categories (rule in lib/energyCategories.ts): General − HVAC − Lighting
    // − Plugs. Sub-meters of a category not drawn on its own are inside the
    // general total, so they stay in "Other". With no general reading for a
    // bucket, the sum of those sub-meters is kept as it was.
    if (energyViewMode === 'category' && !(isSimulationMode && hasOnlyGeneralMeters)) {
      groupedMap.forEach((entry) => {
        if (entry.General > 0) {
          entry.Other = otherRemainder(entry.General, entry.HVAC, entry.Lighting, entry.Plugs);
        }
      });
    }

    // Apply virtual splits if simulation mode is active and site has only general meters in category view
    if (isSimulationMode && hasOnlyGeneralMeters && energyViewMode === 'category') {
      const siteTz = resolveTimezone(siteTimezone);
      const lat = project?.lat ?? 45.0; // default to mid-latitude Northern Hemisphere
      const isSouthern = lat < 0;
      const isEquatorial = Math.abs(lat) <= 15;

      groupedMap.forEach((entry) => {
        const dateObj = new Date(entry.ts);
        const p = getPartsInTz(dateObj, siteTz);
        const isWeekend = p.weekday === 'Sat' || p.weekday === 'Sun';
        const day_type = isWeekend ? 'weekend' : 'weekday';

        // 1. Latitude-Aware Hemisphere Phase Shift (query benchmarks by seasonally-shifted month)
        let queryMonth = p.month;
        if (isSouthern) {
          queryMonth = p.month + 6;
          if (queryMonth > 12) queryMonth -= 12;
        }

        // High-quality fallback defaults (40% HVAC, 25% Lighting, 20% Plugs, 15% Other)
        let pct = { hvac_pct: 0.40, lighting_pct: 0.25, plugs_pct: 0.20, other_pct: 0.15 };
        
        if (timeRange.bucket === '1d') {
          const key = `${queryMonth}|${day_type}`;
          const found = dailyBenchmarksMap.get(key);
          if (found) pct = found;
        } else {
          const key = `${queryMonth}|${day_type}|${p.hour}`;
          const found = hourlyBenchmarksMap.get(key);
          if (found) pct = found;
        }

        // 2. Seasonal Daylight lighting factor calculation (only applicable to offices with natural light access)
        let daylightFactor = 1.0;
        const isOffice = siteTypology === 'office' || siteTypology === 'office+retail';
        
        if (isOffice) {
          const hNoon = 13.0; // Solar noon around 13:00
          // Day-length half-width (varies sinusoidally between 3.5h and 6.5h) aligned with season
          const wDaylight = 5.0 + 1.5 * Math.sin(((queryMonth - 4) * Math.PI) / 6);
          const hourDiff = Math.abs(p.hour - hNoon);
          
          if (hourDiff < wDaylight) {
            const intensity = Math.cos((hourDiff * Math.PI) / (2 * wDaylight));
            // Scale lighting down by up to 40% at peak sunlight
            daylightFactor = 1.0 - 0.40 * intensity;
          }
        }

        // 3. Real-time temperature & humidity HVAC weather scaling
        const weatherPoint = findClosestWeather(dateObj);
        let weatherFactor = 1.0;

        if (weatherPoint.temp !== null) {
          const temp = weatherPoint.temp;
          const humidity = weatherPoint.humidity ?? 50.0;
          let coolingStress = 0;
          let heatingStress = 0;

          // 22°C cooling baseline, 18°C heating baseline
          if (temp > 22.0) {
            coolingStress = (temp - 22.0) * (1.0 + Math.max(0, humidity - 50.0) / 100.0);
          } else if (temp < 18.0) {
            heatingStress = 18.0 - temp;
          }

          // Equatorial Flattening: constant warm baseline cooling strain near the equator
          if (isEquatorial) {
            coolingStress = 5.0; // mild constant cooling strain
            heatingStress = 0;
          }

          // Compute weather multiplier (+0.08 scaling per degree stress unit)
          weatherFactor = 1.0 + 0.08 * coolingStress + 0.08 * heatingStress;
        }

        // Apply scaling multipliers to raw ratios
        const rawHvac = pct.hvac_pct * weatherFactor;
        const rawLighting = pct.lighting_pct * daylightFactor;
        const rawPlugs = pct.plugs_pct;
        const rawOther = pct.other_pct;

        // 4. Dynamic Normalization (Ensuring sum equals exactly 1.000)
        const totalRaw = rawHvac + rawLighting + rawPlugs + rawOther;
        const hvacPctNormalized = Number((rawHvac / totalRaw).toFixed(3));
        const lightingPctNormalized = Number((rawLighting / totalRaw).toFixed(3));
        const plugsPctNormalized = Number((rawPlugs / totalRaw).toFixed(3));
        const otherPctNormalized = Number((1.000 - (hvacPctNormalized + lightingPctNormalized + plugsPctNormalized)).toFixed(3));

        const totalGeneral = entry.General;
        entry.HVAC = totalGeneral * hvacPctNormalized;
        entry.Lighting = totalGeneral * lightingPctNormalized;
        entry.Plugs = totalGeneral * plugsPctNormalized;
        entry.Other = totalGeneral * otherPctNormalized;
        entry.General = 0; // Morph general completely into virtual splits
      });
    }

    // F. Ordinamento Temporale
    return Array.from(groupedMap.values()).sort((a, b) => 
      new Date(a.ts).getTime() - new Date(b.ts).getTime()
    );
  }, [
    energyTimeseriesResp,
    timePeriod,
    energyViewMode,
    deviceMap,
    siteTimezone,
    project?.lat,
    timeRange.bucket,
    isSimulationMode,
    hasOnlyGeneralMeters,
    hourlyBenchmarksMap,
    dailyBenchmarksMap,
    findClosestWeather
  ]);

  // Plugs get their own line whenever the site meters them (it was drawn in
  // simulation only, so real plug meters were hidden inside "Other").
  // A category that the site does not meter is not drawn at all: a flat line
  // at zero with its legend entry looked like a broken reading (Lighting on a
  // site that meters General + HVAC only).
  const seriesShown = useMemo(() => {
    const rows = (energyConsumptionData || []) as any[];
    const has = (k: string) => rows.some((d) => (d[k] || 0) > 0);
    return { HVAC: has('HVAC'), Lighting: has('Lighting'), Other: has('Other') };
  }, [energyConsumptionData]);
  const hasPlugsSeries = useMemo(
    () => energyViewMode === 'category' && (energyConsumptionData || []).some((d: any) => (d.Plugs || 0) > 0),
    [energyConsumptionData, energyViewMode],
  );

  // ENERGY PERIOD AVERAGES for Overview Section
  const energyPeriodAverages = useMemo(() => {
    // If simulation mode is active and site has only general meters, average the virtual split values computed for the graph
    if (isSimulationMode && hasOnlyGeneralMeters && energyConsumptionData && energyConsumptionData.length > 0) {
      let sumGen = 0; let sumHVAC = 0; let sumLighting = 0; let sumPlugs = 0; let sumOther = 0;
      energyConsumptionData.forEach(d => {
        sumGen += d.General || 0;
        sumHVAC += d.HVAC || 0;
        sumLighting += d.Lighting || 0;
        sumPlugs += d.Plugs || 0;
        sumOther += d.Other || 0;
      });
      const len = energyConsumptionData.length;
      return {
        totalGeneral: (sumHVAC + sumLighting + sumPlugs + sumOther) / len, // Average General total
        hvac: sumHVAC / len,
        lighting: sumLighting / len,
        plugs: sumPlugs / len,
        other: sumOther / len,
        isRealData: true,
        isSimulated: true
      };
    }

    const data = energyTimeseriesResp?.data;
    if (!data || !Array.isArray(data)) return undefined;

    // Average power of each meter over the period, then summed by category.
    // (It used to average all the rows of a category together: two general
    // meters at 10 kW each gave 10 kW instead of 20.)
    const perDevice = new Map<string, { bucket: 'general' | 'hvac' | 'lighting' | 'plugs'; sum: number; n: number }>();

    data.forEach(d => {
      // For power (kW), use value_avg
      if (d.metric !== 'energy.power_kw' && d.metric !== 'energy.active_power' && d.metric !== 'power') return;

      const info = deviceMap.get(d.device_id);
      if (!info) return;

      const val = Number(d.value_avg ?? d.value ?? 0);
      if (!Number.isFinite(val) || val <= 0) return;

      const bucket = energyBucket(info.category, info.label);
      if (bucket === 'component' || bucket === 'unknown') return;

      const acc = perDevice.get(d.device_id) || { bucket, sum: 0, n: 0 };
      acc.sum += val; acc.n++;
      perDevice.set(d.device_id, acc);
    });

    const totals = { general: 0, hvac: 0, lighting: 0, plugs: 0 };
    const has = { general: false, hvac: false, lighting: false, plugs: false };
    perDevice.forEach(({ bucket, sum, n }) => { totals[bucket] += sum / n; has[bucket] = true; });
    const subTotal = totals.hvac + totals.lighting + totals.plugs;

    return {
      totalGeneral: has.general ? totals.general : (subTotal > 0 ? subTotal : undefined),
      hvac: has.hvac ? totals.hvac : undefined,
      lighting: has.lighting ? totals.lighting : undefined,
      plugs: has.plugs ? totals.plugs : undefined,
      // Rule in lib/energyCategories.ts. This path had no "Other" at all, so
      // the ring lost it on every range except "today".
      other: has.general && subTotal > 0 ? otherRemainder(totals.general, totals.hvac, totals.lighting, totals.plugs) : undefined,
      isRealData: has.general || has.hvac || has.lighting || has.plugs,
    };
  }, [energyTimeseriesResp, deviceMap, isSimulationMode, hasOnlyGeneralMeters, energyConsumptionData]);

  // Estrai le chiavi dei device per la legenda dinamica (solo mode Device)
  const deviceKeys = useMemo(() => {
    if (energyViewMode !== 'device' || !energyConsumptionData.length) return [];
    const keys = new Set<string>();
    energyConsumptionData.forEach(row => {
      Object.keys(row).forEach(k => {
        if (k !== 'ts' && k !== 'label' && k !== 'General' && k !== 'HVAC' && k !== 'Lighting' && k !== 'Plugs') keys.add(k);
      });
    });
    return Array.from(keys);
  }, [energyConsumptionData, energyViewMode]);
  
  // bucketHours: multiply by hours in bucket to convert avg kW to kWh
  const bucketHours = useMemo(() => {
    const bucket = timeRange.bucket;
    if (bucket === '15m') return 0.25; // 15 minutes = 0.25 hours
    if (bucket === '1h') return 1;
    if (bucket === '1d') return 24;
    return 1;
  }, [timeRange.bucket]);

  const buildEnergySeriesSum = useCallback(
    (metric: string) => {
      const points = energyTimeseriesResp?.data ?? [];
      const filtered = points.filter((p) => p.metric === metric);
      if (filtered.length === 0) return [] as Array<Record<string, unknown>>;

      const siteTz = resolveTimezone(siteTimezone);

      const labelOf = (ts: Date) => {
        return formatChartLabel(ts, timeRange.bucket, siteTz, timePeriod as any);
      };

      const byLabel = new Map<string, number>();
      filtered.forEach((p) => {
        const label = labelOf(new Date(p.ts_bucket));
        byLabel.set(label, (byLabel.get(label) ?? 0) + (p.value_avg ?? 0));
      });

      return Array.from(byLabel.entries()).map(([label, value]) => ({ label, value }));
    },
    [energyTimeseriesResp, timePeriod, timeRange.bucket, siteTimezone]
  );

  // Day/night needs the hour of each reading. On long ranges (Year, custom
  // ranges over 30 days) the main series comes as one total per day stamped
  // at midnight, so every kWh fell into "night": 0% day / 100% night. For
  // those ranges the split is read from the hourly table of the general meter.
  const dayNightNeedsHourly = timeRange.bucket === '1d';
  const dayNightGeneralIds = useMemo(
    () => siteDevices.filter((d) => (d.category || '').toLowerCase() === 'general').map((d) => d.id),
    [siteDevices],
  );
  const { data: dayNightHourlyResp } = useEnergyTimeseries(
    {
      device_ids: dayNightGeneralIds.length > 0 ? dayNightGeneralIds : undefined,
      site_id: project?.siteId,
      metrics: ['energy.active_energy'],
      start: timeRange.start.toISOString(),
      end: timeRange.end.toISOString(),
      force_table: 'hourly',
    },
    { enabled: isSupabaseConfigured && dayNightNeedsHourly && dayNightGeneralIds.length > 0 && activeDashboard === 'energy' },
  );
  // Share of each local day's consumption that falls in 08:00–20:00, plus the
  // share over the whole range (used for days that have no hourly rows).
  const dayShare = useMemo(() => {
    const rows = dayNightNeedsHourly ? dayNightHourlyResp?.data : null;
    if (!rows || !Array.isArray(rows) || rows.length === 0) return null;
    const siteTz = resolveTimezone(siteTimezone);
    const byDay = new Map<string, { day: number; all: number }>();
    let day = 0; let all = 0;
    rows.forEach((d: any) => {
      if (d.metric !== 'energy.active_energy') return;
      const kwh = Number(d.value_sum ?? 0);
      if (!(kwh > 0)) return;
      const dateObj = parseTimestamp(d.ts_bucket || d.ts);
      if (!dateObj) return;
      const p = getPartsInTz(dateObj, siteTz);
      const key = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
      const e = byDay.get(key) || { day: 0, all: 0 };
      const isDay = p.hour >= 8 && p.hour < 20;
      if (isDay) { e.day += kwh; day += kwh; }
      e.all += kwh; all += kwh;
      byDay.set(key, e);
    });
    if (!(all > 0)) return null;
    return { byDay, overall: day / all };
  }, [dayNightNeedsHourly, dayNightHourlyResp, siteTimezone]);

// 1. SAFE DATA CALCULATION: Daily breakdown for the Fullscreen Bar Chart
  const dayNightData = useMemo(() => {
    const rawData = energyTimeseriesResp?.data;
    if (!rawData || !Array.isArray(rawData) || rawData.length === 0) {
      if (!energyConsumptionData || energyConsumptionData.length === 0) return [];
      const map = new Map<string, { label: string, dayKwh: number, nightKwh: number, ts: number }>();
      energyConsumptionData.forEach(d => {
        const dateObj = new Date(d.ts);
        const hour = dateObj.getHours();
        const isDay = hour >= 8 && hour < 20;
        const totalKw = (d.HVAC || 0) + (d.Lighting || 0) + (d.Plugs || 0);
        const kwh = totalKw * bucketHours;
        const label = d.label;
        const tsKey = dateObj.getTime();
        if (!map.has(label)) {
          map.set(label, { label, dayKwh: 0, nightKwh: 0, ts: tsKey });
        }
        const entry = map.get(label)!;
        if (isDay) entry.dayKwh += kwh;
        else entry.nightKwh += kwh;
      });
      return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
    }

    const siteTz = resolveTimezone(siteTimezone);
    const DAY_START = 8; 
    const DAY_END = 20;

    const map = new Map<string, { label: string, dayKwh: number, nightKwh: number, unsplitKwh?: number, ts: number }>();

    rawData.forEach(d => {
      // 1. Use EXACTLY the true database energy metric
      if (d.metric !== 'energy.active_energy') return;

      const info = deviceMap.get(d.device_id);
      const category = (info?.category || '').toLowerCase();

      // 2. EXCLUDE COMPONENTS so we don't double count
      if (category.includes('component')) return;
      if (category !== 'general') return;

      const dateObj = parseTimestamp(d.ts_bucket || d.ts);
      if (!dateObj) return;

      const parts = getPartsInTz(dateObj, siteTz);
      const isDay = parts.hour >= DAY_START && parts.hour < DAY_END;

      // 3. DIRECT KWH READ: No more time math!
      const kwh = Number(d.value_sum ?? 0);
      if (isNaN(kwh) || kwh <= 0) return;

      const label = formatChartLabel(dateObj, timeRange.bucket, siteTz, timePeriod as any);
      const tsKey = dateObj.getTime();
      
      if (!map.has(label)) {
          map.set(label, { label, dayKwh: 0, nightKwh: 0, ts: tsKey });
      }

      const entry = map.get(label)!;
      if (dayNightNeedsHourly) {
        // One total per day: split it with that day's hourly share. With no
        // hourly data at all the split is unknown, never "all night".
        if (!dayShare) { entry.unsplitKwh = (entry.unsplitKwh || 0) + kwh; return; }
        const dayKey = dateObj.toISOString().slice(0, 10);
        const hd = dayShare.byDay.get(dayKey);
        const share = hd && hd.all > 0 ? hd.day / hd.all : dayShare.overall;
        entry.dayKwh += kwh * share;
        entry.nightKwh += kwh * (1 - share);
        return;
      }
      if (isDay) entry.dayKwh += kwh;
      else entry.nightKwh += kwh;
    });

    return Array.from(map.values()).sort((a, b) => a.ts - b.ts);
  }, [energyTimeseriesResp, siteTimezone, timeRange.bucket, timePeriod, deviceMap, dayNightNeedsHourly, dayShare]);

  // 2. RING WIDGET SUMMARY: Calculates the totals for the circular dial
  const dayNightSummary = useMemo(() => {
    let dayTotal = 0;
    let nightTotal = 0;
    
    let unsplit = 0;
    dayNightData.forEach(d => {
      dayTotal += d.dayKwh;
      nightTotal += d.nightKwh;
      unsplit += (d as { unsplitKwh?: number }).unsplitKwh || 0;
    });

    const split = dayTotal + nightTotal;
    const total = split + unsplit;
    // The split is known only when some consumption could be placed in a
    // time band; otherwise the percentages are shown as a dash.
    const splitKnown = split > 0;
    if (!splitKnown) {
      return {
        total, splitKnown, dayPct: 0, nightPct: 0,
        chartData: [{ name: 'Total', value: total, fill: '#cbd5e1' }],
      };
    }

    return {
      total: split,
      splitKnown,
      dayPct: Math.round((dayTotal / split) * 100),
      nightPct: Math.round((nightTotal / split) * 100),
      chartData: [
        { name: 'Day', value: dayTotal, fill: '#009193' },
        { name: 'Night', value: nightTotal, fill: '#016368' }
      ]
    };
  }, [dayNightData]);

  const energyDeviceConsumptionLiveData = useMemo(() => {
    if (!isSupabaseConfigured) return filteredDeviceData;

    // Convert avg kW to approximate kWh per bucket (keep chart units in kWh)
    const hvac = buildEnergySeriesSum('energy.hvac_kw');
    const lighting = buildEnergySeriesSum('energy.lighting_kw');
    const plugs = buildEnergySeriesSum('energy.plugs_kw');

    const map = new Map<string, Record<string, unknown>>();
    const merge = (rows: Array<Record<string, unknown>>, key: string) => {
      rows.forEach((r) => {
        const label = String(r.label);
        if (!map.has(label)) map.set(label, { label });
        map.get(label)![key] = (Number(r.value) || 0) * bucketHours;
      });
    };

    merge(hvac as any, 'hvac');
    merge(lighting as any, 'lighting');
    merge(plugs as any, 'plugs');

    const out = Array.from(map.values());
    return out.length ? out : filteredDeviceData;
  }, [bucketHours, buildEnergySeriesSum, filteredDeviceData, isSupabaseConfigured]);

  const energyCarbonLiveData = useMemo(() => {
    if (!isSupabaseConfigured) return carbonData;

    // Prefer energy.co2_kg if present; otherwise estimate from kWh
    const co2 = buildEnergySeriesSum('energy.co2_kg');
    const hvac = buildEnergySeriesSum('energy.hvac_kw');
    const lighting = buildEnergySeriesSum('energy.lighting_kw');
    const plugs = buildEnergySeriesSum('energy.plugs_kw');

    const map = new Map<string, Record<string, unknown>>();
    const ensure = (label: string) => {
      if (!map.has(label)) map.set(label, { week: label });
      return map.get(label)!;
    };

    co2.forEach((r: any) => {
      const obj = ensure(String(r.label));
      obj.co2 = r.value;
    });

    const defaultKgPerKwh = 0.233;
    const addKwh = (rows: any[], key: string) => {
      rows.forEach((r) => {
        const obj = ensure(String(r.label));
        obj[key] = (Number(r.value) || 0) * bucketHours;
      });
    };
    addKwh(hvac as any, 'hvac_kwh');
    addKwh(lighting as any, 'lighting_kwh');
    addKwh(plugs as any, 'plugs_kwh');

    Array.from(map.values()).forEach((row) => {
      if (row.co2 == null) {
        const totalKwh =
          (Number(row.hvac_kwh) || 0) + (Number(row.lighting_kwh) || 0) + (Number(row.plugs_kwh) || 0);
        row.co2 = totalKwh * defaultKgPerKwh;
      }
    });

    const out = Array.from(map.values()).map((r: any) => ({
      week: r.week,
      june: 0,
      july: Number(r.co2) || 0,
      august: 0,
      september: 0,
    }));

    // Sito reale senza serie: grafico vuoto, niente ripiego sui 12 mesi
    // hardcoded (che restano solo per la modalita' demo locale, sopra).
    return out;
  }, [bucketHours, buildEnergySeriesSum, isSupabaseConfigured]);

  // 1. Chiamata all'hook che fa il join tra energia e meteo
  const { data: energyOutdoorData, isLoading: isEnergyOutdoorLoading, categoryLabel: energyCategoryLabel } = useEnergyWeatherAnalysis(
    project?.siteId,
    timePeriod,
    dateRange
  );

  // 2. Preparazione dati per il grafico
  const energyOutdoorLiveData = useMemo(() => {
    // Se non ho dati reali o API, uso i dati mock
    if (!isSupabaseConfigured || (!energyOutdoorData?.length && !isEnergyOutdoorLoading)) {
      return outdoorData.map(d => ({
        time: d.day,
        energy: d.hvacOffice,
        temperature: d.temperature,
        humidity: 50
      }));
    }
    
    // Real data is already formatted by the hook
    return energyOutdoorData;
  }, [energyOutdoorData, outdoorData, isEnergyOutdoorLoading, isSupabaseConfigured]);

  // Water dashboard data
  const waterConsumptionData = useMemo(() => [
    { month: 'Gen', consumption: 1250, target: 1100, lastYear: 1400 },
    { month: 'Feb', consumption: 1180, target: 1050, lastYear: 1320 },
    { month: 'Mar', consumption: 1320, target: 1150, lastYear: 1450 },
    { month: 'Apr', consumption: 1420, target: 1200, lastYear: 1580 },
    { month: 'Mag', consumption: 1680, target: 1400, lastYear: 1820 },
    { month: 'Giu', consumption: 1950, target: 1600, lastYear: 2100 },
    { month: 'Lug', consumption: 2180, target: 1800, lastYear: 2350 },
    { month: 'Ago', consumption: 2250, target: 1850, lastYear: 2400 },
    { month: 'Set', consumption: 1780, target: 1500, lastYear: 1920 },
    { month: 'Ott', consumption: 1380, target: 1200, lastYear: 1520 },
    { month: 'Nov', consumption: 1200, target: 1080, lastYear: 1350 },
    { month: 'Dic', consumption: 1150, target: 1050, lastYear: 1280 },
  ], []);

  const waterLeaksData = useMemo(() => [
    { zone: 'Bagni Piano 1', leakRate: 2.3, status: 'warning', detected: '3 giorni fa' },
    { zone: 'Cucina', leakRate: 0.8, status: 'ok', detected: '-' },
    { zone: 'Irrigazione', leakRate: 5.2, status: 'critical', detected: '1 ora fa' },
    { zone: 'Bagni Piano 2', leakRate: 1.1, status: 'ok', detected: '-' },
    { zone: 'HVAC Cooling', leakRate: 0.5, status: 'ok', detected: '-' },
    { zone: 'Fontane', leakRate: 3.8, status: 'warning', detected: '12 ore fa' },
  ], []);

  const waterQualityData = useMemo(() => [
    { time: '00:00', ph: 7.2, turbidity: 0.8, chlorine: 0.5 },
    { time: '04:00', ph: 7.1, turbidity: 0.7, chlorine: 0.48 },
    { time: '08:00', ph: 7.3, turbidity: 1.2, chlorine: 0.52 },
    { time: '12:00', ph: 7.4, turbidity: 1.5, chlorine: 0.55 },
    { time: '16:00', ph: 7.2, turbidity: 1.1, chlorine: 0.51 },
    { time: '20:00', ph: 7.1, turbidity: 0.9, chlorine: 0.49 },
  ], []);

  const waterDistributionData = useMemo(() => [
    { name: 'Sanitari', value: 35, color: 'hsl(200, 80%, 50%)' },
    { name: 'HVAC', value: 28, color: 'hsl(200, 60%, 40%)' },
    { name: 'Irrigazione', value: 18, color: 'hsl(200, 70%, 60%)' },
    { name: 'Cucina', value: 12, color: 'hsl(200, 50%, 70%)' },
    { name: 'Altro', value: 7, color: 'hsl(200, 40%, 80%)' },
  ], []);

  // Energy distribution with cumulative kWh values based on time period
  // --- NUOVO CALCOLO: ENERGY BREAKDOWN (Donut Chart) ---
// --- 4. DATI GRAFICO: ENERGY CONSUMPTION BREAKDOWN (Donut Chart) ---
  const energyDistributionData = useMemo(() => {
    const data = energyTimeseriesResp?.data;
    if (!data || !Array.isArray(data) || data.length === 0) {
      if (!energyConsumptionData || energyConsumptionData.length === 0) return [];
      let totalHvac = 0; let totalLighting = 0; let totalPlugs = 0;
      energyConsumptionData.forEach(d => {
        totalHvac += (d.HVAC || 0) * bucketHours;
        totalLighting += (d.Lighting || 0) * bucketHours;
        totalPlugs += (d.Plugs || 0) * bucketHours;
      });
      return [
        { name: 'HVAC', value: Math.round(totalHvac), color: ENERGY_CATEGORY_COLORS.HVAC },
        { name: 'Lighting', value: Math.round(totalLighting), color: ENERGY_CATEGORY_COLORS.Lighting },
        { name: 'Plugs & Loads', value: Math.round(totalPlugs), color: ENERGY_CATEGORY_COLORS.Plugs },
      ];
    }

    let totalGeneral = 0; let totalHVAC = 0; let totalLighting = 0; let totalPlugs = 0; let totalOtherDefined = 0; 
    const deviceTotals = new Map<string, number>();

    data.forEach(d => {
        // 1. EXACT energy metric
        if (d.metric !== 'energy.active_energy') return;

        const info = deviceMap.get(d.device_id);
        if (!info) return;

        // 2. EXCLUDE COMPONENTS
        const category = energyBucket(info.category, info.label);
        if (category === 'component') return;

        // 3. PURE KWH READ
        const kwh = Number(d.value_sum ?? 0);
        if (kwh <= 0 || isNaN(kwh)) return;

        if (category === 'general') totalGeneral += kwh;
        else if (category === 'hvac') totalHVAC += kwh;
        else if (category === 'lighting') totalLighting += kwh;
        else if (category === 'plugs') totalPlugs += kwh;
        else totalOtherDefined += kwh;

        if (category !== 'general') {
             deviceTotals.set(info.label, (deviceTotals.get(info.label) || 0) + kwh);
        }
    });

    const segments = [];

    if (energyViewMode === 'category') {
        // Rule in lib/energyCategories.ts: Other = General − HVAC − Lighting − Plugs.
        // Sub-meters of any other category are part of the general total and
        // stay inside "Other" (they used to be a separate "Other Devices"
        // slice here and nowhere else).
        const subTotal = totalHVAC + totalLighting + totalPlugs;

        if (subTotal === 0 && totalGeneral > 0) {
            segments.push({ name: 'General', value: totalGeneral, color: ENERGY_CATEGORY_COLORS.General }); 
        } 
        else {
            if (totalHVAC > 0) segments.push({ name: 'HVAC', value: totalHVAC, color: ENERGY_CATEGORY_COLORS.HVAC }); 
            if (totalLighting > 0) segments.push({ name: 'Lighting', value: totalLighting, color: ENERGY_CATEGORY_COLORS.Lighting }); 
            if (totalPlugs > 0) segments.push({ name: 'Plugs & Loads', value: totalPlugs, color: ENERGY_CATEGORY_COLORS.Plugs }); 

            const remainder = totalGeneral > 0
              ? otherRemainder(totalGeneral, totalHVAC, totalLighting, totalPlugs)
              : totalOtherDefined;
            if (remainder > 1) {
                 segments.push({ name: 'Other', value: remainder, color: ENERGY_CATEGORY_COLORS.Other }); 
            }
        }
    } else {
        if (deviceTotals.size === 0 && totalGeneral > 0) {
             segments.push({ name: 'General', value: totalGeneral, color: ENERGY_CATEGORY_COLORS.General });
        } else {
            const sortedDevices = Array.from(deviceTotals.entries()).sort((a, b) => b[1] - a[1]);
            sortedDevices.forEach((entry, index) => {
                segments.push({ name: entry[0], value: entry[1], color: FGB_PALETTE[index % FGB_PALETTE.length] });
            });
        }
    }
    return segments;
  }, [energyTimeseriesResp, energyViewMode, deviceMap, FGB_PALETTE]);
 // Totale per il Centro del Donut
  const totalBreakdownKwh = useMemo(() => {
    const data = energyTimeseriesResp?.data || [];
    let generalSum = 0;
    
    data.forEach(d => {
        if (d.metric !== 'energy.active_energy') return;

        const info = deviceMap.get(d.device_id);
        if (!info) return;

        const category = (info.category || '').toLowerCase();
        if (category.includes('component')) return;

        if (category === 'general') {
            const kwh = Number(d.value_sum ?? 0);
            if (!isNaN(kwh)) generalSum += kwh;
        }
    });

    if (generalSum > 0) return generalSum;
    return energyDistributionData.reduce((sum, item) => sum + (item.value || 0), 0);
  }, [energyTimeseriesResp, deviceMap, energyDistributionData]);
  
  // --- NUOVO CALCOLO: DENSITÀ ENERGETICA MEDIA ---
  // --- FIX: DENSITÀ ENERGETICA MEDIA (Logica Somma Pura / Area) ---
  // --- FIX: DENSITÀ ENERGETICA (Variabile: ENERGIA, Operazione: SOMMA) ---
  const densityValue = useMemo(() => {
    const data = energyTimeseriesResp?.data;
    // A real site with no area has no density: it used to be divided by an
    // invented 850 m2 (the phone view never did). Showcase sites keep it.
    const area = Number(project?.area_m2 || (demoProfile ? 850 : 0));
    if (!area || area <= 0) return "—";

    let totalKWh = 0;
    if (Array.isArray(data) && data.length > 0) {
      // sumPointsAsKwh converte ogni punto secondo l'unità della sua metrica:
      // value_sum per i kWh, value_avg × ore del bucket per i kW.
      totalKWh = sumPointsAsKwh(data, bucketHours, (d) => {
        if (deviceMap && deviceMap.size > 0) {
          const info = deviceMap.get(d.device_id);
          return !!info && info.category === 'general';
        }
        return d.metric === 'energy.active_energy' || d.metric === 'energy.power_kw';
      });
    } else if (energyConsumptionData && energyConsumptionData.length > 0) {
      totalKWh = energyConsumptionData.reduce((acc, curr) => {
        return acc + ((curr.HVAC || 0) + (curr.Lighting || 0) + (curr.Plugs || 0)) * bucketHours;
      }, 0);
    }

    return (totalKWh / area).toFixed(1);
  }, [energyTimeseriesResp, project, deviceMap, energyConsumptionData, bucketHours, demoProfile]);
  const siteAreaMissing = !demoProfile && !(Number(project?.area_m2 || 0) > 0);

  const estimatedCostData = useMemo(() => {
    // No configured price, no cost: the card used to fall back to an invented
    // 0.23 EUR/kWh, so 40 real sites out of 43 showed a cost nobody had priced
    // (and the periods table, with no fallback, showed 0.00 for the same site).
    // The FGB showcase sites keep their demo price, as in the periods table.
    const livePrice = Number(liveEnergyPriceEur || (demoProfile ? 0.23 : 0));
    if (!(livePrice > 0)) return null;
    const totalKWh = totalBreakdownKwh > 0
      ? totalBreakdownKwh
      : (energyConsumptionData && energyConsumptionData.length > 0
          ? energyConsumptionData.reduce((acc, curr) => {
              return acc + ((curr.HVAC || 0) + (curr.Lighting || 0) + (curr.Plugs || 0)) * bucketHours;
            }, 0)
          : 0);

    if (totalKWh === 0) return null;
    return {
      totalCost: totalKWh * livePrice,
      totalKwh: totalKWh,
      pricePerKwh: livePrice
    };
  }, [totalBreakdownKwh, liveEnergyPriceEur, energyConsumptionData, bucketHours, demoProfile]);

  const estimatedPricePerKwhDisplay = useMemo(() => {
    if (!estimatedCostData) return null;
    return convert(estimatedCostData.pricePerKwh, 'EUR', displayCurrency) ?? estimatedCostData.pricePerKwh;
  }, [convert, displayCurrency, estimatedCostData]);

  // --- EFFICIENCY: ((current - prev) / prev) * 100 — negative = saving ---
  const efficiencyData = useMemo(() => {
    const sumGeneralKwh = (data: any[] | undefined | null) => {
      if (!data || !Array.isArray(data)) return 0;
      let total = 0;
      data.forEach(d => {
        if (d.metric !== 'energy.active_energy') return;
        const info = deviceMap.get(d.device_id);
        const isGeneral = (info && info.category === 'general') ||
          (!info && (d.metric === 'energy.power_kw' || d.metric === 'energy.active_energy'));
        if (!isGeneral) return;
        total += Number(d.value_sum ?? d.value ?? 0);
      });
      return total;
    };

    const currentKwh = sumGeneralKwh(energyTimeseriesResp?.data);
    const prevKwh = sumGeneralKwh(prevEnergyTimeseriesResp?.data);

    // No consumption in one of the two periods: there is nothing to compare.
    // (This used to return an invented -4%: a made-up saving shown as real.)
    if (prevKwh <= 0 || currentKwh <= 0) {
      return { delta: null as number | null, noData: true };
    }

    // ((curr - prev) / prev) * 100 → negative = saving
    const delta = Math.round(((currentKwh - prevKwh) / prevKwh) * 100);

    return { delta: delta as number | null, noData: false };
  }, [energyTimeseriesResp, prevEnergyTimeseriesResp, deviceMap]);

  // Efficiency comparison subtitle
  const efficiencySubtitle = useMemo(() => {
    if (efficiencyData.noData) {
      return language === 'it' ? 'Dati storici insufficienti' : 'Not enough historical data';
    }
    const labels: Record<string, { en: string; it: string }> = {
      today: { en: 'vs yesterday (same time)', it: 'vs ieri (stessa ora)' },
      week: { en: 'vs prev. week (same days)', it: 'vs sett. prec. (stessi giorni)' },
      month: { en: 'vs previous 30 days', it: 'vs 30 giorni precedenti' },
      mtd: { en: 'vs prev. month (same days)', it: 'vs mese prec. (stessi giorni)' },
      year: { en: 'vs previous 12 months', it: 'vs 12 mesi precedenti' },
      ytd: { en: 'vs last year (YTD)', it: "vs anno prec. (YTD)" },
      custom: { en: 'vs prev. period', it: 'vs periodo prec.' },
    };
    const key = timePeriod as string;
    const l = labels[key] || labels.custom;
    return language === 'it' ? l.it : l.en;
  }, [efficiencyData.noData, timePeriod, language]);

  // --- 5. WIDGET: ENERGY PERIODS (Pivot Table Annuale) ---
  
  // A. Stato per il widget
  const [energyPeriodsYear, setEnergyPeriodsYear] = useState(new Date().getFullYear());
  const [expandedMonths, setExpandedMonths] = useState<string[]>([]); // Array di chiavi "YYYY-MM"

  // B. Fetch Dati Annuali (Granularità Giornaliera per Drill-down)
  // Questa query è indipendente dai filtri globali (timePeriod)
  const { data: periodsResp } = useEnergyTimeseries(
    {
      site_id: project?.siteId,
      start: `${energyPeriodsYear}-01-01T00:00:00.000Z`,
      end: `${energyPeriodsYear}-12-31T23:59:59.999Z`,
      metrics: ['energy.active_energy'],
      bucket: '1d',
    },
    {
      // Fetch solo se siamo nella tab energy
      enabled: !!project?.siteId && activeDashboard === 'energy', 
    }
  );

  // C. Elaborazione Dati (Raggruppamento Mese -> Giorni)
  const energyPeriodsData = useMemo(() => {
    const rawData = periodsResp?.data;
    if (!rawData || !Array.isArray(rawData) || rawData.length === 0) {
      // La serie annuale dimostrativa vale SOLO per i siti vetrina FGB.
      // Un sito reale senza dati non deve mostrare dodici mesi di consumi
      // generati: resta vuoto, e il grafico segnala l'assenza di dati.
      if (!demoProfile) return [];
      const basePower = demoProfile.basePowerKw;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return months.map((m, idx) => {
        const monthNum = String(idx + 1).padStart(2, '0');
        const monthKey = `${energyPeriodsYear}-${monthNum}`;
        const monthLabel = `${m} ${energyPeriodsYear}`;
        const seasonalFactor = 0.85 + Math.sin(((idx - 5) / 12) * Math.PI * 2) * 0.25;
        const totalKwh = Math.round(basePower * 24 * 30 * seasonalFactor);
        const totalCost = Math.round(totalKwh * 0.23);
        const days: any[] = [];
        for (let d = 1; d <= 28; d += 7) {
          const dayNum = String(d).padStart(2, '0');
          const dayKey = `${monthKey}-${dayNum}`;
          const kwh = Math.round(totalKwh / 4);
          days.push({ dayKey, dayLabel: `${dayNum} ${monthLabel}`, kwh, cost: Math.round(kwh * 0.23) });
        }
        return {
          monthKey,
          monthLabel,
          totalKwh,
          totalCost,
          days,
        };
      });
    }

    const fallbackPrice = Number(liveEnergyPriceEur || 0);
    const monthsMap = new Map<string, {
      monthKey: string;     // YYYY-MM per ordinamento
      monthLabel: string;   // "Mar 2025"
      totalKwh: number;
      totalCost: number | null;   // null = no energy price for that period
      days: Map<string, {   // Map per unire eventuali record doppi nello stesso giorno
        dayKey: string;     // YYYY-MM-DD
        dayLabel: string;   // "01 Mar 2025"
        kwh: number;
        cost: number | null;
      }>
    }>();

    const now = new Date();

    rawData.forEach(d => {
      // 1. Filtra solo dispositivi "general" (Main Meter / Totale sito)
      const info = deviceMap.get(d.device_id);
      const isGeneral = (info && info.category === 'general') || !info;
      if (!isGeneral) return;

      // 2. Recupera Valore kWh dal campo value_sum (somma giornaliera da energy_daily)
      const kwh = Number(d.value_sum ?? d.value ?? 0);
      if (kwh <= 0) return; // Ignora zero o negativi

    // 3. Parsing Data
      const ts = d.ts_bucket || d.ts;
      if (!ts) return;
      
      // CRASH FIX: Use safe parseTimestamp
      const date = parseTimestamp(ts);
      if (!date || date > now) return;
      
      const monthKey = date.toISOString().slice(0, 7); // "2025-03"
      const dayKey = date.toISOString().slice(0, 10);  // "2025-03-01"
      // 4. Inizializza Mese se non esiste
      if (!monthsMap.has(monthKey)) {
        monthsMap.set(monthKey, {
          monthKey,
          monthLabel: date.toLocaleDateString('it-IT', { month: 'short', year: 'numeric' }), // "Mar 2025"
          totalKwh: 0,
          totalCost: null,
          days: new Map()
        });
      }
      
      const monthEntry = monthsMap.get(monthKey)!;
      // Usa il prezzo in vigore alla data del consumo (versioned history).
      // Without a price the cost is unknown (shown as a dash), not zero.
      const pricePerKwh = priceAtDate(date) || fallbackPrice;
      const cost = pricePerKwh > 0 ? kwh * pricePerKwh : null;

      // Aggiorna Totali Mese
      monthEntry.totalKwh += kwh;
      if (cost !== null) monthEntry.totalCost = (monthEntry.totalCost ?? 0) + cost;

      // 5. Gestione Giorno (Drill-down)
      if (!monthEntry.days.has(dayKey)) {
        monthEntry.days.set(dayKey, {
          dayKey,
          dayLabel: date.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' }), // "01 Mar 2025"
          kwh: 0,
          cost: null
        });
      }
      const dayEntry = monthEntry.days.get(dayKey)!;
      dayEntry.kwh += kwh;
      if (cost !== null) dayEntry.cost = (dayEntry.cost ?? 0) + cost;
    });

    // 6. Trasformazione in Array e Ordinamento
    return Array.from(monthsMap.values())
      .sort((a, b) => a.monthKey.localeCompare(b.monthKey)) // Ascendente Gen -> Dic
      .map(m => ({
        ...m,
        // Converti map giorni in array ordinato
        days: Array.from(m.days.values()).sort((a, b) => a.dayKey.localeCompare(b.dayKey))
      }));

  }, [periodsResp, deviceMap, liveEnergyPriceEur, priceAtDate]);

  // Helper per espandere/collassare
  const togglePeriodExpand = (monthKey: string) => {
    setExpandedMonths(prev => 
      prev.includes(monthKey) ? prev.filter(k => k !== monthKey) : [...prev, monthKey]
    );
  };

// --- 6. WIDGET: HEATMAP (Matrice Temporale Dinamica) ---

  // ✅ FIX: Selezione ESCLUSIVA dei device con category='general'
  // Solo i meter principali (PAN12 fisici) del sito, NO Virtual Meter per evitare doppi conteggi
  const heatmapDeviceIds = useMemo(() => {
    if (!siteDevices || siteDevices.length === 0) return [];

    // 1) SOLO device con category = 'general' (esclude Virtual Meter e sotto-circuiti)
    const generals = siteDevices.filter(
      (d) => (d.category || '').toLowerCase() === 'general'
    );
    if (generals.length > 0) return generals.map((d) => d.id);

    // 2) Fallback: qualunque device energia
    const anyEnergy = siteDevices.filter((d) => ENERGY_DEVICE_TYPES.includes(d.device_type));
    return anyEnergy.map((d) => d.id);
  }, [siteDevices, ENERGY_DEVICE_TYPES]);

  // ✅ HEATMAP RANGE + BUCKET (solo per il widget heatmap)
  const heatmapConfig = useMemo(() => {
    const now = new Date();

    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
    const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

    const startOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
    const endOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);

    const startOfYear = (d: Date) => new Date(d.getFullYear(), 0, 1, 0, 0, 0, 0);
    const endOfYear = (d: Date) => new Date(d.getFullYear(), 11, 31, 23, 59, 59, 999);

    let start: Date;
    let end: Date;
    let isDaily = false;

    if (timePeriod === 'custom' && dateRange) {
      start = dateRange.from;
      end = dateRange.to;
      const days = (end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000);
      isDaily = days > 45;
    } else if (timePeriod === 'today') {
      start = startOfDay(now);
      end = endOfDay(now);
    } else if (timePeriod === 'week') {
      const s = startOfDay(new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000));
      start = s;
      end = endOfDay(now);
    } else if (timePeriod === 'month') {
      // Ultimi 30 giorni rolling
      start = startOfDay(new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000));
      end = endOfDay(now);
    } else if (timePeriod === 'mtd') {
      // Mese corrente: dal 1° del mese ad oggi
      start = startOfMonth(now);
      end = endOfDay(now);
    } else if (timePeriod === 'ytd') {
      // Anno corrente: dal 1° gennaio ad oggi
      start = startOfYear(now);
      end = endOfDay(now);
      isDaily = true;
    } else {
      // year = ultimi 12 mesi rolling
      const s = new Date(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0);
      start = s;
      end = endOfDay(now);
      isDaily = true;
    }

    const bucket: '15m' | '1h' | '1d' = isDaily ? '1d' : '1h';
    const force_table: 'hourly' | 'daily' = isDaily ? 'daily' : 'hourly';
    return { start, end, bucket, force_table, isDaily };
  }, [timePeriod, dateRange?.from?.getTime(), dateRange?.to?.getTime()]);

  // Query energy.power_kw (kW) from the correct source table
  // power_kw has continuous hourly data; active_energy is sparse
  // For 1h bucket: avg kW ≈ kWh consumed in that hour
  const { data: heatmapResp } = useEnergyTimeseries(
    {
      device_ids: heatmapDeviceIds.length > 0 ? heatmapDeviceIds : undefined,
      site_id: project?.siteId,
      start: heatmapConfig.start.toISOString(),
      end: heatmapConfig.end.toISOString(),
      metrics: ['energy.power_kw'],
      bucket: heatmapConfig.bucket,
      force_table: heatmapConfig.force_table,
    },
    {
      enabled: heatmapDeviceIds.length > 0 && activeDashboard === 'energy',
    }
  );

  // B. Elaborazione Dati a Matrice (timezone-aware)
  const heatmapGrid = useMemo(() => {
    const rawData = heatmapResp?.data || [];
    const isYearView = heatmapConfig.isDaily;
    const tz = resolveTimezone(siteTimezone);

    // Step 1: Aggregate all points by (device, hourBucket/dayBucket) → sum kWh
    // This handles sub-hourly data (e.g., 30min records) by summing into the hour bucket
    const bucketMap = new Map<string, number>();

    rawData.forEach((d) => {
      // For power_kw: value_avg (kW) ≈ kWh consumed in 1h bucket
      // Sum across all general devices to get total site consumption per hour
      const val = Number(d.value_avg ?? d.value ?? 0);
      if (!Number.isFinite(val) || val <= 0) return;

      const parsed = parseTimestamp(d.ts_bucket || d.ts);
      if (!parsed) return;
      if (parsed > new Date()) return; // discard future timestamps

      const p = getPartsInTz(parsed, tz);

      // Build a unique bucket key per cell using site-local time
      let bucketKey: string;
      if (isYearView) {
        // Daily granularity: cell = month-year(col) × day(row)
        const monthKey = `${p.year}-${String(p.month).padStart(2, '0')}`;
        bucketKey = `${p.day}_${monthKey}`;
      } else {
        // Hourly granularity: cell = date(col) × hour(row)
        const dateKey = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
        bucketKey = `${p.hour}_${dateKey}`; // row=hour(0-23), col=dateKey
      }

      // Sum across all devices and sub-bucket records for the same cell
      bucketMap.set(bucketKey, (bucketMap.get(bucketKey) || 0) + val);
    });

    // Idem per la heatmap: si popola con valori dimostrativi solo sui siti
    // vetrina. Altrove la mappa resta vuota e le celle non riportano valori.
    if (bucketMap.size === 0 && demoProfile) {
      const basePower = demoProfile.basePowerKw;
      const dayMs = 24 * 60 * 60 * 1000;
      const cursor = new Date(heatmapConfig.start.getTime());
      const maxDays = 31;
      let dayCount = 0;
      while (cursor <= heatmapConfig.end && dayCount < maxDays) {
        const cp = getPartsInTz(cursor, tz);
        const dateKey = `${cp.year}-${String(cp.month).padStart(2, '0')}-${String(cp.day).padStart(2, '0')}`;
        for (let h = 0; h < 24; h++) {
          const { occupancy } = getDiurnalFactor(new Date(cp.year, cp.month - 1, cp.day, h));
          const val = Math.round(basePower * (0.2 + occupancy * 0.9 + (seededRandom(h * 17 + cp.day * 13) * 0.2)));
          bucketMap.set(`${h}_${dateKey}`, val);
        }
        cursor.setTime(cursor.getTime() + dayMs);
        dayCount++;
      }
    }

    // Step 2: Quantile-based color scale
    const values = Array.from(bucketMap.values()).filter((v) => v > 0).sort((a, b) => a - b);
    const minVal = values.length ? values[0] : 0;
    const maxVal = values.length ? values[values.length - 1] : 0;

    const quantile = (pct: number) => {
      if (!values.length) return 0;
      const idx = Math.min(values.length - 1, Math.max(0, Math.floor((values.length - 1) * pct)));
      return values[idx];
    };

    const scale = {
      min: minVal,
      max: maxVal,
      t1: quantile(0.2),
      t2: quantile(0.4),
      t3: quantile(0.6),
      t4: quantile(0.8),
    };

    // Step 3: Build rows/cols axes
    let rows: number[] = [];
    let cols: { key: string; label: string }[] = [];

    if (isYearView) {
      rows = Array.from({ length: 31 }, (_, i) => i + 1); // days 1-31
      // Build month columns from start to end (handles year, ytd, custom-daily)
      cols = [];
      const startMonth = new Date(
        heatmapConfig.start.getFullYear(),
        heatmapConfig.start.getMonth(),
        1
      );
      const endMonth = new Date(
        heatmapConfig.end.getFullYear(),
        heatmapConfig.end.getMonth(),
        1
      );
      const cursor = new Date(startMonth);
      while (cursor <= endMonth) {
        const y = cursor.getFullYear();
        const m = cursor.getMonth() + 1;
        const key = `${y}-${String(m).padStart(2, '0')}`;
        const monthLabel = cursor
          .toLocaleDateString('en-US', { month: 'short' })
          .toUpperCase();
        // Include year suffix when spanning multiple years
        const label =
          startMonth.getFullYear() !== endMonth.getFullYear()
            ? `${monthLabel} ${String(y).slice(-2)}`
            : monthLabel;
        cols.push({ key, label });
        cursor.setMonth(cursor.getMonth() + 1);
      }
    } else {
      rows = Array.from({ length: 24 }, (_, i) => i); // hours 0-23

      // Generate columns from start to end using site timezone
      const dayMs = 24 * 60 * 60 * 1000;
      const cursor = new Date(heatmapConfig.start.getTime());
      while (cursor <= heatmapConfig.end) {
        const cp = getPartsInTz(cursor, tz);
        const dateKey = `${cp.year}-${String(cp.month).padStart(2, '0')}-${String(cp.day).padStart(2, '0')}`;
        cols.push({
          key: dateKey,
          label: `${String(cp.day).padStart(2, '0')}/${String(cp.month).padStart(2, '0')}`,
        });
        cursor.setTime(cursor.getTime() + dayMs);
      }
    }

    return { rows, cols, valueMap: bucketMap, scale, isYearView };
  }, [heatmapResp, timePeriod, heatmapConfig, siteTimezone]);

  const heatmapLegendColors = useMemo(
    () => [
      'hsl(var(--heatmap-1))',
      'hsl(var(--heatmap-2))',
      'hsl(var(--heatmap-3))',
      'hsl(var(--heatmap-4))',
      'hsl(var(--heatmap-5))',
    ],
    []
  );

  // C. Helper Colore (Scala per-store: quantili + fallback)
  const getHeatmapColor = useCallback(
    (val: number, scale: { min: number; max: number; t1: number; t2: number; t3: number; t4: number }) => {
      if (!val || val <= 0 || !Number.isFinite(val)) return 'hsl(var(--heatmap-empty))';

      // Caso “piatto”: tutti i valori identici -> usa un tono medio (non rosso)
      if (scale.max > 0 && scale.max === scale.min) return 'hsl(var(--heatmap-3))';

      if (val <= scale.t1) return 'hsl(var(--heatmap-1))';
      if (val <= scale.t2) return 'hsl(var(--heatmap-2))';
      if (val <= scale.t3) return 'hsl(var(--heatmap-3))';
      if (val <= scale.t4) return 'hsl(var(--heatmap-4))';
      return 'hsl(var(--heatmap-5))';
    },
    []
  );

  // --- 7. WIDGET: ACTUAL VS AVERAGE (Grafico Linee Comparativo) ---

  // Peer REALI (aggregati anonimi dei siti con stessa typology, via RPC) ed
  // EUI target inserito dall'admin: sostituiscono la vecchia simulazione
  // (actual * 0.9 + rumore) che mostrava ai clienti confronti inventati.
  const { data: peerDensity } = usePeerEnergyDensity(project?.siteId, timePeriod, dateRange);
  const { data: euiTargetAnnual } = useSiteEuiTarget(project?.siteId);

  const actualVsAverageData = useMemo(() => {
    const rawData = energyTimeseriesResp?.data || [];
    const area = Number(project?.area_m2 || 0);
    const effectiveArea = area > 0 ? area : (project?.area_m2 || 850);
    if (rawData.length === 0 && energyConsumptionData && energyConsumptionData.length > 0) {
      // Ramo DEMO (siti showcase FGB, dove il finto e' ammesso): peer e
      // benchmark derivati dall'actual. Le chiavi ora combaciano con le
      // serie del grafico (prima peerAverage/peerMin non renderizzavano e il
      // banner usciva "NaN% undefined" per il summary senza diffPct/status).
      const chartData = energyConsumptionData.map(d => {
        const totalKw = (d.HVAC || 0) + (d.Lighting || 0) + (d.Plugs || 0);
        const kwh = totalKw * bucketHours;
        const actualDensity = kwh / effectiveArea;
        const peerAverage = Number((actualDensity * 0.92).toFixed(3));
        const peerMin = Number((peerAverage * 0.75).toFixed(3));
        const peerMax = Number((peerAverage * 1.25).toFixed(3));
        const benchmark = Number((peerAverage * 1.10).toFixed(3));
        return {
          ts: d.ts,
          tsLabel: d.label,
          actual: Number(actualDensity.toFixed(3)),
          average: peerAverage,
          range: [peerMin, peerMax],
          benchmark,
        };
      });
      const totA = chartData.reduce((acc, cur) => acc + cur.actual, 0);
      const totP = chartData.reduce((acc, cur) => acc + cur.average, 0);
      const diffPct = totP > 0 ? ((totA / totP) - 1) * 100 : 0;
      const status: 'above' | 'below' | 'line' = diffPct > 0.5 ? 'above' : diffPct < -0.5 ? 'below' : 'line';
      return {
        data: chartData,
        summary: { diffPct, status, totalActual: totA, totalAverage: totP },
        hasPeer: true,
        peerCount: 0,
        hasBenchmark: true,
        missingArea: false,
      };
    }

    if (rawData.length === 0) return { data: [], summary: null, hasPeer: false, peerCount: 0, hasBenchmark: false, missingArea: false };

    // A real site with no area has no kWh/m2: dividing by 0 gave Infinity on
    // every point and Recharts drew an empty, unexplained chart. Say what is
    // missing instead (the comparable stores are usually already there).
    if (!(area > 0)) {
      return { data: [], summary: null, hasPeer: false, peerCount: peerDensity?.peerCount ?? 0, hasBenchmark: false, missingArea: true };
    }

    // 1. Raggruppa i dati in base al bucket temporale corrente
    // (Anno -> Mesi, Mese -> Giorni, Giorno -> Ore)
    const groupedMap = new Map<string, {
      ts: string;
      tsLabel: string;
      kwhActual: number;
      count: number;
    }>();

    // Determina il formato della data per l'asse X
    const isYear = timePeriod === 'year';
    const isToday = timePeriod === 'today';
    // Se "today", i dati raw sono 15min, ma il grafico vuole granularità oraria
    
    rawData.forEach(d => {
        // Filtra solo General
        const info = deviceMap.get(d.device_id);
        const isGeneral = (info && info.category === 'general') || 
                          (!info && (d.metric === 'energy.power_kw' || d.metric === 'energy.active_energy'));
        if (!isGeneral) return;

        // Usa value_sum (energia)
        const val = Number(d.value_sum ?? d.value ?? 0);
        if (val <= 0) return;

        const date = new Date(d.ts_bucket || d.ts);
        const siteTz = resolveTimezone(siteTimezone);
        const p = getPartsInTz(date, siteTz);
        let key: string;
        let label: string;

        if (isYear) {
            key = `${p.year}-${String(p.month).padStart(2,'0')}`; // YYYY-MM
            label = formatChartLabel(date, '1d', siteTz);
        } else if (isToday) {
            const h = String(p.hour).padStart(2, '0');
            key = `${p.year}-${String(p.month).padStart(2,'0')}-${String(p.day).padStart(2,'0')}T${h}`; 
            label = `${h}:00`;
        } else {
            key = `${p.year}-${String(p.month).padStart(2,'0')}-${String(p.day).padStart(2,'0')}`;
            label = `${String(p.day).padStart(2,'0')}/${String(p.month).padStart(2,'0')}`;
        }

        if (!groupedMap.has(key)) {
            groupedMap.set(key, { ts: key, tsLabel: label, kwhActual: 0, count: 0 });
        }
        const entry = groupedMap.get(key)!;
        entry.kwhActual += val;
        entry.count++;
    });

    // 2. Costruisci array e calcola metriche derivate (Avg, Benchmark)
    const chartData = Array.from(groupedMap.values())
        .sort((a, b) => a.ts.localeCompare(b.ts))
        .map(item => {
            const actualDensity = item.kwhActual / area;

            // Peer REALI dal RPC get_peer_energy_density (aggregati anonimi
            // dei siti con stessa typology). Chiavi bucket: 'YYYY-MM' per
            // anno, 'HH' per oggi (profilo orario locale dei peer),
            // 'YYYY-MM-DD' altrimenti. Bucket senza almeno 3 peer: assente.
            const peerKey = isToday ? item.ts.slice(-2) : item.ts;
            const peer = peerDensity?.byBucket.get(peerKey);

            // Benchmark: EUI target annuo inserito nei settings, scalato
            // sulla larghezza del bucket. Nessun target salvato = nessuna linea.
            const benchmark = euiTargetAnnual != null
                ? (isYear ? euiTargetAnnual / 12 : isToday ? euiTargetAnnual / 8760 : euiTargetAnnual / 365)
                : undefined;

            return {
                ...item,
                actual: actualDensity,
                average: peer?.avg,
                // Per l'area range chart (Recharts usa range area [min, max])
                range: peer ? [peer.min, peer.max] : undefined,
                benchmark
            };
        });

    // 3. Sommario per il banner: solo sui bucket con una media peer reale
    const paired = chartData.filter(c => typeof c.average === 'number');
    const totalActual = paired.reduce((acc, cur) => acc + cur.actual, 0);
    const totalAverage = paired.reduce((acc, cur) => acc + (cur.average as number), 0);

    let summary: { diffPct: number; status: 'above' | 'below' | 'line'; totalActual: number; totalAverage: number } | null = null;
    if (paired.length > 0 && totalAverage > 0) {
        const diffPct = ((totalActual / totalAverage) - 1) * 100;
        const status: 'above' | 'below' | 'line' = diffPct > 0.5 ? 'above' : diffPct < -0.5 ? 'below' : 'line';
        summary = { diffPct, status, totalActual, totalAverage };
    }

    return {
        data: chartData,
        summary,
        hasPeer: paired.length > 0,
        peerCount: peerDensity?.peerCount ?? 0,
        hasBenchmark: euiTargetAnnual != null,
        missingArea: false
    };
  }, [energyTimeseriesResp, project, timePeriod, deviceMap, siteTimezone, peerDensity, euiTargetAnnual]);

  // --- 8. WIDGET: POWER CONSUMPTION (Real-time Donut kW) ---
  // Uses shared hook energyPowerBreakdown (from useEnergyPowerByCategory)

  // A. Combine real-time power latest and period averages
  const activePowerBreakdown = useMemo<any>(() => {
    const isToday = timePeriod === 'today';
    const rawBreakdown: any = isToday ? energyPowerBreakdown : (energyPeriodAverages || energyPowerBreakdown);

    if (isToday && isSimulationMode && hasOnlyGeneralMeters && rawBreakdown.totalGeneral !== undefined) {
      let pct = { hvac_pct: 0.40, lighting_pct: 0.25, plugs_pct: 0.20, other_pct: 0.15 };
      if (benchmarkMatrix && benchmarkMatrix.length > 0 && rawBreakdown.lastUpdate) {
        try {
          const siteTz = resolveTimezone(siteTimezone);
          const dateObj = new Date(rawBreakdown.lastUpdate);
          if (!isNaN(dateObj.getTime())) {
            const p = getPartsInTz(dateObj, siteTz);
            const isWeekend = p.weekday === 'Sat' || p.weekday === 'Sun';
            const dayType = isWeekend ? 'weekend' : 'weekday';
            
            const lat = project?.lat ?? 45.0;
            const isSouthern = lat < 0;
            const isEquatorial = Math.abs(lat) <= 15;

            // 1. Latitude-Aware Hemisphere Phase Shift Month
            let queryMonth = p.month;
            if (isSouthern) {
              queryMonth = p.month + 6;
              if (queryMonth > 12) queryMonth -= 12;
            }

            const found = benchmarkMatrix.find(row => 
              Number(row.month_num) === queryMonth && 
              Number(row.hour_num) === p.hour && 
              row.day_type === dayType
            );

            // 2. Seasonal Daylight Factor (only applicable to offices with natural light access)
            let daylightFactor = 1.0;
            const isOffice = siteTypology === 'office' || siteTypology === 'office+retail';
            
            if (isOffice) {
              const hNoon = 13.0; // Solar noon
              const wDaylight = 5.0 + 1.5 * Math.sin(((queryMonth - 4) * Math.PI) / 6);
              const hourDiff = Math.abs(p.hour - hNoon);
              
              if (hourDiff < wDaylight) {
                const intensity = Math.cos((hourDiff * Math.PI) / (2 * wDaylight));
                daylightFactor = 1.0 - 0.40 * intensity;
              }
            }

            // 3. Real-time temperature & humidity HVAC weather scaling
            const weatherPoint = findClosestWeather(dateObj);
            let weatherFactor = 1.0;

            if (weatherPoint.temp !== null) {
              const temp = weatherPoint.temp;
              const humidity = weatherPoint.humidity ?? 50.0;
              let coolingStress = 0;
              let heatingStress = 0;

              if (temp > 22.0) {
                coolingStress = (temp - 22.0) * (1.0 + Math.max(0, humidity - 50.0) / 100.0);
              } else if (temp < 18.0) {
                heatingStress = 18.0 - temp;
              }

              if (isEquatorial) {
                coolingStress = 5.0;
                heatingStress = 0;
              }

              weatherFactor = 1.0 + 0.08 * coolingStress + 0.08 * heatingStress;
            }

            let baseHvac = 0.40, baseLighting = 0.25, basePlugs = 0.20, baseOther = 0.15;
            if (found) {
              baseHvac = Number(found.hvac_pct);
              baseLighting = Number(found.lighting_pct);
              basePlugs = Number(found.plugs_pct);
              baseOther = Number(found.other_pct);
            }

            const rawHvac = baseHvac * weatherFactor;
            const rawLighting = baseLighting * daylightFactor;
            const rawPlugs = basePlugs;
            const rawOther = baseOther;

            // 4. Dynamic Normalization (Ensuring sum equals exactly 1.000)
            const totalRaw = rawHvac + rawLighting + rawPlugs + rawOther;
            pct = {
              hvac_pct: Number((rawHvac / totalRaw).toFixed(3)),
              lighting_pct: Number((rawLighting / totalRaw).toFixed(3)),
              plugs_pct: Number((rawPlugs / totalRaw).toFixed(3)),
              other_pct: Number((1.000 - (Number((rawHvac / totalRaw).toFixed(3)) + Number((rawLighting / totalRaw).toFixed(3)) + Number((rawPlugs / totalRaw).toFixed(3)))).toFixed(3))
            };
          }
        } catch (e) {
          console.error("Failed to calculate virtual split from benchmark matrix in activePowerBreakdown:", e);
        }
      }
      
      const totalGeneral = rawBreakdown.totalGeneral;
      return {
        ...rawBreakdown,
        hvac: totalGeneral * pct.hvac_pct,
        lighting: totalGeneral * pct.lighting_pct,
        plugs: totalGeneral * pct.plugs_pct,
        other: totalGeneral * pct.other_pct,
        isRealData: true,
        isSimulated: true
      };
    }

    return rawBreakdown;
  }, [timePeriod, energyPowerBreakdown, energyPeriodAverages, isSimulationMode, hasOnlyGeneralMeters, benchmarkMatrix, siteTimezone, project?.lat, findClosestWeather]);

  // B. Elaborazione Dati per il Donut Chart
  const powerDistributionData = useMemo(() => {
    const bp = activePowerBreakdown;
    if (!bp.isRealData && !bp.isStale) return [];

    const segments: { name: string; value: number; color: string }[] = [];
    const isSim = (bp as any).isSimulated || (isSimulationMode && hasOnlyGeneralMeters);

    if (energyViewMode === 'category') {
      const hasSubMeters = (bp.hvac !== undefined || bp.lighting !== undefined || bp.plugs !== undefined);
      
      if (!hasSubMeters && bp.totalGeneral !== undefined) {
        segments.push({ name: isSim ? 'General (simulated)' : 'General', value: bp.totalGeneral, color: ENERGY_CATEGORY_COLORS.General });
      } else {
        if (bp.hvac !== undefined && bp.hvac > 0) segments.push({ name: isSim ? 'HVAC (simulated)' : 'HVAC', value: bp.hvac, color: ENERGY_CATEGORY_COLORS.HVAC });
        if (bp.lighting !== undefined && bp.lighting > 0) segments.push({ name: isSim ? 'Lighting (simulated)' : 'Lighting', value: bp.lighting, color: ENERGY_CATEGORY_COLORS.Lighting });
        if (bp.plugs !== undefined && bp.plugs > 0) segments.push({ name: isSim ? 'Plugs & Loads (simulated)' : 'Plugs & Loads', value: bp.plugs, color: ENERGY_CATEGORY_COLORS.Plugs });
        if (bp.other !== undefined && bp.other > 0.1) segments.push({ name: isSim ? 'Other (simulated)' : 'Other', value: bp.other, color: ENERGY_CATEGORY_COLORS.Other });
      }
    } else {
      // Vista Device
      if (!bp.deviceBreakdown || bp.deviceBreakdown.size === 0) {
        if (bp.totalGeneral !== undefined) {
          segments.push({ name: isSim ? 'General (simulated)' : 'General', value: bp.totalGeneral, color: ENERGY_CATEGORY_COLORS.General });
        }
      } else {
        const entries = (Array.from(bp.deviceBreakdown.values()) as { label: string; category: string; value: number }[])
          .filter(d => d.category !== 'general')
          .sort((a, b) => b.value - a.value);
        entries.forEach((entry, index) => {
          segments.push({
            name: isSim ? `${entry.label} (simulated)` : entry.label,
            value: entry.value,
            color: FGB_PALETTE[index % FGB_PALETTE.length]
          });
        });
      }
    }
    return segments;
  }, [activePowerBreakdown, energyViewMode, FGB_PALETTE, isSimulationMode, hasOnlyGeneralMeters]);

  // C. Calcolo Totale KW (Centro del Donut)
  const totalPowerKw = useMemo(() => {
    return activePowerBreakdown.totalGeneral ?? 0;
  }, [activePowerBreakdown]);

  // --- 9. WIDGET: DEVICES CONSUMPTION (Stacked Bar Chart) ---
  const deviceConsumptionData = useMemo(() => {
    const rawData = energyTimeseriesResp?.data;
    if (!rawData || !Array.isArray(rawData)) return { data: [], keys: [] };

    // 1. Raggruppa per Bucket Temporale (X-Axis)
    const grouped = new Map<string, any>();
    const foundKeys = new Set<string>(); // Tracciamo le chiavi trovate (hvac, lighting, device_X...)

    // Energy rows only. With no metric filter the kW rows, the CO2 rows and the
    // temperatures were stacked together with the kWh, under a kWh label.
    // (Kept as it was only for a site that has no energy rows at all.)
    const hasEnergyRows = rawData.some(d => d.metric === 'energy.active_energy');

    rawData.forEach(d => {
        if (hasEnergyRows && d.metric !== 'energy.active_energy') return;
        const val = Number(d.value_sum ?? d.value ?? 0);
        if (val <= 0) return;

        // Determina il Bucket (X-Axis)
        const date = new Date(d.ts_bucket || d.ts);
        const siteTz = resolveTimezone(siteTimezone);
        const p = getPartsInTz(date, siteTz);
        let timeKey = '';
        let label = '';

        const dd = String(p.day).padStart(2, '0');
        const mm = String(p.month).padStart(2, '0');
        const hh = String(p.hour).padStart(2, '0');
        const mi = String(p.minute).padStart(2, '0');

        if (timePeriod === 'year') {
             timeKey = `${p.year}-${mm}`;
             label = `${dd}/${mm}`;
        } else if (timePeriod === 'today' || timeRange.bucket === '1h') {
             timeKey = `${p.year}-${mm}-${dd}T${hh}`;
             // Store full info; formatting happens in tick renderer
             label = `${dd}/${mm} ${hh}:${mi}`;
        } else {
             timeKey = `${p.year}-${mm}-${dd}`;
             label = `${dd}/${mm}`;
        }

        if (!grouped.has(timeKey)) {
            grouped.set(timeKey, { label, timestamp: date.getTime(), _general: 0 });
        }
        const entry = grouped.get(timeKey);

        // Determina la Chiave dello Stack (Stack Key)
        const info = deviceMap.get(d.device_id);
        const isGeneral = info?.category === 'general';

     if (isGeneral) {
            entry._general += val;
        } else {
           let stackKey = 'Other';
        
        if (energyViewMode === 'category') {
            // A device we know nothing about cannot be given a category.
            if (!info) return;
            const bucket = energyBucket(info.category, info.label);

            // Skip components completely in Category view
            if (bucket === 'component') return;

            if (bucket === 'hvac') stackKey = 'HVAC';
            else if (bucket === 'lighting') stackKey = 'Lighting';
            else if (bucket === 'plugs') stackKey = 'Plugs';
            else {
              // Any other sub-meter is part of the general total: it is not a
              // bar of its own, it ends up in "Other" (computed below).
              entry._unknown = (entry._unknown || 0) + val;
              return;
            }
        } else {
            // Vista Device: usa il nome del device
            stackKey = info?.label || d.device_id;
        }
            
            // Arrotonda e somma
            foundKeys.add(stackKey);
            entry[stackKey] = (entry[stackKey] || 0) + val;
        }
    });

    // 2. Post-processing: Fallback Generale vs Stack
    const finalData = Array.from(grouped.values())
        .sort((a, b) => a.timestamp - b.timestamp)
        .map(entry => {
            // Calcola somma stack (escluso _general)
            const stackSum = Object.keys(entry)
                .filter(k => k !== 'label' && k !== 'timestamp' && k !== '_general' && k !== '_unknown')
                .reduce((sum, k) => sum + (entry[k] || 0), 0);

            // "Other" (rule in lib/energyCategories.ts): what the general meter
            // measures beyond HVAC, Lighting and Plugs. It used to be only the
            // sum of the leftover sub-meters, so the bars stopped at the
            // sub-meters and the rest of the building was not drawn at all.
            if (energyViewMode === 'category') {
                const other = entry._general > 0
                    ? Math.max(0, entry._general - stackSum)
                    : (entry._unknown || 0);
                if (stackSum > 0 || (entry._general <= 0 && other > 0)) {
                    const { _general, _unknown, timestamp, ...rest } = entry;
                    if (other > 0) { rest.Other = other; foundKeys.add('Other'); }
                    return rest;
                }
            }

            // LOGICA DI VISUALIZZAZIONE:
            // Se ho stack (stackSum > 0), mostro quello e ignoro il generale (per evitare duplicati visivi).
            // Se NON ho stack ma ho il generale, mostro il generale come colonna unica.
            
            if (stackSum > 0) {
                // Ho dettagli: ritorno solo i dettagli
                const { _general, timestamp, ...rest } = entry;
                return rest;
            } else if (entry._general > 0) {
                // Ho solo generale: ritorno generale
                foundKeys.add('General');
                return { label: entry.label, General: entry._general };
            }
            return null; // Skip empty buckets
        })
        .filter(Boolean); // Rimuovi null

    // Ordina le chiavi per avere un ordine di stack coerente (es. HVAC sempre sotto)
    const sortedKeys = Array.from(foundKeys).sort();

    return { data: finalData, keys: sortedKeys };
  }, [energyTimeseriesResp, energyViewMode, deviceMap, timePeriod, timeRange.bucket, siteTimezone]);

  // Helper per colori barre (Category o Device palette)
  const getBarColor = (key: string, index: number) => {
      if (key === 'General') return ENERGY_CATEGORY_COLORS.General;
      if (key === 'HVAC') return ENERGY_CATEGORY_COLORS.HVAC;
      if (key === 'Lighting') return ENERGY_CATEGORY_COLORS.Lighting;
      if (key === 'Plugs') return ENERGY_CATEGORY_COLORS.Plugs;
      if (key === 'Other') return ENERGY_CATEGORY_COLORS.Other;
      
      // Fallback per Devices View (cicla palette)
      return FGB_PALETTE[index % FGB_PALETTE.length];
  };

  // --- 10. WIDGET: CARBON FOOTPRINT (Multi-Horizon CO2 Analysis) ---
  
  // A. Configurazione Query Estesa (Serve più storico per i confronti)
  const carbonConfig = useMemo(() => {
    const now = new Date();
    // Default: fine oggi
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    let start = new Date();
    let bucket = '1d';

    // Determina quanto storico scaricare in base alla vista
    if (timePeriod === 'year') {
        // Scarica ultimi 3 anni per confronto annuale
        start = new Date(now.getFullYear() - 2, 0, 1); 
        bucket = '1M'; // Granularità Mensile
    } else if (timePeriod === 'month') {
        // Scarica ultimi 6 mesi per confronto mensile
        start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
        bucket = '1d'; // Granularità Giornaliera (aggregata poi a settimane)
    } else if (timePeriod === 'week') {
        // Scarica ultimo mese intero per confronto settimane
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        bucket = '1d'; 
    } else {
        // Giorno: scarica ultima settimana
        start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        bucket = '1h';
    }
    return { start, end, bucket };
  }, [timePeriod]);

  // B. Fetch Dati CO2
  const { data: carbonResp } = useEnergyTimeseries({
      site_id: project?.siteId,
      start: carbonConfig.start.toISOString(),
      end: carbonConfig.end.toISOString(),
      metrics: ['energy.active_energy'], // Useremo questo * EF
      bucket: carbonConfig.bucket,
  }, { enabled: !!project?.siteId && activeDashboard === 'energy' });

  // C. Elaborazione Pivot (Il cuore del widget)
  const carbonChartData = useMemo(() => {
      const rawData = carbonResp?.data || [];
      const EF = CO2_EMISSION_FACTOR;

      const pivotMap = new Map<string, any>();
      const seriesSet = new Set<string>();
      // Prima occorrenza temporale di ogni serie: serve per ordinare le
      // barre cronologicamente (l'ordine alfabetico dava Jul, Jun, Mar, May)
      const seriesFirstTs = new Map<string, number>();

      // Helper: Definizione settimana del mese (W1..W5 standard)
      const getMonthWeek = (d: Date) => {
          const day = d.getDate();
          if (day <= 7) return 'W1';
          if (day <= 14) return 'W2';
          if (day <= 21) return 'W3';
          if (day <= 28) return 'W4';
          return 'W5';
      };

      rawData.forEach(d => {
          const valKwh = Number(d.value_sum ?? d.value ?? 0);
          if (valKwh <= 0) return;
          const co2 = valKwh * EF;
          const date = new Date(d.ts_bucket || d.ts);

          let bucketKey = ''; // Asse X
          let seriesKey = ''; // Legenda (Barre)

          if (timePeriod === 'year') {
              // X: Mese (Jan, Feb...), Series: Anno (2024, 2025)
              bucketKey = date.toLocaleDateString('en-US', { month: 'short' }); // "Jan"
              seriesKey = date.getFullYear().toString(); // "2025"
          } 
          else if (timePeriod === 'month') {
              // X: Settimana (W1..W5), Series: Mese (Jun, Jul...)
              bucketKey = getMonthWeek(date);
              seriesKey = date.toLocaleDateString('en-US', { month: 'short' }); // "Mar"
          } 
          else if (timePeriod === 'week') {
              // X: Giorno Week (Mon..Sun), Series: Settimana (W1..W5)
              bucketKey = date.toLocaleDateString('en-US', { weekday: 'short' }); // "Mon"
              seriesKey = getMonthWeek(date); // "W1"
          } 
          else {
              // Day: X: Ora, Series: "Today"
              bucketKey = `${date.getHours()}:00`;
              seriesKey = 'Today';
          }

          if (!pivotMap.has(bucketKey)) {
              pivotMap.set(bucketKey, { bucket: bucketKey });
          }
          const entry = pivotMap.get(bucketKey);
          entry[seriesKey] = (entry[seriesKey] || 0) + co2;
          seriesSet.add(seriesKey);
          const t = date.getTime();
          if (!seriesFirstTs.has(seriesKey) || t < seriesFirstTs.get(seriesKey)!) {
              seriesFirstTs.set(seriesKey, t);
          }
      });

      // Ordinamento Buckets (Custom Sort per ogni vista)
      const sortedData = Array.from(pivotMap.values());
      const monthOrder = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const weekOrder = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
      const wOrder = ['W1','W2','W3','W4','W5'];

      if (timePeriod === 'year') {
          sortedData.sort((a,b) => monthOrder.indexOf(a.bucket) - monthOrder.indexOf(b.bucket));
      } else if (timePeriod === 'month') {
          sortedData.sort((a,b) => wOrder.indexOf(a.bucket) - wOrder.indexOf(b.bucket));
      } else if (timePeriod === 'week') {
          sortedData.sort((a,b) => weekOrder.indexOf(a.bucket) - weekOrder.indexOf(b.bucket));
      } else {
          sortedData.sort((a,b) => parseInt(a.bucket) - parseInt(b.bucket));
      }

      // Preparazione Serie per Recharts
      // Ordine CRONOLOGICO (per data di prima occorrenza, cosi' funziona
      // anche a cavallo d'anno), poi le ultime N per non affollare il grafico
      const sortedSeries = Array.from(seriesSet)
          .sort((a, b) => (seriesFirstTs.get(a) ?? 0) - (seriesFirstTs.get(b) ?? 0));
      // Logica colori dinamica
      const seriesConfigs = sortedSeries.slice(-4).map((key, idx) => ({
          key,
          label: key,
          color: FGB_PALETTE[idx % FGB_PALETTE.length]
      }));

      return { data: sortedData, series: seriesConfigs };
  }, [carbonResp, timePeriod, FGB_PALETTE]);
                           

  const waterDailyTrendData = useMemo(() => [
    { hour: '06:00', consumption: 45, peak: false },
    { hour: '07:00', consumption: 120, peak: false },
    { hour: '08:00', consumption: 280, peak: true },
    { hour: '09:00', consumption: 350, peak: true },
    { hour: '10:00', consumption: 220, peak: false },
    { hour: '11:00', consumption: 180, peak: false },
    { hour: '12:00', consumption: 290, peak: true },
    { hour: '13:00', consumption: 310, peak: true },
    { hour: '14:00', consumption: 200, peak: false },
    { hour: '15:00', consumption: 170, peak: false },
    { hour: '16:00', consumption: 190, peak: false },
    { hour: '17:00', consumption: 240, peak: false },
    { hour: '18:00', consumption: 320, peak: true },
    { hour: '19:00', consumption: 280, peak: false },
    { hour: '20:00', consumption: 150, peak: false },
    { hour: '21:00', consumption: 90, peak: false },
    { hour: '22:00', consumption: 60, peak: false },
  ], []);

  const waterEfficiencyData = useMemo(() => [
    { week: 'Sett 1', efficiency: 78, waste: 22 },
    { week: 'Sett 2', efficiency: 82, waste: 18 },
    { week: 'Sett 3', efficiency: 75, waste: 25 },
    { week: 'Sett 4', efficiency: 88, waste: 12 },
  ], []);

  // MODIFICA 3: Calcolo dinamico del Brand e dello Sfondo
  // (Integra i brand reali da DB e i brand finti da data.ts)
  const brand = useMemo(() => {
    if (!project || !brands) return null;
    return brands.find(b => b.id === project.brandId) || null;
  }, [project, brands]);

  // Calcolo dello stile di sfondo: Immagine Custom > Pattern Brand > Default Grigio
  const backgroundStyle = useMemo(() => {
    if (!project) return {};

    // 1. Custom bg uploaded by user (runtime override)
    const bgImg = customBgUrl || project.img;
    if (bgImg) {
      return {
        backgroundImage: `url(${bgImg})`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      };
    }

    // 2. Fallback Colore Solido (Il pattern loghi lo aggiungiamo dopo nell'HTML)
    // Usiamo un grigio chiarissimo FGB
    return { backgroundColor: '#f0f2f5' };
  }, [project, customBgUrl]);

  /* ─────────────────────────────────────────────────────────────────────────
     SERIE REALI PER IL REPORT PDF

     Il report e' un documento che finisce in mano al cliente, quindi vale la
     regola d'oro senza sconti: se la misura non esiste la tabella non c'e'.

     Prima di qui le tabelle aria del PDF arrivavano da tre costanti scritte
     a mano in questo file — le stesse dodici righe di CO2, gli stessi valori
     di temperatura, gli stessi sette giorni di particolato per OGNI sito e
     OGNI periodo. Ora si leggono da airTimeseriesResp, che e' la stessa
     fonte dei grafici a schermo (e per i siti vetrina porta la loro serie
     dimostrativa, quindi la demo continua a produrre un report completo).

     Forma compatta: una riga per bucket con la media tra le sonde, non una
     colonna per dispositivo — in una tabella A4 sarebbe illeggibile.
     ───────────────────────────────────────────────────────────────────────── */
  const buildPdfSeries = useCallback(
    (cols: Array<{ key: string; metric: string }>) => {
      const points = airTimeseriesResp?.data ?? [];
      if (points.length === 0) return [] as Record<string, unknown>[];

      const siteTz = resolveTimezone(siteTimezone);
      const wanted = new Map(cols.map((c) => [c.metric, c.key]));

      // label bucket -> colonna -> { somma, conteggio }
      const acc = new Map<string, Record<string, { sum: number; n: number }>>();
      const order: string[] = [];

      for (const p of points) {
        const col = wanted.get(p.metric);
        if (!col) continue;
        const v = Number(p.value_avg ?? p.value);
        if (!Number.isFinite(v)) continue;

        const label = formatChartLabel(new Date(p.ts_bucket), timeRange.bucket, siteTz, timePeriod as any);
        if (!acc.has(label)) { acc.set(label, {}); order.push(label); }
        const row = acc.get(label)!;
        if (!row[col]) row[col] = { sum: 0, n: 0 };
        row[col].sum += v;
        row[col].n += 1;
      }

      if (order.length === 0) return [] as Record<string, unknown>[];

      return order.map((label) => {
        const row = acc.get(label)!;
        const out: Record<string, unknown> = { time: label };
        for (const c of cols) {
          const cell = row[c.key];
          // Niente zeri di comodo: una cella senza misura resta vuota
          out[c.key] = cell && cell.n > 0 ? Number((cell.sum / cell.n).toFixed(1)) : null;
        }
        return out;
      }).filter((row) => cols.some((c) => row[c.key] != null));
    },
    [airTimeseriesResp, siteTimezone, timeRange.bucket, timePeriod]
  );

  const pdfCo2Series = useMemo(
    () => buildPdfSeries([{ key: 'co2', metric: 'iaq.co2' }, { key: 'tvoc', metric: 'iaq.voc' }]),
    [buildPdfSeries]
  );
  const pdfTempHumiditySeries = useMemo(
    () => buildPdfSeries([{ key: 'temp', metric: 'env.temperature' }, { key: 'humidity', metric: 'env.humidity' }]),
    [buildPdfSeries]
  );
  const pdfParticulateSeries = useMemo(
    () => buildPdfSeries([{ key: 'pm25', metric: 'iaq.pm25' }, { key: 'pm10', metric: 'iaq.pm10' }]),
    [buildPdfSeries]
  );

  /* La CO2 dell'energia e' una derivazione, non una misura: nasce dai kWh
     reali per il fattore di rete. Prima arrivava da useCO2Data, un
     generatore con seed che produceva numeri plausibili e scollegati dal
     consumo mostrato due pagine prima. */
  const pdfEnergyCo2Series = useMemo(() => {
    if (!Array.isArray(filteredEnergyData) || filteredEnergyData.length === 0) return [];
    return (filteredEnergyData as Array<Record<string, unknown>>).map((row) => {
      const kwh = Number(row.value ?? row.kwh ?? row.actual ?? 0);
      return {
        label: String(row.label ?? row.time ?? ''),
        kwh: Number.isFinite(kwh) ? Number(kwh.toFixed(1)) : null,
        co2: Number.isFinite(kwh) ? Number((kwh * CO2_EMISSION_FACTOR).toFixed(1)) : null,
      };
    }).filter((r) => r.co2 != null);
  }, [filteredEnergyData]);

  // PDF Export handler (dichiarato PRIMA dell'early-return: gli hook devono
  // essere chiamati nello stesso ordine a ogni render - Rules of Hooks)
  const handleExportPdf = useCallback(async (mode: "download" | "view" = "download", viewWindow?: Window | null) => {
    if (!project || isGeneratingPdf) return;
    
    setIsGeneratingPdf(true);
    try {
      /* ── FIX report-a-zero (nov 2026) ──────────────────────────────────
         Il PDF prendeva TUTTI i numeri dallo stato a schermo: se non avevi
         aperto e lasciato caricare le schede Energia/Aria (l'aria e'
         agganciata al selettore sonde), al report arrivava il vuoto — 0 kWh,
         0 EUR, temp/CO2 null — e la diagnosi AI, ricevendo zeri, inventava
         un "blackout totale". Ora l'export RILEGGE i dati del periodo da se',
         deterministico e indipendente da quali tab erano aperte. Se la fetch
         fallisce si ricade sullo stato (comportamento precedente). */
      const reportApi = await import("@/lib/api");
      /* Il report e' SEMPRE il MESE CORRENTE (fuso del sito), indipendente dal
         periodo selezionato in dashboard. Il default "month" e' una finestra
         rolling di 30 giorni a cavallo di due mesi: calcolando il mese del
         report da airStart si prendevano solo i giorni del mese precedente che
         ci cadevano dentro (29-31 ott = i "3 giorni"). Qui: 1°-del-mese -> ora,
         con routing automatico alla tabella oraria (<=31 giorni). */
      const siteTz = resolveTimezone(siteTimezone);
      const nowD = new Date();
      const npRep = getPartsInTz(nowD, siteTz);
      const RY = npRep.year, RM = npRep.month;
      const RlastDay = new Date(Date.UTC(RY, RM, 0)).getUTCDate();
      const RnowDay = npRep.day, RnowHour = npRep.hour;
      const monthStartUtc = new Date(Date.UTC(RY, RM - 1, 1, 0, 0, 0));
      monthStartUtc.setUTCHours(monthStartUtc.getUTCHours() - 26); // buffer fuso/DST
      const startISO = monthStartUtc.toISOString();
      const endISO = nowD.toISOString();
      const bucketH = 1; // mese -> bucket orario
      const catOf = new Map<string, string>();
      siteDevices.forEach((d) => catOf.set(d.id, (d.category || "").toLowerCase()));

      const freshEnergy = project.siteId
        ? await reportApi.fetchEnergyTimeseriesApi({
            site_id: project.siteId, metrics: energyMetrics, start: startISO, end: endISO,
          }).catch(() => null)
        : null;
      const freshEnergyPts = freshEnergy?.data ?? [];
      const freshAir = airDeviceIds.length > 0
        ? await reportApi.fetchTimeseriesApi({
            device_ids: airDeviceIds, metrics: airMetrics, start: startISO, end: endISO, bucket: airBucket,
          }).catch(() => null)
        : null;
      const freshAirPts = freshAir?.data ?? [];
      // La band (% ore occupate in fascia) richiede dati ORARI. fetchTimeseriesApi
      // (getTableRoute) instrada su telemetry_daily oltre i 30 giorni: col buffer
      // fuso, il range del mese corrente supera i 30 giorni dal ~giorno 29 (e i mesi
      // da 31 gg nell'ultimo giorno) -> punti a mezzanotte, nessuno cade nelle ore
      // occupate -> band 0 -> FGB Index 0 (bug "E/Critical" a fine mese). Quando il
      // mese supera la finestra oraria rifetchamo l'aria sugli ultimi ~29 giorni:
      // forza la tabella oraria e copre comunque tutte le ore occupate del periodo.
      const DAY_MS = 24 * 3600 * 1000;
      const bandAir = ((nowD.getTime() - monthStartUtc.getTime()) / DAY_MS > 29 && airDeviceIds.length > 0)
        ? await reportApi.fetchTimeseriesApi({
            device_ids: airDeviceIds, metrics: airMetrics,
            start: new Date(nowD.getTime() - 29 * DAY_MS).toISOString(), end: endISO,
          }).catch(() => null)
        : null;
      const bandPts = bandAir?.data?.length ? bandAir.data : freshAirPts;

      // Serie compatta per il PDF (media fra sonde per bucket) da punti freschi.
      const buildFresh = (cols: Array<{ key: string; metric: string }>) => {
        if (!freshAirPts.length) return [] as Record<string, unknown>[];
        const want = new Map(cols.map((c) => [c.metric, c.key]));
        const acc = new Map<string, Record<string, { s: number; n: number }>>();
        const order: string[] = [];
        for (const p of freshAirPts) {
          const col = want.get(p.metric);
          if (!col) continue;
          const v = Number(p.value_avg ?? p.value);
          if (!Number.isFinite(v)) continue;
          const label = formatChartLabel(new Date(p.ts_bucket ?? p.ts), timeRange.bucket, siteTz, timePeriod as any);
          if (!acc.has(label)) { acc.set(label, {}); order.push(label); }
          const row = acc.get(label)!;
          if (!row[col]) row[col] = { s: 0, n: 0 };
          row[col].s += v; row[col].n += 1;
        }
        return order.map((label) => {
          const row = acc.get(label)!;
          const out: Record<string, unknown> = { time: label };
          for (const c of cols) out[c.key] = row[c.key]?.n ? Number((row[c.key].s / row[c.key].n).toFixed(1)) : null;
          return out;
        }).filter((r) => cols.some((c) => r[c.key] != null));
      };
      // Media di periodo per i KPI di copertina (niente ripiego inventato).
      const airAvg = (metric: string): number | null => {
        let s = 0, n = 0;
        for (const p of freshAirPts) {
          if (p.metric !== metric) continue;
          const v = Number(p.value_avg ?? p.value);
          if (Number.isFinite(v)) { s += v; n++; }
        }
        return n ? s / n : null;
      };

      const freshTotalKwh = freshEnergyPts.length
        ? sumPointsAsKwh(freshEnergyPts, bucketH, (p) => {
            const cat = catOf.get(p.device_id);
            return cat === "general" || (!cat && (p.metric === "energy.power_kw" || p.metric === "energy.active_energy"));
          })
        : 0;

      // Fresco se disponibile, altrimenti lo stato a schermo (comportamento storico).
      // null ≠ 0 (analisi #1.2): se non c'e' NESSUNA misura nel periodo, il
      // totale e' null (→ "N/A" nel PDF), non 0. Un impianto spento con dati
      // a 0 e' un'altra cosa e resta 0.
      const energyHasData = freshEnergyPts.length > 0 || (filteredEnergyData?.length ?? 0) > 0 || totalBreakdownKwh > 0;
      const reportTotalKwh: number | null = !energyHasData
        ? null
        : (freshTotalKwh > 0 ? freshTotalKwh : totalBreakdownKwh);
      const reportCo2Series = freshEnergyPts.length
        ? (freshEnergy!.data as Array<Record<string, unknown>>)
            .filter((r) => r.metric === "energy.active_energy")
            .reduce((acc: Record<string, number>, r) => {
              const label = formatChartLabel(new Date((r.ts_bucket ?? r.ts) as string), timeRange.bucket, siteTz, timePeriod as any);
              const v = Number(r.value_sum ?? r.value) || 0;
              acc[label] = (acc[label] ?? 0) + v;
              return acc;
            }, {})
        : null;
      const reportEnergyCo2 = reportCo2Series
        ? Object.entries(reportCo2Series).map(([label, kwh]) => {
            const k = Number(kwh);
            return { label, kwh: Number(k.toFixed(1)), co2: Number((k * CO2_EMISSION_FACTOR).toFixed(1)) };
          })
        : pdfEnergyCo2Series;
      const reportCo2Air = freshAirPts.length ? buildFresh([{ key: "co2", metric: "iaq.co2" }, { key: "tvoc", metric: "iaq.voc" }]) : pdfCo2Series;
      const reportTempHum = freshAirPts.length ? buildFresh([{ key: "temp", metric: "env.temperature" }, { key: "humidity", metric: "env.humidity" }]) : pdfTempHumiditySeries;
      const reportParticulate = freshAirPts.length ? buildFresh([{ key: "pm25", metric: "iaq.pm25" }, { key: "pm10", metric: "iaq.pm10" }]) : pdfParticulateSeries;

      /* TABELLA giornaliera + breakdown per categoria dai dati FRESCHI: era
         l'ultimo pezzo del report che leggeva ancora lo stato a schermo
         (filteredEnergyData/energyDistributionData), spesso vuoto → la
         tabella usciva a zero con qualche riga isolata. */
      const genFilter = (p: { device_id: string; metric: string }) => {
        const c = catOf.get(p.device_id);
        return c === "general" || (!c && (p.metric === "energy.power_kw" || p.metric === "energy.active_energy"));
      };
      const dayKeyTz = (iso: string) => {
        const p = new Intl.DateTimeFormat("en-CA", { timeZone: siteTz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
        return p; // YYYY-MM-DD, ordinabile
      };
      let reportEnergyConsumption: Array<Record<string, unknown>> = filteredEnergyData as unknown as Array<Record<string, unknown>>;
      if (freshEnergyPts.length) {
        const byDay = new Map<string, Array<Record<string, unknown>>>();
        for (const p of freshEnergyPts as Array<Record<string, unknown>>) {
          const k = dayKeyTz((p.ts_bucket ?? p.ts) as string);
          if (!byDay.has(k)) byDay.set(k, []);
          byDay.get(k)!.push(p);
        }
        reportEnergyConsumption = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, pts]) => ({
          label: `${day.slice(8, 10)}/${day.slice(5, 7)}`,
          value: Number(sumPointsAsKwh(pts as any, bucketH, genFilter).toFixed(2)),
        }));
      }
      // Breakdown per categoria (General/HVAC/Luci/Prese) dai dati freschi.
      let reportDevices: Array<{ name: string; value: number }> = energyDistributionData.map(d => ({ name: d.name, value: d.value }));
      if (freshEnergyPts.length) {
        const catLabel: Record<string, string> = { general: "General", hvac: "HVAC", lighting: "Lighting", plugs: "Plugs" };
        const fresh: Array<{ name: string; value: number }> = [];
        for (const cat of ["general", "hvac", "lighting", "plugs"]) {
          const kwh = sumPointsAsKwh(freshEnergyPts as any, bucketH, (p: { device_id: string }) => catOf.get(p.device_id) === cat);
          if (kwh > 0) fresh.push({ name: catLabel[cat], value: Number(kwh.toFixed(1)) });
        }
        if (fresh.length) reportDevices = fresh;
      }

      /* ── Fase C2/C3 · Tabelle dati per granularità + sezione allarmi ─────
         Dagli stessi punti freschi costruisco le serie canoniche (bucket per
         orizzonte: annuale→mese, mensile→giorno, settimanale→mezza giornata,
         giornaliero→ora). Ogni bucket porta copertura e flag weekend/futuro/
         incompleto/vuoto/allarme. Le soglie del sito guidano gli allarmi; se
         assenti, nessun allarme (mai inventato). */
      const reportLang: ReportLang = language === "it" ? "it" : "en";
      const reportHorizon = horizonForPeriod(timePeriod, airStart, airEnd);
      const reportNow = new Date();
      // Enumerazione fino alla fine naturale dell'orizzonte (es. tutto il mese):
      // i bucket oltre "ora" compaiono come futuri. Il fetch resta start..airEnd.
      const tableEnd = reportEnumerationEnd(timePeriod, airStart, airEnd, siteTimezone);
      const meanReduce = (pts: ApiTimeseriesPoint[]): number | null => {
        let s = 0, n = 0;
        for (const p of pts) {
          const v = Number(p.value_avg ?? p.value);
          if (Number.isFinite(v)) { s += v; n++; }
        }
        return n ? s / n : null;
      };
      const th = siteThresholds;
      const energyBudget = th?.energy_daily_budget_kwh ?? null;
      const energyReportSeries = freshEnergyPts.length
        ? buildReportSeries({
            points: freshEnergyPts, timezone: siteTimezone, horizon: reportHorizon,
            start: airStart, end: tableEnd, now: reportNow, lang: reportLang,
            rawBucketHours: bucketH, summaryKind: "total",
            reduce: (pts) => sumPointsAsKwh(pts as any, bucketH, genFilter),
            checkAlarm: energyBudget != null && reportHorizon === "monthly"
              ? (s) => (s.value != null && s.value > energyBudget ? { kind: "above" as const } : null)
              : undefined,
          })
        : null;

      const airSeriesFor = (
        metric: string,
        check?: Parameters<typeof buildReportSeries>[0]["checkAlarm"],
      ) => {
        const pts = freshAirPts.filter((p) => p.metric === metric);
        if (!pts.length) return null;
        return buildReportSeries({
          points: pts, timezone: siteTimezone, horizon: reportHorizon,
          start: airStart, end: tableEnd, now: reportNow, lang: reportLang,
          rawBucketHours: bucketH, summaryKind: "average", reduce: meanReduce, checkAlarm: check,
        });
      };
      const tMin = th?.air_temp_min_c ?? null, tMax = th?.air_temp_max_c ?? null;
      const hMin = th?.air_humidity_min_pct ?? null, hMax = th?.air_humidity_max_pct ?? null;
      const co2Warn = th?.air_co2_warning_ppm ?? null, co2Crit = th?.air_co2_critical_ppm ?? null;
      const co2SeriesR = airSeriesFor("iaq.co2", co2Warn != null
        ? (s) => { const v = s.peak ?? s.value; return v != null && v > co2Warn ? { kind: "above" as const } : null; }
        : undefined);
      const tempSeriesR = airSeriesFor("env.temperature", (tMin != null || tMax != null)
        ? (s) => s.value == null ? null
            : (tMax != null && s.value > tMax ? { kind: "above" as const }
              : tMin != null && s.value < tMin ? { kind: "below" as const } : null)
        : undefined);
      const humSeriesR = airSeriesFor("env.humidity", (hMin != null || hMax != null)
        ? (s) => s.value == null ? null
            : (hMax != null && s.value > hMax ? { kind: "above" as const }
              : hMin != null && s.value < hMin ? { kind: "below" as const } : null)
        : undefined);
      // TVOC: la dashboard mostra ppb (DB: iaq.voc), quindi soglia in ppb.
      // PM2.5/PM10 in µg/m³. Allarme sul picco del bucket, come CO₂.
      const vocWarn = th?.air_voc_warning_ppb ?? null;
      const pm25Warn = th?.air_pm25_warning_ugm3 ?? null;
      const pm10Warn = th?.air_pm10_warning_ugm3 ?? null;
      const aboveCheck = (limit: number | null) =>
        limit != null
          ? (s: { peak: number | null; value: number | null }) => {
              const v = s.peak ?? s.value;
              return v != null && v > limit ? { kind: "above" as const } : null;
            }
          : undefined;
      const tvocSeriesR = airSeriesFor("iaq.voc", aboveCheck(vocWarn));
      const pm25SeriesR = airSeriesFor("iaq.pm25", aboveCheck(pm25Warn));
      const pm10SeriesR = airSeriesFor("iaq.pm10", aboveCheck(pm10Warn));

      const L = (it: string, en: string) => (reportLang === "it" ? it : en);
      const nf = (v: number | null | undefined, dec: number) => {
        if (v == null || !Number.isFinite(Number(v))) return "–";
        const s = Number(v).toFixed(dec);
        return reportLang === "it" ? s.replace(".", ",") : s;
      };
      const airTables: ReportTablePayload[] = [];
      const avgLbl = L("Media periodo", "Period average");
      // CO₂/TVOC/PM → barre con soglia; T/RH → linee con fascia obiettivo.
      if (co2SeriesR) airTables.push({ title: "CO₂", unit: "ppm", decimals: 0, summaryLabel: avgLbl, series: co2SeriesR, chart: { kind: "bar", threshold: co2Warn ?? undefined } });
      if (tempSeriesR) airTables.push({ title: L("Temperatura", "Temperature"), unit: "°C", decimals: 1, summaryLabel: avgLbl, series: tempSeriesR, chart: { kind: "line", targetMin: tMin ?? undefined, targetMax: tMax ?? undefined } });
      if (humSeriesR) airTables.push({ title: L("Umidità relativa", "Relative humidity"), unit: "%", decimals: 0, summaryLabel: avgLbl, series: humSeriesR, chart: { kind: "line", targetMin: hMin ?? undefined, targetMax: hMax ?? undefined } });
      // TVOC/PM: solo tabella (come il mockup, che grafica CO₂ e T/RH). Per
      // dare loro un grafico basta aggiungere `chart: { kind: "bar", ... }`.
      if (tvocSeriesR) airTables.push({ title: "TVOC", unit: "ppb", decimals: 0, summaryLabel: avgLbl, series: tvocSeriesR });
      if (pm25SeriesR) airTables.push({ title: "PM2.5", unit: "µg/m³", decimals: 0, summaryLabel: avgLbl, series: pm25SeriesR });
      if (pm10SeriesR) airTables.push({ title: "PM10", unit: "µg/m³", decimals: 0, summaryLabel: avgLbl, series: pm10SeriesR });

      // Sezione allarmi: una riga per bucket in allarme, dalle stesse serie.
      const alarms: ReportAlarmRow[] = [];
      const pushAlarms = (
        series: ReturnType<typeof buildReportSeries> | null,
        metricLabel: string, unit: string, dec: number,
        thresholdText: (kind: "above" | "below") => string,
        severityOf: (peak: number | null, value: number | null) => "warning" | "critical",
        useField: "peak" | "value",
      ) => {
        if (!series) return;
        for (const b of series.buckets) {
          if (!b.alarm) continue;
          const shown = useField === "peak" ? (b.peak ?? b.value) : b.value;
          alarms.push({
            metric: metricLabel,
            when: b.label,
            value: `${nf(shown, dec)} ${unit}`.trim(),
            threshold: thresholdText(b.alarmKind ?? "above"),
            severity: severityOf(b.peak, b.value),
          });
        }
      };
      pushAlarms(co2SeriesR, "CO₂", "ppm", 0,
        () => co2Crit != null ? `> ${nf(co2Warn, 0)} / ${nf(co2Crit, 0)} ppm` : `> ${nf(co2Warn, 0)} ppm`,
        (peak) => (co2Crit != null && peak != null && peak > co2Crit ? "critical" : "warning"), "peak");
      pushAlarms(tempSeriesR, L("Temperatura", "Temperature"), "°C", 1,
        () => `${nf(tMin, 1)}–${nf(tMax, 1)} °C`, () => "warning", "value");
      pushAlarms(humSeriesR, L("Umidità relativa", "Relative humidity"), "%", 0,
        () => `${nf(hMin, 0)}–${nf(hMax, 0)} %`, () => "warning", "value");
      pushAlarms(tvocSeriesR, "TVOC", "ppb", 0,
        () => `> ${nf(vocWarn, 0)} ppb`, () => "warning", "peak");
      pushAlarms(pm25SeriesR, "PM2.5", "µg/m³", 0,
        () => `> ${nf(pm25Warn, 0)} µg/m³`, () => "warning", "peak");
      pushAlarms(pm10SeriesR, "PM10", "µg/m³", 0,
        () => `> ${nf(pm10Warn, 0)} µg/m³`, () => "warning", "peak");
      pushAlarms(energyReportSeries, L("Energia", "Energy"), "kWh", 1,
        () => `> ${nf(energyBudget, 0)} kWh/${L("g", "d")}`, () => "warning", "value");

      const reportTables: ReportTables = {
        horizon: reportHorizon,
        granularityNote: buildGranularityNote(reportHorizon, reportLang),
        energy: energyReportSeries
          ? { title: L("Consumo per bucket", "Consumption per bucket"), unit: "kWh", decimals: 1, summaryLabel: L("Totale periodo", "Period total"), series: energyReportSeries }
          : undefined,
        air: airTables.length ? airTables : undefined,
        water: undefined, // nessuna telemetria idrica reale cablata (vedi water:[] sotto)
        alarms,
      };

      const avgTemp = airAvg("env.temperature") ?? (activeAirMetrics["env.temperature"] ?? null);
      const avgCo2 = airAvg("iaq.co2") ?? (activeAirMetrics["iaq.co2"] ?? null);
      const avgHum = airAvg("env.humidity") ?? (activeAirMetrics["env.humidity"] ?? null);

      // 1. Dynamic Telemetry Enrichment — i KPI aria di copertina sono la
      // MEDIA del periodo (fresh), o il dato demo sintetico. Se nel periodo
      // non c'e' misura: null → il PDF stampa "N/A", non il vecchio 45% ne'
      // un'istantanea statica fuori periodo (analisi #1.1/#1.2).
      const enrichedProject = {
        ...project,
        data: {
          ...project.data,
          temp: avgTemp != null ? Math.round(avgTemp) : null,
          co2: avgCo2 != null ? Math.round(avgCo2) : null,
          humidity: avgHum != null ? Math.round(avgHum) : null,
          aq: avgCo2 != null ? co2Level(avgCo2) : null,
        }
      };

      const isIt = language === 'it';
      const devicesDataForReport = reportDevices.map(item => {
        let name = item.name;
        let category = item.name;
        if (item.name === 'HVAC') {
          name = isIt ? 'Riscaldamento e Ventilazione (HVAC)' : 'Heating & Ventilation (HVAC)';
          category = isIt ? 'Climatizzazione' : 'HVAC';
        } else if (item.name === 'Lighting') {
          name = isIt ? 'Illuminazione' : 'Lighting';
          category = isIt ? 'Illuminazione' : 'Lighting';
        } else if (item.name === 'Plugs & Loads') {
          name = isIt ? 'Prese di Corrente' : 'Plugs';
          category = isIt ? 'Forza Motrice' : 'Plugs';
        } else if (item.name === 'Other') {
          name = isIt ? 'Carichi Vari / Baseload' : 'Other / Baseload';
          category = isIt ? 'Generale' : 'Other';
        } else if (item.name === 'Other Devices') {
          name = isIt ? 'Altri Dispositivi' : 'Other Devices';
          category = isIt ? 'Generale' : 'Other';
        } else if (item.name === 'General') {
          name = isIt ? 'Generale / Principale' : 'General / Main';
          category = isIt ? 'Generale' : 'Other';
        }
        return {
          name,
          category,
          value: item.value
        };
      });

      /* ── Export report: HTML identico al layout approvato (report-reference).
         Primario: render lato server (funzione edge render-pdf -> PDFShift) ->
         PDF A4 vettoriale scaricato DIRETTAMENTE. Se la chiave non e' ancora
         configurata (503) o la chiamata fallisce, ripiega sulla STAMPA del
         browser. I dati si aggregano per GIORNO locale dai punti freschi. ── */
      const { buildReportHtml, downloadReportPdf } = await import("@/lib/report/reportHtml");
      const tsOf = (p: ApiTimeseriesPoint) => (p.ts_bucket ?? p.ts ?? p.ts_hour ?? p.ts_day) as string;
      const partsOf = (iso: string) => getPartsInTz(new Date(iso), siteTz);
      // RY/RM/RlastDay/RnowDay/RnowHour = mese CORRENTE, calcolati in alto.
      const inMonth = (lp: { year: number; month: number }) => lp.year === RY && lp.month === RM;
      const airKey = (m: string) => {
        const s = String(m).toLowerCase();
        if (s.includes("co2")) return "iaq.co2";
        if (s.includes("tvoc") || s.includes("voc")) return "iaq.voc";
        if (s.includes("pm25") || s.includes("pm2.5")) return "iaq.pm25";
        if (s.includes("pm10")) return "iaq.pm10";
        if (s.includes("temp")) return "env.temperature";
        if (s.includes("humid")) return "env.humidity";
        return s;
      };
      // energia per giorno locale (stessa kWh del fix sumPointsAsKwh)
      const eDays = new Map<number, { pts: ApiTimeseriesPoint[]; hours: Set<number> }>();
      for (const p of freshEnergyPts) {
        const lp = partsOf(tsOf(p)); if (!inMonth(lp)) continue;
        let e = eDays.get(lp.day); if (!e) { e = { pts: [], hours: new Set() }; eDays.set(lp.day, e); }
        e.pts.push(p); e.hours.add(lp.hour);
      }
      const energyDaily = [...eDays.entries()].map(([d, e]) => ({ d, v: sumPointsAsKwh(e.pts, bucketH, genFilter), hours: e.hours.size }));
      // aria per metrica per giorno (media/min/max + ore)
      const AIR_K = ["iaq.co2", "iaq.voc", "env.temperature", "env.humidity", "iaq.pm25", "iaq.pm10"];
      const airAgg: Record<string, Map<number, { s: number; n: number; mn: number; mx: number; hours: Set<number> }>> = {};
      for (const p of freshAirPts) {
        const k = airKey(p.metric); if (!AIR_K.includes(k)) continue;
        const lp = partsOf(tsOf(p)); if (!inMonth(lp)) continue;
        const av = Number(p.value_avg ?? p.value); if (!Number.isFinite(av)) continue;
        const mn = Number(p.value_min ?? p.value_avg ?? p.value), mx = Number(p.value_max ?? p.value_avg ?? p.value);
        (airAgg[k] ??= new Map());
        let o = airAgg[k].get(lp.day); if (!o) { o = { s: 0, n: 0, mn: Infinity, mx: -Infinity, hours: new Set() }; airAgg[k].set(lp.day, o); }
        o.s += av; o.n++; o.mn = Math.min(o.mn, mn); o.mx = Math.max(o.mx, mx); o.hours.add(lp.hour);
      }
      const airDaily: Record<string, { d: number; avg: number; min: number; max: number; hours: number }[]> = {};
      for (const k of Object.keys(airAgg)) airDaily[k] = [...airAgg[k].entries()].map(([d, o]) => ({ d, avg: o.s / o.n, min: o.mn, max: o.mx, hours: o.hours.size }));
      // tempo in fascia (ore occupate lun-ven 08-18)
      const bandDef: Record<string, (v: number) => "in" | "below" | "above"> = {
        "env.temperature": v => (v >= 20 && v <= 26 ? "in" : v < 20 ? "below" : "above"),
        "env.humidity": v => (v >= 40 && v <= 60 ? "in" : v < 40 ? "below" : "above"),
        "iaq.co2": v => (v <= 1000 ? "in" : "above"),
      };
      const band: Record<string, { in_band: number; below: number; above: number }> = {};
      for (const k of Object.keys(bandDef)) {
        let n = 0, ib = 0, bl = 0, ab = 0;
        for (const p of bandPts) {
          if (airKey(p.metric) !== k) continue;
          const lp = partsOf(tsOf(p)); if (!inMonth(lp)) continue;
          const wd = new Date(Date.UTC(lp.year, lp.month - 1, lp.day)).getUTCDay();
          if (!(wd >= 1 && wd <= 5) || !(lp.hour >= 8 && lp.hour <= 18)) continue;
          const v = Number(p.value_avg ?? p.value); if (!Number.isFinite(v)) continue;
          n++; const r = bandDef[k](v); if (r === "in") ib++; else if (r === "below") bl++; else ab++;
        }
        band[k] = n ? { in_band: Math.round((100 * ib) / n), below: Math.round((100 * bl) / n), above: Math.round((100 * ab) / n) } : { in_band: 0, below: 0, above: 0 };
      }

      const reportInput = {
        site: {
          name: project.name,
          displayName: project.displayName,
          address: project.address || "",
          areaM2: project.area_m2 ?? null,
          timezone: siteTz,
          price: liveEnergyPriceEur,
          currency: displayCurrency,
        },
        year: RY, month: RM, lastDay: RlastDay, nowDay: RnowDay, nowHour: RnowHour,
        energyDaily, airDaily, band,
        logo: "/whiteLogoPayoff.png",
      };
      const safeName = project.name.replace(/[^\w-]+/g, "_");
      const absLogo = `${window.location.origin}/whiteLogoPayoff.png`;
      const fullInput = { ...reportInput, logo: absLogo };
      if (mode === "view") {
        // "See report": apre il report (HTML, look reference) in una scheda per
        // la consultazione. La finestra e' gia' aperta sul click (vedi UI) per
        // non essere bloccata dal popup dopo gli await del fetch.
        const html = buildReportHtml(fullInput);
        const w = viewWindow ?? window.open("", "_blank");
        if (w) {
          const safeTitle = project.name.replace(/[<>&]/g, "");
          w.document.open();
          w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>FGB Monitoring — ${safeTitle}</title></head><body>${html}</body></html>`);
          w.document.close();
        }
      } else {
        // "Download as PDF": PDF lato client (immagini A4 nitide del report,
        // pagine bloccate a 297mm -> nessuna distorsione). Niente server.
        const fileName = `FGB Monitoring - ${safeName} - ${RY}-${String(RM).padStart(2, "0")}.pdf`;
        await downloadReportPdf(fullInput, fileName);
      }
    } catch (error) {
      console.error('PDF generation failed:', error);
    } finally {
      setIsGeneratingPdf(false);
    }
  }, [
    project, 
    timePeriod, 
    dateRange, 
    resolvedModuleConfig, 
    filteredEnergyData,
    pdfEnergyCo2Series,
    pdfCo2Series,
    pdfTempHumiditySeries,
    pdfParticulateSeries,
    isGeneratingPdf,
    activeAirMetrics,
    language,
    energyDistributionData,
    totalBreakdownKwh,
    estimatedCostData,
    siteThresholds,
    siteTimezone,
    airStart,
    airEnd,
    airBucket,
    timeRange,
    siteDevices,
    energyMetrics,
    airMetrics,
    airDeviceIds,
    liveEnergyPriceEur,
    displayCurrency,
  ]);

  if (!project) return null;

  // Overview mobile = esperienza a schermo intero senza chrome
  const isMobileOverview = isMobile && activeDashboard === "overview";

  // Dashboard modulo mobile (brief §6): su mobile Energy e Aria usano la vista
  // dedicata a schermo intero, SOLO se il modulo è attivo (i moduli bloccati
  // restano sul ModuleGate esistente). Durante la generazione PDF le slide
  // desktop devono comunque montare: le catture html2canvas leggono i loro ref.
  const energyMobileDash = isMobile && activeDashboard === "energy" && resolvedModuleConfig.energy.enabled;
  const airMobileDash = isMobile && activeDashboard === "air" && resolvedModuleConfig.air.enabled;
  // Water in stile Dyson è una PROPOSTA (§5.6): etichettata nella barra
  // superiore della dashboard finché il proprietario non la consolida.
  const waterMobileDash = isMobile && activeDashboard === "water" && resolvedModuleConfig.water.enabled;
  // §10.4: su mobile le certificazioni hanno la vista dedicata (sintesi,
  // scorecard, milestone) al posto della slide desktop
  const certMobileDash = isMobile && activeDashboard === "certification" && hasCertifications;
  const isMobileModuleDash = energyMobileDash || airMobileDash || waterMobileDash || certMobileDash;

  const nextSlide = () => {
    if (currentSlide < totalSlides - 1) {
      setCurrentSlide(prev => prev + 1);
    }
  };

  const prevSlide = () => {
    if (currentSlide > 0) {
      setCurrentSlide(prev => prev - 1);
    }
  };

  // Swipe handlers.
  // Due guardie rispetto alla versione precedente, che tracciava solo la X:
  // 1. dominanza orizzontale (|dx| > |dy|*1.5): uno scroll verticale col
  //    pollice ha quasi sempre >50px di deriva orizzontale e cambiava slide
  //    a meta' scroll;
  // 2. i tocchi che NASCONO su un grafico non cambiano slide: trascinare il
  //    dito su una serie per leggere il tooltip recharts flippava la pagina.
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    touchStartX.current = e.targetTouches[0].clientX;
    touchStartY.current = e.targetTouches[0].clientY;
    touchEndX.current = null;
    touchEndY.current = null;
    touchOnChart.current = !!(e.target as HTMLElement | null)?.closest?.(
      ".recharts-wrapper, .recharts-responsive-container"
    );
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    touchEndX.current = e.targetTouches[0].clientX;
    touchEndY.current = e.targetTouches[0].clientY;
  };

  const handleTouchEnd = () => {
    if (!touchStartX.current || !touchEndX.current) return;

    const distance = touchStartX.current - touchEndX.current;
    const dy = Math.abs((touchStartY.current ?? 0) - (touchEndY.current ?? touchStartY.current ?? 0));
    const horizontalDominant = Math.abs(distance) > dy * 1.5;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;

    if (horizontalDominant && !touchOnChart.current) {
      if (isLeftSwipe) nextSlide();
      else if (isRightSwipe) prevSlide();
    }

    touchStartX.current = null;
    touchEndX.current = null;
    touchStartY.current = null;
    touchEndY.current = null;
    touchOnChart.current = false;
  };

  const handleDashboardChange = (dashboard: DashboardType) => {
    hapticLight();
    setActiveDashboard(dashboard);
    setCurrentSlide(0);
  };

  const getAqColor = (aq: string) => {
    switch (aq) {
      case "EXCELLENT": case "VERY GOOD": return "text-emerald-500";
      case "OK": return "text-amber-500";
      case "GOOD": return "text-emerald-600";
      case "MODERATE": return "text-yellow-500";
      case "POOR": return "text-red-500";
      case "CRITICAL": return "text-red-600 font-black";
      case "MEDIUM": return "text-amber-500";
      default: return "text-gray-600";
    }
  };

  const getAqBgColor = (aq: string) => {
    switch (aq) {
      case "EXCELLENT": case "VERY GOOD": return "bg-emerald-500/20 border-emerald-500/30";
      case "OK": return "bg-amber-500/20 border-amber-500/30";
      case "GOOD": return "bg-emerald-500/20 border-emerald-500/30";
      case "MODERATE": return "bg-yellow-500/20 border-yellow-500/30";
      case "POOR": return "bg-red-500/20 border-red-500/30";
      case "CRITICAL": return "bg-red-600/20 border-red-600/30";
      case "MEDIUM": return "bg-amber-500/20 border-amber-500/30";
      default: return "bg-gray-500/20 border-gray-500/30";
    }
  };

  // Heatmap legend labels based on qualitative judgments
  const heatmapLegendLabels = [t('pd.hm_excellent'), t('pd.hm_good'), t('pd.hm_moderate'), t('pd.hm_high'), t('pd.hm_critical')];
  const heatmapColors = ['#e8f5e9', '#81c784', '#fdd835', '#f57c00', '#d32f2f'];

  // Air quality data for export
  const airQualityData = [
    { metric: 'Air Quality Index', value: project.data.aq },
    { metric: 'CO2 (ppm)', value: project.data.co2 },
    { metric: 'Temperature', value: project.data.temp },
  ];

  // PDF Export handler

  // Veste "Material" (flag in src/lib/siteTheme.ts): pattern con i loghi FGB
  // come DEFAULT per tutti i siti. L'immagine del sito (project.img) o uno
  // sfondo caricato in sessione hanno la precedenza: il pattern e' il
  // fallback, come richiesto. La vista mobile dell'overview resta esclusa.
  const materialSkin = SITE_MATERIAL_SKIN && !isMobileOverview;
  const materialBackground = materialSkin && !customBgUrl && !project?.img;

  return (
    <div className={`fixed inset-0 z-50 animate-slide-up bg-background ${materialSkin ? "fgb-mat" : ""}`}>

      {/* CONTAINER SFONDO GENERALE */}
      <div
        className="absolute inset-0 transition-all duration-500 overflow-hidden"
        style={materialBackground ? undefined : backgroundStyle} // Colore di fondo o immagine Hero
      >
        {materialBackground ? (
          /* Pattern organico chiaro: sostituisce foto/pattern loghi e overlay
             scuro. Con il flag spento si torna al ramo sottostante, intatto. */
          <SitePatternBackground />
        ) : (
          <>
        {/* LIVELLO PATTERN LOGO (Sempre logo FGB come fallback, indipendentemente dal brand) */}
        {!project?.img && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage: `url(/green.webp)`,

              // 1. SPAZIATURA: 'space' distanzia i loghi invece di affiancarli stretti
              backgroundRepeat: 'space',

              // 2. DIMENSIONE: 180px (1.5 volte più grande di prima)
              backgroundSize: '180px',

              backgroundPosition: 'center',

              // 3. TRASPARENZA: 0.03 = 3% di opacità.
              // Molto leggero ed elegante. Se lo vuoi più visibile metti 0.05 o 0.08
              opacity: 0.08
            }}
          />
        )}

        {/* LIVELLO OVERLAY SFUMATO (Cinematic Gradient for maximum readability and visual depth) */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/10 to-black/65 pointer-events-none" />
          </>
        )}
      </div>

      {/* Header — safe-area top, sticky solid background.
          Nascosto nell'overview mobile: il back è affidato al gesto/tasto
          nativo e il Wrapped si sposta dentro la vista. */}
      <div
        className={`absolute top-0 left-0 w-full justify-between items-center z-10 ${isMobileOverview || isMobileModuleDash ? "hidden" : "flex"}`}
        style={{
          paddingTop: "max(0.75rem, var(--sat, 0px))",
          paddingBottom: "0.75rem",
          paddingLeft: "max(1rem, env(safe-area-inset-left))",
          paddingRight: "max(1rem, env(safe-area-inset-right))",
        }}
      >
        {/* Su mobile la freccia sparisce: si torna alla mappa col back di
            sistema (hardware Android / swipe iOS, history gestita in Index) */}
        <button
          onClick={onClose}
          className="hidden md:flex items-center gap-1.5 md:gap-2 px-3 md:px-4 py-1.5 md:py-2 bg-foreground/10 hover:bg-foreground/20 backdrop-blur-md rounded-full text-xs md:text-sm font-semibold text-foreground transition-all group border border-foreground/10"
          style={{ minHeight: 44 }}
        >
          <ArrowLeft className="w-3.5 h-3.5 md:w-4 md:h-4 group-hover:-translate-x-1 transition-transform" />
          <span className="hidden sm:inline">{t('pd.back_to_region')}</span>
        </button>
        {/* Weekly Wrapped Button */}
        {project?.siteId && (
          <button
            onClick={() => openWrapped({
              kind: 'site',
              siteId: project.siteId!,
              siteName: project.displayName || project.name,
              areaM2: project.area_m2 ?? null,
            })}
            className="flex items-center gap-1.5 md:gap-2 px-2.5 md:px-3 py-1.5 md:py-2 bg-foreground/10 hover:bg-foreground/20 backdrop-blur-md rounded-full text-xs font-medium text-foreground transition-all cursor-pointer border border-foreground/10"
            title="FGB Weekly Wrapped"
            style={{ minHeight: 36 }}
          >
            <Sparkles className="w-3.5 h-3.5 md:w-4 md:h-4 text-fgb-accent" />
            <span className="hidden md:inline">Wrapped</span>
          </button>
        )}
        {/* Change Background Button */}
        <label className={`flex items-center gap-1.5 md:gap-2 px-2.5 md:px-3 py-1.5 md:py-2 bg-foreground/10 hover:bg-foreground/20 backdrop-blur-md rounded-full text-xs font-medium text-foreground transition-all cursor-pointer border border-foreground/10 ${isUploadingBg ? 'opacity-50 pointer-events-none' : ''}`}>
          {isUploadingBg ? <Loader2 className="w-3.5 h-3.5 md:w-4 md:h-4 animate-spin" /> : <Image className="w-3.5 h-3.5 md:w-4 md:h-4" />}
          <span className="hidden md:inline">{isUploadingBg ? 'Uploading...' : t('pd.change_bg')}</span>
          <input 
            type="file" 
            accept="image/*" 
            className="hidden" 
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file || !project?.siteId || !isSupabaseConfigured || !supabase) return;
              
              setIsUploadingBg(true);
              try {
                // Upload to Supabase Storage
                const fileExt = file.name.split('.').pop() || 'jpg';
                const filePath = `sites/${project.siteId}/background.${fileExt}`;
                
                const { error: uploadError } = await supabase.storage
                  .from('project-assets')
                  .upload(filePath, file, { upsert: true, cacheControl: '3600' });
                
                if (uploadError) throw uploadError;
                
                // Get public URL
                const { data: urlData } = supabase.storage
                  .from('project-assets')
                  .getPublicUrl(filePath);
                
                const publicUrl = `${urlData.publicUrl}?t=${Date.now()}`;
                
                // Update sites table
                const { error: dbError } = await supabase
                  .from('sites')
                  .update({ image_url: publicUrl })
                  .eq('id', project.siteId);
                
                if (dbError) throw dbError;
                
                // Update local state immediately
                setCustomBgUrl(publicUrl);
              } catch (err) {
                console.error('Background upload failed:', err);
              } finally {
                setIsUploadingBg(false);
                // Reset input so same file can be re-selected
                e.target.value = '';
              }
            }}
          />
        </label>
      </div>

      {/* ── Overlay dell'overview mobile a schermo intero ── */}
      {isMobileOverview && (
        <>
          {/* Wrapped: unica azione dell'header che sopravvive, dentro la vista */}
          {project?.siteId && (
            <button
              onClick={() => openWrapped({
                kind: 'site',
                siteId: project.siteId!,
                siteName: project.displayName || project.name,
                areaM2: project.area_m2 ?? null,
              })}
              className="absolute z-30 w-11 h-11 rounded-full bg-white/15 backdrop-blur-xl border border-white/30 flex items-center justify-center active:scale-95 transition-transform"
              style={{ top: "max(0.75rem, var(--sat, 0px))", right: "max(1rem, env(safe-area-inset-right))" }}
              title="FGB Weekly Wrapped"
            >
              <Sparkles className="w-5 h-5 text-fgb-accent" />
            </button>
          )}
          {/* Barra glass in basso: periodo + report PDF + settings — le stesse
              funzioni della barra top, che qui è nascosta */}
          <div
            className="absolute left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-white/15 backdrop-blur-xl border border-white/30 shadow-lg max-w-[calc(100vw-1.5rem)]"
            style={{ bottom: "calc(0.75rem + var(--sab, 0px))" }}
          >
            <TimePeriodSelector
              value={timePeriod}
              onChange={setTimePeriod}
              dateRange={dateRange}
              onDateRangeChange={setDateRange}
            />
            <ReportExportMenu onExport={handleExportPdf} disabled={isGeneratingPdf}>
              <Button
                disabled={isGeneratingPdf}
                variant="outline"
                size="sm"
                className="h-9 w-9 p-0 bg-white/90 border-gray-200 rounded-full text-gray-800 hover:bg-fgb-secondary hover:text-foreground flex-shrink-0"
                title={t('pd.export_pdf')}
              >
                {isGeneratingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
              </Button>
            </ReportExportMenu>
            <Button
              onClick={() => setSettingsOpen(true)}
              variant="outline"
              size="sm"
              className="h-9 w-9 p-0 bg-white/90 border-gray-200 rounded-full text-gray-800 hover:bg-fgb-secondary hover:text-foreground flex-shrink-0"
              title={t('pd.project_settings')}
            >
              <Settings className="w-4 h-4" />
            </Button>
          </div>
        </>
      )}

      {/* Main Content — nell'overview mobile niente fasce sopra/sotto:
          la vista occupa l'intero schermo */}
      <div
        className="absolute inset-0 flex flex-col"
        style={isMobileOverview || isMobileModuleDash ? undefined : {
          paddingTop: "calc(3.5rem + max(1rem, var(--sat, 0px)))",
          // Ridotto (era 3.5rem): la barra di paginazione ora e' un overlay
          // sfumato sul fondo, serve solo lo spazio perche' il contenuto
          // non finisca sotto i comandi.
          paddingBottom: "max(2.25rem, calc(2.25rem + var(--sab, 0px)))",
        }}
      >
        {/* Overlay di progresso PDF: la generazione blocca il main thread
            per secondi su mobile — senza feedback sembra un freeze. Sta FUORI
            dal blocco tab (hidden nell'overview mobile: display:none su un
            antenato nasconderebbe anche i position:fixed). */}
        {isGeneratingPdf && (
          <div className="fixed inset-0 z-[9998] bg-black/50 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-white" />
            <div className="text-white text-sm font-medium px-6 text-center">{pdfProgress || "Generating report..."}</div>
          </div>
        )}

        {/* Title Area with Dashboard Tabs — nascosta nell'overview mobile
            (periodo/report/settings passano alla barra glass in basso) */}
        <div
          className={`mb-2 md:mb-4 relative z-20 ${isMobileOverview || isMobileModuleDash ? "hidden" : ""}`}
          style={{
            paddingLeft: "max(1rem, env(safe-area-inset-left))",
            paddingRight: "max(1rem, env(safe-area-inset-right))",
          }}
        >
          {/* Dashboard Tabs - Su mobile va a capo (icone su una riga, periodo e
              azioni sulla successiva): prima era overflow-x-auto senza indicatori
              e Export/Settings finivano fuori schermo (571px in 343 misurati).
              scrollbar-hide era una classe mai definita (no-op). */}
          <div className="flex flex-wrap md:flex-nowrap items-center gap-2 md:gap-3 mb-2 px-px"
            style={{
              marginLeft: "max(0px, env(safe-area-inset-left))",
              marginRight: "max(0px, env(safe-area-inset-right))",
            }}
          >
            <button 
              onClick={() => handleDashboardChange("overview")}
              className={`w-11 h-11 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 flex-shrink-0 ${
                activeDashboard === "overview" 
                  ? "bg-fgb-secondary text-foreground" 
                  : "bg-white/80 dark:bg-foreground/50 text-gray-700 dark:text-gray-600 hover:bg-fgb-secondary/30 dark:hover:bg-foreground/80"
              }`}
              title="Overview"
            >
              <LayoutDashboard className="w-4 h-4 md:w-5 md:h-5" />
            </button>
            <button 
              onClick={() => handleDashboardChange("energy")}
              className={`w-11 h-11 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 flex-shrink-0 ${
                activeDashboard === "energy" 
                  ? "bg-fgb-secondary text-foreground" 
                  : "bg-white/80 dark:bg-foreground/50 text-gray-700 dark:text-gray-600 hover:bg-fgb-secondary/30 dark:hover:bg-foreground/80"
              }`}
              title="Energy Dashboard"
            >
              <Zap className="w-4 h-4 md:w-5 md:h-5" />
            </button>
            <button 
              onClick={() => handleDashboardChange("air")}
              className={`w-11 h-11 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 flex-shrink-0 ${
                activeDashboard === "air" 
                  ? "bg-fgb-secondary text-foreground" 
                  : "bg-white/80 dark:bg-foreground/50 text-gray-700 dark:text-gray-600 hover:bg-fgb-secondary/30 dark:hover:bg-foreground/80"
              }`}
              title="Air Quality Dashboard"
            >
              <Wind className="w-4 h-4 md:w-5 md:h-5" />
            </button>
            <button 
              onClick={() => handleDashboardChange("water")}
              className={`w-11 h-11 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 flex-shrink-0 ${
                activeDashboard === "water" 
                  ? "bg-fgb-secondary text-foreground" 
                  : "bg-white/80 dark:bg-foreground/50 text-gray-700 dark:text-gray-600 hover:bg-fgb-secondary/30 dark:hover:bg-foreground/80"
              }`}
              title="Water Dashboard"
            >
              <Droplet className="w-4 h-4 md:w-5 md:h-5" />
            </button>
            {hasCertifications && (
              <button 
                onClick={() => handleDashboardChange("certification")}
                className={`w-11 h-11 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 flex-shrink-0 ${
                  activeDashboard === "certification" 
                    ? "bg-fgb-secondary text-foreground" 
                    : "bg-white/80 dark:bg-foreground/50 text-gray-700 dark:text-gray-600 hover:bg-fgb-secondary/30 dark:hover:bg-foreground/80"
                }`}
                title="Certification Dashboard"
              >
                <Award className="w-4 h-4 md:w-5 md:h-5" />
              </button>
            )}
            {hasBillAnalysis && (
              <button
                onClick={() => handleDashboardChange("bills")}
                className={`w-11 h-11 md:w-10 md:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 flex-shrink-0 ${
                  activeDashboard === "bills" 
                    ? "bg-fgb-secondary text-foreground" 
                    : "bg-white/80 dark:bg-foreground/50 text-gray-700 dark:text-gray-600 hover:bg-fgb-secondary/30 dark:hover:bg-foreground/80"
                }`}
                title="Bill Analysis"
              >
                <Receipt className="w-4 h-4 md:w-5 md:h-5" />
              </button>
            )}
            {/* Time Period Selector & Export */}
            <div className="ml-auto flex items-center gap-1.5 md:gap-3 flex-shrink-0">
              <span className="text-sm text-gray-600 font-medium hidden lg:inline">{periodLabel}</span>
              <TimePeriodSelector
                value={timePeriod}
                onChange={setTimePeriod}
                dateRange={dateRange}
                onDateRangeChange={setDateRange}
              />
              <ReportExportMenu onExport={handleExportPdf} disabled={isGeneratingPdf}>
                <Button
                  disabled={isGeneratingPdf}
                  variant="outline"
                  size="sm"
                  className="h-7 md:h-9 px-2 md:px-3 bg-white/90 dark:bg-foreground/50 border-gray-200 rounded-full text-xs md:text-sm font-medium text-gray-800 dark:text-gray-700 hover:bg-fgb-secondary hover:text-foreground"
                >
                  {isGeneratingPdf ? (
                    <Loader2 className="w-3.5 h-3.5 md:w-4 md:h-4 animate-spin" />
                  ) : (
                    <>
                      <FileText className="w-3.5 h-3.5 md:w-4 md:h-4 md:mr-2" />
                      <span className="hidden md:inline">{t('pd.export_pdf')}</span>
                    </>
                  )}
                </Button>
              </ReportExportMenu>
              {/* Settings Button */}
              <Button
                onClick={() => setSettingsOpen(true)}
                variant="outline"
                size="sm"
                className="h-7 md:h-9 w-7 md:w-9 p-0 bg-white/90 dark:bg-foreground/50 border-gray-200 rounded-full text-gray-800 dark:text-gray-700 hover:bg-fgb-secondary hover:text-foreground"
                title={t('pd.project_settings')}
              >
                <Settings className="w-3.5 h-3.5 md:w-4 md:h-4" />
              </Button>
              <ProjectSettingsDialog 
                siteId={project?.siteId}
                projectName={project?.name}
                open={settingsOpen}
                onOpenChange={setSettingsOpen}
              />
            </div>
          </div>
          
          <h1 className="text-xl md:text-3xl lg:text-4xl font-bold text-foreground tracking-wide truncate drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]">{project.displayName || project.name}</h1>
          <div className="flex items-center gap-2 md:gap-3 text-xs md:text-sm text-foreground/90 font-medium flex-wrap drop-shadow-[0_1px_4px_rgba(0,0,0,0.3)]">
            <span className="truncate max-w-[150px] md:max-w-none">{project.address}</span>
            <span className="text-foreground/40 hidden sm:inline">|</span>
            <span className="flex items-center gap-1">
              {outdoorTemp ?? project.data.temp}° <Cloud className="w-3.5 h-3.5 md:w-4 md:h-4 text-foreground/80" />
            </span>
            {/* Brand & Holding Info - Dinamico */}
            {brand && (
              <>
                <span className="text-foreground/40 hidden md:inline">|</span>
                <span className="hidden md:flex items-center gap-2">
                  <Tag className="w-4 h-4 text-foreground/70" />
                  <span className="font-medium">{brand.name}</span>
                </span>
                {/* Nota: Per le holding reali bisognerebbe fare un lookup simile, 
                    qui lasciamo semplificato o usiamo getHoldingById se disponibile nel contesto */}
              </>
            )}
          </div>
        </div>

        {/* Dashboard modulo mobile (brief §6): Energy/Aria a schermo intero.
            Copre tutto il main content (absolute inset-0 z-30); le slide
            desktop sotto non montano, salvo durante la generazione PDF. */}
        {certMobileDash && (
          <CertificationsMobile
            siteId={project.siteId}
            siteName={project.name}
            certNames={projectCertifications}
            isDemoSite={!!demoProfile || !isSupabaseConfigured}
            onBack={() => handleDashboardChange("overview")}
          />
        )}
        {isMobileModuleDash && !certMobileDash && (
          <MobileModuleDashboard
            /* key: cambiando modulo si riparte da metrica e periodo puliti */
            key={activeDashboard}
            module={activeDashboard === "energy" ? "energy" : activeDashboard === "water" ? "water" : "air"}
            siteId={project.siteId}
            siteName={project.name}
            timezone={resolveTimezone(siteTimezone)}
            isDemoSite={!!demoProfile || !isSupabaseConfigured}
            priceKwh={liveEnergyPriceEur > 0 ? liveEnergyPriceEur : undefined}
            onBack={() => handleDashboardChange("overview")}
            onExportPdf={handleExportPdf}
          />
        )}

        {/* Carousel Content - Scrollable with touch support */}
        <div
          className="flex-1 relative overflow-hidden z-20"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          style={{
            paddingLeft: "max(0px, env(safe-area-inset-left))",
            paddingRight: "max(0px, env(safe-area-inset-right))",
          }}
        >
          <div 
            className="flex h-full transition-transform duration-700 ease-in-out"
            style={{ transform: `translateX(-${currentSlide * 100}%)` }}
          >
            {/* OVERVIEW DASHBOARD
                Su mobile l'overview è a piena altezza e gestisce da sé lo
                scroll a sezioni: niente padding né scroll del contenitore */}
            {activeDashboard === "overview" && (
              <div className="w-full flex-shrink-0 overflow-hidden md:overflow-y-auto md:pb-4">
                <OverviewSection 
                  project={project ? { ...project, timezone: siteTimezone } : null} 
                  moduleConfig={resolvedModuleConfig} 
                  timePeriod={timePeriod}
                  dateRange={dateRange}
                  airAverages={activeAirMetrics}
                  energyAverages={energyPeriodAverages}
                  onNavigate={(tab) => setActiveDashboard(tab as DashboardType)}
                  onExit={onClose}
                  benchmarkMatrix={benchmarkMatrix}
                  certifications={projectCertifications}
                  outdoorTempC={outdoorTemp}
                  outdoorHumidityPct={outdoorHumidity}
                />
              </div>
            )}
            
            {/* ENERGY DASHBOARD (desktop; su mobile vedi MobileModuleDashboard
                più sotto — qui monta solo durante il PDF, per i ref dei grafici) */}
            {activeDashboard === "energy" && (!energyMobileDash || isGeneratingPdf) && (
              <ModuleGate module="energy" config={resolvedModuleConfig.energy} demoContent={<EnergyDemoContent />}>
                <LazySlides current={currentSlide} forceMount={isGeneratingPdf}>
                {/* Slide 1: Energy Overview */}
                <div className="w-full flex-shrink-0 px-3 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-4">
                    {/* Energy Consumption Over Time Chart - REPLACED */}
                    <div ref={energyConsumptionRef} className="lg:col-span-2 bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-4">
                        <div className="flex items-center gap-2">
                          <div>
                            {/* TITOLO RINOMINATO */}
                            <h3 className="text-base md:text-lg font-bold text-gray-800">{t('pd.energy_over_time')}</h3>
                            <p className="text-[11px] md:text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
                              <span>{t('pd.avg_power_kw')}</span>
                              {isSimulationMode && hasOnlyGeneralMeters && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-gradient-to-r from-teal-500/10 to-purple-500/10 border border-teal-500/20 text-[9px] font-semibold text-teal-700 dark:text-teal-300">
                                  <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden />
                                  <span>{t('pd.virtual_split_info')} ({siteTypology.toUpperCase()}, {siteClimateZone})</span>
                                </span>
                              )}
                            </p>
                          </div>
                          <DataSourceBadge isRealData={realTimeEnergy.isRealData} isLoading={realTimeEnergy.isLoading} demo={!!demoProfile} />
                        </div>
                        
                        <div className="flex items-center gap-2">
                          {/* TOGGLE: CATEGORIE vs DEVICES */}
                          <div className="flex items-center gap-2 bg-gray-100 p-1 rounded-lg">
                            <button
                              onClick={() => setEnergyViewMode('category')}
                              className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                                energyViewMode === 'category' ? 'bg-white shadow text-slate-900' : 'text-muted-foreground hover:text-gray-700'
                              }`}
                            >
                              {t('pd.categories')}
                            </button>
                            <button
                              onClick={() => setEnergyViewMode('device')}
                              className={`px-3 py-1 text-xs font-medium rounded-md transition-all ${
                                energyViewMode === 'device' ? 'bg-white shadow text-slate-900' : 'text-muted-foreground hover:text-gray-700'
                              }`}
                            >
                              Devices
                            </button>
                          </div>

                          {hasOnlyGeneralMeters && energyViewMode === 'category' && (
                            <button
                              onClick={() => setIsSimulationMode(!isSimulationMode)}
                              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all duration-300 backdrop-blur-md relative group overflow-hidden ${
                                isSimulationMode
                                  ? 'bg-[#0F766E]/10 border-[#0F766E]/20 text-[#0F766E] shadow-[0_2px_10px_rgba(15,118,110,0.08)] font-bold'
                                  : 'bg-foreground/60 border-slate-200 text-slate-600 hover:bg-slate-50 hover:border-slate-300'
                              }`}
                              title={t('pd.virtual_split_tooltip')}
                            >
                              <Sparkles className={`w-3.5 h-3.5 ${isSimulationMode ? 'text-[#F59E0B] animate-pulse' : 'text-[#0F766E]'}`} />
                              <span>{t('pd.virtual_split')}</span>
                              {isSimulationMode && (
                                <span className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]" />
                              )}
                            </button>
                          )}
                        </div>

                        <ExportButtons chartRef={energyConsumptionRef} data={energyConsumptionData} filename="energy-over-time" onExpand={() => setFullscreenChart('energyConsumption')} />
                      </div>

                      <ZoomableChart width="100%" height={280}>
                        <AreaChart
                          data={energyConsumptionData}
                          margin={{ top: 5, right: 10, left: 0, bottom: 5 }}
                        >
                          <defs>
                            {/* General: Teal Primary */}
                            <linearGradient id="colorGeneral" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#009193" stopOpacity={0.18}/>
                              <stop offset="95%" stopColor="#009193" stopOpacity={0}/>
                            </linearGradient>
                            {/* HVAC: Deep Teal */}
                            <linearGradient id="colorHVAC" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#0F766E" stopOpacity={0.18}/>
                              <stop offset="95%" stopColor="#0F766E" stopOpacity={0}/>
                            </linearGradient>
                            {/* Lighting: Amber/Gold */}
                            <linearGradient id="colorLighting" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.15}/>
                              <stop offset="95%" stopColor="#F59E0B" stopOpacity={0}/>
                            </linearGradient>
                            {/* Other: Slate Grey */}
                            <linearGradient id="colorOther" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#64748B" stopOpacity={0.12}/>
                              <stop offset="95%" stopColor="#64748B" stopOpacity={0}/>
                            </linearGradient>

                            {/* Simulation Mode Gradients */}
                            <linearGradient id="colorHVACSim" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#0F766E" stopOpacity={0.15}/>
                              <stop offset="95%" stopColor="#0F766E" stopOpacity={0.01}/>
                            </linearGradient>
                            <linearGradient id="colorLightingSim" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.12}/>
                              <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.01}/>
                            </linearGradient>
                            <linearGradient id="colorPlugsSim" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.12}/>
                              <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.01}/>
                            </linearGradient>
                            <linearGradient id="colorOtherSim" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#64748B" stopOpacity={0.08}/>
                              <stop offset="95%" stopColor="#64748B" stopOpacity={0.01}/>
                            </linearGradient>
                          </defs>
                          
                          <CartesianGrid {...gridStyle} />
                          <XAxis 
                            dataKey="label" 
                            tick={{ ...axisStyle, fontSize: 10 }} 
                            axisLine={{ stroke: '#e2e8f0' }} 
                            tickLine={{ stroke: '#e2e8f0' }} 
                            minTickGap={30} 
                          />
                          <YAxis
                            tick={{ ...axisStyle, fontSize: 10 }}
                            axisLine={{ stroke: '#e2e8f0' }}
                            tickLine={{ stroke: '#e2e8f0' }}
                            width={35}
                            unit=" kW"
                          />
                          <Tooltip 
                            contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                            formatter={(value: number, name: string) => [value.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' kW', name]}
                            labelStyle={{ color: '#111827', fontWeight: 'bold' }}
                            itemSorter={(item: any) => -Number(item.value)}
                          />
                          <Legend wrapperStyle={{ fontSize: 10, fontWeight: 500, paddingTop: 10 }} iconType="circle" />

                          {energyViewMode === 'category' ? (
                            <>
                              {!isSimulationMode && (
                                <Area 
                                  type="monotone" 
                                  dataKey="General" 
                                  stroke={ENERGY_CATEGORY_COLORS.General} 
                                  fillOpacity={1} 
                                  fill="url(#colorGeneral)" 
                                  strokeWidth={2}
                                  activeDot={{ r: 5 }}
                                />
                              )}
                              
                              {seriesShown.Other && (
<Area 
                                type="monotone" 
                                dataKey="Other" 
                                stroke={ENERGY_CATEGORY_COLORS.Other} 
                                fillOpacity={1} 
                                fill={isSimulationMode ? "url(#colorOtherSim)" : "url(#colorOther)"} 
                                strokeWidth={2}
                                strokeOpacity={isSimulationMode ? 0.95 : 1}
                                name={isSimulationMode ? "Other (Simulated)" : "Other"}
                              />
)}
                              
                              {(isSimulationMode || hasPlugsSeries) && (
                                <Area 
                                  type="monotone" 
                                  dataKey="Plugs" 
                                  stroke={ENERGY_CATEGORY_COLORS.Plugs} 
                                  fillOpacity={1} 
                                  fill="url(#colorPlugsSim)" 
                                  strokeWidth={2}
                                  strokeOpacity={0.95}
                                  name={isSimulationMode ? "Plugs (Simulated)" : "Plugs"}
                                />
                              )}
                              
                              {seriesShown.Lighting && (
<Area 
                                type="monotone" 
                                dataKey="Lighting" 
                                stroke={ENERGY_CATEGORY_COLORS.Lighting} 
                                fillOpacity={1} 
                                fill={isSimulationMode ? "url(#colorLightingSim)" : "url(#colorLighting)"} 
                                strokeWidth={2}
                                strokeOpacity={isSimulationMode ? 0.95 : 1}
                                name={isSimulationMode ? "Lighting (Simulated)" : "Lighting"}
                              />
)}
                              
                              {seriesShown.HVAC && (
<Area 
                                type="monotone" 
                                dataKey="HVAC" 
                                stroke={ENERGY_CATEGORY_COLORS.HVAC} 
                                fillOpacity={1} 
                                fill={isSimulationMode ? "url(#colorHVACSim)" : "url(#colorHVAC)"} 
                                strokeWidth={2}
                                strokeOpacity={isSimulationMode ? 0.95 : 1}
                                name={isSimulationMode ? "HVAC (Simulated)" : "HVAC"}
                              />
)}
                            </>
                          ) : (
                            <>
                              {deviceKeys.slice(0, 10).map((key, idx) => {
                                const color = FGB_PALETTE[idx % FGB_PALETTE.length];
                                return (
                                  <Area
                                    key={key}
                                    type="monotone"
                                    dataKey={key}
                                    stroke={color}
                                    fill={color}
                                    fillOpacity={0.1}
                                    strokeWidth={2}
                                    name={key}
                                  />
                                );
                              })}
                            </>
                          )}
                        </AreaChart>
                      </ZoomableChart>
                    </div>

                    {/* Energy Consumption Breakdown Chart - REPLACED */}
                    {/* Energy Consumption Breakdown Chart */}
                    <div ref={energyDensityRef} className="bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg">
                      <div className="flex justify-between items-center mb-3 md:mb-4">
                        <h3 className="text-base md:text-lg font-bold text-gray-800">{t('pd.energy_breakdown')}</h3>
                        <ExportButtons chartRef={energyDensityRef} data={energyDistributionData} filename="energy-breakdown" />
                      </div>
                      <div className="flex items-center gap-4 md:gap-6">
                        {/* Legenda a Sinistra */}
                        <div className="space-y-2.5 md:space-y-3 flex-1 min-w-0 max-h-[160px] overflow-y-auto pr-2 custom-scrollbar">
                          {energyDistributionData.length === 0 ? (
                            <div className="text-sm text-muted-foreground italic">No data available</div>
                          ) : (
                            energyDistributionData.map((item, idx) => {
                              // Share of the slices actually drawn, so the figures match the ring.
                              const slicesTotal = energyDistributionData.reduce((s, d) => s + (d.value || 0), 0);
                              const share = slicesTotal > 0 ? (item.value / slicesTotal) * 100 : 0;
                              return (
                                <div key={idx}>
                                  <div className="flex items-baseline gap-2 md:gap-3">
                                    <span className="flex items-center gap-2 min-w-0 flex-1">
                                      <span className="w-2.5 h-2.5 md:w-3 md:h-3 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                                      <span className="text-xs md:text-sm text-gray-600 truncate" title={item.name}>{item.name}</span>
                                    </span>
                                    <span className="text-base md:text-xl font-semibold text-gray-800 tabular-nums whitespace-nowrap">
                                      {share.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
                                    </span>
                                    <span className="text-[11px] md:text-sm text-muted-foreground tabular-nums whitespace-nowrap text-right min-w-[64px] md:min-w-[84px]">
                                      {item.value.toLocaleString('it-IT', { maximumFractionDigits: 0 })} kWh
                                    </span>
                                  </div>
                                  <div className="mt-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                    <div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: item.color }} />
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>

                        {/* Donut Chart a Destra */}
                        <div className="relative w-28 h-28 md:w-40 md:h-40 flex-shrink-0">
                          <ZoomableChart width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={energyDistributionData}
                                innerRadius="55%"
                                outerRadius="80%"
                                paddingAngle={2}
                                dataKey="value"
                                stroke="none"
                              >
                                {energyDistributionData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                              <Tooltip trigger="click" 
                                contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                                formatter={(value: number) => [value.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' kWh', '']}
                              />
                            </PieChart>
                          </ZoomableChart>
                          {/* Valore Centrale: Totale kWh */}
                          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-lg md:text-xl font-bold text-slate-900">
                              {totalBreakdownKwh.toLocaleString('it-IT', { maximumFractionDigits: 0 })}
                            </span>
                            <span className="text-[11px] md:text-xs text-muted-foreground font-medium">{t('pd.total_kwh')}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* KPI Cards */}
                    <div className="grid grid-cols-2 gap-2 md:gap-4">
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-3 md:p-5 shadow-lg text-center">
                        <p className="text-[11px] md:text-sm text-muted-foreground mb-0.5 md:mb-1 flex items-center justify-center gap-1">
                          {t('pd.energy_density')}
                          <span title={areaBasisNote} className="inline-flex cursor-help"><Info className="w-3 h-3 text-muted-foreground/60 shrink-0" /></span>
                        </p>
                        <p className="text-xl md:text-3xl font-bold text-slate-900" title={areaBasisNote}>{densityValue}</p>
                        <p className="text-[9px] md:text-xs text-muted-foreground mt-0.5 md:mt-1">kWh/m²</p>
                        {/* Nota: Il trend "vs anno precedente" richiederebbe una query separata, per ora lo nascondiamo o lasciamo statico */}
                        <div className="mt-1 md:mt-2 text-[11px] md:text-xs text-muted-foreground font-medium">{siteAreaMissing ? t('pd.site_area_not_set') : t('pd.in_selected_period')}</div>
                      </div>
                      {/* Widget Costo Stimato */}
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-3 md:p-5 shadow-lg text-center">
                        <p className="text-[11px] md:text-sm text-muted-foreground mb-0.5 md:mb-1">
                          Estimated Cost ({periodLabel})
                        </p>
                        
                        <p className="text-xl md:text-3xl font-bold text-gray-800">
                          <Money
                            amount={estimatedCostData ? estimatedCostData.totalCost : null}
                            source="EUR"
                            display={displayCurrency}
                            fallback="---"
                          />
                        </p>
                        
                        <p className="text-[9px] md:text-xs text-muted-foreground mt-0.5 md:mt-1">
                          {estimatedCostData 
                            ? `Consumption × ${getCurrencySymbol(displayCurrency)}${(estimatedPricePerKwhDisplay ?? estimatedCostData.pricePerKwh).toFixed(3)}/kWh`
                            : 'Energy price not configured'}
                        </p>
                        
                        {/* Indicatore Trend (Statico o da calcolare in futuro) */}
                        {/* <div className="mt-1 md:mt-2 text-[11px] md:text-xs text-emerald-500 font-medium">↓ €4,200 vs anno prec.</div> */}
                      </div>
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-3 md:p-5 shadow-lg text-center">
                        <p className="text-[11px] md:text-sm text-muted-foreground mb-0.5 md:mb-1">{t('energy.efficiency')}</p>
                        <p className={`text-xl md:text-3xl font-bold ${
                          efficiencyData.delta === null ? 'text-muted-foreground' :
                          efficiencyData.delta < 0 ? 'text-emerald-500' : 
                          efficiencyData.delta === 0 ? 'text-muted-foreground' : 'text-red-500'
                        }`}>
                          {efficiencyData.delta === null ? 'N/A' :
                           efficiencyData.delta === 0 ? '0%' :
                           `${efficiencyData.delta > 0 ? '+' : ''}${efficiencyData.delta}%`}
                        </p>
                        <p className="text-[9px] md:text-xs text-muted-foreground mt-0.5 md:mt-1">{efficiencySubtitle}</p>
                        {efficiencyData.delta !== null && efficiencyData.delta !== 0 && (
                          <div className={`mt-1 md:mt-2 text-[11px] md:text-xs font-medium ${
                            efficiencyData.delta < 0 ? 'text-emerald-500' : 'text-red-500'
                          }`}>
                            {efficiencyData.delta < 0 ? '↑' : '↓'} {language === 'it' ? 'efficienza' : 'efficiency'}
                          </div>
                        )}
                      </div>
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-3 md:p-5 shadow-lg text-center">
                        <p className="text-[11px] md:text-sm text-muted-foreground mb-0.5 md:mb-1">{t('overview.active_alerts')}</p>
                        {(() => {
                          const energyAlertCount = filterAlertsByModule(pdAlertStatus?.alerts ?? [], 'energy').length;
                          return (
                            <>
                              <p className={`text-xl md:text-3xl font-bold ${energyAlertCount > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                                {energyAlertCount}
                              </p>
                              {energyAlertCount > 0 && (
                                <>
                                  <p className="text-[9px] md:text-xs text-muted-foreground mt-0.5 md:mt-1">{t('pd.anomalies')}</p>
                                  <div className="mt-1 md:mt-2 flex items-center gap-1 text-[11px] md:text-xs text-red-500 font-medium"><AlertTriangle className="w-3 h-3 shrink-0" aria-hidden />{t('pd.attention')}</div>
                                </>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Slide 2: Site Alerts & Heatmap */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Left Column: Alerts & Health Split */}
                    <div className="grid grid-rows-2 xl:grid-rows-1 xl:grid-cols-2 gap-4 lg:min-h-[400px]">
                      <div ref={alertsRef} className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg flex flex-col">
                        <div className="flex justify-between items-center mb-4">
                          <h3 className="text-lg font-bold text-gray-800">{t('pd.site_alerts')}</h3>
                          {/* §10.5: export = ciò che si vede — gli alert REALI,
                              non l'array fisso di zeri */}
                          <ExportButtons chartRef={alertsRef} data={(pdAlertStatus.alerts || []).map(a => ({
                            severity: a.severity, metric: a.metric, message: a.message,
                            value: a.currentValue, threshold: a.threshold, device: a.deviceName ?? "", timestamp: a.timestamp ?? "",
                          }))} filename="site-alerts" />
                        </div>
                        <div className="flex-1 min-h-0 relative lg:overflow-hidden">
                          {/* Su mobile il contenuto fluisce ad altezza naturale (la slide
                              scrolla già): il pattern absolute+scroll interno collassava la
                              card a solo titolo o tagliava il contenuto. Da lg: layout
                              compatto con scroll interno come prima. */}
                          <div className="lg:absolute lg:inset-0 lg:overflow-y-auto lg:pr-1 stylish-scrollbar">
                            <SiteAlertsWidget alertStatus={pdAlertStatus} moduleFilter="energy" />
                          </div>
                        </div>
                      </div>

                      <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg flex flex-col border border-indigo-50">
                        <h3 className="text-sm font-bold text-slate-800 tracking-tight mb-3 flex items-center justify-between">
                          Sensor Health
                        </h3>
                        <div className="flex-1 min-h-0 relative lg:overflow-hidden">
                          {/* Su mobile il contenuto fluisce ad altezza naturale (la slide
                              scrolla già): il pattern absolute+scroll interno collassava la
                              card a solo titolo o tagliava il contenuto. Da lg: layout
                              compatto con scroll interno come prima. */}
                          <div className="lg:absolute lg:inset-0 lg:overflow-y-auto lg:pr-1 stylish-scrollbar">
                            <SensorHealthWidget siteId={project?.siteId} moduleFilter="energy" />
                          </div>
                        </div>
                      </div>
                    </div>
                    {/* Energy Periods Pivot Table */}
                    <div ref={periodRef} className="bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg h-full flex flex-col">
                      <div className="flex justify-between items-center mb-4">
                        <h3 className="text-base md:text-lg font-bold text-gray-800">Energy Consumption by Periods</h3>
                        
                        <div className="flex items-center gap-2">
                          {/* Selettore Anno Indipendente */}
                          <select 
                            value={energyPeriodsYear}
                            onChange={(e) => setEnergyPeriodsYear(Number(e.target.value))}
                            className="bg-gray-50 border border-gray-200 text-gray-700 text-xs rounded-lg focus:ring-fgb-primary focus:border-fgb-primary block p-1.5 outline-none font-medium cursor-pointer hover:bg-gray-100 transition-colors"
                          >
                            {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map(year => (
                              <option key={year} value={year}>{year}</option>
                            ))}
                          </select>
                          
                          <ExportButtons chartRef={periodRef} data={energyPeriodsData} filename={`energy-periods-${energyPeriodsYear}`} />
                        </div>
                      </div>

                      {/* Tabella Scrollabile */}
                      <div className="overflow-y-auto flex-1 custom-scrollbar pr-1" style={{ maxHeight: '300px' }}>
                        <table className="w-full text-sm text-left">
                          <thead className="text-xs text-muted-foreground uppercase bg-gray-50/90 sticky top-0 z-10">
                            <tr>
                              <th scope="col" className="px-3 py-3 rounded-l-lg">Period</th>
                              <th scope="col" className="px-3 py-3 text-center">Energy (kWh)</th>
                              <th scope="col" className="px-3 py-3 text-right rounded-r-lg">Cost ({getCurrencySymbol(displayCurrency)})</th>
                            </tr>
                          </thead>
                          <tbody>
                            {energyPeriodsData.length === 0 ? (
                              <tr>
                                <td colSpan={3} className="px-3 py-8 text-center text-muted-foreground italic">
                                  No data available for {energyPeriodsYear}
                                </td>
                              </tr>
                            ) : (
                              energyPeriodsData.map((period) => (
                                <Fragment key={period.monthKey}>
                                  {/* RIGA MESE (Parent) */}
                                  <tr 
                                    key={period.monthKey} 
                                    onClick={() => togglePeriodExpand(period.monthKey)}
                                    className="bg-white border-b hover:bg-gray-50 cursor-pointer transition-colors group"
                                  >
                                    <td className="px-3 py-3 font-medium text-gray-900 flex items-center gap-2">
                                      <span className={`p-1 rounded-md transition-colors ${expandedMonths.includes(period.monthKey) ? 'bg-emerald-100 text-emerald-600' : 'text-muted-foreground group-hover:text-emerald-500'}`}>
                                        {expandedMonths.includes(period.monthKey) ? (
                                          <ChevronUp className="w-3.5 h-3.5" />
                                        ) : (
                                          <ChevronDown className="w-3.5 h-3.5" />
                                        )}
                                      </span>
                                      <span className="capitalize">{period.monthLabel}</span>
                                    </td>
                                    <td className="px-3 py-3 text-center font-medium text-gray-600 tabular-nums">
                                      {period.totalKwh.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                    <td className="px-3 py-3 text-right font-bold text-gray-800 tabular-nums">
                                      <Money
                                        amount={period.totalCost}
                                        source="EUR"
                                        display={displayCurrency}
                                        minimumFractionDigits={2}
                                        maximumFractionDigits={2}
                                      />
                                    </td>
                                  </tr>

                                  {/* RIGHE GIORNI (Children) - Renderizzate solo se espanso */}
                                  {expandedMonths.includes(period.monthKey) && period.days.map((day) => (
                                    <tr key={day.dayKey} className="bg-gray-50/50 border-b border-gray-100 animate-slide-down">
                                      <td className="px-3 py-2 pl-10 text-xs text-muted-foreground font-medium border-l-2 border-emerald-100">
                                        {day.dayLabel}
                                      </td>
                                      <td className="px-3 py-2 text-center text-xs text-muted-foreground tabular-nums">
                                        {day.kwh.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </td>
                                      <td className="px-3 py-2 text-right text-xs text-muted-foreground tabular-nums">
                                        <Money
                                          amount={day.cost}
                                          source="EUR"
                                          display={displayCurrency}
                                          minimumFractionDigits={2}
                                          maximumFractionDigits={2}
                                        />
                                      </td>
                                   </tr>
                                    ))}
                                  </Fragment>
                                ))
                              )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    {/* Heatmap Widget - FIX LOGICA ORARIA/GIORNALIERA */}
                    <div ref={heatmapRef} className="lg:col-span-2 bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg flex flex-col">
                      <div className="flex justify-between items-center mb-4">
                        <h3 className="text-base md:text-lg font-bold text-gray-800">
                          Energy Consumption Heatmap
                        </h3>
                        <div className="flex items-center gap-3">
                          {/* Legendina minimale (scala per-store) */}
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <span>Low</span>
                            <div className="flex gap-0.5">
                              {heatmapLegendColors.map((c) => (
                                <div key={c} className="w-2 h-2 rounded-sm" style={{ backgroundColor: c }} />
                              ))}
                            </div>
                            <span>High</span>
                          </div>
                          {/* §10.5: la heatmap esporta le proprie celle, non un CSV vuoto */}
                          <ExportButtons chartRef={heatmapRef} data={heatmapGrid.cols.flatMap(col =>
                            heatmapGrid.rows.map(row => ({
                              [heatmapGrid.isYearView ? "day" : "hour"]: row,
                              date: col.key,
                              kwh: heatmapGrid.valueMap.get(`${row}_${col.key}`) ?? "",
                            }))
                          )} filename="energy-heatmap" />
                        </div>
                      </div>

                      {/* Container Scrollabile per la Griglia */}
                      <div className="flex-1 overflow-x-auto pb-2 custom-scrollbar">
                        <div className="min-w-max">
                          {/* Header Colonne (X-Axis) */}
                          <div className="flex">
                            {/* Spacer angolo in alto a sx */}
                            <div className="w-12 flex-shrink-0 flex items-end justify-center pb-2 text-[11px] font-bold text-muted-foreground">
                                {heatmapGrid.isYearView ? "DD" : "HH"}
                            </div>
                            {/* Labels Colonne — font ridotto e diradate come
                                nella heatmap aria: con 30+ colonne le date
                                "MM/GG" si accavallavano. Il passo tiene al
                                massimo ~12 etichette, sempre leggibili anche
                                su schermi stretti. */}
                            {(() => {
                              const labelStep = Math.max(1, Math.ceil(heatmapGrid.cols.length / 12));
                              return heatmapGrid.cols.map((col, i) => (
                                <div key={col.key} className="flex-1 min-w-[24px] text-center text-[10px] font-medium text-muted-foreground pb-1.5 whitespace-nowrap">
                                    {i % labelStep === 0 ? col.label : ''}
                                </div>
                              ));
                            })()}
                          </div>

                          {/* Body Griglia (Righe Y-Axis) */}
                          {heatmapGrid.rows.map(row => (
                              <div key={row} className="flex items-center h-6 mb-0.5">
                                  {/* Label Riga (00:00 o Day 1) */}
                                  <div className="w-12 flex-shrink-0 text-[11px] text-muted-foreground text-right pr-2">
                                      {heatmapGrid.isYearView 
                                        ? row // Giorno mese (1, 2...)
                                        : `${String(row).padStart(2, '0')}:00` // Ora (00:00...)
                                      }
                                  </div>
                                  
                                  {/* Celle */}
                                  {heatmapGrid.cols.map(col => {
                                      const val = heatmapGrid.valueMap.get(`${row}_${col.key}`) || 0;
                                      return (
                                          <div 
                                            key={`${row}-${col.key}`} 
                                            className="flex-1 min-w-[24px] h-full mx-[1px] rounded-sm transition-all hover:opacity-80 hover:scale-110 cursor-pointer relative group"
                                            style={{ backgroundColor: getHeatmapColor(val, heatmapGrid.scale) }}
                                          >
                                            {/* Tooltip on Hover — text-white esplicito: text-foreground
                                                sotto la skin chiara diventa inchiostro, illeggibile su gray-900 */}
                                            {val > 0 && (
                                                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 hidden group-hover:block z-50 bg-gray-900 text-white text-[11px] px-2 py-1 rounded whitespace-nowrap pointer-events-none shadow-lg">
                                                    <div className="font-bold">
                                                        {heatmapGrid.isYearView
                                                            ? `${row} ${col.label}` // "15 JAN"
                                                            : `${col.label} · ${String(row).padStart(2, '0')}:00`
                                                        }
                                                    </div>
                                                    <div>{val.toFixed(2)} kWh</div>
                                                </div>
                                            )}
                                          </div>
                                      );
                                  })}
                              </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                {/* Slide 3: Actual vs Average & Device Consumption */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 md:gap-6 h-full pb-20">
                    
                    {/* WIDGET 1: ACTUAL VS AVERAGE */}
                    <div className="lg:col-span-2 bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg flex flex-col">
                      <div className="flex justify-between items-start mb-4">
                        <div>
                          <h3 className="text-base md:text-lg font-bold text-gray-800">Actual vs Average</h3>
                          <p className="text-xs text-muted-foreground flex items-center gap-1">Energy Density (kWh/m²)<span title={areaBasisNote} className="inline-flex cursor-help"><Info className="w-3 h-3 text-muted-foreground/60 shrink-0" /></span></p>
                          {/* Who the site is compared with: a count and the use type, never names (peers can belong to other brands). */}
                          {actualVsAverageData.hasPeer && actualVsAverageData.peerCount > 0 && (
                            <p className="text-[11px] font-medium mt-0.5" style={{ color: '#016368' }}>
                              {t('pd.ava_compared_with')} {actualVsAverageData.peerCount} {t('pd.ava_sites_same_type')} ({siteTypology})
                            </p>
                          )}
                        </div>
                        
                        <div className="flex items-center gap-3">
                          {/* BANNER DINAMICO */}
                          {actualVsAverageData.summary && (
                            <div className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 border ${
                              actualVsAverageData.summary.status === 'above' 
                                ? 'bg-red-50 text-red-700 border-red-100' 
                                : actualVsAverageData.summary.status === 'below'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-100'
                                  : 'bg-gray-50 text-gray-700 border-gray-100'
                            }`}>
                              {actualVsAverageData.summary.status === 'above' && '↑'}
                              {actualVsAverageData.summary.status === 'below' && '↓'}
                              {actualVsAverageData.summary.status === 'line' && '•'}
                              
                              <span>
                                You are {Math.abs(actualVsAverageData.summary.diffPct).toFixed(2)}% {actualVsAverageData.summary.status} average
                              </span>
                            </div>
                          )}
                          <ExportButtons chartRef={actualVsAvgRef} data={actualVsAverageData.data} filename="actual-vs-average" onExpand={() => setFullscreenChart('actualVsAvg')} />
                        </div>
                      </div>

                      <div className="flex-1 min-h-[300px]">
                        {actualVsAverageData.missingArea ? (
                          <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center px-6 gap-2">
                            <span className="w-10 h-10 rounded-full flex items-center justify-center" style={{ backgroundColor: 'rgba(0,145,147,0.10)' }}>
                              <Ruler className="w-5 h-5" style={{ color: '#009193' }} aria-hidden />
                            </span>
                            <p className="text-sm font-semibold text-gray-800">{t('pd.site_area_not_set')}</p>
                            <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">{t('pd.ava_no_area_body')}</p>
                            {actualVsAverageData.peerCount > 0 && (
                              <p className="text-xs font-medium" style={{ color: '#016368' }}>
                                {actualVsAverageData.peerCount} {t('pd.ava_peers_ready')}
                              </p>
                            )}
                          </div>
                        ) : (
                        <ZoomableChart width="100%" height="100%">
                          <ComposedChart data={actualVsAverageData.data} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                            <XAxis
                              dataKey="tsLabel"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 10, fill: '#9ca3af' }}
                              dy={10}
                              interval="preserveStartEnd"
                              minTickGap={24}
                            />
                            <YAxis 
                              axisLine={false} 
                              tickLine={false} 
                              tick={{ fontSize: 10, fill: '#9ca3af' }} 
                              // FIX: Usa Number(val) per sicurezza
                              tickFormatter={(val) => Number(val).toFixed(2)}
                            />
                            <Tooltip
                              content={({ active, payload, label }) => {
                                if (!active || !payload || payload.length === 0) return null;
                                const DESCRIPTIONS: Record<string, string> = {
                                  actual: 'Measured consumption of this site, divided by the site area',
                                  average: 'Measured average of comparable stores (same use type)',
                                  range: 'Min and max across the comparable stores',
                                  benchmark: 'Annual EUI target from Project Settings, scaled to this period',
                                };
                                return (
                                  <div className="bg-white/95 backdrop-blur-md p-3 rounded-xl shadow-xl border border-gray-100 max-w-[280px]">
                                    <p className="text-xs font-semibold text-gray-700 mb-2">{label}</p>
                                    <div className="space-y-1.5">
                                      {payload.map((entry: any) => {
                                        const key = String(entry.dataKey);
                                        const valueText = Array.isArray(entry.value)
                                          ? `${Number(entry.value[0]).toFixed(3)} – ${Number(entry.value[1]).toFixed(3)} kWh/m²`
                                          : `${Number(entry.value).toFixed(3)} kWh/m²`;
                                        return (
                                          <div key={key}>
                                            <div className="flex items-center justify-between gap-6">
                                              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-800">
                                                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: entry.color || entry.stroke || '#94a3b8' }} />
                                                {entry.name}
                                              </span>
                                              <span className="text-[11px] font-bold text-gray-900 tabular-nums whitespace-nowrap">{valueText}</span>
                                            </div>
                                            {DESCRIPTIONS[key] && (
                                              <p className="text-[10px] text-muted-foreground pl-3.5 leading-snug">{DESCRIPTIONS[key]}</p>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                );
                              }}
                            />
                            <Legend verticalAlign="top" height={36} iconType="plainline" wrapperStyle={{ fontSize: '12px' }}/>

                            {/* BAND: Peer Range (Area) — solo con peer reali disponibili */}
                            {actualVsAverageData.hasPeer && (
                              <Area
                                type="monotone"
                                dataKey="range"
                                fill="#A6A6A6"
                                stroke="none"
                                fillOpacity={0.2}
                                name="Peer Range"
                                legendType="rect"
                              />
                            )}

                            {/* LINE: Peer Average */}
                            {actualVsAverageData.hasPeer && (
                              <Line
                                type="monotone"
                                dataKey="average"
                                stroke="#3A3A3A"
                                strokeWidth={1.5}
                                dot={false}
                                name={actualVsAverageData.peerCount > 0 ? `Peer Average (${actualVsAverageData.peerCount} stores)` : 'Peer Average'}
                              />
                            )}

                            {/* LINE: Benchmark (Dotted) — solo se l'EUI target e' stato salvato nei settings */}
                            {actualVsAverageData.hasBenchmark && (
                              <Line
                                type="monotone"
                                dataKey="benchmark"
                                stroke="#7E0A2F"
                                strokeWidth={2}
                                strokeDasharray="4 4"
                                dot={false}
                                name="Benchmark (EUI target)"
                              />
                            )}

                            {/* LINE: Actual (Main) */}
                            <Line 
                              type="monotone" 
                              dataKey="actual" 
                              stroke="#129E97" 
                              strokeWidth={3} 
                              dot={{ r: 3, fill: '#129E97', strokeWidth: 0 }} 
                              activeDot={{ r: 6 }} 
                              name="Actual"
                            />
                          </ComposedChart>
                        </ZoomableChart>
                        )}
                      </div>
                    </div>

                    {/* WIDGET: POWER CONSUMPTION (Real-time Breakdown) - 1/3 width */}
                    <div ref={powerConsRef} className="lg:col-span-1 bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg flex flex-col">
                        <div className="flex justify-between items-center mb-4">
                          <div>
                            <h3 className="text-base md:text-lg font-bold text-gray-800">
                              {timePeriod === 'today' ? 'Power Consumption' : 'Average Power'}
                            </h3>
                            <p className="text-xs text-muted-foreground">
                              {timePeriod === 'today' ? 'Real-time (kW)' : 'Average (kW)'}
                            </p>
                          </div>
                          <ExportButtons chartRef={powerConsRef} data={powerDistributionData} filename="power-consumption" onExpand={() => setFullscreenChart('powerCons')} />
                        </div>

                        {/* flex-wrap + a minimum width for the legend: in a
                            narrow card the donut took its fixed 160px and the
                            legend was squeezed to one word per line. */}
                        <div className="flex flex-wrap items-center justify-center gap-4 flex-1 min-h-[200px]">
                           {/* Legenda Scrollabile */}
                           <div className="space-y-2.5 flex-1 min-w-[170px] max-h-[180px] overflow-y-auto pr-2 custom-scrollbar">
                              {powerDistributionData.length === 0 ? (
                                <div className="text-sm text-muted-foreground italic">No real-time data</div>
                              ) : (
                                powerDistributionData.map((item, idx) => {
                                  // Same rows as "Energy consumption breakdown":
                                  // share of the slices drawn, value, thin bar.
                                  const slicesTotal = powerDistributionData.reduce((s, d) => s + (d.value || 0), 0);
                                  const share = slicesTotal > 0 ? (item.value / slicesTotal) * 100 : 0;
                                  return (
                                    <div key={idx}>
                                      <div className="flex items-baseline gap-2">
                                        <span className="flex items-center gap-2 min-w-0 flex-1">
                                          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                                          <span className="text-xs text-gray-600 truncate" title={item.name}>{item.name}</span>
                                        </span>
                                        <span className="text-sm md:text-base font-semibold text-gray-800 tabular-nums whitespace-nowrap">
                                          {share.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%
                                        </span>
                                        <span className="text-[11px] text-muted-foreground tabular-nums whitespace-nowrap text-right min-w-[52px]">
                                          {item.value.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kW
                                        </span>
                                      </div>
                                      <div className="mt-1 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                                        <div className="h-full rounded-full" style={{ width: `${share}%`, backgroundColor: item.color }} />
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                           </div>

                           {/* Donut Chart */}
                           <div className="relative w-32 h-32 md:w-40 md:h-40 flex-shrink-0">
                              <ZoomableChart width="100%" height="100%">
                                <PieChart>
                                  <Pie
                                    data={powerDistributionData}
                                    innerRadius="60%"
                                    outerRadius="90%"
                                    paddingAngle={2}
                                    dataKey="value"
                                    stroke="none"
                                  >
                                    {powerDistributionData.map((entry, index) => (
                                      <Cell key={`cell-${index}`} fill={entry.color} />
                                    ))}
                                  </Pie>
                                  <Tooltip trigger="click" 
                                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                                    formatter={(value: any) => [Number(value).toFixed(2) + ' kW', '']}
                                  />
                                </PieChart>
                              </ZoomableChart>
                              {/* Valore Centrale */}
                              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                <span className="text-lg md:text-xl font-bold text-slate-900 tabular-nums">
                                  {totalPowerKw.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                </span>
                                <span className="text-[11px] text-muted-foreground font-medium">kW</span>
                              </div>
                           </div>
                        </div>
                    </div>
                    {/* DEVICES CONSUMPTION (Stacked Bar Chart) - 2/3 width */}
                    <div ref={deviceConsRef} className="lg:col-span-full bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg min-h-[350px] flex flex-col">
                      <div className="flex justify-between items-center mb-4">
                        <div>
                          <h3 className="text-base md:text-lg font-bold text-gray-800">System Consumption</h3>
                          <p className="text-xs text-muted-foreground">Breakdown by {energyViewMode === 'category' ? 'System' : 'Device'} (kWh)</p>
                        </div>
                        <ExportButtons 
                          chartRef={deviceConsRef} 
                          data={deviceConsumptionData.data} 
                          filename={`devices-consumption-${timePeriod}`} 
                          onExpand={() => setFullscreenChart('deviceCons')}
                        />
                      </div>
                      
                      <div className="flex-1 w-full min-h-[250px]">
                        <ZoomableChart width="100%" height="100%">
                          <BarChart 
                            data={deviceConsumptionData.data} 
                            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={timePeriod === 'week' || timePeriod === 'month'} stroke="#f0f0f0" />
                            <XAxis 
                              dataKey="label" 
                              axisLine={false} 
                              tickLine={false} 
                              tick={({ x, y, payload, index: tickIndex }: any) => {
                                const value = payload?.value || '';
                                let display = value;
                                const needsRotation = timePeriod === 'week';

                                if (timePeriod === 'today') {
                                  // Show HH:mm
                                  if (value.includes(' ')) display = value.split(' ')[1];
                                } else if (timePeriod === 'week') {
                                  // Show "DD/MM HH:00"
                                  if (value.includes(' ')) {
                                    const [datePart, timePart] = value.split(' ');
                                    display = `${datePart} ${timePart.substring(0, 5)}`;
                                  }
                                } else if (timePeriod === 'month') {
                                  // Show DD/MM only
                                  if (value.includes(' ')) display = value.split(' ')[0];
                                } else {
                                  // year/custom: DD/MM
                                  if (value.includes(' ')) display = value.split(' ')[0];
                                }

                                if (needsRotation) {
                                  return (
                                    <text x={x} y={y + 10} textAnchor="end" fontSize={9} fill="#9ca3af" transform={`rotate(-45, ${x}, ${y + 10})`}>
                                      {display}
                                    </text>
                                  );
                                }
                                return (
                                  <text x={x} y={y + 12} textAnchor="middle" fontSize={9} fill="#9ca3af">
                                    {display}
                                  </text>
                                );
                              }}
                              height={timePeriod === 'week' ? 60 : 40}
                              interval={(() => {
                                const len = deviceConsumptionData.data.length;
                                // Su schermi stretti dimezza la densità dei tick: le label a 9px
                                // ruotate si sovrappongono in ~300px di plot area
                                const narrow = typeof window !== 'undefined' && window.innerWidth < 640;
                                if (timePeriod === 'today') return Math.max(0, Math.floor(len / (narrow ? 6 : 12)) - 1);
                                if (timePeriod === 'week') return Math.max(0, Math.floor(len / (narrow ? 10 : 28)) - 1); // ~4 per day
                                if (timePeriod === 'month') return Math.max(0, Math.floor(len / (narrow ? 8 : 15)) - 1);
                                return Math.max(0, Math.floor(len / (narrow ? 7 : 14)) - 1);
                              })()}
                            />
                            <YAxis 
                              axisLine={false} 
                              tickLine={false} 
                              tick={{ fontSize: 10, fill: '#9ca3af' }} 
                              tickFormatter={(val) => Number(val).toLocaleString('it-IT', { notation: "compact" })}
                            />
                            <Tooltip
                              cursor={{ fill: '#f9fafb', opacity: 0.5 }}
                              content={<SystemConsumptionTooltip totalLabel={energyViewMode === 'category' ? 'General (total)' : 'Total'} />}
                            />
                            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} iconType="circle" />
                            
                            {/* Generazione Dinamica delle Barre (Stack) */}
                            {deviceConsumptionData.keys.map((key, index) => (
                                <Bar 
                                    key={key} 
                                    dataKey={key} 
                                    stackId="a" 
                                    fill={getBarColor(key, index)} 
                                    radius={[index === deviceConsumptionData.keys.length - 1 ? 4 : 0, index === deviceConsumptionData.keys.length - 1 ? 4 : 0, 0, 0]}
                                    maxBarSize={60}
                                />
                            ))}
                          </BarChart>
                        </ZoomableChart>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Slide 4: Carbon Footprint & Energy Trends */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* RIGA CARBON FOOTPRINT */}
                    <div ref={carbonRef} className="lg:col-span-2 bg-foreground/95 backdrop-blur-sm rounded-xl md:rounded-2xl p-4 md:p-6 shadow-lg min-h-[350px] flex flex-col">
                      <div className="flex justify-between items-center mb-4">
                        <div>
                          <h3 className="text-base md:text-lg font-bold text-gray-800">Carbon Footprint Analysis</h3>
                          <p className="text-xs text-muted-foreground">
                            {timePeriod === 'year' && 'Monthly Comparison (Year vs Year)'}
                            {timePeriod === 'month' && 'Weekly Breakdown (Month vs Month)'}
                            {timePeriod === 'week' && 'Daily Profile (Week vs Week)'}
                            {timePeriod === 'today' && 'Hourly Emissions'}
                            {' '}- <span title={CO2_FACTOR_NOTE} className="cursor-help underline decoration-dotted decoration-muted-foreground/40 underline-offset-2">kgCO₂e</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                            <span title={CO2_FACTOR_NOTE} className="cursor-help inline-flex items-center gap-1 text-[11px] font-mono bg-gray-100 text-muted-foreground px-2 py-1 rounded border border-gray-200">
                                EF: {CO2_EMISSION_FACTOR} kg/kWh
                                <Info className="w-3 h-3 text-muted-foreground/60 shrink-0" />
                            </span>
                            <ExportButtons 
                              chartRef={carbonRef} 
                              data={carbonChartData.data} 
                              filename={`carbon-footprint-${timePeriod}`} 
                              onExpand={() => setFullscreenChart('carbon')}
                            />
                        </div>
                      </div>
                      
                      <div className="flex-1 w-full min-h-[280px]">
                        <ZoomableChart width="100%" height="100%">
                          <BarChart 
                            data={carbonChartData.data} 
                            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                            barGap={2}
                          >
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                            <XAxis
                              dataKey="bucket"
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 11, fill: '#6b7280', fontWeight: 500 }}
                              dy={10}
                              interval="preserveStartEnd"
                              minTickGap={24}
                            />
                            <YAxis 
                              axisLine={false} 
                              tickLine={false} 
                              tick={{ fontSize: 10, fill: '#9ca3af' }} 
                              tickFormatter={(val) => Number(val).toLocaleString('it-IT', { notation: "compact" })}
                              label={{ value: 'kgCO₂e', angle: -90, position: 'insideLeft', style: { fill: '#9ca3af', fontSize: 10 } }}
                            />
                            <Tooltip 
                              cursor={{ fill: '#f9fafb', opacity: 0.5 }}
                              contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                              formatter={(value: any, name: string) => [Number(value).toFixed(1) + ' kg', name]}
                            />
                            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} iconType="circle" />
                            
                            {/* Generazione Barre Dinamiche (Confronto) */}
                            {carbonChartData.series.map((s, index) => (
                                <Bar 
                                    key={s.key} 
                                    dataKey={s.key} 
                                    name={s.label} 
                                    fill={s.color} 
                                    radius={[4, 4, 0, 0]}
                                    maxBarSize={50}
                                />
                            ))}
                          </BarChart>
                        </ZoomableChart>
                      </div>
                    </div>
                  {/* CRASH-PROOF CIRCULAR DAY/NIGHT WIDGET */}
                    <div ref={trendRef} className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg min-h-[350px] flex flex-col relative overflow-hidden">
                      <div className="flex justify-between items-center mb-2 relative z-10">
                        <div>
                          <h3 className="text-lg font-bold text-gray-800">24-Hour Energy Cycle</h3>
                          <p className="text-xs text-muted-foreground">Day vs Night Consumption Ratio</p>
                        </div>
                        <ExportButtons chartRef={trendRef} data={dayNightData as any} filename="energy-cycle" onExpand={() => setFullscreenChart('trend')} />
                      </div>

                      <div className="flex-1 flex flex-col items-center justify-center relative z-10 mt-2">
                        {/* MAIN CIRCULAR DIAL */}
                        <div className="relative w-48 h-48 md:w-52 md:h-52 drop-shadow-md">
                          <ZoomableChart width="100%" height="100%">
                            <PieChart>
                              <Pie data={dayNightSummary.chartData} cx="50%" cy="50%" innerRadius="75%" outerRadius="100%" stroke="none" dataKey="value" startAngle={90} endAngle={-270}>
                                {dayNightSummary.chartData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.fill} />
                                ))}
                              </Pie>
                              <Tooltip trigger="click" formatter={(value: number) => [value.toLocaleString('it-IT', { maximumFractionDigits: 0 }) + ' kWh', 'Total']} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                            </PieChart>
                          </ZoomableChart>

                          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                            <span className="text-3xl font-black text-gray-800 tracking-tight">
                              {dayNightSummary.total.toLocaleString('it-IT', { maximumFractionDigits: 0 })}
                            </span>
                            <span className="text-[11px] text-muted-foreground font-bold uppercase tracking-widest mt-1">kWh Total</span>
                          </div>
                        </div>

                        {/* BOTTOM 2 RINGS */}
                        <div className="flex w-full justify-around mt-4 pt-4 border-t border-gray-100">
                          {/* DAY */}
                          <div className="flex flex-col items-center gap-2">
                            <div className="flex items-center gap-1">
                              <Sun className="w-3.5 h-3.5" style={{ color: "#009193" }} aria-hidden />
                              <span className="text-xs font-bold text-gray-700">DAY</span>
                            </div>
                            <div className="relative w-16 h-16">
                              <svg width="64" height="64" className="-rotate-90">
                                <circle cx="32" cy="32" r="28" stroke="#f1f5f9" strokeWidth="5" fill="none" />
                                <circle cx="32" cy="32" r="28" stroke="#009193" strokeWidth="5" fill="none" strokeDasharray="175.9" strokeDashoffset={175.9 - (dayNightSummary.dayPct / 100) * 175.9} strokeLinecap="round" className="transition-all duration-1000 ease-out" />
                              </svg>
                              <div className="absolute inset-0 flex items-center justify-center">
                                <span className="text-sm font-black text-gray-800">{dayNightSummary.splitKnown ? `${dayNightSummary.dayPct}%` : '—'}</span>
                              </div>
                            </div>
                          </div>

                          {/* NIGHT */}
                          <div className="flex flex-col items-center gap-2">
                            <div className="flex items-center gap-1">
                              <Moon className="w-3.5 h-3.5" style={{ color: "#016368" }} aria-hidden />
                              <span className="text-xs font-bold text-gray-700">NIGHT</span>
                            </div>
                            <div className="relative w-16 h-16">
                              <svg width="64" height="64" className="-rotate-90">
                                <circle cx="32" cy="32" r="28" stroke="#f1f5f9" strokeWidth="5" fill="none" />
                                <circle cx="32" cy="32" r="28" stroke="#016368" strokeWidth="5" fill="none" strokeDasharray="175.9" strokeDashoffset={175.9 - (dayNightSummary.nightPct / 100) * 175.9} strokeLinecap="round" className="transition-all duration-1000 ease-out" />
                              </svg>
                              <div className="absolute inset-0 flex items-center justify-center">
                                <span className="text-sm font-black text-gray-800">{dayNightSummary.splitKnown ? `${dayNightSummary.nightPct}%` : '—'}</span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div ref={outdoorRef} className={`${airCardClass} h-full`}>
                       <EnergyWeatherCorrelation 
                         siteId={project?.siteId} 
                         timePeriod={timePeriod}
                         dateRange={dateRange}
                       />
                    </div>
                  </div>
                </div>
              </LazySlides>
              </ModuleGate>
            )}
            
            {/* AIR QUALITY DASHBOARD (desktop; su mobile vedi MobileModuleDashboard) */}
            {activeDashboard === "air" && (!airMobileDash || isGeneratingPdf) && (
              <ModuleGate module="air" config={resolvedModuleConfig.air} demoContent={<AirDemoContent />}>
                <LazySlides current={currentSlide} forceMount={isGeneratingPdf}>
                {/* Slide 1: Overview + Building Grid */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  {/* Two columns only from 1400px: the right column is itself
                      split in two (alerts + sensor health), so at 1024-1399px
                      each widget had ~220-270px and its text broke up
                      ("TRU LAY STA", "Medium0"). Below 1400px the summary
                      takes the full width and the two widgets share a row. */}
                  <div className="w-full grid grid-cols-1 min-[1400px]:grid-cols-2 gap-4 md:gap-6">
                    {/* Air Quality Overview Card */}
                    {(() => {
                      // ONE verdict on air, the same as the site overview: the
                      // multi-pollutant index (lib/airQuality) under this site's
                      // thresholds. This card used to have its own hand-written
                      // limits, and any open alert on temperature or humidity
                      // rewrote the title to "CRITICAL · Indoor Air Quality"
                      // while the overview showed 95 / Very Good for the same air.
                      const airIdx = computeAirIndex(activeAirMetrics, { thresholds: siteThresholds });
                      let dynamicAq = airIdx ? airBand(airIdx.score).toUpperCase() : '—';

                      // Comfort (temperature / humidity) is judged apart, against
                      // the site's min/max; its alerts stay in the alerts panel.
                      const comfort = comfortStatus(activeAirMetrics, siteThresholds);
                      const comfortCritical = pdAlertStatus.alerts.filter(a =>
                        a.metric.startsWith('env.') && a.severity === 'critical' && a.id !== 'system-stale-offline'
                      ).length;
                      const comfortStale = isToday && isAirLatestStale;

                      if (isToday && isAirLatestStale) {
                        dynamicAq = '—';
                      }

                      return (
                        <div ref={airQualityRef} className={`col-span-1 ${airCardClass} flex flex-col`}>
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-5">
                            <div className="flex items-center gap-4">
                              <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full ${getAqBgColor(dynamicAq)} ${getAqColor(dynamicAq)} text-[11px] font-semibold tracking-wider uppercase whitespace-nowrap`}>
                                {isToday && !isAirLatestStale && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                                )}
                                {isToday ? (isAirLatestStale ? '-' : 'LIVE') : periodLabel}
                              </div>
                              <div>
                                <h3 className={`text-3xl font-bold tracking-tight ${getAqColor(dynamicAq)}`}>
                                  {dynamicAq}
                                </h3>
                                <p className="text-muted-foreground uppercase tracking-[0.15em] text-[9px] font-medium mt-0.5">Indoor Air Quality{airIdx && dynamicAq !== '—' ? ` · Score ${airIdx.score}` : ''}</p>
                              </div>
                              {SHOW_COMFORT_WARNINGS && !comfortStale && comfort.state !== 'no_data' && (
                                <div
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-semibold tracking-wider uppercase ${comfort.state === 'ok' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600' : comfortCritical > 0 ? 'bg-red-500/10 border-red-500/30 text-red-600' : 'bg-amber-500/10 border-amber-500/30 text-amber-600'}`}
                                  title={comfort.issues.map(c => `${c.metric === 'temperature' ? 'Temperature' : 'Humidity'} ${Math.round(c.value)}${c.metric === 'temperature' ? '°C' : '%'} — ${c.side} the ${c.limit}${c.metric === 'temperature' ? '°C' : '%'} limit`).join(' · ')}
                                >
                                  <Thermometer className="w-3 h-3" />
                                  {comfort.state === 'ok' ? 'Comfort · In range' : `Comfort · ${comfort.issues.map(c => c.metric === 'temperature' ? (c.side === 'above' ? 'Too warm' : 'Too cold') : (c.side === 'above' ? 'Too humid' : 'Too dry')).join(' · ')}`}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-3">
                              <AirDeviceSelector
                                devices={airDevices}
                                selectedIds={selectedAirDeviceIds}
                                onChange={setSelectedAirDeviceIds}
                              />
                              {/* §10.5: export = le medie REALI mostrate, non
                                  i tre valori statici dell'anagrafica */}
                              <ExportButtons chartRef={airQualityRef} data={Object.entries(activeAirMetrics).map(([metric, value]) => ({ metric, value }))} filename="air-quality" />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6">
                            <div className={airKpiCardClass}>
                              <div className="w-7 h-7 rounded-lg bg-sky-50 flex items-center justify-center mb-2">
                                <Wind className="w-3.5 h-3.5 text-sky-500" />
                              </div>
                              <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["iaq.co2"] == null ? "—" : Math.round(activeAirMetrics["iaq.co2"])}</div>
                              <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">ppm CO₂</div>
                            </div>
                            <div className={airKpiCardClass}>
                              <div className="w-7 h-7 rounded-lg bg-purple-50 flex items-center justify-center mb-2">
                                <Activity className="w-3.5 h-3.5 text-purple-500" />
                              </div>
                              <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["iaq.voc"] == null ? "—" : Math.round(activeAirMetrics["iaq.voc"])}</div>
                              <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">ppb TVOC</div>
                            </div>
                            <div className={airKpiCardClass}>
                              <div className="w-7 h-7 rounded-lg bg-orange-50 flex items-center justify-center mb-2">
                                <Thermometer className="w-3.5 h-3.5 text-orange-500" />
                              </div>
                              <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["env.temperature"] == null ? "—" : `${Math.round(activeAirMetrics["env.temperature"])}` }°</div>
                              <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">°C Temp</div>
                            </div>
                            <div className={airKpiCardClass}>
                              <div className="w-7 h-7 rounded-lg bg-cyan-50 flex items-center justify-center mb-2">
                                <Droplets className="w-3.5 h-3.5 text-cyan-500" />
                              </div>
                              <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["env.humidity"] == null ? "—" : Math.round(activeAirMetrics["env.humidity"])}</div>
                              <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">% Humidity</div>
                            </div>
                            {supportsMetric('iaq.pm25') && (
                              <div className={airKpiCardClass}>
                                <div className="w-7 h-7 rounded-lg bg-amber-50 flex items-center justify-center mb-2">
                                  <Cloud className="w-3.5 h-3.5 text-amber-600" />
                                </div>
                                <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["iaq.pm25"] == null ? "—" : Math.round(activeAirMetrics["iaq.pm25"])}</div>
                                <div className="text-[9px] text-muted-foreground tracking-wider mt-0.5">µg/m³ PM2.5</div>
                              </div>
                            )}
                            {supportsMetric('iaq.pm10') && (
                              <div className={airKpiCardClass}>
                                <div className="w-7 h-7 rounded-lg bg-amber-50 flex items-center justify-center mb-2">
                                  <Cloud className="w-3.5 h-3.5 text-amber-800" />
                                </div>
                                <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["iaq.pm10"] == null ? "—" : Math.round(activeAirMetrics["iaq.pm10"])}</div>
                                <div className="text-[9px] text-muted-foreground tracking-wider mt-0.5">µg/m³ PM10</div>
                              </div>
                            )}
                            {supportsMetric('iaq.co') && (
                              <div className={airKpiCardClass}>
                                <div className="w-7 h-7 rounded-lg bg-red-50 flex items-center justify-center mb-2">
                                  <Gauge className="w-4 h-4 text-red-500" />
                                </div>
                                <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["iaq.co"] == null ? "—" : activeAirMetrics["iaq.co"].toFixed(2)}</div>
                                <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">ppm CO</div>
                              </div>
                            )}
                            {supportsMetric('iaq.o3') && (
                              <div className={airKpiCardClass}>
                                <div className="w-7 h-7 rounded-lg bg-indigo-50 flex items-center justify-center mb-2">
                                  <Sparkles className="w-4 h-4 text-indigo-500" />
                                </div>
                                <div className="text-lg font-bold text-gray-800 leading-tight">{activeAirMetrics["iaq.o3"] == null ? "—" : Math.round(activeAirMetrics["iaq.o3"])}</div>
                                <div className="text-[9px] text-muted-foreground uppercase tracking-wider mt-0.5">ppb O₃</div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Site Alerts & Sensor Health Widgets */}
                    <div className="col-span-1 grid grid-rows-2 md:grid-rows-1 md:grid-cols-2 gap-4 h-full">
                      <div className={`${airCardClass} h-full flex flex-col`}>
                        <h3 className="text-sm font-bold text-gray-800 tracking-tight mb-3">{t('pd.site_alerts.title')}</h3>
                        <div className="flex-1 min-h-0 relative min-[1400px]:overflow-hidden">
                          {/* Su mobile il contenuto fluisce ad altezza naturale (la slide
                              scrolla già): il pattern absolute+scroll interno collassava la
                              card a solo titolo o tagliava il contenuto. Da 1400px (due colonne): layout
                              compatto con scroll interno come prima. */}
                          <div className="min-[1400px]:absolute min-[1400px]:inset-0 min-[1400px]:overflow-y-auto min-[1400px]:pr-1 stylish-scrollbar">
                            <SiteAlertsWidget alertStatus={pdAlertStatus} moduleFilter="air" />
                          </div>
                        </div>
                      </div>

                      <div className={`${airCardClass} h-full flex flex-col border border-indigo-50`}>
                        <h3 className="text-sm font-bold text-slate-800 tracking-tight mb-3 flex items-center justify-between">
                          Sensor Health
                        </h3>
                        <div className="flex-1 min-h-0 relative min-[1400px]:overflow-hidden">
                          {/* Su mobile il contenuto fluisce ad altezza naturale (la slide
                              scrolla già): il pattern absolute+scroll interno collassava la
                              card a solo titolo o tagliava il contenuto. Da 1400px (due colonne): layout
                              compatto con scroll interno come prima. */}
                          <div className="min-[1400px]:absolute min-[1400px]:inset-0 min-[1400px]:overflow-y-auto min-[1400px]:pr-1 stylish-scrollbar">
                            <SensorHealthWidget siteId={project?.siteId} moduleFilter="air" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5">
                    <BuildingOverview 
                      selectedAirDevices={selectedAirDevices}
                      deviceAverages={activeDeviceAverages}
                      airDeviceLabelById={airDeviceLabelById}
                      airCardClass={airCardClass}
                      t={t}
                    />
                  </div>
                </div>

                {/* Slide 2: Air Quality Heatmap */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  {/* Selettore monitor anche qui: nei siti multi-monitor la
                      heatmap media i device selezionati; con la selezione
                      completa mostra la media di tutti (per metrica). */}
                  <div className="mb-4 flex items-center justify-between gap-3 flex-wrap">
                    {/* max-w-full + overflow-x-auto: con 8 metriche i bottoni
                        superano i 375px e senza scroll venivano clippati */}
                    <div className="flex items-center gap-2 md:gap-4 bg-foreground/50 backdrop-blur-sm p-2 rounded-xl border border-gray-100 w-fit max-w-full overflow-x-auto">
                      {['iaq.co2', 'iaq.voc', 'iaq.pm25', 'iaq.pm10', 'iaq.co', 'iaq.o3', 'env.temperature', 'env.humidity'].filter(m => supportsMetric(m)).map(m => (
                        <button
                          key={m}
                          onClick={() => setActiveAirHeatmapMetric(m)}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all ${activeAirHeatmapMetric === m ? 'bg-teal-600 text-foreground shadow-md' : 'hover:bg-gray-100 text-muted-foreground'}`}
                        >
                          {m === 'iaq.co2' ? 'CO₂' : m === 'iaq.voc' ? 'TVOC' : m === 'iaq.pm25' ? 'PM2.5' : m === 'iaq.pm10' ? 'PM10' : m === 'iaq.co' ? 'CO' : m === 'iaq.o3' ? 'O₃' : m === 'env.temperature' ? 'TEMP' : 'HUM'}
                        </button>
                      ))}
                    </div>
                    <AirDeviceSelector
                      devices={airDevices}
                      selectedIds={selectedAirDeviceIds}
                      onChange={setSelectedAirDeviceIds}
                    />
                  </div>
                  <AirHeatmap 
                    heatmapGrid={airHeatmapGrid}
                    heatmapLegendColors={heatmapLegendColors}
                    heatmapRef={heatmapRef}
                    airCardClass={airCardClass}
                  />
                </div>

                {/* Slide 3: Trends (CO2, TVOC, Temp & Humidity) */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
                    {/* CO2 Trend Chart */}
                    <div ref={co2TrendRef} className={airCardClass}>
                      <div className="flex justify-between items-center mb-5">
                        <div>
                          <h3 className="text-base font-bold text-gray-800 tracking-tight">CO₂</h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{periodLabel} · ppm</p>
                        </div>
                        <ExportButtons chartRef={co2TrendRef} data={co2MultiSeries as any} filename="co2-trend" onExpand={() => setFullscreenChart('co2Trend')} />
                      </div>
                      <div className="relative w-full h-[260px] md:h-[200px]">
                        <ZoomableChart width="100%" height="100%">
                          <LineChart data={co2MultiSeries as any} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                            <defs>
                              <linearGradient id="gradCO2" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="16%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="16%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="33%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="33%" stopColor="#10b981" stopOpacity={0.06} />
                                <stop offset="100%" stopColor="#10b981" stopOpacity={0.06} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid {...gridStyle} />
                            <ReferenceArea y1={0} y2={1200} fill="url(#gradCO2)" fillOpacity={1} />
                            <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
                            <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'ppm', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
                            <Legend iconSize={9} wrapperStyle={{ fontSize: 10, fontWeight: 500, paddingTop: 6, fontFamily: "'Futura', sans-serif" }} />
                            {selectedAirDevices.map((d) => (
                              <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
                            ))}
                            <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="Limite" strokeOpacity={0.5} />
                          </LineChart>
                        </ZoomableChart>
                      </div>
                    </div>

                    {/* TVOC Trend Chart */}
                    <div ref={tvocTrendRef} className={airCardClass}>
                      <div className="flex justify-between items-center mb-5">
                        <div>
                          <h3 className="text-base font-bold text-gray-800 tracking-tight">TVOC</h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{periodLabel} · ppb</p>
                        </div>
                        <ExportButtons chartRef={tvocTrendRef} data={tvocMultiSeries as any} filename="tvoc-trend" onExpand={() => setFullscreenChart('tvocTrend')} />
                      </div>
                      <div className="relative w-full h-[260px] md:h-[200px]">
                        <ZoomableChart width="100%" height="100%">
                          <LineChart data={tvocMultiSeries as any} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                            <defs>
                              <linearGradient id="gradTVOC" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="16%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="16%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="58%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="58%" stopColor="#10b981" stopOpacity={0.06} />
                                <stop offset="100%" stopColor="#10b981" stopOpacity={0.06} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid {...gridStyle} />
                            <ReferenceArea y1={0} y2={600} fill="url(#gradTVOC)" fillOpacity={1} />
                            <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
                            <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'ppb', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
                            <Legend iconSize={9} wrapperStyle={{ fontSize: 10, fontWeight: 500, paddingTop: 6, fontFamily: "'Futura', sans-serif" }} />
                            {selectedAirDevices.map((d) => (
                              <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
                            ))}
                            <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="Limit" strokeOpacity={0.5} />
                          </LineChart>
                        </ZoomableChart>
                      </div>
                    </div>

                    {/* Temperature & Humidity Chart - Full Width */}
                    <div ref={tempHumidityRef} className={`lg:col-span-2 ${airCardClass}`}>
                      <div className="flex justify-between items-center mb-5">
                        <div>
                          <h3 className="text-base font-bold text-gray-800 tracking-tight">Temperature & Humidity</h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">{periodLabel} · °C / %RH</p>
                        </div>
                        <ExportButtons chartRef={tempHumidityRef} data={tempHumidityMultiSeries as any} filename="temp-humidity" onExpand={() => setFullscreenChart('tempHumidity')} />
                      </div>
                      <div className="relative w-full h-[280px] md:h-[220px]">
                        <ZoomableChart width="100%" height="100%">
                          <LineChart data={tempHumidityMultiSeries as any} margin={{ top: 5, right: 60, left: 0, bottom: 5 }}>
                            <defs>
                              <linearGradient id="gradTemp" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#ef4444" stopOpacity={0.10} />
                                <stop offset="36%" stopColor="#ef4444" stopOpacity={0.10} />
                                <stop offset="36%" stopColor="#10b981" stopOpacity={0.06} />
                                <stop offset="68%" stopColor="#10b981" stopOpacity={0.06} />
                                <stop offset="68%" stopColor="#3b82f6" stopOpacity={0.08} />
                                <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.08} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid {...gridStyle} />
                            <ReferenceArea yAxisId="temp" y1={10} y2={35} fill="url(#gradTemp)" fillOpacity={1} />
                            <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
                            <YAxis yAxisId="temp" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[(dataMin: number) => Math.floor(dataMin - 2), (dataMax: number) => Math.ceil(dataMax + 2)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: '°C', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <YAxis yAxisId="humidity" orientation="right" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: '%RH', angle: 90, position: 'insideRight', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
                            <Legend iconSize={9} wrapperStyle={{ fontSize: 10, fontWeight: 500, paddingTop: 6, fontFamily: "'Futura', sans-serif" }} />
                            {selectedAirDevices.map((d) => (
                              <Line key={`${d.id}-temp`} yAxisId="temp" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_temp`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · Temp`} />
                            ))}
                            {selectedAirDevices.map((d) => (
                              <Line key={`${d.id}-hum`} yAxisId="humidity" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_hum`} stroke={airColorById.get(d.id)} strokeWidth={1.5} strokeDasharray="5 3" opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · Humidity`} strokeOpacity={0.6} />
                            ))}
                          </LineChart>
                        </ZoomableChart>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Slide 4: Particulate Matter PM2.5 & PM10 */}
                {(supportsMetric('iaq.pm25') || supportsMetric('iaq.pm10')) && (
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* PM2.5 Chart */}
                    <div ref={pm25Ref} className={airCardClass}>
                      <div className="flex justify-between items-center mb-5">
                        <div>
                          <h3 className="text-base font-bold text-gray-800 tracking-tight">PM2.5</h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">Fine Particulate · {periodLabel}</p>
                        </div>
                        <ExportButtons chartRef={pm25Ref} data={pm25MultiSeries as any} filename="pm25" onExpand={() => setFullscreenChart('pm25')} />
                      </div>
                      <div className="relative w-full h-[300px] md:h-[250px]">
                        <ZoomableChart width="100%" height="100%">
                          <LineChart data={pm25MultiSeries as any} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                            <defs>
                              <linearGradient id="gradPM25" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="50%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="50%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="70%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="70%" stopColor="#10b981" stopOpacity={0.06} />
                                <stop offset="100%" stopColor="#10b981" stopOpacity={0.06} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid {...gridStyle} />
                            <ReferenceArea y1={0} y2={50} fill="url(#gradPM25)" fillOpacity={1} />
                            <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
                            <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'µg/m³', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
                            <Legend iconSize={9} wrapperStyle={{ fontSize: 10, fontWeight: 500, paddingTop: 6, fontFamily: "'Futura', sans-serif" }} />
                            {selectedAirDevices.map((d) => (
                              <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
                            ))}
                            <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="WHO Limit" strokeOpacity={0.5} />
                          </LineChart>
                        </ZoomableChart>
                      </div>
                      <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="w-4 h-[1px] rounded" style={{ backgroundColor: '#ef4444' }} />
                        <span>WHO Limit: 25 µg/m³</span>
                      </div>
                    </div>

                    {/* PM10 Chart */}
                    <div ref={pm10Ref} className={airCardClass}>
                      <div className="flex justify-between items-center mb-5">
                        <div>
                          <h3 className="text-base font-bold text-gray-800 tracking-tight">PM10</h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">Coarse Particulate · {periodLabel}</p>
                        </div>
                        <ExportButtons chartRef={pm10Ref} data={pm10MultiSeries as any} filename="pm10" onExpand={() => setFullscreenChart('pm10')} />
                      </div>
                      <div className="relative w-full h-[300px] md:h-[250px]">
                        <ZoomableChart width="100%" height="100%">
                          <LineChart data={pm10MultiSeries as any} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                            <defs>
                              <linearGradient id="gradPM10" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="37.5%" stopColor="#ef4444" stopOpacity={0.12} />
                                <stop offset="37.5%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="68.75%" stopColor="#eab308" stopOpacity={0.08} />
                                <stop offset="68.75%" stopColor="#10b981" stopOpacity={0.06} />
                                <stop offset="100%" stopColor="#10b981" stopOpacity={0.06} />
                              </linearGradient>
                            </defs>
                            <CartesianGrid {...gridStyle} />
                            <ReferenceArea y1={0} y2={80} fill="url(#gradPM10)" fillOpacity={1} />
                            <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
                            <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'µg/m³', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
                            <Legend iconSize={9} wrapperStyle={{ fontSize: 10, fontWeight: 500, paddingTop: 6, fontFamily: "'Futura', sans-serif" }} />
                            {selectedAirDevices.map((d) => (
                              <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
                            ))}
                            <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="WHO Limit" strokeOpacity={0.5} />
                          </LineChart>
                        </ZoomableChart>
                      </div>
                      <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span className="w-4 h-[1px] rounded" style={{ backgroundColor: '#ef4444' }} />
                        <span>WHO Limit: 50 µg/m³</span>
                      </div>
                    </div>

                    {/* Real-time PM indicators */}
                    <div className="lg:col-span-2 grid grid-cols-2 md:grid-cols-4 gap-4">
                      {(() => {
                        const pm25In = airIndoorAvg['iaq.pm25'];
                        const q = getAirQualityLabel(pm25In, { good: 15, moderate: 25 });
                        return (
                          <div className={airCardClass + " text-center"}>
                            <div className={`text-3xl font-bold ${q.color}`}>{pm25In != null ? Math.round(pm25In) : '—'}</div>
                            <div className="text-[11px] text-muted-foreground uppercase tracking-wider mt-1.5">PM2.5 Indoor</div>
                            <div className={`text-[11px] ${q.color} mt-1 font-medium`}>● {q.label}</div>
                          </div>
                        );
                      })()}
                      {(() => {
                        const pm25Out = outdoorAirAvg.pm2_5;
                        const q = getAirQualityLabel(pm25Out, { good: 15, moderate: 25 });
                        return (
                          <div className={airCardClass + " text-center"}>
                            <div className={`text-3xl font-bold ${q.color}`}>{pm25Out != null ? Math.round(pm25Out) : '—'}</div>
                            <div className="text-[11px] text-muted-foreground uppercase tracking-wider mt-1.5">PM2.5 Outdoor</div>
                            <div className={`text-[11px] ${q.color} mt-1 font-medium`}>● {q.label}</div>
                          </div>
                        );
                      })()}
                      {(() => {
                        const pm10In = airIndoorAvg['iaq.pm10'];
                        const q = getAirQualityLabel(pm10In, { good: 25, moderate: 50 });
                        return (
                          <div className={airCardClass + " text-center"}>
                            <div className={`text-3xl font-bold ${q.color}`}>{pm10In != null ? Math.round(pm10In) : '—'}</div>
                            <div className="text-[11px] text-muted-foreground uppercase tracking-wider mt-1.5">PM10 Indoor</div>
                            <div className={`text-[11px] ${q.color} mt-1 font-medium`}>● {q.label}</div>
                          </div>
                        );
                      })()}
                      {(() => {
                        const pm10Out = outdoorAirAvg.pm10;
                        const q = getAirQualityLabel(pm10Out, { good: 25, moderate: 50 });
                        return (
                          <div className={airCardClass + " text-center"}>
                            <div className={`text-3xl font-bold ${q.color}`}>{pm10Out != null ? Math.round(pm10Out) : '—'}</div>
                            <div className="text-[11px] text-muted-foreground uppercase tracking-wider mt-1.5">PM10 Outdoor</div>
                            <div className={`text-[11px] ${q.color} mt-1 font-medium`}>● {q.label}</div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
                )}

                {/* Slide 5: CO & O3 */}
                {(supportsMetric('iaq.co') || supportsMetric('iaq.o3')) && (
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* CO & O3 Combined Chart */}
                    <div ref={coO3Ref} className={`lg:col-span-2 ${airCardClass}`}>
                      <div className="flex justify-between items-center mb-5">
                        <div>
                          <h3 className="text-base font-bold text-gray-800 tracking-tight">CO & O₃</h3>
                          <p className="text-[11px] text-muted-foreground mt-0.5">Carbon Monoxide · Ozone · {periodLabel}</p>
                        </div>
                        <ExportButtons chartRef={coO3Ref} data={coO3MultiSeries as any} filename="co-o3" onExpand={() => setFullscreenChart('coO3')} />
                      </div>
                      <div className="relative w-full h-[320px] md:h-[280px]">
                        <ZoomableChart width="100%" height="100%">
                          <LineChart data={coO3MultiSeries as any} margin={{ top: 5, right: 60, left: 0, bottom: 5 }}>
                            <CartesianGrid {...gridStyle} />
                            <ReferenceArea yAxisId="co" y1={0} y2={2} fill="#10b981" fillOpacity={0.03} />
                            <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
                            <YAxis yAxisId="co" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'CO PPM', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <YAxis yAxisId="o3" orientation="right" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'O₃ PPB', angle: 90, position: 'insideRight', style: { ...axisStyle, textAnchor: 'middle' } }} />
                            <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
                            <Legend iconSize={9} wrapperStyle={{ fontSize: 10, fontWeight: 500, paddingTop: 6, fontFamily: "'Futura', sans-serif" }} />
                            {selectedAirDevices.map((d) => (
                              <Line key={`${d.id}-co`} yAxisId="co" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_co`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · CO`} />
                            ))}
                            {selectedAirDevices.map((d) => (
                              <Line key={`${d.id}-o3`} yAxisId="o3" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_o3`} stroke={airColorById.get(d.id)} strokeWidth={1.5} strokeDasharray="5 3" opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · O₃`} strokeOpacity={0.6} />
                            ))}
                          </LineChart>
                        </ZoomableChart>
                      </div>
                    </div>

                    {/* Real-time Gas indicators */}
                    {(() => {
                      const coVal = airIndoorAvg['iaq.co'];
                      const coLimit = 9;
                      const coPct = coVal != null ? Math.min((coVal / coLimit) * 100, 100) : 0;
                      const coQ = getAirQualityLabel(coVal, { good: 4, moderate: 9 });
                      return (
                        <div className={airCardClass}>
                          <div className="flex items-center gap-3 mb-4">
                            <div className="w-8 h-8 rounded-xl bg-red-50 flex items-center justify-center">
                              <Gauge className="w-4 h-4 text-red-500" />
                            </div>
                            <h3 className="text-base font-bold text-gray-800 tracking-tight">CO</h3>
                          </div>
                          <div className="flex items-end gap-6">
                            <div className="flex-1">
                              <div className={`text-4xl font-bold tracking-tight ${coQ.color}`}>{coVal != null ? coVal.toFixed(1) : '—'}</div>
                              <div className="text-[11px] text-muted-foreground mt-1">ppm · {periodLabel}</div>
                            </div>
                            <div className="text-right">
                              <div className="text-[11px] text-muted-foreground uppercase tracking-wider mb-0.5">Limit</div>
                              <div className="text-lg font-semibold text-gray-700">{coLimit} ppm</div>
                              <div className={`text-[11px] ${coQ.color} mt-1 font-medium`}>● {coQ.label}</div>
                            </div>
                          </div>
                          <div className="mt-4 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-emerald-400 to-emerald-500 rounded-full transition-all duration-700" style={{ width: `${coPct}%` }} />
                          </div>
                        </div>
                      );
                    })()}

                    {(() => {
                      const o3Val = airIndoorAvg['iaq.o3'];
                      const o3Limit = 100;
                      const o3Pct = o3Val != null ? Math.min((o3Val / o3Limit) * 100, 100) : 0;
                      const o3Q = getAirQualityLabel(o3Val, { good: 50, moderate: 100 });
                      return (
                        <div className={airCardClass}>
                          <div className="flex items-center gap-3 mb-4">
                            <div className="w-8 h-8 rounded-xl bg-indigo-50 flex items-center justify-center">
                              <Sparkles className="w-4 h-4 text-indigo-500" />
                            </div>
                            <h3 className="text-base font-bold text-gray-800 tracking-tight">O₃</h3>
                          </div>
                          <div className="flex items-end gap-6">
                            <div className="flex-1">
                              <div className={`text-4xl font-bold tracking-tight ${o3Q.color}`}>{o3Val != null ? Math.round(o3Val) : '—'}</div>
                              <div className="text-[11px] text-muted-foreground mt-1">ppb · {periodLabel}</div>
                            </div>
                            <div className="text-right">
                              <div className="text-[11px] text-muted-foreground uppercase tracking-wider mb-0.5">WHO Limit</div>
                              <div className="text-lg font-semibold text-gray-700">{o3Limit} ppb</div>
                              <div className={`text-[11px] ${o3Q.color} mt-1 font-medium`}>● {o3Q.label}</div>
                            </div>
                          </div>
                          <div className="mt-4 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                            <div className="h-full bg-gradient-to-r from-emerald-400 to-emerald-500 rounded-full transition-all duration-700" style={{ width: `${o3Pct}%` }} />
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
                )}
              </LazySlides>
              </ModuleGate>
            )}
            
            {/* WATER DASHBOARD */}
            {activeDashboard === "water" && (!waterMobileDash || isGeneratingPdf) && (
              <ModuleGate module="water" config={resolvedModuleConfig.water} demoContent={<WaterDemoContent />}>
                <LazySlides current={currentSlide} forceMount={isGeneratingPdf}>
                {/* Slide 1: Consumo idrico & Distribuzione */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Consumo mensile */}
                    <div ref={waterConsumptionRef} className="lg:col-span-2 bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <div className="flex justify-between items-center mb-4">
                        <div>
                          <h3 className="text-lg font-bold text-gray-800">Water Consumption</h3>
                          <p className="text-xs text-muted-foreground">Confronto con target e anno precedente</p>
                        </div>
                        <ExportButtons chartRef={waterConsumptionRef} data={filteredWaterData} filename="water-consumption" onExpand={() => setFullscreenChart('waterConsumption')} />
                      </div>
                      <ZoomableChart width="100%" height={280}>
                        <AreaChart data={filteredWaterData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                          <defs>
                            <linearGradient id="waterGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="hsl(200, 80%, 50%)" stopOpacity={0.4}/>
                              <stop offset="95%" stopColor="hsl(200, 80%, 50%)" stopOpacity={0}/>
                            </linearGradient>
                          </defs>
                          <CartesianGrid {...gridStyle} />
                          <XAxis dataKey="label" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={24} />
                          <YAxis tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} label={{ value: 'm³', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                          <Tooltip {...tooltipStyle} />
                          <Legend wrapperStyle={{ fontSize: 11, fontWeight: 500, paddingTop: 10 }} />
                          <Area type="monotone" dataKey="consumption" stroke="hsl(200, 80%, 50%)" strokeWidth={2.5} fill="url(#waterGradient)" name="Current Consumption" />
                          <Line type="monotone" dataKey="target" stroke="hsl(150, 60%, 45%)" strokeWidth={2} strokeDasharray="5 5" dot={false} name="Target" />
                          <Line type="monotone" dataKey="lastYear" stroke="hsl(0, 0%, 60%)" strokeWidth={1.5} strokeDasharray="3 3" dot={false} name="Previous Year" />
                        </AreaChart>
                      </ZoomableChart>
                    </div>

                    {/* Distribuzione consumo */}
                    <div ref={waterDistributionRef} className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <div className="flex justify-between items-center mb-4">
                        <h3 className="text-lg font-bold text-gray-800">Consumption Distribution</h3>
                        <ExportButtons chartRef={waterDistributionRef} data={waterDistributionData} filename="water-distribution" />
                      </div>
                      <div className="flex items-center gap-6">
                        <div className="space-y-2">
                          {waterDistributionData.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                              <span className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }} />
                              <span className="text-sm text-gray-600">{item.name}</span>
                              <span className="text-sm font-semibold text-gray-800 ml-auto">{item.value}%</span>
                            </div>
                          ))}
                        </div>
                        <div className="relative w-40 h-40">
                          <ZoomableChart width="100%" height="100%">
                            <PieChart>
                              <Pie data={waterDistributionData} innerRadius={45} outerRadius={65} paddingAngle={2} dataKey="value">
                                {waterDistributionData.map((entry, index) => (
                                  <Cell key={`cell-${index}`} fill={entry.color} />
                                ))}
                              </Pie>
                            </PieChart>
                          </ZoomableChart>
                          <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <Droplet className="w-6 h-6 text-blue-500 mb-1" />
                            <span className="text-xs text-muted-foreground">m³/mese</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* KPI Cards */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-5 shadow-lg text-center">
                        <p className="text-sm text-muted-foreground mb-1">Total Consumption</p>
                        <p className="text-3xl font-bold text-blue-500">18,740</p>
                        <p className="text-xs text-muted-foreground mt-1">m³ / year</p>
                        <div className="mt-2 text-xs text-emerald-500 font-medium">↓ 12% vs last year</div>
                      </div>
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-5 shadow-lg text-center">
                        <p className="text-sm text-muted-foreground mb-1">Estimated Cost</p>
                        <p className="text-3xl font-bold text-gray-800">
                          <Money amount={24562} source="EUR"
                            display={displayCurrency} />
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">/ year</p>
                        <div className="mt-2 text-xs text-emerald-500 font-medium">
                          ↓ <Money amount={3200} source="EUR"
                              display={displayCurrency} /> saved
                        </div>
                      </div>
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-5 shadow-lg text-center">
                        <p className="text-sm text-muted-foreground mb-1">{t('energy.efficiency')}</p>
                        <p className={`text-3xl font-bold ${
                          efficiencyData.delta === null ? 'text-muted-foreground' :
                          efficiencyData.delta < 0 ? 'text-emerald-500' : 
                          efficiencyData.delta === 0 ? 'text-muted-foreground' : 'text-red-500'
                        }`}>
                          {efficiencyData.delta === null ? 'N/A' :
                           efficiencyData.delta === 0 ? '0%' :
                           `${efficiencyData.delta > 0 ? '+' : ''}${efficiencyData.delta}%`}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">{efficiencySubtitle}</p>
                        {efficiencyData.delta !== null && efficiencyData.delta !== 0 && (
                          <div className={`mt-2 text-xs font-medium ${
                            efficiencyData.delta < 0 ? 'text-emerald-500' : 'text-red-500'
                          }`}>
                            {efficiencyData.delta < 0 ? '↑' : '↓'} {language === 'it' ? 'efficienza' : 'efficiency'}
                          </div>
                        )}
                      </div>
                      <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-5 shadow-lg text-center">
                        <p className="text-sm text-muted-foreground mb-1">{language === 'it' ? 'Perdite Rilevate' : 'Leaks Detected'}</p>
                        {(() => {
                          const waterAlertCount = filterAlertsByModule(pdAlertStatus?.alerts ?? [], 'water').length;
                          return (
                            <>
                              <p className={`text-3xl font-bold ${waterAlertCount > 0 ? 'text-amber-500' : 'text-emerald-500'}`}>
                                {waterAlertCount}
                              </p>
                              {waterAlertCount > 0 && (
                                <>
                                  <p className="text-xs text-muted-foreground mt-1">{language === 'it' ? 'zone con anomalie' : 'zones with anomalies'}</p>
                                  <div className="mt-2 flex items-center gap-1 text-xs text-red-500 font-medium"><AlertTriangle className="w-3 h-3 shrink-0" aria-hidden />{language === 'it' ? 'Richiede attenzione' : 'Requires attention'}</div>
                                </>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Slide 2: Perdite & Trend Giornaliero */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Rilevamento Perdite */}
                    <div ref={waterLeaksRef} className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <div className="flex justify-between items-center mb-4">
                        <div>
                          <h3 className="text-lg font-bold text-gray-800">Leak Detection</h3>
                          <p className="text-xs text-muted-foreground">Critical zones monitoring</p>
                        </div>
                        <ExportButtons chartRef={waterLeaksRef} data={waterLeaksData} filename="water-leaks" />
                      </div>
                      <div className="space-y-3">
                        {waterLeaksData.map((zone, idx) => (
                          <div key={idx} className="flex items-center gap-3 p-3 rounded-xl bg-gray-50 hover:bg-gray-100 transition-colors">
                            <div className={`w-3 h-3 rounded-full ${
                              zone.status === 'critical' ? 'bg-red-500 animate-pulse' : 
                              zone.status === 'warning' ? 'bg-amber-500' : 'bg-emerald-500'
                            }`} />
                            <div className="flex-1">
                              <div className="text-sm font-medium text-gray-700">{zone.zone}</div>
                              <div className="text-xs text-muted-foreground">
                                {zone.status === 'ok' ? 'No anomaly' : `Detected: ${zone.detected}`}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className={`text-lg font-bold ${
                                zone.status === 'critical' ? 'text-red-500' : 
                                zone.status === 'warning' ? 'text-amber-500' : 'text-emerald-500'
                              }`}>{zone.leakRate}%</div>
                              <div className="text-xs text-muted-foreground">leak rate</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Trend Giornaliero */}
                    <div ref={waterTrendRef} className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <div className="flex justify-between items-center mb-4">
                        <div>
                          <h3 className="text-lg font-bold text-gray-800">Daily Consumption Trend</h3>
                          <p className="text-xs text-muted-foreground">Peaks and hourly consumption</p>
                        </div>
                        <ExportButtons chartRef={waterTrendRef} data={waterDailyTrendData} filename="water-daily-trend" onExpand={() => setFullscreenChart('waterTrend')} />
                      </div>
                      <ZoomableChart width="100%" height={280}>
                        <BarChart data={waterDailyTrendData} margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                          <CartesianGrid {...gridStyle} />
                          <XAxis dataKey="hour" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={20} />
                          <YAxis tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} label={{ value: 'litri', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                          <Tooltip {...tooltipStyle} />
                          <Bar dataKey="consumption" name="Consumption">
                            {waterDailyTrendData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.peak ? 'hsl(200, 80%, 40%)' : 'hsl(200, 60%, 60%)'} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ZoomableChart>
                    </div>

                    {/* Efficienza Settimanale */}
                    <div ref={waterEfficiencyRef} className="lg:col-span-2 bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <div className="flex justify-between items-center mb-4">
                        <div>
                          <h3 className="text-lg font-bold text-gray-800">Weekly Efficiency</h3>
                          <p className="text-xs text-muted-foreground">Usage/waste ratio</p>
                        </div>
                        <ExportButtons chartRef={waterEfficiencyRef} data={waterEfficiencyData} filename="water-efficiency" />
                      </div>
                      <ZoomableChart width="100%" height={200}>
                        <BarChart data={waterEfficiencyData} layout="vertical" margin={{ top: 5, right: 30, left: 60, bottom: 5 }}>
                          <CartesianGrid {...gridStyle} />
                          <XAxis type="number" domain={[0, 100]} tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} tickFormatter={(v) => `${v}%`} />
                          <YAxis type="category" dataKey="week" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} />
                          <Tooltip {...tooltipStyle} />
                          <Legend wrapperStyle={{ fontSize: 11, fontWeight: 500, paddingTop: 10 }} />
                          <Bar dataKey="efficiency" stackId="a" fill="hsl(150, 60%, 45%)" name="Efficiency" radius={[0, 0, 0, 0]} />
                          <Bar dataKey="waste" stackId="a" fill="hsl(0, 60%, 60%)" name="Waste" radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ZoomableChart>
                    </div>
                  </div>
                </div>

                {/* Slide 3: Qualità Acqua */}
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-4">
                  <div className="w-full grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* Qualità Acqua Chart */}
                    <div ref={waterQualityRef} className="lg:col-span-2 bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <div className="flex justify-between items-center mb-4">
                        <div>
                          <h3 className="text-lg font-bold text-gray-800">Water Quality Parameters</h3>
                          <p className="text-xs text-muted-foreground">pH, Turbidity, Residual Chlorine</p>
                        </div>
                        <ExportButtons chartRef={waterQualityRef} data={waterQualityData} filename="water-quality" onExpand={() => setFullscreenChart('waterQuality')} />
                      </div>
                      <ZoomableChart width="100%" height={280}>
                        <LineChart data={waterQualityData} margin={{ top: 5, right: 60, left: 10, bottom: 5 }}>
                          <CartesianGrid {...gridStyle} />
                          <XAxis dataKey="time" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={24} />
                          <YAxis yAxisId="ph" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} domain={[6.5, 8]} label={{ value: 'pH', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
                          <YAxis yAxisId="other" orientation="right" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} domain={[0, 2]} label={{ value: 'NTU / mg/L', angle: 90, position: 'insideRight', style: { ...axisStyle, textAnchor: 'middle' } }} />
                          <Tooltip {...tooltipStyle} />
                          <Legend wrapperStyle={{ fontSize: 11, fontWeight: 500, paddingTop: 10 }} />
                          <Line yAxisId="ph" type="monotone" dataKey="ph" stroke="hsl(200, 80%, 50%)" strokeWidth={2.5} dot={{ fill: 'hsl(200, 80%, 50%)', strokeWidth: 0, r: 4 }} activeDot={{ r: 6 }} name="pH" />
                          <Line yAxisId="other" type="monotone" dataKey="turbidity" stroke="hsl(30, 80%, 50%)" strokeWidth={2.5} dot={{ fill: 'hsl(30, 80%, 50%)', strokeWidth: 0, r: 4 }} activeDot={{ r: 6 }} name="Turbidity (NTU)" />
                          <Line yAxisId="other" type="monotone" dataKey="chlorine" stroke="hsl(150, 60%, 45%)" strokeWidth={2.5} dot={{ fill: 'hsl(150, 60%, 45%)', strokeWidth: 0, r: 4 }} activeDot={{ r: 6 }} name="Chlorine (mg/L)" />
                        </LineChart>
                      </ZoomableChart>
                    </div>

                    {/* Indicatori Qualità */}
                    <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <h3 className="text-lg font-bold text-gray-800 mb-4">pH - Acidity</h3>
                      <div className="flex items-center gap-6">
                        <div className="flex-1">
                          <div className="text-4xl font-bold text-blue-500">7.2</div>
                          <div className="text-sm text-muted-foreground">current value</div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-muted-foreground mb-1">Optimal range</div>
                          <div className="text-lg font-semibold text-gray-700">6.5 - 8.5</div>
                          <div className="text-xs text-emerald-500 mt-1">● Optimal</div>
                        </div>
                      </div>
                      <div className="mt-4 h-3 bg-gradient-to-r from-red-400 via-emerald-400 to-blue-400 rounded-full overflow-hidden relative">
                        <div className="absolute h-full w-1 bg-white shadow-lg" style={{ left: '47%' }} />
                      </div>
                      <div className="flex justify-between text-xs text-muted-foreground mt-1">
                        <span>Acidic (6)</span>
                        <span>Neutral (7)</span>
                        <span>Basic (9)</span>
                      </div>
                    </div>

                    <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <h3 className="text-lg font-bold text-gray-800 mb-4">Turbidity</h3>
                      <div className="flex items-center gap-6">
                        <div className="flex-1">
                          <div className="text-4xl font-bold text-amber-500">0.9</div>
                          <div className="text-sm text-muted-foreground">NTU (current)</div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-muted-foreground mb-1">WHO Limit</div>
                          <div className="text-lg font-semibold text-gray-700">&lt; 4 NTU</div>
                          <div className="text-xs text-emerald-500 mt-1">● Excellent</div>
                        </div>
                      </div>
                      <div className="mt-4 h-2 bg-gray-200 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-emerald-400 to-emerald-500 rounded-full" style={{ width: '22%' }} />
                      </div>
                    </div>

                    <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <h3 className="text-lg font-bold text-gray-800 mb-4">Residual Chlorine</h3>
                      <div className="flex items-center gap-6">
                        <div className="flex-1">
                          <div className="text-4xl font-bold text-emerald-500">0.5</div>
                          <div className="text-sm text-muted-foreground">mg/L (current)</div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-muted-foreground mb-1">Ideal range</div>
                          <div className="text-lg font-semibold text-gray-700">0.2 - 1.0</div>
                          <div className="text-xs text-emerald-500 mt-1">● In range</div>
                        </div>
                      </div>
                      <div className="mt-4 h-2 bg-gray-200 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-emerald-400 to-emerald-500 rounded-full" style={{ width: '50%' }} />
                      </div>
                    </div>

                    <div className="bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg">
                      <h3 className="text-lg font-bold text-gray-800 mb-4">Water Temperature</h3>
                      <div className="flex items-center gap-6">
                        <div className="flex-1">
                          <div className="text-4xl font-bold text-blue-500">18.5</div>
                          <div className="text-sm text-muted-foreground">°C (current)</div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-muted-foreground mb-1">Comfort range</div>
                          <div className="text-lg font-semibold text-gray-700">15 - 25 °C</div>
                          <div className="text-xs text-emerald-500 mt-1">● Ideal</div>
                        </div>
                      </div>
                      <div className="mt-4 h-2 bg-gray-200 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-sky-400 to-blue-500 rounded-full" style={{ width: '35%' }} />
                      </div>
                    </div>
                  </div>
                </div>
              </LazySlides>
              </ModuleGate>
            )}
            
            {/* CERTIFICATION DASHBOARDS (Fully Dynamic and High Contrast) */}
            {activeDashboard === "certification" && hasCertifications && !certMobileDash && (() => {
              const activeCertsCount = [leedCert, wellCert].filter(c => c && c.status === 'active').length;
              
              // --- 1. TIMELINE DI PROGETTO REALE (Dal Database) ---
              // Leggiamo da leedTimeline che arriva dal nuovo hook (useLeedCertification)
              const projectTimeline = (leedTimeline || []).map((m: any, index: number) => {
                const totalSteps = leedTimeline?.length || 1;
                const pct = Math.round(((index + 1) / totalSteps) * 100);
                
                // Formattazione data
                let dateStr = 'TBD';
                if (m.status === 'achieved' || m.status === 'completed') {
                  dateStr = m.completed_date ? new Date(m.completed_date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : 'Done';
                } else if (m.due_date) {
                  dateStr = new Date(m.due_date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                } else if (m.start_date) {
                  dateStr = `From ${new Date(m.start_date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`;
                }

                let uiStatus = m.status;
                if (uiStatus === 'achieved') uiStatus = 'completed';

                return {
                  id: m.id,
                  title: m.requirement || m.category,
                  progressPct: pct,
                  status: uiStatus,
                  date: dateStr
                };
              });

              // Calcolo del progresso globale
              const currentProjectProgress = projectTimeline.reduce((max, m) => {
                if (m.status === 'completed') return Math.max(max, m.progressPct);
                if (m.status === 'in_progress') return Math.max(max, m.progressPct - 2); 
                return max;
              }, 0);

              // Liste filtrate per i drill-down
              const achievedMilestonesList = projectTimeline.filter(m => m.status === 'completed');
              const completedTimelineCount = achievedMilestonesList.length;
              
              const progressMilestonesList = projectTimeline.filter(m => m.status === 'in_progress' || m.status === 'pending');
              const inProgressTimelineList = progressMilestonesList;

              // Helper Colori per Timeline (FGB Palette)
              const getTimelineColor = (status: string) => {
                switch(status) {
                  case 'completed': return { dot: 'bg-[#009193]', text: 'text-[#006367]', badge: 'bg-[#a0d5d6]/30 text-[#006367] border-[#009193]/20' };
                  case 'in_progress': return { dot: 'bg-[#e63f26]', text: 'text-[#e63f26]', badge: 'bg-[#f8cbcc]/40 text-[#e63f26] border-[#e63f26]/20' };
                  case 'pending': return { dot: 'bg-[#f8cbcc]', text: 'text-muted-foreground', badge: 'bg-gray-100 text-muted-foreground border-gray-200' };
                  default: return { dot: 'bg-gray-300', text: 'text-muted-foreground', badge: 'bg-gray-100 text-gray-600 border-gray-200' };
                }
              };

              // Calcolo audit e scadenze (FGB Palette)
              const dates = [leedCert?.expiry_date, wellCert?.expiry_date].filter(Boolean).map(d => new Date(d!).getFullYear());
              const nextAudit = dates.length > 0 ? Math.min(...dates).toString() : '—';

              const getExpiryStatus = (dateStr?: string | null) => {
                if (!dateStr) return { color: 'bg-gray-400', label: 'No Expiry' };
                const daysLeft = (new Date(dateStr).getTime() - new Date().getTime()) / (1000 * 3600 * 24);
                if (daysLeft < 0) return { color: 'bg-[#911140]', label: 'Expired' }; // Burgundy
                if (daysLeft <= 365) return { color: 'bg-[#e63f26]', label: 'Expiring Soon' }; // Orange-Red
                return { color: 'bg-[#009193]', label: 'Valid' }; // Teal Primary
              };

              return (
                <div className="w-full flex-shrink-0 px-4 md:px-16 overflow-y-auto max-h-[calc(100dvh-80px)] pb-24 custom-scrollbar">
                  
                  {/* --- TOP CARDS: FLEX ACCORDION --- */}
                  <div className="flex flex-col lg:flex-row gap-4 w-full min-h-[280px] pb-8 pt-2">
                    
                    {/* LEED CARD */}
                    {hasLEED && (() => {
                      const isExpanded = expandedCert === 'leed' || (!hasBREEAM && !hasWELL);
                      const isCollapsed = expandedCert !== null && expandedCert !== 'leed';
                      
                      return (
                        <div 
                          onClick={() => setExpandedCert(expandedCert === 'leed' ? null : 'leed')}
                          className={`bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg border border-[#a0d5d6]/50 cursor-pointer overflow-hidden transition-all duration-500 ease-out flex flex-col ${
                            isExpanded ? 'lg:flex-[2_2_0%]' : isCollapsed ? 'lg:flex-[0.6_0.6_0%] opacity-80 hover:opacity-100' : 'lg:flex-1'
                          }`}
                        >
                          <div className="flex items-start gap-4 mb-4 whitespace-nowrap">
                            <img src="/leed_logo.webp" alt="LEED" className="w-14 h-14 rounded-xl object-contain shadow-sm bg-white p-1 flex-shrink-0" />
                            <div className={`transition-opacity duration-300 ${isCollapsed ? 'lg:opacity-0 lg:hidden xl:block xl:opacity-100' : 'opacity-100'}`}>
                              <h3 className="text-xl font-bold text-gray-800">{leedCert?.cert_type || 'LEED v4 O+M'}</h3>
                                                             <span className="inline-block px-3 py-1 bg-[#a0d5d6]/30 text-[#006367] border border-[#009193]/20 rounded-full text-xs font-semibold mt-1">
                                {leedCert?.cert_level || 'In Progress'}
                              </span>
                            </div>
                          </div>
                          
                          <div className="mt-auto space-y-2">
                            <div className="flex justify-between text-sm font-medium">
                              <span className="text-gray-600 truncate">{isCollapsed ? 'Prog' : 'Project Progress'}</span>
                              <span className="text-gray-800 font-bold">{currentProjectProgress}%</span>
                            </div>
                            <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div className="h-full bg-gradient-to-r from-[#a0d5d6] to-[#009193] rounded-full transition-all duration-1000" style={{ width: `${currentProjectProgress}%` }} />
                            </div>
                          </div>

                          {/* Sezione Espansa */}
                          <div className={`mt-6 pt-4 border-t border-gray-100 transition-all duration-500 overflow-hidden ${isExpanded ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0 border-transparent m-0 p-0'}`}>
                            <p className="text-sm text-gray-600 mb-4 leading-relaxed">
                              LEED evaluates the sustainability of building operations, focusing on energy, water, waste, and human experience. Ongoing monitoring is crucial for recertification.
                            </p>
                            <div>
                              <div className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Status</div>
                              <div className="font-semibold text-gray-800 capitalize">{leedCert?.status ? String(leedCert.status).replace('_', ' ') : 'Pending'}</div>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* BREEAM CARD */}
                    {hasBREEAM && (() => {
                      const isExpanded = expandedCert === 'breeam';
                      const isCollapsed = expandedCert !== null && expandedCert !== 'breeam';
                      
                      return (
                        <div 
                          onClick={() => setExpandedCert(expandedCert === 'breeam' ? null : 'breeam')}
                          className={`bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg border border-[#a0d5d6]/50 cursor-pointer overflow-hidden transition-all duration-500 ease-out flex flex-col ${
                            isExpanded ? 'lg:flex-[2_2_0%]' : isCollapsed ? 'lg:flex-[0.6_0.6_0%] opacity-80 hover:opacity-100' : 'lg:flex-1'
                          }`}
                        >
                          <div className="flex items-start gap-4 mb-4 whitespace-nowrap">
                            <div className="w-14 h-14 rounded-xl bg-[#009193] flex items-center justify-center shadow-sm flex-shrink-0">
                              <span className="text-foreground font-black text-[11px]">BREEAM</span>
                            </div>
                            <div className={`transition-opacity duration-300 ${isCollapsed ? 'lg:opacity-0 lg:hidden xl:block xl:opacity-100' : 'opacity-100'}`}>
                              <h3 className="text-xl font-bold text-gray-800">BREEAM In-Use</h3>
                              <span className="inline-block px-3 py-1 bg-gray-100 text-gray-600 rounded-full text-xs font-semibold mt-1">Pending</span>
                            </div>
                          </div>
                          
                          <div className="mt-auto space-y-2">
                            <div className="flex justify-between text-sm font-medium">
                              <span className="text-gray-600 truncate">Project Progress</span>
                              <span className="text-gray-800 font-bold">--%</span>
                            </div>
                            <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div className="h-full bg-gradient-to-r from-[#a0d5d6] to-[#009193] rounded-full transition-all duration-1000" style={{ width: '0%' }} />
                            </div>
                          </div>

                          <div className={`mt-6 pt-4 border-t border-gray-100 transition-all duration-500 overflow-hidden ${isExpanded ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0 border-transparent m-0 p-0'}`}>
                            <p className="text-sm text-gray-600 mb-4 leading-relaxed">
                              BREEAM In-Use measures sustainable asset performance. Data mapping and baseline assessments are currently underway to establish the starting score.
                            </p>
                          </div>
                        </div>
                      );
                    })()}

                    {/* WELL CARD */}
                    {hasWELL && (() => {
                      const isExpanded = expandedCert === 'well';
                      const isCollapsed = expandedCert !== null && expandedCert !== 'well';
                      
                      return (
                        <div 
                          onClick={() => setExpandedCert(expandedCert === 'well' ? null : 'well')}
                          className={`bg-foreground/95 backdrop-blur-sm rounded-2xl p-6 shadow-lg border border-[#a0d5d6]/50 cursor-pointer overflow-hidden transition-all duration-500 ease-out flex flex-col ${
                            isExpanded ? 'lg:flex-[2_2_0%]' : isCollapsed ? 'lg:flex-[0.6_0.6_0%] opacity-80 hover:opacity-100' : 'lg:flex-1'
                          }`}
                        >
                          <div className="flex items-start gap-4 mb-4 whitespace-nowrap">
                            <img src="/well_logo.webp" alt="WELL" className="w-14 h-14 rounded-xl object-contain shadow-sm bg-white p-1 flex-shrink-0" />
                            <div className={`transition-opacity duration-300 ${isCollapsed ? 'lg:opacity-0 lg:hidden xl:block xl:opacity-100' : 'opacity-100'}`}>
                              <h3 className="text-xl font-bold text-gray-800">{wellCert?.cert_type || 'WELL v2 Core'}</h3>
                                                             <span className="inline-block px-3 py-1 bg-[#a0d5d6]/30 text-[#006367] border border-[#009193]/20 rounded-full text-xs font-semibold mt-1">
                                {wellCert?.cert_level || 'In Progress'}
                              </span>
                            </div>
                          </div>
                          
                          <div className="mt-auto space-y-2">
                            <div className="flex justify-between text-sm font-medium">
                              <span className="text-gray-600 truncate">Project Progress</span>
                              <span className="text-gray-800 font-bold">15%</span>
                            </div>
                            <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div className="h-full bg-gradient-to-r from-[#a0d5d6] to-[#009193] rounded-full transition-all duration-1000" style={{ width: `15%` }} />
                            </div>
                          </div>

                          <div className={`mt-6 pt-4 border-t border-gray-100 transition-all duration-500 overflow-hidden ${isExpanded ? 'max-h-40 opacity-100' : 'max-h-0 opacity-0 border-transparent m-0 p-0'}`}>
                            <p className="text-sm text-gray-600 mb-4 leading-relaxed">
                              WELL focuses exclusively on human health and well-being, monitoring air quality, thermal comfort, water quality, and organizational policies.
                            </p>
                            <div>
                              <div className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Status</div>
                              <div className="font-semibold text-gray-800 capitalize">{wellCert?.status ? String(wellCert.status).replace('_', ' ') : 'Pending'}</div>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* --- SUMMARY WIDGETS (Cliccabili) --- */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-6">
                    <div 
                      onClick={() => setActiveWidget(activeWidget === 'active' ? null : 'active')}
                      className={`bg-foreground/95 backdrop-blur-sm rounded-xl p-5 shadow-lg text-center cursor-pointer transition-all duration-300 hover:-translate-y-1 ${activeWidget === 'active' ? 'ring-2 ring-[#009193] ring-offset-2' : 'hover:shadow-xl'}`}
                    >
                      <div className="text-4xl font-black text-[#009193] mb-2">{activeCertsCount}</div>
                      <div className="text-sm font-semibold text-gray-700">Active Certs</div>
                    </div>

                    <div 
                      onClick={() => setActiveWidget(activeWidget === 'achieved' ? null : 'achieved')}
                      className={`bg-foreground/95 backdrop-blur-sm rounded-xl p-5 shadow-lg text-center cursor-pointer transition-all duration-300 hover:-translate-y-1 ${activeWidget === 'achieved' ? 'ring-2 ring-[#009193] ring-offset-2' : 'hover:shadow-xl'}`}
                    >
                      <div className="text-4xl font-black text-[#009193] mb-2">{completedTimelineCount}</div>
                      <div className="text-sm font-semibold text-gray-700">Milestones Reached</div>
                    </div>

                    <div 
                      onClick={() => setActiveWidget(activeWidget === 'progress' ? null : 'progress')}
                      className={`bg-foreground/95 backdrop-blur-sm rounded-xl p-5 shadow-lg text-center cursor-pointer transition-all duration-300 hover:-translate-y-1 ${activeWidget === 'progress' ? 'ring-2 ring-[#e63f26] ring-offset-2' : 'hover:shadow-xl'}`}
                    >
                      <div className="text-4xl font-black text-[#e63f26] mb-2">{inProgressTimelineList.length}</div>
                      <div className="text-sm font-semibold text-gray-700">In Progress</div>
                    </div>

                    <div 
                      onClick={() => setActiveWidget(activeWidget === 'audit' ? null : 'audit')}
                      className={`bg-foreground/95 backdrop-blur-sm rounded-xl p-5 shadow-lg text-center cursor-pointer transition-all duration-300 hover:-translate-y-1 ${activeWidget === 'audit' ? 'ring-2 ring-[#911140] ring-offset-2' : 'hover:shadow-xl'}`}
                    >
                      <div className="text-3xl font-black text-[#911140] mb-2 leading-tight flex items-center justify-center min-h-[40px]">{nextAudit}</div>
                      <div className="text-sm font-semibold text-gray-700">Next Audit</div>
                    </div>
                  </div>

                  {/* --- DRILL-DOWN AREA (Sotto i widget, si espande in base al click) --- */}
                  <div className={`w-full bg-foreground/90 backdrop-blur-md rounded-3xl shadow-inner border border-gray-100 overflow-hidden transition-all duration-500 ease-in-out ${activeWidget ? 'max-h-[1000px] p-4 sm:p-8 opacity-100 mb-8' : 'max-h-0 p-0 border-none opacity-0 m-0'}`}>
                    
                    {(() => {
                      // 1. Stili avanzati per i Pallini (Bullets) e le Card
                      const getTimelineItemStyle = (status: string) => {
                        const s = String(status || '').toLowerCase();
                        if (s === 'completed' || s === 'achieved') {
                          return {
                            bulletBorder: 'border-[#009193]/30',
                            bulletBg: 'bg-[#a0d5d6]/20',
                            dot: 'bg-[#009193] shadow-[0_0_12px_rgba(0,145,147,0.7)]',
                            cardHover: 'hover:border-[#009193]/40 hover:shadow-[0_10px_40px_-10px_rgba(0,145,147,0.2)] hover:-translate-y-1.5',
                            badge: 'bg-[#a0d5d6]/30 text-[#006367] border-[#009193]/20',
                            text: 'text-gray-900',
                          };
                        }
                        if (s === 'in_progress') {
                          return {
                            bulletBorder: 'border-[#e63f26]/30',
                            bulletBg: 'bg-[#f8cbcc]/30',
                            dot: 'bg-[#e63f26] shadow-[0_0_14px_rgba(230,63,38,0.8)] animate-pulse',
                            cardHover: 'hover:border-[#e63f26]/40 hover:shadow-[0_10px_40px_-10px_rgba(230,63,38,0.2)] hover:-translate-y-1.5',
                            badge: 'bg-[#f8cbcc]/40 text-[#e63f26] border-[#e63f26]/20',
                            text: 'text-gray-900',
                          };
                        }
                        return { // pending o default
                          bulletBorder: 'border-gray-200',
                          bulletBg: 'bg-gray-50',
                          dot: 'bg-gray-300',
                          cardHover: 'hover:border-gray-300 hover:shadow-[0_10px_40px_-10px_rgba(0,0,0,0.06)] hover:-translate-y-1.5',
                          badge: 'bg-gray-100 text-muted-foreground border-gray-200',
                          text: 'text-muted-foreground',
                        };
                      };

                      // 2. Logica Intelligente per le Linee di Connessione (Sfumature perfette)
                      const getTimelineLineStyle = (currentStatus: string, nextStatus?: string) => {
                        const c = String(currentStatus || '').toLowerCase();
                        const n = String(nextStatus || '').toLowerCase();

                        if (c === 'completed' || c === 'achieved') {
                          if (n === 'completed' || n === 'achieved') return 'bg-[#009193]'; 
                          if (n === 'in_progress') return 'bg-gradient-to-b from-[#009193] to-[#e63f26]'; 
                          return 'bg-gradient-to-b from-[#009193] to-gray-200';
                        }
                        if (c === 'in_progress') {
                          if (n === 'in_progress') return 'bg-[#e63f26]';
                          return 'bg-gradient-to-b from-[#e63f26] to-gray-200';
                        }
                        return 'bg-gray-200';
                      };

                      return (
                        <>
                          {/* 1. Lista Certificazioni Attive */}
                          {activeWidget === 'active' && (
                            <div className="animate-fade-in">
                              <div className="flex items-center justify-between mb-8">
                                <h4 className="text-xl font-bold text-gray-900 flex items-center gap-3 tracking-tight">
                                  <div className="p-2 bg-[#a0d5d6]/30 rounded-xl border border-[#009193]/20 shadow-sm">
                                    <Award className="text-[#009193] w-5 h-5"/>
                                  </div>
                                  Active Certifications
                                </h4>
                              </div>
                              <div className="space-y-4">
                                {[leedCert, wellCert].filter(c => c && c.status === 'active').length === 0 ? (
                                  <div className="flex flex-col items-center justify-center py-12 bg-gray-50/50 rounded-3xl border border-dashed border-gray-200">
                                    <Award className="w-12 h-12 text-muted-foreground mb-3" />
                                    <p className="text-muted-foreground font-medium text-sm">No active certifications yet.</p>
                                  </div>
                                ) : (
                                  [leedCert, wellCert].filter(c => c && c.status === 'active').map((cert, idx) => {
                                    const expStatus = getExpiryStatus(cert?.expiry_date);
                                    return (
                                      <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-white border border-gray-100 shadow-[0_4px_20px_-5px_rgba(0,0,0,0.05)] rounded-2xl transition-all duration-300 hover:shadow-[0_10px_40px_-10px_rgba(0,145,147,0.15)] hover:-translate-y-1 hover:border-[#009193]/30 cursor-default">
                                        <div>
                                          <div className="font-bold text-gray-900 text-lg tracking-tight mb-1">{cert?.cert_type}</div>
                                          <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Issued: {cert?.issued_date ? new Date(cert.issued_date).toLocaleDateString() : 'N/A'}</div>
                                        </div>
                                        <div className="sm:text-right bg-gray-50 sm:bg-transparent p-3 sm:p-0 rounded-xl">
                                          <div className="flex items-center sm:justify-end gap-2 mb-1.5">
                                            <div className={`w-3 h-3 rounded-full ${expStatus.color} shadow-sm ring-4 ring-white`} />
                                            <span className="text-sm font-bold text-gray-800">{expStatus.label}</span>
                                          </div>
                                          <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Exp: {cert?.expiry_date ? new Date(cert.expiry_date).toLocaleDateString() : 'N/A'}</div>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          )}

                          {/* 2. Milestones Reached */}
                          {activeWidget === 'achieved' && (
                            <div className="animate-fade-in">
                              <div className="flex items-center justify-between mb-8">
                                <h4 className="text-xl font-bold text-gray-900 flex items-center gap-3 tracking-tight">
                                  <div className="p-2 bg-[#a0d5d6]/30 rounded-xl border border-[#009193]/20 shadow-sm">
                                    <Award className="text-[#009193] w-5 h-5"/>
                                  </div>
                                  Completed Milestones
                                </h4>
                                <span className="text-[11px] font-bold uppercase tracking-wider text-[#006367] bg-[#a0d5d6]/20 px-3 py-1.5 rounded-full ring-1 ring-[#009193]/20 shadow-sm">
                                  {achievedMilestonesList.length} Total
                                </span>
                              </div>

                              {achievedMilestonesList.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-12 bg-gray-50/50 rounded-3xl border border-dashed border-gray-200">
                                  <Award className="w-12 h-12 text-muted-foreground mb-3" />
                                  <p className="text-muted-foreground font-medium text-sm">No milestones reached yet.</p>
                                </div>
                              ) : (
                                <div className="space-y-0 max-h-[500px] overflow-y-auto custom-scrollbar pr-2 sm:pr-4 pb-4">
                                  {achievedMilestonesList.map((m, idx) => {
                                    const isLast = idx === achievedMilestonesList.length - 1;
                                    const style = getTimelineItemStyle('completed');

                                    return (
                                      <div key={idx} className="relative flex items-start group pb-6 sm:pb-8">
                                        {/* Seamless Line Connector */}
                                        {!isLast && (
                                          <div className={`absolute left-[15px] top-[32px] bottom-0 w-[2px] bg-[#009193] z-0 rounded-full`} />
                                        )}
                                        
                                        {/* High-End Bullet */}
                                        <div className={`relative z-10 shrink-0 flex items-center justify-center w-8 h-8 rounded-full border-[3px] mt-0 mr-4 sm:mr-6 transition-all duration-300 group-hover:scale-110 ${style.bulletBorder} ${style.bulletBg}`}>
                                          <div className={`w-2.5 h-2.5 rounded-full transition-transform duration-300 group-hover:scale-125 ${style.dot}`} />
                                        </div>

                                        {/* Card Content */}
                                        <div className="flex-1">
                                          <div className={`w-full bg-foreground/80 backdrop-blur-xl border border-gray-100 shadow-[0_4px_20px_-5px_rgba(0,0,0,0.04)] rounded-2xl p-4 sm:p-5 transition-all duration-300 cursor-default ${style.cardHover}`}>
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                                              <div className="text-[15px] sm:text-base font-bold text-gray-800 tracking-tight">{m.title}</div>
                                              <div className="flex items-center gap-3">
                                                {m.date !== 'TBD' && <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{m.date}</span>}
                                                <span className={`px-2.5 py-1 rounded-md uppercase font-bold text-[9px] tracking-wider border shadow-sm ${style.badge}`}>
                                                  Completed
                                                </span>
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 3. In Progress Timeline */}
                          {activeWidget === 'progress' && (
                            <div className="animate-fade-in">
                              <div className="flex items-center justify-between mb-8">
                                <h4 className="text-xl font-bold text-gray-900 flex items-center gap-3 tracking-tight">
                                  <div className="p-2 bg-[#f8cbcc]/40 rounded-xl border border-[#e63f26]/20 shadow-sm">
                                    <Activity className="text-[#e63f26] w-5 h-5"/>
                                  </div>
                                  Project Timeline
                                </h4>
                                <span className="text-[11px] font-bold uppercase tracking-wider text-[#e63f26] bg-[#f8cbcc]/30 px-3 py-1.5 rounded-full ring-1 ring-[#e63f26]/20 shadow-sm">
                                  {progressMilestonesList.length} Pending
                                </span>
                              </div>

                              {progressMilestonesList.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-12 bg-gray-50/50 rounded-3xl border border-dashed border-gray-200">
                                  <Activity className="w-12 h-12 text-muted-foreground mb-3" />
                                  <p className="text-muted-foreground font-medium text-sm">Project complete. No pending milestones.</p>
                                </div>
                              ) : (
                                <div className="space-y-0 max-h-[500px] overflow-y-auto custom-scrollbar pr-2 sm:pr-4 pb-4">
                                  {progressMilestonesList.map((m, idx) => {
                                    const isLast = idx === progressMilestonesList.length - 1;
                                    const nextItem = isLast ? null : progressMilestonesList[idx + 1];
                                    
                                    const style = getTimelineItemStyle(m.status);
                                    const lineStyle = getTimelineLineStyle(m.status, nextItem?.status);
                                    
                                    return (
                                      <div key={idx} className="relative flex items-start group pb-6 sm:pb-8">
                                        {/* Seamless Line Connector with Smart Gradients */}
                                        {!isLast && (
                                          <div className={`absolute left-[15px] top-[32px] bottom-0 w-[2px] z-0 rounded-full ${lineStyle}`} />
                                        )}
                                        
                                        {/* High-End Bullet */}
                                        <div className={`relative z-10 shrink-0 flex items-center justify-center w-8 h-8 rounded-full border-[3px] mt-0 mr-4 sm:mr-6 transition-all duration-300 group-hover:scale-110 ${style.bulletBorder} ${style.bulletBg}`}>
                                          <div className={`w-2.5 h-2.5 rounded-full transition-transform duration-300 group-hover:scale-125 ${style.dot}`} />
                                        </div>

                                        {/* Card Content */}
                                        <div className="flex-1">
                                          <div className={`w-full bg-foreground/80 backdrop-blur-xl border border-gray-100 shadow-[0_4px_20px_-5px_rgba(0,0,0,0.04)] rounded-2xl p-4 sm:p-5 transition-all duration-300 cursor-default ${style.cardHover}`}>
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
                                              <div className={`text-[15px] sm:text-base font-bold tracking-tight ${style.text}`}>{m.title}</div>
                                              <div className="flex items-center gap-3">
                                                {m.date !== 'TBD' && <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider whitespace-nowrap">{m.date}</span>}
                                                <span className={`px-2.5 py-1 rounded-md uppercase font-bold text-[9px] tracking-wider border shadow-sm ${style.badge}`}>
                                                  {String(m.status || '').replace('_', ' ')}
                                                </span>
                                              </div>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {/* 4. Audit Schedule */}
                          {activeWidget === 'audit' && (
                            <div className="animate-fade-in">
                              <div className="flex items-center justify-between mb-8">
                                <h4 className="text-xl font-bold text-gray-900 flex items-center gap-3 tracking-tight">
                                  <div className="p-2 bg-[#911140]/10 rounded-xl border border-[#911140]/20 shadow-sm">
                                    <FileText className="text-[#911140] w-5 h-5"/>
                                  </div>
                                  Next Audit Schedule
                                </h4>
                              </div>
                              <div className="space-y-4">
                                {[leedCert, wellCert].filter(c => c && c.expiry_date).length === 0 ? (
                                  <div className="flex flex-col items-center justify-center py-12 bg-gray-50/50 rounded-3xl border border-dashed border-gray-200">
                                    <FileText className="w-12 h-12 text-muted-foreground mb-3" />
                                    <p className="text-muted-foreground font-medium text-sm">No audits scheduled.</p>
                                  </div>
                                ) : (
                                  [leedCert, wellCert].filter(c => c && c.expiry_date).map((cert, idx) => (
                                    <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 bg-gradient-to-br from-[#911140]/5 to-transparent rounded-2xl border border-[#911140]/10 transition-all duration-300 hover:shadow-[0_10px_40px_-10px_rgba(145,17,64,0.15)] hover:-translate-y-1 hover:border-[#911140]/30 cursor-default">
                                      <div>
                                        <div className="font-bold text-gray-900 text-lg tracking-tight mb-1">{cert?.cert_type} Recertification</div>
                                                                                  <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                                            Current Level: <span className="font-bold text-[#911140]">{cert?.cert_level || 'N/A'}</span>
                                          </div>
                                      </div>
                                      <div className="sm:text-right bg-foreground/50 sm:bg-transparent p-3 sm:p-0 rounded-xl border sm:border-none border-[#911140]/10">
                                        <div className="text-[11px] uppercase tracking-wider text-[#911140] font-bold mb-1">Due By</div>
                                        <div className="text-xl font-black text-gray-900 tracking-tight">
                                          {cert?.expiry_date ? new Date(cert.expiry_date).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'TBD'}
                                        </div>
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  {/* --- LEED DETAIL SCORECARD (Tabella Crediti Originale) --- */}
                  {hasLEED && leedCert && (
                    <div className="mt-8 border-t border-gray-200 pt-8">
                      <h3 className="text-xl font-bold text-gray-800 mb-1">LEED Credit Scorecard</h3>
                      <p className="text-sm text-muted-foreground mb-6">Detailed breakdown of certification credits and points achieved.</p>
                      <LEEDCertificationWidget leedCert={leedCert} milestones={leedMilestones || []} />
                    </div>
                  )}

                </div>
              );
            })()}

            {/* BILL ANALYSIS DASHBOARD */}
            {activeDashboard === "bills" && hasBillAnalysis && (
              <div className="w-full h-full flex-shrink-0 px-4 md:px-16 overflow-y-auto pb-24">
                <BillAnalysisModule siteId={project?.siteId || ''} />
              </div>
            )}
          </div>
        </div>

        {/* Pagination Dots — banda ridotta al minimo: overlay assoluto sul
            fondo, con gradiente che sfuma in trasparente verso l'alto cosi'
            otticamente la fascia "non esiste". Su mobile i target restano
            >=44px (regola lotto 3); su desktop i comandi si fanno discreti.
            Nell'overview mobile la banda sparisce (scroll a sezioni proprio). */}
        <div
          className={`absolute bottom-0 inset-x-0 justify-center items-center gap-4 md:gap-5 pt-8 z-20 pointer-events-none bg-gradient-to-t ${materialSkin ? "from-[#EDF5F2] via-[#EDF5F2]/55" : "from-black/45 via-black/15"} to-transparent ${isMobileOverview || isMobileModuleDash ? "hidden" : "flex"}`}
          style={{ paddingBottom: "calc(0.375rem + var(--sab, 0px))" }}
        >
          <button onClick={prevSlide} disabled={currentSlide === 0} className="pointer-events-auto w-11 h-11 md:w-8 md:h-8 rounded-full border border-gray-300 hover:bg-foreground/80 disabled:opacity-30 bg-foreground/40 flex items-center justify-center transition active:scale-95 text-gray-700">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="flex gap-2 md:gap-2.5 pointer-events-auto">
            {Array(totalSlides).fill(0).map((_, idx) => (
              <button key={idx} onClick={() => setCurrentSlide(idx)} className={`h-1.5 rounded-full transition-all duration-300 ${idx === currentSlide ? "w-5 bg-fgb-secondary" : "w-1.5 bg-gray-400 hover:bg-gray-500"}`} />
            ))}
          </div>
          <button onClick={nextSlide} disabled={currentSlide === totalSlides - 1} className="pointer-events-auto w-11 h-11 md:w-8 md:h-8 rounded-full border border-gray-300 hover:bg-foreground/80 disabled:opacity-30 bg-foreground/40 flex items-center justify-center transition active:scale-95 text-gray-700">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      
      {/* Modals are already included inside the component structure above via ChartFullscreenModal calls */}
      {/* ============================================================================== */}
      {/* MODALS PER I GRAFICI A SCHERMO INTERO                                          */}
      {/* Incolla questo blocco prima dell'ultimo </div> di chiusura del componente      */}
      {/* ============================================================================== */}

{/* ENERGY: Energy Consumption Over Time */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'energyConsumption'}
        onClose={() => setFullscreenChart(null)}
        title="Energy consumption over time"
      >
        <ZoomableChart width="100%" height={500}>
          <AreaChart data={energyConsumptionData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="colorGeneralFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#009193" stopOpacity={0.18} />
                <stop offset="95%" stopColor="#009193" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="colorHVACFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0F766E" stopOpacity={0.18}/>
                <stop offset="95%" stopColor="#0F766E" stopOpacity={0}/>
              </linearGradient>
              <linearGradient id="colorLightingFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.15}/>
                <stop offset="95%" stopColor="#F59E0B" stopOpacity={0}/>
              </linearGradient>
              <linearGradient id="colorOtherFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#64748B" stopOpacity={0.12}/>
                <stop offset="95%" stopColor="#64748B" stopOpacity={0}/>
              </linearGradient>

              {/* Simulation Mode Gradients */}
              <linearGradient id="colorHVACSimFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0F766E" stopOpacity={0.15}/>
                <stop offset="95%" stopColor="#0F766E" stopOpacity={0.01}/>
              </linearGradient>
              <linearGradient id="colorLightingSimFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.12}/>
                <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.01}/>
              </linearGradient>
              <linearGradient id="colorPlugsSimFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.12}/>
                <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.01}/>
              </linearGradient>
              <linearGradient id="colorOtherSimFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#64748B" stopOpacity={0.08}/>
                <stop offset="95%" stopColor="#64748B" stopOpacity={0.01}/>
              </linearGradient>
            </defs>
            <CartesianGrid {...gridStyle} />
            <XAxis dataKey="label" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={24} />
            <YAxis tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} unit=" kW" />
            <Tooltip 
              contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
              formatter={(value: number, name: string) => [value.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' kW', name]}
              itemSorter={(item: any) => -Number(item.value)}
            />
            <Legend />

            {energyViewMode === 'category' ? (
              <>
                {!isSimulationMode && (
                  <Area type="monotone" dataKey="General" stroke={ENERGY_CATEGORY_COLORS.General} fillOpacity={1} fill="url(#colorGeneralFS)" name="General" />
                )}
                {seriesShown.Other && (
<Area 
                  type="monotone" 
                  dataKey="Other" 
                  stroke={ENERGY_CATEGORY_COLORS.Other} 
                  fillOpacity={1} 
                  fill={isSimulationMode ? "url(#colorOtherSimFS)" : "url(#colorOtherFS)"} 
                  strokeWidth={2}
                  strokeOpacity={isSimulationMode ? 0.95 : 1}
                  name={isSimulationMode ? "Other (Simulated)" : "Other"} 
                />
)}
                {(isSimulationMode || hasPlugsSeries) && (
                  <Area 
                    type="monotone" 
                    dataKey="Plugs" 
                    stroke={ENERGY_CATEGORY_COLORS.Plugs} 
                    fillOpacity={1} 
                    fill="url(#colorPlugsSimFS)" 
                    strokeWidth={2}
                    strokeOpacity={0.95}
                    name={isSimulationMode ? "Plugs (Simulated)" : "Plugs"}
                  />
                )}
                {seriesShown.Lighting && (
<Area 
                  type="monotone" 
                  dataKey="Lighting" 
                  stroke={ENERGY_CATEGORY_COLORS.Lighting} 
                  fillOpacity={1} 
                  fill={isSimulationMode ? "url(#colorLightingSimFS)" : "url(#colorLightingFS)"} 
                  strokeWidth={2}
                  strokeOpacity={isSimulationMode ? 0.95 : 1}
                  name={isSimulationMode ? "Lighting (Simulated)" : "Lighting"} 
                />
)}
                {seriesShown.HVAC && (
<Area 
                  type="monotone" 
                  dataKey="HVAC" 
                  stroke={ENERGY_CATEGORY_COLORS.HVAC} 
                  fillOpacity={1} 
                  fill={isSimulationMode ? "url(#colorHVACSimFS)" : "url(#colorHVACFS)"} 
                  strokeWidth={2}
                  strokeOpacity={isSimulationMode ? 0.95 : 1}
                  name={isSimulationMode ? "HVAC (Simulated)" : "HVAC"} 
                />
)}
              </>
            ) : (
              <>
                {deviceKeys.slice(0, 10).map((key, idx) => {
                  const color = FGB_PALETTE[idx % FGB_PALETTE.length];
                  return (
                    <Area
                      key={key}
                      type="monotone"
                      dataKey={key}
                      stroke={color}
                      fill={color}
                      fillOpacity={0.1}
                      strokeWidth={2}
                      name={key}
                    />
                  );
                })}
              </>
            )}
          </AreaChart>
        </ZoomableChart>
      </ChartFullscreenModal>

      {/* ENERGY: Actual vs Average */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'actualVsAvg'}
        onClose={() => setFullscreenChart(null)}
        title="Actual vs Average"
      >
        <ZoomableChart width="100%" height={500}>
          <ComposedChart data={actualVsAverageData.data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
            <XAxis dataKey="tsLabel" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#9ca3af' }} dy={10} interval="preserveStartEnd" minTickGap={24} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#9ca3af' }} tickFormatter={(val) => Number(val).toFixed(2)} />
            <Tooltip 
              contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
              formatter={(value: any) => [Number(value).toFixed(3) + ' kWh/m²', '']}
              labelStyle={{ color: '#374151', fontWeight: 600, marginBottom: '0.5rem' }}
            />
            <Legend verticalAlign="top" height={36} iconType="plainline" wrapperStyle={{ fontSize: '12px' }}/>

            <Area type="monotone" dataKey="range" fill="#A6A6A6" stroke="none" fillOpacity={0.2} name="Peer Range" legendType="rect" />
            <Line type="monotone" dataKey="average" stroke="#3A3A3A" strokeWidth={1.5} dot={false} name="Peer Average" />
            <Line type="monotone" dataKey="benchmark" stroke="#7E0A2F" strokeWidth={2} strokeDasharray="4 4" dot={false} name="Benchmark" />
            <Line type="monotone" dataKey="actual" stroke="#129E97" strokeWidth={3} dot={{ r: 3, fill: '#129E97', strokeWidth: 0 }} activeDot={{ r: 6 }} name="Actual" />
          </ComposedChart>
        </ZoomableChart>
      </ChartFullscreenModal>

      {/* ENERGY: Heatmap */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'heatmap'}
        onClose={() => setFullscreenChart(null)}
        title="Consumption Heatmap"
      >
        <div className="flex flex-col h-full justify-center">
          <div className="flex gap-4 h-[500px]">
            <div className="text-sm text-muted-foreground flex flex-col justify-between py-1 font-medium">
              {Array.from({ length: 24 }, (_, i) => (
                <div key={i}>{String(i).padStart(2, '0')}:00</div>
              ))}
            </div>
            <div className="flex-1 flex flex-col">
              <div className="flex-1 grid grid-cols-7 gap-1">
                {heatmapData.flat().map((val, idx) => (
                  <div key={idx} className="rounded-sm hover:opacity-80 transition-opacity" style={{ backgroundColor: heatmapColors[val] }} title={`Livello: ${val}`} />
                ))}
              </div>
              <div className="flex justify-between text-sm text-muted-foreground mt-4 font-medium px-2">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d}>{d}</span>)}
              </div>
            </div>
          </div>
        </div>
      </ChartFullscreenModal>

     {/* ENERGY: Device Consumption */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'deviceCons'}
        onClose={() => setFullscreenChart(null)}
        title="System Consumption"
      >
        <ZoomableChart width="100%" height={500}>
          <BarChart data={deviceConsumptionData.data} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={timePeriod === 'week' || timePeriod === 'month'} stroke="#f0f0f0" />
            <XAxis 
              dataKey="label" 
              axisLine={false} 
              tickLine={false} 
              tick={({ x, y, payload }: any) => {
                const value = payload?.value || '';
                let display = value;
                const needsRotation = timePeriod === 'week';

                if (timePeriod === 'today') {
                  if (value.includes(' ')) display = value.split(' ')[1];
                } else if (timePeriod === 'week') {
                  if (value.includes(' ')) {
                    const [datePart, timePart] = value.split(' ');
                    display = `${datePart} ${timePart.substring(0, 5)}`;
                  }
                } else if (timePeriod === 'month') {
                  if (value.includes(' ')) display = value.split(' ')[0];
                } else {
                  if (value.includes(' ')) display = value.split(' ')[0];
                }

                if (needsRotation) {
                  return (
                    <text x={x} y={y + 10} textAnchor="end" fontSize={10} fill="#9ca3af" transform={`rotate(-35, ${x}, ${y + 10})`}>
                      {display}
                    </text>
                  );
                }
                return (
                  <text x={x} y={y + 12} textAnchor="middle" fontSize={10} fill="#9ca3af">
                    {display}
                  </text>
                );
              }}
              height={timePeriod === 'week' ? 65 : 45}
              interval={(() => {
                const len = deviceConsumptionData.data.length;
                if (timePeriod === 'today') return Math.max(0, Math.floor(len / 16) - 1);
                if (timePeriod === 'week') return Math.max(0, Math.floor(len / 28) - 1);
                if (timePeriod === 'month') return Math.max(0, Math.floor(len / 20) - 1);
                return Math.max(0, Math.floor(len / 18) - 1);
              })()}
            />
            <YAxis 
              axisLine={false} 
              tickLine={false} 
              tick={{ fontSize: 10, fill: '#9ca3af' }} 
              tickFormatter={(val) => Number(val).toLocaleString('it-IT', { notation: "compact" })}
            />
            <Tooltip
                              cursor={{ fill: '#f9fafb', opacity: 0.5 }}
                              content={<SystemConsumptionTooltip totalLabel={energyViewMode === 'category' ? 'General (total)' : 'Total'} />}
                            />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} iconType="circle" />
            
            {/* Generazione Dinamica delle Barre (Stack) */}
            {deviceConsumptionData.keys.map((key, index) => (
                <Bar 
                    key={key} 
                    dataKey={key} 
                    stackId="a" 
                    fill={getBarColor(key, index)} 
                    radius={[index === deviceConsumptionData.keys.length - 1 ? 4 : 0, index === deviceConsumptionData.keys.length - 1 ? 4 : 0, 0, 0]}
                    maxBarSize={60}
                />
            ))}
          </BarChart>
        </ZoomableChart>
      </ChartFullscreenModal>

     {/* ENERGY: Power Consumption */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'powerCons'}
        onClose={() => setFullscreenChart(null)}
        title={timePeriod === 'today' ? 'Power Consumption (Real-time)' : 'Power Consumption (Average)'}
      >
        <div className="flex items-center gap-8 h-[500px]">
          <div className="space-y-2 flex-1 max-h-[450px] overflow-y-auto pr-4">
            {powerDistributionData.length === 0 ? (
              <div className="text-muted-foreground italic">
                {timePeriod === 'today' ? 'No real-time data' : 'No average data'}
              </div>
            ) : (
              powerDistributionData.map((item, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="text-sm text-gray-600">{item.name}</span>
                  <span className="text-sm font-semibold text-gray-800 ml-auto tabular-nums">
                    {item.value.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kW
                  </span>
                </div>
              ))
            )}
          </div>
          {/* Aggiunta la classe relative qui */}
          <div className="relative w-72 h-72 flex-shrink-0">
            <ZoomableChart width="100%" height="100%">
              <PieChart>
                <Pie
                  data={powerDistributionData}
                  innerRadius="55%"
                  outerRadius="85%"
                  paddingAngle={2}
                  dataKey="value"
                  stroke="none"
                >
                  {powerDistributionData.map((entry, index) => (
                    <Cell key={`cell-fs-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip trigger="click" 
                  contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                  formatter={(value: any) => [Number(value).toFixed(2) + ' kW', '']}
                />
              </PieChart>
            </ZoomableChart>
            
            {/* Aggiunto il Valore Centrale con grandezze testuali proporzionate */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-4xl font-bold text-slate-900 tabular-nums">
                {totalPowerKw.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
              </span>
              <span className="text-sm text-muted-foreground font-medium">kW</span>
            </div>
          </div>
        </div>
      </ChartFullscreenModal>
     {/* ENERGY: Carbon Footprint */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'carbon'}
        onClose={() => setFullscreenChart(null)}
        title="Carbon Footprint Analysis"
      >
        <ZoomableChart width="100%" height={500}>
          <BarChart data={carbonChartData.data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }} barGap={2}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
            <XAxis dataKey="bucket" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#6b7280', fontWeight: 500 }} dy={10} interval="preserveStartEnd" minTickGap={24} />
            <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#9ca3af' }} tickFormatter={(val) => Number(val).toLocaleString('it-IT', { notation: "compact" })} label={{ value: 'kgCO₂e', angle: -90, position: 'insideLeft', style: { fill: '#9ca3af', fontSize: 10 } }} />
            <Tooltip 
              cursor={{ fill: '#f9fafb', opacity: 0.5 }}
              contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
              formatter={(value: any, name: string) => [Number(value).toFixed(1) + ' kg', name]}
            />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} iconType="circle" />
            {carbonChartData.series.map((s, index) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={50} />
            ))}
          </BarChart>
        </ZoomableChart>
      </ChartFullscreenModal>

    {/* ENERGY: Day vs Night Fullscreen (Stacked Bar Chart History) */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'trend'}
        onClose={() => setFullscreenChart(null)}
        title="Day vs Night Energy History"
      >
        <ZoomableChart width="100%" height={500}>
          <BarChart data={dayNightData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }} barGap={0} barCategoryGap="10%">
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
            <XAxis dataKey="label" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} minTickGap={30} />
            <YAxis tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} unit=" kWh" tickFormatter={(val) => Number(val).toLocaleString('it-IT', { notation: "compact" })} />
            <Tooltip 
              cursor={{ fill: '#f9fafb', opacity: 0.5 }}
              contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
              formatter={(value: number, name: string) => [value.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' kWh', name === 'dayKwh' ? 'Day (08:00 - 20:00)' : 'Night (20:00 - 08:00)']}
            />
            <Legend wrapperStyle={{ fontSize: 12, fontWeight: 500, paddingTop: 10 }} formatter={(value) => value === 'dayKwh' ? 'Day (08:00 - 20:00)' : 'Night (20:00 - 08:00)'} />
            
            <Bar dataKey="nightKwh" stackId="1" fill="#016368" name="nightKwh" radius={[0, 0, 4, 4]} maxBarSize={80} />
            <Bar dataKey="dayKwh" stackId="1" fill="#009193" name="dayKwh" radius={[4, 4, 0, 0]} maxBarSize={80} />
          </BarChart>
        </ZoomableChart>
      </ChartFullscreenModal>

      {/* ENERGY: Energy vs Outdoor Condition */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'outdoor'}
        onClose={() => setFullscreenChart(null)}
        title="Energy vs Outdoor Condition"
      >
        <ZoomableChart width="100%" height={500}>
          <LineChart data={energyOutdoorLiveData as any} margin={{ top: 10, right: 80, left: 10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} />
            <XAxis dataKey="time" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={24} />
            <YAxis yAxisId="energy" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} label={{ value: 'kWh', angle: -90, position: 'insideLeft' }} />
            <YAxis yAxisId="temp" orientation="right" tick={{ ...axisStyle, fill: '#F59E0B' }} axisLine={{ stroke: '#F59E0B' }} tickLine={{ stroke: '#F59E0B' }} tickFormatter={(val) => `${Math.round(val)}°`} />
            <YAxis yAxisId="humidity" orientation="right" tick={{ ...axisStyle, fill: '#3b82f6' }} axisLine={{ stroke: '#3b82f6' }} tickLine={{ stroke: '#3b82f6' }} domain={[0, 100]} tickFormatter={(val) => `${val}%`} width={40} />
            <Tooltip {...tooltipStyle} />
            <Legend />
            <Line yAxisId="energy" type="monotone" dataKey="energy" stroke="#006367" strokeWidth={2} dot={false} name={`${energyCategoryLabel ?? 'HVAC'} (kWh)`} connectNulls />
            <Line yAxisId="temp" type="monotone" dataKey="temperature" stroke="#F59E0B" strokeWidth={2} dot={false} name="Temp (°C)" connectNulls />
            <Line yAxisId="humidity" type="monotone" dataKey="humidity" stroke="#3b82f6" strokeWidth={2} dot={false} name="Humidity (%)" connectNulls strokeDasharray="4 2" />
          </LineChart>
        </ZoomableChart>
      </ChartFullscreenModal>

      {/* AIR: CO2 Trend */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'co2Trend'}
        onClose={() => setFullscreenChart(null)}
        title={`CO₂ · ${periodLabel}`}
      >
        <div className="relative w-full h-[500px]">
          <ZoomableChart width="100%" height="100%">
            <LineChart data={co2MultiSeries as any} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
              <defs>
                <linearGradient id="gradCO2FS" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="16%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="16%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="33%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="33%" stopColor="#10b981" stopOpacity={0.05} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridStyle} />
              <ReferenceArea y1={0} y2={1200} fill="url(#gradCO2FS)" fillOpacity={1} />
              <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
              <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} />
              <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
              <Legend wrapperStyle={{ fontSize: 12, fontWeight: 500, fontFamily: "'Futura', sans-serif" }} />
              {selectedAirDevices.map((d) => (
                <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
              ))}
              <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="Limit" strokeOpacity={0.5} />
            </LineChart>
          </ZoomableChart>
        </div>
      </ChartFullscreenModal>

      {/* AIR: TVOC Trend */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'tvocTrend'}
        onClose={() => setFullscreenChart(null)}
        title={`TVOC · ${periodLabel}`}
      >
        <div className="relative w-full h-[500px]">
          <ZoomableChart width="100%" height="100%">
            <LineChart data={tvocMultiSeries as any} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
              <defs>
                <linearGradient id="gradTVOCFS" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="16%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="16%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="58%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="58%" stopColor="#10b981" stopOpacity={0.05} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridStyle} />
              <ReferenceArea y1={0} y2={600} fill="url(#gradTVOCFS)" fillOpacity={1} />
              <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
              <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} />
              <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
              <Legend wrapperStyle={{ fontSize: 12, fontWeight: 500, fontFamily: "'Futura', sans-serif" }} />
              {selectedAirDevices.map((d) => (
                <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
              ))}
              <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="Limit" strokeOpacity={0.5} />
            </LineChart>
          </ZoomableChart>
        </div>
      </ChartFullscreenModal>

      {/* AIR: Temp & Humidity */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'tempHumidity'}
        onClose={() => setFullscreenChart(null)}
        title={`Temperature & Humidity · ${periodLabel}`}
      >
        <div className="relative w-full h-[500px]">
          <ZoomableChart width="100%" height="100%">
            <LineChart data={tempHumidityMultiSeries as any} margin={{ top: 10, right: 60, left: 10, bottom: 0 }}>
              <defs>
                <linearGradient id="gradTempFS" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="36%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="36%" stopColor="#10b981" stopOpacity={0.05} />
                  <stop offset="68%" stopColor="#10b981" stopOpacity={0.05} />
                  <stop offset="68%" stopColor="#3b82f6" stopOpacity={0.07} />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.07} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridStyle} />
              <ReferenceArea yAxisId="temp" y1={10} y2={35} fill="url(#gradTempFS)" fillOpacity={1} />
              <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
              <YAxis yAxisId="temp" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[(dataMin: number) => Math.floor(dataMin - 2), (dataMax: number) => Math.ceil(dataMax + 2)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: '°C', angle: -90, position: 'insideLeft' }} />
              <YAxis yAxisId="humidity" orientation="right" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: '%RH', angle: 90, position: 'insideRight' }} />
              <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
              <Legend wrapperStyle={{ fontSize: 12, fontWeight: 500, fontFamily: "'Futura', sans-serif" }} />
              {selectedAirDevices.map((d) => (
                <Line key={`${d.id}-temp`} yAxisId="temp" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_temp`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · Temp`} />
              ))}
              {selectedAirDevices.map((d) => (
                <Line key={`${d.id}-hum`} yAxisId="humidity" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_hum`} stroke={airColorById.get(d.id)} strokeWidth={1.5} strokeDasharray="5 3" opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · Humidity`} strokeOpacity={0.6} />
              ))}
            </LineChart>
          </ZoomableChart>
        </div>
      </ChartFullscreenModal>

      {/* AIR: PM2.5 */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'pm25'}
        onClose={() => setFullscreenChart(null)}
        title={`PM2.5 · ${periodLabel}`}
      >
        <div className="relative w-full h-[500px]">
          <ZoomableChart width="100%" height="100%">
            <LineChart data={pm25MultiSeries as any} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
              <defs>
                <linearGradient id="gradPM25FS" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="50%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="50%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="70%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="70%" stopColor="#10b981" stopOpacity={0.05} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridStyle} />
              <ReferenceArea y1={0} y2={50} fill="url(#gradPM25FS)" fillOpacity={1} />
              <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
              <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'μg/m³', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
              <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
              <Legend wrapperStyle={{ fontSize: 12, fontWeight: 500, fontFamily: "'Futura', sans-serif" }} />
              {selectedAirDevices.map((d) => (
                <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
              ))}
              <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="WHO Limit" strokeOpacity={0.5} />
            </LineChart>
          </ZoomableChart>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground px-8">
          <span className="w-4 h-[1px] rounded" style={{ backgroundColor: '#ef4444' }} />
          <span>WHO Limit: 25 μg/m³</span>
        </div>
      </ChartFullscreenModal>

      {/* AIR: PM10 */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'pm10'}
        onClose={() => setFullscreenChart(null)}
        title={`PM10 · ${periodLabel}`}
      >
        <div className="relative w-full h-[500px]">
          <ZoomableChart width="100%" height="100%">
            <LineChart data={pm10MultiSeries as any} margin={{ top: 10, right: 30, left: 10, bottom: 0 }}>
              <defs>
                <linearGradient id="gradPM10FS" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="37.5%" stopColor="#ef4444" stopOpacity={0.10} />
                  <stop offset="37.5%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="68.75%" stopColor="#eab308" stopOpacity={0.07} />
                  <stop offset="68.75%" stopColor="#10b981" stopOpacity={0.05} />
                  <stop offset="100%" stopColor="#10b981" stopOpacity={0.05} />
                </linearGradient>
              </defs>
              <CartesianGrid {...gridStyle} />
              <ReferenceArea y1={0} y2={80} fill="url(#gradPM10FS)" fillOpacity={1} />
              <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
              <YAxis tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'μg/m³', angle: -90, position: 'insideLeft', style: { ...axisStyle, textAnchor: 'middle' } }} />
              <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
              <Legend wrapperStyle={{ fontSize: 12, fontWeight: 500, fontFamily: "'Futura', sans-serif" }} />
              {selectedAirDevices.map((d) => (
                <Line key={d.id} type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={airDeviceLabelById.get(d.id) || d.id} />
              ))}
              <Line type="monotone" dataKey="limit" stroke="#ef4444" strokeWidth={2} strokeDasharray="4 4" dot={false} name="WHO Limit" strokeOpacity={0.5} />
            </LineChart>
          </ZoomableChart>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground px-8">
          <span className="w-4 h-[1px] rounded" style={{ backgroundColor: '#ef4444' }} />
          <span>WHO Limit: 50 μg/m³</span>
        </div>
      </ChartFullscreenModal>

      {/* AIR: CO & O3 */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'coO3'}
        onClose={() => setFullscreenChart(null)}
        title="CO & O₃"
      >
        <div className="relative w-full h-[500px]">
          <ZoomableChart width="100%" height="100%">
            <LineChart data={coO3MultiSeries as any} margin={{ top: 10, right: 60, left: 10, bottom: 0 }}>
              <CartesianGrid {...gridStyle} />
              <ReferenceArea yAxisId="co" y1={0} y2={2} fill="#10b981" fillOpacity={0.03} />
              <XAxis dataKey="time" tick={axisStyle} axisLine={airChartAxisLine} tickLine={airTickLine} interval="preserveStartEnd" minTickGap={24} />
              <YAxis yAxisId="co" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'ppm CO', angle: -90, position: 'insideLeft' }} />
              <YAxis yAxisId="o3" orientation="right" tick={axisStyle} axisLine={false} tickLine={airTickLine} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} tickFormatter={(val) => Math.round(val).toString()} label={{ value: 'ppb O₃', angle: 90, position: 'insideRight' }} />
              <Tooltip {...tooltipStyle} formatter={(value: any, name: string) => [Number(value).toFixed(2), name]} itemSorter={(item: any) => -Number(item.value)} />
              <Legend wrapperStyle={{ fontSize: 12, fontWeight: 500, fontFamily: "'Futura', sans-serif" }} />
              {selectedAirDevices.map((d) => (
                <Line key={`${d.id}-co`} yAxisId="co" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_co`} stroke={airColorById.get(d.id)} strokeWidth={1.5} opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · CO`} />
              ))}
              {selectedAirDevices.map((d) => (
                <Line key={`${d.id}-o3`} yAxisId="o3" type="monotone" dataKey={`d_${d.id.replace(/-/g, "")}_o3`} stroke={airColorById.get(d.id)} strokeWidth={1.5} strokeDasharray="5 3" opacity={0.85} dot={false} name={`${airDeviceLabelById.get(d.id) || d.id} · O₃`} strokeOpacity={0.6} />
              ))}
            </LineChart>
          </ZoomableChart>
        </div>
      </ChartFullscreenModal>

      {/* WATER: Consumption */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'waterConsumption'}
        onClose={() => setFullscreenChart(null)}
        title="Water Consumption"
      >
        <ZoomableChart width="100%" height={500}>
          <AreaChart data={filteredWaterData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="waterGradientFS" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(200, 80%, 50%)" stopOpacity={0.4}/>
                <stop offset="95%" stopColor="hsl(200, 80%, 50%)" stopOpacity={0}/>
              </linearGradient>
            </defs>
            <CartesianGrid {...gridStyle} />
            <XAxis dataKey="label" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={24} />
            <YAxis tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} />
            <Tooltip {...tooltipStyle} />
            <Legend />
            <Area type="monotone" dataKey="consumption" stroke="hsl(200, 80%, 50%)" strokeWidth={3} fill="url(#waterGradientFS)" name="Current Consumption" />
            <Line type="monotone" dataKey="target" stroke="hsl(150, 60%, 45%)" strokeWidth={2} strokeDasharray="5 5" dot={false} name="Target" />
            <Line type="monotone" dataKey="lastYear" stroke="hsl(0, 0%, 60%)" strokeWidth={2} strokeDasharray="3 3" dot={false} name="Previous Year" />
          </AreaChart>
        </ZoomableChart>
      </ChartFullscreenModal>

      {/* WATER: Trend */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'waterTrend'}
        onClose={() => setFullscreenChart(null)}
        title="Daily Consumption Trend"
      >
        <ZoomableChart width="100%" height={500}>
          <BarChart data={waterDailyTrendData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
            <CartesianGrid {...gridStyle} />
            <XAxis dataKey="hour" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={20} />
            <YAxis tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} />
            <Tooltip {...tooltipStyle} />
            <Bar dataKey="consumption" name="Consumption">
              {waterDailyTrendData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.peak ? 'hsl(200, 80%, 40%)' : 'hsl(200, 60%, 60%)'} />
              ))}
            </Bar>
          </BarChart>
        </ZoomableChart>
      </ChartFullscreenModal>

      {/* WATER: Quality */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'waterQuality'}
        onClose={() => setFullscreenChart(null)}
        title="Water Quality Parameters"
      >
        <ZoomableChart width="100%" height={500}>
          <LineChart data={waterQualityData} margin={{ top: 10, right: 60, left: 10, bottom: 0 }}>
            <CartesianGrid {...gridStyle} />
            <XAxis dataKey="time" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={24} />
            <YAxis yAxisId="ph" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} domain={[6, 9]} label={{ value: 'pH', angle: -90, position: 'insideLeft' }} />
            <YAxis yAxisId="other" orientation="right" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} label={{ value: 'mg/L / NTU', angle: 90, position: 'insideRight' }} />
            <Tooltip {...tooltipStyle} />
            <Legend />
            <Line yAxisId="ph" type="monotone" dataKey="ph" stroke="hsl(200, 80%, 50%)" strokeWidth={3} dot={false} name="pH" />
            <Line yAxisId="other" type="monotone" dataKey="turbidity" stroke="hsl(30, 80%, 50%)" strokeWidth={2} dot={false} name="Turbidity" />
            <Line yAxisId="other" type="monotone" dataKey="chlorine" stroke="hsl(150, 60%, 45%)" strokeWidth={2} dot={false} name="Chlorine" />
          </LineChart>
        </ZoomableChart>
      </ChartFullscreenModal>
      {/* ENERGY: Outdoor Condition */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'outdoor'}
        onClose={() => setFullscreenChart(null)}
        title="Energy vs Outdoor Condition"
      >
        <div className="relative w-full h-[500px]">
          <ZoomableChart width="100%" height="100%">
            <LineChart data={energyOutdoorLiveData as any} margin={{ top: 10, right: 60, left: 10, bottom: 0 }}>
              <CartesianGrid {...gridStyle} />
              <XAxis dataKey="time" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} interval="preserveStartEnd" minTickGap={24} />
              <YAxis yAxisId="energy" tick={axisStyle} axisLine={{ stroke: '#e2e8f0' }} tickLine={{ stroke: '#e2e8f0' }} label={{ value: 'kWh', angle: -90, position: 'insideLeft' }} />
              <YAxis yAxisId="temp" orientation="right" tick={{ fontSize: 9, fill: '#F59E0B' }} axisLine={false} tickLine={false} domain={['auto', 'auto']} width={28} />
              <YAxis yAxisId="humidity" orientation="right" tick={{ fontSize: 9, fill: '#3b82f6' }} axisLine={false} tickLine={false} domain={[0, 100]} width={32} />
              <Tooltip {...tooltipStyle} />
              <Legend />
              <Line yAxisId="energy" type="monotone" dataKey="energy" stroke="#006367" strokeWidth={3} dot={false} name="Energy (kWh)" connectNulls />
              <Line yAxisId="temp" type="monotone" dataKey="temperature" stroke="#F59E0B" strokeWidth={2} dot={false} name="Temp (°C)" connectNulls />
              <Line yAxisId="humidity" type="monotone" dataKey="humidity" stroke="#3b82f6" strokeWidth={2} dot={false} name="Humidity (%)" connectNulls strokeDasharray="4 2" />
            </LineChart>
          </ZoomableChart>
        </div>
      </ChartFullscreenModal>

      {/* ENERGY: Day/Night Cycle */}
      <ChartFullscreenModal
        isOpen={fullscreenChart === 'trend'}
        onClose={() => setFullscreenChart(null)}
        title="24-Hour Energy Cycle"
      >
        <div className="flex flex-col items-center justify-center p-8">
          <div className="relative w-64 h-64 md:w-80 md:h-80">
            <ZoomableChart width="100%" height="100%">
              <PieChart>
                <Pie data={dayNightSummary.chartData} cx="50%" cy="50%" innerRadius="70%" outerRadius="100%" stroke="none" dataKey="value" startAngle={90} endAngle={-270}>
                  {dayNightSummary.chartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip trigger="click" formatter={(value: number) => [`${value.toLocaleString()} kWh`, 'Total']} />
              </PieChart>
            </ZoomableChart>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-4xl font-black text-gray-800 tracking-tight">{dayNightSummary.total.toLocaleString()}</span>
              <span className="text-xs text-muted-foreground font-bold uppercase tracking-widest mt-1">kWh Total</span>
            </div>
          </div>
          <div className="flex gap-12 mt-12">
            <div className="flex flex-col items-center">
              <div className="text-lg font-bold text-gray-800">Daytime</div>
              <div className="text-3xl font-black" style={{ color: '#009193' }}>{dayNightSummary.splitKnown ? `${dayNightSummary.dayPct}%` : '—'}</div>
            </div>
            <div className="flex flex-col items-center">
              <div className="text-lg font-bold text-gray-800">Nighttime</div>
              <div className="text-3xl font-black" style={{ color: '#016368' }}>{dayNightSummary.splitKnown ? `${dayNightSummary.nightPct}%` : '—'}</div>
            </div>
          </div>
        </div>
      </ChartFullscreenModal>
    </div>
  );
};

export default ProjectDetail;
