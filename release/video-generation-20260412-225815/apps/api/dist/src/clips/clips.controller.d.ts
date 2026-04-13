import { GenerateClipsDto } from './dto/generate-clips.dto';
import { UpdateClipDto } from './dto/update-clip.dto';
import { GenerateClipPromptsDto } from './dto/generate-clip-prompts.dto';
import { UpdateClipPromptDto } from './dto/update-clip-prompt.dto';
import { ConfirmClipPromptsDto } from './dto/confirm-clip-prompts.dto';
import { ClipsService } from './clips.service';
export declare class ClipsController {
    private readonly clipsService;
    constructor(clipsService: ClipsService);
    generate(episodeId: string, userId: string, dto: GenerateClipsDto): Promise<{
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
    updateClip(sceneId: string, userId: string, dto: UpdateClipDto): Promise<{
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
}
