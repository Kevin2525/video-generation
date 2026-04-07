import { Processor, WorkerHost, InjectQueue } from '@nestjs/bullmq';
import { InternalServerErrorException, Logger } from '@nestjs/common';
import { EpisodeStatus, JobStatus, JobTask, JobType, MediaType, Prisma } from '@prisma/client';
import { Queue, Job } from 'bullmq';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { JobName, QueueName } from '../../common/enums/jobs.enum';
import { MediaService } from '../../media/media.service';
import { ModelGatewayService } from '../../model-gateway/model-gateway.service';
import { PrismaService } from '../../prisma/prisma.service';

@Processor(QueueName.JobTasks)
export class JobTaskProcessor extends WorkerHost {
  private readonly logger = new Logger(JobTaskProcessor.name);
  private static readonly SCENE_GENERATE_RETRY_TIMES = 3;

  constructor(
    private readonly prisma: PrismaService,
    private readonly modelGatewayService: ModelGatewayService,
    private readonly mediaService: MediaService,
    private readonly configService: ConfigService,
    @InjectQueue(QueueName.JobTasks) private readonly queue: Queue,
  ) {
    super();
  }

  async process(job: Job<{ taskId: string }>) {
    if (job.name !== JobName.RunTask) return;
    const task = await this.prisma.jobTask.findUnique({ where: { id: job.data.taskId } });
    if (!task) return;
    if (
      task.status === JobStatus.SUCCEEDED ||
      task.status === JobStatus.FAILED ||
      task.status === JobStatus.CANCELED
    ) {
      this.logger.warn(`Skip terminal task ${task.id} with status ${task.status}`);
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
        throw new InternalServerErrorException(`Unsupported job type: ${task.type}`);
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
      include: { series: true, scripts: { orderBy: { version: 'desc' }, take: 1 } },
    });
    if (!episode) throw new InternalServerErrorException('Episode not found');

    const transcripts: string[] = [];
    for (const mediaId of payload.referenceMediaIds ?? []) {
      const media = await this.mediaService.getPresignedReadUrl(mediaId);
      const asr = await this.modelGatewayService.asr({ mediaUrl: media.url });
      transcripts.push(asr.text);
    }

