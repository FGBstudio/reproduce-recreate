"use client";

import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import { Project } from "@/lib/data";
import { Zap, Wind, Droplet, Activity, TrendingUp, TrendingDown, AlertTriangle, ArrowUpRight, RotateCcw, Fan, Lightbulb, Plug, MoreHorizontal, Info, Award, ChevronLeft, ChevronRight } from "lucide-react";
import { useCertifications } from "@/hooks/useCertifications";
import { classifyCertState } from "@/hooks/useCertificationsOverview";
import { isValidUUID } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { co2ToScore, computeAirIndex, comfortStatus, airBand, SHOW_COMFORT_WARNINGS } from "@/lib/airQuality";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useRealTimeLatestData } from "@/hooks/useRealTimeTelemetry";
import { DataSourceBadge } from "./DataSourceBadge";
import { useThresholdAlerts, getMetricStatus, type ThresholdAlert } from "@/hooks/useThresholdAlerts";
import { useSiteThresholds } from "@/hooks/useSiteThresholds";
import { useEnergyPowerByCategory } from "@/hooks/useEnergyPowerByCategory";
import { useLanguage } from "@/contexts/LanguageContext";
import { resolveTimezone, getPartsInTz } from "@/lib/timezoneUtils";
import { useFingerprintVerdict } from "@/hooks/useFingerprintVerdict";
import { getDemoProfile } from "@/lib/data/demoSiteMocks";
import { useSiteEnergyLive } from "@/hooks/useEnergyScope";
import { Lock } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { OverviewMobileView } from "./OverviewMobileView";
import { useWaterFacade } from "./mobile-dash/useModuleSeries";
import { useSensorHealth } from "@/hooks/useSensorHealth";
import { useSiteDevices } from "@/hooks/useSiteDevices";

const seededRandom = (seed: number) => {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

// ─────────────────────────────────────────────
// Types & Config
// ─────────────────────────────────────────────

type StatusLevel = "GOOD" | "OK" | "WARNING" | "CRITICAL" | "NO_DATA";

interface ModuleStatus {
  score: number;
  level: StatusLevel;
  isLive: boolean;
  lastUpdate?: string;
}

interface OverviewSectionProps {
  project: Project;
  moduleConfig: {
    energy: { enabled: boolean; accessLimited?: boolean };
    air: { enabled: boolean };
    water: { enabled: boolean };
  };
  timePeriod: string;
  dateRange?: { from: Date; to: Date };
  airAverages?: Record<string, number>;
  energyAverages?: any;
  onNavigate?: (tab: string) => void;
  /** chiude il dettaglio sito (freccia della vista mobile, 16/10) */
  onExit?: () => void;
  benchmarkMatrix?: any[];
  /** Nomi delle certificazioni attive (per la sezione mobile) */
  certifications?: string[];
  /** Temperatura esterna reale (weather_data), con fallback a project.data.temp */
  outdoorTempC?: number | null;
  /** Umidità esterna reale (weather_data) — cielo della facciata Energy (§5.4.1) */
  outdoorHumidityPct?: number | null;
}

const getStatusLevel = (score: number): StatusLevel => {
  if (score >= 80) return "GOOD";
  if (score >= 60) return "OK";
  if (score >= 40) return "WARNING";
  return "CRITICAL";
};

const getStatusColor = (level: StatusLevel) => {
  switch (level) {
    case "GOOD": return "text-emerald-500";
    case "OK": return "text-blue-500";
    case "WARNING": return "text-amber-500";
    case "CRITICAL": return "text-red-500";
    case "NO_DATA": return "text-slate-400";
  }
};

const getStatusBorderColor = (level: StatusLevel) => {
  switch (level) {
    case "GOOD": return "border-emerald-500/40";
    case "OK": return "border-blue-500/40";
    case "WARNING": return "border-amber-500/40";
    case "CRITICAL": return "border-red-500/40";
    case "NO_DATA": return "border-slate-300/60";
  }
};

const getStatusIconBg = (level: StatusLevel) => {
  switch (level) {
    case "GOOD": return "bg-emerald-100";
    case "OK": return "bg-blue-100";
    case "WARNING": return "bg-amber-100";
    case "CRITICAL": return "bg-red-100";
    case "NO_DATA": return "bg-slate-100";
  }
};

const getLiveBadgeColor = (isLive: boolean) => isLive ? "bg-emerald-500 text-foreground" : "bg-gray-400 text-foreground";

const formatMaybe = (value: number | undefined, digits = 1) => typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "—";

/**
 * Card per modulo NON attivo: invito all'attivazione con gli stessi testi
 * della vista mobile (OverviewMobileView), come da indicazione del
 * proprietario. Niente "N/A": la card spiega cosa si otterrebbe attivando.
 */
const MODULE_PITCH: Record<"energy" | "air" | "water", { title: string; body: string }> = {
  energy: { title: "Every kWh has a story.", body: "See where energy goes, hour by hour — and what it costs you." },
  air: { title: "You breathe it all day.", body: "CO₂, humidity and particles — measured where your people actually work." },
  water: { title: "You can't save what you don't measure.", body: "Leaks, waste and savings — spotted live, before they hit the bill." },
};

/** Energy exists on this site but the user may not read it: the card stays
    locked and shows only whether the site is transmitting. */
const LimitedEnergyCard = ({ live }: { live: boolean | null }) => (
  <div className="w-full h-[320px] rounded-xl border border-gray-200 bg-white flex flex-col p-6 text-slate-600">
    <div className="flex items-center gap-2">
      <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-400"><Zap className="w-5 h-5" /></div>
      {live != null && <LiveBadge isLive={live} />}
    </div>
    <div className="mt-auto">
      <div className="flex items-center gap-2 text-xl font-semibold text-gray-800 leading-snug mb-2">
        <Lock className="w-4 h-4 text-gray-400" aria-hidden="true" />
        Energy
      </div>
      <p className="text-sm text-slate-500 leading-relaxed">
        {live === true ? "This site is sending energy readings. " : live === false ? "No recent energy readings from this site. " : ""}
        Energy data is not included in your access.
      </p>
    </div>
  </div>
);

const DisabledModuleCard = ({ module, icon }: { module: "energy" | "air" | "water"; icon: React.ReactNode }) => {
  const pitch = MODULE_PITCH[module];
  return (
    <div className="w-full h-[320px] rounded-xl border border-dashed border-gray-300 bg-white/70 flex flex-col p-6 text-slate-600">
      <div className="flex items-center gap-2">
        <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-400">{icon}</div>
        <Badge className="bg-transparent border border-dashed border-gray-300 text-gray-500 text-[10px] uppercase tracking-wider">Not monitored</Badge>
      </div>
      <div className="mt-auto">
        <div className="text-xl font-semibold text-gray-800 leading-snug mb-2">{pitch.title}</div>
        <p className="text-sm text-slate-500 leading-relaxed mb-4">{pitch.body}</p>
        <span className="text-xs font-bold tracking-widest text-[#006367] uppercase">Ask us how →</span>
      </div>
    </div>
  );
};
const formatMaybeInt = (value: number | undefined) => typeof value === "number" && Number.isFinite(value) ? String(Math.round(value)) : "—";

const MODULE_WEIGHTS = { energy: 0.80, air: 0.05, water: 0.15 };

const STATUS_TOKENS: Record<StatusLevel, { word: string; trackColor: string; ringColor: string; ringBg: string; textColor: string; modIconBg: string; modIconText: string; }> = {
  GOOD: { word: "Good", trackColor: "bg-[#009293]", ringColor: "#009293", ringBg: "#E4F3F3", textColor: "text-[#006367]", modIconBg: "bg-[#E4F3F3]", modIconText: "text-[#006367]" },
  OK: { word: "Ok", trackColor: "bg-[#a0d5d6]", ringColor: "#a0d5d6", ringBg: "#EEF7F7", textColor: "text-[#006367]", modIconBg: "bg-[#EEF7F7]", modIconText: "text-[#006367]" },
  WARNING: { word: "Warning", trackColor: "bg-amber-500", ringColor: "#EF9F27", ringBg: "#FAEEDA", textColor: "text-amber-600", modIconBg: "bg-amber-50", modIconText: "text-amber-700" },
  CRITICAL: { word: "Critical", trackColor: "bg-red-500", ringColor: "#E24B4A", ringBg: "#FCEBEB", textColor: "text-red-600", modIconBg: "bg-red-50", modIconText: "text-red-700" },
  NO_DATA: { word: "No Data", trackColor: "bg-slate-300", ringColor: "#94A3B8", ringBg: "#F1F5F9", textColor: "text-slate-500", modIconBg: "bg-slate-100", modIconText: "text-slate-500" },
};

// ─────────────────────────────────────────────
// Fingerprint verdict — short headline + reason
// ─────────────────────────────────────────────

interface VerdictInput {
  overall: number;
  energy: { score: number; enabled: boolean };
  air:    { score: number; enabled: boolean };
  water:  { score: number; enabled: boolean };
  alerts: { hasAlerts: boolean; criticalCount: number; warningCount: number };
}

interface Verdict { headline: string; reason: string; tone: "GOOD" | "OK" | "WARNING" | "CRITICAL" }

function buildFingerprintVerdict(v: VerdictInput): Verdict {
  if (v.alerts.criticalCount > 0) {
    return {
      headline: "Critical Issue Detected",
      reason: `${v.alerts.criticalCount} critical alert${v.alerts.criticalCount > 1 ? "s" : ""} need immediate attention.`,
      tone: "CRITICAL",
    };
  }
  if (v.air.enabled && v.air.score < 50) {
    return { headline: "Ventilate the Room", reason: "Indoor air quality is degrading — increase ventilation.", tone: "WARNING" };
  }
  if (v.energy.enabled && v.energy.score < 50) {
    return { headline: "Consumption a Bit High", reason: "Energy usage is above the expected baseline.", tone: "WARNING" };
  }
  if (v.water.enabled && v.water.score < 50) {
    return { headline: "Water Flow Anomaly", reason: "Detected water consumption is outside the normal range.", tone: "WARNING" };
  }
  if (v.alerts.warningCount > 2) {
    return { headline: "Multiple Warnings Active", reason: "Several non-critical anomalies are currently open.", tone: "WARNING" };
  }
  if (v.overall >= 85) {
    return { headline: "All Good", reason: "All monitored modules are within their optimal range.", tone: "GOOD" };
  }
  if (v.overall >= 65) {
    return { headline: "Operating Normally", reason: "Performance is stable, with minor room for improvement.", tone: "OK" };
  }
  return { headline: "Needs Attention", reason: "Multiple modules are below their target performance.", tone: "WARNING" };
}

// ─────────────────────────────────────────────
// Hooks for ScoreHero
// ─────────────────────────────────────────────

function useCountUp(target: number, duration = 1100): number {
  const [value, setValue] = useState(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    const start = performance.now();
    const from = 0;
    function step(now: number) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(from + (target - from) * eased));
      if (progress < 1) rafRef.current = requestAnimationFrame(step);
    }
    rafRef.current = requestAnimationFrame(step);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [target, duration]);

  return value;
}

