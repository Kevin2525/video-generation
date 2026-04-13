import { ConfirmScenePromptsDto } from "./dto/confirm-scene-prompts.dto";
import { GenerateKeyframesDto } from "./dto/generate-keyframes.dto";
import { GenerateScenePromptsDto } from "./dto/generate-scene-prompts.dto";
import { UpdateScenePromptDto } from "./dto/update-scene-prompt.dto";
import { UpdateKeyframeDto } from "./dto/update-keyframe.dto";
import { StoryboardService } from "./storyboard.service";
export declare class StoryboardController {
    private readonly storyboardService;
    constructor(storyboardService: StoryboardService);
    generate(episodeId: string, userId: string, dto: GenerateKeyframesDto): Promise<{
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
    updateKeyframe(sceneId: string, userId: string, dto: UpdateKeyframeDto): Promise<{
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
