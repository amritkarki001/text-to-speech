import "dotenv/config";
import crypto from "crypto";
import express from "express";
import type { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_VOICES = new Set(["Kore", "Puck", "Charon", "Fenrir", "Zephyr"]);
const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/wav",
  "audio/x-wav",
  "audio/mp3",
  "audio/mpeg",
  "audio/ogg",
  "audio/mp4",
  "audio/aac",
]);

const VOICE_PREVIEW_CONFIG: Record<string, { text: string; style: string }> = {
  Kore: {
    text: "नमस्ते, म कोरे हुँ। तपाईंको नेपाली विज्ञापन र व्यवसायिक स्क्रिप्ट म स्पष्ट र आकर्षक शैलीमा बोल्नेछु।",
    style: "Warm, clear Nepali commercial announcer voice",
  },
  Puck: {
    text: "नमस्ते साथीहरू, म पक हुँ! टिकटक, रिल्स र सर्ट भिडियोका लागि म ऊर्जाशील शैलीमा आवाज दिन्छु।",
    style: "Bright, upbeat, energetic Nepali social media presenter voice",
  },
  Charon: {
    text: "नमस्कार, म क्यारोन हुँ। समाचार वाचन र गम्भीर प्रस्तुतीका लागि म स्पष्ट र आत्मविश्वासी स्वरमा बोल्छु।",
    style: "Deep, authoritative, composed Nepali broadcast baritone voice",
  },
  Fenrir: {
    text: "नमस्ते, म फेनरिर हुँ। सूचना, घोषणा र जानकारीमूलक स्क्रिप्टहरू म सन्तुलित र प्रष्ट रूपमा प्रस्तुत गर्छु।",
    style: "Steady, grounded, articulate Nepali announcer voice",
  },
  Zephyr: {
    text: "नमस्ते, म जेफर हुँ। कथा वाचन र युट्युब भिडियोका लागि म सहज र आत्मीय शैलीमा कुरा गर्छु।",
    style: "Smooth, calm, conversational Nepali storyteller voice",
  },
};

const MAX_TEXT_LENGTH = 4000;
const MAX_STYLE_LENGTH = 360;
const MAX_ANALYZE_AUDIO_BYTES = 3.5 * 1024 * 1024;
const SESSION_COOKIE_NAME = "swara_sid";
const DAILY_FREE_LIMIT = 30;
const FREE_LAUNCH_MONTHS = 6;

const DEFAULT_OWNER_EMAILS = [
  "wokwithsudhir@gmail.com",
  "sudhir4657@gmail.com",
];

function getUnlimitedOwnerEmails(): Set<string> {
  const emails = new Set<string>(DEFAULT_OWNER_EMAILS);
  const envList = process.env.UNLIMITED_OWNER_EMAILS || "";
  for (const raw of envList.split(",")) {
    const cleaned = raw.trim().toLowerCase();
    if (cleaned && cleaned.includes("@")) {
      emails.add(cleaned);
    }
  }
  return emails;
}

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(__dirname, "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf8")) as {
        projectId?: string;
      };
      if (parsed.projectId) return parsed.projectId;
    }
  } catch {
    // Fallback below if config unreadable
  }
  return "";
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedGoogleCerts: Record<string, string> | null = null;
let cachedGoogleCertsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedGoogleCerts && now < cachedGoogleCertsExpiresAt) {
    return cachedGoogleCerts;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error("Could not fetch Firebase token verification keys.");
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedGoogleCerts = certs;
  cachedGoogleCertsExpiresAt = now + Math.max(300, maxAgeSec) * 1000;
  return certs;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseBearerToken(
  authHeader: string | undefined
): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !FIREBASE_PROJECT_ID) return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
  if (!match) return null;

  try {
    const token = match[1];
    const [headerB64, payloadB64, signatureB64] = token.split(".");
    const header = JSON.parse(
      Buffer.from(headerB64, "base64url").toString("utf8")
    ) as { alg?: string; kid?: string };
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== "RS256" || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      typeof payload.sub !== "string" ||
      payload.sub.length === 0 ||
      typeof payload.exp !== "number" ||
      payload.exp <= nowSec ||
      typeof payload.iat !== "number" ||
      payload.iat > nowSec + 120
    ) {
      return null;
    }

    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigBuf = Buffer.from(signatureB64, "base64url");
    if (!verifier.verify(certPem, sigBuf)) return null;

    return {
      uid: payload.sub,
      email: typeof payload.email === "string" ? payload.email.toLowerCase() : "",
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

async function isRequestFromUnlimitedOwner(req: Request): Promise<boolean> {
  const verified = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!verified || !verified.emailVerified || !verified.email) return false;
  return getUnlimitedOwnerEmails().has(verified.email);
}

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString("hex");

