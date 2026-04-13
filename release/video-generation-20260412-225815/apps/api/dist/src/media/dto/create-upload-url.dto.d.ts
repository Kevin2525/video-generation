import { MediaType } from '@prisma/client';
export declare class CreateUploadUrlDto {
    filename: string;
    mimeType: string;
    mediaType: MediaType;
    folder?: string;
}
