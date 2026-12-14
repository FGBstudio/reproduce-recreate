/**
 * Soglie di qualità dell'aria — FONTE UNICA E CANONICA.
 *
 * Prima di questo modulo le soglie CO₂ erano duplicate in almeno 3 componenti
 * con giudizi INCOERENTI tra loro (es. 1200 ppm = "POOR" nel pannello KPI ma
 * "MODERATE" nella vista sito). Qualsiasi componente che giudica la CO₂ deve
 * importare da qui. Se in futuro le soglie cambiano, si cambia SOLO questo file.
 *
 * Scala basata sulle linee guida comuni per ambienti indoor:
 *   ≤ 600 ppm  EXCELLENT   (aria molto buona, ricambio ottimale)
 *   ≤ 1000 ppm GOOD        (accettabile, soglia di comfort classica)
 *   ≤ 1500 ppm MODERATE    (ventilazione da migliorare)
 *   >  1500 ppm POOR       (intervento necessario)
 */

export type Co2Level = "EXCELLENT" | "GOOD" | "MODERATE" | "POOR";

export const CO2_THRESHOLDS = {
  excellent: 600,
  good: 1000,
  moderate: 1500,
} as const;

export function co2Level(ppm: number): Co2Level {
  if (ppm <= CO2_THRESHOLDS.excellent) return "EXCELLENT";
  if (ppm <= CO2_THRESHOLDS.good) return "GOOD";
  if (ppm <= CO2_THRESHOLDS.moderate) return "MODERATE";
  return "POOR";
}

/** Score 0-100 derivato dalla CO₂ (400 ppm = 100, degrada linearmente). */
export function co2ToScore(ppm: number): number {
  return Math.round(Math.max(0, Math.min(100, 100 - ((ppm - 400) / 600) * 100)));
}

/** Livello qualitativo per uno score IAQ 0-100 (stesse classi di co2Level). */
export function scoreToLevel(score: number): Co2Level {
  if (score >= 85) return "EXCELLENT";
  if (score >= 70) return "GOOD";
  if (score >= 50) return "MODERATE";
  return "POOR";
}

/** Classi colore Tailwind coerenti per livello, uguali in tutta l'app. */
export const CO2_LEVEL_COLORS: Record<Co2Level, string> = {
  EXCELLENT: "text-emerald-500",
  GOOD: "text-lime-500",
  MODERATE: "text-amber-500",
  POOR: "text-red-500",
};

// ─────────────────────────────────────────────
// Indice sintetico multi-parametro (worst-pollutant)
// ─────────────────────────────────────────────
// Ogni inquinante ha una curva lineare fra "ottimo" (score 100) e "critico" (score 0).
// Lo score finale è il MINIMO fra i sotto-score disponibili — stesso approccio dell'AQI EPA
// e dell'Indice di Parigi: la qualità dell'aria è dettata dall'inquinante peggiore.
//
// Valori mancanti o non numerici vengono ignorati; se nessun inquinante è disponibile
// la funzione restituisce `null` (il chiamante mostrerà NO_DATA).

type PollutantKey = "co2" | "voc" | "pm25" | "pm10" | "o3" | "co";

const POLLUTANT_CURVES: Record<PollutantKey, { best: number; worst: number; metricKeys: string[] }> = {
  co2:  { best: 400,  worst: 1500, metricKeys: ["iaq.co2",  "co2"] },
  // TVOC in ppb. La soglia critica segue la scala UBA (Germania), la piu' usata
  // per gli ambienti indoor: "buono" fino a ~660 ppb, "critico" oltre ~2200.
  // Il valore precedente (worst 1000) saturava troppo presto: i sensori in campo
  // arrivano a 60000 ppb (vedi mqtt-ingestion/src/index.ts), quindi una lettura
  // mediocre ma non allarmante finiva a score 0 e, essendo l'indice
  // worst-pollutant, azzerava la qualita' dell'aria dell'intero sito.
  voc:  { best: 200,  worst: 3000, metricKeys: ["iaq.voc",  "tvoc", "voc"] },
  pm25: { best: 5,    worst: 35,   metricKeys: ["iaq.pm25", "pm25"] },
  pm10: { best: 15,   worst: 50,   metricKeys: ["iaq.pm10", "pm10"] },
  o3:   { best: 60,   worst: 120,  metricKeys: ["iaq.o3",   "o3"] },
  co:   { best: 2,    worst: 9,    metricKeys: ["iaq.co",   "co"] },
};

function subScore(value: number, best: number, worst: number): number {
  if (!Number.isFinite(value)) return 100;
  const ratio = (value - best) / (worst - best);
  return Math.round(Math.max(0, Math.min(100, 100 - ratio * 100)));
}

export interface AirIndexResult {
  score: number;
  components: Partial<Record<PollutantKey, number>>;
  driver: PollutantKey; // inquinante peggiore
}

