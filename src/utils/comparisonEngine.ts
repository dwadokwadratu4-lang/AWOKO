import { NORMALIZED_BASELINE_TASKS } from '../data/baselineData';
import type {
  BuildingAlertLevel,
  BuildingId,
  BuildingMetrics,
  BuildingSphereStage,
  NormalizedScheduleTask,
  ReportDataset,
  SiteSimulationState,
  TaskComparisonRow,
  TradeKey,
} from '../types/construction';
import {
  BUILDING_CONSTRUCTION_SPP_PREFIX,
  BUILDING_ORDER,
  BUILDING_PERMIT_GUID,
  HANDOVER_2_7_GUID,
  HANDOVER_7_3_GUID,
  PERMIT_DATE_ISO,
  PODANIE_NAPIECIA_GUID,
  calcPlannedPercent,
  isoToDayIndex,
} from './scheduleMapping';

function weightedAverage(
  items: readonly { percent: number; weight: number }[],
): number {
  if (items.length === 0) return 0;
  let totalWeight = 0;
  let weightedSum = 0;
  for (const item of items) {
    const w = Math.max(1, item.weight);
    weightedSum += item.percent * w;
    totalWeight += w;
  }
  if (totalWeight <= 0) return 0;
  return Math.max(0, Math.min(100, weightedSum / totalWeight));
}

function getTaskWeight(task: NormalizedScheduleTask): number {
  return Math.max(1, task.endDay - task.startDay);
}

function computeAveragePercent(
  entries: readonly { percent: number }[],
): number {
  if (entries.length === 0) return 0;
  let sum = 0;
  for (const e of entries) {
    sum += e.percent;
  }
  return Math.max(0, Math.min(100, sum / entries.length));
}

function resolveSphereStage(
  coldStartPercent: number,
  hotStartStarted: boolean,
  handoverComplete: boolean,
): BuildingSphereStage {
  if (handoverComplete) return 'HANDOVER';
  if (hotStartStarted) return 'HOT_START';
  if (coldStartPercent > 0) return 'COLD_START';
  return 'NONE';
}

function buildMetricsForBuilding(
  building: BuildingId,
  tasksWithPct: readonly { task: NormalizedScheduleTask; percent: number }[],
  hotStartStarted: boolean,
  handoverComplete: boolean,
  alertLevel: BuildingAlertLevel,
  issueCount: number,
  scopeChangeCount: number,
): BuildingMetrics {
  const byTrade = (trade: TradeKey) =>
    weightedAverage(
      tasksWithPct
        .filter((entry) => entry.task.building === building && entry.task.trade === trade)
        .map((entry) => ({
          percent: entry.percent,
          weight: getTaskWeight(entry.task),
        })),
    );

  // Total completion across the entire site construction branch for this building:
  // SPP 5.2.* (A), 5.3.* (B), 5.4.* (C), 5.5.* (D)
  const sppPrefix = BUILDING_CONSTRUCTION_SPP_PREFIX[building];
  const totalConstruction = weightedAverage(
    tasksWithPct
      .filter((entry) => entry.task.spp.startsWith(sppPrefix))
      .map((entry) => ({
        percent: entry.percent,
        weight: getTaskWeight(entry.task),
      })),
  );

  const coldStart = byTrade('coldStart');

  return {
    building,
    civil: byTrade('civil'),
    design: byTrade('design'),
    tech: byTrade('tech'),
    electrical: byTrade('electrical'),
    coldStart,
    totalConstruction,
    sphereStage: resolveSphereStage(coldStart, hotStartStarted, handoverComplete),
    alertLevel,
    issueCount,
    scopeChangeCount,
  };
}

function checkHandoverComplete(
  entries: readonly { task: NormalizedScheduleTask; percent: number }[],
): boolean {
  const t27 = entries.find(
    (e) => e.task.guid === HANDOVER_2_7_GUID || e.task.spp === '2.7',
  );
  const t73 = entries.find(
    (e) => e.task.guid === HANDOVER_7_3_GUID || e.task.spp === '7.3',
  );
  return (t27?.percent ?? 0) >= 100 || (t73?.percent ?? 0) >= 100;
}

