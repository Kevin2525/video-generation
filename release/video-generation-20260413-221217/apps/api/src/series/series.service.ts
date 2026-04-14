import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { MediaType } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { MediaService } from '../media/media.service';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { PrismaService } from '../prisma/prisma.service';
import { AddSeriesCharacterDto } from './dto/add-series-character.dto';
import { CreateSeriesDto } from './dto/create-series.dto';
import { GenerateCharacterImageDto } from './dto/generate-character-image.dto';
import { GenerateSeriesFrameworkDto } from './dto/generate-series-framework.dto';
import { ListSeriesDto } from './dto/list-series.dto';
import { SeriesCharacterInputDto } from './dto/series-character-input.dto';

@Injectable()
export class SeriesService {
  private readonly logger = new Logger(SeriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly mediaService: MediaService,
    private readonly modelGatewayService: ModelGatewayService,
  ) {}

  async create(userId: string, dto: CreateSeriesDto) {
    const normalizedCharacters = this.normalizeCharacters(dto.characters);
    const preparedCharacters = await this.resolveCharacterAssets(dto.style, normalizedCharacters);
    const unconfirmed = preparedCharacters.find((item) => !item.imageAssetId);
    if (unconfirmed) {
      throw new BadRequestException(`角色「${unconfirmed.name}」还没有确认图像，请先生成或使用参考图`);
    }
    const characterProfile = this.buildCharacterProfile(dto.characterProfile, preparedCharacters);
    if (!characterProfile) {
      throw new BadRequestException('请至少填写角色描述，或新增一个角色并确认角色图');
    }

    const coverAssetId =
      dto.coverAssetId ??
      (await this.generateSeriesCoverAssetId({
        style: dto.style,
        characterProfile,
      }));
    const series = await this.prisma.videoSeries.create({
      data: {
        title: dto.title,
        description: dto.description,
        style: dto.style,
        characterProfile,
        coverAssetId,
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
        characters: preparedCharacters.length
          ? {
              create: preparedCharacters.map((item, index) => ({
                name: item.name,
                profileText: item.profileText,
                imageAssetId: item.imageAssetId,
                referenceImageUrl: item.referenceImageUrl,
                prompt: item.prompt,
                isConfirmed: item.isConfirmed,
                sortOrder: item.sortOrder ?? index,
              })),
            }
          : undefined,
      },
      include: {
        coverAsset: true,
        referenceAssets: { include: { media: true } },
        characters: {
          include: { imageAsset: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    await this.auditService.log(userId, 'SERIES_CREATED', 'video_series', series.id, {
      title: series.title,
      characterCount: preparedCharacters.length,
    });

    return {
      ...series,
      coverPreviewUrl: await this.resolveCoverPreviewUrl(series.coverAssetId),
      characters: await this.attachCharacterPreviewUrls(series.characters),
    };
  }

  async generateCharacterImage(userId: string, dto: GenerateCharacterImageDto) {
    const profileText = dto.profileText?.trim() ?? '';
    const referenceAssetId = dto.referenceAssetId?.trim() ?? '';
    const referenceImageUrl = await this.resolveReferenceImageUrl(
      dto.referenceImageUrl?.trim() ?? '',
      referenceAssetId,
    );
    if (!profileText && !referenceImageUrl) {
      throw new BadRequestException('请输入角色文字描述，或提供参考图片链接');
    }
    if (dto.useReferenceAsFinal && !referenceImageUrl) {
      throw new BadRequestException('使用参考图作为角色图时，referenceImageUrl 不能为空');
    }

    let assetId = '';
    let imageUrl = '';
    let prompt = '';
    let provider = '';

    if (dto.useReferenceAsFinal && referenceImageUrl) {
      if (referenceAssetId) {
        assetId = referenceAssetId;
      } else {
        const media = await this.mediaService.createExternalMedia(
          referenceImageUrl,
          MediaType.IMAGE,
          'image/png',
          'reference',
        );
        assetId = media.id;
      }
      imageUrl = referenceImageUrl;
      prompt = 'reference-image';
      provider = 'reference';
    } else {
      prompt = this.buildCharacterPrompt(dto.style, profileText);
      const generated = await this.modelGatewayService.generateImage({
        prompt,
        referenceImageUrl: referenceImageUrl || undefined,
        provider: 'doubao',
        strictProvider: true,
      });
      if (generated.provider !== 'doubao') {
        throw new BadRequestException(
          '角色图未使用豆包文生图模型，请检查 DOUBAO_IMAGE_ENDPOINT 是否配置为图像模型 Endpoint',
        );
      }
      const media = await this.mediaService.createExternalMedia(
        generated.imageUrl,
        MediaType.IMAGE,
        'image/png',
        generated.provider,
      );
      assetId = media.id;
      imageUrl = generated.imageUrl;
      provider = generated.provider;
    }

    await this.auditService.log(userId, 'SERIES_CHARACTER_IMAGE_GENERATED', 'media_assets', assetId, {
      name: dto.name,
      style: dto.style,
      useReferenceAsFinal: dto.useReferenceAsFinal ?? false,
    });

    return {
      assetId,
      imageUrl,
      prompt,
      provider,
    };
  }

  async generateFramework(userId: string, dto: GenerateSeriesFrameworkDto) {
    const keywords = this.normalizeKeywords(dto.keywords);
    if (keywords.length === 0) {
      throw new BadRequestException('请输入至少一个关键词');
    }

    const generated = await this.modelGatewayService.generateSeriesFramework({
      keywords,
      title: dto.title?.trim() || undefined,
      characterHints: dto.characterHints?.trim() || undefined,
    });

    await this.auditService.log(userId, 'SERIES_FRAMEWORK_GENERATED', 'video_series', 'new', {
      keywords,
      provider: generated.provider,
    });

    return generated;
  }

  async addCharacter(seriesId: string, userId: string, dto: AddSeriesCharacterDto) {
    const series = await this.prisma.videoSeries.findUnique({
      where: { id: seriesId },
      include: {
        characters: {
          orderBy: { sortOrder: 'asc' },
          select: {
            id: true,
            name: true,
            profileText: true,
            sortOrder: true,
          },
        },
      },
    });
    if (!series) {
      throw new NotFoundException('Series not found');
    }

    const name = dto.name.trim();
    if (!name) {
      throw new BadRequestException('角色名称不能为空');
    }

    const normalizedCharacters = this.normalizeCharacters([
      {
        name,
        profileText: dto.profileText?.trim() || '',
        referenceImageUrl: dto.referenceImageUrl?.trim() || undefined,
        imageAssetId: dto.imageAssetId?.trim() || undefined,
        prompt: dto.prompt?.trim() || undefined,
        isConfirmed: dto.isConfirmed ?? true,
        sortOrder: series.characters.length,
      },
    ]);

    if (normalizedCharacters.length === 0) {
      throw new BadRequestException('请补充角色描述或参考图信息');
    }

    const prepared = await this.resolveCharacterAssets(series.style, normalizedCharacters);
    const newCharacter = prepared[0];
    if (!newCharacter.imageAssetId) {
      throw new BadRequestException(`角色「${newCharacter.name}」还没有确认图像，请先生成或使用参考图`);
    }

    const nextSortOrder = series.characters.reduce((max, item) => Math.max(max, item.sortOrder), -1) + 1;
    const created = await this.prisma.seriesCharacter.create({
      data: {
        seriesId: series.id,
        name: newCharacter.name,
        profileText: newCharacter.profileText,
        imageAssetId: newCharacter.imageAssetId,
        referenceImageUrl: newCharacter.referenceImageUrl,
        prompt: newCharacter.prompt,
        isConfirmed: newCharacter.isConfirmed,
        sortOrder: nextSortOrder,
      },
    });

    const allProfiles = [...series.characters.map((item) => `${item.name}：${item.profileText}`), `${created.name}：${created.profileText}`];
    await this.prisma.videoSeries.update({
      where: { id: series.id },
      data: { characterProfile: allProfiles.join('\n') },
    });

    await this.auditService.log(userId, 'SERIES_CHARACTER_ADDED', 'series_characters', created.id, {
      seriesId: series.id,
      name: created.name,
    });

    return {
      ...created,
      imagePreviewUrl: await this.resolveCoverPreviewUrl(created.imageAssetId),
    };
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

    const rows = await this.prisma.videoSeries.findMany({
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
        _count: {
          select: { characters: true },
        },
        characters: {
          include: { imageAsset: true },
          orderBy: { sortOrder: 'asc' },
          take: 4,
        },
      },
    });

    return Promise.all(
      rows.map(async (row) => {
        const coverAssetId = await this.ensureSeriesCoverAssetId(row);
        const characters = await this.attachCharacterPreviewUrls(row.characters);
        return {
          ...row,
          coverAssetId,
          coverPreviewUrl: await this.resolveCoverPreviewUrl(coverAssetId),
          characterCount: row._count.characters,
          characters,
        };
      }),
    );
  }

  async getById(seriesId: string) {
    const series = await this.prisma.videoSeries.findUnique({
      where: { id: seriesId },
      include: {
        coverAsset: true,
        referenceAssets: { include: { media: true } },
        characters: {
          include: { imageAsset: true },
          orderBy: { sortOrder: 'asc' },
        },
        episodes: {
          orderBy: { createdAt: 'desc' },
          include: {
            scenes: {
              orderBy: { sceneIndex: 'asc' },
              select: {
                keyframes: {
                  where: { isConfirmed: true },
                  orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
                  select: { mediaAssetId: true },
                  take: 1,
                },
              },
            },
          },
        },
      },
    });
    if (!series) {
      throw new NotFoundException('Series not found');
    }
    const coverAssetId = await this.ensureSeriesCoverAssetId(series);
    const episodes = await Promise.all(
      series.episodes.map(async (episode) => {
        const keyframeAssetId =
          episode.scenes.find((scene) => scene.keyframes[0]?.mediaAssetId)?.keyframes[0]?.mediaAssetId ?? null;
        return {
          id: episode.id,
          title: episode.title,
          status: episode.status,
          createdAt: episode.createdAt,
          updatedAt: episode.updatedAt,
          coverAssetId: keyframeAssetId,
          coverPreviewUrl: await this.resolveCoverPreviewUrl(keyframeAssetId),
        };
      }),
    );
    return {
      ...series,
      coverAssetId,
      coverPreviewUrl: await this.resolveCoverPreviewUrl(coverAssetId),
      characters: await this.attachCharacterPreviewUrls(series.characters),
      episodes,
    };
  }

  async copy(seriesId: string, userId: string) {
    const source = await this.prisma.videoSeries.findUnique({
      where: { id: seriesId },
      include: { referenceAssets: true, characters: { orderBy: { sortOrder: 'asc' } } },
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
        characters: source.characters.length
          ? {
              create: source.characters.map((item) => ({
                name: item.name,
                profileText: item.profileText,
                imageAssetId: item.imageAssetId,
                referenceImageUrl: item.referenceImageUrl,
                prompt: item.prompt,
                isConfirmed: item.isConfirmed,
                sortOrder: item.sortOrder,
              })),
            }
          : undefined,
      },
    });

    await this.auditService.log(userId, 'SERIES_COPIED', 'video_series', copied.id, {
      sourceSeriesId: source.id,
    });

    return copied;
  }

  private async generateSeriesCoverAssetId(input: { style: string; characterProfile: string }) {
    const prompt = [
      '请生成短视频系列封面图，要求竖版、主体明确、适合作为内容管理后台封面。',
      `视频风格：${input.style}`,
      `角色设定：${input.characterProfile}`,
      '画面建议：角色半身或环境特写，带有明显风格识别，干净构图。',
    ].join('\n');

    try {
      const generated = await this.modelGatewayService.generateImage({ prompt });
      const media = await this.mediaService.createExternalMedia(
        generated.imageUrl,
        MediaType.IMAGE,
        'image/png',
        generated.provider,
      );
      return media.id;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Series cover generation skipped: ${message}`);
      return undefined;
    }
  }

  private async resolveCoverPreviewUrl(coverAssetId?: string | null) {
    if (!coverAssetId) return null;
    try {
      const media = await this.mediaService.getPresignedReadUrl(coverAssetId);
      return media.url;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Series cover preview resolve failed for asset ${coverAssetId}: ${message}`);
      return null;
    }
  }

  private async ensureSeriesCoverAssetId(series: {
    id: string;
    title: string;
    description: string | null;
    style: string;
    characterProfile: string;
    coverAssetId: string | null;
  }) {
    if (series.coverAssetId) return series.coverAssetId;

    const generated = await this.generateSeriesCoverAssetId({
      style: series.style,
      characterProfile: series.characterProfile,
    });
    if (!generated) return null;

    try {
      await this.prisma.videoSeries.update({
        where: { id: series.id },
        data: { coverAssetId: generated },
      });
      return generated;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to persist generated cover for series ${series.id}: ${message}`);
      return generated;
    }
  }

  private normalizeCharacters(characters?: SeriesCharacterInputDto[]) {
    if (!characters?.length) return [];
    return characters
      .map((item, index) => ({
        name: item.name.trim(),
        profileText: item.profileText?.trim() || '',
        referenceImageUrl: item.referenceImageUrl?.trim() || undefined,
        imageAssetId: item.imageAssetId?.trim() || undefined,
        prompt: item.prompt?.trim() || undefined,
        isConfirmed: item.isConfirmed ?? true,
        sortOrder: item.sortOrder ?? index,
      }))
      .filter(
        (item) =>
          item.name.length > 0 &&
          (item.profileText.length > 0 || Boolean(item.referenceImageUrl) || Boolean(item.imageAssetId)),
      )
      .map((item) => ({
        ...item,
        profileText: item.profileText || `${item.name}（基于参考图确认）`,
      }));
  }

  private normalizeKeywords(input: string) {
    return input
      .split(/[，,、;\n\r\t ]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 20);
  }

  private async resolveReferenceImageUrl(referenceImageUrl: string, referenceAssetId: string) {
    if (referenceAssetId) {
      try {
        const media = await this.mediaService.getPresignedReadUrl(referenceAssetId);
        if (media.mediaType !== MediaType.IMAGE) {
          throw new BadRequestException('参考素材不是图片，请重新上传图片文件');
        }
        return media.url;
      } catch (error) {
        if (!referenceImageUrl) {
          if (error instanceof BadRequestException) {
            throw error;
          }
          throw new BadRequestException('参考图片资源不存在或已失效，请重新上传');
        }
      }
    }
    return referenceImageUrl;
  }

  private buildCharacterProfile(
    manualProfile: string | undefined,
    characters: Array<{ name: string; profileText: string }>,
  ) {
    const manual = manualProfile?.trim() ?? '';
    if (manual) return manual;
    if (!characters.length) return '';
    return characters.map((item) => `${item.name}：${item.profileText}`).join('\n');
  }

  private buildCharacterPrompt(style: string, profileText: string) {
    return [
      '请生成短视频角色形象图，竖版构图，主体清晰，细节真实。',
      `视频风格：${style}`,
      `角色描述：${profileText}`,
      '要求：单人角色形象，避免文字水印，突出可复用的人物设定。',
    ].join('\n');
  }

  private async resolveCharacterAssets(
    style: string,
    characters: Array<{
      name: string;
      profileText: string;
      referenceImageUrl?: string;
      imageAssetId?: string;
      prompt?: string;
      isConfirmed: boolean;
      sortOrder: number;
    }>,
  ) {
    const prepared: Array<{
      name: string;
      profileText: string;
      referenceImageUrl?: string;
      imageAssetId?: string;
      prompt?: string;
      isConfirmed: boolean;
      sortOrder: number;
    }> = [];

    for (const item of characters) {
      let imageAssetId = item.imageAssetId;
      const prompt = item.prompt ?? this.buildCharacterPrompt(style, item.profileText);

      if (!imageAssetId) {
        try {
          const generated = await this.modelGatewayService.generateImage({
            prompt,
            referenceImageUrl: item.referenceImageUrl,
            provider: 'doubao',
            strictProvider: true,
          });
          const media = await this.mediaService.createExternalMedia(
            generated.imageUrl,
            MediaType.IMAGE,
            'image/png',
            generated.provider,
          );
          imageAssetId = media.id;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`Character image generation failed for ${item.name}: ${message}`);
        }
      }

      prepared.push({
        ...item,
        imageAssetId,
        prompt,
      });
    }

    return prepared;
  }

  private async attachCharacterPreviewUrls(
    characters: Array<{
      id: string;
      name: string;
      profileText: string;
      imageAssetId: string | null;
      referenceImageUrl: string | null;
      prompt: string | null;
      isConfirmed: boolean;
      sortOrder: number;
    }>,
  ) {
    return Promise.all(
      characters.map(async (item) => ({
        ...item,
        imagePreviewUrl: await this.resolveCoverPreviewUrl(item.imageAssetId),
      })),
    );
  }
}
