import { CreateUploadUrlDto } from './dto/create-upload-url.dto';
import { RegisterMediaDto } from './dto/register-media.dto';
import { UploadMediaDto } from './dto/upload-media.dto';
import { MediaService } from './media.service';
export declare class MediaController {
    private readonly mediaService;
    constructor(mediaService: MediaService);
    createUploadUrl(dto: CreateUploadUrlDto): Promise<{
        bucket: string;
        objectKey: string;
        uploadUrl: string;
        mediaType: import(".prisma/client").$Enums.MediaType;
        mimeType: string;
    }>;
    registerMedia(dto: RegisterMediaDto): import(".prisma/client").Prisma.Prisma__MediaAssetClient<{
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
    }, never, import("@prisma/client/runtime/library").DefaultArgs, import(".prisma/client").Prisma.PrismaClientOptions>;
    uploadMedia(file: Express.Multer.File | undefined, dto: UploadMediaDto): Promise<{
        previewUrl: string;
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
    }>;
    getPresignedUrl(mediaId: string): Promise<{
        url: string;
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
    }>;
}
