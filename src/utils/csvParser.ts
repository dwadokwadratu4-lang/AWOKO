import type { RawScheduleTask, ReportDataset } from '../types/construction';
import { normalizeScheduleTasks } from './scheduleMapping';

export class CsvParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvParseError';
  }
}

function decodeBuffer(buffer: ArrayBuffer): {
  text: string;
  encoding: 'UTF-8' | 'Windows-1250';
} {
  const bytes = new Uint8Array(buffer);

  // Explicit UTF-8 BOM check
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = new TextDecoder('utf-8').decode(bytes.subarray(3));
    return { text, encoding: 'UTF-8' };
  }

  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!utf8.includes('\uFFFD')) {
      return { text: utf8, encoding: 'UTF-8' };
    }
  } catch {
    // Invalid UTF-8 byte sequence (common for Windows-1250 Polish exports)
  }

  const win1250 = new TextDecoder('windows-1250').decode(bytes);
  return { text: win1250, encoding: 'Windows-1250' };
}

function detectDelimiter(headerLine: string): ';' | ',' {
  let semicolons = 0;
  let commas = 0;
  let inQuotes = false;

  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ';') semicolons++;
      else if (ch === ',') commas++;
    }
  }

  return commas > semicolons ? ',' : ';';
}

function cleanFieldText(raw: string): string {
  let val = raw.trim();
  if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
    val = val.slice(1, -1);
  }
  return val.replace(/""/g, '"').trim();
}

function parseCsvRows(text: string, delimiter: ';' | ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cleanFieldText(field));
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cleanFieldText(field));
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(cleanFieldText(field));
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(cleanFieldText(field));
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  return rows;
}

function normalizeHeaderKey(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9%]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

type CanonicalCol =
  | 'guid'
  | 'id'
  | 'spp'
  | 'name'
  | 'percentComplete'
  | 'critical'
  | 'start'
  | 'end';

const HEADER_ALIASES: Record<CanonicalCol, string[]> = {
  guid: ['identyfikator_guid', 'guid', 'unique_id', 'identyfikator', 'id_guid'],
  id: ['id', 'nr', 'lp', 'task_id'],
  spp: ['spp', 'wbs', 'kod_spp', 'struktura_podzialu_pracy'],
  name: ['nazwa', 'name', 'nazwa_zadania', 'task_name', 'zadanie'],
  percentComplete: [
    'wykonano_procentowy',
    '%_ukonczenia',
    'ukonczenia',
    '%_wykonania',
    'wykonano',
    'percent_complete',
    '%_complete',
    'postep',
    'procent_wykonania',
  ],
  critical: ['krytyczne', 'critical', 'sciezka_krytyczna'],
  start: ['rozpoczecie', 'start', 'data_rozpoczecia', 'plan_start'],
  end: ['zakonczenie', 'finish', 'end', 'data_zakonczenia', 'plan_end'],
};

function mapHeaderColumns(headers: string[]): Partial<Record<CanonicalCol, number>> {
  const normalized = headers.map(normalizeHeaderKey);
  const colMap: Partial<Record<CanonicalCol, number>> = {};

  (Object.keys(HEADER_ALIASES) as CanonicalCol[]).forEach((col) => {
    const aliases = HEADER_ALIASES[col];
    const exactIdx = normalized.findIndex((h) => aliases.includes(h));
    if (exactIdx !== -1) {
      colMap[col] = exactIdx;
      return;
    }
    const fuzzyIdx = normalized.findIndex((h) =>
      aliases.some((alias) => h.includes(alias)),
    );
    if (fuzzyIdx !== -1) {
      colMap[col] = fuzzyIdx;
    }
  });

  return colMap;
}

function parsePercent(raw: string): number {
  const cleaned = raw.replace(/%/g, '').replace(/\s+/g, '').replace(',', '.');
  const num = Number.parseFloat(cleaned);
  if (Number.isNaN(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num * 100) / 100));
}

function parseCritical(raw: string): boolean {
  const val = raw.trim().toLowerCase();
  return val === 'tak' || val === 'yes' || val === 'true' || val === '1' || val === 't';
}

export async function parseReportCsvFile(file: File): Promise<ReportDataset> {
  const buffer = await file.arrayBuffer();
  const { text, encoding } = decodeBuffer(buffer);
  const firstLine = text.split(/\r?\n/)[0] ?? '';

  if (!firstLine.trim()) {
    throw new CsvParseError('Plik CSV jest pusty.');
  }

  const delimiter = detectDelimiter(firstLine);
  const rows = parseCsvRows(text, delimiter);

  if (rows.length < 2) {
    throw new CsvParseError('Plik CSV nie zawiera wierszy z zadaniami.');
  }

  const colMap = mapHeaderColumns(rows[0]);

  if (colMap.guid === undefined || colMap.spp === undefined) {
    throw new CsvParseError(
      'Brak wymaganych kolumn (Identyfikator_GUID / GUID oraz SPP / WBS) w nagłówku CSV.',
    );
  }

  const rawTasks: RawScheduleTask[] = [];

  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i];
    const guid = (cols[colMap.guid] ?? '').trim().toUpperCase();
    const spp = (cols[colMap.spp] ?? '').trim();

    if (!guid && !spp) continue;

    const idRaw = colMap.id !== undefined ? cols[colMap.id] ?? '' : '';
    const parsedId = Number.parseInt(idRaw, 10);

    rawTasks.push({
      guid: guid || `GENERATED-${i}`,
      id: Number.isNaN(parsedId) ? i : parsedId,
      spp,
      name: colMap.name !== undefined ? cols[colMap.name] ?? '' : '',
      percentComplete:
        colMap.percentComplete !== undefined
          ? parsePercent(cols[colMap.percentComplete] ?? '0')
          : 0,
      critical:
        colMap.critical !== undefined ? parseCritical(cols[colMap.critical] ?? '') : false,
      start: colMap.start !== undefined ? cols[colMap.start] ?? '' : '',
      end: colMap.end !== undefined ? cols[colMap.end] ?? '' : '',
    });
  }

  if (rawTasks.length === 0) {
    throw new CsvParseError('Nie udało się wczytać żadnych zadań z pliku CSV.');
  }

  return {
    fileName: file.name,
    uploadedAt: new Date().toISOString(),
    encoding,
    delimiter,
    tasks: normalizeScheduleTasks(rawTasks),
  };
}
