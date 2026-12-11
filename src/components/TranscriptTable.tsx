import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, Search, Minus, Plus, FileAudio2 } from 'lucide-react';
import { SyncSegment } from '../types/sync';
import { formatDisplayTime } from '../utils/exporters';

interface TranscriptTableProps {
  segments: SyncSegment[];
  activeSegmentId: string | null;
  isPlaying: boolean;
  isDecoding: boolean;
  hasAudio: boolean;
  hasText: boolean;
  viewMode: 'table' | 'karaoke';
  autoScroll: boolean;
  onPlaySegment: (segment: SyncSegment) => void;
  onAdjustSegmentTime: (id: string, field: 'start' | 'end', deltaSec: number) => void;
  onLoadDemo: (lang: 'zh' | 'ko') => void;
}

export const TranscriptTable: React.FC<TranscriptTableProps> = ({
  segments,
  activeSegmentId,
  isPlaying,
  isDecoding,
  hasAudio,
  hasText,
  viewMode,
  autoScroll,
  onPlaySegment,
  onAdjustSegmentTime,
  onLoadDemo,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const activeRowRef = useRef<HTMLDivElement | null>(null);

  const filteredSegments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return segments;
    return segments.filter(
      (s) => s.text.toLowerCase().includes(q) || String(s.index) === q
    );
  }, [segments, searchQuery]);

  useEffect(() => {
    if (!autoScroll || !activeSegmentId || !activeRowRef.current) return;
    activeRowRef.current.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });
  }, [activeSegmentId, autoScroll]);

  if (isDecoding) {
    return (
      <div className="border border-slate-200 rounded-lg bg-white p-6 space-y-3">
        <div className="h-4 w-48 bg-slate-100 rounded animate-pulse" />
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-12 w-full bg-slate-50 border border-slate-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  if (!hasAudio || !hasText || segments.length === 0) {
    return (
      <div className="border border-slate-200 rounded-lg bg-white px-6 py-14 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
          <FileAudio2 className="h-5 w-5" />
        </div>
        <h3 className="text-base font-semibold text-slate-900">
          {!hasAudio && !hasText
            ? 'Carica un MP3 e la trascrizione per iniziare'
            : !hasAudio
            ? 'Manca il file audio MP3'
            : 'Inserisci la trascrizione nel pannello a sinistra'}
        </h3>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500">
          Il motore analizza la forma d&apos;onda e le pause naturali, poi allinea automaticamente ogni frase in base alle sillabe cinesi, coreane o latine. Tutto avviene nel browser senza AI.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onLoadDemo('zh')}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Prova esempio Cinese
          </button>
          <button
            type="button"
            onClick={() => onLoadDemo('ko')}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Prova esempio Coreano
          </button>
        </div>
      </div>
    );
  }

  if (viewMode === 'karaoke') {
    const activeIndex = segments.findIndex((s) => s.id === activeSegmentId);
    return (
      <div className="border border-slate-200 rounded-lg bg-white divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
        {segments.map((seg, idx) => {
          const isActive = seg.id === activeSegmentId;
          const isPast = activeIndex !== -1 && idx < activeIndex;
          return (
            <div
              key={seg.id}
              ref={isActive ? activeRowRef : null}
              onClick={() => onPlaySegment(seg)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onPlaySegment(seg);
                }
              }}
              className={`px-6 py-5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isActive
                  ? 'bg-blue-50/75'
                  : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-4 mb-1.5">
                <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-500">
                  <span className={isActive ? 'text-blue-700 font-semibold' : ''}>
                    {String(seg.index).padStart(2, '0')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {formatDisplayTime(seg.start)} – {formatDisplayTime(seg.end)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{seg.syllables} sillabe</span>
                </div>
                <span className="text-xs text-slate-400">
                  {seg.confidence === 'pause-snapped'
                    ? 'Pausa rilevata'
                    : seg.confidence === 'manual'
                    ? 'Regolato'
                    : 'Stima sillabica'}
                </span>
              </div>
              <p
                className={`leading-relaxed transition-colors ${
                  isActive
                    ? 'text-2xl font-semibold text-slate-900'
                    : isPast
                    ? 'text-lg text-slate-400'
                    : 'text-lg text-slate-700'
                }`}
              >
                {seg.text}
              </p>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
      {/* Search & column header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 bg-slate-50/60">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cerca testo o numero frase..."
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>
        <div className="text-xs text-slate-500 tabular-nums">
          {filteredSegments.length} di {segments.length} frasi
        </div>
      </div>

      {/* Table list */}
      <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
        {filteredSegments.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-slate-500">
            Nessuna frase corrisponde alla ricerca.
          </div>
        ) : (
          filteredSegments.map((seg) => {
            const isActive = seg.id === activeSegmentId;
            return (
              <div
                key={seg.id}
                ref={isActive ? activeRowRef : null}
                className={`group flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 transition-colors ${
                  isActive ? 'bg-blue-50/75' : 'hover:bg-slate-50/80'
                }`}
              >
                {/* Play + Index */}
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPlaySegment(seg)}
                    title={isActive && isPlaying ? 'Metti in pausa' : 'Riproduci questa frase'}
                    className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                      isActive && isPlaying
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : isActive
                        ? 'bg-blue-50 border-blue-200 text-blue-700'
                        : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {isActive && isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                  </button>
                  <span className="w-6 text-xs font-mono tabular-nums text-slate-400 text-right">
                    {seg.index}
                  </span>
                </div>

                {/* Transcript Text */}
                <div
                  onClick={() => onPlaySegment(seg)}
                  className="flex-1 min-w-0 cursor-pointer"
                >
                  <p
                    className={`text-base leading-snug break-words ${
                      isActive ? 'font-semibold text-slate-900' : 'text-slate-800'
                    }`}
                  >
                    {seg.text}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums">
                    <span>{seg.syllables} sillabe</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {seg.confidence === 'pause-snapped'
                        ? 'Agganciato a pausa'
                        : seg.confidence === 'manual'
                        ? 'Regolato manualmente'
                        : 'Stima sillabica'}
                    </span>
                  </div>
                </div>

                {/* Timecode Nudge Controls */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <div className="flex items-center border border-slate-200 rounded-md bg-white">
                    <button
                      type="button"
                      onClick={() => onAdjustSegmentTime(seg.id, 'start', -0.1)}
                      title="Anticipa inizio di 0.1s"
                      className="px-1.5 py-1 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="px-2 py-0.5 text-xs font-mono tabular-nums text-slate-700 border-x border-slate-100">
                      {formatDisplayTime(seg.start)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjustSegmentTime(seg.id, 'start', 0.1)}
                      title="Posticipa inizio di 0.1s"
                      className="px-1.5 py-1 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>

                  <span className="text-xs text-slate-400">–</span>

                  <div className="flex items-center border border-slate-200 rounded-md bg-white">
                    <button
                      type="button"
                      onClick={() => onAdjustSegmentTime(seg.id, 'end', -0.1)}
                      title="Anticipa fine di 0.1s"
                      className="px-1.5 py-1 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="px-2 py-0.5 text-xs font-mono tabular-nums text-slate-700 border-x border-slate-100">
                      {formatDisplayTime(seg.end)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAdjustSegmentTime(seg.id, 'end', 0.1)}
                      title="Posticipa fine di 0.1s"
                      className="px-1.5 py-1 text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
