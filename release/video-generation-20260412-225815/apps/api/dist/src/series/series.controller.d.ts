import { AddSeriesCharacterDto } from './dto/add-series-character.dto';
import { CreateSeriesDto } from './dto/create-series.dto';
import { GenerateCharacterImageDto } from './dto/generate-character-image.dto';
import { GenerateSeriesFrameworkDto } from './dto/generate-series-framework.dto';
import { ListSeriesDto } from './dto/list-series.dto';
import { SeriesService } from './series.service';
export declare class SeriesController {
    private readonly seriesService;
    constructor(seriesService: SeriesService);
    create(userId: string, dto: CreateSeriesDto): Promise<{
        coverPreviewUrl: string | null;
        characters: {
            imagePreviewUrl: string | null;
            id: string;
            name: string;
            profileText: string;
            imageAssetId: string | null;
            referenceImageUrl: string | null;
            prompt: string | null;
            isConfirmed: boolean;
            sortOrder: number;
        }[];
        coverAsset: {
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
        } | null;
        referenceAssets: ({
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
            id: string;
            createdAt: Date;
            seriesId: string;
            mediaAssetId: string;
            referenceType: string;
        })[];
        id: string;
        createdAt: Date;
        updatedAt: Date;
        createdBy: string;
        title: string;
        description: string | null;
        style: string;
        characterProfile: string;
        videoCount: number;
        coverAssetId: string | null;
    }>;
    generateCharacterImage(userId: string, dto: GenerateCharacterImageDto): Promise<{
        assetId: string;
        imageUrl: string;
        prompt: string;
        provider: string;
    }>;
    generateFramework(userId: string, dto: GenerateSeriesFrameworkDto): Promise<import("../model-gateway/types/model-gateway.types").GenerateSeriesFrameworkResult>;
    addCharacter(id: string, userId: string, dto: AddSeriesCharacterDto): Promise<{
        imagePreviewUrl: string | null;
        prompt: string | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        name: string;
        seriesId: string;
        isConfirmed: boolean;
        sortOrder: number;
        profileText: string;
        referenceImageUrl: string | null;
        imageAssetId: string | null;
    }>;
    list(query: ListSeriesDto): Promise<{
        coverAssetId: string | null;
        coverPreviewUrl: string | null;
        characterCount: number;
        characters: {
            imagePreviewUrl: string | null;
            id: string;
            name: string;
            profileText: string;
            imageAssetId: string | null;
            referenceImageUrl: string | null;
            prompt: string | null;
            isConfirmed: boolean;
            sortOrder: number;
        }[];
        _count: {
            characters: number;
        };
        coverAsset: {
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
        } | null;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        createdBy: string;
        title: string;
        description: string | null;
        style: string;
        characterProfile: string;
        videoCount: number;
    }[]>;
    getById(id: string): Promise<{
        coverAssetId: string | null;
        coverPreviewUrl: string | null;
        characters: {
            imagePreviewUrl: string | null;
            id: string;
            name: string;
            profileText: string;
            imageAssetId: string | null;
            referenceImageUrl: string | null;
            prompt: string | null;
            isConfirmed: boolean;
            sortOrder: number;
        }[];
        coverAsset: {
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
        } | null;
        referenceAssets: ({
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
            id: string;
            createdAt: Date;
            seriesId: string;
            mediaAssetId: string;
            referenceType: string;
        })[];
        episodes: {
            id: string;
            status: import(".prisma/client").$Enums.EpisodeStatus;
            createdAt: Date;
            updatedAt: Date;
            createdBy: string;
            seriesId: string;
            title: string;
        }[];
        id: string;
        createdAt: Date;
        updatedAt: Date;
        createdBy: string;
        title: string;
        description: string | null;
        style: string;
        characterProfile: string;
        videoCount: number;
    }>;
    copy(id: string, userId: string): Promise<{
        id: string;
        createdAt: Date;
        updatedAt: Date;
        createdBy: string;
        title: string;
        description: string | null;
        style: string;
        characterProfile: string;
        videoCount: number;
        coverAssetId: string | null;
    }>;
}
