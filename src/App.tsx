import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, Flame, RotateCcw, Trash2, TrendingUp, Volume2, VolumeX, X } from 'lucide-react';
import { BuildingBottomSheet } from './components/BuildingBottomSheet';
import { ConstructionScene3D } from './components/ConstructionScene3D';
import { SCurveModal } from './components/SCurveModal';
import { type PlaybackSpeed, TimelineDock } from './components/TimelineDock';
import type {
  BuildingId,
  BuildingSphereStage,
  ReportDataset,
  ScopeGroupId,
} from './types/construction';
import {
  computeBaselineSimulationState,
  computeReportComparisonState,
} from './utils/comparisonEngine';
import { CsvParseError, parseReportCsvFile } from './utils/csvParser';
import {
  TIMELINE_END_DAY,
  TIMELINE_START_DAY,
  formatDayIndexPL,
  isoToDayIndex,
} from './utils/scheduleMapping';
import { playSphereChime } from './utils/soundChime';

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function App() {
  // Temporary RAM-only storage for uploaded manager CSV report (never mutates BASELINE_DATA)
  const [reportData, setReportData] = useState<ReportDataset | null>(null);
  const [reportDateIso, setReportDateIso] = useState<string>(() => getTodayIso());
  const [csvError, setCsvError] = useState<string | null>(null);

  // 4D Timeline playback state
  const [simulationDay, setSimulationDay] = useState<number>(TIMELINE_START_DAY);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

  // Audio mute state
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  // Interactive selection, S-Curve modal & camera reset
  const [selectedScope, setSelectedScope] = useState<ScopeGroupId | null>(null);
  const [showSCurve, setShowSCurve] = useState<boolean>(false);
  const [resetCameraNonce, setResetCameraNonce] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Smooth 4D autoplay loop
  useEffect(() => {
    if (!isPlaying || reportData !== null) return;

    let rafId = 0;
    let lastTs = performance.now();
    let dayAccumulator = simulationDay;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      // Base speed 1x = 24 schedule days per second (~29s full timeline)
      dayAccumulator += dt * 24 * speed;
      if (dayAccumulator >= TIMELINE_END_DAY) {
        setSimulationDay(TIMELINE_END_DAY);
        setIsPlaying(false);
        return;
      }

      const rounded = Math.floor(dayAccumulator);
      setSimulationDay(rounded);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, reportData]);

  // Compute current 3D & table state
  const simState = useMemo(() => {
    if (reportData) {
      return computeReportComparisonState(reportData, reportDateIso);
    }
    return computeBaselineSimulationState(simulationDay);
  }, [reportData, reportDateIso, simulationDay]);

  const handleTogglePlay = () => {
    if (reportData) return;
    if (!isPlaying && simulationDay >= TIMELINE_END_DAY) {
      setSimulationDay(TIMELINE_START_DAY);
    }
    setIsPlaying((prev) => !prev);
  };

  const handleChangeDay = (day: number) => {
    setIsPlaying(false);
    setSimulationDay(day);
  };

  const handleSelectSpeed = (nextSpeed: PlaybackSpeed) => {
    setSpeed(nextSpeed);
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      setCsvError(null);
      const parsed = await parseReportCsvFile(file);
      setIsPlaying(false);
      setReportData(parsed);
    } catch (err) {
      if (err instanceof CsvParseError) {
        setCsvError(err.message);
      } else {
        setCsvError('Nie udało się odczytać pliku CSV. Sprawdź format kolumn.');
      }
    }
  };

  const handleClearReport = () => {
    setReportData(null);
    setCsvError(null);
  };

  const handleSelectBuilding = (bId: BuildingId) => {
    setSelectedScope(bId);
  };

  const handleSphereStageTrigger = useCallback((stage: BuildingSphereStage) => {
    playSphereChime(stage, isMutedRef.current);
  }, []);

  const selectedBuildingForScene: BuildingId | null =
    selectedScope === 'A' ||
    selectedScope === 'B' ||
    selectedScope === 'C' ||
    selectedScope === 'D'
      ? selectedScope
      : null;

  const overallPct = Math.round(simState.overallProgressPercent);
  const overallBgClass =
    'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 hover:border-emerald-400 active:scale-[0.98] cursor-pointer';

  const reportDateLabel = formatDayIndexPL(isoToDayIndex(reportDateIso));

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#E8EEF5]">
      {/* Full-Viewport 3D Isometric Digital Twin */}
      <ConstructionScene3D
        simState={simState}
        selectedBuilding={selectedBuildingForScene}
        resetCameraNonce={resetCameraNonce}
        onSelectBuilding={handleSelectBuilding}
        onSphereStageTrigger={handleSphereStageTrigger}
      />

      {/* Hidden CSV File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv,text/plain"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Compact Top Control Bar */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 p-2 sm:p-3">
        <div className="pointer-events-auto mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-300 bg-white/95 px-3 py-2.5 shadow-md">
          {/* Left: SVG Logo + Title + Green Progress Badge + Subtitle underneath (never shrinks into overlap) */}
          <div className="flex max-w-full items-center gap-2.5 sm:shrink-0">
            <svg
              width="36"
              height="36"
              viewBox="0 0 36 36"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="h-9 w-9 shrink-0 text-slate-900"
            >
              <rect
                x="1"
                y="1"
                width="34"
                height="34"
                rx="7"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeOpacity="0.22"
              />
              {/* Technical outline of a human eye */}
              <path
                d="M5.5 14C8.8 8.8 13.4 6.5 18 6.5C22.6 6.5 27.2 8.8 30.5 14C27.2 19.2 22.6 21.5 18 21.5C13.4 21.5 8.8 19.2 5.5 14Z"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx="18"
                cy="14"
                r="4"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <circle cx="18" cy="14" r="1.5" fill="currentColor" />
              {/* Technical label CONST. directly beneath eye */}
              <text
                x="18"
                y="30.5"
                textAnchor="middle"
                fill="currentColor"
                fontSize="7.4"
                fontWeight="800"
                letterSpacing="0.5"
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                CONST.
              </text>
            </svg>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="shrink-0 text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap sm:text-base">
                  Bliźniak Budowy 4D
                </h1>

                <button
                  type="button"
                  onClick={() => setShowSCurve(true)}
                  title="Otwórz wykres Krzywej S (postęp inwestycji w czasie)"
                  className={`flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-[11px] font-semibold shadow-2xs transition-all whitespace-nowrap ${overallBgClass}`}
                >
                  <Flame className="h-3.5 w-3.5 shrink-0" />
                  <span>Postęp całości:</span>
                  <span className="font-mono-tabular font-bold">{overallPct}%</span>
                  <TrendingUp className="h-3.5 w-3.5 shrink-0 opacity-80" />
                </button>
              </div>

              <p className="mt-0.5 shrink-0 text-xs leading-tight text-slate-500">
                Koncepcja i realizacja: Artur Wierzbicki
              </p>
            </div>
          </div>

          {/* Right (Desktop) / Wraps cleanly below on narrower viewports or when CSV report button is active */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-600">
              <span className="hidden sm:inline font-medium whitespace-nowrap">
                Data raportu:
              </span>
              <input
                type="date"
                aria-label="Data raportu"
                value={reportDateIso}
                onChange={(e) => {
                  if (e.target.value) setReportDateIso(e.target.value);
                }}
                className="bg-transparent font-mono-tabular text-xs font-semibold text-slate-900 focus:outline-none"
              />
            </label>

            <button
              type="button"
              onClick={handleUploadClick}
              className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 active:scale-[0.98] whitespace-nowrap"
            >
              <FileUp className="h-4 w-4 shrink-0" />
              <span>Wgraj raport CSV</span>
            </button>

            {reportData && (
              <button
                type="button"
                onClick={handleClearReport}
                title="Wyczyść raport / Wróć do planu"
                className="flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span className="hidden md:inline">Wyczyść raport / Wróć do planu</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Włącz dźwięk dzwonka' : 'Wycisz dźwięk dzwonka'}
              title={isMuted ? 'Włącz dźwięk dzwonka' : 'Wycisz dźwięk dzwonka'}
              className={`flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border transition-colors ${
                isMuted
                  ? 'border-slate-200 bg-slate-100 text-slate-400 hover:text-slate-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {isMuted ? (
                <VolumeX className="h-4 w-4" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setResetCameraNonce((n) => n + 1)}
              aria-label="Resetuj kamerę"
              title="Resetuj widok kamery"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Dismissible CSV Error Banner */}
        {csvError && (
          <div className="pointer-events-auto mx-auto mt-2 flex max-w-xl items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 shadow-md">
            <span>{csvError}</span>
            <button
              type="button"
              onClick={() => setCsvError(null)}
              aria-label="Zamknij komunikat błędu"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-red-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </header>

      {/* Bottom 4D Timeline Control Dock */}
      <TimelineDock
        simulationDay={simulationDay}
        isPlaying={isPlaying}
        speed={speed}
        isReportMode={reportData !== null}
        reportFileName={reportData?.fileName ?? null}
        reportDateLabel={reportDateLabel}
        onChangeDay={handleChangeDay}
        onTogglePlay={handleTogglePlay}
        onSelectSpeed={handleSelectSpeed}
        onClearReport={handleClearReport}
      />

      {/* Mobile-First Building Details Bottom Sheet */}
      <BuildingBottomSheet
        selectedScope={selectedScope}
        simState={simState}
        onSelectScope={setSelectedScope}
        onClose={() => setSelectedScope(null)}
      />

      {/* Interactive S-Curve Modal */}
      <SCurveModal
        isOpen={showSCurve}
        simulationDay={simulationDay}
        reportData={reportData}
        reportDateIso={reportDateIso}
        onClose={() => setShowSCurve(false)}
      />
    </div>
  );
}
