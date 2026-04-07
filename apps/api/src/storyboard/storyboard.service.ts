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
  private static readonly GENERATE_RETRY_TIMES = 3;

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
        keyframes: true,
      },
    });
    if (!scene) {
      throw new NotFoundException('Scene not found');
    }

    const characterContext = await this.buildSeriesCharacterContext(
      scene.episode.series.characterProfile,
      scene.episode.series.characters,
    );
    const basePrompt =
      dto.prompt ??
      `风格:${scene.episode.series.style}\n${characterContext.consistencyText}\n分镜:${scene.scriptText}`;
    const prompt = this.withNoTextConstraint(basePrompt);

    let generated:
      | {
          imageUrl: string;
          provider: string;
        }
      | undefined;
    let lastError: unknown;
    for (let attempt = 1; attempt <= StoryboardService.GENERATE_RETRY_TIMES; attempt += 1) {
      try {
        const result = await this.modelGatewayService.generateImage({
          prompt,
          referenceImageUrl: dto.referenceImageUrl ?? characterContext.primaryReferenceImageUrl,
          provider: 'doubao',
          strictProvider: true,
        });
        generated = {
          imageUrl: result.imageUrl,
          provider: result.provider ?? 'doubao',
        };
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!generated) {
      throw (lastError as Error) ?? new Error('Keyframe generation failed after retries');
    }
    const asset = await this.mediaService.createExternalMedia(
      generated.imageUrl,
      MediaType.IMAGE,
      'image/png',
      generated.provider,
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
      '- 所有分镜必须保持同一角色主体一致：脸型、五官、发型轮廓、年龄感和体态特征稳定。',
      '- 服装、妆造、配饰可根据分镜场景进行变化，但必须与角色身份一致且可识别为同一人。',
      '- 除非分镜文案明确要求，不新增主角色，不替换既有角色形象。',
    ];

    let primaryReferenceImageUrl: string | undefined;
    for (const character of characters) {
      const imageUrl = await this.resolveCharacterImageUrl(character);
      if (imageUrl && !primaryReferenceImageUrl) {
        primaryReferenceImageUrl = imageUrl;
      }
      detailLines.push(`- ${character.name}：${character.profileText}`);
      if (imageUrl) {
        detailLines.push(`  参考图：${imageUrl}`);
      }
    }

    if (characters.length === 0) {
      detailLines.push(`- 角色设定：${fallbackCharacterProfile}`);
    }

    return {
      consistencyText: detailLines.join('\n'),
      primaryReferenceImageUrl,
    };
  }

  private async resolveCharacterImageUrl(character: {
    referenceImageUrl: string | null;
    imageAsset: { id: string; bucket: string; objectKey: string } | null;
  }) {
    if (character.imageAsset) {
      if (character.imageAsset.bucket === 'external') {
        return character.imageAsset.objectKey;
      }
      try {
        const signed = await this.mediaService.getPresignedReadUrl(character.imageAsset.id);
        return signed.url;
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
      '- 画面中严禁出现任何字幕、文字、标语、台词气泡、logo、水印、贴纸与可读字符。',
      '- 禁止在画面中渲染与分镜文本相关的文字信息。',
    ].join('\n');
  }
}
