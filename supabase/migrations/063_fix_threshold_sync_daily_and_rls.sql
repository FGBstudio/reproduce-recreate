-- Migration: Fix Threshold Sync Drift (LB1), Daily Evaluator Site Provenance (LB2), and Prod RLS/Realtime (D1-D3)
-- Version: 063
-- Description: Updates sync_site_settings_to_rules() to update in-place & preserve 15m sustained windows/bounds,
--              hardens evaluate_daily_alerts() to use devices.site_id + NaN/bounds/override guards,
--              locks down alert_audit_log & site_alerts UPDATE RLS, ensures REPLICA IDENTITY FULL + realtime publication,
--              and syncs sensor_health.site_id on conflict.

-- 1. Clean up any duplicate 0-minute site rules created by legacy 045 sync where a 15-minute hardened rule exists
DELETE FROM public.alert_rules dup0
WHERE dup0.site_id IS NOT NULL
  AND dup0.duration_minutes = 0
  AND dup0.metric IN ('iaq.co2', 'iaq.voc', 'iaq.pm25', 'iaq.pm10', 'iaq.o3', 'env.temperature', 'env.humidity')
  AND EXISTS (
      SELECT 1 FROM public.alert_rules r15
      WHERE r15.site_id = dup0.site_id
        AND r15.metric = dup0.metric
        AND r15.severity = dup0.severity
        AND r15.condition = dup0.condition
        AND r15.duration_minutes = 15
  );

