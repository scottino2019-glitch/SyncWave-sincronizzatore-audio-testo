import { SyncSegment } from '../types/sync';

function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(n)).padStart(3, '0');
}

export function formatTimecode(seconds: number, separator: ',' | '.' = ','): string {
  const clamped = Math.max(0, seconds);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const adjSecs = ms === 1000 ? secs + 1 : secs;
  const adjMs = ms === 1000 ? 0 : ms;
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(adjSecs)}${separator}${pad3(adjMs)}`;
}

export function formatDisplayTime(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const tenths = Math.floor((clamped - Math.floor(clamped)) * 10);
  return `${pad2(mins)}:${pad2(secs)}.${tenths}`;
}

export function formatClock(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  return `${pad2(mins)}:${pad2(secs)}`;
}

export function exportToSRT(segments: SyncSegment[]): string {
  return segments
    .map(
      (s, i) =>
        `${i + 1}\n${formatTimecode(s.start, ',')} --> ${formatTimecode(s.end, ',')}\n${s.text}`
    )
    .join('\n\n');
}

export function exportToVTT(segments: SyncSegment[]): string {
  const body = segments
    .map(
      (s, i) =>
        `${i + 1}\n${formatTimecode(s.start, '.')} --> ${formatTimecode(s.end, '.')}\n${s.text}`
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}`;
}

export function exportToLRC(segments: SyncSegment[]): string {
  return segments
    .map((s) => {
      const clamped = Math.max(0, s.start);
      const mins = Math.floor(clamped / 60);
      const secs = Math.floor(clamped % 60);
      const centis = Math.floor((clamped - Math.floor(clamped)) * 100);
      return `[${pad2(mins)}:${pad2(secs)}.${pad2(centis)}]${s.text}`;
    })
    .join('\n');
}

export function exportToJSON(segments: SyncSegment[]): string {
  const clean = segments.map((s) => ({
    index: s.index,
    start: Number(s.start.toFixed(3)),
    end: Number(s.end.toFixed(3)),
    syllables: s.syllables,
    text: s.text,
  }));
  return JSON.stringify(clean, null, 2);
}

export function exportToTXT(segments: SyncSegment[]): string {
  return segments
    .map(
      (s) =>
        `[${formatDisplayTime(s.start)} - ${formatDisplayTime(s.end)}] ${s.text}`
    )
    .join('\n');
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