function useDelayedTrue(delay = 60): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), delay);
    return () => clearTimeout(id);
  }, [delay]);
  return ready;
}

// ─────────────────────────────────────────────
// ScoreHero Sub-components
// ─────────────────────────────────────────────

const RING_R = 76;
const RING_CIRC = 2 * Math.PI * RING_R;

function ScoreRing({ score, level, animatedScore, dash }: { score: number; level: StatusLevel; animatedScore: number; dash?: boolean }) {
  const tokens = STATUS_TOKENS[level];
  const mounted = useDelayedTrue(60);
  const offset = mounted && !dash ? RING_CIRC * (1 - score / 100) : RING_CIRC;

  return (
    <div className="relative flex-shrink-0 w-[140px] h-[140px] md:w-[180px] md:h-[180px]">
      <svg className="w-full h-full" viewBox="0 0 180 180" style={{ transform: "rotate(-90deg)" }} aria-hidden="true">
        <circle cx={90} cy={90} r={RING_R} fill="none" stroke={tokens.ringBg} strokeWidth={12} />
        {!dash && <circle cx={90} cy={90} r={RING_R} fill="none" stroke={tokens.ringColor} strokeWidth={12} strokeLinecap="round" strokeDasharray={RING_CIRC} strokeDashoffset={offset} style={{ transition: "stroke-dashoffset 1.3s cubic-bezier(0.16,1,0.3,1)" }} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
        {/* dash: store senza dispositivi — "0 SCORE" sarebbe fuori luogo */}
        <span className={`text-[44px] md:text-[64px] font-semibold leading-none tracking-tight ${dash ? "text-slate-300" : tokens.textColor}`} aria-live="polite">{dash ? "—" : animatedScore}</span>
        <span className="text-[11px] md:text-[12px] uppercase tracking-widest text-[#006367]/70 mt-1 md:mt-1.5 font-medium">score</span>
      </div>
    </div>
  );
}

function TrackBar({ score, level }: { score: number; level: StatusLevel }) {
  const tokens = STATUS_TOKENS[level];
  const mounted = useDelayedTrue(80);
  return (
    <div className="flex items-center gap-2 md:gap-3 mt-2 md:mt-3">
      <div className="h-[4px] md:h-[6px] w-full max-w-[200px] md:max-w-[280px] rounded-full bg-[#E4F3F3] overflow-hidden">
        <div className={`h-full rounded-full ${tokens.trackColor}`} style={{ width: mounted ? `${score}%` : "0%", transition: "width 1.2s cubic-bezier(0.16,1,0.3,1)" }} />
      </div>
      <span className="text-[13px] md:text-[15px] text-[#006367] tabular-nums font-medium whitespace-nowrap">{score} / 100</span>
    </div>
  );
}

function InfoDot({ text }: { text: string }) {
  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            className="inline-flex items-center justify-center w-4 h-4 rounded-full text-[#006367]/60 hover:text-[#006367] hover:bg-[#E4F3F3] transition-colors"
            aria-label="More info"
            onClick={(e) => e.stopPropagation()}
          >
            <Info className="w-3.5 h-3.5" strokeWidth={2} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[260px] text-[12px] leading-snug bg-white text-slate-700 border border-[#a0d5d6]/60 shadow-md">
          {text}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

const MOD_INFO: Record<string, string> = {
  energy: "Punteggio Energia (0-100). Confronta i consumi reali con la baseline attesa: valori più alti indicano un edificio efficiente e vicino al target di consumo.",
  air: "Punteggio Aria (0-100). Basato su CO₂, VOC, PM2.5 e temperatura indoor rispetto alle soglie WHO: valori alti = aria salubre.",
  water: "Punteggio Acqua (0-100). Confronta i consumi idrici e le anomalie di flusso con la baseline: valori alti = uso efficiente e nessuna perdita.",
  alerts: "Numero di anomalie aperte (Critical + Warning) sul sito. Le Critical richiedono intervento immediato.",
};

function ModPill({ icon, label, score, enabled, isLive, level, onClick, infoText }: any) {
  const tokens = STATUS_TOKENS[level];
  const active = enabled && isLive;
  return (
    <div className="flex flex-col items-center gap-1.5 md:gap-2 min-w-[72px] @[1240px]:min-w-[92px]">
      <button onClick={onClick} disabled={!onClick} className={`flex flex-col items-center gap-1.5 md:gap-2 group ${onClick ? "cursor-pointer" : "cursor-default"}`}>
      <div className={`w-[56px] h-[56px] md:w-[72px] md:h-[72px] rounded-[14px] md:rounded-[18px] flex items-center justify-center border transition-all duration-200 ${active ? `${tokens.modIconBg} ${tokens.modIconText} border-transparent group-hover:scale-105` : "bg-gray-50 text-slate-600 border-gray-100"}`}>
        {icon}
      </div>
      <span className={`text-[24px] md:text-[30px] font-semibold tabular-nums leading-none ${active ? "text-[#006367]" : "text-slate-600"}`}>{active ? score : "—"}</span>
      </button>
      <div className="flex items-center gap-1">
        <span className="text-[11px] md:text-[12px] uppercase tracking-wider text-[#006367]/80 font-medium">{label}</span>
        {infoText && <InfoDot text={infoText} />}
      </div>
    </div>
  );
}

function ModSep() { return <div className="hidden @[560px]:block w-px h-12 md:h-16 bg-[#a0d5d6]/40 self-center flex-shrink-0" aria-hidden="true" />; }

function LiveBadge({ isLive, isRealData = true }: { isLive: boolean; isRealData?: boolean }) {
  // Coerenza: "Live" non può accendersi se i dati non sono reali (demo/mock)
  const effectiveLive = isLive && isRealData;
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium tracking-wider uppercase ${effectiveLive ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-gray-100 text-slate-600 border border-gray-200"}`}>
      <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${effectiveLive ? "bg-emerald-500 animate-pulse" : "bg-gray-300"}`} aria-hidden="true" />
      {effectiveLive ? "Live" : "Offline"}
    </span>
  );
}

function ScoreHero({ score, level, isLive, periodLabel, peerPercentile, modules, onModuleClick, className = "", isRealData, alertStatus, notInstalled, certCount, onAwardClick, isDemoSite, limitedOnly, limitedLive }: any) {
  const tokens = STATUS_TOKENS[level];
  const animatedScore = useCountUp(score, 1100);
  const handleModClick = useCallback((mod: "energy" | "air" | "water") => () => onModuleClick?.(mod), [onModuleClick]);
  // Store senza dispositivi ma con certificazione: parole giuste al posto
  // di "No Data · 0/100" (rev 14/09)
  // limitedOnly: the only monitored module is one this user may not read.
  // The site's real state is shown (Monitored / Offline), never a score.
  const headline = limitedOnly ? (limitedLive ? "Monitored" : "Offline")
    : notInstalled ? (certCount > 0 ? "Certified" : "Not monitored") : tokens.word;
  const headlineColor = limitedOnly ? (limitedLive ? "text-[#006367]" : "text-slate-500")
    : notInstalled ? (certCount > 0 ? "text-[#006367]" : "text-slate-500") : tokens.textColor;

  return (
    <Card className={`@container relative overflow-hidden bg-white border ${getStatusBorderColor(level)} shadow-sm transition-all hover:shadow-md ${className}`}>
      {/* Status-colored corner glow (echoes the dark-gradient screenshot, kept on a light card) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-[340px] h-[340px] rounded-full opacity-70"
        style={{
          background: `radial-gradient(circle at center, ${tokens.ringColor}40 0%, ${tokens.ringColor}1a 45%, transparent 72%)`,
          filter: "blur(6px)",
        }}
      />
      {/* Side by side only from 1000px of CARD width: the five pills need
          ~460px and the ring + text ~420px. At 720px the text was left with
          ~100px and ran under the pills (seen 14/12/2026 on a narrowed
          desktop window). Wider gaps only from 1240px. */}
      <div className={`relative flex flex-col @[1000px]:flex-row @[1000px]:items-center justify-between gap-4 @[1240px]:gap-8 px-4 md:px-8 py-4 md:py-8 h-full`}>
        {/* ── LEFT: Ring + status text ── */}
        <div className="flex items-center gap-4 md:gap-6 flex-1 min-w-0">
          <ScoreRing score={score} level={level} animatedScore={animatedScore} dash={notInstalled || limitedOnly} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-[11px] md:text-[11px] uppercase tracking-widest text-[#006367] font-semibold">{periodLabel}</span>
              {notInstalled ? (
                /* niente Offline/Demo: senza installazioni non si e' offline */
                <Badge className="bg-transparent border border-dashed border-gray-300 text-gray-500 text-[11px] uppercase tracking-wider">Not monitored</Badge>
              ) : (
                <>
                  <LiveBadge isLive={isLive} isRealData={isRealData} />
                  {/* Only when NOT real: with real data the badge said "Live" too,
                      right next to the Live badge above. */}
                  {!isRealData && <DataSourceBadge isRealData={isRealData} size="sm" demo={isDemoSite} />}
                </>
              )}
            </div>
            <div className={`font-semibold leading-none tracking-tight ${headlineColor}`} style={{ fontSize: "clamp(28px, 6cqw, 56px)" }}>
              {headline}
            </div>
            {limitedOnly ? (
              <div className="text-[14px] md:text-[16px] text-[#006367] mt-1.5 md:mt-2 leading-snug">
                {limitedLive ? "This site is sending energy readings. " : "No recent energy readings from this site. "}
                Energy data is not included in your access.
              </div>
            ) : notInstalled ? (
              <div className="text-[14px] md:text-[16px] text-[#006367] mt-1.5 md:mt-2 leading-snug">
                {certCount > 0
                  ? `This store carries ${certCount} building certification${certCount === 1 ? "" : "s"} — monitoring devices are not installed yet.`
                  : "No monitoring devices installed yet — the cards below show what each module unlocks."}
              </div>
            ) : (
              <>
                <div className="text-[14px] md:text-[16px] text-[#006367] mt-1.5 md:mt-2 leading-snug flex items-center gap-1.5 flex-wrap">
                  <span className="font-medium">Overall performance</span>
                  <InfoDot text="Media ponderata dei tre indici del sito: 80% Energia, 15% Acqua, 5% Aria. Un valore alto (≥ 80) significa un edificio efficiente, con aria salubre e nessuna perdita d'acqua." />
                  {peerPercentile != null && (<span className="text-slate-500">· Top <strong className="font-semibold text-[#006367]">{peerPercentile}%</strong> of monitored buildings</span>)}
                </div>
                <TrackBar score={score} level={level} />
              </>
            )}
          </div>
        </div>

        {/* ── DIVIDER (xl+) ── */}
        <div className="hidden @[1000px]:block w-px h-32 bg-[#a0d5d6]/40 flex-shrink-0" aria-hidden="true" />

        {/* ── RIGHT: Module pills + Alerts ── */}
        <div className="flex flex-wrap items-center justify-center @[1000px]:justify-end gap-3 @[1240px]:gap-6 pb-2 @[1000px]:pb-0">
          {/* Award per primo (rev 14/09): certificazioni edificio ottenute,
              stessa grafica delle altre pill, click -> sezione certificazioni */}
          <div className="flex flex-col items-center gap-1.5 md:gap-2 min-w-[72px] @[1240px]:min-w-[92px]">
            <button onClick={onAwardClick} disabled={!onAwardClick} className={`flex flex-col items-center gap-1.5 md:gap-2 group ${onAwardClick ? "cursor-pointer" : "cursor-default"}`}>
              <div className={`w-[56px] h-[56px] md:w-[72px] md:h-[72px] rounded-[14px] md:rounded-[18px] flex items-center justify-center border transition-all duration-200 ${certCount > 0 ? "bg-[#E4F3F3] text-[#006367] border-[#a0d5d6]/40 group-hover:scale-105" : "bg-gray-50 text-slate-600 border-gray-100"}`}>
                <Award className="w-6 h-6 md:w-7 md:h-7" aria-hidden="true" />
              </div>
              <span className={`text-[24px] md:text-[30px] font-semibold tabular-nums leading-none ${certCount > 0 ? "text-[#006367]" : "text-slate-600"}`}>{certCount > 0 ? certCount : "—"}</span>
            </button>
            <div className="flex items-center gap-1">
              <span className="text-[11px] md:text-[12px] uppercase tracking-wider text-[#006367]/80 font-medium">Award</span>
              <InfoDot text="Building certifications achieved for this store (LEED, WELL, BREEAM…). Tap to open the certification section." />
            </div>
          </div>
          <ModSep />
          <ModPill icon={<Zap className="w-6 h-6 md:w-7 md:h-7" aria-hidden="true" />} label="Energy" score={modules.energy.score} enabled={modules.energy.enabled} isLive={modules.energy.isLive} level={level} onClick={modules.energy.enabled ? handleModClick("energy") : undefined} infoText={MOD_INFO.energy} />
          <ModSep />
          <ModPill icon={<Wind className="w-6 h-6 md:w-7 md:h-7" aria-hidden="true" />} label="Air" score={modules.air.score} enabled={modules.air.enabled} isLive={modules.air.isLive} level={level} onClick={modules.air.enabled ? handleModClick("air") : undefined} infoText={MOD_INFO.air} />
          <ModSep />
          <ModPill icon={<Droplet className="w-6 h-6 md:w-7 md:h-7" aria-hidden="true" />} label="Water" score={modules.water.score} enabled={modules.water.enabled} isLive={modules.water.isLive} level={level} onClick={modules.water.enabled ? handleModClick("water") : undefined} infoText={MOD_INFO.water} />
          <ModSep />
          <div className="flex flex-col items-center gap-1.5 md:gap-2 min-w-[72px] @[1240px]:min-w-[92px]">
            <div className={`w-[56px] h-[56px] md:w-[72px] md:h-[72px] rounded-[14px] md:rounded-[18px] flex items-center justify-center border transition-all ${alertStatus.hasAlerts ? 'bg-red-50 text-red-600 border-red-100 hover:scale-105' : 'bg-[#E4F3F3] text-[#006367] border-[#a0d5d6]/40'}`}>
              {alertStatus.hasAlerts ? <AlertTriangle className="w-6 h-6 md:w-7 md:h-7" /> : <Activity className="w-6 h-6 md:w-7 md:h-7" />}
            </div>
            <span className={`text-[24px] md:text-[30px] font-semibold tabular-nums leading-none ${alertStatus.hasAlerts ? 'text-red-600' : 'text-[#006367]'}`}>
              {alertStatus.hasAlerts ? alertStatus.criticalCount + alertStatus.warningCount : "0"}
            </span>
            <div className="flex items-center gap-1">
              <span className="text-[11px] md:text-[12px] uppercase tracking-wider text-[#006367]/80 font-medium">Alerts</span>
              <InfoDot text={MOD_INFO.alerts} />
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

// ─────────────────────────────────────────────
// Certification home card (al posto del Site Fingerprint, rev 14/09):
// logo + stato + livello della certificazione dello store; con piu' schemi
// diventa un mini-deck sfogliabile (attiva davanti, le altre dietro in
// trasparenza, come i grafici dell'overview Energy). Click -> sezione
// certificazioni.
// ─────────────────────────────────────────────
const CERT_CARD_LOGOS: Record<string, string> = {
  LEED: "/leed_logo.webp",
  WELL: "/well_logo.webp",
  BREEAM: "/breeam_logo.webp",
  ESG: "/Logo_ESG.png",
};
const certLogoFor = (type: string): string | null => {
  const key = Object.keys(CERT_CARD_LOGOS).find(k => type.toUpperCase().includes(k));
  return key ? CERT_CARD_LOGOS[key] : null;
};

interface HomeCert { certType: string; level: string | null; year: number | null; state: string | null }

const certStateLine = (c: HomeCert): { text: string; cls: string } => {
  if (c.state === "achieved") return { text: `Certified${c.level ? ` · ${c.level}` : ""}${c.year ? ` · ${c.year}` : ""}`, cls: "text-[#006367]" };
  if (c.state === "in_progress") return { text: `In progress${c.level ? ` · target ${c.level}` : ""}`, cls: "text-amber-600" };
  return { text: c.state === "pipeline" ? "Pipeline" : "Potential", cls: "text-slate-500" };
};

const CertificationHomeCard = ({ certs, onOpen }: { certs: HomeCert[]; onOpen?: () => void }) => {
  const [idx, setIdx] = useState(0);
  const n = certs.length;
  const cur = Math.min(idx, Math.max(0, n - 1));

  if (n === 0) {
    return (
      <button onClick={onOpen} disabled={!onOpen} className={`flex-1 w-full flex flex-col items-center justify-center gap-3 text-center ${onOpen ? "cursor-pointer group" : "cursor-default"}`}>
        <div className="w-16 h-16 rounded-full bg-gray-50 border border-gray-100 flex items-center justify-center text-gray-300">
          <Award className="w-8 h-8" />
        </div>
        <div className="text-sm text-slate-500">No certifications on file yet</div>
        {onOpen && <div className="text-[11px] font-semibold uppercase tracking-wider text-[#006367] inline-flex items-center gap-1 group-hover:underline">Open certifications <ArrowUpRight className="w-3 h-3" /></div>}
      </button>
    );
  }

  return (
    <div className="flex-1 w-full flex flex-col min-h-0">
      <div className="relative flex-1 min-h-[190px]">
        {certs.map((c, i) => {
          const off = i - cur;
          const abs = Math.abs(off);
          if (abs > 2) return null;
          const line = certStateLine(c);
          const logo = certLogoFor(c.certType);
          return (
            <button
              key={`${c.certType}-${i}`}
              onClick={off === 0 ? onOpen : () => setIdx(i)}
              className="absolute inset-x-0 top-1/2 mx-auto flex flex-col items-center justify-center gap-2 rounded-2xl border bg-white px-5 py-5 transition-all duration-300 group"
              style={{
                width: "84%",
                transform: `translateY(-50%) translateX(${off * 26}px) scale(${1 - abs * 0.08})`,
                opacity: off === 0 ? 1 : 0.35,
                zIndex: 10 - abs,
                borderColor: off === 0 ? "#a0d5d6" : "#f1f5f9",
                boxShadow: off === 0 ? "0 14px 34px -18px rgba(0,99,103,.35)" : "none",
                pointerEvents: abs > 1 ? "none" : undefined,
                cursor: "pointer",
              }}
            >
              {logo ? (
                <img src={logo} alt={c.certType} className="max-h-[74px] max-w-[150px] object-contain" loading="lazy" />
              ) : (
                <div className="w-[64px] h-[64px] rounded-full bg-[#E4F3F3] text-[#006367] flex items-center justify-center text-xs font-bold uppercase tracking-wider">
                  {c.certType.slice(0, 4)}
                </div>
              )}
              <div className="text-sm font-semibold text-slate-700">{c.certType.replace("_", " ")}</div>
              <div className={`text-[13px] font-semibold ${line.cls}`}>{line.text}</div>
              {off === 0 && onOpen && (
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#006367]/70 inline-flex items-center gap-1 group-hover:text-[#006367]">
                  Open certifications <ArrowUpRight className="w-3 h-3" />
                </div>
              )}
            </button>
          );
        })}
        {n > 1 && cur > 0 && (
          <button onClick={() => setIdx(cur - 1)} aria-label="Previous certification" className="absolute left-0 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-white border border-gray-200 shadow-sm flex items-center justify-center text-slate-500 hover:text-[#006367]">
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
        {n > 1 && cur < n - 1 && (
          <button onClick={() => setIdx(cur + 1)} aria-label="Next certification" className="absolute right-0 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-white border border-gray-200 shadow-sm flex items-center justify-center text-slate-500 hover:text-[#006367]">
            <ChevronRight className="w-4 h-4" />
          </button>
        )}
      </div>
      {n > 1 && (
        <div className="flex justify-center gap-1.5 pt-3">
          {certs.map((_, i) => (
            <button key={i} onClick={() => setIdx(i)} aria-label={`Certification ${i + 1}`} className="p-0.5">
              <span className="block rounded-full transition-all" style={{ width: i === cur ? 16 : 6, height: 6, background: i === cur ? "#009193" : "#cbd5d5" }} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────
// FLIPPABLE EXECUTIVE CARDS (Custom Logic Maintained)
// ─────────────────────────────────────────────
const easeCurve = "cubic-bezier(0.25, 1, 0.5, 1)";

// --- ENERGY CARD ---
const EnergyCard = ({ status, enabled, onClick, powerData, averageData, threshold, periodLabel, project, benchmarkMatrix, isFlipped, onToggleFlip, timePeriod }: any) => {
  const { t } = useLanguage();
  
  const isToday = timePeriod === 'today';
  const isStale = (powerData?.isStale ?? false) && isToday;

  const readings = useMemo(() => {
    if ((!powerData?.isRealData && !powerData?.isStale) || isStale) {
      return { totalPower: undefined, hvac: { value: undefined }, lighting: { value: undefined }, plugs: { value: undefined }, other: { value: undefined } };
    }
    const totalGeneral = powerData.totalGeneral;
    const hasOnlyGeneral = typeof totalGeneral === 'number' && powerData.hvac === undefined && powerData.lighting === undefined && powerData.plugs === undefined;
    
    if (hasOnlyGeneral) {
      let pct = { hvac_pct: 0.40, lighting_pct: 0.25, plugs_pct: 0.20, other_pct: 0.15 };
      if (benchmarkMatrix && benchmarkMatrix.length > 0 && powerData.lastUpdate) {
        try {
          const siteTz = resolveTimezone(project?.timezone);
          const dateObj = new Date(powerData.lastUpdate);
          if (!isNaN(dateObj.getTime())) {
            const p = getPartsInTz(dateObj, siteTz);
            const isWeekend = p.weekday === 'Sat' || p.weekday === 'Sun';
            const found = benchmarkMatrix.find(row => Number(row.month_num) === p.month && Number(row.hour_num) === p.hour && row.day_type === (isWeekend ? 'weekend' : 'weekday'));
            if (found) {
              pct = { hvac_pct: Number(found.hvac_pct), lighting_pct: Number(found.lighting_pct), plugs_pct: Number(found.plugs_pct), other_pct: Number(found.other_pct) };
            }
          }
        } catch (e) { console.error(e); }
      }
      return {
        totalPower: totalGeneral,
        hvac: { value: totalGeneral * pct.hvac_pct, isSimulated: true },
        lighting: { value: totalGeneral * pct.lighting_pct, isSimulated: true },
        plugs: { value: totalGeneral * pct.plugs_pct, isSimulated: true },
        other: { value: totalGeneral * pct.other_pct, isSimulated: true }
      };
    }
    return {
      totalPower: totalGeneral,
      hvac: { value: powerData.hvac, isSimulated: powerData.isSimulated || false },
      lighting: { value: powerData.lighting, isSimulated: powerData.isSimulated || false },
      plugs: { value: powerData.plugs, isSimulated: powerData.isSimulated || false },
      other: { value: powerData.other, isSimulated: powerData.isSimulated || false },
    };
  }, [powerData, project, benchmarkMatrix, isStale]);

  if (!enabled) return <DisabledModuleCard module="energy" icon={<Zap className="w-5 h-5" />} />;

  const currentPower = isStale ? undefined : readings.totalPower;
  const isCriticalVal = threshold && currentPower != null && currentPower > threshold;
  
  const avgPower = averageData?.totalGeneral;
  const showAvg = avgPower != null && currentPower != null;
  const powerDelta = showAvg ? ((currentPower - avgPower) / avgPower) * 100 : 0;
  const isPowerHigher = powerDelta > 0;

  return (
    <div className="relative w-full h-[320px]" style={{ perspective: "1500px" }}>
      <div
        className="w-full h-full cursor-pointer transition-transform duration-700 shadow-sm hover:shadow-lg rounded-xl"
        style={{ transformStyle: "preserve-3d", transform: isFlipped ? "rotateY(180deg)" : "rotateY(0)", transitionTimingFunction: easeCurve }}
        onClick={onClick}
      >
        {/* FRONTE */}
        <div className={`absolute inset-0 p-6 flex flex-col rounded-xl border bg-white ${isStale ? 'border-gray-200' : getStatusBorderColor(status.level)}`} style={{ backfaceVisibility: "hidden" }}>
          <div className="flex items-center justify-between mb-auto">
            <div className="flex items-center gap-2">
              <div className={`w-10 h-10 rounded-full ${isStale ? 'bg-gray-100 text-gray-400' : `${getStatusIconBg(status.level)} ${getStatusColor(status.level)}`} flex items-center justify-center`}>
                <Zap className="w-5 h-5" />
              </div>
              <Badge className={`${isToday ? (isStale ? 'bg-gray-400 text-foreground' : getLiveBadgeColor(status.isLive)) : 'bg-gray-500 text-foreground'} text-[11px] uppercase tracking-wider`}>
                {isToday ? (isStale ? '-' : 'LIVE') : timePeriod.toUpperCase()}
              </Badge>
            </div>
            <div className="text-right">
              <div className={`text-xl font-bold ${isStale ? 'text-gray-400' : getStatusColor(status.level)}`}>{isStale ? '-' : status.level}</div>
              <div className="text-[11px] text-slate-600 uppercase">Score {status.score}</div>
            </div>
          </div>
          
          <div className="mt-4">
            <div className="text-xs font-bold tracking-widest text-slate-600 uppercase mb-1">{t('overview.energy_performance')}</div>
            <div className="flex items-baseline gap-2 mb-1">
              <span className={`text-5xl font-black tracking-tighter ${isCriticalVal ? 'text-red-500' : 'text-gray-900'}`}>{formatMaybe(currentPower, 1)}</span>
              <span className="text-sm font-bold text-slate-600">kW</span>
            </div>
            
            {showAvg ? (
              <div className="flex items-center gap-2 text-xs mb-1">
                <span className="text-slate-600 font-medium">Avg {periodLabel}: <span className="font-bold text-gray-700">{formatMaybe(avgPower, 1)} kW</span></span>
                <span className={`flex items-center font-bold px-1.5 py-0.5 rounded-full ${isPowerHigher ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600'}`}>
                  {isPowerHigher ? <TrendingUp className="w-3 h-3 mr-0.5" /> : <TrendingDown className="w-3 h-3 mr-0.5" />}
                  {Math.abs(powerDelta).toFixed(1)}%
                </span>
              </div>
            ) : avgPower != null ? (
              /* Offline now, but the period has readings: show its average
                 instead of a "Computing..." that never finished. */
              <div className="text-xs font-medium text-slate-600 mb-1">Avg {periodLabel}: <span className="font-bold text-gray-700">{formatMaybe(avgPower, 1)} kW</span></div>
            ) : (
              <div className="text-xs font-medium text-slate-600 mb-1">No readings in this period</div>
            )}

            {threshold && (
               <div className="text-xs font-medium text-slate-600 mt-1 pt-1 border-t border-gray-100">
                  {t('overview.limit')}: <span className="font-bold text-gray-700">{threshold.toFixed(1)} kW</span>
               </div>
            )}
          </div>

          <div className="mt-auto pt-4 flex justify-between items-end">
            <div/>
            <button 
              onClick={onToggleFlip}
              className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center border transition-colors shadow-sm"
            >
              <RotateCcw className="w-4 h-4 text-slate-600" />
            </button>
          </div>
        </div>

        {/* RETRO */}
        <div className={`absolute inset-0 p-6 flex flex-col rounded-xl border bg-gray-50 ${getStatusBorderColor(status.level)}`} style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-200">
            <span className="text-sm font-bold tracking-tight text-gray-900 uppercase">Live Load Distribution</span>
            <ArrowUpRight className="w-5 h-5 text-slate-600" />
          </div>
          
          <div className="space-y-3 text-sm flex-1">
            <div className="flex justify-between items-center"><div className="flex items-center gap-2 text-gray-600"><Fan className="w-4 h-4"/>HVAC</div><span className="font-bold text-gray-800">{formatMaybe(readings.hvac.value, 1)} kW</span></div>
            <div className="flex justify-between items-center"><div className="flex items-center gap-2 text-gray-600"><Lightbulb className="w-4 h-4"/>Lighting</div><span className="font-bold text-gray-800">{formatMaybe(readings.lighting.value, 1)} kW</span></div>
            <div className="flex justify-between items-center"><div className="flex items-center gap-2 text-gray-600"><Plug className="w-4 h-4"/>Plugs & Loads</div><span className="font-bold text-gray-800">{formatMaybe(readings.plugs.value, 1)} kW</span></div>
            <div className="flex justify-between items-center"><div className="flex items-center gap-2 text-gray-600"><MoreHorizontal className="w-4 h-4"/>Other</div><span className="font-bold text-gray-800">{formatMaybe(readings.other.value, 1)} kW</span></div>
          </div>

          <div className="mt-auto pt-4 flex justify-between items-center">
             {(readings.hvac.isSimulated) && <span className="text-[11px] text-slate-600 italic">Virtual Submeters</span>}
            <button onClick={onToggleFlip} className="px-4 py-2 rounded-full bg-white hover:bg-gray-100 text-xs font-bold text-gray-600 border transition-colors shadow-sm ml-auto">
              Close Details
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- AIR CARD ---
const AirCard = ({ status, enabled, onClick, liveData, averageMetrics, periodLabel, isFlipped, onToggleFlip, timePeriod, isStale, thresholds, comfortCriticalAlerts = 0 }: any) => {
  const { t } = useLanguage();
  
  const isToday = timePeriod === 'today';
  const isCardStale = isStale && isToday;

  const readings = useMemo(() => {
    const m = (!!liveData?.isRealData && !isCardStale) ? liveData!.metrics : {};
    return {
      co2: { value: m['iaq.co2'] ?? m['co2'], unit: "ppm" },
      tvoc: { value: m['iaq.voc'] ?? m['tvoc'], unit: "ppb" },
      pm25: { value: m['iaq.pm25'] ?? m['pm25'], unit: "µg/m³" },
      pm10: { value: m['iaq.pm10'] ?? m['pm10'], unit: "µg/m³" },
      temp: { value: m['env.temperature'] ?? m['temperature'], unit: "°C" },
      humidity: { value: m['env.humidity'] ?? m['humidity'], unit: "%" },
    };
  }, [liveData, isCardStale]);

  if (!enabled) return <DisabledModuleCard module="air" icon={<Wind className="w-5 h-5" />} />;

  const currentCo2 = isCardStale ? undefined : readings.co2.value;
  const avgCo2 = averageMetrics?.['iaq.co2'] ?? averageMetrics?.['co2'];

  // Indice sintetico = stesso score aria dell'app (già passato via `status.score`).
  // Calcolo lo score medio periodo con la stessa formula usata in airStatus (CO2 → 0-100).
  // co2ToScore: fonte canonica in lib/airQuality
  const currentScore = isCardStale ? undefined : (typeof status?.score === 'number' ? status.score : undefined);
  // Score medio periodo: stessa formula sintetica multi-parametro applicata alle medie.
  const avgIndex = averageMetrics ? computeAirIndex(averageMetrics, { thresholds }) : null;
  // Comfort (temperature / humidity) is judged apart from the air index, but
  // must not stay hidden behind a good score: flagged right under it.
  const comfort = isCardStale ? null : comfortStatus(liveData?.isRealData ? liveData.metrics : null, thresholds);
  const avgScore = avgIndex ? avgIndex.score : (typeof avgCo2 === 'number' ? co2ToScore(avgCo2) : undefined);
  const showAvgScore = avgScore != null && currentScore != null && avgScore > 0;
  const scoreDelta = showAvgScore ? currentScore - avgScore : 0;
  const isScoreBetter = scoreDelta > 0; // score più alto = aria migliore

  // 4 bande stile Dyson
  const AQI_BANDS = [
    { min: 0,  max: 39,  label: 'Critical',  bg: 'bg-red-500',     text: 'text-red-600',     gradient: 'bg-gradient-to-br from-red-500 to-red-400'     },
    { min: 40, max: 64,  label: 'OK',        bg: 'bg-amber-500',   text: 'text-amber-600',   gradient: 'bg-gradient-to-br from-amber-500 to-amber-400'   },
    { min: 65, max: 84,  label: 'Good',      bg: 'bg-lime-400',    text: 'text-lime-600',    gradient: 'bg-gradient-to-br from-lime-400 to-lime-300'    },
    { min: 85, max: 100, label: 'Very Good', bg: 'bg-emerald-500', text: 'text-emerald-600', gradient: 'bg-gradient-to-br from-emerald-500 to-emerald-400' },
  ];
  const activeBandIdx = typeof currentScore === 'number'
    ? AQI_BANDS.findIndex(b => currentScore >= b.min && currentScore <= b.max)
    : -1;
  const activeBand = activeBandIdx >= 0 ? AQI_BANDS[activeBandIdx] : null;
  const scoreClass = isCardStale || currentScore == null
    ? "text-5xl font-black tracking-tighter text-gray-400"
    : activeBand
      ? `text-5xl font-black tracking-tighter bg-clip-text text-transparent ${activeBand.gradient}`
      : "text-5xl font-black tracking-tighter text-gray-900";

  return (
    <div className="relative w-full h-[320px]" style={{ perspective: "1500px" }}>
      <div
         className="w-full h-full cursor-pointer transition-transform duration-700 shadow-sm hover:shadow-lg rounded-xl"
         style={{ transformStyle: "preserve-3d", transform: isFlipped ? "rotateY(180deg)" : "rotateY(0)", transitionTimingFunction: easeCurve }}
         onClick={onClick}
      >
        {/* FRONTE */}
        <div className={`absolute inset-0 p-6 flex flex-col rounded-xl border bg-white ${isCardStale ? 'border-gray-200' : getStatusBorderColor(status.level)}`} style={{ backfaceVisibility: "hidden" }}>
          <div className="flex items-center justify-between mb-auto">
            <div className="flex items-center gap-2">
              <div className={`w-10 h-10 rounded-full ${isCardStale ? 'bg-gray-100 text-gray-400' : `${getStatusIconBg(status.level)} ${getStatusColor(status.level)}`} flex items-center justify-center`}><Wind className="w-5 h-5" /></div>
              <Badge className={`${isToday ? (isCardStale ? 'bg-gray-400 text-foreground' : getLiveBadgeColor(status.isLive)) : 'bg-gray-500 text-foreground'} text-[11px] uppercase tracking-wider`}>
                {isToday ? (isCardStale ? '-' : 'LIVE') : timePeriod.toUpperCase()}
              </Badge>
            </div>
            <div className="text-right">
              <div className={`text-xl font-bold uppercase ${isCardStale ? 'text-gray-400' : (activeBand ? activeBand.text : getStatusColor(status.level))}`}>
                {isCardStale ? '-' : (activeBand ? activeBand.label : status.level)}
              </div>
              <div className="text-[11px] text-slate-600 uppercase">Score {status.score}</div>
            </div>
          </div>
          
          <div className="mt-4">
            <div className="text-xs font-bold tracking-widest text-slate-600 uppercase mb-1">{t('overview.indoor_air_quality')}</div>
            <div className="flex items-baseline gap-2 mb-1">
              <span className={scoreClass}>{currentScore ?? '—'}</span>
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t('overview.aqi_title')}</span>
            </div>

            {showAvgScore ? (
              <div className="flex items-center gap-2 text-xs mb-2">
                <span className="text-slate-600 font-medium">Avg {periodLabel}: <span className="font-bold text-gray-700">{avgScore}</span></span>
                <span className={`flex items-center font-bold px-1.5 py-0.5 rounded-full ${isScoreBetter ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>
                  {isScoreBetter ? <TrendingUp className="w-3 h-3 mr-0.5" /> : <TrendingDown className="w-3 h-3 mr-0.5" />}
                  {Math.abs(scoreDelta)}
                </span>
              </div>
            ) : (
              <div className="text-xs font-medium text-slate-600 mb-2">{avgScore != null ? <>Avg {periodLabel}: <span className="font-bold text-gray-700">{avgScore}</span></> : 'No readings in this period'}</div>
            )}

            {!SHOW_COMFORT_WARNINGS ? null : comfortCriticalAlerts > 0 ? (
              <div className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-600 mb-2">
                <AlertTriangle className="w-3 h-3" />
                {comfortCriticalAlerts} critical comfort alert{comfortCriticalAlerts === 1 ? '' : 's'}
              </div>
            ) : comfort?.state === 'out' ? (
              <div className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 mb-2">
                <AlertTriangle className="w-3 h-3" />
                Comfort out of range
              </div>
            ) : null}

            {/* Etichette bande AQI */}
            <div className="mt-2 flex justify-between text-[9px] uppercase tracking-wider">
              {AQI_BANDS.map((b, i) => (
                <span key={i} className={activeBandIdx === i ? `font-bold ${b.text}` : 'text-slate-400 font-medium'}>
                  {t(`overview.aqi_band_${b.label.toLowerCase().replace(' ', '_')}`) || b.label}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-auto pt-4 flex justify-between items-end">
            <div/>
            <button onClick={onToggleFlip} className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center border transition-colors shadow-sm"><RotateCcw className="w-4 h-4 text-slate-600" /></button>
          </div>
        </div>

        {/* RETRO */}
        <div className={`absolute inset-0 p-6 flex flex-col rounded-xl border bg-gray-50 ${getStatusBorderColor(status.level)}`} style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-200">
            <span className="text-sm font-bold tracking-tight text-gray-900 uppercase">Live Gas Diagnostics</span>
            <ArrowUpRight className="w-5 h-5 text-slate-600" />
          </div>
          
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm flex-1">
            <div className="flex flex-col"><span className="text-[11px] uppercase text-slate-600">CO₂</span><span className="font-bold text-gray-800">{formatMaybe(readings.co2.value, 0)} ppm</span></div>
            <div className="flex flex-col"><span className="text-[11px] uppercase text-slate-600">TVOC</span><span className="font-bold text-gray-800">{formatMaybe(readings.tvoc.value, 0)} ppb</span></div>
            <div className="flex flex-col"><span className="text-[11px] uppercase text-slate-600">PM2.5</span><span className="font-bold text-gray-800">{formatMaybe(readings.pm25.value, 1)} µg/m³</span></div>
            <div className="flex flex-col"><span className="text-[11px] uppercase text-slate-600">PM10</span><span className="font-bold text-gray-800">{formatMaybe(readings.pm10.value, 1)} µg/m³</span></div>
            <div className="flex flex-col"><span className="text-[11px] uppercase text-slate-600">Temp</span><span className="font-bold text-gray-800">{formatMaybe(readings.temp.value, 1)} °C</span></div>
            <div className="flex flex-col"><span className="text-[11px] uppercase text-slate-600">Humidity</span><span className="font-bold text-gray-800">{formatMaybe(readings.humidity.value, 0)} %</span></div>
          </div>

          <div className="mt-auto pt-2 flex justify-end">
            <button onClick={onToggleFlip} className="px-4 py-2 rounded-full bg-white hover:bg-gray-100 text-xs font-bold text-gray-600 border transition-colors shadow-sm">Close Details</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// --- WATER CARD ---
const WaterCard = ({ status, enabled, onClick, liveData, isFlipped, onToggleFlip, timePeriod, isStale, project }: any) => {
  const { t } = useLanguage();
  
  const isToday = timePeriod === 'today';
  const isCardStale = isStale && isToday;

  const readings = useMemo(() => {
    const isReal = !!liveData?.isRealData && !isCardStale;
    const m = isReal ? liveData!.metrics : {};
    const totalLiters = isReal ? m['water.total_liters'] : undefined;
    const flowRate = isReal ? m['water.flow_rate'] : undefined;

    // Il consumo dimostrativo (~450 L/day) vale SOLO per i siti vetrina FGB.
    // Su un sito reale senza contatore il valore resta undefined e la card
    // mostra "—": prima ogni sito del parco esibiva litri inventati.
    const demoLiters = getDemoProfile(project)
      ? 450 + (seededRandom((project?.id || 1) * 31) * 200 - 100)
      : undefined;
    const dailyConsumption = typeof totalLiters === 'number'
      ? Math.round(totalLiters)
      : (typeof demoLiters === 'number' ? Math.round(demoLiters) : undefined);

    return {
      dailyConsumption,
      vsBaseline: undefined as number | undefined,
      activeLeaks: typeof flowRate === 'number' && flowRate > 0.5 && flowRate < 1 ? 1 : 0,
      efficiency: 98.2,
    };
  }, [liveData, isCardStale, project?.id]);

  if (!enabled) return <DisabledModuleCard module="water" icon={<Droplet className="w-5 h-5" />} />;

  return (
    <div className="relative w-full h-[320px]" style={{ perspective: "1500px" }}>
      <div
        className="w-full h-full cursor-pointer transition-transform duration-700 shadow-sm hover:shadow-lg rounded-xl"
        style={{ transformStyle: "preserve-3d", transform: isFlipped ? "rotateY(180deg)" : "rotateY(0)", transitionTimingFunction: easeCurve }}
        onClick={onClick}
      >
        {/* FRONTE */}
        <div className={`absolute inset-0 p-6 flex flex-col rounded-xl border bg-white ${isCardStale ? 'border-gray-200' : getStatusBorderColor(status.level)}`} style={{ backfaceVisibility: "hidden" }}>
          <div className="flex items-center justify-between mb-auto">
            <div className="flex items-center gap-2">
              <div className={`w-10 h-10 rounded-full ${isCardStale ? 'bg-gray-100 text-gray-400' : `${getStatusIconBg(status.level)} ${getStatusColor(status.level)}`} flex items-center justify-center`}><Droplet className="w-5 h-5" /></div>
              <Badge className={`${isToday ? (isCardStale ? 'bg-gray-400 text-foreground' : getLiveBadgeColor(status.isLive)) : 'bg-gray-500 text-foreground'} text-[11px] uppercase tracking-wider`}>
                {isToday ? (isCardStale ? '-' : 'LIVE') : timePeriod.toUpperCase()}
              </Badge>
            </div>
            <div className="text-right">
              <div className={`text-xl font-bold ${isCardStale ? 'text-gray-400' : getStatusColor(status.level)}`}>{isCardStale ? '-' : status.level}</div>
              <div className="text-[11px] text-slate-600 uppercase">Score {status.score}</div>
            </div>
          </div>
          
          <div className="mt-4">
            <div className="text-xs font-bold tracking-widest text-slate-600 uppercase mb-1">{t('overview.water_consumption_title')}</div>
            <div className="flex items-baseline gap-2 mb-1">
              <span className="text-5xl font-black tracking-tighter text-gray-900">{formatMaybeInt(readings.dailyConsumption)}</span>
              <span className="text-sm font-bold text-slate-600">L/day</span>
            </div>
            <div className="text-xs font-medium text-emerald-600 flex items-center gap-1"><TrendingDown className="w-3 h-3"/> Live water metrics</div>
          </div>

          <div className="mt-auto pt-4 flex justify-between items-end">
            <div/>
            <button onClick={onToggleFlip} className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center border transition-colors shadow-sm"><RotateCcw className="w-4 h-4 text-slate-600" /></button>
          </div>
        </div>

        {/* RETRO */}
        <div className={`absolute inset-0 p-6 flex flex-col rounded-xl border bg-gray-50 ${getStatusBorderColor(status.level)}`} style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}>
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-200">
            <span className="text-sm font-bold tracking-tight text-gray-900 uppercase">Hydric Diagnostics</span>
            <ArrowUpRight className="w-5 h-5 text-slate-600" />
          </div>
          
          <div className="space-y-4 text-sm flex-1">
            <div className="flex flex-col"><span className="text-xs text-slate-600">{t('overview.efficiency')}</span><span className="text-xl font-bold text-emerald-600">98.2 %</span></div>
            <div className="flex flex-col"><span className="text-xs text-slate-600">{t('overview.active_leaks')}</span><span className={`text-xl font-black tracking-tight ${readings.activeLeaks ? "text-red-500" : "text-emerald-500"}`}>{readings.activeLeaks ? `${readings.activeLeaks} DETECTED` : "NONE"}</span></div>
          </div>

          <div className="mt-auto pt-2 flex justify-end">
            <button onClick={onToggleFlip} className="px-4 py-2 rounded-full bg-white hover:bg-gray-100 text-xs font-bold text-gray-600 border transition-colors shadow-sm">Close Details</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─────────────────────────────────────────────
// MAIN COMPONENT EXPORT
// ─────────────────────────────────────────────
export const OverviewSection = ({ project, moduleConfig, timePeriod, dateRange, airAverages, energyAverages, onNavigate, onExit, benchmarkMatrix, certifications, outdoorTempC, outdoorHumidityPct }: OverviewSectionProps) => {
  const { t, language } = useLanguage();
  const isMobile = useIsMobile();

  const liveData = useRealTimeLatestData(project.siteId);
  const powerLatest = useEnergyPowerByCategory(project.siteId);

  const [flippedCards, setFlippedCards] = useState({ energy: false, air: false, water: false });
  const toggleFlip = (card: 'energy'|'air'|'water', e: React.MouseEvent) => {
    e.stopPropagation();
    setFlippedCards(prev => ({ ...prev, [card]: !prev[card] }));
  };

  const periodLabel = useMemo(() => {
    const labels: Record<string, string> = { today: language === 'it' ? 'Oggi' : 'Today', week: language === 'it' ? 'Settimana' : 'Week', month: language === 'it' ? 'Mese' : 'Month', year: language === 'it' ? 'Anno' : 'Year' };
    if (labels[timePeriod]) return labels[timePeriod];
    if (timePeriod === 'custom' && dateRange) return `${dateRange.from.toLocaleDateString(language === 'it' ? 'it-IT' : 'en-US', { day: '2-digit', month: '2-digit' })} - ${dateRange.to.toLocaleDateString(language === 'it' ? 'it-IT' : 'en-US', { day: '2-digit', month: '2-digit' })}`;
    return timePeriod;
  }, [timePeriod, dateRange, language]);

  const { thresholds } = useSiteThresholds(project.siteId);
  
  const isAnythingStale = powerLatest.isStale || liveData.isStale;
  const alertStatus = useThresholdAlerts(project.siteId, liveData.metrics, { isStale: isAnythingStale, staleMessage: t('overview.stale_data') });

  const energyStatus = useMemo<ModuleStatus>(() => {
    const powerKw = powerLatest.totalGeneral;
    // Nessuna telemetria reale: stato neutro 'No Data', NON un falso allarme Critical
    if (typeof powerKw !== 'number' || !powerLatest.isRealData) return { score: 0, level: 'NO_DATA' as StatusLevel, isLive: false };
    const efficiency = Math.min(100, Math.max(0, 100 - (powerKw / 100) * 20));
    return { score: Math.round(efficiency), level: getStatusLevel(Math.round(efficiency)), isLive: !powerLatest.isStale, lastUpdate: powerLatest.lastUpdate };
  }, [powerLatest]);

  const airStatus = useMemo<ModuleStatus>(() => {
    // No_DATA quando i sensori aria sono spenti o i dati sono stantii:
    // evita di mostrare 0/Critical con dati non reali.
    if (liveData.isStale || !liveData.isRealData) {
      return { score: 0, level: 'NO_DATA' as StatusLevel, isLive: false };
    }
    const res = computeAirIndex(liveData.metrics, { thresholds });
    if (!res) return { score: 0, level: 'NO_DATA' as StatusLevel, isLive: false };
    // level follows the air index bands (85 / 65 / 40), not the generic 80 / 60 / 40
    const band = airBand(res.score);
    const level: StatusLevel = band === 'Critical' ? 'CRITICAL' : band === 'OK' ? 'OK' : 'GOOD';
    return { score: res.score, level, isLive: true, lastUpdate: liveData.lastUpdate };
  }, [liveData, thresholds]);

  const waterStatus = useMemo<ModuleStatus>(() => {
    const flowRate = liveData.isRealData ? liveData.metrics['water.flow_rate'] : undefined;
    const score = typeof flowRate === 'number' ? (flowRate > 0 ? 85 : 60) : 85;
    return { score, level: getStatusLevel(score), isLive: true };
  }, [liveData]);

  const overallStatus = useMemo<ModuleStatus>(() => {
    let totalWeight = 0, weightedSum = 0;
    // I moduli SENZA telemetria (NO_DATA) non entrano nella media: uno zero
    // "tecnico" non deve trascinare il punteggio del sito verso Critical.
    if (moduleConfig.energy.enabled && energyStatus.level !== 'NO_DATA') { weightedSum += energyStatus.score * MODULE_WEIGHTS.energy; totalWeight += MODULE_WEIGHTS.energy; }
    if (moduleConfig.air.enabled && airStatus.level !== 'NO_DATA') { weightedSum += airStatus.score * MODULE_WEIGHTS.air; totalWeight += MODULE_WEIGHTS.air; }
    if (moduleConfig.water.enabled && waterStatus.level !== 'NO_DATA') { weightedSum += waterStatus.score * MODULE_WEIGHTS.water; totalWeight += MODULE_WEIGHTS.water; }
    if (totalWeight === 0) {
      // Nessun modulo ha dati reali: stato complessivo neutro, non un falso allarme
      return { score: 0, level: 'NO_DATA' as StatusLevel, isLive: false };
    }
    const avgScore = Math.round(weightedSum / totalWeight);
    return { score: avgScore, level: getStatusLevel(avgScore), isLive: true };
  }, [moduleConfig, energyStatus, airStatus, waterStatus]);

  // Calcolo score per gli Alert sul Fingerprint (100 = perfetto, degrada con gli allarmi)

  const ruleVerdict = useMemo(() => buildFingerprintVerdict({
    overall: overallStatus.score,
    energy: { score: energyStatus.score, enabled: moduleConfig.energy.enabled },
    air:    { score: airStatus.score,    enabled: moduleConfig.air.enabled },
    water:  { score: waterStatus.score,  enabled: moduleConfig.water.enabled },
    alerts: alertStatus,
  }), [overallStatus.score, energyStatus.score, airStatus.score, waterStatus.score, moduleConfig, alertStatus]);

  const verdict = useFingerprintVerdict({
    siteId: project.siteId,
    siteName: project.displayName || project.name,
    overall: overallStatus.score,
    modules: {
      energy: { enabled: moduleConfig.energy.enabled, score: energyStatus.score },
      air:    { enabled: moduleConfig.air.enabled,    score: airStatus.score },
      water:  { enabled: moduleConfig.water.enabled,  score: waterStatus.score },
    },
    alerts: { critical: alertStatus.criticalCount, warning: alertStatus.warningCount },
    telemetry: {
      co2:         liveData.metrics['iaq.co2'] ?? liveData.metrics['co2'] ?? null,
      temperature: liveData.metrics['env.temperature'] ?? liveData.metrics['temperature'] ?? null,
      humidity:    liveData.metrics['env.humidity'] ?? liveData.metrics['humidity'] ?? null,
      voc:         liveData.metrics['iaq.voc'] ?? liveData.metrics['voc'] ?? null,
      pm25:        liveData.metrics['iaq.pm25'] ?? liveData.metrics['pm25'] ?? null,
      powerKw:         powerLatest.isRealData ? (powerLatest.totalGeneral ?? null) : null,
      baselinePowerKw: energyAverages?.averagePowerKw ?? energyAverages?.avgPowerKw ?? null,
      hvacKw:          powerLatest.isRealData ? (powerLatest.hvac ?? null) : null,
      lightingKw:      powerLatest.isRealData ? (powerLatest.lighting ?? null) : null,
      waterFlow:       liveData.metrics['water.flow_rate'] ?? null,
      leakDetected:    (alertStatus.alerts || []).some((a: any) =>
        typeof a?.metric === 'string' && a.metric.toLowerCase().includes('leak')
      ),
    },
    fallback: ruleVerdict,
  });

  /* ── Certificazioni dello store (rev 14/09): alimentano la card "casa
     della certificazione" (al posto del fingerprint), la pill Award nella
     strip e lo stato "store certificato senza dispositivi". I siti demo
     hanno id non-UUID: si ripiega sui nomi della prop `certifications`. ── */
  const certSiteId = project?.siteId && isValidUUID(project.siteId) ? project.siteId : undefined;
  const { data: certRows } = useCertifications(certSiteId);
  /* Facciata Water §10.3 (solo mobile): riassunto del contatore. Il hook è
     chiamato sempre (Rules of Hooks), abilitato solo quando serve. */
  const waterFacadeDemo = !certSiteId && !!project?.siteId; // sito vetrina (id non-UUID)
  /* Trust layer §10.5 (solo mobile): affidabilità sensori nella schermata
     «Alert e sensori». Hook sempre chiamato, siteId undefined = inattivo. */
  const sensorHealth = useSensorHealth(isMobile ? certSiteId : undefined);
  /** hardware installato per la rotazione nell'hero mobile (§5.2) */
  const deviceGroups = useSiteDevices(isMobile ? (certSiteId ?? project?.siteId) : undefined);
  const { data: waterFacade } = useWaterFacade(
    certSiteId ?? project?.siteId,
    project?.timezone || "UTC",
    waterFacadeDemo,
    isMobile && moduleConfig.water.enabled,
  );
  const buildingCerts = useMemo(() => {
    const NOT_BUILDING = new Set(["Energy", "Air", "Water"]);
    const order: Record<string, number> = { achieved: 0, in_progress: 1, pipeline: 2, potential: 3 };
    const rows = (certRows || [])
      .map(r => ({
        certType: r.cert_type,
        level: r.cert_level,
        year: r.issued_date ? new Date(r.issued_date).getFullYear() : null,
        state: classifyCertState(r.status),
        // §5.4: i misuratori a punti (72/110) e il rinnovo in facciata
        score: r.score,
        targetScore: r.target_score,
        expiry: r.expiry_date,
      }))
      .filter(r => r.state && r.certType && !NOT_BUILDING.has(r.certType))
      .sort((a, b) => (order[a.state!] ?? 9) - (order[b.state!] ?? 9));
    if (rows.length === 0 && certifications?.length) {
      // demo/mock: solo i nomi, mostrati come certificati senza livello
      return certifications
        .filter(n => !NOT_BUILDING.has(n))
        .map(n => ({ certType: n, level: null, year: null, state: "achieved" as const, score: null, targetScore: null, expiry: null }));
    }
    return rows;
  }, [certRows, certifications]);
  const certAchievedCount = buildingCerts.filter(c => c.state === "achieved").length;
  /* Livello più alto raggiunto (hero mobile §5.2: scala Certified→Platinum).
     Normalizza i cert_level liberi del DB al nome canonico. */
  const certTopLevel = useMemo(() => {
    const ORDER = ["certified", "silver", "gold", "platinum"];
    let best: string | null = null;
    for (const c of buildingCerts) {
      if (c.state !== "achieved" || !c.level) continue;
      const norm = ORDER.find(l => String(c.level).toLowerCase().includes(l));
      if (norm && (best === null || ORDER.indexOf(norm) > ORDER.indexOf(best))) best = norm;
    }
    return best ? best.charAt(0).toUpperCase() + best.slice(1) : null;
  }, [buildingCerts]);
  /* Zero installazioni: nessun modulo monitorato. Niente badge Offline/Demo
     e niente "No Data · 0/100": sono fuori luogo per uno store che ha solo
     la certificazione (rev 14/09). */
  // Energy the user may not read: the module is locked, but the site IS
  // monitored - its real Live/Offline state comes from the time of the last
  // reading only (no values).
  const energyLimited = !!moduleConfig.energy.accessLimited;
  const energyLive = useSiteEnergyLive(project.siteId, energyLimited);
  const limitedOnly = energyLimited && overallStatus.level === 'NO_DATA';
  const nothingMonitored = !energyLimited && !moduleConfig.energy.enabled && !moduleConfig.air.enabled && !moduleConfig.water.enabled;

  // ── Vista mobile: sezioni immersive a scorrimento ──
  // Biforca SOLO la presentazione: tutti i valori qui sotto sono gli stessi
  // calcolati sopra per il desktop, così le due viste non possono divergere.
  // L'early return sta dopo tutti gli hook (Rules of Hooks rispettate).
  if (isMobile) {
    // Breakdown per categoria: si passano i valori REALI. Quando il sito ha il
    // solo contatore generale, il desktop mostra una ripartizione stimata
    // (logica interna a EnergyCard); qui le righe si nascondono invece di
    // duplicare quel calcolo e rischiare numeri diversi tra le due viste.
    const hasBreakdown = [powerLatest.hvac, powerLatest.lighting, powerLatest.plugs]
      .some((v) => typeof v === 'number');
    const realPower = powerLatest.isRealData && !powerLatest.isStale;

    return (
      <OverviewMobileView
        siteName={project.displayName || project.name}
        // city, non address: la vista mobile la stampa uppercase nella banda
        // Outdoor e nell'hero — con l'indirizzo completo andava a capo ovunque
        city={project.city || project.address}
        outdoorTemp={outdoorTempC ?? project.data?.temp}
        outdoorHumidity={outdoorHumidityPct ?? undefined}
        periodLabel={periodLabel}
        overall={overallStatus}
        energy={energyStatus}
        air={airStatus}
        water={waterStatus}
        moduleConfig={moduleConfig}
        energyLimited={energyLimited}
        energyLive={energyLive}
        power={{
          total: realPower ? powerLatest.totalGeneral : undefined,
          hvac: hasBreakdown ? powerLatest.hvac : undefined,
          lighting: hasBreakdown ? powerLatest.lighting : undefined,
          plugs: hasBreakdown ? powerLatest.plugs : undefined,
          other: hasBreakdown ? powerLatest.other : undefined,
        }}
        energyAvgKw={energyAverages?.totalGeneral}
        energyLimitKw={thresholds?.energy_power_limit_kw}
        airMetrics={{
          co2: liveData.metrics['iaq.co2'] ?? liveData.metrics['co2'],
          avgCo2: airAverages?.['iaq.co2'],
          co2Limit: thresholds?.air_co2_warning_ppm,
          temperature: liveData.metrics['env.temperature'] ?? liveData.metrics['temperature'],
          humidity: liveData.metrics['env.humidity'] ?? liveData.metrics['humidity'],
          voc: liveData.metrics['iaq.voc'] ?? liveData.metrics['voc'],
          pm25: liveData.metrics['iaq.pm25'] ?? liveData.metrics['pm25'],
        }}
        waterFlow={liveData.isRealData ? liveData.metrics['water.flow_rate'] : undefined}
        waterFacade={waterFacade ?? undefined}
        alerts={{
          criticalCount: alertStatus.criticalCount,
          warningCount: alertStatus.warningCount,
          infoCount: alertStatus.infoCount,
          list: (alertStatus.alerts || []).map((a: ThresholdAlert) => ({
            title: a.message,
            // sottoriga §10.5: modulo · dispositivo · da quanto
            module: a.metric?.startsWith('energy') || a.metric?.includes('power') ? 'Energy'
              : a.metric?.startsWith('water') || a.metric?.includes('leak') ? 'Water' : 'Air',
            device: a.deviceName ?? undefined,
            ago: a.timestamp ? (() => {
              const min = Math.max(0, Math.round((Date.now() - new Date(a.timestamp).getTime()) / 60000));
              return min < 60 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`;
            })() : undefined,
            severity: a.severity,
          })),
        }}
        sensorHealth={certSiteId ? {
          score: Math.round(sensorHealth.averageTrustScore),
          offline: sensorHealth.offlineCount,
          flatline: sensorHealth.flatliningCount,
          flapping: sensorHealth.flappingCount,
          offlineNames: sensorHealth.sensors.filter(s => s.is_offline).map(s => s.device_name || s.sensor_id).slice(0, 3),
        } : undefined}
        notInstalled={nothingMonitored}
        certCount={certAchievedCount}
        certTopLevel={certTopLevel}
        certDetails={buildingCerts.filter(c => c.state === "achieved").map(c => ({
          type: c.certType!, level: c.level ?? null,
          score: c.score ?? null, targetScore: c.targetScore ?? null, expiry: c.expiry ?? null,
        }))}
        verdictHeadline={verdict.headline}
        isRealData={liveData.isRealData || powerLatest.isRealData}
        onNavigate={onNavigate}
        onExit={onExit}
        deviceGroups={deviceGroups.data}
        certifications={certifications}
      />
    );
  }

  return (
    <div className="px-3 md:px-16 mb-4 md:mb-8">
      {/* ── LAYOUT ORIZZONTALE TOP: ScoreHero + Site Fingerprint affiancati e stessa altezza ── */}
      {/* Side by side from xl (1280px), not lg: at 1024-1279px the score
          card was ~440px wide and its five pills broke onto two rows. */}
      <div className="flex flex-col xl:flex-row gap-4 mb-4 md:mb-6 items-stretch">
        {/* Niente h-full sui figli: con items-stretch e' proprio l'height
            esplicita a impedire l'allineamento dei bordi inferiori. */}
        <ScoreHero
          isDemoSite={!!getDemoProfile(project)}
          className="xl:flex-[2] min-w-0 w-full"
          score={overallStatus.score}
          level={overallStatus.level}
          isLive={overallStatus.isLive || (energyLimited && energyLive === true)}
          limitedOnly={limitedOnly}
          limitedLive={energyLive === true}
          periodLabel={periodLabel}
          isRealData={liveData.isRealData || powerLatest.isRealData || (energyLimited && energyLive === true)}
          alertStatus={alertStatus}
          timePeriod={timePeriod}
          modules={{
            energy: { score: energyStatus.score, enabled: moduleConfig.energy.enabled, isLive: energyStatus.isLive },
            air:    { score: airStatus.score,    enabled: moduleConfig.air.enabled,    isLive: airStatus.isLive    },
            water:  { score: waterStatus.score,  enabled: moduleConfig.water.enabled,  isLive: waterStatus.isLive  },
          }}
          onModuleClick={(mod: string) => onNavigate && onNavigate(mod)}
          notInstalled={nothingMonitored}
          certCount={certAchievedCount}
          onAwardClick={onNavigate ? () => onNavigate("certification") : undefined}
        />

        {/* La "casa" della certificazione dello store (al posto del Site
            Fingerprint, rev 14/09): logo, stato e livello; con piu' schemi
            un mini-deck sfogliabile. Click -> sezione certificazioni. */}
        <Card className="w-full xl:flex-1 xl:basis-[380px] xl:max-w-[420px] p-6 flex flex-col bg-white border border-gray-100 shadow-sm transition-all hover:shadow-md">
          <div className="text-xs font-bold tracking-widest text-slate-600 uppercase mb-2 w-full text-center">Certification</div>
          <CertificationHomeCard certs={buildingCerts} onOpen={onNavigate ? () => onNavigate("certification") : undefined} />
        </Card>
      </div>
      
      {/* ── 3 EXECUTIVE CARDS ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
        {energyLimited ? <LimitedEnergyCard live={energyLive} /> : <EnergyCard
          status={energyStatus} enabled={moduleConfig.energy.enabled} onClick={moduleConfig.energy.enabled ? () => onNavigate && onNavigate("energy") : undefined}
          powerData={powerLatest} averageData={energyAverages} threshold={thresholds?.energy_power_limit_kw} periodLabel={periodLabel} project={project} benchmarkMatrix={benchmarkMatrix}
          isFlipped={flippedCards.energy} onToggleFlip={(e: React.MouseEvent) => toggleFlip('energy', e)}
          timePeriod={timePeriod}
        />}
        <AirCard
          status={airStatus} enabled={moduleConfig.air.enabled} project={project} onClick={moduleConfig.air.enabled ? () => onNavigate && onNavigate("air") : undefined}
          liveData={liveData} averageMetrics={airAverages} periodLabel={periodLabel} thresholds={thresholds}
          comfortCriticalAlerts={(alertStatus.alerts || []).filter((a: ThresholdAlert) => a.severity === 'critical' && a.metric?.startsWith('env.')).length}
          isFlipped={flippedCards.air} onToggleFlip={(e: React.MouseEvent) => toggleFlip('air', e)}
          timePeriod={timePeriod} isStale={liveData.isStale}
        />
        <WaterCard
          status={waterStatus} enabled={moduleConfig.water.enabled} project={project} onClick={moduleConfig.water.enabled ? () => onNavigate && onNavigate("water") : undefined} liveData={liveData}
          isFlipped={flippedCards.water} onToggleFlip={(e: React.MouseEvent) => toggleFlip('water', e)}
          timePeriod={timePeriod} isStale={liveData.isStale}
        />
      </div>
    </div>
  );
};

export default OverviewSection;
