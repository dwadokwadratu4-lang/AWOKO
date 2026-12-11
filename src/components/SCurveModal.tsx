import React, { useEffect, useMemo } from 'react';
import { Flame, TrendingUp, X } from 'lucide-react';
import { NORMALIZED_BASELINE_TASKS } from '../data/baselineData';
import type { ReportDataset } from '../types/construction';
import {
  TIMELINE_END_DAY,
  TIMELINE_START_DAY,
  calcPlannedPercent,
  formatDayIndexPL,
  isoToDayIndex,
} from '../utils/scheduleMapping';

interface SCurveModalProps {
  isOpen: boolean;
  simulationDay: number;
  reportData: ReportDataset | null;
  reportDateIso: string;
  onClose: () => void;
}

interface CurvePoint {
  day: number;
  pct: number;
}

const CHART_W = 720;
const CHART_H = 330;
const PAD_L = 48;
const PAD_R = 24;
const PAD_T = 28;
const PAD_B = 44;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

const QUARTER_TICKS: readonly { iso: string; label: string }[] = [
  { iso: '2027-01-01', label: 'Sty 27' },
  { iso: '2027-04-01', label: 'Kwi 27' },
  { iso: '2027-07-01', label: 'Lip 27' },
  { iso: '2027-10-01', label: 'Paź 27' },
  { iso: '2028-01-01', label: 'Sty 28' },
  { iso: '2028-04-01', label: 'Kwi 28' },
  { iso: '2028-07-01', label: 'Lip 28' },
  { iso: '2028-10-01', label: 'Paź 28' },
];

