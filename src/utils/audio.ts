export function base64ToBlob(base64: string, mimeType = "audio/wav"): Blob {
  const binaryStr = window.atob(base64);
  const length = binaryStr.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function extractWaveformPeaks(
  blob: Blob,
  barCount = 88
): Promise<{ peaks: number[]; duration: number }> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / barCount));
    const rawPeaks: number[] = [];

    for (let i = 0; i < barCount; i++) {
      const start = i * blockSize;
      const end = Math.min(start + blockSize, channelData.length);
      let sumSquares = 0;
      for (let j = start; j < end; j++) {
        const sample = channelData[j];
        sumSquares += sample * sample;
      }
      const rms = Math.sqrt(sumSquares / Math.max(1, end - start));
      rawPeaks.push(rms);
    }

    const maxPeak = Math.max(...rawPeaks, 0.01);
    const peaks = rawPeaks.map((val) => {
      const normalized = val / maxPeak;
      // Gentle perceptual compression so quieter Nepali syllables remain visible
      return Math.max(0.1, Math.min(1, Math.pow(normalized, 0.72)));
    });

    return {
      peaks,
      duration: audioBuffer.duration,
    };
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const totalSeconds = Math.floor(seconds);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function estimateNepaliDurationSeconds(text: string): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (words === 0) return 0;
  // Nepali commercial voiceovers average ~115-130 words per minute (~2 words/sec)
  return Math.max(2, Math.round(words / 1.95));
}

export function buildWavFilename(voice: string): string {
  const slug = voice.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const stamp = new Date().toISOString().slice(0, 10);
  return `nepali-voiceover-${slug}-${stamp}.wav`;
}