// ─────────────────────────────────────────────
// Per-site thresholds (owner rule, 14/12/2026)
// ─────────────────────────────────────────────
// Every site is judged with the default thresholds below. When a user changes
// them in the site's Settings form, THOSE become the yardstick for verdicts
// and scores. With the default values the curves are exactly the canonical
// ones above, so a site nobody customised scores as it always did.

/** The air fields of `site_thresholds` (see useSiteThresholds). */
export interface AirThresholds {
  air_co2_warning_ppm?: number | null;
  air_co2_critical_ppm?: number | null;
  air_voc_warning_ppb?: number | null;
  air_pm25_warning_ugm3?: number | null;
  air_pm10_warning_ugm3?: number | null;
  air_co_warning_ppm?: number | null;
  air_o3_warning_ppb?: number | null;
  air_temp_min_c?: number | null;
  air_temp_max_c?: number | null;
  air_humidity_min_pct?: number | null;
  air_humidity_max_pct?: number | null;
}

/** Defaults of the Settings form. Keep in step with useSiteThresholds. */
export const AIR_THRESHOLD_DEFAULTS = {
  air_co2_warning_ppm: 1000,
  air_co2_critical_ppm: 1500,
  air_voc_warning_ppb: 300,
  air_pm25_warning_ugm3: 15,
  air_pm10_warning_ugm3: 25,
  air_co_warning_ppm: 4,
  air_o3_warning_ppb: 50,
  air_temp_min_c: 18,
  air_temp_max_c: 26,
  air_humidity_min_pct: 30,
  air_humidity_max_pct: 60,
} as const;

const WARNING_FIELD: Record<Exclude<PollutantKey, "co2">, keyof typeof AIR_THRESHOLD_DEFAULTS> = {
  voc: "air_voc_warning_ppb",
  pm25: "air_pm25_warning_ugm3",
  pm10: "air_pm10_warning_ugm3",
  co: "air_co_warning_ppm",
  o3: "air_o3_warning_ppb",
};

const pos = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

/**
 * Sub-score 0-100 of one pollutant under the site's thresholds.
 * - CO₂: 400 ppm = 100, the site's CRITICAL = 0, with the site's WARNING pinned
 *   to the score the canonical curve gives at 1000 ppm (≈45).
 * - Others (one "warning" field each): the canonical curve is stretched by
 *   warning / default warning.
 * Unset, null or nonsensical values fall back to the canonical curve.
 */
function pollutantScore(key: PollutantKey, value: number, th?: AirThresholds | null): number {
  const { best, worst } = POLLUTANT_CURVES[key];
  if (!th) return subScore(value, best, worst);
  if (key === "co2") {
    const W = pos(th.air_co2_warning_ppm) ?? AIR_THRESHOLD_DEFAULTS.air_co2_warning_ppm;
    const C = pos(th.air_co2_critical_ppm) ?? AIR_THRESHOLD_DEFAULTS.air_co2_critical_ppm;
    if (!(W > best && C > W)) return subScore(value, best, worst);
    const knee = 100 - ((AIR_THRESHOLD_DEFAULTS.air_co2_warning_ppm - best) / (worst - best)) * 100;
    const s = value <= W
      ? 100 - ((value - best) / (W - best)) * (100 - knee)
      : knee - ((value - W) / (C - W)) * knee;
    return Math.round(Math.max(0, Math.min(100, s)));
  }
  const field = WARNING_FIELD[key];
  const w = pos(th[field]);
  if (w == null) return subScore(value, best, worst);
  const siteWorst = worst * (w / AIR_THRESHOLD_DEFAULTS[field]);
  return siteWorst > best ? subScore(value, best, siteWorst) : subScore(value, best, worst);
}

/** The four verdict bands of the air index — the same words everywhere. */
export type AirBand = "Critical" | "OK" | "Good" | "Very Good";
export function airBand(score: number): AirBand {
  if (score >= 85) return "Very Good";
  if (score >= 65) return "Good";
  if (score >= 40) return "OK";
  return "Critical";
}

// ─────────────────────────────────────────────
// Comfort (temperature / humidity) — NOT air quality
// ─────────────────────────────────────────────
// A hot room is a comfort problem, not polluted air: it is judged apart from
// the index, against the site's min/max, so one cannot overwrite the other.

/**
 * Comfort warnings on the dashboards (chip on the overview air card, pill in
 * the Air section). OFF by the owner's decision of 14/12/2026: most probes
 * read 28-31 °C in winter (suspected placement / offset), so the warning
 * would show on nearly every site. Turn back on once the probes are checked.
 * The alert engine and the alerts panel are not affected by this flag.
 */
export const SHOW_COMFORT_WARNINGS = false;

export interface ComfortIssue {
  metric: "temperature" | "humidity";
  value: number;
  limit: number;
  side: "above" | "below";
}
export interface ComfortResult {
  state: "ok" | "out" | "no_data";
  issues: ComfortIssue[];
}

