import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  ChevronLeft,
  ChevronRight,
  SkipBack,
  SkipForward,
  Download,
  Copy,
  Check,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AlignmentOptions,
  AudioAnalysis,
  PresetProfile,
  SyncSegment,
} from './types/sync';
import { analyzeAudioBuffer, alignTranscript } from './utils/audioAligner';
import {
  detectTranscriptScript,
  parseTranscriptLines,
  splitTranscriptByPunctuation,
} from './utils/textParser';
import {
  downloadFile,
  exportToJSON,
  exportToLRC,
  exportToSRT,
  exportToTXT,
  exportToVTT,
  formatClock,
} from './utils/exporters';
import { createDemoAudioFile } from './utils/demoAudio';
import { WaveformCanvas } from './components/WaveformCanvas';
import { TranscriptTable } from './components/TranscriptTable';
import { CalibrationSidebar } from './components/CalibrationSidebar';

const PRESETS: Record<PresetProfile, Partial<AlignmentOptions>> = {
  dialogue: {
    mode: 'vad-dp',
    silenceThresholdDb: -28,
    minPauseMs: 260,
    punctuationPauseWeight: 1.8,
  },
  continuous: {
    mode: 'vad-dp',
    silenceThresholdDb: -32,
    minPauseMs: 140,
    punctuationPauseWeight: 1.2,
  },
  audiobook: {
    mode: 'vad-dp',
    silenceThresholdDb: -26,
    minPauseMs: 360,
    punctuationPauseWeight: 2.2,
  },
};