    const sourceText = [...(payload.textInputs ?? []), ...transcripts].join('\n').trim();
    if (!sourceText) {
      throw new InternalServerErrorException('Script generation requires textInputs or referenceMediaIds');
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
        asrText: transcripts.join('\n'),
        rewrittenText,
        version: latestVersion + 1,
      },
    });

    return { scriptId: script.id, version: script.version };
  }

  private async generateKeyframes(task: JobTask) {
    const payload = task.payload as {
      episodeId: string;
      provider?: string;
    };
    const episode = await this.prisma.episode.findUnique({
      where: { id: payload.episodeId },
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
        scripts: { orderBy: { version: 'desc' }, take: 1 },
      },
    });
    if (!episode) throw new InternalServerErrorException('Episode not found');
    const script = episode.scripts[0];
    if (!script) throw new InternalServerErrorException('Script must be generated first');

    const scriptText = script.confirmedText ?? script.rewrittenText;
    if (!scriptText) throw new InternalServerErrorException('Script text is empty');

    const sceneTexts = this.splitScenes(scriptText);
    const characterContext = await this.buildSeriesCharacterContext(
      episode.series.characterProfile,
      episode.series.characters,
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

    for (const scene of scenes) {
      const basePrompt = `风格:${episode.series.style}\n${characterContext.consistencyText}\n分镜:${scene.scriptText}`;
      const prompt = this.withNoTextConstraint(basePrompt);
      let imageUrl = '';
      let provider = payload.provider ?? 'doubao';
      let success = false;

      for (let attempt = 1; attempt <= JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES; attempt += 1) {
        try {
          const generated = await this.modelGatewayService.generateImage({
            prompt,
            referenceImageUrl: characterContext.primaryReferenceImageUrl,
            provider: 'doubao',
            strictProvider: true,
          });
          imageUrl = generated.imageUrl;
          provider = generated.provider ?? provider;
          success = true;
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Keyframe generation failed for scene ${scene.id}, attempt ${attempt}/${JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES}: ${message}`,
          );
        }
      }

      if (!success) {
        imageUrl = this.buildFallbackImageUrl(scene.id);
        provider = 'fallback';
        this.logger.warn(`Scene ${scene.id} keyframe generation exhausted retries, fallback image is used`);
      }

      const mediaAsset = await this.mediaService.createExternalMedia(imageUrl, MediaType.IMAGE, 'image/png', provider);
      const latest = await this.prisma.sceneKeyframe.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: 'desc' },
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

  private async generateClips(task: JobTask) {
    const payload = task.payload as {
      episodeId: string;
      provider?: 'doubao' | 'seeddance';
    };
    const episode = await this.prisma.episode.findUnique({
      where: { id: payload.episodeId },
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
        scenes: { orderBy: { sceneIndex: 'asc' } },
      },
    });
    if (!episode) throw new InternalServerErrorException('Episode not found');
    const characterContext = await this.buildSeriesCharacterContext(
      episode.series.characterProfile,
      episode.series.characters,
    );
    if (episode.scenes.length === 0) {
      throw new InternalServerErrorException('No storyboard scenes available for clip generation');
    }
    let generatedClipCount = 0;

    for (const scene of episode.scenes) {
      const latestKeyframe = await this.prisma.sceneKeyframe.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: 'desc' },
        include: { media: true },
      });

      const keyframeUrl = latestKeyframe
        ? latestKeyframe.media.bucket === 'external'
          ? latestKeyframe.media.objectKey
          : (await this.mediaService.getPresignedReadUrl(latestKeyframe.media.id)).url
        : this.buildFallbackImageUrl(scene.id);
      const basePrompt = `风格:${episode.series.style}\n${characterContext.consistencyText}\n分镜:${scene.scriptText}`;
      const prompt = this.withNoTextConstraint(basePrompt);
      const provider = payload.provider ?? 'doubao';

      let generatedVideoUrl = '';
      let generatedRaw: unknown = null;
      let success = false;
      for (let attempt = 1; attempt <= JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES; attempt += 1) {
        try {
          const generated = await this.modelGatewayService.generateVideo({
            provider,
            prompt,
            imageUrl: keyframeUrl,
            durationSec: scene.durationSec,
          });
          if (this.isFallbackResult(generated.raw)) {
            throw new Error('Provider returned fallback clip');
          }
          generatedVideoUrl = generated.videoUrl;
          generatedRaw = generated.raw;
          success = true;
          break;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(
            `Clip generation failed for scene ${scene.id}, attempt ${attempt}/${JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES}: ${message}`,
          );
        }
      }

      const mediaAsset =
        success && !this.isFallbackResult(generatedRaw)
          ? await this.mediaService.createExternalMedia(generatedVideoUrl, MediaType.VIDEO, 'video/mp4', provider)
          : await this.createFallbackClipFromImageUrl(keyframeUrl, scene.durationSec);

      if (!success) {
        this.logger.warn(`Scene ${scene.id} clip generation exhausted retries, fallback clip is used`);
      }
      const latestClip = await this.prisma.sceneClip.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: 'desc' },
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
      narrationMode?: 'tts' | 'upload';
      narrationAssetId?: string;
      voice?: string;
    };

    const composition = await this.prisma.composition.findUnique({
      where: { id: payload.compositionId },
      include: { episode: true, narration: true },
    });
    if (!composition) throw new InternalServerErrorException('Composition not found');

    const scenes = await this.prisma.storyboardScene.findMany({
      where: { episodeId: payload.episodeId },
      orderBy: { sceneIndex: 'asc' },
    });

    const clipUrls: string[] = [];
    for (const scene of scenes) {
      let clip = await this.prisma.sceneClip.findFirst({
        where: { sceneId: scene.id },
        orderBy: { version: 'desc' },
        include: { media: true },
      });

      if (!clip) {
        const latestKeyframe = await this.prisma.sceneKeyframe.findFirst({
          where: { sceneId: scene.id },
          orderBy: { version: 'desc' },
          include: { media: true },
        });
        if (latestKeyframe) {
          const keyframeUrl =
            latestKeyframe.media.bucket === 'external'
              ? latestKeyframe.media.objectKey
              : (await this.mediaService.getPresignedReadUrl(latestKeyframe.media.id)).url;
          const fallbackAsset = await this.createFallbackClipFromImageUrl(keyframeUrl, scene.durationSec);
          const latestClip = await this.prisma.sceneClip.findFirst({
            where: { sceneId: scene.id },
            orderBy: { version: 'desc' },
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
          this.logger.warn(`Scene ${scene.id} had no clip, created fallback clip from keyframe`);
        }
      }

      if (!clip) continue;
      if (clip.media.bucket === 'external') {
        clipUrls.push(clip.media.objectKey);
      } else {
        const signed = await this.mediaService.getPresignedReadUrl(clip.media.id);
        clipUrls.push(signed.url);
      }
    }
    if (clipUrls.length === 0) {
      throw new InternalServerErrorException('No generated scene clips found; generate keyframes first');
    }

    let narrationUrl: string | undefined;
    let narrationAssetId = payload.narrationAssetId;
    if ((payload.narrationMode ?? 'tts') === 'tts') {
      const script = await this.prisma.episodeScript.findFirst({
        where: { episodeId: payload.episodeId },
        orderBy: { version: 'desc' },
      });
      const text = script?.confirmedText ?? script?.rewrittenText;
      if (text) {
        try {
          const tts = await this.modelGatewayService.tts({ text, voice: payload.voice });
          const narrationAsset = await this.mediaService.createExternalMedia(
            tts.audioUrl,
            MediaType.AUDIO,
            'audio/mpeg',
            'doubao',
          );
          narrationUrl = tts.audioUrl;
          narrationAssetId = narrationAsset.id;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`TTS unavailable, compose will continue without narration: ${message}`);
        }
      }
    } else if (payload.narrationAssetId) {
      const signed = await this.mediaService.getPresignedReadUrl(payload.narrationAssetId);
      narrationUrl = signed.url;
    }

    const { outputPath, workDir } = await this.composeWithFfmpeg(clipUrls, narrationUrl);
    try {
      const outputAsset = await this.mediaService.uploadFileFromPath(
        outputPath,
        MediaType.VIDEO,
        'video/mp4',
        'compose',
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
      referenceImageUrl: string | null;
      imageAsset: { id: string; bucket: string; objectKey: string } | null;
    }>,
  ) {
    const detailLines: string[] = [
      '角色一致性约束：',
      '- 在同一系列所有视频中，角色主体必须一致：脸型、五官、发型轮廓、年龄感和体态稳定。',
      '- 服装、妆造、配饰允许按分镜场景变化，但必须保持为同一角色，不得身份漂移。',
      '- 除非分镜文案明确要求，不新增主角色，不替换既有角色。',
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

  private splitScenes(text: string): string[] {
    const lines = text
      .split(/\n+/)
      .flatMap((line) => line.split(/[。！？!?]/))
      .map((line) => line.trim())
      .filter(Boolean);
    const deduped = lines.filter((line, index) => lines.indexOf(line) === index);
    return deduped.slice(0, 15);
  }

  private isFallbackResult(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false;
    const payload = raw as Record<string, unknown>;
    return payload.fallback === true;
  }

  private withNoTextConstraint(prompt: string) {
    return [
      prompt,
      '画面约束：',
      '- 禁止出现任何字幕、文字、数字、logo、水印、贴纸与可读字符。',
      '- 画面中不得包含与分镜文本相关的任何屏幕文字。',
    ].join('\n');
  }

  private buildFallbackImageUrl(sceneId: string) {
    const seed = encodeURIComponent(`scene-${sceneId}`);
    return `https://picsum.photos/seed/${seed}/1080/1920`;
  }

  private async createFallbackClipFromImageUrl(imageUrl: string, durationSec = 4) {
    const ffmpegBin = this.configService.get<string>('FFMPEG_BIN', 'ffmpeg');
    const workDir = await fs.mkdtemp(join(tmpdir(), 'video-job-fallback-clip-'));
    const imagePath = join(workDir, 'frame.png');
    const outputPath = join(workDir, 'clip.mp4');

    try {
      const image = await axios.get<ArrayBuffer>(imageUrl, {
        responseType: 'arraybuffer',
        timeout: 15000,
      });
      await fs.writeFile(imagePath, Buffer.from(image.data));

      await this.exec(ffmpegBin, [
        '-y',
        '-loop',
        '1',
        '-i',
        imagePath,
        '-t',
        String(durationSec > 0 ? durationSec : 4),
        '-r',
        '25',
        '-vf',
        'scale=1080:1920:force_original_aspect_ratio=cover,format=yuv420p',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        outputPath,
      ]);

      return await this.mediaService.uploadFileFromPath(
        outputPath,
        MediaType.VIDEO,
        'video/mp4',
        'clips',
        'fallback',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Fallback clip synthesis failed (${message}), using external placeholder clip`,
      );
      const seed = Math.random().toString(36).slice(2, 10);
      const placeholderUrl = `https://samplelib.com/lib/preview/mp4/sample-5s.mp4?seed=${seed}`;
      return this.mediaService.createExternalMedia(
        placeholderUrl,
        MediaType.VIDEO,
        'video/mp4',
        'fallback',
      );
    } finally {
      await fs.rm(workDir, { recursive: true, force: true });
    }
  }

  private async handleFailure(task: JobTask, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.error(`Task ${task.id} failed: ${message}`);
    const nonRetryable =
      message.includes('Missing env:') ||
      message.includes('requires textInputs or referenceMediaIds') ||
      message.includes('must be generated first') ||
      message.includes('No keyframes available for clip generation') ||
      message.includes('No generated scene clips found');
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
      await this.queue.add(JobName.RunTask, { taskId: task.id }, { delay: delayMs, removeOnComplete: true });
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
    const ffmpegBin = this.configService.get<string>('FFMPEG_BIN', 'ffmpeg');
    const workDir = await fs.mkdtemp(join(tmpdir(), 'video-job-compose-'));
    const clipPaths: string[] = [];

    for (let i = 0; i < clipUrls.length; i += 1) {
      const filePath = join(workDir, `clip-${i}.mp4`);
      const response = await axios.get<ArrayBuffer>(clipUrls[i], { responseType: 'arraybuffer', timeout: 20000 });
      await fs.writeFile(filePath, Buffer.from(response.data));
      clipPaths.push(filePath);
    }

    const listPath = join(workDir, 'list.txt');
    await fs.writeFile(
      listPath,
      clipPaths.map((path) => `file '${path.replace(/'/g, "'\\''")}'`).join('\n'),
      'utf8',
    );

    const mergedPath = join(workDir, 'merged.mp4');
    await this.exec(ffmpegBin, ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', mergedPath]);

    if (!narrationUrl) {
      return { outputPath: mergedPath, workDir };
    }

    const narrationPath = join(workDir, 'narration.mp3');
    const narration = await axios.get<ArrayBuffer>(narrationUrl, { responseType: 'arraybuffer', timeout: 20000 });
    await fs.writeFile(narrationPath, Buffer.from(narration.data));

    const finalPath = join(workDir, 'final.mp4');
    await this.exec(ffmpegBin, [
      '-y',
      '-i',
      mergedPath,
      '-i',
      narrationPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-shortest',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      finalPath,
    ]);
    return { outputPath: finalPath, workDir };
  }

  private exec(bin: string, args: string[]) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`ffmpeg failed (${code}): ${stderr}`));
        }
      });
    });
  }
}
