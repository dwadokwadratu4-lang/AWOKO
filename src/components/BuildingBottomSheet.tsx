import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import type {
  BuildingMetrics,
  ScopeGroupId,
  SiteSimulationState,
  TaskComparisonRow,
  TradeKey,
} from '../types/construction';
import {
  BUILDING_ORDER,
  BUILDING_TITLES,
  TRADE_BAR_ORDER,
  TRADE_COLORS,
  TRADE_LABELS,
} from '../utils/scheduleMapping';

interface BuildingBottomSheetProps {
  selectedScope: ScopeGroupId | null;
  simState: SiteSimulationState;
  onSelectScope: (scope: ScopeGroupId) => void;
  onClose: () => void;
}

type FilterMode = 'ISSUES_ONLY' | 'ALL';

const SCOPE_TABS: readonly { id: ScopeGroupId; short: string }[] = [
  { id: 'A', short: 'Bud. A' },
  { id: 'B', short: 'Bud. B' },
  { id: 'C', short: 'Bud. C' },
  { id: 'D', short: 'Bud. D' },
  { id: 'GENERAL', short: '6.2 / Ogólne' },
];

function formatStatusLabel(row: TaskComparisonRow): {
  text: string;
  toneClass: string;
} {
  switch (row.status) {
    case 'NEW':
      return { text: '[NOWE]', toneClass: 'text-blue-700 font-semibold' };
    case 'DELETED':
      return { text: '[WYKREŚLONE]', toneClass: 'text-blue-700 font-semibold' };
    case 'OVERDUE':
      return {
        text: `Przekroczony termin (${row.deltaPercent !== null ? `${row.deltaPercent}%` : ''})`.trim(),
        toneClass: 'text-red-700 font-semibold',
      };
    case 'NOT_STARTED':
      return {
        text: 'Nie rozpoczęto w terminie',
        toneClass: 'text-red-700 font-semibold',
      };
    case 'DELAYED':
      return {
        text: `Opóźnienie ${row.deltaPercent !== null ? `${row.deltaPercent}%` : ''}`.trim(),
        toneClass: 'text-orange-700 font-semibold',
      };
    case 'AHEAD':
      return {
        text: `Wyprzedzenie +${row.deltaPercent ?? 0}%`,
        toneClass: 'text-emerald-700 font-semibold',
      };
    case 'ON_TRACK':
    default:
      return {
        text: 'Zgodnie z planem',
        toneClass: 'text-slate-600 font-medium',
      };
  }
}

