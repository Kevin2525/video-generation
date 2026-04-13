import { AuditService } from '../audit/audit.service';
import { EpisodesService } from '../episodes/episodes.service';
import { JobsService } from '../jobs/jobs.service';
import { MediaService } from '../media/media.service';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { GenerateClipsDto } from './dto/generate-clips.dto';
import { UpdateClipDto } from './dto/update-clip.dto';
import { GenerateClipPromptsDto } from './dto/generate-clip-prompts.dto';
import { UpdateClipPromptDto } from './dto/update-clip-prompt.dto';
import { ConfirmClipPromptsDto } from './dto/confirm-clip-prompts.dto';
export declare class ClipsService {
    private readonly prisma;
    private readonly jobsService;
    private readonly episodesService;
    private readonly modelGatewayService;
    private readonly mediaService;
    private readonly auditService;
    private static readonly GENERATE_RETRY_TIMES;
    private readonly logger;
    constructor(prisma: PrismaService, jobsService: JobsService, episodesService: EpisodesService, modelGatewayService: ModelGatewayService, mediaService: MediaService, auditService: AuditService);
    enqueueGenerate(episodeId: string, userId: string, dto: GenerateClipsDto): Promise<{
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
    generateClipPrompts(episodeId: string, userId: string, dto: GenerateClipPromptsDto): Promise<{
        scenes: {
            id: string;
            sceneIndex: number;
            scriptText: string;
            clipPrompt: string | null;
            clipPromptConfirmed: boolean;
        }[];
    }>;
    updateClipPrompt(sceneId: string, userId: string, dto: UpdateClipPromptDto): Promise<{
        id: string;
        sceneIndex: number;
        scriptText: string;
        clipPrompt: string | null;
        clipPromptConfirmed: boolean;
    }>;
    confirmClipPrompts(episodeId: string, userId: string, dto: ConfirmClipPromptsDto): Promise<{
        scenes: {
            id: string;
            sceneIndex: number;
            scriptText: string;
            clipPrompt: string | null;
            clipPromptConfirmed: boolean;
        }[];
    }>;
    regenerate(sceneId: string, userId: string, dto: UpdateClipDto): Promise<{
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
    private buildSeriesCharacterContext;
    private resolveCharacterImageUrl;
    private resolveSceneImageReference;
    private sanitizeClipPrompt;
    private ensureNoTextConstraint;
    private withNoTextConstraint;
    private isFallbackResult;
    private pickModelReachableUrl;
    private isModelReachableHttpUrl;
    private describeReferenceForPrompt;
}
