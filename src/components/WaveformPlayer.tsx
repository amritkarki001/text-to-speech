import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { PLAYBACK_SPEEDS } from "../types";
import { buildWavFilename, formatTime } from "../utils/audio";

interface WaveformPlayerProps {
  audioUrl: string | null;
  peaks: number[];
  duration: number;
  voiceLabel: string;
  styleLabel: string;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  onGenerate: () => void;
}

export const WaveformPlayer: React.FC<WaveformPlayerProps> = ({
  audioUrl,
  peaks,
  duration,
  voiceLabel,
  styleLabel,
  isLoading,
  error,
  onRetry,
  onGenerate,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(duration);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isMuted, setIsMuted] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  useEffect(() => {
    setAudioDuration(duration);
  }, [duration]);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
      el.playbackRate = playbackRate;
      el.muted = isMuted;
    }
  }, [audioUrl]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.muted = isMuted;
    }
  }, [isMuted]);

  const effectiveDuration = audioDuration > 0 ? audioDuration : duration;
  const progressRatio =
    effectiveDuration > 0 ? Math.min(1, Math.max(0, currentTime / effectiveDuration)) : 0;

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (isPlaying) {
      el.pause();
      setIsPlaying(false);
    } else {
      try {
        if (el.ended || (effectiveDuration > 0 && el.currentTime >= effectiveDuration - 0.05)) {
          el.currentTime = 0;
        }
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    }
  };

  const handleRewind = () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    const nextTime = Math.max(0, el.currentTime - 5);
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const seekToRatio = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !audioUrl || effectiveDuration <= 0) return;
    const clamped = Math.min(1, Math.max(0, ratio));
    const nextTime = clamped * effectiveDuration;
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = (e.clientX - rect.left) / rect.width;
    seekToRatio(ratio);
  };

  const handleTrackMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setHoverRatio(ratio);
  };

  const handleTrackKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!audioUrl || effectiveDuration <= 0) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      seekToRatio((currentTime + 2) / effectiveDuration);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekToRatio((currentTime - 2) / effectiveDuration);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      void togglePlay();
    }
  };

  const handleDownload = () => {
    if (!audioUrl) return;
    const anchor = document.createElement("a");
    anchor.href = audioUrl;
    anchor.download = buildWavFilename(voiceLabel);
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  // Loading state matching player geometry
  if (isLoading) {
    return (
      <div className="p-6" aria-live="polite" aria-busy="true">
        <div className="flex items-center justify-between gap-4 mb-5">
          <div className="flex items-center gap-2.5 text-sm font-medium text-slate-800">
            <Loader2 className="w-4 h-4 text-red-600 animate-spin shrink-0" />
            <span>Synthesizing Nepali speech with {voiceLabel}…</span>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap shrink-0">
            24 kHz WAV
          </span>
        </div>

        <div className="h-20 flex items-center gap-[3px] px-1">
          {Array.from({ length: 64 }).map((_, idx) => {
            const waveHeight = 18 + Math.round(Math.abs(Math.sin(idx * 0.42)) * 42);
            return (
              <div
                key={idx}
                className="flex-1 rounded-full bg-slate-200 animate-pulse"
                style={{
                  height: `${waveHeight}%`,
                  animationDelay: `${(idx % 12) * 55}ms`,
                }}
              />
            );
          })}
        </div>

        <div className="mt-5 flex items-center justify-between text-xs text-slate-500">
          <span>Preparing Devanagari prosody and studio audio track</span>
          <span className="font-mono tabular-nums">00:00 / --:--</span>
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="p-6" role="alert">
        <div className="flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">Speech synthesis failed</p>
            <p className="text-sm text-slate-600 mt-1">{error}</p>
            <div className="mt-4">
              <button
                type="button"
                onClick={onRetry}
                className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 whitespace-nowrap shrink-0"
              >
                Try Again
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Empty state (no audio generated yet)
  if (!audioUrl) {
    return (
      <div className="p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">Audio output ready</p>
            <p className="text-sm text-slate-500 mt-0.5">
              Generate speech to preview the waveform and download a 24 kHz WAV file.
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerate}
            className="px-4 py-2.5 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 whitespace-nowrap shrink-0"
          >
            Generate Speech
          </button>
        </div>
      </div>
    );
  }

  const displayPeaks =
    peaks.length > 0
      ? peaks
      : Array.from({ length: 72 }, (_, idx) => 0.25 + Math.abs(Math.sin(idx * 0.35)) * 0.55);

  return (
    <div className="p-6">
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setAudioDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(effectiveDuration);
        }}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      {/* Quiet audio track metadata row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="font-medium text-slate-900">{voiceLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{styleLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">WAV 24 kHz</span>
        </div>

        <div className="text-xs font-mono tabular-nums text-slate-600">
          <span className="text-slate-900 font-medium">{formatTime(currentTime)}</span>
          <span className="mx-1 text-slate-400">/</span>
          <span>{formatTime(effectiveDuration)}</span>
        </div>
      </div>

      {/* Interactive waveform scrubber */}
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Audio playback position"
        aria-valuemin={0}
        aria-valuemax={Math.round(effectiveDuration)}
        aria-valuenow={Math.round(currentTime)}
        onClick={handleTrackClick}
        onMouseMove={handleTrackMouseMove}
        onMouseLeave={() => setHoverRatio(null)}
        onKeyDown={handleTrackKeyDown}
        className="relative h-20 flex items-center gap-[2.5px] px-1 rounded-lg bg-slate-50 border border-slate-200/80 cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
      >
        {displayPeaks.map((peak, index) => {
          const barRatio = (index + 0.5) / displayPeaks.length;
          const isPlayed = barRatio <= progressRatio;
          const isHovered = hoverRatio !== null && barRatio <= hoverRatio;

          let barColor = "bg-slate-300";
          if (isPlayed) {
            barColor = "bg-red-600";
          } else if (isHovered) {
            barColor = "bg-slate-400";
          }

          return (
            <div
              key={index}
              className={`flex-1 rounded-full transition-colors duration-100 ${barColor}`}
              style={{ height: `${Math.max(12, Math.round(peak * 82))}%` }}
            />
          );
        })}

        {/* Hover timestamp indicator */}
        {hoverRatio !== null && effectiveDuration > 0 && (
          <div
            className="pointer-events-none absolute top-1.5 px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-slate-900 text-white rounded -translate-x-1/2"
            style={{ left: `${Math.min(94, Math.max(6, hoverRatio * 100))}%` }}
          >
            {formatTime(hoverRatio * effectiveDuration)}
          </div>
        )}
      </div>

      {/* Transport & export controls */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void togglePlay()}
            aria-label={isPlaying ? "Pause speech" : "Play speech"}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
            <span>{isPlaying ? "Pause" : "Play Audio"}</span>
          </button>

          <button
            type="button"
            onClick={handleRewind}
            aria-label="Rewind 5 seconds"
            title="Rewind 5 seconds"
            className="inline-flex items-center justify-center min-h-[42px] min-w-[42px] text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setIsMuted((prev) => !prev)}
            aria-label={isMuted ? "Unmute audio" : "Mute audio"}
            title={isMuted ? "Unmute" : "Mute"}
            className="inline-flex items-center justify-center min-h-[42px] min-w-[42px] text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-red-600" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Speed segmented control */}
          <div
            className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
            role="group"
            aria-label="Playback speed"
          >
            {PLAYBACK_SPEEDS.map((speed) => {
              const active = playbackRate === speed;
              return (
                <button
                  key={speed}
                  type="button"
                  onClick={() => setPlaybackRate(speed)}
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {speed}×
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:border-slate-300 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Download WAV</span>
          </button>
        </div>
      </div>
    </div>
  );
};
