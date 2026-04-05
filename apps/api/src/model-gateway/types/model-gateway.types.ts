export interface RewriteScriptInput {
  sourceText: string;
  style: string;
  characterProfile: string;
}

export interface GenerateImageInput {
  prompt: string;
  referenceImageUrl?: string;
}

export interface GenerateVideoInput {
  prompt: string;
  imageUrl?: string;
  durationSec?: number;
  provider?: 'doubao' | 'seeddance';
}

export interface AsrInput {
  mediaUrl: string;
}

export interface TtsInput {
  text: string;
  voice?: string;
}
