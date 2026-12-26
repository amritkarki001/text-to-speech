export type VoiceId = "Kore" | "Puck" | "Charon" | "Fenrir" | "Zephyr";

export interface VoiceOption {
  id: VoiceId;
  label: string;
  register: string;
  description: string;
}

export interface StylePreset {
  id: string;
  label: string;
  direction: string;
}

export interface ScriptTemplate {
  id: string;
  title: string;
  category: string;
  recommendedVoice: VoiceId;
  recommendedPresetId: string;
  script: string;
}

export interface CustomVoiceProfile {
  id: string;
  name: string;
  baseVoice: VoiceId;
  register: string;
  personaPrompt: string;
  source: "recorded" | "designed";
  createdAt: string;
  sampleAudioUrl?: string;
}

export interface AudioTake {
  id: string;
  text: string;
  voice: VoiceId;
  styleLabel: string;
  styleDirection: string;
  templateId?: string;
  createdAt: string;
  durationSec: number | null;
  audioUrl?: string;
  mimeType?: string;
}

export const CONTACT_INFO = {
  ownerName: "Amrit Karki",
  email: "sudhir4657@gmail.com",
  emailHref: "mailto:sudhir4657@gmail.com?subject=Advertising%20Inquiry%20-%20Swara%20Studio",
  phoneDisplay: "+977 9816663807",
  phoneHref: "tel:+9779816663807",
  whatsappHref:
    "https://wa.me/9779816663807?text=Namaste%20Amrit%2C%20I%20would%20like%20to%20inquire%20about%20advertising%20on%20Swara%20Studio%20(text2speech.amritkarki.info.np).",
  socialUsername: "amritkarki001",
  instagramHref: "https://instagram.com/amritkarki001",
  facebookHref: "https://facebook.com/amritkarki001",
  websiteHref: "https://amritkarki.info.np/",
  subdomainUrl: "https://text2speech.amritkarki.info.np/",
} as const;

export const NEPALI_TEMPLATES: ScriptTemplate[] = [
  {
    id: "real-estate-ad",
    title: "Real Estate Ad",
    category: "Property Promo",
    recommendedVoice: "Kore",
    recommendedPresetId: "commercial",
    script: `तपाईं सुन्दर र शान्त स्थानमा आकर्षक घडेरी वा घर खोजिरहनुभएको छ?

मुख्य सडकसँग जोडिएको, बिजुली, खानेपानी र ढलको सम्पूर्ण सुविधा भएको आकर्षक जग्गा बिक्रीमा आएको छ। घर निर्माण तथा सुरक्षित भविष्यका लागि लगानी गर्न यो सुनौलो अवसर नगुमाउनुहोस्।

थप जानकारी तथा स्थलगत अवलोकनका लागि स्क्रिनमा दिइएको नम्बरमा आजै सम्पर्क गर्नुहोस्।`,
  },
  {
    id: "reels-promo",
    title: "TikTok & Reels Hook",
    category: "Short Video",
    recommendedVoice: "Puck",
    recommendedPresetId: "reel",
    script: `रोकिनुहोस्! के तपाईं अझै पुरानै तरिकाले समय खेर फालिरहनुभएको छ?

अब घरमै बसेर मिनेटभरमै आफ्नो काम सजिलै पूरा गर्नुहोस्। हजारौं प्रयोगकर्ताले मन पराएको यो नयाँ सुविधा आजै प्रयोग गरेर हेर्नुहोस्।

पूरा जानकारीका लागि भिडियो सेभ गर्नुहोस् र क्याप्सनमा रहेको लिङ्कमा क्लिक गर्नुहोस्।`,
  },
  {
    id: "shop-offer",
    title: "Shop & Festival Offer",
    category: "Retail Ad",
    recommendedVoice: "Kore",
    recommendedPresetId: "commercial",
    script: `विशेष चाडपर्वको अवसरमा हाम्रो पसलमा महाबचत अफर सुरु भएको छ!

हरेक सामानको खरिदमा ३० प्रतिशतसम्मको आकर्षक छुट र निःशुल्क होम डेलिभरीको सुविधा उपलब्ध छ। यो अफर सीमित अवधिका लागि मात्र लागू हुनेछ।

अर्डर गर्न वा थप जानकारीका लागि अहिले नै हामीलाई म्यासेज वा कल गर्नुहोस्।`,
  },
  {
    id: "news-bulletin",
    title: "News Bulletin",
    category: "Broadcast",
    recommendedVoice: "Charon",
    recommendedPresetId: "news",
    script: `नमस्कार, मुख्य समाचारमा तपाईंलाई स्वागत छ।

आज देशभरका प्रमुख सहरहरूमा डिजिटल सेवा र प्रविधिको प्रयोग तीव्र गतिमा बढिरहेको छ। स्थानीय उद्यमी र युवाहरूले अनलाइन माध्यमबाट व्यवसाय विस्तार गर्न थालेका छन्।

विस्तृत विवरण र ताजा अपडेटका लागि हामीसँगै जोडिरहनुहोस्।`,
  },
  {
    id: "public-notice",
    title: "Public Notice",
    category: "Announcement",
    recommendedVoice: "Fenrir",
    recommendedPresetId: "news",
    script: `अत्यन्त जरुरी सूचना!

सम्पूर्ण सेवाग्राही तथा सदस्य महानुभावहरूलाई जानकारी गराइन्छ कि आउँदो आइतबारदेखि कार्यालयको नियमित सेवा बिहान १० बजेदेखि बेलुकी ५ बजेसम्म सञ्चालन हुनेछ।

सेवा लिन आउँदा आवश्यक कागजात अनिवार्य रूपमा साथमा ल्याउनुहुन अनुरोध गरिन्छ। धन्यवाद।`,
  },
  {
    id: "youtube-intro",
    title: "YouTube Intro",
    category: "Creator",
    recommendedVoice: "Zephyr",
    recommendedPresetId: "calm",
    script: `नमस्ते साथीहरू, हाम्रो च्यानलको नयाँ भिडियोमा तपाईंलाई हार्दिक स्वागत छ।

आजको भिडियोमा हामी तपाईंको दैनिक जीवनलाई सजिलो बनाउने पाँचवटा उपयोगी टिप्सको बारेमा सरल भाषामा कुरा गर्नेछौं।

यदि तपाईं च्यानलमा नयाँ हुनुहुन्छ भने कृपया सब्सक्राइब गर्नुहोस् र भिडियो अन्तिमसम्म हेर्नुहोला।`,
  },
];

