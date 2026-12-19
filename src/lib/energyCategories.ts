/**
 * One rule for the energy categories of a site, shared by every chart.
 *
 * A site always has a general meter (one or more: they are summed) and may
 * have sub-meters for some categories. Whatever the general meter measures
 * beyond the sub-metered categories is "Other":
 *
 *   Other = General − HVAC − Lighting − Plugs   (never below zero)
 *
 * so a site that meters General + Lighting shows Lighting and Other, one that
 * meters General + HVAC + Lighting shows HVAC, Lighting and Other, and so on.
 * Sub-meters with a category we do not draw on its own (a combined
 * "hvac & plugs", a missing category) are inside the general total, so they
 * stay inside "Other". "*_component" devices are parts of another meter and
 * never count.
 */
export type EnergyBucket = 'general' | 'hvac' | 'lighting' | 'plugs' | 'component' | 'unknown';

export function energyBucket(category?: string | null, label?: string | null): EnergyBucket {
  const c = (category ?? '').trim().toLowerCase();
  if (c.includes('component') || (label ?? '').toLowerCase().includes('component')) return 'component';
  if (c === 'general') return 'general';
  if (c === 'hvac') return 'hvac';
  if (c === 'lighting') return 'lighting';
  if (c === 'plugs' || c === 'plug') return 'plugs';
  return 'unknown';
}

/** What the general meter measures beyond the sub-metered categories. */
export function otherRemainder(general: number, hvac = 0, lighting = 0, plugs = 0): number {
  return Math.max(0, general - hvac - lighting - plugs);
}