// Shared Gemini client for multimodal voice analysis
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta Gemini client for TTS models
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

interface TtsRequestBody {
  text?: unknown;
  voice?: unknown;
  style?: unknown;
  language?: unknown;
  useVoiceDesign?: unknown;
}

interface AnalyzeVoiceRequestBody {
  audioBase64?: unknown;
  mimeType?: unknown;
}

interface ApiErrorLike {
  status?: number;
  code?: number | string;
  message?: string;
}

interface DailyUsageEntry {
  dayKey: string;
  count: number;
}

const sessionUsageMap = new Map<string, DailyUsageEntry>();
const voicePreviewCache = new Map<string, Buffer>();
const voicePreviewInFlight = new Map<string, Promise<Buffer>>();

function getUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function signSessionId(rawId: string): string {
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(rawId)
    .digest("base64url");
  return `${rawId}.${sig}`;
}

function verifySignedSessionId(cookieVal: string): string | null {
  const dotIdx = cookieVal.indexOf(".");
  if (dotIdx <= 0 || dotIdx === cookieVal.length - 1) return null;
  const rawId = cookieVal.slice(0, dotIdx);
  const sig = cookieVal.slice(dotIdx + 1);
  if (!/^[a-f0-9]{32}$/.test(rawId)) return null;

  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(rawId)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  return rawId;
}

