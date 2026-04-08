import { Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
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
  private readonly s3: S3Client;
  private readonly bucket: string;
  private readonly endpoint?: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.bucket = this.configService.get<string>('S3_BUCKET', 'video-assets');
    this.endpoint = this.configService.get<string>('S3_ENDPOINT');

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

    const response = await axios.get<ArrayBuffer>(url, {
      responseType: 'arraybuffer',
      timeout: 30000,
    });
    const headerMime =
      (typeof response.headers?.['content-type'] === 'string' ? response.headers['content-type'] : undefined) ||
      fallbackMimeType ||
      'application/octet-stream';

    return {
      buffer: Buffer.from(response.data),
      mimeType: headerMime.split(';')[0].trim(),
    };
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
}
