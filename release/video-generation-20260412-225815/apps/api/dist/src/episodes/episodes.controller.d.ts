import { CreateEpisodeDto } from './dto/create-episode.dto';
import { EpisodesService } from './episodes.service';
export declare class EpisodesController {
    private readonly episodesService;
    constructor(episodesService: EpisodesService);
    create(seriesId: string, userId: string, dto: CreateEpisodeDto): Promise<{
        id: string;
        status: import(".prisma/client").$Enums.EpisodeStatus;
        createdBy: string;
        createdAt: Date;
        updatedAt: Date;
        seriesId: string;
        title: string;
    }>;
    listBySeries(seriesId: string): import(".prisma/client").Prisma.PrismaPromise<({
        scripts: {
            id: string;
            episodeId: string;
            createdAt: Date;
            rawInput: import("@prisma/client/runtime/library").JsonValue;
            asrText: string | null;
            rewrittenText: string | null;
            confirmedText: string | null;
            version: number;
            updatedAt: Date;
        }[];
        compositions: {
            id: string;
            status: import(".prisma/client").$Enums.JobStatus;
            episodeId: string;
            createdAt: Date;
            updatedAt: Date;
            outputAssetId: string | null;
            narrationAssetId: string | null;
            transitionConfig: import("@prisma/client/runtime/library").JsonValue | null;
            subtitleConfig: import("@prisma/client/runtime/library").JsonValue | null;
        }[];
    } & {
        id: string;
        status: import(".prisma/client").$Enums.EpisodeStatus;
        createdBy: string;
        createdAt: Date;
        updatedAt: Date;
        seriesId: string;
        title: string;
    })[]>;
    getEpisode(id: string): Promise<{
        scripts: {
            id: string;
            episodeId: string;
            createdAt: Date;
            rawInput: import("@prisma/client/runtime/library").JsonValue;
            asrText: string | null;
            rewrittenText: string | null;
            confirmedText: string | null;
            version: number;
            updatedAt: Date;
        }[];
        series: {
            characters: ({
                imageAsset: {
                    provider: string | null;
                    id: string;
                    createdAt: Date;
                    bucket: string;
                    objectKey: string;
                    mediaType: import(".prisma/client").$Enums.MediaType;
                    mimeType: string;
                    sizeBytes: number | null;
                    durationMs: number | null;
                    width: number | null;
                    height: number | null;
                    checksum: string | null;
                } | null;
            } & {
                prompt: string | null;
                referenceImageUrl: string | null;
                id: string;
                name: string;
                createdAt: Date;
                updatedAt: Date;
                seriesId: string;
                sortOrder: number;
                profileText: string;
                imageAssetId: string | null;
                isConfirmed: boolean;
            })[];
        } & {
            style: string;
            description: string | null;
            id: string;
            createdBy: string;
            createdAt: Date;
            updatedAt: Date;
            title: string;
            characterProfile: string;
            coverAssetId: string | null;
            videoCount: number;
        };
        scenes: ({
            keyframes: ({
                media: {
                    provider: string | null;
                    id: string;
                    createdAt: Date;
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
                sceneId: string;
                createdAt: Date;
                version: number;
                isConfirmed: boolean;
                mediaAssetId: string;
            })[];
            clips: ({
                media: {
                    provider: string | null;
                    id: string;
                    createdAt: Date;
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
                sceneId: string;
                createdAt: Date;
                version: number;
                isConfirmed: boolean;
                mediaAssetId: string;
            })[];
        } & {
            id: string;
            episodeId: string;
            createdAt: Date;
            updatedAt: Date;
            sceneIndex: number;
            scriptText: string;
            keyframePrompt: string | null;
            keyframePromptConfirmed: boolean;
            clipPrompt: string | null;
            clipPromptConfirmed: boolean;
            durationSec: number;
        })[];
        compositions: ({
            narration: {
                provider: string | null;
                id: string;
                createdAt: Date;
                bucket: string;
                objectKey: string;
                mediaType: import(".prisma/client").$Enums.MediaType;
                mimeType: string;
                sizeBytes: number | null;
                durationMs: number | null;
                width: number | null;
                height: number | null;
                checksum: string | null;
            } | null;
            output: {
                provider: string | null;
                id: string;
                createdAt: Date;
                bucket: string;
                objectKey: string;
                mediaType: import(".prisma/client").$Enums.MediaType;
                mimeType: string;
                sizeBytes: number | null;
                durationMs: number | null;
                width: number | null;
                height: number | null;
                checksum: string | null;
            } | null;
        } & {
            id: string;
            status: import(".prisma/client").$Enums.JobStatus;
            episodeId: string;
            createdAt: Date;
            updatedAt: Date;
            outputAssetId: string | null;
            narrationAssetId: string | null;
            transitionConfig: import("@prisma/client/runtime/library").JsonValue | null;
            subtitleConfig: import("@prisma/client/runtime/library").JsonValue | null;
        })[];
    } & {
        id: string;
        status: import(".prisma/client").$Enums.EpisodeStatus;
        createdBy: string;
        createdAt: Date;
        updatedAt: Date;
        seriesId: string;
        title: string;
    }>;
}