function parseCookies(headerValue: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!headerValue) return cookies;
  for (const part of headerValue.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

function formatSessionCookie(signedValue: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(signedValue)}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function getOrCreateSession(req: Request, res: Response): string {
  const cookies = parseCookies(req.headers.cookie);
  const existingSigned = cookies[SESSION_COOKIE_NAME];
  if (existingSigned) {
    const verified = verifySignedSessionId(existingSigned);
    if (verified) return verified;
  }
  const freshId = crypto.randomBytes(16).toString("hex");
  const signed = signSessionId(freshId);
  res.setHeader("Set-Cookie", formatSessionCookie(signed, 60 * 60 * 24 * 30));
  return freshId;
}

function getDailyUsage(sessionId: string): DailyUsageEntry {
  const today = getUtcDayKey();
  const entry = sessionUsageMap.get(sessionId);
  if (!entry || entry.dayKey !== today) {
    const fresh: DailyUsageEntry = { dayKey: today, count: 0 };
    sessionUsageMap.set(sessionId, fresh);
    if (sessionUsageMap.size > 10000) {
      for (const [key, value] of sessionUsageMap.entries()) {
        if (value.dayKey !== today) {
          sessionUsageMap.delete(key);
        }
      }
    }
    return fresh;
  }
  return entry;
}

function isTrustedSameOriginPost(req: Request): boolean {
  const customHeader = req.headers["x-requested-with"];
  if (customHeader === "SwaraStudio") {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers["x-forwarded-host"] || req.headers.host || "")
    .toString()
    .split(",")[0]
    .trim();
  if (!origin || !host) return false;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

function parseErrorStatus(err: unknown): number {
  const e = err as ApiErrorLike | undefined;
  if (typeof e?.status === "number") return e.status;
  if (typeof e?.code === "number") return e.code;
  const msg = String(e?.message ?? "");
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) return 429;
  if (msg.includes("403") || msg.includes("PERMISSION_DENIED")) return 403;
  if (msg.includes("404") || msg.includes("NOT_FOUND")) return 404;
  if (
    msg.includes("400") ||
    msg.includes("INVALID_ARGUMENT") ||
    msg.includes("API_KEY_INVALID")
  )
    return 400;
  return 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function synthesizeWithRetry(params: {
  text: string;
  voice: string;
  style: string;
  language?: string;
  useVoiceDesign?: boolean;
}) {
  const { text, voice, style, language, useVoiceDesign } = params;

  const buildRequest = (modelName: string, includeLanguage: boolean) => {
    const speechEntry: { voice: string; language?: string } = { voice };
    if (includeLanguage && language) {
      speechEntry.language = language;
    }

    const textBlock: {
      type: "text";
      text: string;
      annotations?: Array<{ type: "speech_metadata"; style: string }>;
    } = {
      type: "text",
      text,
    };

    if (style) {
      textBlock.annotations = [
        {
          type: "speech_metadata",
          style,
        },
      ];
    }

    return {
      model: modelName,
      input: [textBlock],
      response_format: { type: "audio" as const },
      generation_config: {
        speech_config: [speechEntry],
      },
      store: false,
    };
  };

  let activeModel = useVoiceDesign
    ? "gemini-3.8-flash-tts"
    : "gemini-3.8-flash-lite-tts";
  let switchedModel = false;
  let includeLanguage = Boolean(language);
  let lastError: unknown;

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const interaction = await audioAi.interactions.create(
        buildRequest(activeModel, includeLanguage) as Parameters<
          typeof audioAi.interactions.create
        >[0]
      );
      const outputAudio = (
        interaction as { output_audio?: { data?: string; mime_type?: string } }
      ).output_audio;
      if (!outputAudio?.data) {
        throw new Error("No audio data was returned by the speech model.");
      }
      return {
        audioBase64: outputAudio.data,
        mimeType: outputAudio.mime_type || "audio/wav",
        modelUsed: activeModel,
      };
    } catch (err) {
      lastError = err;
      const status = parseErrorStatus(err);
      const msg = String((err as ApiErrorLike)?.message ?? "");

      // If BCP-47 language tag isn't accepted by speech_config, retry without language
      if (includeLanguage && status === 400 && !msg.includes("API_KEY_INVALID")) {
        includeLanguage = false;
        continue;
      }

      // Fail over to the alternate Gemini 3.8 TTS tier on 429/404/400 so previews & TTS stay responsive
      if (
        !switchedModel &&
        (status === 429 || status === 404 || status === 400) &&
        !msg.includes("API_KEY_INVALID")
      ) {
        activeModel =
          activeModel === "gemini-3.8-flash-tts"
            ? "gemini-3.8-flash-lite-tts"
            : "gemini-3.8-flash-tts";
        switchedModel = true;
        continue;
      }

      if ((status === 429 || status >= 500) && attempt < 2) {
        await sleep(600 * Math.pow(2, attempt));
        continue;
      }

      break;
    }
  }

  throw lastError;
}

const VOICE_CACHE_DIR = path.resolve(__dirname, ".voice-cache");

async function getOrGenerateVoicePreview(voiceId: string): Promise<Buffer> {
  if (!ALLOWED_VOICES.has(voiceId)) {
    throw new Error("Invalid voice ID");
  }

  const cached = voicePreviewCache.get(voiceId);
  if (cached) return cached;

  // Check disk cache with strict path confinement
  const diskPath = path.resolve(VOICE_CACHE_DIR, `${voiceId}.wav`);
  if (
    diskPath.startsWith(VOICE_CACHE_DIR + path.sep) &&
    fs.existsSync(diskPath)
  ) {
    const fileBuf = fs.readFileSync(diskPath);
    if (fileBuf.length > 44) {
      voicePreviewCache.set(voiceId, fileBuf);
      return fileBuf;
    }
  }

  const existingPromise = voicePreviewInFlight.get(voiceId);
  if (existingPromise) return existingPromise;

  const config = VOICE_PREVIEW_CONFIG[voiceId];
  const promise = synthesizeWithRetry({
    text: config.text,
    voice: voiceId,
    style: config.style,
    language: "ne-NP",
    useVoiceDesign: false,
  })
    .then((result) => {
      const wavBuffer = Buffer.from(result.audioBase64, "base64");
      voicePreviewCache.set(voiceId, wavBuffer);
      try {
        fs.mkdirSync(VOICE_CACHE_DIR, { recursive: true });
        if (diskPath.startsWith(VOICE_CACHE_DIR + path.sep)) {
          fs.writeFileSync(diskPath, wavBuffer);
        }
      } catch {
        // Non-fatal if filesystem is read-only
      }
      return wavBuffer;
    })
    .finally(() => {
      voicePreviewInFlight.delete(voiceId);
    });

  voicePreviewInFlight.set(voiceId, promise);
  return promise;
}

