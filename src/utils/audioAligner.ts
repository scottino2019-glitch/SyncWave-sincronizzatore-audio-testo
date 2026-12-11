import {
  AlignmentOptions,
  AlignmentResult,
  AudioAnalysis,
  SilenceRegion,
  SpeechSegment,
  SyncSegment,
} from '../types/sync';
import { analyzeLineMetrics } from './textParser';

const FRAME_STEP_SEC = 0.01; // 10ms resolution (100 frames/sec)
const WAVEFORM_BARS = 900;

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

export function analyzeAudioBuffer(buffer: AudioBuffer): AudioAnalysis {
  const numChannels = buffer.numberOfChannels;
  const length = buffer.length;
  const sampleRate = buffer.sampleRate;
  const duration = buffer.duration;

  // Mix down to mono
  const mono = new Float32Array(length);
  for (let ch = 0; ch < numChannels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i] / numChannels;
    }
  }

  // Compute 10ms RMS energy frames
  const samplesPerFrame = Math.max(1, Math.floor(sampleRate * FRAME_STEP_SEC));
  const numFrames = Math.max(1, Math.ceil(length / samplesPerFrame));
  const rawRms = new Float32Array(numFrames);
  const nonZeroRms: number[] = [];

  for (let f = 0; f < numFrames; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(length, start + samplesPerFrame);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      const s = mono[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    rawRms[f] = rms;
    if (rms > 1e-6) {
      nonZeroRms.push(rms);
    }
  }

  // Smooth with a 3-frame triangular kernel [0.25, 0.5, 0.25]
  const smoothed = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const prev = f > 0 ? rawRms[f - 1] : rawRms[f];
    const curr = rawRms[f];
    const next = f < numFrames - 1 ? rawRms[f + 1] : rawRms[f];
    smoothed[f] = 0.25 * prev + 0.5 * curr + 0.25 * next;
  }

  // Normalize by 99.5th percentile so isolated pops do not compress speech energy
  const refPeak = Math.max(1e-5, percentile(nonZeroRms, 99.5));
  const rmsFrames = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    rmsFrames[f] = Math.min(1, smoothed[f] / refPeak);
  }

  // Compute waveform peaks for canvas visualization
  const waveformPeaks: number[] = new Array(WAVEFORM_BARS).fill(0);
  const samplesPerBar = Math.max(1, Math.floor(length / WAVEFORM_BARS));
  for (let b = 0; b < WAVEFORM_BARS; b++) {
    const start = b * samplesPerBar;
    const end = Math.min(length, start + samplesPerBar);
    let maxAbs = 0;
    // Stride inside huge buckets for instant computation on long MP3s
    const step = Math.max(1, Math.floor((end - start) / 120));
    for (let i = start; i < end; i += step) {
      const abs = Math.abs(mono[i]);
      if (abs > maxAbs) maxAbs = abs;
    }
    waveformPeaks[b] = maxAbs;
  }

  const maxBar = Math.max(1e-5, ...waveformPeaks);
  for (let b = 0; b < WAVEFORM_BARS; b++) {
    waveformPeaks[b] = Math.min(1, waveformPeaks[b] / maxBar);
  }

  return {
    duration,
    sampleRate,
    frameStepSec: FRAME_STEP_SEC,
    rmsFrames,
    waveformPeaks,
  };
}

