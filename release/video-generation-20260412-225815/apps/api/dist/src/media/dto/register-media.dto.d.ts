import { MediaType } from '@prisma/client';
export declare class RegisterMediaDto {
    bucket: string;
    objectKey: string;
    mediaType: MediaType;
    mimeType: string;
    sizeBytes?: number;
    durationMs?: number;
    width?: number;
    height?: number;
    checksum?: string;
    provider?: string;
}
