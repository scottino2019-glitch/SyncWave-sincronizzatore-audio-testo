import React, { useRef, useState } from 'react';
import { Upload, FileText, Scissors, RotateCcw } from 'lucide-react';
import { AlignmentMode, AlignmentOptions, PresetProfile } from '../types/sync';
import { ScriptSummary } from '../utils/textParser';
import { formatClock } from '../utils/exporters';

interface CalibrationSidebarProps {
  audioFileName: string | null;
  audioDuration: number;
  detectedPauseCount: number;
  isDecoding: boolean;
  audioError: string | null;
  rawTranscript: string;
  lineCount: number;
  scriptSummary: ScriptSummary;
  options: AlignmentOptions;
  activePreset: PresetProfile | 'custom';
  onAudioFileSelected: (file: File) => void;
  onTranscriptChange: (text: string) => void;
  onSplitPunctuation: () => void;
  onSelectPreset: (preset: PresetProfile) => void;
  onOptionsChange: (partial: Partial<AlignmentOptions>) => void;
  onForceRealign: () => void;
  onLoadDemo: (lang: 'zh' | 'ko') => void;
}

export const CalibrationSidebar: React.FC<CalibrationSidebarProps> = ({
  audioFileName,
  audioDuration,
  detectedPauseCount,
  isDecoding,
  audioError,
  rawTranscript,
  lineCount,
  scriptSummary,
  options,
  activePreset,
  onAudioFileSelected,
  onTranscriptChange,
  onSplitPunctuation,
  onSelectPreset,
  onOptionsChange,
  onForceRealign,
  onLoadDemo,
}) => {
  const audioInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onAudioFileSelected(file);
  };

  const handleTxtUpload = async (file: File) => {
    const content = await file.text();
    onTranscriptChange(content);
  };

  return (
    <aside id="sorgente" className="w-full lg:w-[370px] shrink-0 space-y-5">
      {/* 01. Audio Source */}
      <section className="border border-slate-200 rounded-lg bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            1. File audio MP3
          </h2>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => onLoadDemo('zh')}
              className="text-blue-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Demo ZH
            </button>
            <span className="text-slate-300" aria-hidden="true">/</span>
            <button
              type="button"
              onClick={() => onLoadDemo('ko')}
              className="text-blue-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Demo KO
            </button>
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDrop}
          onClick={() => audioInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              audioInputRef.current?.click();
            }
          }}
          className={`flex flex-col items-center justify-center rounded-md border border-dashed px-4 py-5 text-center transition-colors cursor-pointer ${
            isDraggingOver
              ? 'border-blue-600 bg-blue-50/60'
              : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50'
          }`}
        >
          <Upload className="h-5 w-5 text-slate-500 mb-2" />
          <p className="text-xs font-medium text-slate-800">
            {isDecoding
              ? 'Decodifica audio in corso...'
              : audioFileName
              ? audioFileName
              : 'Trascina qui un file MP3 o clicca per scegliere'}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {audioFileName && audioDuration > 0
              ? `${formatClock(audioDuration)} · ${detectedPauseCount} pause rilevate`
              : 'MP3, WAV, M4A, OGG · Elaborazione locale nel browser'}
          </p>
        </div>

        <input
          ref={audioInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.aac"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onAudioFileSelected(f);
            e.target.value = '';
          }}
        />

        {audioError && (
          <p className="text-xs text-red-600" role="alert">
            {audioError}
          </p>
        )}
      </section>

      {/* 02. Transcript Input */}
      <section className="border border-slate-200 rounded-lg bg-white p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            2. Trascrizione (1 frase per riga)
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onSplitPunctuation}
              disabled={!rawTranscript.trim()}
              title="Divide automaticamente un testo continuo in una frase per riga usando la punteggiatura cinese, coreana o latina"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Scissors className="h-3.5 w-3.5" />
              Dividi frasi
            </button>
            <button
              type="button"
              onClick={() => textInputRef.current?.click()}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" />
              Carica .txt
            </button>
          </div>
        </div>

        <input
          ref={textInputRef}
          type="file"
          accept=".txt,.srt,.vtt,text/plain"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleTxtUpload(f);
            e.target.value = '';
          }}
        />

        <textarea
          value={rawTranscript}
          onChange={(e) => onTranscriptChange(e.target.value)}
          rows={8}
          placeholder={'Incolla qui la trascrizione in cinese, coreano o altra lingua (una frase per riga)...\n\nEsempio:\n你好，欢迎来到今天的课程。\n안녕하세요, 오늘의 연습입니다.'}
          className="w-full rounded-md border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none resize-y"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
          <span>
            {lineCount} {lineCount === 1 ? 'frase' : 'frasi'} · {scriptSummary.totalSyllables} sillabe
          </span>
          <span>{scriptSummary.label}</span>
        </div>
      </section>

      {/* 03. Non-AI Alignment Parameters */}
      <section className="border border-slate-200 rounded-lg bg-white p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            3. Calibrazione senza AI
          </h2>
          <button
            type="button"
            onClick={onForceRealign}
            disabled={!audioFileName || lineCount === 0}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Ricalcola
          </button>
        </div>

        {/* Presets */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700">Profilo audio</span>
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'dialogue', label: 'Dialogo' },
                { id: 'continuous', label: 'Continuo' },
                { id: 'audiobook', label: 'Lettura' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPreset(p.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activePreset === p.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Mode */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700">Algoritmo di allineamento</span>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: 'vad-dp', label: 'Pause + Sillabe' },
                { id: 'active-syllable', label: 'Solo Sillabe' },
              ] as Array<{ id: AlignmentMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onOptionsChange({ mode: m.id })}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  options.mode === m.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Sliders */}
        <div className="space-y-3 pt-1">
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="silence-threshold" className="text-slate-700">
                Soglia silenzio
              </label>
              <span className="font-mono tabular-nums text-slate-600">
                {options.silenceThresholdDb} dB
              </span>
            </div>
            <input
              id="silence-threshold"
              type="range"
              min={-42}
              max={-14}
              step={1}
              value={options.silenceThresholdDb}
              onChange={(e) =>
                onOptionsChange({ silenceThresholdDb: Number(e.target.value) })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="min-pause" className="text-slate-700">
                Durata minima pausa
              </label>
              <span className="font-mono tabular-nums text-slate-600">
                {options.minPauseMs} ms
              </span>
            </div>
            <input
              id="min-pause"
              type="range"
              min={100}
              max={900}
              step={20}
              value={options.minPauseMs}
              onChange={(e) =>
                onOptionsChange({ minPauseMs: Number(e.target.value) })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="punct-weight" className="text-slate-700">
                Peso punteggiatura
              </label>
              <span className="font-mono tabular-nums text-slate-600">
                +{options.punctuationPauseWeight.toFixed(1)} sill.
              </span>
            </div>
            <input
              id="punct-weight"
              type="range"
              min={0}
              max={4}
              step={0.2}
              value={options.punctuationPauseWeight}
              onChange={(e) =>
                onOptionsChange({ punctuationPauseWeight: Number(e.target.value) })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
        </div>

        {/* Global Offset Shift */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-700 font-medium">Spostamento globale</span>
            <span className="font-mono tabular-nums text-slate-600">
              {options.globalOffsetMs > 0 ? `+${options.globalOffsetMs}` : options.globalOffsetMs} ms
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {[-200, -50, 0, 50, 200].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() =>
                  onOptionsChange({
                    globalOffsetMs: delta === 0 ? 0 : options.globalOffsetMs + delta,
                  })
                }
                className="px-1.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 rounded bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                {delta === 0 ? 'Reset' : delta > 0 ? `+${delta}` : delta}
              </button>
            ))}
          </div>
        </div>
      </section>
    </aside>
  );
};
