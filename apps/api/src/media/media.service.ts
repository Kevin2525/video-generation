import { Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { CreateUploadUrlDto } from './dto/create-upload-url.dto';
import { RegisterMediaDto } from './dto/register-media.dto';
import { randomUUID } from 'crypto';
import { createReadStream } from 'fs';
import { basename } from 'path';
import { UploadMediaDto } from './dto/upload-media.dto';
import axios from 'axios';

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly endpoint?: string;
  private readonly publicReadBaseUrl?: string;
  private readonly apiPublicBaseUrl?: string;
  private readonly inlineImageMaxBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.bucket = this.configService.get<string>('S3_BUCKET', 'video-assets');
    this.endpoint = this.configService.get<string>('S3_ENDPOINT');
    const configuredPublicReadBaseUrl = this.configService.get<string>('S3_PUBLIC_BASE_URL')?.trim();
    this.publicReadBaseUrl = configuredPublicReadBaseUrl || undefined;
    this.apiPublicBaseUrl = this.resolveApiPublicBaseUrl();
    const configuredInlineMaxBytes = Number(
      this.configService.get<string>('MODEL_INLINE_IMAGE_MAX_BYTES') ?? 4 * 1024 * 1024,
    );
    this.inlineImageMaxBytes =
      Number.isFinite(configuredInlineMaxBytes) && configuredInlineMaxBytes > 0
        ? configuredInlineMaxBytes
        : 4 * 1024 * 1024;

    this.s3 = new S3Client({
      region: this.configService.get<string>('S3_REGION', 'auto'),
      endpoint: this.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: this.configService.getOrThrow<string>('S3_ACCESS_KEY'),
        secretAccessKey: this.configService.getOrThrow<string>('S3_SECRET_KEY'),
      },
    });
  }

  async createUploadUrl(dto: CreateUploadUrlDto) {
    const folder = dto.folder ?? dto.mediaType.toLowerCase();
    const objectKey = `${folder}/${randomUUID()}-${dto.filename}`;

    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: objectKey,
      ContentType: dto.mimeType,
    });

    const uploadUrl = await getSignedUrl(this.s3, command, { expiresIn: 600 });

    return {
      bucket: this.bucket,
      objectKey,
      uploadUrl,
      mediaType: dto.mediaType,
      mimeType: dto.mimeType,
    };
  }

  registerMedia(dto: RegisterMediaDto) {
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

  async getPresignedReadUrl(mediaId: string) {
    const media = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!media) {
      throw new NotFoundException('Media asset not found');
    }

    if (media.bucket === 'external') {
      return {
        ...media,
        url: media.objectKey,
      };
    }

    if (this.shouldUseProxyReadUrl()) {
      const proxyUrl = this.buildMediaProxyUrl(media.id);
      if (proxyUrl) {
        return {
          ...media,
          url: proxyUrl,
        };
      }
    }

    const command = new GetObjectCommand({
      Bucket: media.bucket,
      Key: media.objectKey,
    });

    const url = await getSignedUrl(this.s3, command, { expiresIn: 3600 });

    return {
      ...media,
      url,
    };
  }

  async getProxyReadableMedia(mediaId: string) {
    const media = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!media) {
      throw new NotFoundException('Media asset not found');
    }

    if (media.bucket === 'external') {
      return {
        redirectUrl: media.objectKey,
        mimeType: media.mimeType || 'application/octet-stream',
        sizeBytes: media.sizeBytes ?? undefined,
      } as const;
    }

    const object = await this.s3.send(
      new GetObjectCommand({
        Bucket: media.bucket,
        Key: media.objectKey,
      }),
    );
    const buffer = await this.readObjectBodyAsBuffer(object.Body);

    return {
      buffer,
      mimeType: media.mimeType || 'application/octet-stream',
      sizeBytes: media.sizeBytes ?? buffer.length,
    } as const;
  }

  getPublicObjectUrl(bucket: string, objectKey: string) {
    if (!bucket || !objectKey) return null;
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

    if (
      this.publicReadBaseUrl.includes('{bucket}') ||
      this.publicReadBaseUrl.includes('{key}')
    ) {
      return this.publicReadBaseUrl
        .replaceAll('{bucket}', encodedBucket)
        .replaceAll('{key}', encodedKey);
    }

    const normalizedBase = this.publicReadBaseUrl.replace(/\/+$/, '');
    return `${normalizedBase}/${encodedBucket}/${encodedKey}`;
  }

  async getInlineDataUrl(mediaId: string) {
    try {
      const media = await this.prisma.mediaAsset.findUnique({ where: { id: mediaId } });
      if (!media || media.mediaType !== MediaType.IMAGE || media.bucket === 'external') {
        return null;
      }

      const mimeType = this.normalizeInlineMimeType(media.mimeType);
      if (!mimeType) {
        return null;
      }

      const object = await this.s3.send(
        new GetObjectCommand({
          Bucket: media.bucket,
          Key: media.objectKey,
        }),
      );

      if (
        typeof object.ContentLength === 'number' &&
        object.ContentLength > this.inlineImageMaxBytes
      ) {
        return null;
      }

      const buffer = await this.readObjectBodyAsBuffer(object.Body);
      if (!buffer.length || buffer.length > this.inlineImageMaxBytes) {
        return null;
      }

      return `data:${mimeType};base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  }

  async createMediaFromProvider(
    objectKey: string,
    mediaType: MediaType,
    mimeType: string,
    provider: string,
  ) {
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

  async createExternalMedia(url: string, mediaType: MediaType, mimeType: string, provider: string) {
    const normalizedUrl = url.trim();
    if (this.shouldMirrorExternal(normalizedUrl)) {
      try {
        return await this.mirrorExternalMedia(normalizedUrl, mediaType, mimeType, provider);
      } catch (error) {
        // For remote HTTP assets, fall back to external URL mode if mirror download is unstable.
        if (!normalizedUrl.startsWith('data:')) {
          const reason = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Mirror external media failed, fallback to direct external url: ${reason}`);
        } else {
          throw error;
        }
      }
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
    } catch (error) {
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

  async uploadFileFromPath(
    filePath: string,
    mediaType: MediaType,
    mimeType: string,
    folder = 'compose',
    provider = 'ffmpeg',
  ) {
    const objectKey = `${folder}/${randomUUID()}-${basename(filePath)}`;
    const stream = createReadStream(filePath);
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: stream,
        ContentType: mimeType,
      }),
    );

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

  async uploadFromBuffer(
    file: {
      originalname: string;
      mimetype: string;
      buffer: Buffer;
      size?: number;
    },
    dto: UploadMediaDto,
    provider = 'upload',
  ) {
    const folder = dto.folder ?? dto.mediaType.toLowerCase();
    const safeName = basename(file.originalname || 'file.bin').replace(/[^\w.\-]+/g, '-');
    const objectKey = `${folder}/${randomUUID()}-${safeName}`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: file.buffer,
        ContentType: file.mimetype || 'application/octet-stream',
      }),
    );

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

  private shouldMirrorExternal(url: string) {
    return url.length > 180 || url.startsWith('data:');
  }

  private shouldUseProxyReadUrl() {
    const endpoint = (this.endpoint ?? '').toLowerCase();
    if (!endpoint) return false;
    return endpoint.includes('127.0.0.1') || endpoint.includes('localhost');
  }

  private buildMediaProxyUrl(mediaId: string) {
    if (!this.apiPublicBaseUrl) return null;
    const normalizedBase = this.apiPublicBaseUrl.replace(/\/+$/, '');
    return `${normalizedBase}/api/media/${encodeURIComponent(mediaId)}/proxy`;
  }

  private resolveApiPublicBaseUrl() {
    const explicit = this.configService.get<string>('API_PUBLIC_BASE_URL')?.trim();
    if (explicit) {
      return explicit.replace(/\/+$/, '');
    }

    const corsOrigin = this.configService.get<string>('CORS_ORIGIN')?.trim();
    const port = this.configService.get<number>('PORT', 4000);
    if (!corsOrigin) return undefined;
    try {
      const originUrl = new URL(corsOrigin);
      originUrl.port = String(port);
      return originUrl.toString().replace(/\/+$/, '');
    } catch {
      return undefined;
    }
  }

  private async mirrorExternalMedia(
    url: string,
    mediaType: MediaType,
    mimeType: string,
    provider: string,
  ) {
    const downloaded = await this.downloadExternalAsBuffer(url, mimeType);
    const ext = this.extensionFromMime(downloaded.mimeType, mediaType);
    const objectKey = `external/${randomUUID()}.${ext}`;

    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: downloaded.buffer,
        ContentType: downloaded.mimeType,
      }),
    );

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

  private async downloadExternalAsBuffer(url: string, fallbackMimeType: string) {
    if (url.startsWith('data:')) {
      const match = url.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$/i);
      if (!match) {
        throw new InternalServerErrorException('Unsupported data URL format');
      }
      const mimeType = match[1] || fallbackMimeType || 'application/octet-stream';
      return {
        buffer: Buffer.from(match[2], 'base64'),
        mimeType,
      };
    }

    const timeoutMs = this.externalDownloadTimeoutMs();
    const maxRetries = this.externalDownloadMaxRetries();
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        const response = await axios.get<ArrayBuffer>(url, {
          responseType: 'arraybuffer',
          timeout: timeoutMs,
        });
        const headerMime =
          (typeof response.headers?.['content-type'] === 'string' ? response.headers['content-type'] : undefined) ||
          fallbackMimeType ||
          'application/octet-stream';

        return {
          buffer: Buffer.from(response.data),
          mimeType: headerMime.split(';')[0].trim(),
        };
      } catch (error) {
        lastError = error;
        if (!this.shouldRetryExternalDownload(error) || attempt >= maxRetries) {
          break;
        }
        const backoffMs = this.externalDownloadRetryBackoffMs(attempt);
        await this.sleep(backoffMs);
      }
    }

    const reason = lastError instanceof Error ? lastError.message : String(lastError);
    throw new InternalServerErrorException(`External media download failed: ${reason}`);
  }

  private extensionFromMime(mimeType: string, mediaType: MediaType) {
    if (mimeType.includes('png')) return 'png';
    if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
    if (mimeType.includes('webp')) return 'webp';
    if (mimeType.includes('gif')) return 'gif';
    if (mimeType.includes('mp4')) return 'mp4';
    if (mimeType.includes('mpeg')) return 'mp3';
    if (mediaType === MediaType.IMAGE) return 'png';
    if (mediaType === MediaType.VIDEO) return 'mp4';
    if (mediaType === MediaType.AUDIO) return 'mp3';
    return 'bin';
  }

  private isUniqueConstraintError(error: unknown) {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }

  private externalDownloadTimeoutMs() {
    const raw = this.configService.get<string>('EXTERNAL_DOWNLOAD_TIMEOUT_MS');
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return 60000;
  }

  private externalDownloadMaxRetries() {
    const raw = this.configService.get<string>('EXTERNAL_DOWNLOAD_MAX_RETRIES');
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1) {
      return Math.min(Math.floor(parsed), 5);
    }
    return 3;
  }

  private externalDownloadRetryBackoffMs(attempt: number) {
    const base = 1200;
    return Math.min(base * 2 ** Math.max(attempt - 1, 0), 8000);
  }

  private shouldRetryExternalDownload(error: unknown) {
    if (!axios.isAxiosError(error)) {
      const message = error instanceof Error ? error.message : String(error);
      return /stream has been aborted|timeout|timed out/i.test(message);
    }

    const status = error.response?.status;
    if (status && (status === 408 || status === 429 || status >= 500)) {
      return true;
    }

    const code = (error.code ?? '').toUpperCase();
    if (
      ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ERR_BAD_RESPONSE', 'ERR_NETWORK'].includes(code)
    ) {
      return true;
    }

    return /stream has been aborted|timeout|timed out/i.test(error.message ?? '');
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private normalizeInlineMimeType(mimeType?: string | null) {
    const normalized = (mimeType ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!normalized) return null;
    if (normalized === 'image/png') return normalized;
    if (normalized === 'image/jpeg') return normalized;
    if (normalized === 'image/jpg') return 'image/jpeg';
    if (normalized === 'image/webp') return normalized;
    return null;
  }

  private async readObjectBodyAsBuffer(body: unknown) {
    if (!body) return Buffer.alloc(0);
    if (Buffer.isBuffer(body)) return body;
    if (body instanceof Uint8Array) return Buffer.from(body);

    const maybeBody = body as {
      transformToByteArray?: () => Promise<Uint8Array>;
      [Symbol.asyncIterator]?: () => AsyncIterator<unknown>;
    };

    if (typeof maybeBody.transformToByteArray === 'function') {
      const bytes = await maybeBody.transformToByteArray();
      return Buffer.from(bytes);
    }

    if (typeof maybeBody[Symbol.asyncIterator] === 'function') {
      const chunks: Buffer[] = [];
      for await (const chunk of body as AsyncIterable<unknown>) {
        if (Buffer.isBuffer(chunk)) {
          chunks.push(chunk);
        } else if (chunk instanceof Uint8Array) {
          chunks.push(Buffer.from(chunk));
        } else if (typeof chunk === 'string') {
          chunks.push(Buffer.from(chunk));
        }
      }
      return Buffer.concat(chunks);
    }

    return Buffer.alloc(0);
  }
}
