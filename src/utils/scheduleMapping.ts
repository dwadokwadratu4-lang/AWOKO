import type {
  BuildingId,
  NormalizedScheduleTask,
  RawScheduleTask,
  ScopeGroupId,
  TaskCategory,
  TradeKey,
} from '../types/construction';

export const PODANIE_NAPIECIA_GUID = '820C09DB-37F5-F111-B41D-84A9383B9209';
export const BUILDING_PERMIT_GUID = 'EDAA56E5-31F5-F111-B41D-84A9383B9209';
export const HANDOVER_2_7_GUID = '735C2A3D-2EF5-F111-B41D-84A9383B9209';
export const HANDOVER_7_3_GUID = '21DFCC83-3AF5-F111-B41D-84A9383B9209';

export const BUILDING_CONSTRUCTION_SPP_PREFIX: Record<BuildingId, string> = {
  A: '5.2.',
  B: '5.3.',
  C: '5.4.',
  D: '5.5.',
};

export const TIMELINE_START_ISO = '2026-12-11';
export const PERMIT_DATE_ISO = '2027-07-17';
export const TIMELINE_END_ISO = '2028-11-11';

export const MS_PER_DAY = 86_400_000;

/**
 * Converts DD.MM.YYYY, YYYY-MM-DD, DD/MM/YYYY, or MS Project datetime strings
 * into an integer UTC day index so comparisons are 100% timezone/DST invariant.
 */
export function parseDateToDayIndex(raw: string): number {
  const cleaned = raw.trim().replace(/^["']|["']$/g, '');

  // Match DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY (with optional prefix day-of-week or trailing time)
  const dmy = cleaned.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;

    // If first token is 4 digits, it's YYYY-MM-DD
    if (dmy[1].length === 4) {
      return Math.floor(Date.UTC(first, second - 1, Number(dmy[3])) / MS_PER_DAY);
    }
    return Math.floor(Date.UTC(year, second - 1, first) / MS_PER_DAY);
  }

  const parsed = Date.parse(cleaned);
  if (!Number.isNaN(parsed)) {
    const dt = new Date(parsed);
    return Math.floor(
      Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()) / MS_PER_DAY,
    );
  }

  return Math.floor(Date.UTC(2026, 11, 11) / MS_PER_DAY);
}

