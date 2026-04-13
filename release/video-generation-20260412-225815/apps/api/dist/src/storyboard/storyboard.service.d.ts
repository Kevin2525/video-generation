import { AuditService } from "../audit/audit.service";
import { EpisodesService } from "../episodes/episodes.service";
import { JobsService } from "../jobs/jobs.service";
import { MediaService } from "../media/media.service";
import { ModelGatewayService } from "../model-gateway/model-gateway.service";
import { PrismaService } from "../prisma/prisma.service";
import { ConfirmScenePromptsDto } from "./dto/confirm-scene-prompts.dto";
import { GenerateKeyframesDto } from "./dto/generate-keyframes.dto";
import { GenerateScenePromptsDto } from "./dto/generate-scene-prompts.dto";
import { UpdateScenePromptDto } from "./dto/update-scene-prompt.dto";
import { UpdateKeyframeDto } from "./dto/update-keyframe.dto";
export declare class StoryboardService {
    private readonly prisma;
    private readonly jobsService;
    private readonly episodesService;
    private readonly modelGatewayService;
    private readonly mediaService;
    private readonly auditService;
    private static readonly GENERATE_RETRY_TIMES;
    private static readonly LEGACY_STYLE_PHRASE;
    constructor(prisma: PrismaService, jobsService: JobsService, episodesService: EpisodesService, modelGatewayService: ModelGatewayService, mediaService: MediaService, auditService: AuditService);
    enqueueGenerate(episodeId: string, userId: string, dto: GenerateKeyframesDto): Promise<{
        episodeId: string | null;
        id: string;
        status: import(".prisma/client").$Enums.JobStatus;
        createdAt: Date;
        result: import("@prisma/client/runtime/library").JsonValue | null;
        compositionId: string | null;
        type: import(".prisma/client").$Enums.JobType;
        provider: string;
        payload: import("@prisma/client/runtime/library").JsonValue;
        errorMessage: string | null;
        providerError: import("@prisma/client/runtime/library").JsonValue | null;
        retryCount: number;
        maxRetries: number;
        nextRunAt: Date | null;
        startedAt: Date | null;
        finishedAt: Date | null;
        sceneId: string | null;
        createdBy: string;
    }>;
    regenerate(sceneId: string, userId: string, dto: UpdateKeyframeDto): Promise<{
        media: {
            id: string;
            createdAt: Date;
            provider: string | null;
            bucket: string;
            objectKey: string;
            mediaType: import(".prisma/client").$Enums.MediaType;
            mimeType: string;
            sizeBytes: number | null;
            durationMs: number | null;
            width: number | null;
            height: number | null;
            checksum: string | null;
        };
    } & {
        prompt: string;
        id: string;
        createdAt: Date;
        sceneId: string;
        isConfirmed: boolean;
        version: number;
        mediaAssetId: string;
    }>;
    generateScenePrompts(episodeId: string, userId: string, dto: GenerateScenePromptsDto): Promise<{
        scenes: {
            id: string;
            sceneIndex: number;
            scriptText: string;
            keyframePrompt: string | null;
            keyframePromptConfirmed: boolean;
        }[];
    }>;
    updateScenePrompt(sceneId: string, userId: string, dto: UpdateScenePromptDto): Promise<{
        id: string;
        sceneIndex: number;
        scriptText: string;
        keyframePrompt: string | null;
        keyframePromptConfirmed: boolean;
    }>;
    confirmScenePrompts(episodeId: string, userId: string, dto: ConfirmScenePromptsDto): Promise<{
        scenes: {
            id: string;
            sceneIndex: number;
            scriptText: string;
            keyframePrompt: string | null;
            keyframePromptConfirmed: boolean;
        }[];
    }>;
    private buildSeriesCharacterContext;
    private resolveCharacterImageUrl;
    private pickCharactersForGeneration;
    private withNoTextConstraint;
    private withHardIdentityConstraint;
    private buildKeyframePrompt;
    private buildSceneVisualHints;
    private buildCharacterActionAndWardrobeHints;
    private buildSceneStyle;
    private removeLegacyStylePhrase;
    private sanitizeKeyframePrompt;
    private ensureNoTextConstraint;
    private splitScenes;
    private generateDirectedKeyframePrompt;
    private pickModelReachableUrl;
    private isModelReachableHttpUrl;
    private describeReferenceForPrompt;
}