const PERMIT_DAY = isoToDayIndex(PERMIT_DATE_ISO);

function checkPermitGranted(
  entries: readonly { task: NormalizedScheduleTask; percent: number }[],
  targetDay: number,
  isReport: boolean,
): boolean {
  if (isReport) {
    const permitTask = entries.find(
      (e) => e.task.guid === BUILDING_PERMIT_GUID || e.task.spp === '3.4',
    );
    if (permitTask) {
      return permitTask.percent >= 100;
    }
  }
  // Baseline timeline: signal readiness once timeline crosses 17.07.2027
  return targetDay > PERMIT_DAY;
}

export function computeBaselineSimulationState(
  simulationDay: number,
): SiteSimulationState {
  const leafTasks = NORMALIZED_BASELINE_TASKS.filter((t) => !t.isSummary);
  const entries = leafTasks.map((task) => ({
    task,
    percent: calcPlannedPercent(task.startDay, task.endDay, simulationDay),
  }));

  const hotStartEntries = entries.filter((e) => e.task.trade === 'hotStart');
  const hotStartPercent = weightedAverage(
    hotStartEntries.map((e) => ({
      percent: e.percent,
      weight: getTaskWeight(e.task),
    })),
  );
  const hotStartStarted = hotStartPercent > 0;
  const handoverComplete = checkHandoverComplete(entries);

  const buildings = {} as Record<BuildingId, BuildingMetrics>;
  for (const b of BUILDING_ORDER) {
    buildings[b] = buildMetricsForBuilding(
      b,
      entries,
      hotStartStarted,
      handoverComplete,
      'NONE',
      0,
      0,
    );
  }

  const powerEntry = entries.find((e) => e.task.guid === PODANIE_NAPIECIA_GUID);
  const powerEnergized = (powerEntry?.percent ?? 0) >= 100;
  const permitGranted = checkPermitGranted(entries, simulationDay, false);
  const overallProgressPercent = computeAveragePercent(entries);

  const comparisonRows: TaskComparisonRow[] = entries.map(({ task, percent }) => ({
    guid: task.guid,
    id: task.id,
    spp: task.spp,
    name: task.name,
    building: task.building,
    trade: task.trade,
    critical: task.critical,
    planStart: task.start,
    planEnd: task.end,
    planPercent: percent,
    actualPercent: percent,
    deltaPercent: 0,
    status: 'ON_TRACK',
    isProblemOrChange: false,
  }));

  return {
    buildings,
    overallProgressPercent,
    hotStartPercent,
    hotStartStarted,
    permitGranted,
    handoverComplete,
    powerEnergized,
    comparisonRows,
    isReportMode: false,
  };
}

