import { JobType } from '@prisma/client';
export interface CreateJobDto {
    type: JobType;
    provider: string;
    payload: Record<string, unknown>;
    createdBy: string;
    episodeId?: string;
    sceneId?: string;
    compositionId?: string;
}