export const BuildingBottomSheet: React.FC<BuildingBottomSheetProps> = ({
  selectedScope,
  simState,
  onSelectScope,
  onClose,
}) => {
  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');

  // When opening a building in Report mode, default to "Tylko problemy / zmiany" if any exist
  useEffect(() => {
    if (!selectedScope) return;
    if (simState.isReportMode) {
      const hasIssues = simState.comparisonRows.some(
        (r) => r.building === selectedScope && r.isProblemOrChange,
      );
      setFilterMode(hasIssues ? 'ISSUES_ONLY' : 'ALL');
    } else {
      setFilterMode('ALL');
    }
  }, [selectedScope, simState.isReportMode]);

  useEffect(() => {
    if (!selectedScope) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedScope, onClose]);

  if (!selectedScope) return null;

  const scopeRows = simState.comparisonRows.filter(
    (r) => r.building === selectedScope,
  );
  const problemRows = scopeRows.filter((r) => r.isProblemOrChange);
  const visibleRows = filterMode === 'ISSUES_ONLY' ? problemRows : scopeRows;

  const isBuilding = BUILDING_ORDER.includes(selectedScope as typeof BUILDING_ORDER[number]);
  const buildingMetrics: BuildingMetrics | null = isBuilding
    ? simState.buildings[selectedScope as keyof typeof simState.buildings]
    : null;

  const tradeOrder: readonly TradeKey[] = TRADE_BAR_ORDER;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-end">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Zamknij szczegóły budynku"
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/45 transition-opacity"
      />

      {/* Bottom Sheet Panel */}
      <section
        role="dialog"
        aria-modal="true"
        aria-label={BUILDING_TITLES[selectedScope]}
        className="relative z-10 flex max-h-[84vh] w-full max-w-3xl flex-col rounded-t-3xl border border-b-0 border-slate-300 bg-white shadow-2xl"
      >
        {/* Drag Handle */}
        <div className="flex justify-center pt-2.5 pb-1">
          <div className="h-1.5 w-10 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 pb-3 pt-1 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 truncate">
              {BUILDING_TITLES[selectedScope]}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              <span>{scopeRows.length} zadań szczegółowych</span>
              <span aria-hidden="true" className="mx-1.5">
                ·
              </span>
              <span>
                {simState.isReportMode
                  ? `${problemRows.length} odchyleń / zmian`
                  : 'Plan bazowy 4D'}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij panel"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scope Switcher Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-4 py-2 sm:px-6">
          {SCOPE_TABS.map((tab) => {
            const active = tab.id === selectedScope;
            const tabIssues = simState.comparisonRows.filter(
              (r) => r.building === tab.id && r.isProblemOrChange,
            ).length;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectScope(tab.id)}
                className={`min-h-[38px] shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                {tab.short}
                {simState.isReportMode && tabIssues > 0 && (
                  <span
                    className={`ml-1.5 font-mono-tabular ${
                      active ? 'text-amber-300' : 'text-red-600'
                    }`}
                  >
                    ({tabIssues})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Trade Summary Strip (when a building is selected) */}
        {buildingMetrics && (
          <div className="grid grid-cols-3 gap-x-2 gap-y-2 border-b border-slate-200 bg-white px-4 py-2.5 sm:grid-cols-6 sm:px-6">
            {tradeOrder.map((t) => {
              const pct =
                t === 'hotStart'
                  ? simState.hotStartPercent
                  : buildingMetrics[t];
              return (
                <div key={t} className="min-w-0">
                  <div className="flex items-center gap-1 text-[10px] font-medium text-slate-500 truncate">
                    <span
                      className="inline-block h-2 w-2 shrink-0 rounded-xs"
                      style={{ backgroundColor: TRADE_COLORS[t] }}
                    />
                    <span className="truncate">
                      {t === 'design'
                        ? 'Projekt'
                        : t === 'civil'
                          ? 'Budowl.'
                          : t === 'tech'
                            ? 'Technol.'
                            : t === 'electrical'
                              ? 'Elektr.'
                              : t === 'coldStart'
                                ? 'Zimny r.'
                                : 'Gorący r.'}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono-tabular text-xs font-bold text-slate-900">
                    {Math.round(pct)}%
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Filter Bar */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setFilterMode('ISSUES_ONLY')}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filterMode === 'ISSUES_ONLY'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tylko problemy / zmiany ({problemRows.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('ALL')}
              className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filterMode === 'ALL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Wszystkie ({scopeRows.length})
            </button>
          </div>
        </div>

        {/* Scrollable Task List */}
        <div className="flex-1 overflow-y-auto px-4 pb-6 pt-2 sm:px-6">
          {visibleRows.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              {filterMode === 'ISSUES_ONLY'
                ? 'Brak opóźnień i zmian zakresu dla tego obiektu na wybraną datę.'
                : 'Brak zadań szczegółowych dla tego obiektu.'}
            </div>
          ) : (
            <ul className="divide-y divide-slate-200">
              {visibleRows.map((row) => {
                const statusInfo = formatStatusLabel(row);
                const tradeLabel =
                  row.trade === 'deliveries'
                    ? 'DOSTAWY'
                    : row.trade === 'other'
                      ? 'Ogólne'
                      : TRADE_LABELS[row.trade];

                return (
                  <li
                    key={`${row.guid}-${row.id}`}
                    className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="font-mono-tabular font-bold text-slate-900">
                          #{row.id}
                        </span>
                        <span className="font-mono-tabular text-slate-500">
                          SPP {row.spp}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="text-slate-500">{tradeLabel}</span>
                        {row.critical && (
                          <span className="inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white whitespace-nowrap">
                            <AlertTriangle className="h-3 w-3" />
                            ŚCIEŻKA KRYTYCZNA
                          </span>
                        )}
                      </div>

                      <div className="mt-1 text-sm font-semibold text-slate-900 break-words">
                        {row.name}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className={statusInfo.toneClass}>{statusInfo.text}</span>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <span className="font-mono-tabular text-slate-500">
                          {row.planStart} – {row.planEnd}
                        </span>
                      </div>
                    </div>

                    {/* Plan % vs Actual % */}
                    <div className="flex shrink-0 items-center justify-between gap-4 border-t border-slate-100 pt-2 sm:border-t-0 sm:pt-0 sm:text-right">
                      <div>
                        <div className="text-[11px] text-slate-500">Plan %</div>
                        <div className="font-mono-tabular text-sm font-semibold text-slate-700">
                          {row.planPercent !== null ? `${Math.round(row.planPercent)}%` : '—'}
                        </div>
                      </div>
                      <div className="text-slate-300 font-mono-tabular text-xs">vs</div>
                      <div>
                        <div className="text-[11px] text-slate-500">Wykonano %</div>
                        <div className="font-mono-tabular text-sm font-bold text-slate-900">
                          {row.actualPercent !== null
                            ? `${Math.round(row.actualPercent)}%`
                            : 'Brak'}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};
