/**
 * Multi-site alerts hook scoped to the user's accessible site_ids.
 * Provides realtime updates + client-side "read" tracking via localStorage.
 */
import { useEffect, useMemo, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { useUserScope } from './useUserScope';
import { useAuth } from '@/contexts/AuthContext';

export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface UserAlert {
  id: string;
  severity: AlertSeverity;
  metric: string;
  message: string;
  siteId: string | null;
  siteName?: string | null;
  deviceId?: string | null;
  triggeredAt: string;
  recommendation?: string | null;
}

const READ_KEY = 'fgb.alerts.readIds';

function loadReadIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(READ_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function saveReadIds(ids: Set<string>) {
  try {
    localStorage.setItem(READ_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

export function useUserAlerts() {
  const { isAdmin } = useAuth();
  const { accessibleSiteIds, clientRole, isLoading: scopeLoading } = useUserScope();
  const [alerts, setAlerts] = useState<UserAlert[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());

  // FGB admins see all sites; scoped users see only their accessible sites.
  // NOTE: accessibleSiteIds only contains direct site memberships. For
  // ADMIN_BRAND / ADMIN_HOLDING users the array is empty even though they
  // can access many sites via brand/holding membership. In that case we
  // skip the client-side .in() filter and rely on RLS (can_access_site)
  // to scope the rows server-side.
  const siteIds = useMemo(() => accessibleSiteIds, [accessibleSiteIds]);
  const seeAll = isAdmin || clientRole === 'ADMIN_FGB';
  const relyOnRls =
    !seeAll && siteIds.length === 0 &&
    (clientRole === 'ADMIN_HOLDING' || clientRole === 'ADMIN_BRAND');

  useEffect(() => {
    if (!isSupabaseConfigured || scopeLoading) return;
    if (!seeAll && !relyOnRls && siteIds.length === 0) {
      setAlerts([]);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    async function fetchAlerts() {
      setIsLoading(true);
      let query = supabase
        .from('site_alerts')
        .select('id, severity, metric, message, site_id, device_id, triggered_at, recommendation, sites(name)')
        .eq('status', 'active')
        .order('triggered_at', { ascending: false })
        .limit(50);

      if (!seeAll && !relyOnRls) query = query.in('site_id', siteIds);

      const { data, error } = await query;
      if (cancelled) return;
      if (error) {
        console.error('[useUserAlerts] fetch error', error);
        setAlerts([]);
      } else if (data) {
        setAlerts(
          data.map((d: any) => ({
            id: d.id,
            severity: d.severity,
            metric: d.metric,
            message: d.message,
            siteId: d.site_id,
            siteName: d.sites?.name ?? null,
            deviceId: d.device_id,
            triggeredAt: d.triggered_at,
            recommendation: d.recommendation,
          })),
        );
      }
      setIsLoading(false);
    }
    fetchAlerts();

    // One refetch per burst, not one per row. The alert engine opens and
    // closes alerts in batches (e.g. a hundred "Offline" alerts resolving when
    // an ingestion comes back): refetching on every single change made each
    // open browser fire dozens of overlapping queries, which piled up on the
    // database until the alert reads timed out for everyone (14/12/2026).
    let pending: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefetch = () => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = null;
        if (!cancelled) fetchAlerts();
      }, 10_000);
    };

    const channel = supabase
      .channel('user_alerts_panel')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'site_alerts' }, scheduleRefetch)
      .subscribe();

    return () => {
      cancelled = true;
      if (pending) clearTimeout(pending);
      supabase.removeChannel(channel);
    };
  }, [siteIds.join(','), seeAll, relyOnRls, scopeLoading]);

  const unreadCount = useMemo(
    () => alerts.filter(a => !readIds.has(a.id)).length,
    [alerts, readIds],
  );

  const markAllRead = useCallback(() => {
    const next = new Set(readIds);
    alerts.forEach(a => next.add(a.id));
    setReadIds(next);
    saveReadIds(next);
  }, [alerts, readIds]);

  const sorted = useMemo(() => {
    const sevRank: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
    return [...alerts].sort((a, b) => {
      const s = sevRank[a.severity] - sevRank[b.severity];
      if (s !== 0) return s;
      return new Date(b.triggeredAt).getTime() - new Date(a.triggeredAt).getTime();
    });
  }, [alerts]);

  return {
    alerts: sorted,
    unreadCount,
    isLoading,
    markAllRead,
    isRead: (id: string) => readIds.has(id),
  };
}