-- 2. Rewrite sync_site_settings_to_rules() (LB1): UPDATE in-place across any duration, INSERT hardened defaults if missing
CREATE OR REPLACE FUNCTION public.sync_site_settings_to_rules(p_site_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- [IAQ: CO2] (15m sustained, 250-5000 ppm)
    UPDATE public.alert_rules ar
    SET threshold = st.air_co2_warning_ppm
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_co2_warning_ppm IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'iaq.co2' AND ar.severity = 'warning' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, min_valid_value, max_valid_value, message_template)
    SELECT st.site_id, 'iaq.co2', 'warning', '>', st.air_co2_warning_ppm, 15, 250, 5000, 'CO₂ is elevated'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_co2_warning_ppm IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'iaq.co2' AND ar.severity = 'warning' AND ar.condition = '>'
      );

    UPDATE public.alert_rules ar
    SET threshold = st.air_co2_critical_ppm
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_co2_critical_ppm IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'iaq.co2' AND ar.severity = 'critical' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, min_valid_value, max_valid_value, message_template)
    SELECT st.site_id, 'iaq.co2', 'critical', '>', st.air_co2_critical_ppm, 15, 250, 5000, 'CO₂ is CRITICAL'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_co2_critical_ppm IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'iaq.co2' AND ar.severity = 'critical' AND ar.condition = '>'
      );

    -- [IAQ: TVOC] (15m sustained, 0-20000 ppb)
    UPDATE public.alert_rules ar
    SET threshold = st.air_voc_warning_ppb
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_voc_warning_ppb IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'iaq.voc' AND ar.severity = 'warning' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, min_valid_value, max_valid_value, message_template)
    SELECT st.site_id, 'iaq.voc', 'warning', '>', st.air_voc_warning_ppb, 15, 0, 20000, 'VOC is elevated'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_voc_warning_ppb IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'iaq.voc' AND ar.severity = 'warning' AND ar.condition = '>'
      );

    -- [IAQ: PM2.5] (15m sustained, 0-1000 µg/m³)
    UPDATE public.alert_rules ar
    SET threshold = st.air_pm25_warning_ugm3
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_pm25_warning_ugm3 IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'iaq.pm25' AND ar.severity = 'warning' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, min_valid_value, max_valid_value, message_template)
    SELECT st.site_id, 'iaq.pm25', 'warning', '>', st.air_pm25_warning_ugm3, 15, 0, 1000, 'PM2.5 is high'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_pm25_warning_ugm3 IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'iaq.pm25' AND ar.severity = 'warning' AND ar.condition = '>'
      );

    -- [IAQ: PM10] (15m sustained, 0-1000 µg/m³)
    UPDATE public.alert_rules ar
    SET threshold = st.air_pm10_warning_ugm3
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_pm10_warning_ugm3 IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'iaq.pm10' AND ar.severity = 'warning' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, min_valid_value, max_valid_value, message_template)
    SELECT st.site_id, 'iaq.pm10', 'warning', '>', st.air_pm10_warning_ugm3, 15, 0, 1000, 'PM10 is high'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_pm10_warning_ugm3 IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'iaq.pm10' AND ar.severity = 'warning' AND ar.condition = '>'
      );

    -- [ENV: Temp] (15m sustained, -10 to 60°C)
    UPDATE public.alert_rules ar
    SET threshold = st.air_temp_max_c
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_temp_max_c IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'env.temperature' AND ar.severity = 'warning' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, min_valid_value, max_valid_value, message_template)
    SELECT st.site_id, 'env.temperature', 'warning', '>', st.air_temp_max_c, 15, -10, 60, 'Temperature is high'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.air_temp_max_c IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'env.temperature' AND ar.severity = 'warning' AND ar.condition = '>'
      );

    -- [ENERGY: Peak Power] (0m instant, 0-10000 kW)
    UPDATE public.alert_rules ar
    SET threshold = st.energy_power_limit_kw
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.energy_power_limit_kw IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'energy.power_kw' AND ar.severity = 'critical' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, min_valid_value, max_valid_value, message_template)
    SELECT st.site_id, 'energy.power_kw', 'critical', '>', st.energy_power_limit_kw, 0, 0, 10000, 'Power limit exceeded'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.energy_power_limit_kw IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'energy.power_kw' AND ar.severity = 'critical' AND ar.condition = '>'
      );

    -- [ENERGY: EUI Benchmark] (0m site KPI)
    UPDATE public.alert_rules ar
    SET threshold = st.energy_target_eui_kwh_m2
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.energy_target_eui_kwh_m2 IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'energy.eui' AND ar.severity = 'warning' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, message_template)
    SELECT st.site_id, 'energy.eui', 'warning', '>', st.energy_target_eui_kwh_m2, 0, 'Site EUI exceeds benchmark'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.energy_target_eui_kwh_m2 IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'energy.eui' AND ar.severity = 'warning' AND ar.condition = '>'
      );

    -- [HEALTH: Connectivity] (0m system rules)
    UPDATE public.alert_rules ar
    SET threshold = st.connectivity_offline_threshold_min
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.connectivity_offline_threshold_min IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'system.connectivity' AND ar.severity = 'critical' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, message_template)
    SELECT st.site_id, 'system.connectivity', 'critical', '>', st.connectivity_offline_threshold_min, 0, 'Air Sensor is OFFLINE'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.connectivity_offline_threshold_min IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'system.connectivity' AND ar.severity = 'critical' AND ar.condition = '>'
      );

    UPDATE public.alert_rules ar
    SET threshold = st.connectivity_offline_threshold_energy_min
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.connectivity_offline_threshold_energy_min IS NOT NULL
      AND ar.site_id = st.site_id AND ar.metric = 'system.connectivity_energy' AND ar.severity = 'critical' AND ar.condition = '>';

    INSERT INTO public.alert_rules (site_id, metric, severity, condition, threshold, duration_minutes, message_template)
    SELECT st.site_id, 'system.connectivity_energy', 'critical', '>', st.connectivity_offline_threshold_energy_min, 0, 'Energy Meter is OFFLINE'
    FROM public.site_thresholds st
    WHERE st.site_id = p_site_id AND st.connectivity_offline_threshold_energy_min IS NOT NULL
      AND NOT EXISTS (
          SELECT 1 FROM public.alert_rules ar
          WHERE ar.site_id = st.site_id AND ar.metric = 'system.connectivity_energy' AND ar.severity = 'critical' AND ar.condition = '>'
      );
