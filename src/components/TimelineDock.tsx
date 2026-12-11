import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Pause, Play, RotateCcw } from 'lucide-react';
import {
  PERMIT_DATE_ISO,
  TIMELINE_END_DAY,
  TIMELINE_START_DAY,
  TRADE_COLORS,
  formatDayIndexPL,
  isoToDayIndex,
} from '../utils/scheduleMapping';

export type PlaybackSpeed = 1 | 2 | 5;

interface TimelineDockProps {
  simulationDay: number;
  isPlaying: boolean;
  speed: PlaybackSpeed;
  isReportMode: boolean;
  reportFileName: string | null;
  reportDateLabel: string;
  onChangeDay: (day: number) => void;
  onTogglePlay: () => void;
  onSelectSpeed: (speed: PlaybackSpeed) => void;
  onClearReport: () => void;
}

const SPEED_OPTIONS: readonly PlaybackSpeed[] = [1, 2, 5];
const PERMIT_DAY = isoToDayIndex(PERMIT_DATE_ISO);
const PERMIT_RATIO =
  (PERMIT_DAY - TIMELINE_START_DAY) /
  Math.max(1, TIMELINE_END_DAY - TIMELINE_START_DAY);

export const TimelineDock: React.FC<TimelineDockProps> = ({
  simulationDay,
  isPlaying,
  speed,
  isReportMode,
  reportFileName,
  reportDateLabel,
  onChangeDay,
  onTogglePlay,
  onSelectSpeed,
  onClearReport,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const progressRatio =
    ((simulationDay - TIMELINE_START_DAY) /
      Math.max(1, TIMELINE_END_DAY - TIMELINE_START_DAY)) *
    100;

  return (
    <div className="pointer-events-none fixed bottom-2.5 left-1/2 z-30 w-[min(920px,95vw)] -translate-x-1/2">
      {/* Collapse / Expand Tab */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="pointer-events-auto flex min-h-[32px] items-center gap-1.5 rounded-t-xl border border-b-0 border-slate-300 bg-white/95 px-3.5 py-1 text-xs font-semibold text-slate-700 shadow-sm hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-slate-900"
          aria-expanded={!collapsed}
        >
          {collapsed ? (
            <>
              <ChevronUp className="h-4 w-4" />
              <span>Pokaż panel czasu</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-4 w-4" />
              <span>Ukryj panel czasu</span>
            </>
          )}
        </button>
      </div>

      {/* Main Unified Dock — Slider & Date ALWAYS remain visible when collapsed */}
      <div className="pointer-events-auto rounded-2xl border border-slate-300 bg-white/96 p-2.5 shadow-xl sm:p-3.5">
        {isReportMode ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              {!collapsed && (
                <div className="text-xs font-semibold text-slate-500">
                  Aktywny tryb porównania z raportem CSV
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-slate-900">
                <span className="truncate max-w-[240px]">{reportFileName}</span>
                <span aria-hidden="true" className="text-slate-400">
                  ·
                </span>
                <span className="font-mono-tabular text-xs text-slate-600">
                  Data raportu: {reportDateLabel}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onClearReport}
              className="flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Wyczyść raport / Wróć do planu</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {/* Playback & Speed Controls — hidden when collapsed */}
            {!collapsed && (
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onTogglePlay}
                    aria-label={isPlaying ? 'Pauza symulacji 4D' : 'Odtwórz symulację 4D'}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 active:scale-[0.98]"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-4 w-4" />
                        <span>Pauza</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4" />
                        <span>Start 4D</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1">
                    {SPEED_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => onSelectSpeed(opt)}
                        className={`min-h-[36px] min-w-[38px] rounded-lg px-2 text-xs font-semibold font-mono-tabular transition-colors ${
                          speed === opt
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-[11px] font-medium text-slate-500">
                    Data symulacji
                  </div>
                  <div className="font-mono-tabular text-base font-bold text-slate-900 sm:text-lg">
                    {formatDayIndexPL(simulationDay)}
                  </div>
                </div>
              </div>
            )}

            {/* Always-Visible Date Slider + Permit Marker (17.07.2027) + Simulation Date */}
            <div className="flex flex-col gap-1">
              {collapsed && (
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-500">Oś czasu 4D</span>
                  <span className="font-mono-tabular text-sm font-bold text-slate-900">
                    {formatDayIndexPL(simulationDay)}
                  </span>
                </div>
              )}

              <div className="relative flex h-7 items-center">
                {/* Thin vertical green line marker at 17.07.2027 (no label) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 z-10 w-[2px] -translate-x-1/2 rounded-full bg-emerald-600"
                  style={{
                    left: `calc(11px + (100% - 22px) * ${PERMIT_RATIO})`,
                  }}
                />
                <input
                  type="range"
                  aria-label="Suwak daty symulacji 4D"
                  min={TIMELINE_START_DAY}
                  max={TIMELINE_END_DAY}
                  step={1}
                  value={simulationDay}
                  onChange={(e) => onChangeDay(Number(e.target.value))}
                  className="timeline-slider relative z-20 h-7 w-full"
                />
              </div>

              <div className="flex items-center justify-between font-mono-tabular text-[11px] text-slate-500">
                <span>11.12.2026</span>
                <span>{Math.round(progressRatio)}% osi czasu</span>
                <span>11.11.2028</span>
              </div>
            </div>
          </div>
        )}

        {/* Chronological Color Legend (Design -> Civil -> Tech -> Electrical -> ColdStart -> HotStart) */}
        {!collapsed && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-slate-200 pt-2 text-[11px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: TRADE_COLORS.design }}
              />
              Projektowanie
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: TRADE_COLORS.civil }}
              />
              Budowlane
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: TRADE_COLORS.tech }}
              />
              Technologiczne
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: TRADE_COLORS.electrical }}
              />
              Elektryczne
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: TRADE_COLORS.coldStart }}
              />
              Rozruch zimny
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: TRADE_COLORS.hotStart }}
              />
              Rozruch gorący
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
