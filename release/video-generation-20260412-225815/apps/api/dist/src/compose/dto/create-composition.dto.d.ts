export declare class CreateCompositionDto {
    transitionConfig?: Record<string, unknown>;
    subtitleConfig?: Record<string, unknown>;
    narrationMode?: 'tts' | 'upload';
    narrationAssetId?: string;
    voice?: string;
    previewOnly?: boolean;
    previewDurationSec?: number;
}