export function isoToDayIndex(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

export function dayIndexToIso(dayIndex: number): string {
  const dt = new Date(dayIndex * MS_PER_DAY);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDayIndexPL(dayIndex: number): string {
  const dt = new Date(dayIndex * MS_PER_DAY);
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const y = dt.getUTCFullYear();
  return `${d}.${m}.${y}`;
}

export const TIMELINE_START_DAY = isoToDayIndex(TIMELINE_START_ISO);
export const TIMELINE_END_DAY = isoToDayIndex(TIMELINE_END_ISO);

/**
 * Strictly maps tasks to buildings (A, B, C, D) or GENERAL solely by SPP / WBS code
 * and GUID—ignoring typos in task names (e.g., "bud.A" on SPP 5.3.2).
 */
export function resolveBuildingFromSpp(spp: string, guid?: string): ScopeGroupId {
  const normalizedGuid = guid?.trim().toUpperCase();
  if (normalizedGuid === PODANIE_NAPIECIA_GUID) {
    return 'D';
  }

  const s = spp.trim();

  // Construction phases 5.2 -> A, 5.3 -> B, 5.4 -> C, 5.5 -> D
  if (s === '5.2' || s.startsWith('5.2.')) return 'A';
  if (s === '5.3' || s.startsWith('5.3.')) return 'B';
  if (s === '5.4' || s.startsWith('5.4.')) return 'C';
  if (s === '5.5' || s.startsWith('5.5.')) return 'D';

  // Design 3.5.x, 3.6.x, 3.7.x (1=A, 2=B, 3=C, 4=D)
  if (/^3\.[567]\.1(\.|$)/.test(s)) return 'A';
  if (/^3\.[567]\.2(\.|$)/.test(s)) return 'B';
  if (/^3\.[567]\.3(\.|$)/.test(s)) return 'C';
  if (/^3\.[567]\.4(\.|$)/.test(s)) return 'D';

  // Deliveries 4.1 -> A, 4.2 -> B, 4.3 -> C, 4.4..4.7 -> D
  if (s === '4.1' || s.startsWith('4.1.')) return 'A';
  if (s === '4.2' || s.startsWith('4.2.')) return 'B';
  if (s === '4.3' || s.startsWith('4.3.')) return 'C';
  if (/^4\.[4567](\.|$)/.test(s)) return 'D';

  // Cold commissioning 6.1.1 -> A, 6.1.2 -> B, 6.1.3 -> C, 6.1.4 -> D
  if (s === '6.1.1' || s.startsWith('6.1.1.')) return 'A';
  if (s === '6.1.2' || s.startsWith('6.1.2.')) return 'B';
  if (s === '6.1.3' || s.startsWith('6.1.3.')) return 'C';
  if (s === '6.1.4' || s.startsWith('6.1.4.')) return 'D';

  return 'GENERAL';
}

export function resolveTradeFromSpp(spp: string): TaskCategory {
  const s = spp.trim();

  // Design (3.5.x, 3.6.x, 3.7.x)
  if (/^3\.[567]\.[1-4](\.|$)/.test(s)) return 'design';

  // Deliveries (4, 4.1..4.7)
  if (s === '4' || s.startsWith('4.')) return 'deliveries';

  // Civil works: 5.2.1.*, 5.3.1.*, 5.4.1.*, 5.5.1.*
  if (/^5\.[2-5]\.1(\.|$)/.test(s)) return 'civil';

  // Technology works: 5.2.2.*, 5.3.2.*, 5.4.2.*, 5.5.2.*
  if (/^5\.[2-5]\.2(\.|$)/.test(s)) return 'tech';

  // Electrical works: 5.2.3.*, 5.3.3.*, 5.4.3.*, 5.5.3.*
  if (/^5\.[2-5]\.3(\.|$)/.test(s)) return 'electrical';

  // Cold commissioning: 6.1.1..6.1.4
  if (/^6\.1\.[1-4](\.|$)/.test(s)) return 'coldStart';

  // Hot commissioning: 6.2.*
  if (s === '6.2' || s.startsWith('6.2.')) return 'hotStart';

  return 'other';
}

export function normalizeScheduleTasks(
  rawTasks: readonly RawScheduleTask[],
): NormalizedScheduleTask[] {
  const sppList = rawTasks.map((t) => t.spp.trim());

  return rawTasks.map((task) => {
    const spp = task.spp.trim();
    const isSummary = sppList.some(
      (other) => other !== spp && other.startsWith(`${spp}.`),
    );
    const startDay = parseDateToDayIndex(task.start);
    const endDay = Math.max(startDay, parseDateToDayIndex(task.end));
    const guid = task.guid.trim().toUpperCase();

    return {
      ...task,
      guid,
      spp,
      startDay,
      endDay,
      isSummary,
      building: resolveBuildingFromSpp(spp, guid),
      trade: resolveTradeFromSpp(spp),
    };
  });
}

/**
 * Computes planned % complete on a given day index from baseline start/end dates.
 */
export function calcPlannedPercent(
  startDay: number,
  endDay: number,
  targetDay: number,
): number {
  if (targetDay < startDay) return 0;
  if (targetDay >= endDay) return 100;
  const span = endDay - startDay;
  if (span <= 0) {
    return targetDay >= endDay ? 100 : 0;
  }
  const pct = ((targetDay - startDay) / span) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export const BUILDING_ORDER: readonly BuildingId[] = ['A', 'B', 'C', 'D'];

export const BUILDING_TITLES: Record<ScopeGroupId, string> = {
  A: 'Budynek A',
  B: 'Budynek B',
  C: 'Budynek C',
  D: 'Budynek elektryczny D',
  GENERAL: 'Zadania wspólne / Rozruch 6.2',
};

export const TRADE_BAR_ORDER: readonly TradeKey[] = [
  'design',
  'civil',
  'tech',
  'electrical',
  'coldStart',
  'hotStart',
];

export const TRADE_LABELS: Record<TradeKey, string> = {
  design: 'Projektowanie',
  civil: 'Prace budowlane',
  tech: 'Prace technologiczne',
  electrical: 'Prace elektryczne',
  coldStart: 'Rozruch na zimno',
  hotStart: 'Rozruch na gorąco',
};

export const TRADE_COLORS: Record<TradeKey, string> = {
  design: '#3B82F6',
  civil: '#64748B',
  tech: '#F97316',
  electrical: '#EAB308',
  coldStart: '#06B6D4',
  hotStart: '#EF4444',
};
