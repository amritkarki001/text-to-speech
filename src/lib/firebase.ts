import { initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  getAuth,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import type { AudioTake, VoiceId } from "../types";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("the client is offline")
    ) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
void testConnection();

const VALID_VOICES: VoiceId[] = ["Kore", "Puck", "Charon", "Fenrir", "Zephyr"];

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 128);
  return cleaned || fallback;
}

function sanitizeTemplateId(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  return cleaned || "custom";
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const uid = sanitizeId(user.uid, "");
  if (!uid) return;
  const userPath = `users/${uid}`;
  const ref = doc(db, "users", uid);
  const displayName = (user.displayName || user.email?.split("@")[0] || "Creator")
    .trim()
    .slice(0, 100);

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: displayName || "Creator",
        plan: "free_launch",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (existingSnap.data()?.displayName !== displayName && displayName) {
      await updateDoc(ref, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function loadUserTakes(uid: string): Promise<AudioTake[]> {
  const safeUid = sanitizeId(uid, "");
  if (!safeUid) return [];
  const takesPath = `users/${safeUid}/takes`;

  try {
    const q = query(
      collection(db, "users", safeUid, "takes"),
      where("ownerId", "==", safeUid),
      limit(25)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const createdAtVal = data.createdAt;
      const isoDate =
        createdAtVal instanceof Timestamp
          ? createdAtVal.toDate().toISOString()
          : new Date().toISOString();
      const rawVoice = String(data.voice || "Kore") as VoiceId;
      const voice = VALID_VOICES.includes(rawVoice) ? rawVoice : "Kore";

      return {
        id: docSnap.id,
        text: String(data.text || ""),
        voice,
        styleLabel: String(data.styleLabel || "Commercial Ad"),
        styleDirection: String(data.styleDirection || ""),
        templateId: String(data.templateId || "custom"),
        createdAt: isoDate,
        durationSec:
          typeof data.durationSec === "number" ? data.durationSec : null,
        mimeType: "audio/wav",
      };
    });
    return items
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 20);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, takesPath);
  }
}

export async function saveUserTake(
  uid: string,
  take: {
    id: string;
    text: string;
    voice: VoiceId;
    styleLabel: string;
    styleDirection: string;
    templateId: string;
    durationSec: number;
  }
): Promise<void> {
  const safeUid = sanitizeId(uid, "");
  const safeTakeId = sanitizeId(take.id, `take_${Date.now()}`);
  if (!safeUid) return;

  const docPath = `users/${safeUid}/takes/${safeTakeId}`;
  const safeVoice = VALID_VOICES.includes(take.voice) ? take.voice : "Kore";
  const safeText = take.text.trim().slice(0, 4000);
  if (!safeText) return;

  const safeStyleLabel = (take.styleLabel.trim() || "Commercial Ad").slice(0, 60);
  const safeStyleDirection = take.styleDirection.trim().slice(0, 360);
  const safeTemplateId = sanitizeTemplateId(take.templateId);
  const safeDuration = Math.max(
    0,
    Math.min(600, Number.isFinite(take.durationSec) ? Math.round(take.durationSec * 10) / 10 : 0)
  );

  try {
    await setDoc(doc(db, "users", safeUid, "takes", safeTakeId), {
      ownerId: safeUid,
      text: safeText,
      voice: safeVoice,
      styleLabel: safeStyleLabel,
      styleDirection: safeStyleDirection,
      templateId: safeTemplateId,
      durationSec: safeDuration,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function deleteUserTake(uid: string, takeId: string): Promise<void> {
  const safeUid = sanitizeId(uid, "");
  const safeTakeId = sanitizeId(takeId, "");
  if (!safeUid || !safeTakeId) return;

  const docPath = `users/${safeUid}/takes/${safeTakeId}`;
  try {
    await deleteDoc(doc(db, "users", safeUid, "takes", safeTakeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function loadUserCustomVoices(
  uid: string
): Promise<import("../types").CustomVoiceProfile[]> {
  const safeUid = sanitizeId(uid, "");
  if (!safeUid) return [];
  const voicesPath = `users/${safeUid}/customVoices`;

  try {
    const q = query(
      collection(db, "users", safeUid, "customVoices"),
      where("ownerId", "==", safeUid),
      limit(15)
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const createdAtVal = data.createdAt;
      const isoDate =
        createdAtVal instanceof Timestamp
          ? createdAtVal.toDate().toISOString()
          : new Date().toISOString();
      const rawVoice = String(data.baseVoice || "Kore") as VoiceId;
      const baseVoice = VALID_VOICES.includes(rawVoice) ? rawVoice : "Kore";
      const source = data.source === "recorded" ? "recorded" : "designed";

      return {
        id: docSnap.id,
        name: String(data.name || "Custom Voice").slice(0, 50),
        baseVoice,
        register: String(data.register || "Custom · Voice Design").slice(0, 60),
        personaPrompt: String(data.personaPrompt || "").slice(0, 320),
        source: source as "recorded" | "designed",
        createdAt: isoDate,
      };
    });
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, voicesPath);
  }
}

export async function saveUserCustomVoice(
  uid: string,
  profile: {
    id: string;
    name: string;
    baseVoice: VoiceId;
    register: string;
    personaPrompt: string;
    source: "recorded" | "designed";
  }
): Promise<void> {
  const safeUid = sanitizeId(uid, "");
  const safeVoiceId = sanitizeId(profile.id, `voice_${Date.now()}`);
  if (!safeUid) return;

  const docPath = `users/${safeUid}/customVoices/${safeVoiceId}`;
  const safeBaseVoice = VALID_VOICES.includes(profile.baseVoice)
    ? profile.baseVoice
    : "Kore";
  const safeName = (profile.name.trim() || "My Voice").slice(0, 50);
  const safeRegister = (profile.register.trim() || "Custom · Voice Design").slice(
    0,
    60
  );
  const safePrompt = (
    profile.personaPrompt.trim() ||
    "Natural Nepali voice with clear articulation and steady cadence."
  ).slice(0, 320);
  const safeSource = profile.source === "recorded" ? "recorded" : "designed";

  try {
    await setDoc(doc(db, "users", safeUid, "customVoices", safeVoiceId), {
      ownerId: safeUid,
      name: safeName,
      baseVoice: safeBaseVoice,
      register: safeRegister,
      personaPrompt: safePrompt,
      source: safeSource,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function deleteUserCustomVoice(
  uid: string,
  voiceId: string
): Promise<void> {
  const safeUid = sanitizeId(uid, "");
  const safeVoiceId = sanitizeId(voiceId, "");
  if (!safeUid || !safeVoiceId) return;

  const docPath = `users/${safeUid}/customVoices/${safeVoiceId}`;
  try {
    await deleteDoc(doc(db, "users", safeUid, "customVoices", safeVoiceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