export function detectVadSegments(
  analysis: AudioAnalysis,
  silenceThresholdDb: number,
  minPauseMs: number
): { speechSegments: SpeechSegment[]; silenceRegions: SilenceRegion[]; isSpeechMask: Uint8Array } {
  const { rmsFrames, frameStepSec, duration } = analysis;
  const n = rmsFrames.length;

  // Convert dB threshold (e.g. -28 dB) to linear amplitude ratio
  const linearThreshold = Math.pow(10, silenceThresholdDb / 20);
  const nonZero: number[] = [];
  for (let i = 0; i < n; i++) {
    if (rmsFrames[i] > 1e-4) nonZero.push(rmsFrames[i]);
  }
  const noiseFloor = percentile(nonZero, 10);
  const effectiveThreshold = Math.min(0.45, Math.max(linearThreshold, noiseFloor * 1.15));

  const rawSpeech = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    rawSpeech[i] = rmsFrames[i] >= effectiveThreshold ? 1 : 0;
  }

  // Bridge silence gaps shorter than minPauseMs
  const minPauseFrames = Math.max(2, Math.round(minPauseMs / (frameStepSec * 1000)));
  const bridged = new Uint8Array(rawSpeech);
  let i = 0;
  while (i < n) {
    if (bridged[i] === 0) {
      let j = i;
      while (j < n && bridged[j] === 0) j++;
      const gapLen = j - i;
      // Only bridge if flanked by speech and shorter than minPauseFrames
      if (i > 0 && j < n && gapLen < minPauseFrames) {
        for (let k = i; k < j; k++) bridged[k] = 1;
      }
      i = j;
    } else {
      i++;
    }
  }

  // Remove isolated micro-blips shorter than 70ms (7 frames)
  const minSpeechFrames = 7;
  i = 0;
  while (i < n) {
    if (bridged[i] === 1) {
      let j = i;
      while (j < n && bridged[j] === 1) j++;
      if (j - i < minSpeechFrames) {
        for (let k = i; k < j; k++) bridged[k] = 0;
      }
      i = j;
    } else {
      i++;
    }
  }

  const speechSegments: SpeechSegment[] = [];
  const silenceRegions: SilenceRegion[] = [];

  i = 0;
  while (i < n) {
    const val = bridged[i];
    let j = i;
    while (j < n && bridged[j] === val) j++;
    const start = i * frameStepSec;
    const end = Math.min(duration, j * frameStepSec);
    if (val === 1) {
      speechSegments.push({ start, end, activeDuration: Math.max(0.01, end - start) });
    } else {
      silenceRegions.push({ start, end });
    }
    i = j;
  }

  return { speechSegments, silenceRegions, isSpeechMask: bridged };
}

function mergeClosestSpeechSegments(segments: SpeechSegment[], maxCount: number): SpeechSegment[] {
  const current = [...segments];
  while (current.length > maxCount && current.length > 1) {
    let minGapIdx = 0;
    let minGap = Infinity;
    for (let i = 0; i < current.length - 1; i++) {
      const gap = current[i + 1].start - current[i].end;
      if (gap < minGap) {
        minGap = gap;
        minGapIdx = i;
      }
    }
    const left = current[minGapIdx];
    const right = current[minGapIdx + 1];
    current.splice(minGapIdx, 2, {
      start: left.start,
      end: right.end,
      activeDuration: left.activeDuration + right.activeDuration,
    });
  }
  return current;
}

