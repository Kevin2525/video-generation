import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateSeriesDto } from './dto/create-series.dto';
import { ListSeriesDto } from './dto/list-series.dto';

@Injectable()
export class SeriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(userId: string, dto: CreateSeriesDto) {
    const series = await this.prisma.videoSeries.create({
      data: {
        title: dto.title,
        description: dto.description,
        style: dto.style,
        characterProfile: dto.characterProfile,
        coverAssetId: dto.coverAssetId,
        createdBy: userId,
        referenceAssets: dto.referenceAssetIds?.length
          ? {
              createMany: {
                data: dto.referenceAssetIds.map((assetId) => ({
                  mediaAssetId: assetId,
                  referenceType: 'INITIAL',
                })),
              },
            }
          : undefined,
      },
      include: {
        coverAsset: true,
        referenceAssets: { include: { media: true } },
      },
    });

    await this.auditService.log(userId, 'SERIES_CREATED', 'video_series', series.id, {
      title: series.title,
    });

    return series;
  }

  async list(query: ListSeriesDto) {
    const keyword = query.keyword?.trim();
    const orderBy =
      query.sort === 'createdAt_asc'
        ? { createdAt: 'asc' as const }
        : query.sort === 'videoCount_desc'
          ? { videoCount: 'desc' as const }
          : query.sort === 'videoCount_asc'
            ? { videoCount: 'asc' as const }
            : { createdAt: 'desc' as const };

    return this.prisma.videoSeries.findMany({
      where: keyword
        ? {
            OR: [
              { title: { contains: keyword } },
              { style: { contains: keyword } },
              { characterProfile: { contains: keyword } },
            ],
          }
        : undefined,
      orderBy,
      include: {
        coverAsset: true,
      },
    });
  }

  async getById(seriesId: string) {
    const series = await this.prisma.videoSeries.findUnique({
      where: { id: seriesId },
      include: {
        coverAsset: true,
        referenceAssets: { include: { media: true } },
        episodes: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!series) {
      throw new NotFoundException('Series not found');
    }
    return series;
  }

  async copy(seriesId: string, userId: string) {
    const source = await this.prisma.videoSeries.findUnique({
      where: { id: seriesId },
      include: { referenceAssets: true },
    });
    if (!source) {
      throw new NotFoundException('Series not found');
    }

    const copied = await this.prisma.videoSeries.create({
      data: {
        title: `${source.title} (复制)`,
        description: source.description,
        style: source.style,
        characterProfile: source.characterProfile,
        coverAssetId: source.coverAssetId,
        createdBy: userId,
        referenceAssets: source.referenceAssets.length
          ? {
              createMany: {
                data: source.referenceAssets.map((item) => ({
                  mediaAssetId: item.mediaAssetId,
                  referenceType: item.referenceType,
                })),
              },
            }
          : undefined,
      },
    });

    await this.auditService.log(userId, 'SERIES_COPIED', 'video_series', copied.id, {
      sourceSeriesId: source.id,
    });

    return copied;
  }
}
