import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { ConfirmCompositionDto } from './dto/confirm-composition.dto';
import { CreateCompositionDto } from './dto/create-composition.dto';
import { ComposeService } from './compose.service';
export declare class ComposeController {
    private readonly composeService;
    private readonly modelGatewayService;
    constructor(composeService: ComposeService, modelGatewayService: ModelGatewayService);
    capabilities(): Promise<{
        ttsAvailable: boolean;
        ttsProviders: ("doubao" | "elevenlabs" | "edge-tts")[];
        preferredTtsProvider: "doubao" | "elevenlabs" | "edge-tts";
        voiceOptions: {
            value: string;
            label: string;
        }[];
    }>;
    compose(episodeId: string, userId: string, dto: CreateCompositionDto): Promise<{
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
    confirm(episodeId: string, userId: string, dto: ConfirmCompositionDto): Promise<{
        episodeId: string;
        id: string;
        transitionConfig: import("@prisma/client/runtime/library").JsonValue | null;
        subtitleConfig: import("@prisma/client/runtime/library").JsonValue | null;
        status: import(".prisma/client").$Enums.JobStatus;
        createdAt: Date;
        updatedAt: Date;
        narrationAssetId: string | null;
        outputAssetId: string | null;
    }>;
}