function runDpSegmentPartition(
  speechSegments: SpeechSegment[],
  textShares: number[]
): Array<{ startSeg: number; endSeg: number }> {
  const M = speechSegments.length;
  const N = textShares.length;

  const prefixActive = new Float64Array(M + 1);
  for (let i = 0; i < M; i++) {
    prefixActive[i + 1] = prefixActive[i] + speechSegments[i].activeDuration;
  }
  const totalActive = Math.max(1e-5, prefixActive[M]);

  const prefixText = new Float64Array(N + 1);
  for (let i = 0; i < N; i++) {
    prefixText[i + 1] = prefixText[i] + textShares[i];
  }

  // dp[i][j] = min cost to align first i lines to first j speech segments
  const INF = 1e12;
  const dp: Float64Array[] = Array.from({ length: N + 1 }, () => new Float64Array(M + 1).fill(INF));
  const back: Int32Array[] = Array.from({ length: N + 1 }, () => new Int32Array(M + 1).fill(-1));
  dp[0][0] = 0;

  for (let i = 1; i <= N; i++) {
    const targetShare = textShares[i - 1];
    const expectedCumPos = prefixText[i] * M;
    const windowRadius = Math.max(24, Math.ceil(M * 0.35));
    const jMin = Math.max(i, Math.floor(expectedCumPos - windowRadius));
    const jMax = Math.min(M - (N - i), Math.ceil(expectedCumPos + windowRadius));

    for (let j = i; j <= M - (N - i); j++) {
      // Keep strict bounds if outside window unless needed
      if (j < jMin && i < N) continue;
      if (j > jMax && i < N) continue;

      let bestCost = INF;
      let bestPrev = -1;

      const kStart = Math.max(i - 1, j - Math.max(16, Math.ceil((M / N) * 4)));
      for (let k = kStart; k < j; k++) {
        if (dp[i - 1][k] >= INF) continue;
        const segDur = prefixActive[j] - prefixActive[k];
        const segShare = segDur / totalActive;
        const diff = segShare - targetShare;
        const relErr = (diff * diff) / Math.max(targetShare, 0.008);
        // Mild penalty for merging wide silence gaps inside a single line
        const spanGap =
          speechSegments[j - 1].end -
          speechSegments[k].start -
          segDur;
        const gapPenalty = spanGap * 0.015;

        const cost = dp[i - 1][k] + relErr + gapPenalty;
        if (cost < bestCost) {
          bestCost = cost;
          bestPrev = k;
        }
      }

      dp[i][j] = bestCost;
      back[i][j] = bestPrev;
    }
  }

  // Fallback check if window pruning missed final state
  if (back[N][M] === -1) {
    // Unpruned fallback
    for (let i = 1; i <= N; i++) {
      dp[i].fill(INF);
      back[i].fill(-1);
      const targetShare = textShares[i - 1];
      for (let j = i; j <= M - (N - i); j++) {
        for (let k = i - 1; k < j; k++) {
          if (dp[i - 1][k] >= INF) continue;
          const segDur = prefixActive[j] - prefixActive[k];
          const segShare = segDur / totalActive;
          const diff = segShare - targetShare;
          const cost = dp[i - 1][k] + (diff * diff) / Math.max(targetShare, 0.008);
          if (cost < dp[i][j]) {
            dp[i][j] = cost;
            back[i][j] = k;
          }
        }
      }
    }
  }

  const groups: Array<{ startSeg: number; endSeg: number }> = new Array(N);
  let curJ = M;
  for (let i = N; i >= 1; i--) {
    const prevK = back[i][curJ];
    groups[i - 1] = { startSeg: Math.max(0, prevK), endSeg: curJ - 1 };
    curJ = prevK;
  }

  return groups;
}