export const DEFAULT_NEPALI_SCRIPT = NEPALI_TEMPLATES[0].script;

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: "Kore",
    label: "Kore",
    register: "Warm · Clear",
    description:
      "Balanced commercial voice suited for real estate promos, shop ads, and announcements.",
  },
  {
    id: "Puck",
    label: "Puck",
    register: "Bright · Engaging",
    description:
      "Upbeat, energetic presenter ideal for TikTok reels, shorts, and social videos.",
  },
  {
    id: "Charon",
    label: "Charon",
    register: "Deep · Authoritative",
    description:
      "Resonant, composed baritone for news bulletins, documentaries, and formal narration.",
  },
  {
    id: "Fenrir",
    label: "Fenrir",
    register: "Steady · Grounded",
    description:
      "Confident, measured delivery with crisp Nepali consonant articulation.",
  },
  {
    id: "Zephyr",
    label: "Zephyr",
    register: "Smooth · Conversational",
    description:
      "Natural, approachable tone for YouTube explainers and friendly storytelling.",
  },
];

export const STYLE_PRESETS: StylePreset[] = [
  {
    id: "commercial",
    label: "Commercial Ad",
    direction:
      "Clear, persuasive Nepali commercial voiceover announcer with warm energy, crisp Devanagari pronunciation, and natural pauses between sentences.",
  },
  {
    id: "reel",
    label: "Energetic Reel",
    direction:
      "Engaging, upbeat Nepali social media video voiceover with confident pacing, friendly intonation, and an inviting call to action.",
  },
  {
    id: "news",
    label: "News Anchor",
    direction:
      "Crisp, formal Nepali broadcast anchor delivering information with steady rhythm, clarity, and authority.",
  },
  {
    id: "calm",
    label: "Calm Narrator",
    direction:
      "Warm, calm, unhurried Nepali narrator speaking softly and clearly with gentle phrasing.",
  },
  {
    id: "custom",
    label: "Custom",
    direction: "",
  },
];

export const PLAYBACK_SPEEDS = [0.85, 1, 1.15, 1.25] as const;
