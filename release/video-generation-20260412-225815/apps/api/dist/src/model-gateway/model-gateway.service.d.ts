import { ConfigService } from "@nestjs/config";
import { AsrInput, GenerateImageInput, GenerateImageResult, GenerateKeyframePromptInput, GenerateVideoPromptInput, GenerateSeriesFrameworkInput, GenerateSeriesFrameworkResult, GenerateVideoInput, RewriteScriptInput, TtsInput, TtsResult } from "./types/model-gateway.types";
export declare class ModelGatewayService {
    private readonly configService;
    private readonly logger;
    private infshLoginChecked;
    private infshUnavailable;
    constructor(configService: ConfigService);
    rewriteScript(input: RewriteScriptInput): Promise<string>;
    generateSeriesFramework(input: GenerateSeriesFrameworkInput): Promise<GenerateSeriesFrameworkResult>;
    generateVideoPrompt(input: GenerateVideoPromptInput): Promise<string>;
    generateKeyframePrompt(input: GenerateKeyframePromptInput): Promise<string>;
    validateScriptGenerationConfig(): void;
    generateImage(input: GenerateImageInput): Promise<GenerateImageResult>;
    generateVideo(input: GenerateVideoInput): Promise<{
        videoUrl: string;
        raw: {
            provider: "doubao" | "seeddance";
        };
    }>;
    asr(input: AsrInput): Promise<{
        text: string;
        raw: any;
    }>;
    tts(input: TtsInput): Promise<TtsResult>;
    ttsCapabilities(): Promise<{
        available: boolean;
        providers: ("doubao" | "elevenlabs" | "edge-tts")[];
        preferredProvider: "doubao" | "elevenlabs" | "edge-tts";
        voiceOptions: {
            value: string;
            label: string;
        }[];
    }>;
    private resolveTtsProviders;
    private ttsWithDoubao;
    private ttsWithElevenLabs;
    private ttsWithEdge;
    private resolveEdgeTtsProfile;
    private resolveTtsVoiceOptions;
    private resolveDoubaoTtsVoice;
    private resolveElevenLabsVoiceId;
    private resolveEdgeTtsLang;
    private required;
    private isEndpointId;
    private callDoubaoByEndpointId;
    private callDoubaoImageByEndpointId;
    private callDoubaoVideoByEndpointId;
    private tryGenerateImageWithInfsh;
    private ensureInfshLogin;
    private parseJsonLoose;
    private findFirstImageUrl;
    private findImageUrlInValue;
    private execCommand;
    private modelHttpTimeoutMs;
    private imageHttpTimeoutMs;
    private imageGenerateMaxRetries;
    private imageRetryBackoffMs;
    private isTimeoutError;
    private shouldRetryImageError;
    private formatProviderError;
    private buildPlaceholderImageUrl;
    private videoPollTimeoutMs;
    private videoPollIntervalMs;
    private sleep;
    private buildProfessionalVideoPrompt;
    private buildProfessionalKeyframePrompt;
    private buildLocalScriptRewrite;
    private tryBuildGrowthRewrite;
    private fallbackTopic;
    private parseSeriesFrameworkText;
    private pickStringField;
    private tryExtractJsonObject;
    private buildLocalSeriesFramework;
    private pickText;
    private pickUrl;
    private pickString;
}
