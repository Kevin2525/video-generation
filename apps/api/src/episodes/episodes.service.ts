import { EpisodeStatus } from '@prisma/client';
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateEpisodeDto } from './dto/create-episode.dto';

@Injectable()
export class EpisodesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async create(seriesId: string, userId: string, dto: CreateEpisodeDto) {
    const series = await this.prisma.videoSeries.findUnique({ where: { id: seriesId } });
    if (!series) {
      throw new NotFoundException('Series not found');
    }

    const episode = await this.prisma.$transaction(async (tx) => {
      const created = await tx.episode.create({
        data: {
          seriesId,
          title: dto.title,
          createdBy: userId,
          status: EpisodeStatus.DRAFT,
        },
      });
      await tx.videoSeries.update({
        where: { id: seriesId },
        data: { videoCount: { increment: 1 } },
      });
      return created;
    });

    await this.auditService.log(userId, 'EPISODE_CREATED', 'episodes', episode.id, {
      seriesId,
      title: episode.title,
    });

    return episode;
  }

  listBySeries(seriesId: string) {
    return this.prisma.episode.findMany({
      where: { seriesId },
      include: {
        scripts: { orderBy: { createdAt: 'desc' }, take: 1 },
        compositions: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getEpisode(episodeId: string) {
    const episode = await this.prisma.episode.findUnique({
      where: { id: episodeId },
      include: {
        series: {
          include: {
            characters: {
              orderBy: { sortOrder: 'asc' },
              include: { imageAsset: true },
            },
          },
        },
        scripts: { orderBy: { version: 'desc' } },
        scenes: {
          orderBy: { sceneIndex: 'asc' },
          include: {
            keyframes: { orderBy: { version: 'desc' }, include: { media: true } },
            clips: { orderBy: { version: 'desc' }, include: { media: true } },
          },
        },
        compositions: {
          orderBy: { createdAt: 'desc' },
          include: { narration: true, output: true },
        },
      },
    });
    if (!episode) {
      throw new NotFoundException('Episode not found');
    }
    return episode;
  }

  updateStatus(episodeId: string, status: EpisodeStatus) {
    return this.prisma.episode.update({
      where: { id: episodeId },
      data: { status },
    });
  }
}
