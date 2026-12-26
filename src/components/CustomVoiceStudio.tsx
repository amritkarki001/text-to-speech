import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Download,
  Loader2,
  Mic,
  Square,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { VOICE_OPTIONS, type CustomVoiceProfile, type VoiceId } from "../types";
import { formatTime } from "../utils/audio";

interface CustomVoiceStudioProps {
  isSignedIn: boolean;
  onSaveVoice: (profile: {
    name: string;
    baseVoice: VoiceId;
    register: string;
    personaPrompt: string;
    source: "recorded" | "designed";
    sampleAudioUrl?: string;
  }) => Promise<void>;
  onClose: () => void;
}

const SAMPLE_READ_TEXT =
  "नमस्ते, म स्वरा स्टुडियोमा मेरो आफ्नै आवाज रेकर्ड गर्दैछु। तपाईंको नेपाली स्क्रिप्टलाई प्राकृतिक र स्पष्ट शैलीमा प्रस्तुत गर्न म तयार छु।";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read audio data."));
    reader.readAsDataURL(blob);
  });
}

export const CustomVoiceStudio: React.FC<CustomVoiceStudioProps> = ({
  isSignedIn,
  onSaveVoice,
  onClose,
}) => {
  const [mode, setMode] = useState<"record" | "design">("record");
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [recordedMime, setRecordedMime] = useState<string>("audio/webm");

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [analysisReady, setAnalysisReady] = useState(false);

  const [voiceName, setVoiceName] = useState("My Nepali Voice");
  const [baseVoice, setBaseVoice] = useState<VoiceId>("Kore");
  const [register, setRegister] = useState("Warm · Natural Nepali");
  const [personaPrompt, setPersonaPrompt] = useState(
    "Natural, warm Nepali speaking voice with clear Devanagari articulation, balanced medium pitch, and steady conversational pacing."
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopTracks = () => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopTracks();
    };
  }, []);

  const replaceRecordedAudio = (blob: Blob, mimeType: string) => {
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
    }
    const url = URL.createObjectURL(blob);
    setRecordedBlob(blob);
    setRecordedUrl(url);
    setRecordedMime(mimeType);
    setAnalysisReady(false);
    setStudioError(null);
  };

  const handleStartRecording = async () => {
    setStudioError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStudioError(
        "Microphone recording is not supported in this browser. You can upload an audio clip instead."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/mp4")
            ? "audio/mp4"
            : "";

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        stopTracks();
        const mimeType = recorder.mimeType || preferredMime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mimeType });
        setIsRecording(false);
        if (blob.size > 512) {
          replaceRecordedAudio(blob, mimeType);
        } else {
          setStudioError("Recording was too short. Please speak for at least 4 seconds.");
        }
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);

      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev >= 24) {
            if (mediaRecorderRef.current?.state === "recording") {
              mediaRecorderRef.current.stop();
            }
            return 25;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      stopTracks();
      setIsRecording(false);
      setStudioError(
        "Microphone access was denied. Allow microphone permission in your browser or upload a short voice clip."
      );
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    } else {
      stopTracks();
      setIsRecording(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3.5 * 1024 * 1024) {
      setStudioError("Audio file must be under 3.5 MB (about 15–25 seconds).");
      return;
    }
    replaceRecordedAudio(file, file.type || "audio/wav");
    e.target.value = "";
  };

  const handleAnalyzeRecording = async () => {
    if (!recordedBlob) {
      setStudioError("Record or upload a voice sample first.");
      return;
    }

    setIsAnalyzing(true);
    setStudioError(null);
    try {
      const audioBase64 = await blobToBase64(recordedBlob);
      const res = await fetch("/api/voice-profile/analyze", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "SwaraStudio",
        },
        body: JSON.stringify({
          audioBase64,
          mimeType: recordedMime,
        }),
      });

      const data = (await res.json()) as {
        baseVoice?: VoiceId;
        register?: string;
        personaPrompt?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || "Could not analyze voice sample.");
      }

      if (data.baseVoice) setBaseVoice(data.baseVoice);
      if (data.register) setRegister(data.register);
      if (data.personaPrompt) setPersonaPrompt(data.personaPrompt);
      setAnalysisReady(true);
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : "Failed to analyze your voice sample."
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleDownloadRecording = () => {
    if (!recordedUrl) return;
    const ext = recordedMime.includes("wav")
      ? "wav"
      : recordedMime.includes("mp4")
        ? "m4a"
        : "webm";
    const a = document.createElement("a");
    a.href = recordedUrl;
    a.download = `my-voice-recording.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = voiceName.trim();
    const cleanPrompt = personaPrompt.trim();
    if (!cleanName || !cleanPrompt) {
      setStudioError("Please enter a voice name and vocal description.");
      return;
    }

    setIsSaving(true);
    setStudioError(null);
    try {
      let persistentSampleUrl: string | undefined;
      if (recordedBlob) {
        persistentSampleUrl = URL.createObjectURL(recordedBlob);
      }
      await onSaveVoice({
        name: cleanName.slice(0, 50),
        baseVoice,
        register: (register.trim() || "Custom · Voice Design").slice(0, 60),
        personaPrompt: cleanPrompt.slice(0, 320),
        source: mode === "record" && recordedBlob ? "recorded" : "designed",
        sampleAudioUrl: persistentSampleUrl,
      });
      onClose();
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : "Could not save custom voice."
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="mt-4 pt-4 border-t border-slate-200">
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-xs font-semibold text-slate-900">
          Custom Voice Studio
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Custom Voice Studio"
          className="p-1 text-slate-400 hover:text-slate-700 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode segmented switch */}
      <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-4">
        <button
          type="button"
          onClick={() => setMode("record")}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            mode === "record"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Record My Voice
        </button>
        <button
          type="button"
          onClick={() => setMode("design")}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            mode === "design"
              ? "bg-white text-slate-900 shadow-xs"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          Design Manually
        </button>
      </div>

      {mode === "record" && (
        <div className="mb-4 space-y-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <p className="text-[11px] font-medium text-slate-500">
              Read aloud for 5–15 seconds (Nepali or English):
            </p>
            <p className="mt-1 font-devanagari text-xs leading-relaxed text-slate-800">
              “{SAMPLE_READ_TEXT}”
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isRecording ? (
              <button
                type="button"
                onClick={() => void handleStartRecording()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{recordedUrl ? "Re-record Voice" : "Start Recording"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopRecording}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop ({formatTime(recordSeconds)})</span>
              </button>
            )}

            <button
              type="button"
              disabled={isRecording}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Audio</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>

          {recordedUrl && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
              <audio src={recordedUrl} controls className="w-full h-9" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={() => void handleAnalyzeRecording()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : analysisReady ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isAnalyzing
                      ? "Analyzing Voice…"
                      : analysisReady
                        ? "Voice Matched"
                        : "Analyze & Match Voice"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadRecording}
                  className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Raw</span>
                </button>
              </div>
            </div>
          )}

          <p className="text-[11px] leading-relaxed text-slate-500">
            Recording analyzes your pitch, warmth, and cadence to build a matched
            AI Voice Design profile (not a 1:1 biometric clone). Raw audio stays
            private to your browser session.
          </p>
        </div>
      )}

      {studioError && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{studioError}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="custom-voice-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Voice name
            </label>
            <input
              id="custom-voice-name"
              type="text"
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              maxLength={50}
              placeholder="e.g. Amrit Voice"
              className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:border-slate-400 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="custom-voice-base"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Matched vocal register
            </label>
            <select
              id="custom-voice-base"
              value={baseVoice}
              onChange={(e) => setBaseVoice(e.target.value as VoiceId)}
              className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:border-slate-400 focus:outline-none"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.register})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="custom-voice-register"
            className="block text-xs font-medium text-slate-700 mb-1"
          >
            Tone label
          </label>
          <input
            id="custom-voice-register"
            type="text"
            value={register}
            onChange={(e) => setRegister(e.target.value)}
            maxLength={60}
            placeholder="e.g. Deep · Warm Baritone"
            className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:border-slate-400 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="custom-voice-prompt"
            className="block text-xs font-medium text-slate-700 mb-1"
          >
            Voice Design characteristics
          </label>
          <textarea
            id="custom-voice-prompt"
            value={personaPrompt}
            onChange={(e) => setPersonaPrompt(e.target.value)}
            rows={3}
            maxLength={320}
            placeholder="Describe pitch, warmth, accent, cadence, and energy..."
            className="w-full px-3 py-2 text-xs leading-relaxed text-slate-900 bg-white border border-slate-200 rounded-lg focus:border-slate-400 focus:outline-none resize-none"
          />
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-slate-500">
            {isSignedIn
              ? "Saved privately to your account"
              : "Private to this session (sign in to sync)"}
          </span>

          <button
            type="submit"
            disabled={isSaving || !voiceName.trim() || !personaPrompt.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save Custom Voice</span>
          </button>
        </div>
      </form>
    </div>
  );
};
