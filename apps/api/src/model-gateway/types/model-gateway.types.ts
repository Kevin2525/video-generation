export interface RewriteScriptInput {
  sourceText: string;
  style: string;
  characterProfile: string;
}

export interface GenerateImageInput {
  prompt: string;
  referenceImageUrl?: string;
  provider?: 'doubao' | 'infsh';
  strictProvider?: boolean;
}

export interface GenerateImageResult {
  imageUrl: string;
  raw: unknown;
  provider: 'infsh' | 'doubao' | 'fallback';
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

export interface GenerateSeriesFrameworkInput {
  keywords: string[];
  title?: string;
  characterHints?: string;
}

export interface GenerateSeriesFrameworkResult {
  style: string;
  description: string;
  provider: 'doubao' | 'fallback';
  raw?: unknown;
}
