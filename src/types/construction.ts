export type BuildingId = 'A' | 'B' | 'C' | 'D';
export type ScopeGroupId = BuildingId | 'GENERAL';

export type TradeKey =
  | 'design'      // Projektowanie (blue bar - 1st)
  | 'civil'       // Prace budowlane (gray bar - 2nd + main building height)
  | 'tech'        // Prace technologiczne (orange bar - 3rd)
  | 'electrical'  // Prace elektryczne (yellow bar - 4th)
  | 'coldStart'   // Rozruch na zimno (cyan bar - 5th)
  | 'hotStart';   // Rozruch na gorąco (red bar - 6th)

export type TaskCategory = TradeKey | 'deliveries' | 'other';

export interface RawScheduleTask {
  readonly guid: string;
  readonly id: number;
  readonly spp: string;
  readonly name: string;
  readonly percentComplete: number;
  readonly critical: boolean;
  readonly start: string; // DD.MM.YYYY
  readonly end: string;   // DD.MM.YYYY
}

export interface NormalizedScheduleTask extends RawScheduleTask {
  readonly startDay: number;
  readonly endDay: number;
  readonly isSummary: boolean;
  readonly building: ScopeGroupId;
  readonly trade: TaskCategory;
}

export interface ReportDataset {
  readonly fileName: string;
  readonly uploadedAt: string;
  readonly encoding: 'UTF-8' | 'Windows-1250';
  readonly delimiter: ';' | ',';
  readonly tasks: readonly NormalizedScheduleTask[];
}

export type DeviationStatus =
  | 'ON_TRACK'
  | 'AHEAD'
  | 'NOT_STARTED'
  | 'DELAYED'
  | 'OVERDUE'
  | 'NEW'
  | 'DELETED';

export interface TaskComparisonRow {
  readonly guid: string;
  readonly id: number;
  readonly spp: string;
  readonly name: string;
  readonly building: ScopeGroupId;
  readonly trade: TaskCategory;
  readonly critical: boolean;
  readonly planStart: string;
  readonly planEnd: string;
  readonly planPercent: number | null;
  readonly actualPercent: number | null;
  readonly deltaPercent: number | null;
  readonly status: DeviationStatus;
  readonly isProblemOrChange: boolean;
}

export type BuildingAlertLevel =
  | 'NONE'
  | 'SCOPE_CHANGE'       // Blue ±
  | 'NON_CRITICAL_DELAY' // Orange !
  | 'CRITICAL_DELAY';    // Red !

export type BuildingSphereStage =
  | 'NONE'
  | 'COLD_START' // Yellow sphere (6.1.x)
  | 'HOT_START'  // Red sphere (6.2)
  | 'HANDOVER';  // Green 2x sphere (2.7 / 7.3)

export interface BuildingMetrics {
  readonly building: BuildingId;
  readonly civil: number;             // 0..100 (5.x.1)
  readonly design: number;            // 0..100 (3.5/3.6/3.7)
  readonly tech: number;              // 0..100 (5.x.2)
  readonly electrical: number;        // 0..100 (5.x.3)
  readonly coldStart: number;         // 0..100 (6.1.x)
  readonly totalConstruction: number; // 0..100 (entire 5.2 / 5.3 / 5.4 / 5.5 branch)
  readonly sphereStage: BuildingSphereStage;
  readonly alertLevel: BuildingAlertLevel;
  readonly issueCount: number;
  readonly scopeChangeCount: number;
}

export interface SiteSimulationState {
  readonly buildings: Record<BuildingId, BuildingMetrics>;
  readonly overallProgressPercent: number; // Average % across all leaf tasks
  readonly hotStartPercent: number; // 6.2 Rozruch na gorąco (0..100)
  readonly hotStartStarted: boolean;
  readonly permitGranted: boolean;    // 3.4 Pozwolenie na Budowę po uprawomocnieniu (17.07.2027)
  readonly handoverComplete: boolean; // 2.7 or 7.3 == 100%
  readonly powerEnergized: boolean;   // GUID 820C09DB-37F5-F111-B41D-84A9383B9209 == 100%
  readonly comparisonRows: readonly TaskComparisonRow[];
  readonly isReportMode: boolean;
}

export interface ProjectedBuildingOverlay {
  readonly building: BuildingId;
  readonly labelX: number;
  readonly labelY: number;
  readonly alertX: number;
  readonly alertY: number;
  readonly visible: boolean;
}
