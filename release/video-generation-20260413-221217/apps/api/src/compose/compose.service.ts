import { EpisodeStatus, JobStatus, JobType } from '@prisma/client';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpisodesService } from '../episodes/episodes.service';
import { JobsService } from '../jobs/jobs.service';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { ConfirmCompositionDto } from './dto/confirm-composition.dto';
import { CreateCompositionDto } from './dto/create-composition.dto';

@Injectable()
export class ComposeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobsService: JobsService,
    private readonly episodesService: EpisodesService,
    private readonly auditService: AuditService,
    private readonly modelGatewayService: ModelGatewayService,
  ) {}

  async enqueueCompose(episodeId: string, userId: string, dto: CreateCompositionDto) {
    await this.episodesService.getEpisode(episodeId);
    const narrationMode = dto.narrationMode ?? 'tts';
    const ttsCapability = await this.modelGatewayService.ttsCapabilities();
    if (
      narrationMode === 'tts' &&
      !ttsCapability.available
    ) {
      throw new BadRequestException('当前环境未配置 TTS Provider，请切换为“上传音频”并上传旁白后再重试');
    }
    if (narrationMode === 'upload' && !dto.narrationAssetId) {
      throw new BadRequestException('当前为上传旁白模式，请先上传旁白音频后再生成成片');
    }

    const composition = await this.prisma.composition.create({
      data: {
        episodeId,
        transitionConfig: {
          ...(dto.transitionConfig ?? {}),
          previewOnly: dto.previewOnly ?? false,
          previewDurationSec: dto.previewDurationSec,
        } as Prisma.InputJsonValue,
        subtitleConfig: dto.subtitleConfig as Prisma.InputJsonValue | undefined,
        narrationAssetId: dto.narrationAssetId,
        status: JobStatus.PENDING,
      },
    });

    return this.jobsService.createAndEnqueue({
      type: JobType.COMPOSITION,
      provider: 'ffmpeg',
      payload: {
        episodeId,
        compositionId: composition.id,
        narrationMode: dto.narrationMode ?? 'tts',
        narrationAssetId: dto.narrationAssetId,
        voice: dto.voice ?? 'female_warm_zh',
        previewOnly: dto.previewOnly ?? false,
        previewDurationSec: dto.previewDurationSec,
      },
      createdBy: userId,
      episodeId,
      compositionId: composition.id,
    });
  }

  async confirm(episodeId: string, userId: string, dto: ConfirmCompositionDto) {
    const composition = dto.compositionId
      ? await this.prisma.composition.findFirst({
          where: { id: dto.compositionId, episodeId },
        })
      : await this.prisma.composition.findFirst({
          where: { episodeId },
          orderBy: { createdAt: 'desc' },
        });
    if (!composition) {
      throw new NotFoundException('Composition not found');
    }

    const updated = await this.prisma.composition.update({
      where: { id: composition.id },
      data: { status: JobStatus.SUCCEEDED },
    });
    await this.episodesService.updateStatus(episodeId, EpisodeStatus.PUBLISHED);
    await this.auditService.log(userId, 'COMPOSITION_CONFIRMED', 'compositions', composition.id, {
      episodeId,
    });

    return updated;
  }
}
