export type AlignmentMode = 'vad-dp' | 'active-syllable';

export type PresetProfile = 'dialogue' | 'continuous' | 'audiobook';

export type LanguageScript = 'zh' | 'ko' | 'mixed' | 'latin';

export interface AudioAnalysis {
  duration: number;
  sampleRate: number;
  frameStepSec: number;
  rmsFrames: Float32Array;
  waveformPeaks: number[];
}

export interface SpeechSegment {
  start: number;
  end: number;
  activeDuration: number;
}

export interface SilenceRegion {
  start: number;
  end: number;
}

export type SegmentConfidence = 'pause-snapped' | 'syllable-estimated' | 'manual';

export interface SyncSegment {
  id: string;
  index: number;
  text: string;
  syllables: number;
  weight: number;
  start: number;
  end: number;
  confidence: SegmentConfidence;
}

export interface AlignmentOptions {
  mode: AlignmentMode;
  silenceThresholdDb: number;
  minPauseMs: number;
  punctuationPauseWeight: number;
  globalOffsetMs: number;
}

export interface AlignmentResult {
  segments: SyncSegment[];
  speechSegments: SpeechSegment[];
  silenceRegions: SilenceRegion[];
  totalSyllables: number;
  activeSpeechSeconds: number;
}