export function computeReportComparisonState(
  report: ReportDataset,
  reportDateIso: string,
): SiteSimulationState {
  const reportDay = isoToDayIndex(reportDateIso);
  const baselineLeaves = NORMALIZED_BASELINE_TASKS.filter((t) => !t.isSummary);
  const reportLeaves = report.tasks.filter((t) => !t.isSummary);

  const reportByGuid = new Map<string, NormalizedScheduleTask>();
  for (const rep of reportLeaves) {
    reportByGuid.set(rep.guid, rep);
  }

  const baselineGuids = new Set(baselineLeaves.map((b) => b.guid));
  const comparisonRows: TaskComparisonRow[] = [];

  for (const base of baselineLeaves) {
    const planPercent = calcPlannedPercent(base.startDay, base.endDay, reportDay);
    const rep = reportByGuid.get(base.guid);

    if (!rep) {
      comparisonRows.push({
        guid: base.guid,
        id: base.id,
        spp: base.spp,
        name: base.name,
        building: base.building,
        trade: base.trade,
        critical: base.critical,
        planStart: base.start,
        planEnd: base.end,
        planPercent,
        actualPercent: null,
        deltaPercent: null,
        status: 'DELETED',
        isProblemOrChange: true,
      });
      continue;
    }

    const actualPercent = rep.percentComplete;
    const deltaPercent = Math.round((actualPercent - planPercent) * 100) / 100;

    let status: TaskComparisonRow['status'] = 'ON_TRACK';
    if (reportDay > base.endDay && actualPercent < 100) {
      status = 'OVERDUE';
    } else if (planPercent > 0 && actualPercent === 0) {
      status = 'NOT_STARTED';
    } else if (actualPercent > 0 && actualPercent < planPercent) {
      status = 'DELAYED';
    } else if (actualPercent > planPercent) {
      status = 'AHEAD';
    }

    const isProblem =
      status === 'OVERDUE' || status === 'NOT_STARTED' || status === 'DELAYED';

    comparisonRows.push({
      guid: base.guid,
      id: rep.id,
      spp: rep.spp || base.spp,
      name: rep.name || base.name,
      building: base.building,
      trade: base.trade,
      critical: rep.critical,
      planStart: base.start,
      planEnd: base.end,
      planPercent,
      actualPercent,
      deltaPercent,
      status,
      isProblemOrChange: isProblem,
    });
  }

  // New tasks present in report CSV but absent in BASELINE_DATA
  for (const rep of reportLeaves) {
    if (!baselineGuids.has(rep.guid)) {
      comparisonRows.push({
        guid: rep.guid,
        id: rep.id,
        spp: rep.spp,
        name: rep.name,
        building: rep.building,
        trade: rep.trade,
        critical: rep.critical,
        planStart: rep.start,
        planEnd: rep.end,
        planPercent: null,
        actualPercent: rep.percentComplete,
        deltaPercent: null,
        status: 'NEW',
        isProblemOrChange: true,
      });
    }
  }

  comparisonRows.sort((a, b) => a.id - b.id);

  // Use actual report leaf percentages for the 3D scene visualization
  const actualEntries = reportLeaves.map((task) => ({
    task,
    percent: task.percentComplete,
  }));

  const hotStartEntries = actualEntries.filter((e) => e.task.trade === 'hotStart');
  const hotStartPercent = weightedAverage(
    hotStartEntries.map((e) => ({
      percent: e.percent,
      weight: getTaskWeight(e.task),
    })),
  );
  const hotStartStarted = hotStartPercent > 0;
  const handoverComplete = checkHandoverComplete(actualEntries);

  const buildings = {} as Record<BuildingId, BuildingMetrics>;

  for (const b of BUILDING_ORDER) {
    const bRows = comparisonRows.filter((r) => r.building === b);
    const delayedRows = bRows.filter(
      (r) =>
        r.status === 'OVERDUE' ||
        r.status === 'NOT_STARTED' ||
        r.status === 'DELAYED',
    );
    const scopeRows = bRows.filter(
      (r) => r.status === 'NEW' || r.status === 'DELETED',
    );

    let alertLevel: BuildingAlertLevel = 'NONE';
    if (delayedRows.some((r) => r.critical)) {
      alertLevel = 'CRITICAL_DELAY';
    } else if (delayedRows.length > 0) {
      alertLevel = 'NON_CRITICAL_DELAY';
    } else if (scopeRows.length > 0) {
      alertLevel = 'SCOPE_CHANGE';
    }

    buildings[b] = buildMetricsForBuilding(
      b,
      actualEntries,
      hotStartStarted,
      handoverComplete,
      alertLevel,
      delayedRows.length,
      scopeRows.length,
    );
  }

  const powerTask = reportLeaves.find((t) => t.guid === PODANIE_NAPIECIA_GUID);
  const powerEnergized = (powerTask?.percentComplete ?? 0) >= 100;
  const permitGranted = checkPermitGranted(actualEntries, reportDay, true);
  const overallProgressPercent = computeAveragePercent(actualEntries);

  return {
    buildings,
    overallProgressPercent,
    hotStartPercent,
    hotStartStarted,
    permitGranted,
    handoverComplete,
    powerEnergized,
    comparisonRows,
    isReportMode: true,
  };
}
