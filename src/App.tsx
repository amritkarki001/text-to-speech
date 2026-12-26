import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  Mic,
  Phone,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  User as UserIcon,
  Volume2,
} from "lucide-react";
import { AdBannerSlot } from "./components/AdBannerSlot";
import { CustomVoiceStudio } from "./components/CustomVoiceStudio";
import { WaveformPlayer } from "./components/WaveformPlayer";
import {
  auth,
  deleteUserCustomVoice,
  deleteUserTake,
  ensureUserProfile,
  loadUserCustomVoices,
  loadUserTakes,
  saveUserCustomVoice,
  saveUserTake,
  signInWithGoogle,
  signOutUser,
} from "./lib/firebase";
import {
  AudioTake,
  CONTACT_INFO,
  NEPALI_TEMPLATES,
  STYLE_PRESETS,
  VOICE_OPTIONS,
  type CustomVoiceProfile,
  type ScriptTemplate,
  type VoiceId,
} from "./types";
import {
  base64ToBlob,
  buildWavFilename,
  estimateNepaliDurationSeconds,
  extractWaveformPeaks,
  formatTime,
} from "./utils/audio";

const LEGACY_STORAGE_KEY = "swara_studio_takes_v1";

interface SessionInfo {
  sessionScope: string;
  dailyUsed: number;
  dailyLimit: number | null;
  isUnlimited?: boolean;
  freeLaunchMonths: number;
}