END;
$$;

-- 3. Harden evaluate_daily_alerts() (LB2): use devices.site_id, exclude system.%, NaN/Inf/bounds, site-override, advisory lock 105
CREATE OR REPLACE FUNCTION public.evaluate_daily_alerts()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT pg_try_advisory_lock(105) THEN
        RAISE WARNING 'evaluate_daily_alerts is already running. Skipping this cycle.';
        RETURN;
    END IF;

    BEGIN
        INSERT INTO public.site_alerts (
            site_id, device_id, rule_id, metric, severity, status,
            message, value_at_trigger, current_value, threshold_value,
            triggered_at, alert_key, incident_group_key
        )
        SELECT
            d.site_id,
            l.device_id,
            ar.id,
            l.metric,
            ar.severity,
            'active',
            COALESCE(ar.message_template, 'Daily budget exceeded for ' || l.metric),
            l.value_sum,
            l.value_sum,
            ar.threshold,
            now(),
            concat(d.site_id, ':', l.device_id, ':', ar.id),
            concat(d.site_id, ':', split_part(l.metric, '.', 1))
        FROM (
            SELECT device_id, metric, value_sum FROM public.telemetry_daily WHERE ts_day = CURRENT_DATE - 1
            UNION ALL
            SELECT device_id, metric, value_sum FROM public.energy_daily WHERE ts_day = CURRENT_DATE - 1
        ) l
        JOIN public.devices d ON d.id = l.device_id
        JOIN public.alert_rules ar
            ON l.metric = ar.metric
            AND (ar.site_id IS NULL OR ar.site_id = d.site_id)
        LEFT JOIN public.sensor_health sh ON l.device_id = sh.sensor_id
        WHERE d.site_id IS NOT NULL
          AND ar.is_active = true
          AND ar.duration_minutes = 1440
          AND ar.metric NOT LIKE 'system.%'
          AND (
              ar.site_id IS NOT NULL
              OR NOT EXISTS (
                  SELECT 1 FROM public.alert_rules sr
                  WHERE sr.site_id = d.site_id
                    AND sr.metric = ar.metric
                    AND sr.severity = ar.severity
                    AND sr.condition = ar.condition
                    AND sr.duration_minutes = 1440
                    AND sr.is_active = true
              )
          )
          AND l.value_sum IS NOT NULL
          AND l.value_sum::float8 NOT IN ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8)
          AND (ar.min_valid_value IS NULL OR l.value_sum >= ar.min_valid_value)
          AND (ar.max_valid_value IS NULL OR l.value_sum <= ar.max_valid_value)
          AND (sh.trust_score IS NULL OR sh.trust_score >= 80)
          AND (
              (ar.condition = '>' AND l.value_sum > ar.threshold) OR
              (ar.condition = '>=' AND l.value_sum >= ar.threshold) OR
              (ar.condition = '<' AND l.value_sum < ar.threshold) OR
              (ar.condition = '<=' AND l.value_sum <= ar.threshold)
          )
        ON CONFLICT (alert_key) WHERE status IN ('active', 'acknowledged')
        DO UPDATE SET
            current_value = EXCLUDED.current_value,
            message = EXCLUDED.message;
    EXCEPTION WHEN OTHERS THEN
        PERFORM pg_advisory_unlock(105);
        RAISE;
    END;

    PERFORM pg_advisory_unlock(105);
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_daily_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_daily_alerts() TO service_role;

