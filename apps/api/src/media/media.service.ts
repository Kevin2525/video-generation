import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { CreateUploadUrlDto } from './dto/create-upload-url.dto';
import { RegisterMediaDto } from './dto/register-media.dto';
import { randomUUID } from 'crypto';
import { createReadStream } from 'fs';
import { basename } from 'path';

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
        accessKeyId: this.configService.get<string>('S3_ACCESS_KEY', 'minioadmin'),
        secretAccessKey: this.configService.get<string>('S3_SECRET_KEY', 'minioadmin'),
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
    return this.prisma.mediaAsset.create({
      data: {
        bucket: 'external',
        objectKey: url,
        mediaType,
        mimeType,
        provider,
      },
    });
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
}
