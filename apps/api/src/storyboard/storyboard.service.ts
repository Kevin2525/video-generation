import { EpisodeStatus, JobType, MediaType } from '@prisma/client';
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpisodesService } from '../episodes/episodes.service';
import { JobsService } from '../jobs/jobs.service';
import { MediaService } from '../media/media.service';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { GenerateKeyframesDto } from './dto/generate-keyframes.dto';
import { UpdateKeyframeDto } from './dto/update-keyframe.dto';

@Injectable()
export class StoryboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobsService: JobsService,
    private readonly episodesService: EpisodesService,
    private readonly modelGatewayService: ModelGatewayService,
    private readonly mediaService: MediaService,
    private readonly auditService: AuditService,
  ) {}

  async enqueueGenerate(episodeId: string, userId: string, dto: GenerateKeyframesDto) {
    await this.episodesService.getEpisode(episodeId);
    return this.jobsService.createAndEnqueue({
      type: JobType.KEYFRAME_GENERATION,
      provider: dto.provider ?? 'doubao',
      payload: { episodeId, provider: dto.provider ?? 'doubao' },
      createdBy: userId,
      episodeId,
    });
  }

  async regenerate(sceneId: string, userId: string, dto: UpdateKeyframeDto) {
    const scene = await this.prisma.storyboardScene.findUnique({
      where: { id: sceneId },
      include: { episode: { include: { series: true } }, keyframes: true },
    });
    if (!scene) {
      throw new NotFoundException('Scene not found');
    }

    const prompt =
      dto.prompt ??
      `风格:${scene.episode.series.style}\n角色:${scene.episode.series.characterProfile}\n分镜:${scene.scriptText}`;

    const generated = await this.modelGatewayService.generateImage({
      prompt,
      referenceImageUrl: dto.referenceImageUrl,
    });
    const asset = await this.mediaService.createExternalMedia(
      generated.imageUrl,
      MediaType.IMAGE,
      'image/png',
      'doubao',
    );

    const latestVersion = scene.keyframes.reduce((max, item) => Math.max(max, item.version), 0);
    const keyframe = await this.prisma.sceneKeyframe.create({
      data: {
        sceneId,
        mediaAssetId: asset.id,
        prompt,
        version: latestVersion + 1,
        isConfirmed: true,
      },
      include: { media: true },
    });

    await this.episodesService.updateStatus(scene.episodeId, EpisodeStatus.FRAMED);
    await this.auditService.log(userId, 'KEYFRAME_REGENERATED', 'scene_keyframes', keyframe.id, {
      sceneId,
      episodeId: scene.episodeId,
    });

    return keyframe;
  }
}
