import { JobsService } from './jobs.service';
export declare class JobsController {
    private readonly jobsService;
    constructor(jobsService: JobsService);
    get(id: string): Promise<{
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
    retry(id: string): Promise<{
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
}