-- 4. Sync sensor_health.site_id on ON CONFLICT (sensor_id) DO UPDATE (Claude post-v1.0 fix b)
CREATE OR REPLACE FUNCTION public.evaluate_sensor_health()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_hour TIMESTAMPTZ := date_trunc('hour', now() - INTERVAL '1 hour');
    v_device RECORD;
    v_sample_count INTEGER;
    v_is_flatline BOOLEAN;
    v_new_offline BOOLEAN;
    v_new_flapping INTEGER;
    v_packet_loss FLOAT;
    v_actual_last_seen TIMESTAMPTZ;
    v_flatline_metadata JSONB;
    v_prev_flatline_start TIMESTAMPTZ;
    v_flatline_duration_hours FLOAT;
    v_dynamic_score INTEGER;
BEGIN
    IF NOT pg_try_advisory_lock(101) THEN
        RAISE WARNING 'evaluate_sensor_health is already running. Skipping this cycle.';
        RETURN;
    END IF;

    BEGIN
        FOR v_device IN
            SELECT id, site_id, device_type
            FROM public.devices
            WHERE NOT COALESCE((metadata->>'virtual')::boolean, false)
        LOOP
            SELECT COALESCE(MAX(sample_count), 0) INTO v_sample_count
            FROM (
                SELECT sample_count FROM public.telemetry_hourly WHERE device_id = v_device.id AND ts_hour = v_hour
                UNION ALL
                SELECT sample_count FROM public.energy_hourly WHERE device_id = v_device.id AND ts_hour = v_hour
            ) s;

            v_is_flatline := false;
            v_flatline_metadata := NULL;

            SELECT jsonb_build_object('metric', metric, 'value', value_max, 'samples', sample_count)
            INTO v_flatline_metadata
            FROM (
                SELECT metric, value_max, sample_count FROM public.telemetry_hourly
                WHERE device_id = v_device.id AND ts_hour = v_hour
                  AND value_min = value_max AND sample_count > 2 AND value_max > 0
                  AND metric NOT IN ('iaq.o3', 'iaq.co', 'status', 'battery', 'voltage', 'rssi', 'signal_strength')
                UNION ALL
                SELECT metric, value_max, sample_count FROM public.energy_hourly
                WHERE device_id = v_device.id AND ts_hour = v_hour
                  AND value_min = value_max AND sample_count > 2 AND value_max > 0
                  AND metric NOT IN ('status', 'battery', 'voltage', 'rssi', 'signal_strength')
            ) f
            LIMIT 1;

            IF v_flatline_metadata IS NOT NULL THEN
                v_is_flatline := true;
            END IF;

            SELECT flatline_started_at INTO v_prev_flatline_start
            FROM public.sensor_health WHERE sensor_id = v_device.id;

            IF v_is_flatline THEN
                IF v_prev_flatline_start IS NULL THEN
                    v_prev_flatline_start := now();
                END IF;
            ELSE
                v_prev_flatline_start := NULL;
            END IF;

            SELECT GREATEST(
                (SELECT MAX(ts) FROM public.telemetry_latest WHERE device_id = v_device.id),
                (SELECT MAX(ts) FROM public.energy_latest WHERE device_id = v_device.id)
            ) INTO v_actual_last_seen;

            v_new_offline := CASE
                WHEN v_actual_last_seen IS NULL THEN true
                WHEN v_device.device_type = 'air_quality' THEN v_actual_last_seen < now() - INTERVAL '30 minutes'
                WHEN v_device.device_type = 'energy_monitor' THEN v_actual_last_seen < now() - INTERVAL '4 hours'
                ELSE v_actual_last_seen < now() - INTERVAL '2 hours'
            END;

            v_new_flapping := CASE WHEN NOT v_new_offline AND v_sample_count BETWEEN 1 AND 2 THEN 1 ELSE 0 END;

            IF v_new_offline THEN
                v_packet_loss := 100.0;
            ELSE
                v_packet_loss := GREATEST(0.0, LEAST(100.0, (1.0 - (v_sample_count::float / 4.0)) * 100.0));
            END IF;

            IF v_new_offline THEN
                v_dynamic_score := 0;
            ELSIF v_is_flatline THEN
                v_flatline_duration_hours := EXTRACT(EPOCH FROM (now() - v_prev_flatline_start)) / 3600.0;
                v_dynamic_score := GREATEST(20, ROUND(70 - (v_flatline_duration_hours * 20)))::integer;
            ELSIF v_packet_loss > 0 THEN
                v_dynamic_score := GREATEST(0, (100 - v_packet_loss)::integer);
            ELSE
                v_dynamic_score := 100;
            END IF;

            INSERT INTO public.sensor_health (
                sensor_id, site_id, last_seen, is_offline, is_flatlining, is_degraded,
                health_message, flapping_count_24h, packet_loss_pct, trust_score,
                flatline_started_at, last_evaluated_at, metadata
            )
            VALUES (
                v_device.id, v_device.site_id, v_actual_last_seen, v_new_offline, v_is_flatline, (v_packet_loss > 0),
                CASE WHEN v_new_offline THEN 'Offline' WHEN v_is_flatline THEN 'Flatlining' ELSE 'Healthy' END,
                v_new_flapping, v_packet_loss, v_dynamic_score,
                v_prev_flatline_start, now(), COALESCE(v_flatline_metadata, '{}'::JSONB)
            )
            ON CONFLICT (sensor_id) DO UPDATE SET
                site_id = EXCLUDED.site_id,
                last_seen = COALESCE(EXCLUDED.last_seen, sensor_health.last_seen),
                is_offline = EXCLUDED.is_offline,
                is_flatlining = EXCLUDED.is_flatlining,
                is_degraded = EXCLUDED.is_degraded,
                health_message = EXCLUDED.health_message,
                flapping_count_24h = CASE
                    WHEN sensor_health.last_evaluated_at IS NULL
                      OR date_trunc('hour', sensor_health.last_evaluated_at) IS DISTINCT FROM date_trunc('hour', now())
                    THEN sensor_health.flapping_count_24h + EXCLUDED.flapping_count_24h
                    ELSE sensor_health.flapping_count_24h
                END,
                packet_loss_pct = EXCLUDED.packet_loss_pct,
                metadata = EXCLUDED.metadata,
                flatline_started_at = EXCLUDED.flatline_started_at,
                last_evaluated_at = now(),
                trust_score = EXCLUDED.trust_score;
        END LOOP;
    EXCEPTION WHEN OTHERS THEN
        PERFORM pg_advisory_unlock(101);
        RAISE;
    END;

    PERFORM pg_advisory_unlock(101);
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_sensor_health() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_sensor_health() TO service_role;

