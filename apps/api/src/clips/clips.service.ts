import { EpisodeStatus, JobType, MediaType } from '@prisma/client';
import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpisodesService } from '../episodes/episodes.service';
import { JobsService } from '../jobs/jobs.service';
import { MediaService } from '../media/media.service';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { GenerateClipsDto } from './dto/generate-clips.dto';
import { UpdateClipDto } from './dto/update-clip.dto';

@Injectable()
export class ClipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobsService: JobsService,
    private readonly episodesService: EpisodesService,
    private readonly modelGatewayService: ModelGatewayService,
    private readonly mediaService: MediaService,
    private readonly auditService: AuditService,
  ) {}

  async enqueueGenerate(episodeId: string, userId: string, dto: GenerateClipsDto) {
    await this.episodesService.getEpisode(episodeId);
    return this.jobsService.createAndEnqueue({
      type: JobType.CLIP_GENERATION,
      provider: dto.provider ?? 'doubao',
      payload: { episodeId, provider: dto.provider ?? 'doubao' },
      createdBy: userId,
      episodeId,
    });
  }

  async regenerate(sceneId: string, userId: string, dto: UpdateClipDto) {
    const scene = await this.prisma.storyboardScene.findUnique({
      where: { id: sceneId },
      include: {
        episode: { include: { series: true } },
        keyframes: { orderBy: { version: 'desc' }, include: { media: true }, take: 1 },
        clips: true,
      },
    });
    if (!scene) {
      throw new NotFoundException('Scene not found');
    }
    if (scene.keyframes.length === 0) {
      throw new NotFoundException('Scene keyframe is required before clip generation');
    }

    const keyframe = scene.keyframes[0];
    const prompt =
      dto.prompt ??
      `风格:${scene.episode.series.style}\n角色:${scene.episode.series.characterProfile}\n分镜:${scene.scriptText}`;
    const generated = await this.modelGatewayService.generateVideo({
      provider: dto.provider ?? 'doubao',
      prompt,
      imageUrl: keyframe.media.objectKey,
      durationSec: dto.durationSec ?? scene.durationSec,
    });
    const asset = await this.mediaService.createExternalMedia(
      generated.videoUrl,
      MediaType.VIDEO,
      'video/mp4',
      dto.provider ?? 'doubao',
    );

    const latestVersion = scene.clips.reduce((max, item) => Math.max(max, item.version), 0);
    const clip = await this.prisma.sceneClip.create({
      data: {
        sceneId,
        mediaAssetId: asset.id,
        prompt,
        version: latestVersion + 1,
        isConfirmed: true,
      },
      include: { media: true },
    });

    await this.episodesService.updateStatus(scene.episodeId, EpisodeStatus.CLIPPED);
    await this.auditService.log(userId, 'CLIP_REGENERATED', 'scene_clips', clip.id, {
      sceneId,
      episodeId: scene.episodeId,
    });

    return clip;
  }
}