function computeDurationWeightedBaselineAtDay(day: number): number {
  const leaves = NORMALIZED_BASELINE_TASKS.filter((t) => !t.isSummary);
  let weightedSum = 0;
  let totalWeight = 0;
  for (const t of leaves) {
    const w = Math.max(1, t.endDay - t.startDay);
    weightedSum += calcPlannedPercent(t.startDay, t.endDay, day) * w;
    totalWeight += w;
  }
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

function computeDurationWeightedReportActual(report: ReportDataset): number {
  const leaves = report.tasks.filter((t) => !t.isSummary);
  let weightedSum = 0;
  let totalWeight = 0;
  for (const t of leaves) {
    const w = Math.max(1, t.endDay - t.startDay);
    weightedSum += t.percentComplete * w;
    totalWeight += w;
  }
  return totalWeight > 0 ? weightedSum / totalWeight : 0;
}

function dayToX(day: number): number {
  const clamped = Math.max(TIMELINE_START_DAY, Math.min(TIMELINE_END_DAY, day));
  const ratio =
    (clamped - TIMELINE_START_DAY) /
    Math.max(1, TIMELINE_END_DAY - TIMELINE_START_DAY);
  return PAD_L + ratio * PLOT_W;
}

function pctToY(pct: number): number {
  const clamped = Math.max(0, Math.min(100, pct));
  return PAD_T + PLOT_H - (clamped / 100) * PLOT_H;
}

function buildSvgPolylinePath(points: readonly CurvePoint[]): string {
  if (points.length === 0) return '';
  return points
    .map((p, idx) => {
      const x = dayToX(p.day).toFixed(1);
      const y = pctToY(p.pct).toFixed(1);
      return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
    })
    .join(' ');
}

export const SCurveModal: React.FC<SCurveModalProps> = ({
  isOpen,
  simulationDay,
  reportData,
  reportDateIso,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const baselineSeries = useMemo<CurvePoint[]>(() => {
    const pts: CurvePoint[] = [];
    for (let d = TIMELINE_START_DAY; d < TIMELINE_END_DAY; d += 7) {
      pts.push({ day: d, pct: computeDurationWeightedBaselineAtDay(d) });
    }
    pts.push({
      day: TIMELINE_END_DAY,
      pct: computeDurationWeightedBaselineAtDay(TIMELINE_END_DAY),
    });
    return pts;
  }, []);

  const isReportMode = reportData !== null;
  const activeDay = isReportMode
    ? Math.max(
        TIMELINE_START_DAY,
        Math.min(TIMELINE_END_DAY, isoToDayIndex(reportDateIso)),
      )
    : simulationDay;

  const activePlanPct = useMemo(
    () => computeDurationWeightedBaselineAtDay(activeDay),
    [activeDay],
  );

  const activeActualPct = useMemo(() => {
    if (!reportData) return null;
    return computeDurationWeightedReportActual(reportData);
  }, [reportData]);

  const actualSeries = useMemo<CurvePoint[]>(() => {
    if (!reportData || activeActualPct === null) return [];

    if (activeDay <= TIMELINE_START_DAY) {
      return [{ day: TIMELINE_START_DAY, pct: activeActualPct }];
    }

    const planAtEnd = computeDurationWeightedBaselineAtDay(activeDay);
    const pts: CurvePoint[] = [{ day: TIMELINE_START_DAY, pct: 0 }];

    for (let d = TIMELINE_START_DAY + 7; d < activeDay; d += 7) {
      let pct: number;
      if (planAtEnd > 0.2) {
        pct = (computeDurationWeightedBaselineAtDay(d) / planAtEnd) * activeActualPct;
      } else {
        const t =
          (d - TIMELINE_START_DAY) / Math.max(1, activeDay - TIMELINE_START_DAY);
        // Smooth cubic S-shape fallback when baseline hasn't ramped yet
        pct = activeActualPct * (t * t * (3 - 2 * t));
      }
      pts.push({ day: d, pct: Math.max(0, Math.min(100, pct)) });
    }

    pts.push({ day: activeDay, pct: activeActualPct });
    return pts;
  }, [reportData, activeActualPct, activeDay]);

  if (!isOpen) return null;

  const baselinePath = buildSvgPolylinePath(baselineSeries);
  const baselineAreaPath = `${baselinePath} L ${dayToX(TIMELINE_END_DAY).toFixed(1)} ${pctToY(0).toFixed(1)} L ${dayToX(TIMELINE_START_DAY).toFixed(1)} ${pctToY(0).toFixed(1)} Z`;
  const actualPath = buildSvgPolylinePath(actualSeries);

  const markerX = dayToX(activeDay);
  const planMarkerY = pctToY(activePlanPct);
  const actualMarkerY = activeActualPct !== null ? pctToY(activeActualPct) : null;

  const planRounded = Math.round(activePlanPct);
  const actualRounded = activeActualPct !== null ? Math.round(activeActualPct) : null;
  const deltaRounded =
    actualRounded !== null ? actualRounded - planRounded : null;

  // Position callout tooltip cleanly inside SVG bounds so it never clips near edges
  const tooltipW = isReportMode ? 278 : 112;
  const tooltipH = isReportMode ? 44 : 28;
  const rawTooltipX = markerX + 10;
  const tooltipX =
    rawTooltipX + tooltipW > CHART_W - 6
      ? Math.max(PAD_L + 4, markerX - tooltipW - 10)
      : rawTooltipX;
  const tooltipY = Math.max(
    PAD_T + 4,
    Math.min(
      CHART_H - PAD_B - tooltipH - 6,
      (actualMarkerY !== null ? (planMarkerY + actualMarkerY) / 2 : planMarkerY) -
        tooltipH / 2,
    ),
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Zamknij okno Krzywej S"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/50 transition-opacity"
      />

      {/* Modal Panel */}
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Krzywa S – Postęp inwestycji w czasie"
        className="relative z-10 flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-emerald-700">
              <TrendingUp className="h-4 w-4 shrink-0" />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Analiza zaawansowania
              </span>
            </div>
            <h2 className="mt-0.5 text-base font-bold text-slate-900 sm:text-lg">
              Krzywa S – Postęp inwestycji w czasie
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij wykres Krzywej S"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary Strip at Current Date */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs sm:px-6">
          <div className="flex items-center gap-1.5 text-slate-600">
            <Flame className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>
              {isReportMode ? 'Data raportu CSV:' : 'Wybrana data osi 4D:'}
            </span>
            <span className="font-mono-tabular font-bold text-slate-900">
              {formatDayIndexPL(activeDay)}
            </span>
          </div>

          <div className="font-mono-tabular font-semibold">
            {isReportMode && actualRounded !== null && deltaRounded !== null ? (
              <span className="text-slate-900">
                Plan: <span className="text-emerald-700">{planRounded}%</span>
                <span className="mx-1.5 text-slate-300">|</span>
                Wykonanie: <span className="text-red-600">{actualRounded}%</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span
                  className={
                    deltaRounded < 0 ? 'text-red-600' : 'text-emerald-700'
                  }
                >
                  (Odchyłka: {deltaRounded > 0 ? `+${deltaRounded}` : deltaRounded}%)
                </span>
              </span>
            ) : (
              <span className="text-emerald-700">Plan: {planRounded}%</span>
            )}
          </div>
        </div>

        {/* Responsive SVG S-Curve Chart */}
        <div className="overflow-y-auto px-3 py-3 sm:px-6 sm:py-4">
          <div className="w-full rounded-xl border border-slate-200 bg-white p-2 sm:p-3">
            <svg
              viewBox={`0 0 ${CHART_W} ${CHART_H}`}
              className="h-auto w-full overflow-visible select-none"
              role="img"
              aria-label="Wykres Krzywej S postępu inwestycji"
            >
              {/* Horizontal Y-Axis Gridlines (0%..100%) */}
              {[0, 25, 50, 75, 100].map((val) => {
                const y = pctToY(val);
                return (
                  <g key={val}>
                    <line
                      x1={PAD_L}
                      y1={y}
                      x2={CHART_W - PAD_R}
                      y2={y}
                      stroke={val === 0 ? '#94a3b8' : '#e2e8f0'}
                      strokeWidth={val === 0 ? 1.2 : 1}
                      strokeDasharray={val === 0 ? undefined : '4 4'}
                    />
                    <text
                      x={PAD_L - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#64748b"
                      fontSize="11"
                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                    >
                      {val}%
                    </text>
                  </g>
                );
              })}

              {/* Quarterly X-Axis Ticks */}
              {QUARTER_TICKS.map((tick) => {
                const day = isoToDayIndex(tick.iso);
                const x = dayToX(day);
                return (
                  <g key={tick.iso}>
                    <line
                      x1={x}
                      y1={PAD_T}
                      x2={x}
                      y2={CHART_H - PAD_B}
                      stroke="#f1f5f9"
                      strokeWidth="1"
                    />
                    <line
                      x1={x}
                      y1={CHART_H - PAD_B}
                      x2={x}
                      y2={CHART_H - PAD_B + 5}
                      stroke="#94a3b8"
                      strokeWidth="1"
                    />
                    <text
                      x={x}
                      y={CHART_H - PAD_B + 18}
                      textAnchor="middle"
                      fill="#64748b"
                      fontSize="10.5"
                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                    >
                      {tick.label}
                    </text>
                  </g>
                );
              })}

              {/* Start & End boundary labels */}
              <text
                x={PAD_L}
                y={CHART_H - 8}
                textAnchor="start"
                fill="#475569"
                fontSize="10"
                fontWeight="600"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                11.12.2026
              </text>
              <text
                x={CHART_W - PAD_R}
                y={CHART_H - 8}
                textAnchor="end"
                fill="#475569"
                fontSize="10"
                fontWeight="600"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                11.11.2028
              </text>

              {/* Green Baseline Area + Curve */}
              <path d={baselineAreaPath} fill="#16a34a" fillOpacity="0.08" />
              <path
                d={baselinePath}
                fill="none"
                stroke="#16a34a"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Red Actual Curve (Report CSV Mode) */}
              {isReportMode && actualPath && (
                <path
                  d={actualPath}
                  fill="none"
                  stroke="#dc2626"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Blue Vertical Current Time Line */}
              <line
                x1={markerX}
                y1={PAD_T - 4}
                x2={markerX}
                y2={CHART_H - PAD_B}
                stroke="#2563eb"
                strokeWidth="2"
                strokeDasharray="5 3"
              />

              {/* Intersection Dots */}
              <circle
                cx={markerX}
                cy={planMarkerY}
                r="5"
                fill="#16a34a"
                stroke="#ffffff"
                strokeWidth="2"
              />

              {isReportMode && actualMarkerY !== null && (
                <circle
                  cx={markerX}
                  cy={actualMarkerY}
                  r="5.5"
                  fill="#dc2626"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              )}

              {/* Floating Value Tooltip at Blue Line Intersection */}
              <g transform={`translate(${tooltipX.toFixed(1)}, ${tooltipY.toFixed(1)})`}>
                <rect
                  width={tooltipW}
                  height={tooltipH}
                  rx="8"
                  fill="#0f172a"
                  fillOpacity="0.94"
                />
                {isReportMode && actualRounded !== null && deltaRounded !== null ? (
                  <>
                    <text
                      x="10"
                      y="17"
                      fill="#f8fafc"
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                    >
                      {`Plan: ${planRounded}% | Wykonanie: ${actualRounded}%`}
                    </text>
                    <text
                      x="10"
                      y="34"
                      fill={deltaRounded < 0 ? '#fca5a5' : '#86efac'}
                      fontSize="11"
                      fontWeight="700"
                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                    >
                      {`Odchyłka: ${deltaRounded > 0 ? `+${deltaRounded}` : deltaRounded}%`}
                    </text>
                  </>
                ) : (
                  <text
                    x="12"
                    y="18"
                    fill="#f8fafc"
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                  >
                    {`Plan: ${planRounded}%`}
                  </text>
                )}
              </g>
            </svg>
          </div>

          {/* Chart Legend */}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs font-medium text-slate-700">
            <span className="inline-flex items-center gap-2">
              <span className="inline-block h-1 w-5 rounded-full bg-emerald-600" />
              <span>Plan bazowy (ważony czasem trwania)</span>
            </span>

            {isReportMode && (
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-1 w-5 rounded-full bg-red-600" />
                <span>Wykonanie rzeczywiste (raport CSV)</span>
              </span>
            )}

            <span className="inline-flex items-center gap-2">
              <span className="inline-block h-4 w-0.5 bg-blue-600" />
              <span>
                {isReportMode ? 'Data raportu' : 'Aktualny czas symulacji'}
              </span>
            </span>
          </div>
        </div>
      </section>
    </div>
  );
};