export default function App() {
  const [selectedTemplateId, setSelectedTemplateId] =
    useState<string>("custom");
  const [script, setScript] = useState<string>("");
  const [voice, setVoice] = useState<VoiceId>("Kore");
  const [selectedCustomVoiceId, setSelectedCustomVoiceId] = useState<
    string | null
  >(null);
  const [presetId, setPresetId] = useState<string>("commercial");
  const [customStyle, setCustomStyle] = useState<string>(
    STYLE_PRESETS[0].direction
  );

  // Firebase Auth & private session state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [sessionInfo, setSessionInfo] = useState<SessionInfo>({
    sessionScope: "",
    dailyUsed: 0,
    dailyLimit: 30,
    isUnlimited: false,
    freeLaunchMonths: 6,
  });

  // Voice preview playback state
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [previewPlayingId, setPreviewPlayingId] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Custom Voices state (strictly per-user isolated)
  const [customVoices, setCustomVoices] = useState<CustomVoiceProfile[]>([]);
  const [showVoiceStudio, setShowVoiceStudio] = useState<boolean>(false);

  // Audio playback & synthesis state (strictly per-user/tab isolated)
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const [activeAudioUrl, setActiveAudioUrl] = useState<string | null>(null);
  const [activePeaks, setActivePeaks] = useState<number[]>([]);
  const [activeDuration, setActiveDuration] = useState<number>(0);
  const [activeVoiceLabel, setActiveVoiceLabel] = useState<string>("Kore");
  const [activeStyleLabel, setActiveStyleLabel] =
    useState<string>("Commercial Ad");
  const [activeTakeId, setActiveTakeId] = useState<string | null>(null);

  const [takes, setTakes] = useState<AudioTake[]>([]);
  const [loadingTakes, setLoadingTakes] = useState<boolean>(false);

  const objectUrlsRef = useRef<string[]>([]);
  const previewUrlsCacheRef = useRef<Map<string, string>>(new Map());
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const peaksCacheRef = useRef<
    Map<string, { peaks: number[]; duration: number }>
  >(new Map());
  const activeUidRef = useRef<string | null>(null);

  const stopVoicePreview = useCallback(() => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      previewAudioRef.current = null;
    }
    setPreviewPlayingId(null);
    setPreviewLoadingId(null);
  }, []);

  const purgeSessionAudioMemory = useCallback(() => {
    stopVoicePreview();
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
    peaksCacheRef.current.clear();
    setActiveAudioUrl(null);
    setActivePeaks([]);
    setActiveDuration(0);
    setActiveTakeId(null);
    setSelectedCustomVoiceId(null);
    setError(null);
  }, [stopVoicePreview]);

  // Clear any legacy shared localStorage key from older builds
  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const refreshSessionInfo = useCallback(async (currentUser: User | null) => {
    try {
      const headers: Record<string, string> = {};
      if (currentUser) {
        const idToken = await currentUser.getIdToken();
        if (idToken) {
          headers.Authorization = `Bearer ${idToken}`;
        }
      }
      const res = await fetch("/api/session", {
        credentials: "include",
        headers,
      });
      if (res.ok) {
        const data = (await res.json()) as SessionInfo;
        if (data && typeof data.dailyUsed === "number") {
          setSessionInfo(data);
        }
      }
    } catch {
      // Non-blocking
    }
  }, []);

  // Refresh session cookie & owner unlimited status whenever auth state settles
  useEffect(() => {
    if (!authReady) return;
    void refreshSessionInfo(user);
  }, [authReady, user, refreshSessionInfo]);

  // Subscribe to Firebase Auth and strictly isolate takes + custom voices per user
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      const prevUid = activeUidRef.current;
      const nextUid = nextUser?.uid ?? null;

      if (prevUid !== nextUid) {
        purgeSessionAudioMemory();
        setTakes([]);
        setCustomVoices([]);
        setShowVoiceStudio(false);
      }

      activeUidRef.current = nextUid;
      setUser(nextUser);
      setAuthReady(true);

      if (nextUser) {
        setLoadingTakes(true);
        try {
          await ensureUserProfile(nextUser);
          const [privateTakes, privateVoices] = await Promise.all([
            loadUserTakes(nextUser.uid),
            loadUserCustomVoices(nextUser.uid),
          ]);
          if (activeUidRef.current === nextUser.uid) {
            setTakes(privateTakes);
            setCustomVoices(privateVoices);
          }
        } catch (err) {
          console.error("Failed loading private user data:", err);
        } finally {
          if (activeUidRef.current === nextUser.uid) {
            setLoadingTakes(false);
          }
        }
      } else {
        setLoadingTakes(false);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [purgeSessionAudioMemory]);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      stopVoicePreview();
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      for (const url of previewUrlsCacheRef.current.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [stopVoicePreview]);

  const activeCustomVoice = useMemo(
    () =>
      selectedCustomVoiceId
        ? customVoices.find((v) => v.id === selectedCustomVoiceId) ?? null
        : null,
    [customVoices, selectedCustomVoiceId]
  );

  const currentPreset = useMemo(
    () => STYLE_PRESETS.find((p) => p.id === presetId) ?? STYLE_PRESETS[0],
    [presetId]
  );

  const stats = useMemo(() => {
    const trimmed = script.trim();
    const paragraphs = trimmed
      ? trimmed.split(/\n\s*\n/).filter(Boolean).length
      : 0;
    const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
    const chars = script.length;
    const estSeconds = estimateNepaliDurationSeconds(trimmed);
    return { paragraphs, words, chars, estSeconds };
  }, [script]);

  // Play a zero-quota-cost Nepali preview clip for any of the 5 studio voices
  const handleToggleStudioPreview = async (voiceId: VoiceId) => {
    setPreviewError(null);
    if (previewPlayingId === voiceId) {
      stopVoicePreview();
      return;
    }

    stopVoicePreview();
    setPreviewLoadingId(voiceId);

    try {
      let audioUrl = previewUrlsCacheRef.current.get(voiceId);
      if (!audioUrl) {
        const res = await fetch(`/api/voice-preview/${encodeURIComponent(voiceId)}`);
        if (!res.ok) {
          throw new Error("Could not load voice sample.");
        }
        const blob = await res.blob();
        audioUrl = URL.createObjectURL(blob);
        previewUrlsCacheRef.current.set(voiceId, audioUrl);
      }

      const audio = new Audio(audioUrl);
      previewAudioRef.current = audio;
      audio.onended = () => {
        setPreviewPlayingId(null);
        previewAudioRef.current = null;
      };
      audio.onerror = () => {
        setPreviewPlayingId(null);
        setPreviewLoadingId(null);
        setPreviewError(`Could not play ${voiceId} sample.`);
      };
      await audio.play();
      setPreviewLoadingId(null);
      setPreviewPlayingId(voiceId);
    } catch (err) {
      setPreviewLoadingId(null);
      setPreviewPlayingId(null);
      setPreviewError(
        err instanceof Error ? err.message : "Could not load voice preview."
      );
    }
  };

  // Play recorded reference clip for a custom voice (if recorded in this tab)
  const handleToggleCustomSamplePreview = async (profile: CustomVoiceProfile) => {
    setPreviewError(null);
    if (previewPlayingId === profile.id) {
      stopVoicePreview();
      return;
    }
    if (!profile.sampleAudioUrl) {
      // Fall back to base studio voice preview when no local raw recording is in RAM
      await handleToggleStudioPreview(profile.baseVoice);
      return;
    }

    stopVoicePreview();
    try {
      const audio = new Audio(profile.sampleAudioUrl);
      previewAudioRef.current = audio;
      audio.onended = () => {
        setPreviewPlayingId(null);
        previewAudioRef.current = null;
      };
      await audio.play();
      setPreviewPlayingId(profile.id);
    } catch {
      setPreviewPlayingId(null);
      setPreviewError("Could not play your recorded voice clip.");
    }
  };

  const handleSaveCustomVoice = async (payload: {
    name: string;
    baseVoice: VoiceId;
    register: string;
    personaPrompt: string;
    source: "recorded" | "designed";
    sampleAudioUrl?: string;
  }) => {
    const voiceId = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (payload.sampleAudioUrl) {
      objectUrlsRef.current.push(payload.sampleAudioUrl);
    }

    const newProfile: CustomVoiceProfile = {
      id: voiceId,
      name: payload.name,
      baseVoice: payload.baseVoice,
      register: payload.register,
      personaPrompt: payload.personaPrompt,
      source: payload.source,
      createdAt: new Date().toISOString(),
      sampleAudioUrl: payload.sampleAudioUrl,
    };

    if (auth.currentUser?.uid) {
      await saveUserCustomVoice(auth.currentUser.uid, {
        id: voiceId,
        name: newProfile.name,
        baseVoice: newProfile.baseVoice,
        register: newProfile.register,
        personaPrompt: newProfile.personaPrompt,
        source: newProfile.source,
      });
    }

    setCustomVoices((prev) => [newProfile, ...prev]);
    setSelectedCustomVoiceId(voiceId);
    setVoice(newProfile.baseVoice);
  };

  const handleDeleteCustomVoice = async (voiceId: string) => {
    setCustomVoices((prev) => prev.filter((v) => v.id !== voiceId));
    if (selectedCustomVoiceId === voiceId) {
      setSelectedCustomVoiceId(null);
    }
    if (previewPlayingId === voiceId) {
      stopVoicePreview();
    }
    if (auth.currentUser?.uid) {
      try {
        await deleteUserCustomVoice(auth.currentUser.uid, voiceId);
      } catch (err) {
        console.error("Failed deleting custom voice:", err);
      }
    }
  };

  const handleTemplateSelect = (template: ScriptTemplate) => {
    setSelectedTemplateId(template.id);
    setScript(template.script);
    if (!selectedCustomVoiceId) {
      setVoice(template.recommendedVoice);
    }
    setPresetId(template.recommendedPresetId);
    const matchingPreset =
      STYLE_PRESETS.find((p) => p.id === template.recommendedPresetId) ??
      STYLE_PRESETS[0];
    setCustomStyle(matchingPreset.direction);
    setError(null);
  };

  const handlePresetSelect = (nextPresetId: string) => {
    setPresetId(nextPresetId);
    const preset = STYLE_PRESETS.find((p) => p.id === nextPresetId);
    if (preset && preset.id !== "custom") {
      setCustomStyle(preset.direction);
    }
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not complete Google Sign-In.";
      if (!msg.includes("popup-closed-by-user")) {
        setAuthNotice(
          "Sign-in did not complete. Please allow popups and try again."
        );
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      purgeSessionAudioMemory();
      setTakes([]);
      setCustomVoices([]);
      setShowVoiceStudio(false);
      await signOutUser();
      const res = await fetch("/api/session/reset", {
        method: "POST",
        credentials: "include",
        headers: { "X-Requested-With": "SwaraStudio" },
      });
      if (res.ok) {
        const freshSession = (await res.json()) as SessionInfo;
        setSessionInfo(freshSession);
      }
    } catch (err) {
      console.error("Sign out error:", err);
    } finally {
      setAuthBusy(false);
    }
  };

  const generateSpeech = useCallback(
    async (overrides?: {
      text?: string;
      voice?: VoiceId;
      style?: string;
      styleLabel?: string;
      templateId?: string;
      useVoiceDesign?: boolean;
      voiceDisplayLabel?: string;
    }) => {
      const targetText = (overrides?.text ?? script).trim();
      const isCustom =
        overrides?.useVoiceDesign !== undefined
          ? overrides.useVoiceDesign
          : Boolean(activeCustomVoice);
      const targetVoice =
        overrides?.voice ?? (activeCustomVoice ? activeCustomVoice.baseVoice : voice);

      const baseDirection = (overrides?.style ?? customStyle).trim();
      const combinedStyle =
        overrides?.style !== undefined
          ? baseDirection
          : activeCustomVoice
            ? `${activeCustomVoice.personaPrompt}${baseDirection ? ` Delivery: ${baseDirection}` : ""}`.slice(
                0,
                360
              )
            : baseDirection;

      const targetStyleLabel =
        overrides?.styleLabel ??
        (activeCustomVoice
          ? `${activeCustomVoice.name} · ${currentPreset.label}`.slice(0, 60)
          : currentPreset.label);

      const displayVoiceLabel =
        overrides?.voiceDisplayLabel ??
        (activeCustomVoice ? activeCustomVoice.name : targetVoice);

      const targetTemplateId = overrides?.templateId ?? selectedTemplateId;

      if (!targetText) {
        setError(
          "Enter Nepali or English text in the script editor before generating speech."
        );
        return;
      }

      stopVoicePreview();
      setIsGenerating(true);
      setError(null);

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "X-Requested-With": "SwaraStudio",
        };
        if (auth.currentUser) {
          try {
            const idToken = await auth.currentUser.getIdToken();
            if (idToken) {
              headers.Authorization = `Bearer ${idToken}`;
            }
          } catch {
            // Proceed as standard session if token refresh fails
          }
        }

        const response = await fetch("/api/tts", {
          method: "POST",
          credentials: "include",
          headers,
          body: JSON.stringify({
            text: targetText,
            voice: targetVoice,
            style: combinedStyle,
            language: "ne-NP",
            useVoiceDesign: isCustom,
          }),
        });

        const payload = (await response.json()) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
          dailyUsed?: number;
          dailyLimit?: number | null;
          isUnlimited?: boolean;
        };

        if (typeof payload.dailyUsed === "number") {
          setSessionInfo((prev) => ({
            ...prev,
            dailyUsed: payload.dailyUsed!,
            dailyLimit:
              payload.dailyLimit !== undefined
                ? payload.dailyLimit
                : prev.dailyLimit,
            isUnlimited:
              typeof payload.isUnlimited === "boolean"
                ? payload.isUnlimited
                : prev.isUnlimited,
          }));
        }

        if (!response.ok || !payload.audioBase64) {
          throw new Error(
            payload.error || "Unable to generate speech right now."
          );
        }

        const mimeType = payload.mimeType || "audio/wav";
        const wavBlob = base64ToBlob(payload.audioBase64, mimeType);
        const audioUrl = URL.createObjectURL(wavBlob);
        objectUrlsRef.current.push(audioUrl);

        let extractedPeaks: number[] = [];
        let extractedDuration = estimateNepaliDurationSeconds(targetText);
        try {
          const decoded = await extractWaveformPeaks(wavBlob, 88);
          extractedPeaks = decoded.peaks;
          extractedDuration = decoded.duration;
        } catch {
          // Audio element metadata will still provide exact duration
        }

        const takeId = `take_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        peaksCacheRef.current.set(takeId, {
          peaks: extractedPeaks,
          duration: extractedDuration,
        });

        const newTake: AudioTake = {
          id: takeId,
          text: targetText,
          voice: targetVoice,
          styleLabel: targetStyleLabel,
          styleDirection: combinedStyle,
          templateId: targetTemplateId,
          createdAt: new Date().toISOString(),
          durationSec: extractedDuration,
          audioUrl,
          mimeType,
        };

        setActiveAudioUrl(audioUrl);
        setActivePeaks(extractedPeaks);
        setActiveDuration(extractedDuration);
        setActiveVoiceLabel(displayVoiceLabel);
        setActiveStyleLabel(currentPreset.label);
        setActiveTakeId(takeId);
        setTakes((prev) => [newTake, ...prev].slice(0, 20));

        if (auth.currentUser?.uid) {
          try {
            await saveUserTake(auth.currentUser.uid, {
              id: takeId,
              text: targetText,
              voice: targetVoice,
              styleLabel: targetStyleLabel,
              styleDirection: combinedStyle,
              templateId: targetTemplateId || "custom",
              durationSec: extractedDuration,
            });
          } catch (saveErr) {
            console.error("Could not persist take metadata:", saveErr);
          }
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : "Something went wrong while generating audio.";
        setError(message);
      } finally {
        setIsGenerating(false);
      }
    },
    [
      script,
      voice,
      activeCustomVoice,
      customStyle,
      currentPreset.label,
      selectedTemplateId,
      stopVoicePreview,
    ]
  );

  const handleCopyScript = async () => {
    if (!script.trim()) return;
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleSelectTake = (take: AudioTake) => {
    setScript(take.text);
    setVoice(take.voice);
    setSelectedCustomVoiceId(null);
    setCustomStyle(take.styleDirection);
    if (take.templateId) {
      setSelectedTemplateId(take.templateId);
    }
    const matchedPreset = STYLE_PRESETS.find(
      (p) => p.label === take.styleLabel
    );
    setPresetId(matchedPreset ? matchedPreset.id : "custom");

    if (take.audioUrl) {
      const cached = peaksCacheRef.current.get(take.id);
      setActiveAudioUrl(take.audioUrl);
      setActivePeaks(cached?.peaks ?? []);
      setActiveDuration(cached?.duration ?? take.durationSec ?? 0);
      setActiveVoiceLabel(take.voice);
      setActiveStyleLabel(take.styleLabel);
      setActiveTakeId(take.id);
      setError(null);
    } else {
      void generateSpeech({
        text: take.text,
        voice: take.voice,
        style: take.styleDirection,
        styleLabel: take.styleLabel,
        templateId: take.templateId || "custom",
        useVoiceDesign: false,
        voiceDisplayLabel: take.voice,
      });
    }
  };

  const handleDeleteTake = async (id: string) => {
    setTakes((prev) => prev.filter((item) => item.id !== id));
    if (activeTakeId === id) {
      setActiveTakeId(null);
    }
    if (auth.currentUser?.uid) {
      try {
        await deleteUserTake(auth.currentUser.uid, id);
      } catch (err) {
        console.error("Failed deleting take from Firestore:", err);
      }
    }
  };

  const handleDownloadTake = (take: AudioTake) => {
    if (!take.audioUrl) return;
    const anchor = document.createElement("a");
    anchor.href = take.audioUrl;
    anchor.download = buildWavFilename(take.voice);
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const formatTimestamp = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return "";
    }
  };

  const activeTemplate =
    NEPALI_TEMPLATES.find((t) => t.id === selectedTemplateId) ?? null;

  const selectedVoiceDisplayName = activeCustomVoice
    ? activeCustomVoice.name
    : voice;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#templates"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Swara Studio
          </a>

          <nav
            aria-label="Workspace navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#templates"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Templates
            </a>
            <a
              href="#script"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Script
            </a>
            <a
              href="#voice"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Voices
            </a>
            <a
              href="#takes"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Takes
            </a>
            <a
              href="#advertise"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Advertise
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            {!authReady ? (
              <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                Loading…
              </span>
            ) : user ? (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleSignIn()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {authBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogIn className="w-3.5 h-3.5" />
                )}
                <span>Sign in with Google</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Studio Canvas */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-6 py-8">
        {/* Studio Header + Unboxed Metadata */}
        <div className="mb-6 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 text-balance">
              Nepali Text-to-Speech &amp; Voiceover Studio
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-slate-700">
                Free for {sessionInfo.freeLaunchMonths} months
              </span>
              <span aria-hidden="true">·</span>
              <span>Private cookie-isolated sessions</span>
              <span aria-hidden="true">·</span>
              {sessionInfo.isUnlimited ? (
                <span className="font-medium text-emerald-700">
                  Unlimited (Owner Account)
                </span>
              ) : (
                <span className="font-mono tabular-nums">
                  {sessionInfo.dailyUsed} / {sessionInfo.dailyLimit ?? 30} today
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">24 kHz WAV</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
            {user ? (
              <div className="inline-flex items-center gap-2">
                <UserIcon className="w-3.5 h-3.5 text-slate-500" />
                <span className="font-medium text-slate-900">
                  {user.displayName || user.email}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>Private cloud history active</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                <span>Private browser session</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  className="font-medium text-red-600 hover:text-red-700 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
                >
                  Sign in to save history
                </button>
              </div>
            )}
          </div>
        </div>

        {authNotice && (
          <div
            role="status"
            className="mb-6 px-4 py-3 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg"
          >
            {authNotice}
          </div>
        )}

        {/* Nepali Ready Templates Selector */}
        <section
          id="templates"
          aria-labelledby="templates-heading"
          className="mb-6 bg-white border border-slate-200 rounded-xl p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <h2
              id="templates-heading"
              className="text-sm font-semibold text-slate-900"
            >
              Nepali Ready Templates
            </h2>
            <span className="text-xs text-slate-500">
              Select a starter script or write your own below
            </span>
          </div>

          <div
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"
            role="tablist"
            aria-label="Nepali script templates"
          >
            {NEPALI_TEMPLATES.map((template) => {
              const active = selectedTemplateId === template.id;
              return (
                <button
                  key={template.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTemplateSelect(template)}
                  className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 ${
                    active
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-50/70 text-slate-800 border-slate-200 hover:bg-slate-100 hover:border-slate-300"
                  }`}
                >
                  <div className="text-xs font-semibold truncate">
                    {template.title}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 truncate ${
                      active ? "text-slate-300" : "text-slate-500"
                    }`}
                  >
                    {template.category}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Primary 2-Column Studio Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column (7 cols): Script Editor + Primary CTA + Audio Deck */}
          <section
            id="script"
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            {/* Editor Toolbar */}
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <h2 className="text-sm font-semibold text-slate-900">Script</h2>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {stats.words} words
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  ~{stats.estSeconds}s est.
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {stats.chars}/4000
                </span>
              </div>

              <div className="flex items-center gap-4 text-xs font-medium text-slate-600">
                <button
                  type="button"
                  onClick={() => void handleCopyScript()}
                  disabled={!script.trim()}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>

                {activeTemplate && (
                  <button
                    type="button"
                    onClick={() => handleTemplateSelect(activeTemplate)}
                    disabled={script === activeTemplate.script}
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Template</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setScript("");
                    setSelectedTemplateId("custom");
                  }}
                  disabled={!script}
                  className="hover:text-red-600 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Devanagari Script Textarea */}
            <div className="p-6">
              <label htmlFor="nepali-script-input" className="sr-only">
                Nepali text script to convert to speech
              </label>
              <textarea
                id="nepali-script-input"
                value={script}
                onChange={(e) => setScript(e.target.value)}
                rows={8}
                maxLength={4000}
                placeholder="यहाँ नेपाली वा अंग्रेजी पाठ लेख्नुहोस् वा माथिको टेम्प्लेट छान्नुहोस्..."
                className="w-full font-devanagari text-[18px] leading-[1.9] text-slate-900 placeholder:text-slate-400 bg-transparent resize-y min-h-[220px] focus:outline-none"
              />

              {/* Single Dominant Studio Primary CTA */}
              <div className="mt-5 pt-5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-slate-500">
                  Voice:{" "}
                  <span className="font-medium text-slate-900">
                    {selectedVoiceDisplayName}
                  </span>
                  {activeCustomVoice && (
                    <span className="text-slate-400"> (Custom)</span>
                  )}
                  <span className="mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  Style:{" "}
                  <span className="font-medium text-slate-900">
                    {currentPreset.label}
                  </span>
                </p>

                <button
                  type="button"
                  disabled={isGenerating || !script.trim()}
                  onClick={() => void generateSpeech()}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 whitespace-nowrap shrink-0"
                >
                  {isGenerating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                  <span>
                    {isGenerating ? "Generating Speech…" : "Generate Speech"}
                  </span>
                </button>
              </div>
            </div>

            {/* Audio Deck separated by hairline divider */}
            <div id="player" className="border-t border-slate-200 bg-white">
              <WaveformPlayer
                audioUrl={activeAudioUrl}
                peaks={activePeaks}
                duration={activeDuration}
                voiceLabel={activeVoiceLabel}
                styleLabel={activeStyleLabel}
                isLoading={isGenerating}
                error={error}
                onRetry={() => void generateSpeech()}
                onGenerate={() => void generateSpeech()}
              />
            </div>
          </section>

          {/* Right Column (5 cols): Voices (with Instant Previews & Custom Voice Studio), Delivery, Takes & Ad */}
          <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Voice Selection with Instant Sample Previews + Custom Voices */}
            <div id="voice" className="p-6">
              <div className="flex items-center justify-between gap-3 mb-2">
                <h2 className="text-sm font-semibold text-slate-900">Voices</h2>
                <button
                  type="button"
                  onClick={() => setShowVoiceStudio((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 transition-colors whitespace-nowrap shrink-0"
                >
                  {showVoiceStudio ? (
                    <span>Close Studio</span>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      <span>Record / Custom Voice</span>
                    </>
                  )}
                </button>
              </div>

              <p className="text-xs text-slate-500 mb-4">
                Click the play icon on any voice to hear a free Nepali sample
                before generating.
              </p>

              {previewError && (
                <p className="mb-3 text-xs text-red-600">{previewError}</p>
              )}

              {/* User's Private Custom Voices (if any) */}
              {customVoices.length > 0 && (
                <div className="mb-4">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 mb-1.5">
                    <span>Your Custom Voices</span>
                    <span className="font-mono tabular-nums">
                      {customVoices.length} saved
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                    {customVoices.map((profile) => {
                      const selected = selectedCustomVoiceId === profile.id;
                      const isPlayingThis = previewPlayingId === profile.id;
                      return (
                        <div
                          key={profile.id}
                          className={`py-2.5 px-2 -mx-2 rounded-lg flex items-center gap-2.5 transition-colors ${
                            selected ? "bg-slate-50" : "hover:bg-slate-50/70"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              void handleToggleCustomSamplePreview(profile)
                            }
                            aria-label={
                              isPlayingThis
                                ? `Stop ${profile.name} preview`
                                : `Preview ${profile.name}`
                            }
                            title={
                              profile.sampleAudioUrl
                                ? "Play recorded reference sample"
                                : `Preview matched ${profile.baseVoice} voice`
                            }
                            className={`inline-flex items-center justify-center w-8 h-8 rounded-full border shrink-0 transition-colors ${
                              isPlayingThis
                                ? "border-red-600 bg-red-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900"
                            }`}
                          >
                            {isPlayingThis ? (
                              <Square className="w-3 h-3 fill-current" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomVoiceId(profile.id);
                              setVoice(profile.baseVoice);
                            }}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex items-center gap-1.5 text-sm">
                              <span className="font-semibold text-slate-900 truncate">
                                {profile.name}
                              </span>
                              <span aria-hidden="true" className="text-slate-300">
                                ·
                              </span>
                              <span className="text-xs text-slate-500 truncate">
                                {profile.register}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {profile.source === "recorded"
                                ? "Matched from recording"
                                : "Custom designed"}{" "}
                              · Base {profile.baseVoice}
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomVoice(profile.id)}
                            aria-label={`Delete ${profile.name}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded transition-colors shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>

                          <span
                            aria-hidden="true"
                            className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                              selected
                                ? "border-red-600 bg-red-600"
                                : "border-slate-300 bg-white"
                            }`}
                          >
                            {selected && (
                              <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Standard 5 Studio Voices with Built-in Sample Preview Player */}
              <div
                className="divide-y divide-slate-100 border-t border-b border-slate-100"
                role="radiogroup"
                aria-label="Studio voices"
              >
                {VOICE_OPTIONS.map((option) => {
                  const selected =
                    !selectedCustomVoiceId && voice === option.id;
                  const isPreviewLoading = previewLoadingId === option.id;
                  const isPreviewPlaying = previewPlayingId === option.id;

                  return (
                    <div
                      key={option.id}
                      className={`py-3 px-2 -mx-2 rounded-lg transition-colors flex items-start gap-3 ${
                        selected ? "bg-slate-50" : "hover:bg-slate-50/70"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleStudioPreview(option.id)}
                        disabled={isPreviewLoading}
                        aria-label={
                          isPreviewPlaying
                            ? `Stop ${option.label} voice preview`
                            : `Listen to ${option.label} voice sample`
                        }
                        title={
                          isPreviewPlaying
                            ? "Stop preview"
                            : `Listen to ${option.label} Nepali sample`
                        }
                        className={`mt-0.5 inline-flex items-center justify-center w-8 h-8 rounded-full border shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 ${
                          isPreviewPlaying
                            ? "border-red-600 bg-red-600 text-white"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:text-slate-900"
                        }`}
                      >
                        {isPreviewLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isPreviewPlaying ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => {
                          setSelectedCustomVoiceId(null);
                          setVoice(option.id);
                        }}
                        className="min-w-0 flex-1 text-left flex items-start justify-between gap-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 rounded"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {option.label}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-xs text-slate-500">
                              {option.register}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                            {option.description}
                          </p>
                        </div>

                        <span
                          aria-hidden="true"
                          className={`mt-1 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                            selected
                              ? "border-red-600 bg-red-600"
                              : "border-slate-300 bg-white"
                          }`}
                        >
                          {selected && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                          )}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Inline Custom Voice Recorder & Designer */}
              {showVoiceStudio ? (
                <CustomVoiceStudio
                  isSignedIn={Boolean(user)}
                  onSaveVoice={handleSaveCustomVoice}
                  onClose={() => setShowVoiceStudio(false)}
                />
              ) : (
                <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-600">
                  <span>Want your own voice style?</span>
                  <button
                    type="button"
                    onClick={() => setShowVoiceStudio(true)}
                    className="inline-flex items-center gap-1.5 font-medium text-slate-900 hover:text-red-600 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Open Voice Recorder</span>
                  </button>
                </div>
              )}
            </div>

            {/* Delivery Style */}
            <div className="p-6 border-t border-slate-200">
              <div className="flex items-center justify-between gap-4 mb-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Delivery Style
                </h2>
                <span className="text-xs text-slate-500">
                  {currentPreset.label}
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-lg mb-4">
                {STYLE_PRESETS.map((preset) => {
                  const active = presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handlePresetSelect(preset.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? "bg-white text-slate-900 shadow-xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <label
                htmlFor="style-direction"
                className="block text-xs font-medium text-slate-600 mb-1.5"
              >
                Voiceover direction
              </label>
              <textarea
                id="style-direction"
                value={customStyle}
                onChange={(e) => {
                  setCustomStyle(e.target.value);
                  setPresetId("custom");
                }}
                rows={3}
                maxLength={240}
                placeholder="Describe tone, pacing, or pronunciation guidance..."
                className="w-full px-3 py-2 text-xs leading-relaxed text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:border-slate-400 focus:outline-none transition-colors resize-none"
              />
            </div>

            {/* Private User Takes History */}
            <div id="takes" className="p-6 border-t border-slate-200">
              <div className="flex items-center justify-between gap-4 mb-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Your Private Takes
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {user ? `${takes.length} synced` : `${takes.length} this tab`}
                </span>
              </div>

              <p className="text-xs text-slate-500 mb-3 leading-relaxed">
                {user
                  ? "Visible only to your signed-in account. Audio files stay strictly private to your browser."
                  : "Isolated to this browser tab only—never shown to other visitors. Sign in with Google to save scripts across devices."}
              </p>

              {loadingTakes ? (
                <div className="py-4 flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Loading your private takes…</span>
                </div>
              ) : takes.length === 0 ? (
                <p className="text-xs text-slate-500 leading-relaxed py-2 border-t border-slate-100">
                  No voiceovers generated in this session yet. Choose a template
                  or write your Nepali script and click Generate Speech.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 border-t border-slate-100 max-h-[260px] overflow-y-auto">
                  {takes.map((take) => {
                    const isActive = activeTakeId === take.id;
                    return (
                      <li
                        key={take.id}
                        className={`py-3 flex items-center justify-between gap-3 ${
                          isActive ? "bg-slate-50/80 -mx-3 px-3 rounded-lg" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectTake(take)}
                          className="min-w-0 flex-1 text-left group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 rounded"
                        >
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-slate-900 group-hover:text-red-600 transition-colors">
                              {take.voice}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-slate-500 truncate">
                              {take.styleLabel}
                            </span>
                            {take.durationSec !== null && (
                              <>
                                <span
                                  aria-hidden="true"
                                  className="text-slate-300"
                                >
                                  ·
                                </span>
                                <span className="font-mono tabular-nums text-slate-500 shrink-0">
                                  {formatTime(take.durationSec)}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="font-devanagari text-xs text-slate-600 truncate mt-1">
                            {take.text}
                          </p>
                          <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                            {formatTimestamp(take.createdAt)}
                            {!take.audioUrl && " · Click to re-synthesize"}
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSelectTake(take)}
                            aria-label={`Load take with ${take.voice}`}
                            title={
                              take.audioUrl
                                ? "Load in player"
                                : "Re-synthesize take"
                            }
                            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>

                          {take.audioUrl && (
                            <button
                              type="button"
                              onClick={() => handleDownloadTake(take)}
                              aria-label={`Download WAV for ${take.voice}`}
                              title="Download WAV"
                              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleDeleteTake(take.id)}
                            aria-label="Remove take"
                            title="Remove take"
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-slate-100 rounded-md transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Sidebar Advertisement / Sponsor Banner Slot */}
            <AdBannerSlot
              variant="sidebar"
              slotId="swara-sidebar-rectangle"
              headline="Promote your Nepali business here"
              description="Reach content creators, real estate agencies, and digital marketers across Nepal right inside the voiceover workspace."
              dimensionsLabel="300 × 250"
            />
          </aside>
        </div>

        {/* Mid-Page Leaderboard Advertisement Banner */}
        <div className="mt-8">
          <AdBannerSlot
            variant="leaderboard"
            slotId="swara-mid-leaderboard"
            headline="Featured Sponsor & Banner Space Available"
            description="Showcase your brand, real estate project, YouTube channel, or Nepali digital service to daily visitors on text2speech.amritkarki.info.np."
            dimensionsLabel="728 × 90"
          />
        </div>

        {/* Advertise & Partner Placements Overview */}
        <section
          id="advertise"
          aria-labelledby="advertise-heading"
          className="mt-12 pt-10 border-t border-slate-200"
        >
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div className="max-w-2xl">
              <h2
                id="advertise-heading"
                className="text-lg font-semibold tracking-tight text-slate-900"
              >
                Advertise &amp; Sponsor Swara Studio
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Swara Studio is free for everyone for 6 months—supported by
                clean, non-intrusive ad placements for Nepali businesses and
                creators.
              </p>
            </div>

            <a
              href={CONTACT_INFO.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Book Banner on WhatsApp</span>
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Placement 01</span>
                <span className="font-mono tabular-nums">728 × 90</span>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-slate-900">
                Workspace Leaderboard Banner
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Full-width banner positioned directly beneath the script editor
                and waveform player for high visibility during downloads.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Placement 02</span>
                <span className="font-mono tabular-nums">300 × 250</span>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-slate-900">
                Studio Sidebar Card
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Companion sponsor space paired next to voice controls and takes,
                ideal for local brands, courses, or property listings.
              </p>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Placement 03</span>
                <span className="font-mono tabular-nums">Custom</span>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-slate-900">
                Featured Template &amp; Brand Mention
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Sponsor a dedicated Nepali voiceover template or footer partner
                spotlight. Contact {CONTACT_INFO.phoneDisplay} to reserve.
              </p>
            </div>
          </div>
        </section>

        {/* Visible FAQ Section aligned with FAQPage JSON-LD */}
        <section
          id="faq"
          aria-labelledby="faq-heading"
          className="mt-12 pt-10 border-t border-slate-200"
        >
          <div className="max-w-3xl mb-6">
            <h2
              id="faq-heading"
              className="text-lg font-semibold tracking-tight text-slate-900"
            >
              Frequently Asked Questions
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Key details about Nepali Devanagari voice synthesis, audio
              quality, and export formats.
            </p>
          </div>

          <dl className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div>
              <dt className="text-sm font-semibold text-slate-900">
                How does Nepali Devanagari text-to-speech work in Swara Studio?
              </dt>
              <dd className="mt-2 text-sm leading-relaxed text-slate-600">
                Paste or type any Nepali Devanagari or English script into the
                editor, choose one of the five studio voices and a delivery
                style, and click Generate Speech to synthesize natural voiceover
                audio with an interactive waveform preview.
              </dd>
            </div>

            <div>
              <dt className="text-sm font-semibold text-slate-900">
                What audio format can I download for video editing and reels?
              </dt>
              <dd className="mt-2 text-sm leading-relaxed text-slate-600">
                Every generated voiceover exports directly as an uncompressed 24
                kHz, 16-bit mono WAV file ready for CapCut, Premiere Pro,
                DaVinci Resolve, and social media reels.
              </dd>
            </div>

            <div>
              <dt className="text-sm font-semibold text-slate-900">
                Can I customize the voiceover tone for ads, news, or narration?
              </dt>
              <dd className="mt-2 text-sm leading-relaxed text-slate-600">
                Yes. You can switch between Commercial Ad, Energetic Reel, News
                Anchor, and Calm Narrator presets or write custom voiceover
                direction to control pacing and intonation.
              </dd>
            </div>
          </dl>
        </section>
      </main>

      {/* Full Contact & Social Footer */}
      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-6 py-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pb-6 border-b border-slate-100">
            <div>
              <p className="text-sm font-bold text-slate-900">Swara Studio</p>
              <p className="mt-1.5 text-xs text-slate-600 leading-relaxed max-w-xs">
                Free Nepali Devanagari text-to-speech studio hosted at{" "}
                <a
                  href={CONTACT_INFO.subdomainUrl}
                  className="text-slate-900 hover:underline underline-offset-4"
                >
                  text2speech.amritkarki.info.np
                </a>
                . Free launch access for 6 months with private per-user
                sessions.
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-900">
                Contact &amp; Ad Inquiries
              </p>
              <ul className="mt-2.5 space-y-2 text-xs text-slate-600">
                <li>
                  <a
                    href={`mailto:${CONTACT_INFO.email}`}
                    className="inline-flex items-center gap-2 hover:text-slate-900 transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>{CONTACT_INFO.email}</span>
                  </a>
                </li>
                <li>
                  <a
                    href={CONTACT_INFO.phoneHref}
                    className="inline-flex items-center gap-2 font-mono tabular-nums hover:text-slate-900 transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>{CONTACT_INFO.phoneDisplay}</span>
                  </a>
                </li>
                <li>
                  <a
                    href={CONTACT_INFO.whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 hover:text-slate-900 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5 text-slate-400" />
                    <span>WhatsApp: {CONTACT_INFO.phoneDisplay}</span>
                  </a>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-xs font-semibold text-slate-900">
                Connect with {CONTACT_INFO.ownerName}
              </p>
              <ul className="mt-2.5 space-y-2 text-xs text-slate-600">
                <li>
                  <a
                    href={CONTACT_INFO.instagramHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 transition-colors"
                  >
                    <span>Instagram (@{CONTACT_INFO.socialUsername})</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                </li>
                <li>
                  <a
                    href={CONTACT_INFO.facebookHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 transition-colors"
                  >
                    <span>Facebook (@{CONTACT_INFO.socialUsername})</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                </li>
                <li>
                  <a
                    href={CONTACT_INFO.websiteHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-slate-900 transition-colors"
                  >
                    <span>amritkarki.info.np</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <span>
              © {new Date().getFullYear()} {CONTACT_INFO.ownerName} · Swara
              Studio
            </span>
            <span>24 kHz 16-bit WAV audio · Nepali Devanagari TTS</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
