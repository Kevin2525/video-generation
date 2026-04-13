import { ConfirmScriptDto } from './dto/confirm-script.dto';
import { GenerateScriptDto } from './dto/generate-script.dto';
import { ScriptsService } from './scripts.service';
export declare class ScriptsController {
    private readonly scriptsService;
    constructor(scriptsService: ScriptsService);
    generate(episodeId: string, userId: string, dto: GenerateScriptDto): Promise<{
        provider: string;
        type: import(".prisma/client").$Enums.JobType;
        id: string;
        status: import(".prisma/client").$Enums.JobStatus;
        result: import("@prisma/client/runtime/library").JsonValue | null;
        payload: import("@prisma/client/runtime/library").JsonValue;
        errorMessage: string | null;
        providerError: import("@prisma/client/runtime/library").JsonValue | null;
        retryCount: number;
        maxRetries: number;
        nextRunAt: Date | null;
        startedAt: Date | null;
        finishedAt: Date | null;
        episodeId: string | null;
        sceneId: string | null;
        compositionId: string | null;
        createdBy: string;
        createdAt: Date;
    }>;
    confirm(episodeId: string, userId: string, dto: ConfirmScriptDto): Promise<{
        id: string;
        episodeId: string;
        createdAt: Date;
        rawInput: import("@prisma/client/runtime/library").JsonValue;
        asrText: string | null;
        rewrittenText: string | null;
        confirmedText: string | null;
        version: number;
        updatedAt: Date;
    }>;
}
