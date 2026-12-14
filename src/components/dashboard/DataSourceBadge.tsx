/**
 * DataSourceBadge - Indicates whether chart data is LIVE or DEMO
 */

import { Badge } from "@/components/ui/badge";
import { Radio, Database, CircleSlash } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase";

interface DataSourceBadgeProps {
  isRealData: boolean;
  isLoading?: boolean;
  className?: string;
  size?: "sm" | "md";
  /** true on showcase sites, whose numbers really are demonstration data */
  demo?: boolean;
}

export const DataSourceBadge = ({ 
  isRealData, 
  isLoading = false, 
  className = "",
  size = "sm",
  demo = false,
}: DataSourceBadgeProps) => {
  // min-w + justify-center: il badge passa da Loading a Live/Demo con testi di
  // larghezza diversa — senza larghezza riservata gli elementi accanto slittano
  // quando arriva il dato (layout shift).
  const sizeClasses = size === "sm"
    ? "text-[9px] px-1.5 py-0.5 gap-1 min-w-[3.5rem] justify-center"
    : "text-[10px] px-2 py-1 gap-1.5 min-w-[4rem] justify-center";

  if (isLoading) {
    return (
      <Badge 
        className={`${sizeClasses} bg-gray-100 text-muted-foreground border border-gray-200 font-medium uppercase tracking-wider animate-pulse ${className}`}
      >
        <div className="w-1.5 h-1.5 rounded-full bg-gray-400" />
        Loading
      </Badge>
    );
  }

  if (isRealData) {
    return (
      <Badge 
        className={`${sizeClasses} bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium uppercase tracking-wider ${className}`}
      >
        <Radio className="w-2.5 h-2.5" />
        <span className="relative flex h-1.5 w-1.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
        </span>
        Live
      </Badge>
    );
  }

  // A real site without readings is NOT a demo: nothing is being simulated,
  // the series are empty. "Demo" is only for showcase sites and for the
  // local demo mode (no database configured).
  if (isSupabaseConfigured && !demo) {
    return (
      <Badge
        className={`${sizeClasses} bg-gray-100 text-muted-foreground border border-gray-200 font-medium uppercase tracking-wider ${className}`}
      >
        <CircleSlash className="w-2.5 h-2.5" />
        No data
      </Badge>
    );
  }

  return (
    <Badge 
      className={`${sizeClasses} bg-amber-50 text-amber-700 border border-amber-200 font-medium uppercase tracking-wider ${className}`}
    >
      <Database className="w-2.5 h-2.5" />
      Demo
    </Badge>
  );
};

export default DataSourceBadge;
