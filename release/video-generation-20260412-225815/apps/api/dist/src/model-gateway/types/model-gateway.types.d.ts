export interface RewriteScriptInput {
    sourceText: string;
    style: string;
    characterProfile: string;
}
export interface GenerateImageInput {
    prompt: string;
    referenceImageUrl?: string;
    provider?: "doubao" | "infsh";
    strictProvider?: boolean;
}
export interface GenerateImageResult {
    imageUrl: string;
    raw: unknown;
    provider: "infsh" | "doubao" | "fallback";
}
export interface GenerateVideoInput {
    prompt: string;
    imageUrl?: string;
    durationSec?: number;
    width?: number;
    height?: number;
    provider?: "doubao" | "seeddance";
}
export interface GenerateVideoPromptInput {
    style: string;
    sceneText: string;
    characterConsistency: string;
    sceneIndex?: number;
    sceneTotal?: number;
    keyframePrompt?: string;
    keyframeImageReference?: string;
}
export interface GenerateKeyframePromptInput {
    style: string;
    sceneText: string;
    sceneIndex: number;
    sceneTotal: number;
    characterConsistency: string;
}
export interface AsrInput {
    mediaUrl: string;
}
export interface TtsInput {
    text: string;
    voice?: string;
}
export interface TtsResult {
    provider: "doubao" | "elevenlabs" | "edge-tts";
    audioUrl?: string;
    audioBuffer?: Buffer;
    mimeType?: string;
    filename?: string;
    raw?: unknown;
}
export interface GenerateSeriesFrameworkInput {
    keywords: string[];
    title?: string;
    characterHints?: string;
}
export interface GenerateSeriesFrameworkResult {
    style: string;
    description: string;
    provider: "doubao" | "fallback";
    raw?: unknown;
}
