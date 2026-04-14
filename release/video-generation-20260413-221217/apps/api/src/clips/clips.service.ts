import { EpisodeStatus, JobType, MediaType } from '@prisma/client';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpisodesService } from '../episodes/episodes.service';
import { JobsService } from '../jobs/jobs.service';
import { MediaService } from '../media/media.service';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { GenerateClipsDto } from './dto/generate-clips.dto';
import { UpdateClipDto } from './dto/update-clip.dto';
import { GenerateClipPromptsDto } from './dto/generate-clip-prompts.dto';
import { UpdateClipPromptDto } from './dto/update-clip-prompt.dto';
import { ConfirmClipPromptsDto } from './dto/confirm-clip-prompts.dto';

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
    const episode = await this.episodesService.getEpisode(episodeId);
    if (episode.scenes.length === 0) {
      throw new BadRequestException('暂无分镜，请先完成脚本与关键帧阶段');
    }
    const pendingPromptScene = episode.scenes.find(
      (scene) => !scene.clipPromptConfirmed || !scene.clipPrompt?.trim(),
    );
    if (pendingPromptScene) {
      throw new BadRequestException(
        `请先确认全部分镜视频提示语（分镜${pendingPromptScene.sceneIndex}未确认）`,
      );
    }
    return this.jobsService.createAndEnqueue({
      type: JobType.CLIP_GENERATION,
      provider: dto.provider ?? 'doubao',
      payload: { episodeId, provider: dto.provider ?? 'doubao' },
      createdBy: userId,
      episodeId,
    });
  }

  async generateClipPrompts(
    episodeId: string,
    userId: string,
    dto: GenerateClipPromptsDto,
  ) {
    const episode = await this.prisma.episode.findUnique({
      where: { id: episodeId },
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
        scenes: {
          orderBy: { sceneIndex: 'asc' },
          include: {
            keyframes: {
              orderBy: { version: 'desc' },
              take: 1,
              include: { media: true },
            },
          },
        },
      },
    });
    if (!episode) {
      throw new NotFoundException('Episode not found');
    }
    if (episode.scenes.length === 0) {
      throw new BadRequestException('暂无分镜，请先完成脚本阶段');
    }

    const forceRegenerate = dto.forceRegenerate ?? false;
    const characterContext = await this.buildSeriesCharacterContext(
      episode.series.characterProfile,
      episode.series.characters,
    );

    const updatedScenes = [];
    for (const scene of episode.scenes) {
      const hasSavedPrompt = Boolean(scene.clipPrompt?.trim());
      if (!forceRegenerate && hasSavedPrompt) {
        updatedScenes.push(scene);
        continue;
      }

      const keyframe = scene.keyframes[0];
      const keyframeImageReference = keyframe
        ? await this.resolveSceneImageReference(keyframe.media)
        : undefined;
      const generatedPrompt = await this.modelGatewayService.generateVideoPrompt({
        style: episode.series.style,
        sceneText: scene.scriptText,
        characterConsistency: characterContext.consistencyText,
        sceneIndex: scene.sceneIndex,
        sceneTotal: episode.scenes.length,
        keyframePrompt: keyframe?.prompt ?? undefined,
        keyframeImageReference: keyframeImageReference
          ? this.describeReferenceForPrompt(keyframeImageReference)
          : undefined,
      });
      const normalizedPrompt = this.ensureNoTextConstraint(
        this.sanitizeClipPrompt(generatedPrompt),
      );
      const saved = await this.prisma.storyboardScene.update({
        where: { id: scene.id },
        data: {
          clipPrompt: normalizedPrompt,
          clipPromptConfirmed: false,
        },
      });
      updatedScenes.push(saved);
    }

    await this.auditService.log(
      userId,
      'CLIP_PROMPTS_GENERATED',
      'storyboard_scenes',
      episodeId,
      {
        episodeId,
        sceneCount: updatedScenes.length,
        forceRegenerate,
      },
    );

    return {
      scenes: updatedScenes
        .sort((a, b) => a.sceneIndex - b.sceneIndex)
        .map((scene) => ({
          id: scene.id,
          sceneIndex: scene.sceneIndex,
          scriptText: scene.scriptText,
          clipPrompt: scene.clipPrompt,
          clipPromptConfirmed: scene.clipPromptConfirmed,
        })),
    };
  }

  async updateClipPrompt(sceneId: string, userId: string, dto: UpdateClipPromptDto) {
    const scene = await this.prisma.storyboardScene.findUnique({
      where: { id: sceneId },
      include: {
        episode: {
          include: {
            scenes: { orderBy: { sceneIndex: 'asc' } },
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
        keyframes: {
          orderBy: { version: 'desc' },
          take: 1,
          include: { media: true },
        },
      },
    });
    if (!scene) {
      throw new NotFoundException('Scene not found');
    }

    const regenerate = dto.regenerate === true;
    let prompt = '';
    if (regenerate) {
      const characterContext = await this.buildSeriesCharacterContext(
        scene.episode.series.characterProfile,
        scene.episode.series.characters,
      );
      const keyframe = scene.keyframes[0];
      const keyframeImageReference = keyframe
        ? await this.resolveSceneImageReference(keyframe.media)
        : undefined;
      prompt = await this.modelGatewayService.generateVideoPrompt({
        style: scene.episode.series.style,
        sceneText: scene.scriptText,
        characterConsistency: characterContext.consistencyText,
        sceneIndex: scene.sceneIndex,
        sceneTotal: scene.episode.scenes.length,
        keyframePrompt: keyframe?.prompt ?? undefined,
        keyframeImageReference: keyframeImageReference
          ? this.describeReferenceForPrompt(keyframeImageReference)
          : undefined,
      });
      prompt = this.ensureNoTextConstraint(this.sanitizeClipPrompt(prompt));
    } else {
      const normalized = this.ensureNoTextConstraint(
        this.sanitizeClipPrompt(dto.prompt?.trim() || ''),
      );
      if (!normalized) {
        throw new BadRequestException('视频提示语不能为空');
      }
      prompt = normalized;
    }

    const updated = await this.prisma.storyboardScene.update({
      where: { id: sceneId },
      data: {
        clipPrompt: prompt,
        clipPromptConfirmed: false,
      },
    });

    await this.auditService.log(
      userId,
      'CLIP_PROMPT_UPDATED',
      'storyboard_scenes',
      sceneId,
      {
        sceneId,
        episodeId: scene.episodeId,
        regenerate,
      },
    );

    return {
      id: updated.id,
      sceneIndex: updated.sceneIndex,
      scriptText: updated.scriptText,
      clipPrompt: updated.clipPrompt,
      clipPromptConfirmed: updated.clipPromptConfirmed,
    };
  }

  async confirmClipPrompts(
    episodeId: string,
    userId: string,
    dto: ConfirmClipPromptsDto,
  ) {
    const scenes = await this.prisma.storyboardScene.findMany({
      where: { episodeId },
      orderBy: { sceneIndex: 'asc' },
    });
    if (scenes.length === 0) {
      throw new BadRequestException('暂无分镜，请先完成脚本阶段');
    }

    const sceneIdSet = new Set(scenes.map((item) => item.id));
    const promptInputMap = new Map<string, string>();
    for (const item of dto.prompts) {
      if (!sceneIdSet.has(item.sceneId)) {
        throw new BadRequestException(`无效分镜ID：${item.sceneId}`);
      }
      const normalized = this.ensureNoTextConstraint(
        this.sanitizeClipPrompt(item.prompt?.trim() || ''),
      );
      if (!normalized) {
        throw new BadRequestException('存在空的视频提示语，请补充后再确认');
      }
      promptInputMap.set(item.sceneId, normalized);
    }

    const updates = scenes.map((scene) => {
      const mergedPrompt =
        promptInputMap.get(scene.id) ??
        this.ensureNoTextConstraint(
          this.sanitizeClipPrompt(scene.clipPrompt?.trim() || ''),
        );
      if (!mergedPrompt) {
        throw new BadRequestException(`分镜 ${scene.sceneIndex} 缺少视频提示语`);
      }
      return this.prisma.storyboardScene.update({
        where: { id: scene.id },
        data: {
          clipPrompt: mergedPrompt,
          clipPromptConfirmed: true,
        },
      });
    });

    const confirmedScenes = await this.prisma.$transaction(updates);
    await this.auditService.log(
      userId,
      'CLIP_PROMPTS_CONFIRMED',
      'storyboard_scenes',
      episodeId,
      {
        episodeId,
        sceneCount: confirmedScenes.length,
      },
    );

    return {
      scenes: confirmedScenes.map((scene) => ({
        id: scene.id,
        sceneIndex: scene.sceneIndex,
        scriptText: scene.scriptText,
        clipPrompt: scene.clipPrompt,
        clipPromptConfirmed: scene.clipPromptConfirmed,
      })),
    };
  }

  async regenerate(sceneId: string, userId: string, dto: UpdateClipDto) {
    const scene = await this.prisma.storyboardScene.findUnique({
      where: { id: sceneId },
      include: {
        episode: {
          include: {
            scenes: {
              select: { id: true },
            },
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
    let keyframeImageUrl = this.pickModelReachableUrl(
      keyframe.media.bucket === 'external'
        ? keyframe.media.objectKey
        : this.mediaService.getPublicObjectUrl(
            keyframe.media.bucket,
            keyframe.media.objectKey,
          ),
    );
    if (!keyframeImageUrl) {
      keyframeImageUrl = await this.mediaService.getInlineDataUrl(keyframe.media.id);
    }
    const keyframePrompt = scene.keyframes[0]?.prompt ?? undefined;
    const basePrompt =
      this.sanitizeClipPrompt(dto.prompt?.trim() || '') ||
      (scene.clipPromptConfirmed ? this.sanitizeClipPrompt(scene.clipPrompt) : '') ||
      (await this.modelGatewayService.generateVideoPrompt({
        style: scene.episode.series.style,
        sceneText: scene.scriptText,
        characterConsistency: characterContext.consistencyText,
        sceneIndex: scene.sceneIndex,
        sceneTotal: scene.episode.scenes?.length,
        keyframePrompt,
        keyframeImageReference: keyframeImageUrl
          ? this.describeReferenceForPrompt(keyframeImageUrl)
          : undefined,
      }));
    const prompt = this.ensureNoTextConstraint(this.sanitizeClipPrompt(basePrompt));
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
          imageUrl: keyframeImageUrl ?? undefined,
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

    await this.prisma.storyboardScene.update({
      where: { id: sceneId },
      data: {
        clipPrompt: prompt,
        clipPromptConfirmed: true,
      },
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
        detailLines.push(`  参考图：${this.describeReferenceForPrompt(imageUrl)}`);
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
      const publicObjectUrl = this.pickModelReachableUrl(
        this.mediaService.getPublicObjectUrl(character.imageAsset.bucket, character.imageAsset.objectKey),
      );
      if (publicObjectUrl) {
        return publicObjectUrl;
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
      const inlineDataUrl = await this.mediaService.getInlineDataUrl(character.imageAsset.id);
      if (inlineDataUrl) {
        return inlineDataUrl;
      }
    }
    return this.pickModelReachableUrl(character.referenceImageUrl) ?? undefined;
  }

  private async resolveSceneImageReference(media?: {
    id: string;
    bucket: string;
    objectKey: string;
  } | null) {
    if (!media) return undefined;
    const reachable =
      this.pickModelReachableUrl(
        media.bucket === 'external'
          ? media.objectKey
          : this.mediaService.getPublicObjectUrl(media.bucket, media.objectKey),
      ) ?? undefined;
    if (reachable) return reachable;
    return (await this.mediaService.getInlineDataUrl(media.id)) ?? undefined;
  }

  private sanitizeClipPrompt(prompt?: string | null) {
    return (prompt ?? '')
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  private ensureNoTextConstraint(prompt: string) {
    if (!prompt) return '';
    if (prompt.includes('画面约束：')) {
      return prompt;
    }
    return this.withNoTextConstraint(prompt);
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

  private describeReferenceForPrompt(referenceUrl: string) {
    if (referenceUrl.startsWith('data:')) {
      return '内联参考图（非公开URL）';
    }
    return referenceUrl;
  }
}
