import { analyzeLineMetrics } from './textParser';

export interface DemoPreset {
  id: 'zh' | 'ko';
  title: string;
  fileName: string;
  transcript: string;
}

export const DEMO_PRESETS: Record<'zh' | 'ko', DemoPreset> = {
  zh: {
    id: 'zh',
    title: 'Esempio Cinese (Mandarino)',
    fileName: 'esempio_cinese_mandarino.wav',
    transcript: [
      '你好，欢迎来到今天的中文听力练习。',
      '请先听一遍完整的录音，不要看文字。',
      '这段音频共有六句话，每句话之间都有停顿。',
      '在汉语里，通常一个汉字对应一个音节。',
      '因此系统可以通过静音检测和音节数来自动对齐。',
      '现在你可以点击任意一句，检查时间轴是否准确。',
    ].join('\n'),
  },
  ko: {
    id: 'ko',
    title: 'Esempio Coreano (Hangul)',
    fileName: 'esempio_coreano_hangul.wav',
    transcript: [
      '안녕하세요, 오늘의 한국어 듣기 연습에 오신 것을 환영합니다.',
      '먼저 텍스트를 보지 말고 전체 오디오를 들어 보세요.',
      '이 녹음은 여섯 개의 문장으로 구성되어 있습니다.',
      '한국어에서는 한 글자가 정확히 한 음절에 해당합니다.',
      '그래서 무음 구간 탐지와 음절 계산으로 자동 동기화가 가능합니다.',
      '이제 아무 문장이나 클릭해서 자막 타이밍을 확인해 보세요.',
    ].join('\n'),
  },
};

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function encodeAudioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = 1;
  const sampleRate = buffer.sampleRate;
  const samples = buffer.getChannelData(0);
  const dataLength = samples.length * 2;
  const arrayBuffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(arrayBuffer);

  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Generates a deterministic acoustic speech-cadence demo WAV matching the exact
 * syllable count and natural pause structure of the chosen Chinese or Korean transcript.
 */
export async function createDemoAudioFile(lang: 'zh' | 'ko'): Promise<{
  blob: Blob;
  audioBuffer: AudioBuffer;
  preset: DemoPreset;
}> {
  const preset = DEMO_PRESETS[lang];
  const lines = preset.transcript.split('\n');
  const sampleRate = 22050;
  const secPerSyllable = 0.28;
  const leadSilence = 0.55;
  const gapDuration = 0.75;
  const tailSilence = 0.55;

  const lineSpecs = lines.map((line) => {
    const metrics = analyzeLineMetrics(line, 0);
    return {
      syllables: metrics.syllables,
      dur: metrics.syllables * secPerSyllable,
    };
  });

  const totalDur =
    leadSilence +
    lineSpecs.reduce((acc, s) => acc + s.dur, 0) +
    (lineSpecs.length - 1) * gapDuration +
    tailSilence;

  const totalSamples = Math.ceil(totalDur * sampleRate);
  const audioCtx = new AudioContext({ sampleRate });
  const buffer = audioCtx.createBuffer(1, totalSamples, sampleRate);
  const channel = buffer.getChannelData(0);

  // Subtle room tone (-62 dB)
  for (let i = 0; i < totalSamples; i++) {
    channel[i] = (Math.sin(i * 0.13) + Math.cos(i * 0.29)) * 0.0004;
  }

  let cursorSec = leadSilence;
  lineSpecs.forEach((spec, lineIdx) => {
    const startSample = Math.floor(cursorSec * sampleRate);
    const numSyllables = spec.syllables;
    const sylSamples = Math.floor(secPerSyllable * sampleRate);

    for (let s = 0; s < numSyllables; s++) {
      const sylStart = startSample + s * sylSamples;
      // Vary fundamental pitch slightly per syllable like Mandarin/Korean prosody
      const f0 = 155 + ((s * 29 + lineIdx * 17) % 65);
      const f1 = 520 + ((s * 43 + lineIdx * 31) % 340);

      for (let i = 0; i < sylSamples && sylStart + i < totalSamples; i++) {
        const t = i / sampleRate;
        const norm = i / sylSamples;
        // Syllable envelope: crisp attack, gentle decay at end of syllable
        const env =
          norm < 0.12
            ? norm / 0.12
            : norm > 0.82
            ? Math.max(0, (1 - norm) / 0.18)
            : 1;
        // Phrase-level gentle taper on the last syllable
        const phraseEnv = s === numSyllables - 1 && norm > 0.6 ? 1 - (norm - 0.6) * 0.6 : 1;

        const carrier =
          0.55 * Math.sin(2 * Math.PI * f0 * t) +
          0.28 * Math.sin(2 * Math.PI * f0 * 2 * t) +
          0.17 * Math.sin(2 * Math.PI * f1 * t);

        channel[sylStart + i] += carrier * env * phraseEnv * 0.34;
      }
    }

    cursorSec += spec.dur + gapDuration;
  });

  await audioCtx.close();
  const blob = encodeAudioBufferToWavBlob(buffer);
  return { blob, audioBuffer: buffer, preset };
}