export function comfortStatus(
  metrics: Record<string, number | undefined | null> | null | undefined,
  th?: AirThresholds | null,
): ComfortResult {
  const num = (...keys: string[]) => {
    for (const k of keys) { const v = metrics?.[k]; if (typeof v === "number" && Number.isFinite(v)) return v; }
    return null;
  };
  const lim = (k: keyof typeof AIR_THRESHOLD_DEFAULTS) => {
    const v = th?.[k as keyof AirThresholds];
    return typeof v === "number" && Number.isFinite(v) ? v : AIR_THRESHOLD_DEFAULTS[k];
  };
  const temp = num("env.temperature", "temperature", "temp");
  const hum = num("env.humidity", "humidity");
  if (temp == null && hum == null) return { state: "no_data", issues: [] };
  const issues: ComfortIssue[] = [];
  if (temp != null) {
    if (temp > lim("air_temp_max_c")) issues.push({ metric: "temperature", value: temp, limit: lim("air_temp_max_c"), side: "above" });
    else if (temp < lim("air_temp_min_c")) issues.push({ metric: "temperature", value: temp, limit: lim("air_temp_min_c"), side: "below" });
  }
  if (hum != null) {
    if (hum > lim("air_humidity_max_pct")) issues.push({ metric: "humidity", value: hum, limit: lim("air_humidity_max_pct"), side: "above" });
    else if (hum < lim("air_humidity_min_pct")) issues.push({ metric: "humidity", value: hum, limit: lim("air_humidity_min_pct"), side: "below" });
  }
  return { state: issues.length ? "out" : "ok", issues };
}

export interface AirIndexOptions {
  /** The site's thresholds; omitted = canonical defaults. */
  thresholds?: AirThresholds | null;
  /** Pollutant keys allowed to contribute. Others are ignored (LEED vs WELL). */
  allowed?: Partial<Record<PollutantKey, boolean>>;
  /**
   * When true (default) drop a single obviously-anomalous pollutant if the
   * others agree that the air is fine. Prevents a stuck / mis-calibrated
   * sensor (e.g. VOC 2839 ppb) from forcing the whole site to 0/Critical.
   */
  suppressOutliers?: boolean;
}

/** Values above these caps are treated as sensor artifacts and dropped. */
const SANITY_CAPS: Record<PollutantKey, number> = {
  co2:  5000,
  voc:  2000,
  pm25: 500,
  pm10: 500,
  o3:   400,
  co:   50,
};

/**
 * Calcola l'Air Quality Index sintetico da un dizionario di metriche telemetriche.
 * Ritorna `null` se nessun inquinante mappato è disponibile.
 */
export function computeAirIndex(
  metrics: Record<string, number | undefined | null> | null | undefined,
  options: AirIndexOptions = {},
): AirIndexResult | null {
  if (!metrics) return null;
  const { allowed, suppressOutliers = true, thresholds } = options;
  const components: Partial<Record<PollutantKey, number>> = {};

  (Object.keys(POLLUTANT_CURVES) as PollutantKey[]).forEach((key) => {
    if (allowed && allowed[key] === false) return;
    const { metricKeys } = POLLUTANT_CURVES[key];
    for (const mk of metricKeys) {
      const v = metrics[mk];
      if (typeof v === "number" && Number.isFinite(v)) {
        // Sensor sanity clip: valori oltre la scala fisica plausibile → artefatto, ignora.
        if (v > SANITY_CAPS[key]) return;
        components[key] = pollutantScore(key, v, thresholds);
        return;
      }
    }
  });

  let entries = Object.entries(components) as [PollutantKey, number][];
  if (entries.length === 0) return null;

  // Outlier suppression: se abbiamo ≥3 sub-score e uno solo è "critico" (<10)
  // mentre gli altri sono ≥60, quel valore è quasi certamente un guasto sensore
  // e viene rimosso dal calcolo dell'indice.
  if (suppressOutliers && entries.length >= 3) {
    const bad = entries.filter(([, s]) => s < 10);
    const good = entries.filter(([, s]) => s >= 60);
    if (bad.length === 1 && good.length >= entries.length - 1) {
      entries = entries.filter(([k]) => k !== bad[0][0]);
      delete components[bad[0][0]];
    }
  }

  let driver: PollutantKey = entries[0][0];
  let min = entries[0][1];
  for (const [k, s] of entries) {
    if (s < min) { min = s; driver = k; }
  }
  return { score: min, components, driver };
}

/**
 * 0-100 score of a CO₂ reading on the SAME curve the air index uses, under the
 * site's thresholds. For views that only have CO₂ (the phone IAQ series): the
 * old co2ToScore dropped to 0 at 1000 ppm while the index reaches 0 at the
 * site's critical threshold (1500 by default), so the phone and the desktop
 * showed two different numbers for the same room.
 */
export function co2IndexScore(ppm: number, thresholds?: AirThresholds | null): number {
  return pollutantScore("co2", ppm, thresholds);
}