-- 5. Lock down alert_audit_log RLS (D1)
ALTER TABLE public.alert_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.alert_audit_log FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.alert_audit_log FROM authenticated;
GRANT SELECT ON public.alert_audit_log TO authenticated;

DROP POLICY IF EXISTS "Users can view audit logs for accessible sites" ON public.alert_audit_log;
CREATE POLICY "Users can view audit logs for accessible sites"
    ON public.alert_audit_log FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.site_alerts sa
            WHERE sa.id = alert_audit_log.site_alert_id
              AND (public.can_access_site(auth.uid(), sa.site_id) OR public.is_admin(auth.uid()))
        )
    );

-- 6. Revoke direct UPDATE/INSERT/DELETE on site_alerts from anon/authenticated (D2: force acknowledge_site_alert RPC)
REVOKE INSERT, UPDATE, DELETE ON public.site_alerts FROM anon, authenticated;

DO $$
DECLARE
    v_pol RECORD;
BEGIN
    FOR v_pol IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'site_alerts'
          AND cmd IN ('UPDATE', 'INSERT', 'DELETE', 'ALL')
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.site_alerts', v_pol.policyname);
    END LOOP;
END $$;

-- 7. Ensure site_alerts is in supabase_realtime with REPLICA IDENTITY FULL (D3)
ALTER TABLE public.site_alerts REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
           SELECT 1 FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'site_alerts'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.site_alerts;
    END IF;
END $$;
