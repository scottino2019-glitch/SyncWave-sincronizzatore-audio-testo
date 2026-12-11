import { LanguageScript } from '../types/sync';

const HANZI_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g;
const HANGUL_REGEX = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g;
const KANA_REGEX = /[\u3040-\u30ff]/g;
const LATIN_WORD_REGEX = /[a-zA-ZÀ-ÿ]+/g;
const NUMBER_REGEX = /\d+/g;
const SENTENCE_PUNCT_REGEX = /[。！？.!?]/g;
const CLAUSE_PUNCT_REGEX = /[，、；：,;:\-—]/g;

export interface TextLineMetrics {
  text: string;
  syllables: number;
  weight: number;
}

export interface ScriptSummary {
  script: LanguageScript;
  label: string;
  hanziCount: number;
  hangulCount: number;
  totalSyllables: number;
}

function estimateLatinSyllables(word: string): number {
  const cleaned = word.toLowerCase().replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const matches = cleaned.match(/[aeiouyàèéìòóù]{1,2}/g);
  return Math.max(1, matches ? matches.length : 1);
}

export function analyzeLineMetrics(line: string, punctuationPauseWeight: number): TextLineMetrics {
  const trimmed = line.trim();
  if (!trimmed) {
    return { text: '', syllables: 0, weight: 0 };
  }

  const hanziCount = (trimmed.match(HANZI_REGEX) || []).length;
  const hangulCount = (trimmed.match(HANGUL_REGEX) || []).length;
  const kanaCount = (trimmed.match(KANA_REGEX) || []).length;

  const latinWords = trimmed.match(LATIN_WORD_REGEX) || [];
  let latinSyllables = 0;
  for (const w of latinWords) {
    latinSyllables += estimateLatinSyllables(w);
  }

  const numbers = trimmed.match(NUMBER_REGEX) || [];
  let numberSyllables = 0;
  for (const n of numbers) {
    numberSyllables += Math.max(1, Math.min(6, n.length));
  }

  const syllables = Math.max(1, hanziCount + hangulCount + kanaCount + latinSyllables + numberSyllables);

  const sentencePuncts = (trimmed.match(SENTENCE_PUNCT_REGEX) || []).length;
  const clausePuncts = (trimmed.match(CLAUSE_PUNCT_REGEX) || []).length;

  const pauseBonus =
    sentencePuncts * punctuationPauseWeight +
    clausePuncts * (punctuationPauseWeight * 0.45);

  return {
    text: trimmed,
    syllables,
    weight: Math.max(1, syllables + pauseBonus),
  };
}

export function detectTranscriptScript(text: string): ScriptSummary {
  const hanziCount = (text.match(HANZI_REGEX) || []).length;
  const hangulCount = (text.match(HANGUL_REGEX) || []).length;
  const lines = parseTranscriptLines(text);
  let totalSyllables = 0;
  for (const line of lines) {
    totalSyllables += analyzeLineMetrics(line, 0).syllables;
  }

  let script: LanguageScript = 'latin';
  let label = 'Alfabeto latino';

  if (hanziCount > 0 && hangulCount > 0) {
    script = 'mixed';
    label = 'Cinese + Coreano';
  } else if (hanziCount > 0) {
    script = 'zh';
    label = 'Cinese (Hanzi)';
  } else if (hangulCount > 0) {
    script = 'ko';
    label = 'Coreano (Hangul)';
  }

  return {
    script,
    label,
    hanziCount,
    hangulCount,
    totalSyllables,
  };
}

export function parseTranscriptLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function splitTranscriptByPunctuation(raw: string): string {
  // Strip optional leading timestamps like [00:12] or 00:12:34 if pasted from notes
  const cleaned = raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:\[\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\]|\d{1,2}:\d{2}(?::\d{2})?)\s*[-–]?\s*/, '').trim())
    .filter(Boolean)
    .join('\n');

  // Split after sentence-ending punctuation followed by optional quotes/brackets and whitespace or next CJK char
  const withBreaks = cleaned
    .replace(/([。！？!?]+["”’」』）\)]?)\s*/g, '$1\n')
    .replace(/(\.{1,3}["”’\)]?)\s+(?=[^\s\d])/g, '$1\n');

  return withBreaks
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');
}
