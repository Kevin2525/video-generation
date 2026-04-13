"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MediaService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const client_1 = require("@prisma/client");
const prisma_service_1 = require("../prisma/prisma.service");
const client_s3_1 = require("@aws-sdk/client-s3");
const s3_request_presigner_1 = require("@aws-sdk/s3-request-presigner");
const crypto_1 = require("crypto");
const fs_1 = require("fs");
const path_1 = require("path");
const axios_1 = __importDefault(require("axios"));
let MediaService = class MediaService {
    constructor(prisma, configService) {
        this.prisma = prisma;
        this.configService = configService;
        this.bucket = this.configService.get('S3_BUCKET', 'video-assets');
        this.endpoint = this.configService.get('S3_ENDPOINT');
        const configuredPublicReadBaseUrl = this.configService.get('S3_PUBLIC_BASE_URL')?.trim();
        this.publicReadBaseUrl = configuredPublicReadBaseUrl || undefined;
        const configuredInlineMaxBytes = Number(this.configService.get('MODEL_INLINE_IMAGE_MAX_BYTES') ?? 4 * 1024 * 1024);
        this.inlineImageMaxBytes =
            Number.isFinite(configuredInlineMaxBytes) && configuredInlineMaxBytes > 0
                ? configuredInlineMaxBytes
                : 4 * 1024 * 1024;
        this.s3 = new client_s3_1.S3Client({
            region: this.configService.get('S3_REGION', 'auto'),
            endpoint: this.endpoint,
            forcePathStyle: true,
            credentials: {
                accessKeyId: this.configService.getOrThrow('S3_ACCESS_KEY'),
                secretAccessKey: this.configService.getOrThrow('S3_SECRET_KEY'),
            },
        });
    }
    async createUploadUrl(dto) {
        const folder = dto.folder ?? dto.mediaType.toLowerCase();
        const objectKey = `${folder}/${(0, crypto_1.randomUUID)()}-${dto.filename}`;
        const command = new client_s3_1.PutObjectCommand({
            Bucket: this.bucket,
            Key: objectKey,
            ContentType: dto.mimeType,
        });
        const uploadUrl = await (0, s3_request_presigner_1.getSignedUrl)(this.s3, command, { expiresIn: 600 });
        return {
            bucket: this.bucket,
            objectKey,
            uploadUrl,
            mediaType: dto.mediaType,
            mimeType: dto.mimeType,
        };
    }
    registerMedia(dto) {
        return this.prisma.mediaAsset.create({
            data: {
                bucket: dto.bucket,
                objectKey: dto.objectKey,
                mediaType: dto.mediaType,
                mimeType: dto.mimeType,
                sizeBytes: dto.sizeBytes,
                durationMs: dto.durationMs,
                width: dto.width,
                height: dto.height,
                checksum: dto.checksum,
                provider: dto.provider,
            },
        });
    }
    async getPresignedReadUrl(mediaId) {
        const media = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId } });
        if (!media) {
            throw new common_1.NotFoundException('Media asset not found');
        }
        if (media.bucket === 'external') {
            return {
                ...media,
                url: media.objectKey,
            };
        }
        const command = new client_s3_1.GetObjectCommand({
            Bucket: media.bucket,
            Key: media.objectKey,
        });
        const url = await (0, s3_request_presigner_1.getSignedUrl)(this.s3, command, { expiresIn: 3600 });
        return {
            ...media,
            url,
        };
    }
    getPublicObjectUrl(bucket, objectKey) {
        if (!bucket || !objectKey)
            return null;
        if (bucket === 'external') {
            return objectKey;
        }
        if (!this.publicReadBaseUrl) {
            return null;
        }
        const encodedBucket = encodeURIComponent(bucket);
        const encodedKey = objectKey
            .split('/')
            .map((segment) => encodeURIComponent(segment))
            .join('/');
        if (this.publicReadBaseUrl.includes('{bucket}') ||
            this.publicReadBaseUrl.includes('{key}')) {
            return this.publicReadBaseUrl
                .replaceAll('{bucket}', encodedBucket)
                .replaceAll('{key}', encodedKey);
        }
        const normalizedBase = this.publicReadBaseUrl.replace(/\/+$/, '');
        return `${normalizedBase}/${encodedBucket}/${encodedKey}`;
    }
    async getInlineDataUrl(mediaId) {
        try {
            const media = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId } });
            if (!media || media.mediaType !== client_1.MediaType.IMAGE || media.bucket === 'external') {
                return null;
            }
            const mimeType = this.normalizeInlineMimeType(media.mimeType);
            if (!mimeType) {
                return null;
            }
            const object = await this.s3.send(new client_s3_1.GetObjectCommand({
                Bucket: media.bucket,
                Key: media.objectKey,
            }));
            if (typeof object.ContentLength === 'number' &&
                object.ContentLength > this.inlineImageMaxBytes) {
                return null;
            }
            const buffer = await this.readObjectBodyAsBuffer(object.Body);
            if (!buffer.length || buffer.length > this.inlineImageMaxBytes) {
                return null;
            }
            return `data:${mimeType};base64,${buffer.toString('base64')}`;
        }
        catch {
            return null;
        }
    }
    async createMediaFromProvider(objectKey, mediaType, mimeType, provider) {
        return this.prisma.mediaAsset.create({
            data: {
                bucket: this.bucket,
                objectKey,
                mediaType,
                mimeType,
                provider,
            },
        });
    }
    async createExternalMedia(url, mediaType, mimeType, provider) {
        const normalizedUrl = url.trim();
        if (this.shouldMirrorExternal(normalizedUrl)) {
            return this.mirrorExternalMedia(normalizedUrl, mediaType, mimeType, provider);
        }
        try {
            return await this.prisma.mediaAsset.create({
                data: {
                    bucket: 'external',
                    objectKey: normalizedUrl,
                    mediaType,
                    mimeType,
                    provider,
                },
            });
        }
        catch (error) {
            if (this.isUniqueConstraintError(error)) {
                const existing = await this.prisma.mediaAsset.findFirst({
                    where: {
                        bucket: 'external',
                        objectKey: normalizedUrl,
                    },
                });
                if (existing) {
                    return existing;
                }
            }
            throw error;
        }
    }
    async uploadFileFromPath(filePath, mediaType, mimeType, folder = 'compose', provider = 'ffmpeg') {
        const objectKey = `${folder}/${(0, crypto_1.randomUUID)()}-${(0, path_1.basename)(filePath)}`;
        const stream = (0, fs_1.createReadStream)(filePath);
        await this.s3.send(new client_s3_1.PutObjectCommand({
            Bucket: this.bucket,
            Key: objectKey,
            Body: stream,
            ContentType: mimeType,
        }));
        return this.prisma.mediaAsset.create({
            data: {
                bucket: this.bucket,
                objectKey,
                mediaType,
                mimeType,
                provider,
            },
        });
    }
    async uploadFromBuffer(file, dto, provider = 'upload') {
        const folder = dto.folder ?? dto.mediaType.toLowerCase();
        const safeName = (0, path_1.basename)(file.originalname || 'file.bin').replace(/[^\w.\-]+/g, '-');
        const objectKey = `${folder}/${(0, crypto_1.randomUUID)()}-${safeName}`;
        await this.s3.send(new client_s3_1.PutObjectCommand({
            Bucket: this.bucket,
            Key: objectKey,
            Body: file.buffer,
            ContentType: file.mimetype || 'application/octet-stream',
        }));
        const media = await this.prisma.mediaAsset.create({
            data: {
                bucket: this.bucket,
                objectKey,
                mediaType: dto.mediaType,
                mimeType: file.mimetype || 'application/octet-stream',
                sizeBytes: file.size,
                provider,
            },
        });
        const preview = await this.getPresignedReadUrl(media.id);
        return {
            ...media,
            previewUrl: preview.url,
        };
    }
    shouldMirrorExternal(url) {
        return url.length > 180 || url.startsWith('data:');
    }
    async mirrorExternalMedia(url, mediaType, mimeType, provider) {
        const downloaded = await this.downloadExternalAsBuffer(url, mimeType);
        const ext = this.extensionFromMime(downloaded.mimeType, mediaType);
        const objectKey = `external/${(0, crypto_1.randomUUID)()}.${ext}`;
        await this.s3.send(new client_s3_1.PutObjectCommand({
            Bucket: this.bucket,
            Key: objectKey,
            Body: downloaded.buffer,
            ContentType: downloaded.mimeType,
        }));
        return this.prisma.mediaAsset.create({
            data: {
                bucket: this.bucket,
                objectKey,
                mediaType,
                mimeType: downloaded.mimeType,
                sizeBytes: downloaded.buffer.length,
                provider,
            },
        });
    }
    async downloadExternalAsBuffer(url, fallbackMimeType) {
        if (url.startsWith('data:')) {
            const match = url.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$/i);
            if (!match) {
                throw new common_1.InternalServerErrorException('Unsupported data URL format');
            }
            const mimeType = match[1] || fallbackMimeType || 'application/octet-stream';
            return {
                buffer: Buffer.from(match[2], 'base64'),
                mimeType,
            };
        }
        const response = await axios_1.default.get(url, {
            responseType: 'arraybuffer',
            timeout: 30000,
        });
        const headerMime = (typeof response.headers?.['content-type'] === 'string' ? response.headers['content-type'] : undefined) ||
            fallbackMimeType ||
            'application/octet-stream';
        return {
            buffer: Buffer.from(response.data),
            mimeType: headerMime.split(';')[0].trim(),
        };
    }
    extensionFromMime(mimeType, mediaType) {
        if (mimeType.includes('png'))
            return 'png';
        if (mimeType.includes('jpeg') || mimeType.includes('jpg'))
            return 'jpg';
        if (mimeType.includes('webp'))
            return 'webp';
        if (mimeType.includes('gif'))
            return 'gif';
        if (mimeType.includes('mp4'))
            return 'mp4';
        if (mimeType.includes('mpeg'))
            return 'mp3';
        if (mediaType === client_1.MediaType.IMAGE)
            return 'png';
        if (mediaType === client_1.MediaType.VIDEO)
            return 'mp4';
        if (mediaType === client_1.MediaType.AUDIO)
            return 'mp3';
        return 'bin';
    }
    isUniqueConstraintError(error) {
        return error instanceof client_1.Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
    }
    normalizeInlineMimeType(mimeType) {
        const normalized = (mimeType ?? '')
            .split(';')[0]
            .trim()
            .toLowerCase();
        if (!normalized)
            return null;
        if (normalized === 'image/png')
            return normalized;
        if (normalized === 'image/jpeg')
            return normalized;
        if (normalized === 'image/jpg')
            return 'image/jpeg';
        if (normalized === 'image/webp')
            return normalized;
        return null;
    }
    async readObjectBodyAsBuffer(body) {
        if (!body)
            return Buffer.alloc(0);
        if (Buffer.isBuffer(body))
            return body;
        if (body instanceof Uint8Array)
            return Buffer.from(body);
        const maybeBody = body;
        if (typeof maybeBody.transformToByteArray === 'function') {
            const bytes = await maybeBody.transformToByteArray();
            return Buffer.from(bytes);
        }
        if (typeof maybeBody[Symbol.asyncIterator] === 'function') {
            const chunks = [];
            for await (const chunk of body) {
                if (Buffer.isBuffer(chunk)) {
                    chunks.push(chunk);
                }
                else if (chunk instanceof Uint8Array) {
                    chunks.push(Buffer.from(chunk));
                }
                else if (typeof chunk === 'string') {
                    chunks.push(Buffer.from(chunk));
                }
            }
            return Buffer.concat(chunks);
        }
        return Buffer.alloc(0);
    }
};
exports.MediaService = MediaService;
exports.MediaService = MediaService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        config_1.ConfigService])
], MediaService);
//# sourceMappingURL=media.service.js.map