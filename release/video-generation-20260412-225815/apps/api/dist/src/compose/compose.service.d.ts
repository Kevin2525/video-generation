import { AuditService } from '../audit/audit.service';
import { EpisodesService } from '../episodes/episodes.service';
import { JobsService } from '../jobs/jobs.service';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { ConfirmCompositionDto } from './dto/confirm-composition.dto';
import { CreateCompositionDto } from './dto/create-composition.dto';
export declare class ComposeService {
    private readonly prisma;
    private readonly jobsService;
    private readonly episodesService;
    private readonly auditService;
    private readonly modelGatewayService;
    constructor(prisma: PrismaService, jobsService: JobsService, episodesService: EpisodesService, auditService: AuditService, modelGatewayService: ModelGatewayService);
    enqueueCompose(episodeId: string, userId: string, dto: CreateCompositionDto): Promise<{
        episodeId: string | null;
        id: string;
        status: import(".prisma/client").$Enums.JobStatus;
        createdAt: Date;
        result: Prisma.JsonValue | null;
        compositionId: string | null;
        type: import(".prisma/client").$Enums.JobType;
        provider: string;
        payload: Prisma.JsonValue;
        errorMessage: string | null;
        providerError: Prisma.JsonValue | null;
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
        transitionConfig: Prisma.JsonValue | null;
        subtitleConfig: Prisma.JsonValue | null;
        status: import(".prisma/client").$Enums.JobStatus;
        createdAt: Date;
        updatedAt: Date;
        narrationAssetId: string | null;
        outputAssetId: string | null;
    }>;
}