export default function App() {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioAnalysis, setAudioAnalysis] = useState<AudioAnalysis | null>(null);
  const [isDecoding, setIsDecoding] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [rawTranscript, setRawTranscript] = useState('');
  const [activePreset, setActivePreset] = useState<PresetProfile | 'custom'>('dialogue');
  const [options, setOptions] = useState<AlignmentOptions>({
    mode: 'vad-dp',
    silenceThresholdDb: -28,
    minPauseMs: 260,
    punctuationPauseWeight: 1.8,
    globalOffsetMs: 0,
  });

  // Manual edits override auto-aligned timestamps until user clicks "Ricalcola" or changes parameters
  const [manualSegments, setManualSegments] = useState<SyncSegment[] | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(0.75);
  const [playbackBehavior, setPlaybackBehavior] = useState<'stop-each' | 'continuous' | 'loop-line'>('stop-each');
  const [autoScroll, setAutoScroll] = useState(true);
  const [viewMode, setViewMode] = useState<'table' | 'karaoke'>('table');
  const [zoom, setZoom] = useState(1);
  const [copiedSrt, setCopiedSrt] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const phraseTargetRef = useRef<{ id: string; start: number; end: number } | null>(null);

  // Clean up object URL on unmount or replace
  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const parsedLines = useMemo(() => parseTranscriptLines(rawTranscript), [rawTranscript]);
  const scriptSummary = useMemo(() => detectTranscriptScript(rawTranscript), [rawTranscript]);

  const alignmentResult = useMemo(() => {
    if (!audioAnalysis || parsedLines.length === 0) {
      return null;
    }
    return alignTranscript(parsedLines, audioAnalysis, options);
  }, [audioAnalysis, parsedLines, options]);

  const displaySegments = manualSegments ?? alignmentResult?.segments ?? [];

  const activeSegment = useMemo(() => {
    if (displaySegments.length === 0) return null;
    return (
      displaySegments.find((s) => currentTime >= s.start && currentTime < s.end) ??
      null
    );
  }, [displaySegments, currentTime]);

  const activeSegmentId = activeSegment?.id ?? null;

  // Decode uploaded MP3 / audio file via Web Audio API
  const handleAudioFileSelected = useCallback(
    async (file: File) => {
      setAudioError(null);
      setIsDecoding(true);
      setIsPlaying(false);
      setCurrentTime(0);
      setManualSegments(null);

      try {
        const arrayBuf = await file.arrayBuffer();
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        try {
          const decoded = await ctx.decodeAudioData(arrayBuf);
          const analysis = analyzeAudioBuffer(decoded);
          const nextUrl = URL.createObjectURL(file);
          setAudioUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
          setAudioFileName(file.name);
          setAudioAnalysis(analysis);
        } finally {
          await ctx.close();
        }
      } catch {
        setAudioError(
          'Impossibile decodificare questo file audio. Verifica che sia un MP3, WAV, M4A o OGG valido.'
        );
      } finally {
        setIsDecoding(false);
      }
    },
    []
  );

  // Built-in deterministic CJK demo loader (zero AI, zero external URLs)
  const handleLoadDemo = useCallback(async (lang: 'zh' | 'ko') => {
    setAudioError(null);
    setIsDecoding(true);
    setIsPlaying(false);
    setCurrentTime(0);
    setManualSegments(null);

    try {
      const { blob, audioBuffer, preset } = await createDemoAudioFile(lang);
      const analysis = analyzeAudioBuffer(audioBuffer);
      const nextUrl = URL.createObjectURL(blob);
      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
      setAudioFileName(preset.fileName);
      setAudioAnalysis(analysis);
      setRawTranscript(preset.transcript);
      setActivePreset('dialogue');
      setOptions({
        mode: 'vad-dp',
        silenceThresholdDb: -28,
        minPauseMs: 260,
        punctuationPauseWeight: 1.8,
        globalOffsetMs: 0,
      });
    } catch {
      setAudioError('Errore durante la generazione della traccia dimostrativa.');
    } finally {
      setIsDecoding(false);
    }
  }, []);

  // Sync HTMLAudioElement playback rate
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, audioUrl]);

  // Smooth 60fps playhead loop & phrase-stop / loop enforcement
  useEffect(() => {
    let rafId = 0;
    const tick = () => {
      const el = audioRef.current;
      if (el && !el.paused) {
        const t = el.currentTime;
        const target = phraseTargetRef.current;

        if (playbackBehavior === 'loop-line' && target) {
          if (t >= target.end) {
            el.currentTime = target.start;
            setCurrentTime(target.start);
          } else {
            setCurrentTime(t);
          }
        } else if (playbackBehavior === 'stop-each' && target) {
          if (t >= target.end) {
            el.pause();
            const holdTime = Math.max(target.start, target.end - 0.02);
            el.currentTime = holdTime;
            setCurrentTime(holdTime);
            return;
          }
          setCurrentTime(t);
        } else {
          setCurrentTime(t);
        }
        rafId = requestAnimationFrame(tick);
      }
    };
    if (isPlaying) {
      rafId = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackBehavior]);

  // Keep phrase target synced to active segment
  useEffect(() => {
    if (activeSegment) {
      phraseTargetRef.current = {
        id: activeSegment.id,
        start: activeSegment.start,
        end: activeSegment.end,
      };
    }
  }, [activeSegment]);

  const stopPlayback = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    setCurrentTime(0);
    if (displaySegments.length > 0) {
      const first = displaySegments[0];
      phraseTargetRef.current = { id: first.id, start: first.start, end: first.end };
    }
  }, [displaySegments]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      if (playbackBehavior === 'stop-each' && displaySegments.length > 0) {
        const cur =
          displaySegments.find((s) => el.currentTime >= s.start && el.currentTime < s.end - 0.04) ??
          displaySegments.find((s) => s.start >= el.currentTime - 0.05) ??
          displaySegments[0];
        if (cur) {
          phraseTargetRef.current = { id: cur.id, start: cur.start, end: cur.end };
          if (el.currentTime < cur.start || el.currentTime >= cur.end - 0.04) {
            el.currentTime = cur.start;
            setCurrentTime(cur.start);
          }
        }
      }
      el.playbackRate = playbackRate;
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [audioUrl, playbackBehavior, displaySegments, playbackRate]);

  const seekTo = useCallback(
    (time: number) => {
      const el = audioRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.min(audioAnalysis?.duration ?? 0, time));
      el.currentTime = clamped;
      setCurrentTime(clamped);
      const seg = displaySegments.find((s) => clamped >= s.start && clamped < s.end);
      if (seg) {
        phraseTargetRef.current = { id: seg.id, start: seg.start, end: seg.end };
      }
    },
    [audioAnalysis?.duration, displaySegments]
  );

  const handlePlaySegment = useCallback(
    (seg: SyncSegment) => {
      const el = audioRef.current;
      if (!el) return;
      if (!el.paused && activeSegmentId === seg.id) {
        el.pause();
        return;
      }
      phraseTargetRef.current = { id: seg.id, start: seg.start, end: seg.end };
      el.currentTime = seg.start;
      setCurrentTime(seg.start);
      el.playbackRate = playbackRate;
      el.play().catch(() => {});
    },
    [activeSegmentId, playbackRate]
  );

  const stepSegment = useCallback(
    (direction: -1 | 1) => {
      if (displaySegments.length === 0) return;
      const currentIdx = displaySegments.findIndex((s) => s.id === activeSegmentId);
      const nextIdx =
        currentIdx === -1
          ? direction === 1
            ? 0
            : displaySegments.length - 1
          : Math.max(0, Math.min(displaySegments.length - 1, currentIdx + direction));
      const target = displaySegments[nextIdx];
      if (target) {
        const el = audioRef.current;
        if (!el) return;
        phraseTargetRef.current = { id: target.id, start: target.start, end: target.end };
        el.currentTime = target.start;
        setCurrentTime(target.start);
        el.playbackRate = playbackRate;
        el.play().catch(() => {});
      }
    },
    [displaySegments, activeSegmentId, playbackRate]
  );

  // Keyboard shortcuts when focus is outside inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
      if (!audioUrl) return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        seekTo(currentTime - 2);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        seekTo(currentTime + 2);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        stepSegment(-1);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        stepSegment(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioUrl, togglePlay, seekTo, currentTime, stepSegment]);

  const handleOptionsChange = (partial: Partial<AlignmentOptions>) => {
    setManualSegments(null);
    setActivePreset('custom');
    setOptions((prev) => ({ ...prev, ...partial }));
  };

  const handleSelectPreset = (preset: PresetProfile) => {
    setManualSegments(null);
    setActivePreset(preset);
    setOptions((prev) => ({ ...prev, ...PRESETS[preset] }));
  };

  const handleAdjustSegmentTime = (
    id: string,
    field: 'start' | 'end',
    deltaSec: number
  ) => {
    const base = manualSegments ?? alignmentResult?.segments ?? [];
    const duration = audioAnalysis?.duration ?? Infinity;
    const updated = base.map((seg) => {
      if (seg.id !== id) return seg;
      if (field === 'start') {
        const nextStart = Math.max(0, Math.min(seg.end - 0.05, seg.start + deltaSec));
        return { ...seg, start: nextStart, confidence: 'manual' as const };
      }
      const nextEnd = Math.min(duration, Math.max(seg.start + 0.05, seg.end + deltaSec));
      return { ...seg, end: nextEnd, confidence: 'manual' as const };
    });
    setManualSegments(updated);
  };

  const baseFileStem = (audioFileName ?? 'trascrizione').replace(/\.[^/.]+$/, '');

  const handleExportSRT = () => {
    if (displaySegments.length === 0) return;
    downloadFile(exportToSRT(displaySegments), `${baseFileStem}.srt`, 'text/plain;charset=utf-8');
  };

  const handleCopySRT = async () => {
    if (displaySegments.length === 0) return;
    await navigator.clipboard.writeText(exportToSRT(displaySegments));
    setCopiedSrt(true);
    setTimeout(() => setCopiedSrt(false), 1800);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="mx-auto max-w-[1440px] flex items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single-element Brand wordmark */}
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            SyncWave
          </a>

          {/* Zone 2: Concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#sorgente"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Sorgente
            </a>
            <a
              href="#timeline"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Timeline
            </a>
            <a
              href="#trascrizione"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Trascrizione
            </a>
            <a
              href="#esporta"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Esportazione
            </a>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleExportSRT}
              disabled={displaySegments.length === 0}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              Esporta SRT
            </button>
          </div>
        </div>
      </header>

      {/* Main Workbench */}
      <main id="top" className="mx-auto w-full max-w-[1440px] flex-1 px-6 py-6">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance">
              Sincronizzatore automatico audio e testo senza AI
            </h1>
            <p className="mt-1 text-sm text-slate-600 max-w-2xl">
              Rileva le pause dalla forma d&apos;onda e allinea ogni frase tramite calcolo sillabico (ottimizzato per cinese Hanzi e coreano Hangul).
            </p>
          </div>
          {alignmentResult && audioAnalysis && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 tabular-nums shrink-0">
              <span>{displaySegments.length} frasi</span>
              <span aria-hidden="true">·</span>
              <span>{alignmentResult.totalSyllables} sillabe</span>
              <span aria-hidden="true">·</span>
              <span>
                {alignmentResult.activeSpeechSeconds.toFixed(1)}s parlato attivo
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col lg:flex-row items-start gap-6">
          {/* Left Calibration Sidebar */}
          <CalibrationSidebar
            audioFileName={audioFileName}
            audioDuration={audioAnalysis?.duration ?? 0}
            detectedPauseCount={alignmentResult?.silenceRegions.length ?? 0}
            isDecoding={isDecoding}
            audioError={audioError}
            rawTranscript={rawTranscript}
            lineCount={parsedLines.length}
            scriptSummary={scriptSummary}
            options={options}
            activePreset={activePreset}
            onAudioFileSelected={handleAudioFileSelected}
            onTranscriptChange={(text) => {
              setManualSegments(null);
              setRawTranscript(text);
            }}
            onSplitPunctuation={() => {
              setManualSegments(null);
              setRawTranscript((prev) => splitTranscriptByPunctuation(prev));
            }}
            onSelectPreset={handleSelectPreset}
            onOptionsChange={handleOptionsChange}
            onForceRealign={() => setManualSegments(null)}
            onLoadDemo={handleLoadDemo}
          />

          {/* Right Primary Viewport */}
          <div className="flex-1 min-w-0 w-full space-y-5">
            {/* Waveform & Audio Transport (sticky on desktop so Stop/Pause are always reachable) */}
            <section
              id="timeline"
              className="lg:sticky lg:top-[61px] lg:z-10 border border-slate-200 rounded-lg bg-white p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Primary Transport: Play/Pause, Stop, Prev/Next Phrase */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={togglePlay}
                    disabled={!audioUrl}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-3.5 w-3.5 fill-current" />
                        Pausa
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Riproduci
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={stopPlayback}
                    disabled={!audioUrl}
                    title="Ferma e torna all'inizio"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    Ferma
                  </button>

                  <div className="flex items-center border border-slate-200 rounded-md bg-white ml-1">
                    <button
                      type="button"
                      onClick={() => stepSegment(-1)}
                      disabled={displaySegments.length === 0}
                      title="Frase precedente"
                      className="inline-flex items-center gap-0.5 px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      Prec.
                    </button>
                    <button
                      type="button"
                      onClick={() => stepSegment(1)}
                      disabled={displaySegments.length === 0}
                      title="Frase successiva"
                      className="inline-flex items-center gap-0.5 px-2 py-1.5 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-40 border-l border-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Succ.
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="hidden sm:flex items-center gap-1 ml-1">
                    <button
                      type="button"
                      onClick={() => seekTo(currentTime - 2)}
                      disabled={!audioUrl}
                      title="Indietro di 2 secondi"
                      aria-label="Indietro di 2 secondi"
                      className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <SkipBack className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => seekTo(currentTime + 2)}
                      disabled={!audioUrl}
                      title="Avanti di 2 secondi"
                      aria-label="Avanti di 2 secondi"
                      className="p-1.5 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <span className="ml-1.5 text-xs font-mono tabular-nums text-slate-700">
                    {formatClock(currentTime)}{' '}
                    <span className="text-slate-400">
                      / {formatClock(audioAnalysis?.duration ?? 0)}
                    </span>
                  </span>
                </div>

                {/* Phrase Stop Mode, Speed & Zoom */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Playback Stop Behavior */}
                  <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                    {(
                      [
                        { id: 'stop-each', label: 'Ferma per frase' },
                        { id: 'loop-line', label: 'Ripeti' },
                        { id: 'continuous', label: 'Continuo' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setPlaybackBehavior(mode.id)}
                        className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          playbackBehavior === mode.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  {/* Speed Controls including slow speeds */}
                  <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
                    {[0.5, 0.65, 0.75, 0.85, 1, 1.25].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setPlaybackRate(rate)}
                        className={`px-1.5 py-1 text-xs font-mono tabular-nums rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          playbackRate === rate
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center border border-slate-200 rounded-md bg-white">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(1, z / 2))}
                      disabled={zoom <= 1}
                      aria-label="Riduci zoom forma d'onda"
                      className="p-1.5 text-slate-600 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="px-2 text-xs font-mono tabular-nums text-slate-600 border-x border-slate-100">
                      {zoom}x
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(8, z * 2))}
                      disabled={zoom >= 8 || !audioAnalysis}
                      aria-label="Aumenta zoom forma d'onda"
                      className="p-1.5 text-slate-600 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Hidden HTML5 Audio Element */}
              {audioUrl && (
                <audio
                  ref={audioRef}
                  src={audioUrl}
                  onLoadedMetadata={(e) => {
                    e.currentTarget.playbackRate = playbackRate;
                  }}
                  onPlay={(e) => {
                    e.currentTarget.playbackRate = playbackRate;
                    setIsPlaying(true);
                  }}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onTimeUpdate={(e) => {
                    if (!isPlaying) setCurrentTime(e.currentTarget.currentTime);
                  }}
                />
              )}

              {/* Waveform or Empty Timeline Prompt */}
              {audioAnalysis ? (
                <WaveformCanvas
                  peaks={audioAnalysis.waveformPeaks}
                  duration={audioAnalysis.duration}
                  currentTime={currentTime}
                  silenceRegions={alignmentResult?.silenceRegions ?? []}
                  segments={displaySegments}
                  activeSegmentId={activeSegmentId}
                  zoom={zoom}
                  onSeek={seekTo}
                />
              ) : (
                <div className="h-[148px] flex items-center justify-center border border-dashed border-slate-200 rounded-lg bg-slate-50/50 text-xs text-slate-500">
                  La forma d&apos;onda e i marcatori delle pause appariranno qui dopo il caricamento dell&apos;audio.
                </div>
              )}

              {/* Active Line Banner */}
              {activeSegment && (
                <div className="flex items-baseline justify-between gap-4 pt-2 border-t border-slate-100">
                  <p className="text-lg font-medium text-slate-900 truncate">
                    {activeSegment.text}
                  </p>
                  <span className="text-xs font-mono tabular-nums text-blue-600 shrink-0">
                    Frase {activeSegment.index} di {displaySegments.length}
                  </span>
                </div>
              )}
            </section>

            {/* Synchronized Transcript Section */}
            <section id="trascrizione" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      viewMode === 'table'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Lista temporale
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('karaoke')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      viewMode === 'karaoke'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Lettura sincronizzata
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoScroll}
                    onChange={(e) => setAutoScroll(e.target.checked)}
                    className="rounded border-slate-300 accent-blue-600"
                  />
                  Scorrimento automatico
                </label>
              </div>

              <TranscriptTable
                segments={displaySegments}
                activeSegmentId={activeSegmentId}
                isPlaying={isPlaying}
                isDecoding={isDecoding}
                hasAudio={Boolean(audioAnalysis)}
                hasText={parsedLines.length > 0}
                viewMode={viewMode}
                autoScroll={autoScroll}
                onPlaySegment={handlePlaySegment}
                onAdjustSegmentTime={handleAdjustSegmentTime}
                onLoadDemo={handleLoadDemo}
              />
            </section>

            {/* Export Section */}
            <section
              id="esporta"
              className="border border-slate-200 rounded-lg bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Esporta sottotitoli sincronizzati
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Scarica il risultato pronto per lettori video, editor di sottotitoli o app di studio lingue.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySRT}
                  disabled={displaySegments.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  {copiedSrt ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copiato
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copia SRT
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleExportSRT}
                  disabled={displaySegments.length === 0}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Download className="h-3.5 w-3.5" />
                  .SRT
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportToVTT(displaySegments),
                      `${baseFileStem}.vtt`,
                      'text/vtt;charset=utf-8'
                    )
                  }
                  disabled={displaySegments.length === 0}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  .VTT
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportToLRC(displaySegments),
                      `${baseFileStem}.lrc`,
                      'text/plain;charset=utf-8'
                    )
                  }
                  disabled={displaySegments.length === 0}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  .LRC
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportToTXT(displaySegments),
                      `${baseFileStem}.txt`,
                      'text/plain;charset=utf-8'
                    )
                  }
                  disabled={displaySegments.length === 0}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  .TXT
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      exportToJSON(displaySegments),
                      `${baseFileStem}.json`,
                      'application/json;charset=utf-8'
                    )
                  }
                  disabled={displaySegments.length === 0}
                  className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  .JSON
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
