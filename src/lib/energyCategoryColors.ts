/**
 * One colour per energy category, shared by every chart of the Energy page.
 *
 * The reference is the legend of "Energy consumption over time": a category
 * must look the same in the breakdown ring, the live power ring and the
 * period bars. Before this file each chart carried its own hex values and
 * Lighting was amber in one chart and red in the next.
 */
export const ENERGY_CATEGORY_COLORS = {
  General: '#009193',
  HVAC: '#0F766E',
  Lighting: '#F59E0B',
  Plugs: '#3B82F6',
  Other: '#64748B',
  /** Sub-meters with a category outside the four above; shown next to "Other", so it needs its own tone. */
  OtherDevices: '#94A3B8',
} as const;