export function alignTranscript(
  rawLines: string[],
  analysis: AudioAnalysis,
  options: AlignmentOptions
): AlignmentResult {
  const metrics = rawLines
    .map((line) => analyzeLineMetrics(line, options.punctuationPauseWeight))
    .filter((m) => m.text.length > 0);

  if (metrics.length === 0) {
    return {
      segments: [],
      speechSegments: [],
      silenceRegions: [],
      totalSyllables: 0,
      activeSpeechSeconds: 0,
    };
  }

  const { speechSegments: rawSpeechSegments, silenceRegions, isSpeechMask } = detectVadSegments(
    analysis,
    options.silenceThresholdDb,
    options.minPauseMs
  );

  const totalWeight = metrics.reduce((acc, m) => acc + m.weight, 0);
  const totalSyllables = metrics.reduce((acc, m) => acc + m.syllables, 0);
  const textShares = metrics.map((m) => m.weight / Math.max(1, totalWeight));

  const activeSpeechSeconds = rawSpeechSegments.reduce((acc, s) => acc + s.activeDuration, 0);
  const { duration, frameStepSec, rmsFrames } = analysis;
  const N = metrics.length;

  let segments: SyncSegment[] = [];

  if (rawSpeechSegments.length === 0) {
    // Purely silent or unmeasurable audio: linear distribution
    let cursor = 0;
    segments = metrics.map((m, idx) => {
      const segDur = textShares[idx] * duration;
      const start = cursor;
      const end = idx === N - 1 ? duration : Math.min(duration, cursor + segDur);
      cursor = end;
      return {
        id: `seg-${idx}`,
        index: idx + 1,
        text: m.text,
        syllables: m.syllables,
        weight: m.weight,
        start,
        end,
        confidence: 'syllable-estimated',
      };
    });
  } else if (options.mode === 'vad-dp' && rawSpeechSegments.length >= N) {
    // Case A: Enough pauses detected -> Dynamic Programming alignment onto real speech islands
    const maxSegmentsForDp = Math.max(N * 2 + 20, 180);
    const dpSegments =
      rawSpeechSegments.length > maxSegmentsForDp
        ? mergeClosestSpeechSegments(rawSpeechSegments, maxSegmentsForDp)
        : rawSpeechSegments;

    const groups = runDpSegmentPartition(dpSegments, textShares);

    segments = groups.map((g, idx) => {
      const firstSeg = dpSegments[g.startSeg];
      const lastSeg = dpSegments[g.endSeg];
      // Add subtle natural breath padding into adjacent silence
      const prevEnd = idx > 0 ? dpSegments[groups[idx - 1].endSeg].end : 0;
      const nextStart =
        idx < N - 1 ? dpSegments[groups[idx + 1].startSeg].start : duration;

      const padStart = Math.min(0.05, Math.max(0, (firstSeg.start - prevEnd) * 0.35));
      const padEnd = Math.min(0.08, Math.max(0, (nextStart - lastSeg.end) * 0.4));

      return {
        id: `seg-${idx}`,
        index: idx + 1,
        text: metrics[idx].text,
        syllables: metrics[idx].syllables,
        weight: metrics[idx].weight,
        start: Math.max(0, firstSeg.start - padStart),
        end: Math.min(duration, lastSeg.end + padEnd),
        confidence: 'pause-snapped',
      };
    });
  } else {
    // Case B: Fewer pauses than lines, OR active-syllable mode
    // Build cumulative active-speech curve so silence gaps are skipped/compressed
    const numFrames = rmsFrames.length;
    const cumCurve = new Float64Array(numFrames + 1);
    for (let f = 0; f < numFrames; f++) {
      cumCurve[f + 1] = cumCurve[f] + (isSpeechMask[f] === 1 ? 1.0 : 0.02);
    }
    const totalCurve = Math.max(1e-5, cumCurve[numFrames]);

    const firstSpeechStart = rawSpeechSegments[0].start;
    const lastSpeechEnd = rawSpeechSegments[rawSpeechSegments.length - 1].end;

    const startFrameBound = Math.floor(firstSpeechStart / frameStepSec);
    const endFrameBound = Math.min(numFrames, Math.ceil(lastSpeechEnd / frameStepSec));
    const curveStart = cumCurve[startFrameBound];
    const curveSpan = Math.max(1e-5, cumCurve[endFrameBound] - curveStart);

    const boundaries: number[] = new Array(N + 1);
    const snappedFlags: boolean[] = new Array(N + 1).fill(false);
    boundaries[0] = Math.max(0, firstSpeechStart - 0.04);
    snappedFlags[0] = true;
    boundaries[N] = Math.min(duration, lastSpeechEnd + 0.06);
    snappedFlags[N] = true;

    let cumTextShare = 0;
    for (let k = 1; k < N; k++) {
      cumTextShare += textShares[k - 1];
      const targetCurveVal = curveStart + cumTextShare * curveSpan;

      // Binary search frame for targetCurveVal
      let lo = startFrameBound;
      let hi = endFrameBound;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cumCurve[mid] < targetCurveVal) lo = mid + 1;
        else hi = mid;
      }
      const predTime = lo * frameStepSec;

      if (options.mode === 'vad-dp') {
        // Snap to nearby silence region midpoint or deep energy valley within ±0.65s
        let bestSnapTime = predTime;
        let didSnap = false;

        // 1. Check silence gaps first
        let bestGapDist = 0.65;
        for (const gap of silenceRegions) {
          const midGap = (gap.start + gap.end) / 2;
          // Ignore leading/trailing outer silences
          if (midGap <= firstSpeechStart || midGap >= lastSpeechEnd) continue;
          const dist = Math.abs(midGap - predTime);
          if (dist < bestGapDist) {
            bestGapDist = dist;
            bestSnapTime = midGap;
            didSnap = true;
          }
        }

        // 2. Otherwise search for a local energy dip within ±0.45s
        if (!didSnap) {
          const searchRadius = 45; // 450ms
          const fMin = Math.max(startFrameBound + 5, lo - searchRadius);
          const fMax = Math.min(endFrameBound - 5, lo + searchRadius);

          let localSum = 0;
          for (let f = fMin; f <= fMax; f++) localSum += rmsFrames[f];
          const localAvg = localSum / Math.max(1, fMax - fMin + 1);

          let bestScore = Infinity;
          let bestFrame = lo;
          for (let f = fMin; f <= fMax; f++) {
            const distPenalty = Math.abs(f - lo) * 0.004;
            const score = rmsFrames[f] + distPenalty;
            if (score < bestScore) {
              bestScore = score;
              bestFrame = f;
            }
          }
          if (rmsFrames[bestFrame] < localAvg * 0.45) {
            bestSnapTime = bestFrame * frameStepSec;
            didSnap = true;
          }
        }

        // Keep strictly monotonic
        const prevMin = boundaries[k - 1] + 0.08;
        const maxAllowed = boundaries[N] - (N - k) * 0.08;
        boundaries[k] = Math.min(maxAllowed, Math.max(prevMin, bestSnapTime));
        snappedFlags[k] = didSnap;
      } else {
        const prevMin = boundaries[k - 1] + 0.08;
        const maxAllowed = boundaries[N] - (N - k) * 0.08;
        boundaries[k] = Math.min(maxAllowed, Math.max(prevMin, predTime));
      }
    }

    // Also trim internal leading/trailing silence inside active-syllable chunks if mode === 'vad-dp'
    segments = metrics.map((m, idx) => {
      let start = boundaries[idx];
      let end = boundaries[idx + 1];
      if (options.mode === 'vad-dp') {
        const sFrame = Math.max(0, Math.floor(start / frameStepSec));
        const eFrame = Math.min(numFrames - 1, Math.ceil(end / frameStepSec));
        let firstActive = sFrame;
        while (firstActive < eFrame - 5 && isSpeechMask[firstActive] === 0) firstActive++;
        let lastActive = eFrame;
        while (lastActive > firstActive + 5 && isSpeechMask[lastActive] === 0) lastActive--;

        if (isSpeechMask[firstActive] === 1) {
          start = Math.max(start, firstActive * frameStepSec - 0.03);
        }
        if (isSpeechMask[lastActive] === 1) {
          end = Math.min(end, lastActive * frameStepSec + 0.05);
        }
      }

      return {
        id: `seg-${idx}`,
        index: idx + 1,
        text: m.text,
        syllables: m.syllables,
        weight: m.weight,
        start,
        end: Math.max(start + 0.06, end),
        confidence:
          snappedFlags[idx] || snappedFlags[idx + 1]
            ? 'pause-snapped'
            : 'syllable-estimated',
      };
    });

    // Suppress unused variable warning for totalCurve
    void totalCurve;
  }

  // Apply global offset (ms) cleanly while preserving order & bounds
  const offsetSec = options.globalOffsetMs / 1000;
  if (offsetSec !== 0) {
    segments = segments.map((seg, i) => {
      const start = Math.max(0, Math.min(duration - 0.05, seg.start + offsetSec));
      const nextFloor = i === 0 ? start : Math.max(start, segments[i - 1].start);
      const end = Math.max(nextFloor + 0.05, Math.min(duration, seg.end + offsetSec));
      return { ...seg, start: nextFloor, end };
    });
  }

  return {
    segments,
    speechSegments: rawSpeechSegments,
    silenceRegions,
    totalSyllables,
    activeSpeechSeconds,
  };
}
