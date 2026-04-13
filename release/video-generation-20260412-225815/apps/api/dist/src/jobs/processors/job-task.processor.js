"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var JobTaskProcessor_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.JobTaskProcessor = void 0;
const bullmq_1 = require("@nestjs/bullmq");
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const bullmq_2 = require("bullmq");
const child_process_1 = require("child_process");
const fs_1 = require("fs");
const os_1 = require("os");
const path_1 = require("path");
const config_1 = require("@nestjs/config");
const axios_1 = __importDefault(require("axios"));
const jobs_enum_1 = require("../../common/enums/jobs.enum");
const ffmpeg_bin_1 = require("../../common/ffmpeg/ffmpeg-bin");
const media_service_1 = require("../../media/media.service");
const model_gateway_service_1 = require("../../model-gateway/model-gateway.service");
const prisma_service_1 = require("../../prisma/prisma.service");
class TaskCanceledError extends Error {
    constructor(taskId) {
        super(`Job task canceled: ${taskId}`);
        this.name = "TaskCanceledError";
    }
}
const HOT_SHORT_VIDEO_TEMPLATES = {
    motivation: {
        id: "motivation",
        label: "励志成长热门模板",
        transitionType: "fade",
        transitionDurationSec: 0.36,
        subtitleStyle: "headline",
        bgmPreset: "uplift",
        bgmVolume: 0.4,
    },
    knowledge: {
        id: "knowledge",
        label: "知识表达热门模板",
        transitionType: "smoothleft",
        transitionDurationSec: 0.28,
        subtitleStyle: "minimal",
        bgmPreset: "focus",
        bgmVolume: 0.34,
    },
    daily_vlog: {
        id: "daily_vlog",
        label: "日常Vlog热门模板",
        transitionType: "circleopen",
        transitionDurationSec: 0.26,
        subtitleStyle: "cinematic",
        bgmPreset: "calm",
        bgmVolume: 0.36,
    },
    cinematic: {
        id: "cinematic",
        label: "电影感叙事热门模板",
        transitionType: "fade",
        transitionDurationSec: 0.45,
        subtitleStyle: "cinematic",
        bgmPreset: "calm",
        bgmVolume: 0.3,
    },
};
let JobTaskProcessor = JobTaskProcessor_1 = class JobTaskProcessor extends bullmq_1.WorkerHost {
    constructor(prisma, modelGatewayService, mediaService, configService, queue) {
        super();
        this.prisma = prisma;
        this.modelGatewayService = modelGatewayService;
        this.mediaService = mediaService;
        this.configService = configService;
        this.queue = queue;
        this.logger = new common_1.Logger(JobTaskProcessor_1.name);
        const candidates = (0, ffmpeg_bin_1.resolveFfmpegBinCandidates)(configService);
        this.ffmpegBin = candidates[0] ?? "ffmpeg";
        this.ffmpegFallbackBins = candidates.slice(1);
    }
    async process(job) {
        if (job.name !== jobs_enum_1.JobName.RunTask)
            return;
        const task = await this.prisma.jobTask.findUnique({
            where: { id: job.data.taskId },
        });
        if (!task)
            return;
        if (task.status === client_1.JobStatus.SUCCEEDED ||
            task.status === client_1.JobStatus.FAILED ||
            task.status === client_1.JobStatus.CANCELED) {
            this.logger.warn(`Skip terminal task ${task.id} with status ${task.status}`);
            return;
        }
        await this.prisma.jobTask.update({
            where: { id: task.id },
            data: {
                status: client_1.JobStatus.RUNNING,
                startedAt: new Date(),
            },
        });
        try {
            const result = await this.runTask(task);
            await this.prisma.jobTask.update({
                where: { id: task.id },
                data: {
                    status: client_1.JobStatus.SUCCEEDED,
                    result: result,
                    finishedAt: new Date(),
                    errorMessage: null,
                    providerError: client_1.Prisma.JsonNull,
                },
            });
        }
        catch (error) {
            if (error instanceof TaskCanceledError) {
                await this.prisma.jobTask.update({
                    where: { id: task.id },
                    data: {
                        status: client_1.JobStatus.CANCELED,
                        finishedAt: new Date(),
                    },
                });
                this.logger.warn(`Task ${task.id} canceled during execution`);
                return;
            }
            await this.handleFailure(task, error);
        }
    }
    async runTask(task) {
        switch (task.type) {
            case client_1.JobType.SCRIPT_GENERATION:
                return this.generateScript(task);
            case client_1.JobType.KEYFRAME_GENERATION:
                return this.generateKeyframes(task);
            case client_1.JobType.CLIP_GENERATION:
                return this.generateClips(task);
            case client_1.JobType.COMPOSITION:
                return this.compose(task);
            default:
                throw new common_1.InternalServerErrorException(`Unsupported job type: ${task.type}`);
        }
    }
    async generateScript(task) {
        const payload = task.payload;
        const episode = await this.prisma.episode.findUnique({
            where: { id: payload.episodeId },
            include: {
                series: true,
                scripts: { orderBy: { version: "desc" }, take: 1 },
            },
        });
        if (!episode)
            throw new common_1.InternalServerErrorException("Episode not found");
        const transcripts = [];
        for (const mediaId of payload.referenceMediaIds ?? []) {
            const media = await this.mediaService.getPresignedReadUrl(mediaId);
            const asr = await this.modelGatewayService.asr({ mediaUrl: media.url });
            transcripts.push(asr.text);
        }
        const sourceText = [...(payload.textInputs ?? []), ...transcripts]
            .join("\n")
            .trim();
        if (!sourceText) {
            throw new common_1.InternalServerErrorException("Script generation requires textInputs or referenceMediaIds");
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
    async generateKeyframes(task) {
        await this.throwIfTaskCanceled(task.id);
        const payload = task.payload;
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
        if (!episode)
            throw new common_1.InternalServerErrorException("Episode not found");
        const script = episode.scripts[0];
        if (!script)
            throw new common_1.InternalServerErrorException("Script must be generated first");
        const scriptText = script.confirmedText ?? script.rewrittenText;
        if (!scriptText)
            throw new common_1.InternalServerErrorException("Script text is empty");
        const sceneTexts = this.splitScenes(scriptText);
        const requestedCharacters = this.pickRequestedCharacters(episode.series.characters, payload.selectedCharacterIds);
        const characterContext = await this.buildSeriesCharacterContext(episode.series.characterProfile, requestedCharacters);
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
        let lastSuccessfulGeneratedUrl;
        for (const scene of scenes) {
            await this.throwIfTaskCanceled(task.id);
            const confirmedPrompt = scene.keyframePromptConfirmed
                ? scene.keyframePrompt?.trim()
                : "";
            const basePrompt = confirmedPrompt ||
                this.buildKeyframePrompt(episode.series.style, scene.scriptText, scene.sceneIndex, sceneTexts.length);
            const prompt = this.withNoTextConstraint(basePrompt);
            let imageUrl = "";
            let provider = payload.provider ?? "doubao";
            let success = false;
            for (let attempt = 1; attempt <= JobTaskProcessor_1.SCENE_GENERATE_RETRY_TIMES; attempt += 1) {
                const referenceImageUrlForAttempt = attempt < JobTaskProcessor_1.SCENE_GENERATE_RETRY_TIMES
                    ? primaryReferenceImageUrl
                    : (lastSuccessfulGeneratedUrl ?? primaryReferenceImageUrl);
                const attemptPrompt = attempt === JobTaskProcessor_1.SCENE_GENERATE_RETRY_TIMES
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
                    const reachableGeneratedUrl = this.pickModelReachableUrl(generated.imageUrl);
                    if (reachableGeneratedUrl) {
                        lastSuccessfulGeneratedUrl = reachableGeneratedUrl;
                    }
                    success = true;
                    break;
                }
                catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    this.logger.warn(`Keyframe generation failed for scene ${scene.id}, attempt ${attempt}/${JobTaskProcessor_1.SCENE_GENERATE_RETRY_TIMES}: ${message}`);
                }
            }
            if (!success) {
                if (lastSuccessfulGeneratedUrl) {
                    imageUrl = lastSuccessfulGeneratedUrl;
                    provider = "fallback-continuity";
                    this.logger.warn(`Scene ${scene.id} keyframe generation exhausted retries, fallback to last successful keyframe`);
                }
                else {
                    imageUrl = this.buildFallbackImageUrl(scene.id);
                    provider = "fallback";
                    this.logger.warn(`Scene ${scene.id} keyframe generation exhausted retries, random fallback image is used`);
                }
            }
            const mediaAsset = await this.mediaService.createExternalMedia(imageUrl, client_1.MediaType.IMAGE, "image/png", provider);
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
            data: { status: client_1.EpisodeStatus.FRAMED },
        });
        return { sceneCount: sceneTexts.length };
    }
    async throwIfTaskCanceled(taskId) {
        const task = await this.prisma.jobTask.findUnique({
            where: { id: taskId },
            select: { status: true },
        });
        if (task?.status === client_1.JobStatus.CANCELED) {
            throw new TaskCanceledError(taskId);
        }
    }
    async generateClips(task) {
        const payload = task.payload;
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
        if (!episode)
            throw new common_1.InternalServerErrorException("Episode not found");
        const characterContext = await this.buildSeriesCharacterContext(episode.series.characterProfile, episode.series.characters);
        if (episode.scenes.length === 0) {
            throw new common_1.InternalServerErrorException("No storyboard scenes available for clip generation");
        }
        let generatedClipCount = 0;
        for (const scene of episode.scenes) {
            const latestKeyframe = await this.prisma.sceneKeyframe.findFirst({
                where: { sceneId: scene.id },
                orderBy: { version: "desc" },
                include: { media: true },
            });
            let keyframeUrl = latestKeyframe
                ? this.pickModelReachableUrl(latestKeyframe.media.bucket === "external"
                    ? latestKeyframe.media.objectKey
                    : this.mediaService.getPublicObjectUrl(latestKeyframe.media.bucket, latestKeyframe.media.objectKey))
                : null;
            if (!keyframeUrl && latestKeyframe?.media?.id) {
                keyframeUrl = await this.mediaService.getInlineDataUrl(latestKeyframe.media.id);
            }
            if (!keyframeUrl) {
                keyframeUrl = this.buildFallbackImageUrl(scene.id);
            }
            const keyframePrompt = latestKeyframe?.prompt ?? undefined;
            const basePrompt = (scene.clipPromptConfirmed ? this.sanitizeClipPrompt(scene.clipPrompt) : "") ||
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
            const prompt = this.ensureClipNoTextConstraint(this.sanitizeClipPrompt(basePrompt));
            const provider = payload.provider ?? "doubao";
            const providerCandidates = provider === "doubao"
                ? ["doubao", "seeddance"]
                : ["seeddance", "doubao"];
            let generatedVideoUrl = "";
            let usedProvider = provider;
            let success = false;
            for (let attempt = 1; attempt <= JobTaskProcessor_1.SCENE_GENERATE_RETRY_TIMES; attempt += 1) {
                try {
                    const currentProvider = providerCandidates[(attempt - 1) % providerCandidates.length];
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
                }
                catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    this.logger.warn(`Clip generation failed for scene ${scene.id}, attempt ${attempt}/${JobTaskProcessor_1.SCENE_GENERATE_RETRY_TIMES}: ${message}`);
                }
            }
            const mediaAsset = success
                ? await this.mediaService.createExternalMedia(generatedVideoUrl, client_1.MediaType.VIDEO, "video/mp4", usedProvider)
                : await this.createFallbackClipFromImageUrl(keyframeUrl, scene.durationSec);
            if (!success) {
                this.logger.warn(`Scene ${scene.id} clip generation exhausted retries, fallback clip is used`);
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
            data: { status: client_1.EpisodeStatus.CLIPPED },
        });
        return { clipCount: generatedClipCount, sceneCount: episode.scenes.length };
    }
    async compose(task) {
        const payload = task.payload;
        const composition = await this.prisma.composition.findUnique({
            where: { id: payload.compositionId },
            include: { episode: true, narration: true },
        });
        if (!composition)
            throw new common_1.InternalServerErrorException("Composition not found");
        const scenes = await this.prisma.storyboardScene.findMany({
            where: { episodeId: payload.episodeId },
            orderBy: { sceneIndex: "asc" },
        });
        const previewOnly = payload.previewOnly === true;
        const previewDurationSec = this.clampNumber(payload.previewDurationSec ?? 4, 3, 5);
        const effectiveScenes = previewOnly
            ? scenes.slice(0, Math.min(2, scenes.length))
            : scenes;
        const sceneInputs = [];
        for (const scene of effectiveScenes) {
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
                    const keyframeUrl = latestKeyframe.media.bucket === "external"
                        ? latestKeyframe.media.objectKey
                        : (await this.mediaService.getPresignedReadUrl(latestKeyframe.media.id)).url;
                    const fallbackAsset = await this.createFallbackClipFromImageUrl(keyframeUrl, scene.durationSec);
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
                    this.logger.warn(`Scene ${scene.id} had no clip, created fallback clip from keyframe`);
                }
            }
            if (!clip)
                continue;
            let clipUrl;
            if (clip.media.bucket === "external") {
                clipUrl = clip.media.objectKey;
            }
            else {
                const signed = await this.mediaService.getPresignedReadUrl(clip.media.id);
                clipUrl = signed.url;
            }
            sceneInputs.push({
                clipUrl,
                durationSec: previewOnly
                    ? previewDurationSec / Math.max(1, effectiveScenes.length)
                    : scene.durationSec,
                subtitleText: scene.scriptText,
            });
        }
        if (sceneInputs.length === 0) {
            throw new common_1.InternalServerErrorException("No generated scene clips found; generate keyframes first");
        }
        const composeConfig = this.buildComposeRenderConfig(composition.transitionConfig, composition.subtitleConfig);
        if (!previewOnly) {
            composeConfig.bgmEnabled = true;
            composeConfig.bgmVolume = Math.max(0.24, composeConfig.bgmVolume);
            composeConfig.subtitleEnabled = true;
            composeConfig.subtitleBottomOffset = this.clampNumber(composeConfig.subtitleBottomOffset, 42, 88);
        }
        let narrationUrl;
        let narrationAssetId = payload.narrationAssetId;
        const narrationMode = payload.narrationMode ?? "tts";
        const ttsCapability = await this.modelGatewayService.ttsCapabilities();
        const ttsAvailable = ttsCapability.available;
        const requireNarration = !previewOnly;
        const script = await this.prisma.episodeScript.findFirst({
            where: { episodeId: payload.episodeId },
            orderBy: { version: "desc" },
        });
        const narrationText = this.resolveComposeNarrationText(script?.confirmedText ?? script?.rewrittenText, effectiveScenes.map((scene) => scene.scriptText));
        let narrationFailureReason = "";
        if (narrationMode === "upload" && !payload.narrationAssetId) {
            throw new common_1.BadRequestException("当前为上传旁白模式，请先上传旁白音频后再生成成片");
        }
        if (narrationMode === "upload" && payload.narrationAssetId) {
            try {
                const signed = await this.mediaService.getPresignedReadUrl(payload.narrationAssetId);
                narrationUrl = signed.url;
            }
            catch (error) {
                narrationFailureReason =
                    error instanceof Error ? error.message : String(error);
            }
        }
        if (narrationMode === "tts" && !ttsAvailable) {
            throw new common_1.BadRequestException("当前环境未配置 TTS Provider，请切换为“上传音频”并上传旁白后再重试");
        }
        if (narrationMode === "tts" && !narrationUrl && narrationText) {
            try {
                const tts = await this.modelGatewayService.tts({
                    text: narrationText,
                    voice: payload.voice,
                });
                let narrationAsset;
                if (tts.audioBuffer) {
                    const uploaded = await this.mediaService.uploadFromBuffer({
                        originalname: tts.filename ?? "narration.mp3",
                        mimetype: tts.mimeType ?? "audio/mpeg",
                        buffer: tts.audioBuffer,
                        size: tts.audioBuffer.length,
                    }, { mediaType: client_1.MediaType.AUDIO, folder: "tts" }, tts.provider);
                    narrationAsset = uploaded;
                    narrationUrl = uploaded.previewUrl;
                }
                else if (tts.audioUrl) {
                    narrationAsset = await this.mediaService.createExternalMedia(tts.audioUrl, client_1.MediaType.AUDIO, tts.mimeType ?? "audio/mpeg", tts.provider);
                    narrationUrl = tts.audioUrl;
                }
                else {
                    throw new Error("TTS returned neither audioBuffer nor audioUrl");
                }
                narrationAssetId = narrationAsset.id;
            }
            catch (error) {
                narrationFailureReason =
                    error instanceof Error ? error.message : String(error);
            }
        }
        if (!narrationUrl && narrationMode !== "tts") {
            const reusableNarration = await this.prisma.composition.findFirst({
                where: {
                    episodeId: payload.episodeId,
                    narrationAssetId: { not: null },
                    status: client_1.JobStatus.SUCCEEDED,
                },
                orderBy: { createdAt: "desc" },
                select: { narrationAssetId: true },
            });
            if (reusableNarration?.narrationAssetId) {
                try {
                    const signed = await this.mediaService.getPresignedReadUrl(reusableNarration.narrationAssetId);
                    narrationUrl = signed.url;
                    narrationAssetId = reusableNarration.narrationAssetId;
                }
                catch (error) {
                    if (!narrationFailureReason) {
                        narrationFailureReason =
                            error instanceof Error ? error.message : String(error);
                    }
                }
            }
        }
        if (requireNarration && !narrationUrl) {
            throw new common_1.InternalServerErrorException(narrationFailureReason
                ? `旁白生成失败，请检查 TTS 或上传旁白音频后重试：${narrationFailureReason}`
                : "旁白生成失败：缺少可用脚本文案，请先完成脚本确认后再进行视频剪辑");
        }
        const { outputPath, workDir } = await this.composeWithFfmpeg(sceneInputs, composeConfig, narrationUrl);
        try {
            const outputAsset = await this.mediaService.uploadFileFromPath(outputPath, client_1.MediaType.VIDEO, "video/mp4", "compose");
            await this.prisma.composition.update({
                where: { id: composition.id },
                data: {
                    outputAssetId: outputAsset.id,
                    narrationAssetId: narrationAssetId ?? null,
                    status: client_1.JobStatus.SUCCEEDED,
                },
            });
            if (!previewOnly) {
                await this.prisma.episode.update({
                    where: { id: payload.episodeId },
                    data: { status: client_1.EpisodeStatus.COMPOSED },
                });
            }
            return {
                outputAssetId: outputAsset.id,
                narrationAssetId,
                previewOnly,
            };
        }
        finally {
            await fs_1.promises.rm(workDir, { recursive: true, force: true });
        }
    }
    async buildSeriesCharacterContext(fallbackCharacterProfile, characters) {
        const effectiveCharacters = this.pickCharactersForGeneration(characters);
        const detailLines = [
            "角色一致性约束：",
            "- 在同一系列所有视频中，角色主体必须一致：脸型、五官、发型轮廓、年龄感和体态稳定。",
            "- 参考图仅用于锁定角色身份，不用于复制参考图中的动作、服装、妆造、背景与构图。",
            "- 服装、妆造、配饰允许按分镜场景变化，但必须保持为同一角色，不得身份漂移。",
            "- 除非分镜文案明确要求，不新增主角色，不替换既有角色。",
        ];
        let primaryReferenceImageUrl;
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
    async resolveCharacterImageUrl(character) {
        const preferredReference = this.pickModelReachableUrl(character.referenceImageUrl);
        if (preferredReference) {
            return preferredReference;
        }
        if (character.imageAsset) {
            if (character.imageAsset.bucket === "external") {
                const externalObjectUrl = this.pickModelReachableUrl(character.imageAsset.objectKey);
                if (externalObjectUrl) {
                    return externalObjectUrl;
                }
            }
            const publicObjectUrl = this.pickModelReachableUrl(this.mediaService.getPublicObjectUrl(character.imageAsset.bucket, character.imageAsset.objectKey));
            if (publicObjectUrl) {
                return publicObjectUrl;
            }
            try {
                const signed = await this.mediaService.getPresignedReadUrl(character.imageAsset.id);
                const signedUrl = this.pickModelReachableUrl(signed.url);
                if (signedUrl) {
                    return signedUrl;
                }
            }
            catch {
            }
            const inlineDataUrl = await this.mediaService.getInlineDataUrl(character.imageAsset.id);
            if (inlineDataUrl) {
                return inlineDataUrl;
            }
        }
        return this.pickModelReachableUrl(character.referenceImageUrl) ?? undefined;
    }
    pickCharactersForGeneration(characters) {
        const confirmed = characters.filter((item) => item.isConfirmed);
        if (confirmed.length > 0)
            return confirmed;
        return characters.filter((item) => Boolean(item.referenceImageUrl || item.imageAsset));
    }
    pickRequestedCharacters(characters, selectedCharacterIds) {
        if (!selectedCharacterIds || selectedCharacterIds.length === 0) {
            return characters;
        }
        const selectedSet = new Set(selectedCharacterIds);
        return characters.filter((item) => selectedSet.has(item.id));
    }
    splitScenes(text) {
        const lines = text
            .split(/\n+/)
            .flatMap((line) => line.split(/[。！？!?]/))
            .map((line) => line.trim())
            .filter(Boolean);
        const deduped = lines.filter((line, index) => lines.indexOf(line) === index);
        return deduped.slice(0, 15);
    }
    isFallbackResult(raw) {
        if (!raw || typeof raw !== "object")
            return false;
        const payload = raw;
        return payload.fallback === true;
    }
    buildKeyframePrompt(style, sceneText, sceneIndex, sceneTotal) {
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
    withNoTextConstraint(prompt) {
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
    withHardIdentityConstraint(prompt) {
        return [
            prompt,
            "高优先级一致性指令：",
            "- 人物身份必须与参考角色为同一人，严禁换脸、换人种、换年龄段。",
            "- 在保证同一人物前提下，动作、肢体、服装、背景按当前分镜场景变化。",
        ].join("\n");
    }
    sanitizeClipPrompt(prompt) {
        return (prompt ?? "")
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .join("\n")
            .trim();
    }
    ensureClipNoTextConstraint(prompt) {
        if (!prompt)
            return "";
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
    buildSceneVisualHints(sceneText) {
        const hints = ["场景定制指令："];
        if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
            hints.push("- 时间氛围：清晨自然光，暖金色调，空气感与呼吸感明显。");
        }
        else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
            hints.push("- 时间氛围：夜景或低照度光影，保留层次与高光细节。");
        }
        if (/(卧室|客厅|室内|房间|教室|办公室|厨房|书房)/.test(sceneText)) {
            hints.push("- 空间设定：室内构图，主体与环境比例自然，避免空洞背景。");
        }
        else if (/(街道|公园|海边|山|操场|天台|户外|公路)/.test(sceneText)) {
            hints.push("- 空间设定：户外景别，加入景深和环境层次，增强临场感。");
        }
        if (/(奔跑|跑|走|推门|开门|转身|抬头|回头|拥抱|挥手)/.test(sceneText)) {
            hints.push("- 动作表现：捕捉动作瞬间与身体重心，避免僵硬摆拍。");
        }
        else if (/(坐|写|阅读|思考|发呆|凝视|对话|倾听)/.test(sceneText)) {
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
    buildCharacterActionAndWardrobeHints(sceneText, sceneIndex) {
        const hints = ["角色动作与着装指令："];
        if (/(跑|奔跑|快走|追赶|冲刺|运动|训练)/.test(sceneText)) {
            hints.push("- 动作：动态运动姿态，身体重心前移，肢体舒展。");
            hints.push("- 着装：运动或机能感穿搭，便于动作展开。");
        }
        else if (/(工作|会议|办公室|演讲|上课|学习|写作|阅读)/.test(sceneText)) {
            hints.push("- 动作：以手部与视线细节表达专注，动作克制自然。");
            hints.push("- 着装：简洁利落的通勤/学习场景穿搭。");
        }
        else if (/(夜|晚|雨|风|街头|通勤|地铁|公交)/.test(sceneText)) {
            hints.push("- 动作：步态与回眸等过渡动作自然，体现环境互动。");
            hints.push("- 着装：符合天气与时间的外套层次搭配。");
        }
        else if (/(居家|卧室|客厅|休息|放松|清晨|睡前)/.test(sceneText)) {
            hints.push("- 动作：呼吸、整理衣物、坐卧起身等生活化细节。");
            hints.push("- 着装：舒适自然的居家或轻休闲穿搭。");
        }
        else {
            const palette = sceneIndex % 3;
            if (palette === 0) {
                hints.push("- 动作：站姿与手势结合，强调情绪节奏变化。");
                hints.push("- 着装：简洁层次穿搭，避免与其他分镜同款同色。");
            }
            else if (palette === 1) {
                hints.push("- 动作：轻转身或抬头凝视，加入瞬间动态感。");
                hints.push("- 着装：根据场景温度和功能调整材质与廓形。");
            }
            else {
                hints.push("- 动作：微表情与上半身肢体配合，避免僵硬定格。");
                hints.push("- 着装：强调场景适配性，不重复前镜头搭配。");
            }
        }
        return hints;
    }
    buildSceneStyle(style, sceneText) {
        const sanitizedStyle = this.removeLegacyStylePhrase(style);
        let sceneStyle = "电影感写实风格";
        if (/(清晨|早晨|晨光|日出)/.test(sceneText)) {
            sceneStyle = "清晨写实电影风，暖光通透，层次柔和";
        }
        else if (/(夜|夜晚|深夜|黄昏|傍晚|霓虹)/.test(sceneText)) {
            sceneStyle = "夜景电影风，低照度高层次，冷暖对比明确";
        }
        else if (/(室内|卧室|客厅|书房|办公室|教室)/.test(sceneText)) {
            sceneStyle = "室内叙事写实风，空间关系清晰，人物与环境平衡";
        }
        else if (/(户外|街道|公园|海边|山|公路|操场)/.test(sceneText)) {
            sceneStyle = "户外电影纪实风，景深自然，环境氛围突出";
        }
        return sanitizedStyle
            ? `${sceneStyle}；融合系列调性：${sanitizedStyle}`
            : sceneStyle;
    }
    removeLegacyStylePhrase(style) {
        if (!style)
            return "";
        return style
            .replaceAll(JobTaskProcessor_1.LEGACY_STYLE_PHRASE, "")
            .replace(/温暖低饱和色调\s*[，,、;；]?\s*快剪日常碎片\+?慢镜头感悟时刻\s*[，,、;；]?\s*bgm轻柔转励志\s*[，,、;；]?\s*节奏张弛有度/g, "")
            .replace(/\s{2,}/g, " ")
            .replace(/^[，,、;；\s]+|[，,、;；\s]+$/g, "")
            .trim();
    }
    pickModelReachableUrl(raw) {
        const value = raw?.trim();
        if (!value)
            return null;
        if (!this.isModelReachableHttpUrl(value))
            return null;
        return value;
    }
    isModelReachableHttpUrl(value) {
        let url;
        try {
            url = new URL(value);
        }
        catch {
            return false;
        }
        if (!["http:", "https:"].includes(url.protocol))
            return false;
        const hostname = url.hostname.toLowerCase();
        if (!hostname)
            return false;
        if (hostname === "localhost" ||
            hostname === "127.0.0.1" ||
            hostname === "::1")
            return false;
        if (hostname.endsWith(".local"))
            return false;
        if (/^10\./.test(hostname))
            return false;
        if (/^192\.168\./.test(hostname))
            return false;
        if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname))
            return false;
        return true;
    }
    describeReferenceForPrompt(referenceUrl) {
        if (referenceUrl.startsWith("data:")) {
            return "内联参考图（非公开URL）";
        }
        return referenceUrl;
    }
    buildFallbackImageUrl(sceneId) {
        const seed = encodeURIComponent(`scene-${sceneId}`);
        return `https://picsum.photos/seed/${seed}/1080/1920`;
    }
    async createFallbackClipFromImageUrl(imageUrl, durationSec = 4) {
        const workDir = await fs_1.promises.mkdtemp((0, path_1.join)((0, os_1.tmpdir)(), "video-job-fallback-clip-"));
        const imagePath = (0, path_1.join)(workDir, "frame.png");
        const outputPath = (0, path_1.join)(workDir, "clip.mp4");
        try {
            const image = await axios_1.default.get(imageUrl, {
                responseType: "arraybuffer",
                timeout: 15000,
            });
            await fs_1.promises.writeFile(imagePath, Buffer.from(image.data));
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
            return await this.mediaService.uploadFileFromPath(outputPath, client_1.MediaType.VIDEO, "video/mp4", "clips", "fallback");
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new common_1.InternalServerErrorException(`Fallback clip synthesis failed: ${message}. Please ensure ffmpeg is installed and available in PATH.`);
        }
        finally {
            await fs_1.promises.rm(workDir, { recursive: true, force: true });
        }
    }
    async handleFailure(task, error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`Task ${task.id} failed: ${message}`);
        const nonRetryable = message.includes("Missing env:") ||
            message.includes("requires textInputs or referenceMediaIds") ||
            message.includes("must be generated first") ||
            message.includes("No keyframes available for clip generation") ||
            message.includes("No generated scene clips found") ||
            message.includes("未找到可用角色参考图");
        if (nonRetryable) {
            await this.prisma.jobTask.update({
                where: { id: task.id },
                data: {
                    status: client_1.JobStatus.FAILED,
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
                    status: client_1.JobStatus.PENDING,
                    retryCount: nextRetry,
                    errorMessage: message,
                    providerError: { message },
                    nextRunAt: new Date(Date.now() + delayMs),
                },
            });
            await this.queue.add(jobs_enum_1.JobName.RunTask, { taskId: task.id }, { delay: delayMs, removeOnComplete: true });
            return;
        }
        await this.prisma.jobTask.update({
            where: { id: task.id },
            data: {
                status: client_1.JobStatus.FAILED,
                retryCount: nextRetry,
                errorMessage: message,
                providerError: { message },
                finishedAt: new Date(),
            },
        });
    }
    async composeWithFfmpeg(sceneInputs, config, narrationUrl) {
        const workDir = await fs_1.promises.mkdtemp((0, path_1.join)((0, os_1.tmpdir)(), "video-job-compose-"));
        const renderConfig = config;
        const normalizedClipPaths = [];
        const normalizedDurations = [];
        for (let i = 0; i < sceneInputs.length; i += 1) {
            const input = sceneInputs[i];
            const downloadedPath = (0, path_1.join)(workDir, `clip-source-${i}.mp4`);
            const normalizedPath = (0, path_1.join)(workDir, `clip-${i}.mp4`);
            const sourceDurationSec = this.normalizeSceneDuration(input.durationSec);
            const playbackRate = this.clampNumber(renderConfig.playbackRate, 0.72, 1.25);
            const speedSetptsFactor = 1 / playbackRate;
            const estimatedRenderDurationSec = this.normalizeRenderedSceneDuration(sourceDurationSec * speedSetptsFactor);
            await this.downloadBinary(input.clipUrl, downloadedPath, 20000);
            await this.exec(this.ffmpegBin, [
                "-y",
                "-i",
                downloadedPath,
                "-t",
                sourceDurationSec.toFixed(3),
                "-vf",
                `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setpts=${speedSetptsFactor.toFixed(4)}*PTS,fps=30,format=yuv420p`,
                "-an",
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "20",
                normalizedPath,
            ]);
            const probedDurationSec = await this.probeMediaDurationSec(normalizedPath);
            const renderDurationSec = this.normalizeRenderedSceneDuration(probedDurationSec ?? estimatedRenderDurationSec);
            normalizedClipPaths.push(normalizedPath);
            normalizedDurations.push(renderDurationSec);
        }
        const renderClipPaths = [...normalizedClipPaths];
        const renderDurations = [...normalizedDurations];
        const renderSubtitleTexts = sceneInputs.map((item) => item.subtitleText);
        if (renderConfig.introEnabled && normalizedClipPaths.length > 0) {
            const introPath = (0, path_1.join)(workDir, "intro.mp4");
            await this.buildBoundarySegmentClip(normalizedClipPaths[0], introPath, renderConfig.introDurationSec, normalizedDurations[0] ?? renderConfig.introDurationSec, renderConfig.template.id, "intro", renderConfig.introText);
            renderClipPaths.unshift(introPath);
            renderDurations.unshift(renderConfig.introDurationSec);
            renderSubtitleTexts.unshift("");
        }
        if (renderConfig.outroEnabled && normalizedClipPaths.length > 0) {
            const outroPath = (0, path_1.join)(workDir, "outro.mp4");
            const lastIndex = normalizedClipPaths.length - 1;
            await this.buildBoundarySegmentClip(normalizedClipPaths[lastIndex], outroPath, renderConfig.outroDurationSec, normalizedDurations[lastIndex] ?? renderConfig.outroDurationSec, renderConfig.template.id, "outro", renderConfig.outroText);
            renderClipPaths.push(outroPath);
            renderDurations.push(renderConfig.outroDurationSec);
            renderSubtitleTexts.push("");
        }
        const transitionDurations = this.buildTransitionDurations(renderDurations, renderConfig.transitionType, renderConfig.transitionDurationSec);
        const timeline = this.buildSceneTimeline(renderDurations, transitionDurations);
        const finalDurationSec = timeline.length > 0
            ? timeline[timeline.length - 1].endSec
            : renderDurations.reduce((sum, value) => sum + value, 0);
        const mergedPath = (0, path_1.join)(workDir, "merged-video.mp4");
        if (renderClipPaths.length === 1) {
            await fs_1.promises.copyFile(renderClipPaths[0], mergedPath);
        }
        else if (renderConfig.transitionType === "cut") {
            await this.concatVideoTracks(renderClipPaths, mergedPath);
        }
        else {
            await this.xfadeVideoTracks(renderClipPaths, renderDurations, transitionDurations, renderConfig.transitionType, mergedPath);
        }
        let videoPath = mergedPath;
        if (renderConfig.subtitleEnabled) {
            const subtitleInputs = renderDurations.map((durationSec, index) => ({
                clipUrl: renderClipPaths[index] ?? "",
                durationSec,
                subtitleText: renderSubtitleTexts[index] ?? "",
            }));
            const subtitleEntries = this.buildSubtitleEntriesForTimeline(subtitleInputs, timeline, transitionDurations);
            if (subtitleEntries.length > 0) {
                const subtitlesPath = (0, path_1.join)(workDir, "subtitles.srt");
                await fs_1.promises.writeFile(subtitlesPath, this.buildSrtContent(subtitleEntries), "utf8");
                const subtitledPath = (0, path_1.join)(workDir, "merged-subtitled.mp4");
                const escapedSubtitlePath = this.escapeFfmpegFilterPath(subtitlesPath);
                const subtitleStyle = this.buildSubtitleStyle(renderConfig.subtitleStyle, renderConfig.subtitleBottomOffset);
                await this.exec(this.ffmpegBin, [
                    "-y",
                    "-i",
                    mergedPath,
                    "-vf",
                    `subtitles='${escapedSubtitlePath}':force_style='${subtitleStyle}'`,
                    "-an",
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "21",
                    "-pix_fmt",
                    "yuv420p",
                    subtitledPath,
                ]);
                videoPath = subtitledPath;
            }
        }
        const narrationWindow = this.buildNarrationWindow(renderSubtitleTexts, timeline, transitionDurations, finalDurationSec);
        let narrationPath;
        if (narrationUrl) {
            narrationPath = (0, path_1.join)(workDir, "narration.mp3");
            await this.downloadBinary(narrationUrl, narrationPath, 20000);
        }
        let bgmPath;
        if (renderConfig.bgmEnabled && finalDurationSec > 0.01) {
            bgmPath = (0, path_1.join)(workDir, "bgm.m4a");
            await this.generateBgmTrack(bgmPath, finalDurationSec, renderConfig.bgmPreset, renderConfig.bgmVolume);
        }
        const mixedAudioPath = (0, path_1.join)(workDir, "mix-audio.m4a");
        await this.buildFinalAudioTrack(mixedAudioPath, finalDurationSec, narrationPath, bgmPath, narrationWindow);
        const finalPath = (0, path_1.join)(workDir, "final.mp4");
        await this.exec(this.ffmpegBin, [
            "-y",
            "-i",
            videoPath,
            "-i",
            mixedAudioPath,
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
    buildComposeRenderConfig(transitionConfig, subtitleConfig) {
        const transitionObject = this.asJsonObject(transitionConfig);
        const subtitleObject = this.asJsonObject(subtitleConfig);
        const requestedTemplateId = this.toTemplateId(transitionObject.templateId);
        const template = HOT_SHORT_VIDEO_TEMPLATES[requestedTemplateId ?? "motivation"];
        const transitionType = this.toTransitionType(transitionObject.transitionType) ??
            template.transitionType;
        const transitionDurationSec = this.clampNumber(this.toNumber(transitionObject.transitionDurationSec) ??
            template.transitionDurationSec, 0.1, 1.2);
        const playbackRate = this.clampNumber(this.toNumber(transitionObject.playbackRate) ?? 0.9, 0.72, 1.25);
        const introEnabled = this.toBoolean(transitionObject.introEnabled) ?? true;
        const introDurationSec = this.clampNumber(this.toNumber(transitionObject.introDurationSec) ?? 1.2, 0.8, 4);
        const introText = this.toString(transitionObject.introText);
        const outroEnabled = this.toBoolean(transitionObject.outroEnabled) ?? true;
        const outroDurationSec = this.clampNumber(this.toNumber(transitionObject.outroDurationSec) ?? 1.2, 0.8, 4);
        const outroText = this.toString(transitionObject.outroText);
        const subtitleEnabled = this.toBoolean(subtitleObject.enabled) ?? true;
        const subtitleStyle = this.toSubtitleStyle(subtitleObject.style) ?? template.subtitleStyle;
        const subtitleBottomOffset = this.clampNumber(this.toNumber(subtitleObject.bottomOffset) ?? 64, 42, 120);
        const bgmEnabled = this.toBoolean(transitionObject.bgmEnabled) ?? true;
        const bgmPreset = this.toBgmPreset(transitionObject.bgmPreset) ?? template.bgmPreset;
        const bgmVolume = this.clampNumber(this.toNumber(transitionObject.bgmVolume) ?? template.bgmVolume, 0, 1);
        return {
            template,
            transitionType,
            transitionDurationSec,
            playbackRate,
            introEnabled,
            introDurationSec,
            introText,
            outroEnabled,
            outroDurationSec,
            outroText,
            subtitleEnabled,
            subtitleStyle,
            subtitleBottomOffset,
            bgmEnabled,
            bgmPreset,
            bgmVolume,
        };
    }
    asJsonObject(value) {
        if (value && typeof value === "object" && !Array.isArray(value)) {
            return value;
        }
        return {};
    }
    toBoolean(value) {
        return typeof value === "boolean" ? value : undefined;
    }
    toNumber(value) {
        return typeof value === "number" && Number.isFinite(value)
            ? value
            : undefined;
    }
    toString(value) {
        if (typeof value !== "string")
            return undefined;
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
    }
    toTemplateId(value) {
        if (typeof value !== "string")
            return undefined;
        return value in HOT_SHORT_VIDEO_TEMPLATES
            ? value
            : undefined;
    }
    toTransitionType(value) {
        if (value === "cut" ||
            value === "fade" ||
            value === "smoothleft" ||
            value === "circleopen") {
            return value;
        }
        return undefined;
    }
    toSubtitleStyle(value) {
        if (value === "cinematic" || value === "minimal" || value === "headline") {
            return value;
        }
        return undefined;
    }
    toBgmPreset(value) {
        if (value === "uplift" || value === "focus" || value === "calm") {
            return value;
        }
        return undefined;
    }
    clampNumber(value, min, max) {
        return Math.min(max, Math.max(min, value));
    }
    normalizeSceneDuration(durationSec) {
        if (!Number.isFinite(durationSec) || durationSec <= 0)
            return 4;
        return this.clampNumber(durationSec, 2.5, 8);
    }
    normalizeRenderedSceneDuration(durationSec) {
        if (!Number.isFinite(durationSec) || durationSec <= 0)
            return 4;
        return this.clampNumber(durationSec, 1.8, 12);
    }
    buildTransitionDurations(durations, transitionType, requestedDurationSec) {
        if (transitionType === "cut") {
            return Array(Math.max(0, durations.length - 1)).fill(0);
        }
        const durationsSafe = durations.map((value) => this.normalizeSceneDuration(value));
        const transitionDurations = [];
        for (let i = 0; i < durationsSafe.length - 1; i += 1) {
            const maxAllowed = Math.min(durationsSafe[i], durationsSafe[i + 1]) * 0.45;
            transitionDurations.push(this.clampNumber(requestedDurationSec, 0.12, Math.max(0.12, maxAllowed)));
        }
        return transitionDurations;
    }
    buildSceneTimeline(sceneDurations, transitionDurations) {
        const timeline = [];
        for (let i = 0; i < sceneDurations.length; i += 1) {
            const startSec = i === 0
                ? 0
                : (timeline[i - 1]?.endSec ?? 0) - (transitionDurations[i - 1] ?? 0);
            const endSec = startSec + sceneDurations[i];
            timeline.push({
                startSec: Math.max(0, startSec),
                endSec: Math.max(startSec, endSec),
            });
        }
        return timeline;
    }
    async concatVideoTracks(clipPaths, outputPath) {
        const args = ["-y"];
        for (const clipPath of clipPaths) {
            args.push("-i", clipPath);
        }
        const filterGraph = clipPaths.map((_, index) => `[${index}:v]`).join("") +
            `concat=n=${clipPaths.length}:v=1:a=0[vout]`;
        args.push("-filter_complex", filterGraph, "-map", "[vout]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", outputPath);
        await this.exec(this.ffmpegBin, args);
    }
    async xfadeVideoTracks(clipPaths, sceneDurations, transitionDurations, transitionType, outputPath) {
        const args = ["-y"];
        for (const clipPath of clipPaths) {
            args.push("-i", clipPath);
        }
        const transitions = transitionDurations;
        const filterParts = [];
        let previous = "[0:v]";
        let timelineSec = sceneDurations[0] ?? 0;
        for (let i = 1; i < clipPaths.length; i += 1) {
            const transitionDuration = transitions[i - 1] ?? 0.2;
            const offset = Math.max(0.01, timelineSec - transitionDuration);
            const outputLabel = i === clipPaths.length - 1 ? "[vout]" : `[v${i}]`;
            filterParts.push(`${previous}[${i}:v]xfade=transition=${transitionType}:duration=${transitionDuration.toFixed(3)}:offset=${offset.toFixed(3)}${outputLabel}`);
            timelineSec += (sceneDurations[i] ?? 0) - transitionDuration;
            previous = outputLabel;
        }
        args.push("-filter_complex", filterParts.join(";"), "-map", "[vout]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", outputPath);
        await this.exec(this.ffmpegBin, args);
    }
    async buildBoundarySegmentClip(sourcePath, outputPath, targetDurationSec, sourceDurationSec, templateId, mode, text) {
        const safeDuration = this.clampNumber(targetDurationSec, 0.8, 4);
        const sourceSafeDuration = Math.max(0.1, sourceDurationSec);
        const templateStyle = this.resolveBoundarySegmentTemplate(templateId, mode);
        const startAtSec = mode === "outro"
            ? Math.max(0, sourceSafeDuration - safeDuration)
            : 0;
        const fadeInSec = Math.min(0.35, Math.max(0.12, safeDuration * 0.25));
        const fadeOutSec = Math.min(0.4, Math.max(0.16, safeDuration * 0.28));
        const fadeOutStart = Math.max(0.01, safeDuration - fadeOutSec);
        const vibeFilter = templateStyle.vibeFilter;
        const textValue = (text ?? "").trim() || templateStyle.defaultText;
        const escapedText = textValue ? this.escapeDrawtextText(textValue) : "";
        const drawBoxFilter = `,drawbox=x=0:y=${templateStyle.boxY}:w=iw:h=${templateStyle.boxH}:color=${templateStyle.boxColor}:t=fill`;
        const drawTextFilter = escapedText
            ? `,drawtext=fontcolor=white:fontsize=${templateStyle.fontSize}:borderw=2:bordercolor=black@0.58:x=(w-text_w)/2:y=${templateStyle.textY}:text='${escapedText}'`
            : "";
        const filter = [
            "fps=30",
            "scale=1080:1920:force_original_aspect_ratio=decrease",
            "pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
            vibeFilter,
            templateStyle.extraFilter,
            `fade=t=in:st=0:d=${fadeInSec.toFixed(2)}`,
            `fade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOutSec.toFixed(2)}`,
        ]
            .filter((item) => item && item.trim().length > 0)
            .join(",");
        const vf = `${filter}${drawBoxFilter}${drawTextFilter},format=yuv420p`;
        const args = ["-y"];
        if (startAtSec > 0.01) {
            args.push("-ss", startAtSec.toFixed(3));
        }
        args.push("-i", sourcePath, "-t", safeDuration.toFixed(3), "-vf", vf, "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", outputPath);
        await this.exec(this.ffmpegBin, args);
    }
    resolveBoundarySegmentTemplate(templateId, mode) {
        if (templateId === "knowledge") {
            return {
                vibeFilter: mode === "intro"
                    ? "eq=contrast=1.06:brightness=-0.005:saturation=0.95,unsharp=5:5:0.45:3:3:0.15"
                    : "eq=contrast=1.02:brightness=-0.03:saturation=0.88,unsharp=5:5:0.35:3:3:0.1",
                extraFilter: mode === "intro" ? "colorbalance=rs=0.03:gs=0.02:bs=-0.01" : "",
                defaultText: mode === "intro" ? "30秒讲清关键点" : "收藏这条，随时回看",
                boxColor: mode === "intro" ? "0x0b1a2a@0.42" : "0x131313@0.46",
                boxY: "ih*0.72",
                boxH: "ih*0.28",
                textY: "h*0.81",
                fontSize: 46,
            };
        }
        if (templateId === "daily_vlog") {
            return {
                vibeFilter: mode === "intro"
                    ? "eq=contrast=1.03:brightness=0.01:saturation=1.1,hue=s=1.08,unsharp=5:5:0.38:3:3:0.1"
                    : "eq=contrast=1.0:brightness=-0.02:saturation=1.02,hue=s=1.05",
                extraFilter: "",
                defaultText: mode === "intro" ? "今日高光，马上开始" : "关注我，明天继续更新",
                boxColor: mode === "intro" ? "0x26180f@0.34" : "0x101010@0.44",
                boxY: "ih*0.74",
                boxH: "ih*0.26",
                textY: "h*0.82",
                fontSize: 44,
            };
        }
        if (templateId === "cinematic") {
            return {
                vibeFilter: mode === "intro"
                    ? "eq=contrast=1.12:brightness=-0.035:saturation=0.88,unsharp=5:5:0.5:3:3:0.18"
                    : "eq=contrast=1.08:brightness=-0.05:saturation=0.84,unsharp=5:5:0.35:3:3:0.12",
                extraFilter: mode === "intro" ? "vignette=PI/5" : "",
                defaultText: mode === "intro" ? "沉浸式开场，请戴耳机" : "故事未完，下一集见",
                boxColor: mode === "intro" ? "0x0a0a0a@0.44" : "0x000000@0.52",
                boxY: "ih*0.73",
                boxH: "ih*0.27",
                textY: "h*0.81",
                fontSize: 45,
            };
        }
        return {
            vibeFilter: mode === "intro"
                ? "eq=contrast=1.08:brightness=-0.01:saturation=1.08,unsharp=5:5:0.55:3:3:0.16"
                : "eq=contrast=1.02:brightness=-0.035:saturation=0.92,unsharp=5:5:0.35:3:3:0.12",
            extraFilter: "",
            defaultText: mode === "intro" ? "3秒进入状态，先别划走" : "点个关注，下一条更精彩",
            boxColor: mode === "intro" ? "0x1a120b@0.38" : "0x0f0f0f@0.48",
            boxY: "ih*0.73",
            boxH: "ih*0.27",
            textY: "h*0.81",
            fontSize: 46,
        };
    }
    cleanSubtitleText(text) {
        return text
            .replace(/\r?\n+/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }
    resolveComposeNarrationText(preferredText, sceneTexts) {
        const fromPreferred = this.cleanSubtitleText(preferredText ?? "");
        if (fromPreferred)
            return fromPreferred;
        const mergedScenes = this.cleanSubtitleText(sceneTexts
            .map((item) => this.cleanSubtitleText(item))
            .filter((item) => item.length > 0)
            .join("，"));
        return mergedScenes || undefined;
    }
    buildSubtitleEntriesForTimeline(sceneInputs, timeline, transitionDurations) {
        const entries = [];
        for (let index = 0; index < sceneInputs.length; index += 1) {
            const scene = sceneInputs[index];
            const range = this.resolveSubtitleRangeForScene(index, timeline, transitionDurations);
            if (!range)
                continue;
            const subtitleStartSec = range.startSec;
            const subtitleEndSec = range.endSec;
            const sceneText = this.cleanSubtitleText(scene.subtitleText);
            if (!sceneText)
                continue;
            const units = this.splitSubtitleUnits(sceneText, 22);
            if (units.length === 0)
                continue;
            const sceneDurationSec = Math.max(0.2, subtitleEndSec - subtitleStartSec);
            const segDurationSec = sceneDurationSec / units.length;
            for (let i = 0; i < units.length; i += 1) {
                const startSec = subtitleStartSec + segDurationSec * i;
                const endSec = i === units.length - 1
                    ? subtitleEndSec
                    : subtitleStartSec + segDurationSec * (i + 1);
                const wrapped = this.wrapSubtitleLines(units[i], 11, 2);
                if (!wrapped)
                    continue;
                entries.push({
                    text: wrapped,
                    startSec,
                    endSec,
                });
            }
        }
        const sorted = [...entries].sort((a, b) => a.startSec - b.startSec);
        const nonOverlapped = [];
        for (const current of sorted) {
            const prev = nonOverlapped[nonOverlapped.length - 1];
            const safeGapSec = 0.02;
            const minDurationSec = 0.16;
            const startSec = prev
                ? Math.max(current.startSec, prev.endSec + safeGapSec)
                : current.startSec;
            const endSec = Math.max(startSec + minDurationSec, current.endSec);
            nonOverlapped.push({
                text: current.text,
                startSec,
                endSec,
            });
        }
        return nonOverlapped.filter((item) => item.endSec > item.startSec);
    }
    resolveSubtitleRangeForScene(index, timeline, transitionDurations) {
        const range = timeline[index];
        if (!range || range.endSec <= range.startSec) {
            return null;
        }
        const prevOverlap = index > 0 ? Math.max(0, transitionDurations[index - 1] ?? 0) : 0;
        const nextOverlap = index < timeline.length - 1 ? Math.max(0, transitionDurations[index] ?? 0) : 0;
        let subtitleStartSec = index > 0 ? range.startSec + prevOverlap * 0.5 : range.startSec;
        let subtitleEndSec = index < timeline.length - 1
            ? range.endSec - nextOverlap * 0.5
            : range.endSec;
        if (subtitleEndSec - subtitleStartSec < 0.2) {
            subtitleStartSec = range.startSec;
            subtitleEndSec = range.endSec;
        }
        return {
            startSec: Math.max(0, subtitleStartSec),
            endSec: Math.max(subtitleStartSec, subtitleEndSec),
        };
    }
    buildNarrationWindow(subtitleTexts, timeline, transitionDurations, finalDurationSec) {
        let startSec;
        let endSec;
        for (let index = 0; index < subtitleTexts.length; index += 1) {
            const subtitleText = this.cleanSubtitleText(subtitleTexts[index] ?? "");
            if (!subtitleText)
                continue;
            const range = this.resolveSubtitleRangeForScene(index, timeline, transitionDurations);
            if (!range)
                continue;
            startSec = startSec === undefined ? range.startSec : Math.min(startSec, range.startSec);
            endSec = endSec === undefined ? range.endSec : Math.max(endSec, range.endSec);
        }
        if (startSec === undefined || endSec === undefined || endSec <= startSec + 0.05) {
            return undefined;
        }
        const clampedStart = this.clampNumber(startSec, 0, Math.max(0, finalDurationSec - 0.2));
        const clampedEnd = this.clampNumber(endSec, clampedStart + 0.2, Math.max(clampedStart + 0.2, finalDurationSec));
        return {
            startSec: clampedStart,
            endSec: clampedEnd,
        };
    }
    splitSubtitleUnits(text, maxCharsPerUnit) {
        const normalized = this.cleanSubtitleText(text);
        if (!normalized)
            return [];
        const phraseCandidates = normalized
            .split(/(?<=[。！？!?；;：:，,、])/)
            .map((item) => item.trim())
            .filter((item) => item.length > 0);
        const phrases = phraseCandidates.length > 0 ? phraseCandidates : [normalized];
        const units = [];
        let current = "";
        for (const phrase of phrases) {
            if (!current) {
                current = phrase;
                continue;
            }
            if (this.stringDisplayLength(current + phrase) <= maxCharsPerUnit) {
                current += phrase;
            }
            else {
                units.push(current);
                current = phrase;
            }
        }
        if (current) {
            units.push(current);
        }
        const normalizedUnits = [];
        for (const unit of units) {
            if (this.stringDisplayLength(unit) <= maxCharsPerUnit) {
                normalizedUnits.push(unit);
                continue;
            }
            let tmp = "";
            for (const char of unit) {
                if (tmp &&
                    this.stringDisplayLength(tmp + char) > maxCharsPerUnit) {
                    normalizedUnits.push(tmp);
                    tmp = char;
                }
                else {
                    tmp += char;
                }
            }
            if (tmp) {
                normalizedUnits.push(tmp);
            }
        }
        return normalizedUnits
            .map((item) => item.trim())
            .filter((item) => item.length > 0);
    }
    wrapSubtitleLines(text, maxCharsPerLine, maxLines) {
        const normalized = this.cleanSubtitleText(text);
        if (!normalized)
            return "";
        const lines = [];
        let line = "";
        for (const char of normalized) {
            if (line &&
                this.stringDisplayLength(line + char) > maxCharsPerLine) {
                lines.push(line);
                line = char;
            }
            else {
                line += char;
            }
        }
        if (line) {
            lines.push(line);
        }
        if (lines.length <= maxLines) {
            return lines.join("\n");
        }
        const kept = lines.slice(0, maxLines);
        const mergedTail = lines.slice(maxLines - 1).join("");
        kept[maxLines - 1] = this.truncateByDisplayLength(mergedTail, maxCharsPerLine);
        return kept.join("\n");
    }
    truncateByDisplayLength(text, maxChars) {
        let result = "";
        for (const char of text) {
            if (this.stringDisplayLength(result + char) > maxChars) {
                break;
            }
            result += char;
        }
        return result;
    }
    stringDisplayLength(value) {
        let length = 0;
        for (const char of value) {
            if (/[a-zA-Z0-9]/.test(char)) {
                length += 0.56;
            }
            else if (/\s/.test(char)) {
                length += 0.3;
            }
            else {
                length += 1;
            }
        }
        return length;
    }
    buildSrtContent(entries) {
        return entries
            .map((entry, index) => {
            const safeEnd = Math.max(entry.startSec + 0.2, entry.endSec - 0.05);
            return [
                String(index + 1),
                `${this.toSrtTimestamp(entry.startSec)} --> ${this.toSrtTimestamp(safeEnd)}`,
                entry.text,
            ].join("\n");
        })
            .join("\n\n");
    }
    toSrtTimestamp(seconds) {
        const totalMs = Math.max(0, Math.round(seconds * 1000));
        const ms = totalMs % 1000;
        const totalSec = Math.floor(totalMs / 1000);
        const sec = totalSec % 60;
        const totalMin = Math.floor(totalSec / 60);
        const min = totalMin % 60;
        const hour = Math.floor(totalMin / 60);
        return `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
    }
    buildSubtitleStyle(style, bottomOffset) {
        const marginV = Math.round(this.clampNumber(bottomOffset, 42, 120));
        if (style === "minimal") {
            return `FontName=Arial,FontSize=14,PrimaryColour=&H00FFFFFF,OutlineColour=&H001E1E1E,BorderStyle=1,Outline=1,Shadow=0,Alignment=2,MarginL=48,MarginR=48,MarginV=${marginV},WrapStyle=0`;
        }
        if (style === "headline") {
            return `FontName=Arial,FontSize=16,PrimaryColour=&H00FFFFFF,OutlineColour=&H00242008,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginL=42,MarginR=42,MarginV=${marginV},WrapStyle=0`;
        }
        return `FontName=Arial,FontSize=15,PrimaryColour=&H00FFFFFF,OutlineColour=&H00282828,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginL=44,MarginR=44,MarginV=${marginV},WrapStyle=0`;
    }
    escapeFfmpegFilterPath(path) {
        return path
            .replace(/\\/g, "\\\\")
            .replace(/:/g, "\\:")
            .replace(/'/g, "\\'");
    }
    escapeDrawtextText(text) {
        return text
            .replace(/\\/g, "\\\\")
            .replace(/:/g, "\\:")
            .replace(/'/g, "\\'")
            .replace(/,/g, "\\,")
            .replace(/\[/g, "\\[")
            .replace(/\]/g, "\\]")
            .replace(/%/g, "\\%");
    }
    async generateBgmTrack(outputPath, durationSec, preset, volume) {
        const source = this.buildBgmSignalSource(preset);
        await this.exec(this.ffmpegBin, [
            "-y",
            "-f",
            "lavfi",
            "-i",
            source,
            "-t",
            String(Math.max(0.5, durationSec)),
            "-af",
            `volume=${this.clampNumber(volume, 0, 1).toFixed(3)}`,
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            outputPath,
        ]);
    }
    buildBgmSignalSource(preset) {
        if (preset === "uplift") {
            return "aevalsrc=0.045*sin(2*PI*110*t)*(0.6+0.4*sin(2*PI*2*t))+0.02*sin(2*PI*330*t):s=44100";
        }
        if (preset === "focus") {
            return "aevalsrc=0.035*sin(2*PI*176*t)+0.015*sin(2*PI*264*t):s=44100";
        }
        return "aevalsrc=0.03*sin(2*PI*196*t)+0.02*sin(2*PI*294*t):s=44100";
    }
    async buildFinalAudioTrack(outputPath, durationSec, narrationPath, bgmPath, narrationWindow) {
        const safeDuration = Math.max(0.5, durationSec);
        const narrationStartSec = this.clampNumber(narrationWindow?.startSec ?? 0, 0, Math.max(0, safeDuration - 0.1));
        const narrationTargetDuration = this.clampNumber((narrationWindow?.endSec ?? safeDuration) - narrationStartSec, 0.3, Math.max(0.3, safeDuration - narrationStartSec));
        if (narrationPath && bgmPath) {
            const narrationFilter = await this.buildNarrationFilterChain(narrationPath, narrationStartSec, narrationTargetDuration, safeDuration);
            const bgmFadeOutStart = Math.max(0, safeDuration - 0.45).toFixed(2);
            await this.exec(this.ffmpegBin, [
                "-y",
                "-i",
                narrationPath,
                "-i",
                bgmPath,
                "-filter_complex",
                `[0:a]${narrationFilter},alimiter=limit=0.97,asplit=2[a0mix][a0duck];[1:a]volume=1.28,afade=t=in:ss=0:d=0.35,afade=t=out:st=${bgmFadeOutStart}:d=0.45,atrim=0:${safeDuration.toFixed(3)},asetpts=PTS-STARTPTS[a1];[a1][a0duck]sidechaincompress=threshold=0.04:ratio=7:attack=16:release=220:makeup=1.25:mix=1[bgmduck];[a0mix][bgmduck]amix=inputs=2:duration=longest:dropout_transition=2,alimiter=limit=0.95,atrim=0:${safeDuration.toFixed(3)},asetpts=PTS-STARTPTS[aout]`,
                "-map",
                "[aout]",
                "-ac",
                "2",
                "-ar",
                "44100",
                "-c:a",
                "aac",
                outputPath,
            ]);
            return;
        }
        if (narrationPath) {
            const narrationFilter = await this.buildNarrationFilterChain(narrationPath, narrationStartSec, narrationTargetDuration, safeDuration);
            await this.exec(this.ffmpegBin, [
                "-y",
                "-i",
                narrationPath,
                "-filter_complex",
                `[0:a]${narrationFilter}[aout]`,
                "-map",
                "[aout]",
                "-ac",
                "2",
                "-ar",
                "44100",
                "-c:a",
                "aac",
                outputPath,
            ]);
            return;
        }
        if (bgmPath) {
            await this.exec(this.ffmpegBin, [
                "-y",
                "-i",
                bgmPath,
                "-t",
                String(safeDuration),
                "-c:a",
                "aac",
                outputPath,
            ]);
            return;
        }
        await this.exec(this.ffmpegBin, [
            "-y",
            "-f",
            "lavfi",
            "-i",
            "anullsrc=channel_layout=stereo:sample_rate=44100",
            "-t",
            String(safeDuration),
            "-c:a",
            "aac",
            outputPath,
        ]);
    }
    async buildNarrationFilterChain(narrationPath, startSec, targetDurationSec, safeDuration) {
        const filters = ["aresample=44100", "asetpts=PTS-STARTPTS"];
        const sourceDuration = await this.probeMediaDurationSec(narrationPath);
        if (sourceDuration && sourceDuration > 0.1 && targetDurationSec > 0.1) {
            const speed = this.clampNumber(sourceDuration / targetDurationSec, 0.5, 4);
            if (Math.abs(speed - 1) > 0.05) {
                filters.push(...this.buildAtempoFilters(speed));
            }
        }
        filters.push(`atrim=0:${targetDurationSec.toFixed(3)}`);
        if (startSec > 0.01) {
            const delayMs = Math.round(startSec * 1000);
            filters.push(`adelay=${delayMs}|${delayMs}`);
        }
        filters.push(`apad=whole_dur=${safeDuration.toFixed(3)}`, `atrim=0:${safeDuration.toFixed(3)}`, "asetpts=PTS-STARTPTS", "volume=1.05");
        return filters.join(",");
    }
    buildAtempoFilters(speed) {
        const filters = [];
        let remain = speed;
        while (remain > 2) {
            filters.push("atempo=2");
            remain /= 2;
        }
        while (remain < 0.5) {
            filters.push("atempo=0.5");
            remain /= 0.5;
        }
        filters.push(`atempo=${remain.toFixed(4)}`);
        return filters;
    }
    async probeMediaDurationSec(filePath) {
        const candidates = [
            this.ffmpegBin,
            ...this.ffmpegFallbackBins.filter((item) => item !== this.ffmpegBin),
        ];
        for (const candidate of candidates) {
            try {
                const { stderr, stdout } = await this.execRaw(candidate, ["-i", filePath], true);
                const merged = `${stderr}\n${stdout}`;
                const match = merged.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
                if (!match)
                    continue;
                const hour = Number(match[1] ?? "0");
                const minute = Number(match[2] ?? "0");
                const second = Number(match[3] ?? "0");
                const duration = hour * 3600 + minute * 60 + second;
                if (Number.isFinite(duration) && duration > 0) {
                    return duration;
                }
            }
            catch {
            }
        }
        return undefined;
    }
    async downloadBinary(url, outputPath, timeout) {
        const response = await axios_1.default.get(url, {
            responseType: "arraybuffer",
            timeout,
        });
        await fs_1.promises.writeFile(outputPath, Buffer.from(response.data));
    }
    async exec(bin, args) {
        const candidates = [bin, ...this.ffmpegFallbackBins.filter((item) => item !== bin)];
        let lastMissingError = null;
        for (const candidate of candidates) {
            try {
                await this.execSingle(candidate, args);
                return;
            }
            catch (error) {
                if ((0, ffmpeg_bin_1.isFfmpegNotFoundError)(error)) {
                    lastMissingError = (0, ffmpeg_bin_1.normalizeFfmpegSpawnError)(error, candidate);
                    continue;
                }
                throw (0, ffmpeg_bin_1.normalizeFfmpegSpawnError)(error, candidate);
            }
        }
        throw (lastMissingError ??
            new Error(`ffmpeg binary not found. attempted bins: ${candidates.join(", ")}`));
    }
    async execRaw(bin, args, allowFailure = false) {
        return new Promise((resolve, reject) => {
            const child = (0, child_process_1.spawn)(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
            let stdout = "";
            let stderr = "";
            child.stdout.on("data", (chunk) => {
                stdout += chunk.toString();
            });
            child.stderr.on("data", (chunk) => {
                stderr += chunk.toString();
            });
            child.on("error", (error) => {
                if (allowFailure) {
                    resolve({ code: -1, stdout, stderr: `${stderr}${error.message}` });
                    return;
                }
                reject(error);
            });
            child.on("close", (code) => {
                const safeCode = code ?? -1;
                if (safeCode !== 0 && !allowFailure) {
                    reject(new Error(stderr || stdout || `${bin} ${args.join(" ")} failed with ${safeCode}`));
                    return;
                }
                resolve({ code: safeCode, stdout, stderr });
            });
        });
    }
    execSingle(bin, args) {
        return new Promise((resolve, reject) => {
            const child = (0, child_process_1.spawn)(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
            let stderr = "";
            child.stderr.on("data", (chunk) => {
                stderr += chunk.toString();
            });
            child.on("error", reject);
            child.on("close", (code) => {
                if (code === 0) {
                    resolve();
                }
                else {
                    reject(new Error(`ffmpeg failed (${code}): ${stderr}`));
                }
            });
        });
    }
};
exports.JobTaskProcessor = JobTaskProcessor;
JobTaskProcessor.SCENE_GENERATE_RETRY_TIMES = 3;
JobTaskProcessor.LEGACY_STYLE_PHRASE = "温暖低饱和色调，快剪日常碎片+慢镜头感悟时刻，bgm轻柔转励志，节奏张弛有度";
exports.JobTaskProcessor = JobTaskProcessor = JobTaskProcessor_1 = __decorate([
    (0, bullmq_1.Processor)(jobs_enum_1.QueueName.JobTasks),
    __param(4, (0, bullmq_1.InjectQueue)(jobs_enum_1.QueueName.JobTasks)),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        model_gateway_service_1.ModelGatewayService,
        media_service_1.MediaService,
        config_1.ConfigService,
        bullmq_2.Queue])
], JobTaskProcessor);
//# sourceMappingURL=job-task.processor.js.map