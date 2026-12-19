/**
 * Tooltip of the "System Consumption" stacked bars.
 *
 * For the hovered period it lists every component of the stack with its kWh
 * and its share of the whole bar, then the total. In category view the bar is
 * the general meter split into its parts (HVAC, Lighting, Plugs, Other), so
 * the total is the general consumption and the shares say how much of it each
 * component takes.
 */
interface TooltipEntry {
  dataKey?: string | number;
  name?: string;
  value?: number | string;
  color?: string;
  fill?: string;
}

interface Props {
  active?: boolean;
  label?: string;
  payload?: TooltipEntry[];
  /** Label of the total row: "General (total)" in category view, "Total" in device view. */
  totalLabel: string;
}

const kwh = (v: number) => `${v.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kWh`;
const pct = (v: number) => `${v.toLocaleString('it-IT', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

export function SystemConsumptionTooltip({ active, label, payload, totalLabel }: Props) {
  if (!active || !payload || payload.length === 0) return null;

  const rows = payload
    .map((e) => ({ name: String(e.name ?? e.dataKey ?? ''), value: Number(e.value) || 0, color: e.color || e.fill || '#94a3b8' }))
    .filter((r) => r.value > 0);
  if (rows.length === 0) return null;

  const total = rows.reduce((s, r) => s + r.value, 0);
  // A single bar segment is already the whole: no shares, no total row.
  const split = rows.length > 1;

  return (
    <div className="bg-white/95 backdrop-blur-md p-3 rounded-xl shadow-xl border border-gray-100 min-w-[220px]">
      <p className="text-xs font-semibold text-gray-700 mb-2">{label}</p>
      <div className="space-y-1.5">
        {rows.map((r) => (
          <div key={r.name} className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 min-w-0 flex-1">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: r.color }} />
              <span className="text-[11px] text-gray-700 truncate">{r.name}</span>
            </span>
            {split && (
              <span className="text-[11px] font-semibold text-gray-900 tabular-nums whitespace-nowrap">
                {pct(total > 0 ? (r.value / total) * 100 : 0)}
              </span>
            )}
            <span className="text-[11px] text-muted-foreground tabular-nums whitespace-nowrap text-right min-w-[84px]">
              {kwh(r.value)}
            </span>
          </div>
        ))}
      </div>
      {split && (
        <div className="mt-2 pt-2 border-t border-gray-100 flex items-center gap-3">
          <span className="text-[11px] font-semibold text-gray-800 flex-1">{totalLabel}</span>
          <span className="text-[11px] font-semibold text-gray-900 tabular-nums whitespace-nowrap">100%</span>
          <span className="text-[11px] font-bold text-gray-900 tabular-nums whitespace-nowrap text-right min-w-[84px]">
            {kwh(total)}
          </span>
        </div>
      )}
    </div>
  );
}