async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  const PORT = Number(process.env.PORT) || 3000;

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  app.use(express.json({ limit: "6mb" }));

  const publicDir = path.resolve(__dirname, "public");
  const distDir = path.resolve(__dirname, "dist");

  app.get("/robots.txt", (_req: Request, res: Response) => {
    const filePath = fs.existsSync(path.join(distDir, "robots.txt"))
      ? path.join(distDir, "robots.txt")
      : path.join(publicDir, "robots.txt");
    res.type("text/plain; charset=utf-8");
    if (fs.existsSync(filePath)) {
      res.sendFile(filePath);
    } else {
      res.send(
        "User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://text2speech.amritkarki.info.np/sitemap.xml\n"
      );
    }
  });

  app.get("/sitemap.xml", (_req: Request, res: Response) => {
    const filePath = fs.existsSync(path.join(distDir, "sitemap.xml"))
      ? path.join(distDir, "sitemap.xml")
      : path.join(publicDir, "sitemap.xml");
    res.type("application/xml; charset=utf-8");
    if (fs.existsSync(filePath)) {
      res.sendFile(filePath);
    } else {
      res.status(404).send("Sitemap not found");
    }
  });

  app.get("/ads.txt", (_req: Request, res: Response) => {
    const filePath = fs.existsSync(path.join(distDir, "ads.txt"))
      ? path.join(distDir, "ads.txt")
      : path.join(publicDir, "ads.txt");
    res.type("text/plain; charset=utf-8");
    if (fs.existsSync(filePath)) {
      res.sendFile(filePath);
    } else {
      res.status(404).send("");
    }
  });

  app.get("/api/health", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ ok: true });
  });

  // Static studio voice preview samples (cached server-side so users listen without spending quota)
  app.get("/api/voice-preview/:voiceId", async (req: Request, res: Response) => {
    try {
      const voiceId = String(req.params.voiceId || "").trim();
      if (!ALLOWED_VOICES.has(voiceId)) {
        res.status(400).json({ error: "Unknown voice preview requested." });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error:
            "Speech preview is unavailable until GEMINI_API_KEY is configured.",
        });
        return;
      }

      const wavBuffer = await getOrGenerateVoicePreview(voiceId);
      res.setHeader("Content-Type", "audio/wav");
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.setHeader("Content-Length", String(wavBuffer.length));
      res.send(wavBuffer);
    } catch (err) {
      const status = parseErrorStatus(err);
      const rawMessage = String(
        (err as ApiErrorLike)?.message ?? "Voice preview failed."
      );
      console.error("[/api/voice-preview] Error:", rawMessage);
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: "Could not load voice sample right now. Please try again.",
      });
    }
  });

  // Analyze a user's recorded voice sample into a private Voice Design persona (never stored on server)
  app.post("/api/voice-profile/analyze", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store, private, must-revalidate");
    res.setHeader("Vary", "Cookie");

    try {
      if (!isTrustedSameOriginPost(req)) {
        res.status(403).json({ error: "Blocked cross-origin request." });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: "GEMINI_API_KEY is not configured on the server.",
        });
        return;
      }

      const body = (req.body ?? {}) as AnalyzeVoiceRequestBody;
      const rawBase64 =
        typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
      const rawMime =
        typeof body.mimeType === "string"
          ? body.mimeType.split(";")[0].trim().toLowerCase()
          : "";

      if (!rawBase64) {
        res.status(400).json({ error: "Please record or upload a voice sample first." });
        return;
      }

      const normalizedMime = ALLOWED_AUDIO_MIMES.has(rawMime)
        ? rawMime === "audio/x-wav"
          ? "audio/wav"
          : rawMime
        : "audio/webm";

      const audioBuffer = Buffer.from(rawBase64, "base64");
      if (audioBuffer.length < 512) {
        res.status(400).json({
          error: "Recording is too short. Please speak for at least 3–5 seconds.",
        });
        return;
      }
      if (audioBuffer.length > MAX_ANALYZE_AUDIO_BYTES) {
        res.status(400).json({
          error: "Audio sample is too large. Please keep recordings under 25 seconds.",
        });
        return;
      }

      let rawJson = "{}";
      let analyzed = false;
      let lastAnalyzeErr: unknown;
      const analyzeModels = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];

      for (const modelName of analyzeModels) {
        try {
          const interaction = await ai.interactions.create({
            model: modelName,
            input: [
              {
                type: "audio",
                mime_type: normalizedMime,
                data: rawBase64,
              },
              {
                type: "text",
                text:
                  "Listen carefully to this speaker's voice recording (likely Nepali or South Asian English). " +
                  "Analyze the speaker's vocal pitch, warmth, timbre, pacing, energy, and cadence so a Voice Design TTS model can closely match their vocal character and speaking style. " +
                  "Choose the single closest base voice from: Kore (warm, clear medium), Puck (bright, energetic higher/youthful), Charon (deep, resonant baritone), Fenrir (steady, grounded medium-low), Zephyr (smooth, calm conversational). " +
                  "Return concise JSON with closestBaseVoice, register (2-3 descriptive words separated by ' · ', max 45 chars), and personaPrompt (a rich, actionable Voice Design style instruction under 240 characters describing vocal timbre, pitch, pace, warmth, and Nepali cadence without referencing any person's name).",
              },
            ],
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: {
                type: "object",
                properties: {
                  closestBaseVoice: {
                    type: "string",
                    enum: ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"],
                  },
                  register: {
                    type: "string",
                    description:
                      "Short 2-3 word acoustic summary like Warm · Measured Baritone",
                  },
                  personaPrompt: {
                    type: "string",
                    description:
                      "Voice Design style prompt under 240 characters",
                  },
                },
                required: ["closestBaseVoice", "register", "personaPrompt"],
              },
            },
            ...(modelName === "gemini-4-hydrogen"
              ? { generation_config: { thinking_level: "low" as const } }
              : {}),
            store: false,
          });
          rawJson = interaction.output_text?.trim() || "{}";
          analyzed = true;
          break;
        } catch (err) {
          lastAnalyzeErr = err;
          const errStatus = parseErrorStatus(err);
          if (errStatus === 429 || errStatus >= 500) {
            continue;
          }
          throw err;
        }
      }
      if (!analyzed) {
        throw lastAnalyzeErr || new Error("Voice analysis failed.");
      }

      const parsed = JSON.parse(rawJson) as {
        closestBaseVoice?: string;
        register?: string;
        personaPrompt?: string;
      };

      const baseVoice =
        parsed.closestBaseVoice && ALLOWED_VOICES.has(parsed.closestBaseVoice)
          ? parsed.closestBaseVoice
          : "Kore";
      const register = (parsed.register || "Custom · Matched Tone")
        .trim()
        .slice(0, 60);
      const personaPrompt = (
        parsed.personaPrompt ||
        "Natural Nepali voice with balanced warmth, clear articulation, and steady conversational pacing."
      )
        .trim()
        .slice(0, 300);

      res.json({
        baseVoice,
        register,
        personaPrompt,
      });
    } catch (err) {
      const status = parseErrorStatus(err);
      const rawMessage = String(
        (err as ApiErrorLike)?.message ?? "Voice analysis failed."
      );
      console.error("[/api/voice-profile/analyze] Error:", rawMessage);
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: "Could not analyze the recorded voice sample. Please try recording again clearly.",
      });
    }
  });

  // Private per-browser session cookie endpoint
  app.get("/api/session", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store, private, must-revalidate");
    res.setHeader("Vary", "Cookie, Authorization");
    const sessionId = getOrCreateSession(req, res);
    const usage = getDailyUsage(sessionId);
    const isUnlimited = await isRequestFromUnlimitedOwner(req);
    const sessionScope = crypto
      .createHash("sha256")
      .update(sessionId)
      .digest("hex")
      .slice(0, 16);

    res.json({
      sessionScope,
      dailyUsed: usage.count,
      dailyLimit: isUnlimited ? null : DAILY_FREE_LIMIT,
      isUnlimited,
      freeLaunchMonths: FREE_LAUNCH_MONTHS,
    });
  });

  // Rotate session cookie cleanly when signing out
  app.post("/api/session/reset", (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store, private, must-revalidate");
    res.setHeader("Vary", "Cookie");
    if (!isTrustedSameOriginPost(req)) {
      res.status(403).json({ error: "Forbidden request origin." });
      return;
    }
    const freshId = crypto.randomBytes(16).toString("hex");
    const signed = signSessionId(freshId);
    res.setHeader("Set-Cookie", formatSessionCookie(signed, 60 * 60 * 24 * 30));
    const sessionScope = crypto
      .createHash("sha256")
      .update(freshId)
      .digest("hex")
      .slice(0, 16);
    res.json({
      sessionScope,
      dailyUsed: 0,
      dailyLimit: DAILY_FREE_LIMIT,
      isUnlimited: false,
      freeLaunchMonths: FREE_LAUNCH_MONTHS,
    });
  });

  app.post("/api/tts", async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store, private, must-revalidate");
    res.setHeader("Vary", "Cookie, Authorization");

    try {
      if (!isTrustedSameOriginPost(req)) {
        res.status(403).json({
          error: "Blocked cross-origin request.",
          code: "FORBIDDEN_ORIGIN",
        });
        return;
      }

      const sessionId = getOrCreateSession(req, res);
      const usage = getDailyUsage(sessionId);
      const isUnlimited = await isRequestFromUnlimitedOwner(req);

      if (!isUnlimited && usage.count >= DAILY_FREE_LIMIT) {
        res.status(429).json({
          error: `You have reached today's free limit of ${DAILY_FREE_LIMIT} generations. Your quota resets daily at midnight UTC.`,
          code: "DAILY_LIMIT_REACHED",
          dailyUsed: usage.count,
          dailyLimit: DAILY_FREE_LIMIT,
          isUnlimited: false,
        });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error:
            "Speech synthesis is not configured yet. Please check your GEMINI_API_KEY in Settings > Secrets.",
          code: "MISSING_API_KEY",
        });
        return;
      }

      const body = (req.body ?? {}) as TtsRequestBody;
      const rawText = typeof body.text === "string" ? body.text.trim() : "";
      if (!rawText) {
        res.status(400).json({
          error: "Please enter text to convert to speech.",
          code: "EMPTY_TEXT",
        });
        return;
      }
      if (rawText.length > MAX_TEXT_LENGTH) {
        res.status(400).json({
          error: `Script exceeds the ${MAX_TEXT_LENGTH}-character limit.`,
          code: "TEXT_TOO_LONG",
        });
        return;
      }

      const requestedVoice =
        typeof body.voice === "string" ? body.voice.trim() : "Kore";
      const voice = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : "Kore";

      const rawStyle = typeof body.style === "string" ? body.style.trim() : "";
      const style = rawStyle.slice(0, MAX_STYLE_LENGTH);

      const rawLanguage =
        typeof body.language === "string" ? body.language.trim() : "ne-NP";
      const language = /^[a-z]{2,3}(-[A-Z]{2})?$/.test(rawLanguage)
        ? rawLanguage
        : "ne-NP";

      const useVoiceDesign = Boolean(body.useVoiceDesign);

      const result = await synthesizeWithRetry({
        text: rawText,
        voice,
        style,
        language,
        useVoiceDesign,
      });

      if (!isUnlimited) {
        usage.count += 1;
      }

      res.json({
        audioBase64: result.audioBase64,
        mimeType: result.mimeType,
        voice,
        style,
        generatedAt: new Date().toISOString(),
        dailyUsed: usage.count,
        dailyLimit: isUnlimited ? null : DAILY_FREE_LIMIT,
        isUnlimited,
      });
    } catch (err) {
      const status = parseErrorStatus(err);
      const rawMessage = String(
        (err as ApiErrorLike)?.message ?? "Speech generation failed."
      );
      console.error("[/api/tts] Error:", rawMessage);

      if (status === 403 || rawMessage.includes("API_KEY_INVALID")) {
        res.status(status).json({
          error:
            "API key access was rejected. Please verify your API key in Settings > Secrets.",
          code: "AUTH_ERROR",
        });
        return;
      }

      if (status === 429) {
        res.status(429).json({
          error:
            "Speech generation quota reached temporarily. Please wait a moment and try again.",
          code: "RATE_LIMIT",
        });
        return;
      }

      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: "Could not synthesize speech right now. Please try again.",
        details: rawMessage,
        code: "TTS_FAILED",
      });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, "index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Not found");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Swara Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
