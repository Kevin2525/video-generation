import { EpisodeStatus, JobType, MediaType } from '@prisma/client';
import { Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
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
  private static readonly GENERATE_RETRY_TIMES = 3;
  private readonly logger = new Logger(ClipsService.name);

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
        episode: {
          include: {
            series: {
              include: {
                characters: {
                  where: { isConfirmed: true },
                  orderBy: { sortOrder: 'asc' },
                  include: { imageAsset: true },
                },
              },
            },
          },
        },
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
    const characterContext = await this.buildSeriesCharacterContext(
      scene.episode.series.characterProfile,
      scene.episode.series.characters,
    );
    const keyframeImageUrl =
      keyframe.media.bucket === 'external'
        ? keyframe.media.objectKey
        : (await this.mediaService.getPresignedReadUrl(keyframe.media.id)).url;
    const professionalPrompt =
      dto.prompt?.trim() ||
      (await this.modelGatewayService.generateVideoPrompt({
        style: scene.episode.series.style,
        sceneText: scene.scriptText,
        characterConsistency: characterContext.consistencyText,
      }));
    const prompt = this.withNoTextConstraint(professionalPrompt);
    let generatedVideoUrl: string | undefined;
    const provider = dto.provider ?? 'doubao';
    const providerCandidates: Array<'doubao' | 'seeddance'> =
      provider === 'doubao' ? ['doubao', 'seeddance'] : ['seeddance', 'doubao'];
    let usedProvider: 'doubao' | 'seeddance' = provider;
    let lastError: unknown;
    for (let attempt = 1; attempt <= ClipsService.GENERATE_RETRY_TIMES; attempt += 1) {
      try {
        const currentProvider = providerCandidates[(attempt - 1) % providerCandidates.length];
        const result = await this.modelGatewayService.generateVideo({
          provider: currentProvider,
          prompt,
          imageUrl: keyframeImageUrl,
          durationSec: dto.durationSec ?? scene.durationSec,
          width: 1080,
          height: 1920,
        });
        if (this.isFallbackResult(result.raw)) {
          throw new Error('Provider returned fallback clip');
        }
        generatedVideoUrl = result.videoUrl;
        usedProvider = currentProvider;
        break;
      } catch (error) {
        lastError = error;
      }
    }
    if (!generatedVideoUrl) {
      const reason = lastError instanceof Error ? lastError.message : String(lastError);
      throw new InternalServerErrorException(
        `Clip regenerate failed after ${ClipsService.GENERATE_RETRY_TIMES} attempts: ${reason}`,
      );
    }
    const asset = await this.mediaService.createExternalMedia(
      generatedVideoUrl,
      MediaType.VIDEO,
      'video/mp4',
      usedProvider,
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

  private async buildSeriesCharacterContext(
    fallbackCharacterProfile: string,
    characters: Array<{
      name: string;
      profileText: string;
      referenceImageUrl: string | null;
      imageAsset: { id: string; bucket: string; objectKey: string } | null;
    }>,
  ) {
    const detailLines: string[] = [
      '角色一致性约束：',
      '- 动态视频阶段必须保持同一角色主体一致：脸型、五官、发型轮廓、年龄感与体态特征稳定。',
      '- 服装、妆造、配饰可随场景变化，但不可导致角色身份漂移或变成另一人物。',
      '- 保持角色身份稳定，镜头变化仅限动作和景别，不替换角色。',
    ];

    for (const character of characters) {
      detailLines.push(`- ${character.name}：${character.profileText}`);
      const imageUrl = await this.resolveCharacterImageUrl(character);
      if (imageUrl) {
        detailLines.push(`  参考图：${imageUrl}`);
      }
    }

    if (characters.length === 0) {
      detailLines.push(`- 角色设定：${fallbackCharacterProfile}`);
    }

    return {
      consistencyText: detailLines.join('\n'),
    };
  }

  private async resolveCharacterImageUrl(character: {
    referenceImageUrl: string | null;
    imageAsset: { id: string; bucket: string; objectKey: string } | null;
  }) {
    const preferredReference = this.pickModelReachableUrl(character.referenceImageUrl);
    if (preferredReference) {
      return preferredReference;
    }

    if (character.imageAsset) {
      if (character.imageAsset.bucket === 'external') {
        const externalObjectUrl = this.pickModelReachableUrl(character.imageAsset.objectKey);
        if (externalObjectUrl) {
          return externalObjectUrl;
        }
      }
      try {
        const signed = await this.mediaService.getPresignedReadUrl(character.imageAsset.id);
        const signedUrl = this.pickModelReachableUrl(signed.url);
        if (signedUrl) {
          return signedUrl;
        }
      } catch {
        // ignore and fallback to referenceImageUrl
      }
    }
    return character.referenceImageUrl ?? undefined;
  }

  private withNoTextConstraint(prompt: string) {
    return [
      prompt,
      '画面约束：',
      '- 角色主体必须与参考图保持同一身份：五官比例、脸型轮廓、发际线与发型特征保持稳定。',
      '- 允许服装与妆造按分镜变化，但不得改变人物身份或变成另一张脸。',
      '- 生成视频中禁止出现字幕、台词文本、logo、水印、贴纸或任何可读文字。',
      '- 禁止渲染与分镜脚本文本相关的屏幕文字内容。',
    ].join('\n');
  }

  private isFallbackResult(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const payload = raw as Record<string, unknown>;
    return payload.fallback === true;
  }

  private pickModelReachableUrl(raw?: string | null) {
    const value = raw?.trim();
    if (!value) return null;
    if (!this.isModelReachableHttpUrl(value)) return null;
    return value;
  }

  private isModelReachableHttpUrl(value: string) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return false;
    }

    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const hostname = url.hostname.toLowerCase();
    if (!hostname) return false;
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') return false;
    if (hostname.endsWith('.local')) return false;
    if (/^10\./.test(hostname)) return false;
    if (/^192\.168\./.test(hostname)) return false;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return false;
    return true;
  }
}
