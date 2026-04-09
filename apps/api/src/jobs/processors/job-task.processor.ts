import { Processor, WorkerHost, InjectQueue } from "@nestjs/bullmq";
import {
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import {
  EpisodeStatus,
  JobStatus,
  JobTask,
  JobType,
  MediaType,
  Prisma,
} from "@prisma/client";
import { Queue, Job } from "bullmq";
import { spawn } from "child_process";
import { promises as fs } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { JobName, QueueName } from "../../common/enums/jobs.enum";
import {
  normalizeFfmpegSpawnError,
  resolveFfmpegBin,
} from "../../common/ffmpeg/ffmpeg-bin";
import { MediaService } from "../../media/media.service";
import { ModelGatewayService } from "../../model-gateway/model-gateway.service";
import { PrismaService } from "../../prisma/prisma.service";

class TaskCanceledError extends Error {
  constructor(taskId: string) {
    super(`Job task canceled: ${taskId}`);
    this.name = "TaskCanceledError";
  }
}

@Processor(QueueName.JobTasks)
export class JobTaskProcessor extends WorkerHost {
  private readonly logger = new Logger(JobTaskProcessor.name);
  private readonly ffmpegBin: string;
  private static readonly SCENE_GENERATE_RETRY_TIMES = 3;
  private static readonly LEGACY_STYLE_PHRASE =
    "温暖低饱和色调，快剪日常碎片+慢镜头感悟时刻，bgm轻柔转励志，节奏张弛有度";

  constructor(
    private readonly prisma: PrismaService,
    private readonly modelGatewayService: ModelGatewayService,
    private readonly mediaService: MediaService,
    private readonly configService: ConfigService,
    @InjectQueue(QueueName.JobTasks) private readonly queue: Queue,
  ) {
    super();
    this.ffmpegBin = resolveFfmpegBin(configService);
  }

  async process(job: Job<{ taskId: string }>) {
    if (job.name !== JobName.RunTask) return;
    const task = await this.prisma.jobTask.findUnique({
      where: { id: job.data.taskId },
    });
    if (!task) return;
    if (
      task.status === JobStatus.SUCCEEDED ||
      task.status === JobStatus.FAILED ||
      task.status === JobStatus.CANCELED
    ) {
      this.logger.warn(
        `Skip terminal task ${task.id} with status ${task.status}`,
      );
      return;
    }

    await this.prisma.jobTask.update({
      where: { id: task.id },
      data: {
        status: JobStatus.RUNNING,
        startedAt: new Date(),
      },
    });

    try {
      const result = await this.runTask(task);
      await this.prisma.jobTask.update({
        where: { id: task.id },
        data: {
          status: JobStatus.SUCCEEDED,
          result: result as Prisma.InputJsonValue,
          finishedAt: new Date(),
          errorMessage: null,
          providerError: Prisma.JsonNull,
        },
      });
    } catch (error) {
      if (error instanceof TaskCanceledError) {
        await this.prisma.jobTask.update({
          where: { id: task.id },
          data: {
            status: JobStatus.CANCELED,
            finishedAt: new Date(),
          },
        });
        this.logger.warn(`Task ${task.id} canceled during execution`);
        return;
      }
      await this.handleFailure(task, error);
    }
  }

  private async runTask(task: JobTask): Promise<Record<string, unknown>> {
    switch (task.type) {
      case JobType.SCRIPT_GENERATION:
        return this.generateScript(task);
      case JobType.KEYFRAME_GENERATION:
        return this.generateKeyframes(task);
      case JobType.CLIP_GENERATION:
        return this.generateClips(task);
      case JobType.COMPOSITION:
        return this.compose(task);
      default:
        throw new InternalServerErrorException(
          `Unsupported job type: ${task.type}`,
        );
    }
  }

  private async generateScript(task: JobTask) {
    const payload = task.payload as {
      episodeId: string;
      textInputs?: string[];
      referenceMediaIds?: string[];
    };
    const episode = await this.prisma.episode.findUnique({
      where: { id: payload.episodeId },
      include: {
        series: true,
        scripts: { orderBy: { version: "desc" }, take: 1 },
      },
    });
    if (!episode) throw new InternalServerErrorException("Episode not found");

    const transcripts: string[] = [];
    for (const mediaId of payload.referenceMediaIds ?? []) {
      const media = await this.mediaService.getPresignedReadUrl(mediaId);
      const asr = await this.modelGatewayService.asr({ mediaUrl: media.url });
      transcripts.push(asr.text);
    }

    const sourceText = [...(payload.textInputs ?? []), ...transcripts]
      .join("\n")
      .trim();
    if (!sourceText) {
      throw new InternalServerErrorException(
        "Script generation requires textInputs or referenceMediaIds",
      );
    }

    const rewrittenText = await this.modelGatewayService.rewriteScript({
      sourceText,
      style: episode.series.style,
      characterProfile: episode.series.characterProfile,
    });

    const latestVersion = episode.scripts[0]?.version ?? 0;
    const script = await this.prisma.episodeScript.create({
      data: {
        episodeId: episode.id,
        rawInput: payload,
        asrText: transcripts.join("\n"),
        rewrittenText,
        version: latestVersion + 1,
      },
    });

    return { scriptId: script.id, version: script.version };
  }

  private async generateKeyframes(task: JobTask) {
    await this.throwIfTaskCanceled(task.id);
    const payload = task.payload as {
      episodeId: string;
      provider?: string;
      selectedCharacterIds?: string[];
    };
    const episode = await this.prisma.episode.findUnique({
      where: { id: payload.episodeId },
      include: {
        series: {
          include: {
            characters: {
              orderBy: { sortOrder: "asc" },
              include: { imageAsset: true },
            },
          },
        },
        scripts: { orderBy: { version: "desc" }, take: 1 },
      },
    });
    if (!episode) throw new InternalServerErrorException("Episode not found");
    const script = episode.scripts[0];
    if (!script)
      throw new InternalServerErrorException("Script must be generated first");

    const scriptText = script.confirmedText ?? script.rewrittenText;
    if (!scriptText)
      throw new InternalServerErrorException("Script text is empty");

    const sceneTexts = this.splitScenes(scriptText);
    const requestedCharacters = this.pickRequestedCharacters(
      episode.series.characters,
      payload.selectedCharacterIds,
    );
    const characterContext = await this.buildSeriesCharacterContext(
      episode.series.characterProfile,
      requestedCharacters,
    );
    const scenes = [];
    for (let i = 0; i < sceneTexts.length; i += 1) {
      const scene = await this.prisma.storyboardScene.upsert({
        where: {
          episodeId_sceneIndex: {
            episodeId: episode.id,
            sceneIndex: i + 1,
          },
        },
        update: { scriptText: sceneTexts[i], durationSec: 4 },
        create: {
          episodeId: episode.id,
          sceneIndex: i + 1,
          scriptText: sceneTexts[i],
          durationSec: 4,
        },
      });
      scenes.push(scene);
    }

    const primaryReferenceImageUrl = characterContext.primaryReferenceImageUrl;
    let lastSuccessfulGeneratedUrl: string | undefined;
    for (const scene of scenes) {
      await this.throwIfTaskCanceled(task.id);
      const confirmedPrompt = scene.keyframePromptConfirmed
        ? scene.keyframePrompt?.trim()
        : "";
      const basePrompt =
        confirmedPrompt ||
        this.buildKeyframePrompt(
          episode.series.style,
          scene.scriptText,
          scene.sceneIndex,
          sceneTexts.length,
        );
      const prompt = this.withNoTextConstraint(basePrompt);
      let imageUrl = "";
      let provider = payload.provider ?? "doubao";
      let success = false;

      for (
        let attempt = 1;
        attempt <= JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES;
        attempt += 1
      ) {
        const referenceImageUrlForAttempt =
          attempt < JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES
            ? primaryReferenceImageUrl
            : (lastSuccessfulGeneratedUrl ?? primaryReferenceImageUrl);
        const attemptPrompt =
          attempt === JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES
            ? this.withHardIdentityConstraint(prompt)
            : prompt;
        try {
          const generated = await this.modelGatewayService.generateImage({
            prompt: attemptPrompt,
            referenceImageUrl: referenceImageUrlForAttempt,
            provider: "doubao",
            strictProvider: true,
          });
          imageUrl = generated.imageUrl;
          provider = generated.provider ?? provider;
          const reachableGeneratedUrl = this.pickModelReachableUrl(
            generated.imageUrl,
          );
          if (reachableGeneratedUrl) {
            lastSuccessfulGeneratedUrl = reachableGeneratedUrl;
          }
          success = true;
          break;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Keyframe generation failed for scene ${scene.id}, attempt ${attempt}/${JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES}: ${message}`,
          );
        }
      }

      if (!success) {
        if (lastSuccessfulGeneratedUrl) {
          imageUrl = lastSuccessfulGeneratedUrl;
          provider = "fallback-continuity";
          this.logger.warn(
            `Scene ${scene.id} keyframe generation exhausted retries, fallback to last successful keyframe`,
          );
        } else {
          imageUrl = this.buildFallbackImageUrl(scene.id);
          provider = "fallback";
          this.logger.warn(
            `Scene ${scene.id} keyframe generation exhausted retries, random fallback image is used`,
          );
        }
      }

      const mediaAsset = await this.mediaService.createExternalMedia(
        imageUrl,
        MediaType.IMAGE,
        "image/png",
        provider,
      );
      const latest = await this.prisma.sceneKeyframe.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: "desc" },
      });
      await this.prisma.sceneKeyframe.create({
        data: {
          sceneId: scene.id,
          mediaAssetId: mediaAsset.id,
          prompt,
          version: (latest?.version ?? 0) + 1,
          isConfirmed: true,
        },
      });
    }

    await this.prisma.episode.update({
      where: { id: episode.id },
      data: { status: EpisodeStatus.FRAMED },
    });

    return { sceneCount: sceneTexts.length };
  }

  private async throwIfTaskCanceled(taskId: string) {
    const task = await this.prisma.jobTask.findUnique({
      where: { id: taskId },
      select: { status: true },
    });
    if (task?.status === JobStatus.CANCELED) {
      throw new TaskCanceledError(taskId);
    }
  }

  private async generateClips(task: JobTask) {
    const payload = task.payload as {
      episodeId: string;
      provider?: "doubao" | "seeddance";
    };
    const episode = await this.prisma.episode.findUnique({
      where: { id: payload.episodeId },
      include: {
        series: {
          include: {
            characters: {
              orderBy: { sortOrder: "asc" },
              include: { imageAsset: true },
            },
          },
        },
        scenes: { orderBy: { sceneIndex: "asc" } },
      },
    });
    if (!episode) throw new InternalServerErrorException("Episode not found");
    const characterContext = await this.buildSeriesCharacterContext(
      episode.series.characterProfile,
      episode.series.characters,
    );
    if (episode.scenes.length === 0) {
      throw new InternalServerErrorException(
        "No storyboard scenes available for clip generation",
      );
    }
    let generatedClipCount = 0;

    for (const scene of episode.scenes) {
      const latestKeyframe = await this.prisma.sceneKeyframe.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: "desc" },
        include: { media: true },
      });

      let keyframeUrl = latestKeyframe
        ? this.pickModelReachableUrl(
            latestKeyframe.media.bucket === "external"
              ? latestKeyframe.media.objectKey
              : this.mediaService.getPublicObjectUrl(
                  latestKeyframe.media.bucket,
                  latestKeyframe.media.objectKey,
                ),
          )
        : null;
      if (!keyframeUrl && latestKeyframe?.media?.id) {
        keyframeUrl = await this.mediaService.getInlineDataUrl(
          latestKeyframe.media.id,
        );
      }
      if (!keyframeUrl) {
        keyframeUrl = this.buildFallbackImageUrl(scene.id);
      }
      const keyframePrompt = latestKeyframe?.prompt ?? undefined;
      const basePrompt =
        (scene.clipPromptConfirmed ? this.sanitizeClipPrompt(scene.clipPrompt) : "") ||
        (await this.modelGatewayService.generateVideoPrompt({
          style: episode.series.style,
          sceneText: scene.scriptText,
          characterConsistency: characterContext.consistencyText,
          sceneIndex: scene.sceneIndex,
          sceneTotal: episode.scenes.length,
          keyframePrompt,
          keyframeImageReference: keyframeUrl
            ? this.describeReferenceForPrompt(keyframeUrl)
            : undefined,
        }));
      const prompt = this.ensureClipNoTextConstraint(
        this.sanitizeClipPrompt(basePrompt),
      );
      const provider = payload.provider ?? "doubao";
      const providerCandidates: Array<"doubao" | "seeddance"> =
        provider === "doubao"
          ? ["doubao", "seeddance"]
          : ["seeddance", "doubao"];

      let generatedVideoUrl = "";
      let usedProvider: "doubao" | "seeddance" = provider;
      let success = false;
      for (
        let attempt = 1;
        attempt <= JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES;
        attempt += 1
      ) {
        try {
          const currentProvider =
            providerCandidates[(attempt - 1) % providerCandidates.length];
          const generated = await this.modelGatewayService.generateVideo({
            provider: currentProvider,
            prompt,
            imageUrl: keyframeUrl,
            durationSec: scene.durationSec,
            width: 1080,
            height: 1920,
          });
          if (this.isFallbackResult(generated.raw)) {
            throw new Error("Provider returned fallback clip");
          }
          generatedVideoUrl = generated.videoUrl;
          usedProvider = currentProvider;
          success = true;
          break;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Clip generation failed for scene ${scene.id}, attempt ${attempt}/${JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES}: ${message}`,
          );
        }
      }

      const mediaAsset = success
        ? await this.mediaService.createExternalMedia(
            generatedVideoUrl,
            MediaType.VIDEO,
            "video/mp4",
            usedProvider,
          )
        : await this.createFallbackClipFromImageUrl(
            keyframeUrl,
            scene.durationSec,
          );

      if (!success) {
        this.logger.warn(
          `Scene ${scene.id} clip generation exhausted retries, fallback clip is used`,
        );
      }
      const latestClip = await this.prisma.sceneClip.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: "desc" },
      });
      await this.prisma.sceneClip.create({
        data: {
          sceneId: scene.id,
          mediaAssetId: mediaAsset.id,
          prompt,
          version: (latestClip?.version ?? 0) + 1,
          isConfirmed: true,
        },
      });
      await this.prisma.storyboardScene.update({
        where: { id: scene.id },
        data: {
          clipPrompt: prompt,
          clipPromptConfirmed: true,
        },
      });
      generatedClipCount += 1;
    }

    await this.prisma.episode.update({
      where: { id: episode.id },
      data: { status: EpisodeStatus.CLIPPED },
    });

    return { clipCount: generatedClipCount, sceneCount: episode.scenes.length };
  }

  private async compose(task: JobTask) {
    const payload = task.payload as {
      episodeId: string;
      compositionId: string;
      narrationMode?: "tts" | "upload";
      narrationAssetId?: string;
      voice?: string;
    };

    const composition = await this.prisma.composition.findUnique({
      where: { id: payload.compositionId },
      include: { episode: true, narration: true },
    });
    if (!composition)
      throw new InternalServerErrorException("Composition not found");

    const scenes = await this.prisma.storyboardScene.findMany({
      where: { episodeId: payload.episodeId },
      orderBy: { sceneIndex: "asc" },
    });

    const clipUrls: string[] = [];
    for (const scene of scenes) {
      let clip = await this.prisma.sceneClip.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: "desc" },
        include: { media: true },
      });

      if (!clip) {
        const latestKeyframe = await this.prisma.sceneKeyframe.findFirst({
          where: { sceneId: scene.id },
          orderBy: { version: "desc" },
          include: { media: true },
        });
        if (latestKeyframe) {
          const keyframeUrl =
            latestKeyframe.media.bucket === "external"
              ? latestKeyframe.media.objectKey
              : (
                  await this.mediaService.getPresignedReadUrl(
                    latestKeyframe.media.id,
                  )
                ).url;
          const fallbackAsset = await this.createFallbackClipFromImageUrl(
            keyframeUrl,
            scene.durationSec,
          );
          const latestClip = await this.prisma.sceneClip.findFirst({
            where: { sceneId: scene.id },
            orderBy: { version: "desc" },
          });
          clip = await this.prisma.sceneClip.create({
            data: {
              sceneId: scene.id,
              mediaAssetId: fallbackAsset.id,
              prompt: `fallback_from_keyframe:${scene.id}`,
              version: (latestClip?.version ?? 0) + 1,
              isConfirmed: true,
            },
            include: { media: true },
          });
          this.logger.warn(
            `Scene ${scene.id} had no clip, created fallback clip from keyframe`,
          );
        }
      }

      if (!clip) continue;
      if (clip.media.bucket === "external") {
        clipUrls.push(clip.media.objectKey);
      } else {
        const signed = await this.mediaService.getPresignedReadUrl(
          clip.media.id,
        );
        clipUrls.push(signed.url);
      }
    }
    if (clipUrls.length === 0) {
      throw new InternalServerErrorException(
        "No generated scene clips found; generate keyframes first",
      );
    }

    let narrationUrl: string | undefined;
    let narrationAssetId = payload.narrationAssetId;
    if ((payload.narrationMode ?? "tts") === "tts") {
      const script = await this.prisma.episodeScript.findFirst({
        where: { episodeId: payload.episodeId },
        orderBy: { version: "desc" },
      });
      const text = script?.confirmedText ?? script?.rewrittenText;
      if (text) {
        try {
          const tts = await this.modelGatewayService.tts({
            text,
            voice: payload.voice,
          });
          const narrationAsset = await this.mediaService.createExternalMedia(
            tts.audioUrl,
            MediaType.AUDIO,
            "audio/mpeg",
            "doubao",
          );
          narrationUrl = tts.audioUrl;
          narrationAssetId = narrationAsset.id;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `TTS unavailable, compose will continue without narration: ${message}`,
          );
        }
      }
    } else if (payload.narrationAssetId) {
      const signed = await this.mediaService.getPresignedReadUrl(
        payload.narrationAssetId,
      );
      narrationUrl = signed.url;
    }

    const { outputPath, workDir } = await this.composeWithFfmpeg(
      clipUrls,
      narrationUrl,
    );
    try {
      const outputAsset = await this.mediaService.uploadFileFromPath(
        outputPath,
        MediaType.VIDEO,
        "video/mp4",
        "compose",
      );

      await this.prisma.composition.update({
        where: { id: composition.id },
        data: {
          outputAssetId: outputAsset.id,
          narrationAssetId: narrationAssetId ?? null,
          status: JobStatus.SUCCEEDED,
        },
      });
      await this.prisma.episode.update({
        where: { id: payload.episodeId },
        data: { status: EpisodeStatus.COMPOSED },
      });

      return { outputAssetId: outputAsset.id, narrationAssetId };
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
  }

  private async buildSeriesCharacterContext(
    fallbackCharacterProfile: string,
    characters: Array<{
      name: string;
      profileText: string;
      isConfirmed: boolean;
      referenceImageUrl: string | null;
      imageAsset: { id: string; bucket: string; objectKey: string } | null;
    }>,
  ) {
    const effectiveCharacters = this.pickCharactersForGeneration(characters);
    const detailLines: string[] = [
      "角色一致性约束：",
      "- 在同一系列所有视频中，角色主体必须一致：脸型、五官、发型轮廓、年龄感和体态稳定。",
      "- 参考图仅用于锁定角色身份，不用于复制参考图中的动作、服装、妆造、背景与构图。",
      "- 服装、妆造、配饰允许按分镜场景变化，但必须保持为同一角色，不得身份漂移。",
      "- 除非分镜文案明确要求，不新增主角色，不替换既有角色。",
    ];

    let primaryReferenceImageUrl: string | undefined;
    for (const character of effectiveCharacters) {
      const imageUrl = await this.resolveCharacterImageUrl(character);
      if (imageUrl && !primaryReferenceImageUrl) {
        primaryReferenceImageUrl = imageUrl;
      }
      detailLines.push(`- ${character.name}：${character.profileText}`);
      if (imageUrl) {
        detailLines.push(`  参考图：${this.describeReferenceForPrompt(imageUrl)}`);
      }
    }

    if (effectiveCharacters.length === 0) {
      detailLines.push(`- 角色设定：${fallbackCharacterProfile}`);
    }

    return {
      consistencyText: detailLines.join("\n"),
      primaryReferenceImageUrl,
    };
  }

  private async resolveCharacterImageUrl(character: {
    referenceImageUrl: string | null;
    imageAsset: { id: string; bucket: string; objectKey: string } | null;
  }) {
    const preferredReference = this.pickModelReachableUrl(
      character.referenceImageUrl,
    );
    if (preferredReference) {
      return preferredReference;
    }

    if (character.imageAsset) {
      if (character.imageAsset.bucket === "external") {
        const externalObjectUrl = this.pickModelReachableUrl(
          character.imageAsset.objectKey,
        );
        if (externalObjectUrl) {
          return externalObjectUrl;
        }
      }
      const publicObjectUrl = this.pickModelReachableUrl(
        this.mediaService.getPublicObjectUrl(
          character.imageAsset.bucket,
          character.imageAsset.objectKey,
        ),
      );
      if (publicObjectUrl) {
        return publicObjectUrl;
      }
      try {
        const signed = await this.mediaService.getPresignedReadUrl(
          character.imageAsset.id,
        );
        const signedUrl = this.pickModelReachableUrl(signed.url);
        if (signedUrl) {
          return signedUrl;
        }
      } catch {
        // ignore and fallback to referenceImageUrl
      }
      const inlineDataUrl = await this.mediaService.getInlineDataUrl(
        character.imageAsset.id,
      );
      if (inlineDataUrl) {
        return inlineDataUrl;
      }
    }
    return this.pickModelReachableUrl(character.referenceImageUrl) ?? undefined;
  }

  private pickCharactersForGeneration<
    T extends {
      isConfirmed: boolean;
      referenceImageUrl: string | null;
      imageAsset: { id: string; bucket: string; objectKey: string } | null;
    },
  >(characters: T[]) {
    const confirmed = characters.filter((item) => item.isConfirmed);
    if (confirmed.length > 0) return confirmed;
    return characters.filter((item) =>
      Boolean(item.referenceImageUrl || item.imageAsset),
    );
  }

  private pickRequestedCharacters<
    T extends {
      id: string;
      isConfirmed: boolean;
      referenceImageUrl: string | null;
      imageAsset: { id: string; bucket: string; objectKey: string } | null;
    },
  >(characters: T[], selectedCharacterIds?: string[]) {
    if (!selectedCharacterIds || selectedCharacterIds.length === 0) {
      return characters;
    }
    const selectedSet = new Set(selectedCharacterIds);
    return characters.filter((item) => selectedSet.has(item.id));
  }

  private splitScenes(text: string): string[] {
    const lines = text
      .split(/\n+/)
      .flatMap((line) => line.split(/[。！？!?]/))
      .map((line) => line.trim())
      .filter(Boolean);
    const deduped = lines.filter(
      (line, index) => lines.indexOf(line) === index,
    );
    return deduped.slice(0, 15);
  }

  private isFallbackResult(raw: unknown): boolean {
    if (!raw || typeof raw !== "object") return false;
    const payload = raw as Record<string, unknown>;
    return payload.fallback === true;
  }

  private buildKeyframePrompt(
    style: string,
    sceneText: string,
    sceneIndex: number,
    sceneTotal: number,
  ) {
    return [
      `风格：${this.buildSceneStyle(style, sceneText)}`,
      `分镜：第${sceneIndex}镜 / 共${sceneTotal}镜`,
      `分镜内容：${sceneText}`,
      "镜头要求：电影感、构图清晰、主体突出、细节真实、光影自然、1080x1920竖屏。",
      ...this.buildSceneVisualHints(sceneText),
      ...this.buildCharacterActionAndWardrobeHints(sceneText, sceneIndex),
      "- 背景必须根据当前分镜场景重建，禁止复用参考图中的背景、房间布局、景别和机位。",
      "- 该分镜的动作、服装、妆造、道具与景别必须服务当前场景，不要与其他分镜雷同。",
      "角色动作、肢体、服装与道具以分镜场景为准，避免照搬参考图中的姿态与穿搭。",
      "不要输出任何角色设定描述文本，角色一致性由参考图约束。",
    ].join("\n");
  }

  private withNoTextConstraint(prompt: string) {
    return [
      prompt,
      "画面约束：",
      "- 角色主体以参考图为准进行一致性生成，不改脸、不换人。",
      "- 角色主体必须与参考图保持同一身份：五官比例、脸型轮廓、发际线与发型特征保持稳定。",
      "- 参考图仅用于身份一致性，不要复用参考图中的动作、服装、妆造、背景、机位与构图。",
      "- 背景环境必须依据当前分镜独立生成，不得沿用参考图原背景。",
      "- 动作姿态、服装与道具必须根据当前分镜内容自动匹配，保证场景协调自然。",
      "- 不同分镜之间避免机械重复同一动作和同款穿搭，除非脚本明确要求。",
      "- 如身份一致性与场景动作/服装存在冲突，优先保证同一人物身份，再优化场景匹配。",
      "- 允许服装与妆造按分镜变化，但不得改变人物身份或变成另一张脸。",
      "- 禁止出现任何字幕、文字、数字、logo、水印、贴纸与可读字符。",
      "- 画面中不得包含与分镜文本相关的任何屏幕文字。",
    ].join("\n");
  }

  private withHardIdentityConstraint(prompt: string) {
    return [
      prompt,
      "高优先级一致性指令：",
      "- 人物身份必须与参考角色为同一人，严禁换脸、换人种、换年龄段。",
      "- 在保证同一人物前提下，动作、肢体、服装、背景按当前分镜场景变化。",
    ].join("\n");
  }

  private sanitizeClipPrompt(prompt?: string | null) {
    return (prompt ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n")
      .trim();
  }

  private ensureClipNoTextConstraint(prompt: string) {
    if (!prompt) return "";
    if (prompt.includes("画面约束：")) {
      return prompt;
    }
    return [
      prompt,
      "画面约束：",
      "- 视频画面保持同一角色身份一致，动作与服装按分镜场景自然变化。",
      "- 1080x1920 竖屏构图，镜头运动平滑，细节清晰。",
      "- 禁止出现字幕、文字、logo、水印、贴纸或任何可读字符。",
    ].join("\n");
  }

  private buildSceneVisualHints(sceneText: string) {
    const hints: string[] = ["场景定制指令："];

    if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
      hints.push("- 时间氛围：清晨自然光，暖金色调，空气感与呼吸感明显。");
    } else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
      hints.push("- 时间氛围：夜景或低照度光影，保留层次与高光细节。");
    }

    if (/(卧室|客厅|室内|房间|教室|办公室|厨房|书房)/.test(sceneText)) {
      hints.push("- 空间设定：室内构图，主体与环境比例自然，避免空洞背景。");
    } else if (/(街道|公园|海边|山|操场|天台|户外|公路)/.test(sceneText)) {
      hints.push("- 空间设定：户外景别，加入景深和环境层次，增强临场感。");
    }

    if (/(奔跑|跑|走|推门|开门|转身|抬头|回头|拥抱|挥手)/.test(sceneText)) {
      hints.push("- 动作表现：捕捉动作瞬间与身体重心，避免僵硬摆拍。");
    } else if (/(坐|写|阅读|思考|发呆|凝视|对话|倾听)/.test(sceneText)) {
      hints.push("- 动作表现：以细微表情和手部细节强化情绪表达。");
    }

    if (/(坚定|勇气|希望|治愈|温柔|放松|平静|自信)/.test(sceneText)) {
      hints.push("- 情绪调性：人物神态自然克制，避免夸张表演。");
    }

    if (hints.length === 1) {
      hints.push("- 根据分镜文本自动匹配最自然的动作、服装和镜头语言。");
    }

    return hints;
  }

  private buildCharacterActionAndWardrobeHints(
    sceneText: string,
    sceneIndex: number,
  ) {
    const hints: string[] = ["角色动作与着装指令："];

    if (/(跑|奔跑|快走|追赶|冲刺|运动|训练)/.test(sceneText)) {
      hints.push("- 动作：动态运动姿态，身体重心前移，肢体舒展。");
      hints.push("- 着装：运动或机能感穿搭，便于动作展开。");
    } else if (/(工作|会议|办公室|演讲|上课|学习|写作|阅读)/.test(sceneText)) {
      hints.push("- 动作：以手部与视线细节表达专注，动作克制自然。");
      hints.push("- 着装：简洁利落的通勤/学习场景穿搭。");
    } else if (/(夜|晚|雨|风|街头|通勤|地铁|公交)/.test(sceneText)) {
      hints.push("- 动作：步态与回眸等过渡动作自然，体现环境互动。");
      hints.push("- 着装：符合天气与时间的外套层次搭配。");
    } else if (/(居家|卧室|客厅|休息|放松|清晨|睡前)/.test(sceneText)) {
      hints.push("- 动作：呼吸、整理衣物、坐卧起身等生活化细节。");
      hints.push("- 着装：舒适自然的居家或轻休闲穿搭。");
    } else {
      const palette = sceneIndex % 3;
      if (palette === 0) {
        hints.push("- 动作：站姿与手势结合，强调情绪节奏变化。");
        hints.push("- 着装：简洁层次穿搭，避免与其他分镜同款同色。");
      } else if (palette === 1) {
        hints.push("- 动作：轻转身或抬头凝视，加入瞬间动态感。");
        hints.push("- 着装：根据场景温度和功能调整材质与廓形。");
      } else {
        hints.push("- 动作：微表情与上半身肢体配合，避免僵硬定格。");
        hints.push("- 着装：强调场景适配性，不重复前镜头搭配。");
      }
    }

    return hints;
  }

  private buildSceneStyle(style: string, sceneText: string) {
    const sanitizedStyle = this.removeLegacyStylePhrase(style);
    let sceneStyle = "电影感写实风格";

    if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
      sceneStyle = "清晨写实电影风，暖光通透，层次柔和";
    } else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
      sceneStyle = "夜景电影风，低照度高层次，冷暖对比明确";
    } else if (/(室内|卧室|客厅|书房|办公室|教室)/.test(sceneText)) {
      sceneStyle = "室内叙事写实风，空间关系清晰，人物与环境平衡";
    } else if (/(户外|街道|公园|海边|山|公路|操场)/.test(sceneText)) {
      sceneStyle = "户外电影纪实风，景深自然，环境氛围突出";
    }

    return sanitizedStyle
      ? `${sceneStyle}；融合系列调性：${sanitizedStyle}`
      : sceneStyle;
  }

  private removeLegacyStylePhrase(style: string) {
    if (!style) return "";
    return style
      .replaceAll(JobTaskProcessor.LEGACY_STYLE_PHRASE, "")
      .replace(
        /温暖低饱和色调\s*[，,、;；]?\s*快剪日常碎片\+?慢镜头感悟时刻\s*[，,、;；]?\s*bgm轻柔转励志\s*[，,、;；]?\s*节奏张弛有度/g,
        "",
      )
      .replace(/\s{2,}/g, " ")
      .replace(/^[，,、;；\s]+|[，,、;；\s]+$/g, "")
      .trim();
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

    if (!["http:", "https:"].includes(url.protocol)) return false;
    const hostname = url.hostname.toLowerCase();
    if (!hostname) return false;
    if (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1"
    )
      return false;
    if (hostname.endsWith(".local")) return false;
    if (/^10\./.test(hostname)) return false;
    if (/^192\.168\./.test(hostname)) return false;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return false;
    return true;
  }

  private describeReferenceForPrompt(referenceUrl: string) {
    if (referenceUrl.startsWith("data:")) {
      return "内联参考图（非公开URL）";
    }
    return referenceUrl;
  }

  private buildFallbackImageUrl(sceneId: string) {
    const seed = encodeURIComponent(`scene-${sceneId}`);
    return `https://picsum.photos/seed/${seed}/1080/1920`;
  }

  private async createFallbackClipFromImageUrl(
    imageUrl: string,
    durationSec = 4,
  ) {
    const workDir = await fs.mkdtemp(
      join(tmpdir(), "video-job-fallback-clip-"),
    );
    const imagePath = join(workDir, "frame.png");
    const outputPath = join(workDir, "clip.mp4");

    try {
      const image = await axios.get<ArrayBuffer>(imageUrl, {
        responseType: "arraybuffer",
        timeout: 15000,
      });
      await fs.writeFile(imagePath, Buffer.from(image.data));

      await this.exec(this.ffmpegBin, [
        "-y",
        "-loop",
        "1",
        "-i",
        imagePath,
        "-t",
        String(durationSec > 0 ? durationSec : 4),
        "-r",
        "25",
        "-vf",
        "scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,format=yuv420p",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        outputPath,
      ]);

      return await this.mediaService.uploadFileFromPath(
        outputPath,
        MediaType.VIDEO,
        "video/mp4",
        "clips",
        "fallback",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new InternalServerErrorException(
        `Fallback clip synthesis failed: ${message}. Please ensure ffmpeg is installed and available in PATH.`,
      );
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
  }

  private async handleFailure(task: JobTask, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(`Task ${task.id} failed: ${message}`);
    const nonRetryable =
      message.includes("Missing env:") ||
      message.includes("requires textInputs or referenceMediaIds") ||
      message.includes("must be generated first") ||
      message.includes("No keyframes available for clip generation") ||
      message.includes("No generated scene clips found") ||
      message.includes("未找到可用角色参考图");
    if (nonRetryable) {
      await this.prisma.jobTask.update({
        where: { id: task.id },
        data: {
          status: JobStatus.FAILED,
          retryCount: task.retryCount + 1,
          errorMessage: message,
          providerError: { message },
          finishedAt: new Date(),
        },
      });
      return;
    }

    const nextRetry = task.retryCount + 1;
    if (nextRetry <= task.maxRetries) {
      const delayMs = 2 ** task.retryCount * 1000;
      await this.prisma.jobTask.update({
        where: { id: task.id },
        data: {
          status: JobStatus.PENDING,
          retryCount: nextRetry,
          errorMessage: message,
          providerError: { message },
          nextRunAt: new Date(Date.now() + delayMs),
        },
      });
      await this.queue.add(
        JobName.RunTask,
        { taskId: task.id },
        { delay: delayMs, removeOnComplete: true },
      );
      return;
    }

    await this.prisma.jobTask.update({
      where: { id: task.id },
      data: {
        status: JobStatus.FAILED,
        retryCount: nextRetry,
        errorMessage: message,
        providerError: { message },
        finishedAt: new Date(),
      },
    });
  }

  private async composeWithFfmpeg(
    clipUrls: string[],
    narrationUrl?: string,
  ): Promise<{ outputPath: string; workDir: string }> {
    const workDir = await fs.mkdtemp(join(tmpdir(), "video-job-compose-"));
    const clipPaths: string[] = [];

    for (let i = 0; i < clipUrls.length; i += 1) {
      const filePath = join(workDir, `clip-${i}.mp4`);
      const response = await axios.get<ArrayBuffer>(clipUrls[i], {
        responseType: "arraybuffer",
        timeout: 20000,
      });
      await fs.writeFile(filePath, Buffer.from(response.data));
      clipPaths.push(filePath);
    }

    const listPath = join(workDir, "list.txt");
    await fs.writeFile(
      listPath,
      clipPaths
        .map((path) => `file '${path.replace(/'/g, "'\\''")}'`)
        .join("\n"),
      "utf8",
    );

    const mergedPath = join(workDir, "merged.mp4");
    await this.exec(this.ffmpegBin, [
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listPath,
      "-c",
      "copy",
      mergedPath,
    ]);

    if (!narrationUrl) {
      return { outputPath: mergedPath, workDir };
    }

    const narrationPath = join(workDir, "narration.mp3");
    const narration = await axios.get<ArrayBuffer>(narrationUrl, {
      responseType: "arraybuffer",
      timeout: 20000,
    });
    await fs.writeFile(narrationPath, Buffer.from(narration.data));

    const finalPath = join(workDir, "final.mp4");
    await this.exec(this.ffmpegBin, [
      "-y",
      "-i",
      mergedPath,
      "-i",
      narrationPath,
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-shortest",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      finalPath,
    ]);
    return { outputPath: finalPath, workDir };
  }

  private exec(bin: string, args: string[]) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
      let stderr = "";
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      child.on("error", (error) => {
        reject(normalizeFfmpegSpawnError(error, bin));
      });
      child.on("close", (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`ffmpeg failed (${code}): ${stderr}`));
        }
      });
    });
  }
}
