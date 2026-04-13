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
var StoryboardService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.StoryboardService = void 0;
const client_1 = require("@prisma/client");
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const episodes_service_1 = require("../episodes/episodes.service");
const jobs_service_1 = require("../jobs/jobs.service");
const media_service_1 = require("../media/media.service");
const model_gateway_service_1 = require("../model-gateway/model-gateway.service");
const prisma_service_1 = require("../prisma/prisma.service");
let StoryboardService = StoryboardService_1 = class StoryboardService {
    constructor(prisma, jobsService, episodesService, modelGatewayService, mediaService, auditService) {
        this.prisma = prisma;
        this.jobsService = jobsService;
        this.episodesService = episodesService;
        this.modelGatewayService = modelGatewayService;
        this.mediaService = mediaService;
        this.auditService = auditService;
    }
    async enqueueGenerate(episodeId, userId, dto) {
        const episode = await this.episodesService.getEpisode(episodeId);
        const selectedCharacterIds = (dto.selectedCharacterIds ?? [])
            .map((item) => item.trim())
            .filter(Boolean);
        const seriesCharacters = episode.series?.characters ?? [];
        if (seriesCharacters.length > 0 && selectedCharacterIds.length === 0) {
            throw new common_1.BadRequestException("请至少选择1个角色参考图后再批量生成关键帧");
        }
        if (selectedCharacterIds.length > 0) {
            const validIds = new Set(seriesCharacters.map((item) => item.id));
            const invalidId = selectedCharacterIds.find((item) => !validIds.has(item));
            if (invalidId) {
                throw new common_1.BadRequestException(`无效的角色选择：${invalidId}`);
            }
        }
        return this.jobsService.createAndEnqueue({
            type: client_1.JobType.KEYFRAME_GENERATION,
            provider: dto.provider ?? "doubao",
            payload: {
                episodeId,
                provider: dto.provider ?? "doubao",
                selectedCharacterIds,
            },
            createdBy: userId,
            episodeId,
        });
    }
    async regenerate(sceneId, userId, dto) {
        const scene = await this.prisma.storyboardScene.findUnique({
            where: { id: sceneId },
            include: {
                episode: {
                    include: {
                        series: {
                            include: {
                                characters: {
                                    orderBy: { sortOrder: "asc" },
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
            throw new common_1.NotFoundException("Scene not found");
        }
        const canceledSummary = await this.jobsService.cancelActiveKeyframeTasksByEpisode(scene.episodeId, "Canceled due to single-scene keyframe regeneration");
        if (canceledSummary.running > 0) {
            throw new common_1.BadRequestException("检测到该视频存在运行中的批量关键帧任务，系统已发起取消。请2-5秒后重试“优化并重生成关键帧”。");
        }
        const characterContext = await this.buildSeriesCharacterContext(scene.episode.series.characterProfile, scene.episode.series.characters);
        const customPrompt = this.sanitizeKeyframePrompt(dto.prompt?.trim() || "");
        const basePrompt = customPrompt ||
            this.buildKeyframePrompt(scene.episode.series.style, scene.scriptText, scene.sceneIndex);
        const prompt = this.withNoTextConstraint(basePrompt);
        const sanitizedDtoReferenceImageUrl = this.pickModelReachableUrl(dto.referenceImageUrl);
        const effectiveReferenceImageUrl = sanitizedDtoReferenceImageUrl ?? characterContext.primaryReferenceImageUrl;
        let generated;
        let lastError;
        for (let attempt = 1; attempt <= StoryboardService_1.GENERATE_RETRY_TIMES; attempt += 1) {
            const attemptPrompt = attempt === StoryboardService_1.GENERATE_RETRY_TIMES
                ? this.withHardIdentityConstraint(prompt)
                : prompt;
            try {
                const result = await this.modelGatewayService.generateImage({
                    prompt: attemptPrompt,
                    referenceImageUrl: effectiveReferenceImageUrl,
                    provider: "doubao",
                    strictProvider: true,
                });
                generated = {
                    imageUrl: result.imageUrl,
                    provider: result.provider ?? "doubao",
                };
                break;
            }
            catch (error) {
                lastError = error;
            }
        }
        if (!generated) {
            throw (lastError ??
                new Error("Keyframe generation failed after retries"));
        }
        const asset = await this.mediaService.createExternalMedia(generated.imageUrl, client_1.MediaType.IMAGE, "image/png", generated.provider);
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
        await this.episodesService.updateStatus(scene.episodeId, client_1.EpisodeStatus.FRAMED);
        await this.auditService.log(userId, "KEYFRAME_REGENERATED", "scene_keyframes", keyframe.id, {
            sceneId,
            episodeId: scene.episodeId,
        });
        return keyframe;
    }
    async generateScenePrompts(episodeId, userId, dto) {
        const episode = await this.prisma.episode.findUnique({
            where: { id: episodeId },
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
                scenes: { orderBy: { sceneIndex: "asc" } },
            },
        });
        if (!episode) {
            throw new common_1.NotFoundException("Episode not found");
        }
        const script = episode.scripts[0];
        const scriptText = script?.confirmedText ?? script?.rewrittenText ?? "";
        if (!scriptText.trim()) {
            throw new common_1.BadRequestException("请先完成脚本确认，再生成分镜提示语");
        }
        const sceneTexts = this.splitScenes(scriptText);
        if (sceneTexts.length === 0) {
            throw new common_1.BadRequestException("脚本内容不足以拆分分镜，请先优化脚本");
        }
        const forceRegenerate = dto.forceRegenerate ?? false;
        const sceneByIndex = new Map(episode.scenes.map((item) => [item.sceneIndex, item]));
        const upsertedScenes = [];
        for (let i = 0; i < sceneTexts.length; i += 1) {
            const sceneIndex = i + 1;
            const scriptTextLine = sceneTexts[i];
            const existing = sceneByIndex.get(sceneIndex);
            const scene = existing
                ? await this.prisma.storyboardScene.update({
                    where: { id: existing.id },
                    data: {
                        scriptText: scriptTextLine,
                        durationSec: 4,
                    },
                })
                : await this.prisma.storyboardScene.create({
                    data: {
                        episodeId: episode.id,
                        sceneIndex,
                        scriptText: scriptTextLine,
                        durationSec: 4,
                    },
                });
            upsertedScenes.push(scene);
        }
        await this.prisma.storyboardScene.deleteMany({
            where: {
                episodeId,
                sceneIndex: { gt: sceneTexts.length },
            },
        });
        const characterContext = await this.buildSeriesCharacterContext(episode.series.characterProfile, episode.series.characters);
        const updatedScenes = [];
        for (const scene of upsertedScenes) {
            const hasSavedPrompt = Boolean(scene.keyframePrompt?.trim());
            const shouldGenerate = forceRegenerate || !hasSavedPrompt;
            if (!shouldGenerate) {
                updatedScenes.push(scene);
                continue;
            }
            const prompt = await this.generateDirectedKeyframePrompt({
                style: episode.series.style,
                sceneText: scene.scriptText,
                sceneIndex: scene.sceneIndex,
                sceneTotal: sceneTexts.length,
                characterConsistency: characterContext.consistencyText,
            });
            const saved = await this.prisma.storyboardScene.update({
                where: { id: scene.id },
                data: {
                    keyframePrompt: prompt,
                    keyframePromptConfirmed: false,
                },
            });
            updatedScenes.push(saved);
        }
        await this.auditService.log(userId, "SCENE_PROMPTS_GENERATED", "storyboard_scenes", episodeId, {
            episodeId,
            sceneCount: updatedScenes.length,
            forceRegenerate,
        });
        return {
            scenes: updatedScenes
                .sort((a, b) => a.sceneIndex - b.sceneIndex)
                .map((scene) => ({
                id: scene.id,
                sceneIndex: scene.sceneIndex,
                scriptText: scene.scriptText,
                keyframePrompt: scene.keyframePrompt,
                keyframePromptConfirmed: scene.keyframePromptConfirmed,
            })),
        };
    }
    async updateScenePrompt(sceneId, userId, dto) {
        const scene = await this.prisma.storyboardScene.findUnique({
            where: { id: sceneId },
            include: {
                episode: {
                    include: {
                        scenes: { orderBy: { sceneIndex: "asc" } },
                        series: {
                            include: {
                                characters: {
                                    orderBy: { sortOrder: "asc" },
                                    include: { imageAsset: true },
                                },
                            },
                        },
                    },
                },
            },
        });
        if (!scene) {
            throw new common_1.NotFoundException("Scene not found");
        }
        const regenerate = dto.regenerate === true;
        let prompt = "";
        if (regenerate) {
            const characterContext = await this.buildSeriesCharacterContext(scene.episode.series.characterProfile, scene.episode.series.characters);
            prompt = await this.generateDirectedKeyframePrompt({
                style: scene.episode.series.style,
                sceneText: scene.scriptText,
                sceneIndex: scene.sceneIndex,
                sceneTotal: scene.episode.scenes.length,
                characterConsistency: characterContext.consistencyText,
            });
        }
        else {
            const normalized = this.ensureNoTextConstraint(this.sanitizeKeyframePrompt(dto.prompt?.trim() || ""));
            if (!normalized) {
                throw new common_1.BadRequestException("提示语不能为空");
            }
            prompt = normalized;
        }
        const updated = await this.prisma.storyboardScene.update({
            where: { id: sceneId },
            data: {
                keyframePrompt: prompt,
                keyframePromptConfirmed: false,
            },
        });
        await this.auditService.log(userId, "SCENE_PROMPT_UPDATED", "storyboard_scenes", sceneId, {
            sceneId,
            episodeId: scene.episodeId,
            regenerate,
        });
        return {
            id: updated.id,
            sceneIndex: updated.sceneIndex,
            scriptText: updated.scriptText,
            keyframePrompt: updated.keyframePrompt,
            keyframePromptConfirmed: updated.keyframePromptConfirmed,
        };
    }
    async confirmScenePrompts(episodeId, userId, dto) {
        const scenes = await this.prisma.storyboardScene.findMany({
            where: { episodeId },
            orderBy: { sceneIndex: "asc" },
        });
        if (scenes.length === 0) {
            throw new common_1.BadRequestException("暂无分镜，请先确认脚本并生成分镜提示语");
        }
        const sceneIdSet = new Set(scenes.map((item) => item.id));
        const promptInputMap = new Map();
        for (const item of dto.prompts) {
            if (!sceneIdSet.has(item.sceneId)) {
                throw new common_1.BadRequestException(`无效分镜ID：${item.sceneId}`);
            }
            const normalized = this.ensureNoTextConstraint(this.sanitizeKeyframePrompt(item.prompt?.trim() || ""));
            if (!normalized) {
                throw new common_1.BadRequestException("存在空的分镜提示语，请补充后再确认");
            }
            promptInputMap.set(item.sceneId, normalized);
        }
        const updates = scenes.map((scene) => {
            const mergedPrompt = promptInputMap.get(scene.id) ??
                this.ensureNoTextConstraint(this.sanitizeKeyframePrompt(scene.keyframePrompt?.trim() || ""));
            if (!mergedPrompt) {
                throw new common_1.BadRequestException(`分镜 ${scene.sceneIndex} 缺少关键帧提示语`);
            }
            return this.prisma.storyboardScene.update({
                where: { id: scene.id },
                data: {
                    keyframePrompt: mergedPrompt,
                    keyframePromptConfirmed: true,
                },
            });
        });
        const confirmedScenes = await this.prisma.$transaction(updates);
        await this.auditService.log(userId, "SCENE_PROMPTS_CONFIRMED", "storyboard_scenes", episodeId, {
            episodeId,
            sceneCount: confirmedScenes.length,
        });
        return {
            scenes: confirmedScenes.map((scene) => ({
                id: scene.id,
                sceneIndex: scene.sceneIndex,
                scriptText: scene.scriptText,
                keyframePrompt: scene.keyframePrompt,
                keyframePromptConfirmed: scene.keyframePromptConfirmed,
            })),
        };
    }
    async buildSeriesCharacterContext(fallbackCharacterProfile, characters) {
        const effectiveCharacters = this.pickCharactersForGeneration(characters);
        const detailLines = [
            "角色一致性约束：",
            "- 所有分镜必须保持同一角色主体一致：脸型、五官、发型轮廓、年龄感和体态特征稳定。",
            "- 参考图仅用于锁定角色身份，不用于复制参考图中的动作、服装、妆造、背景与构图。",
            "- 服装、妆造、配饰可根据分镜场景进行变化，但必须与角色身份一致且可识别为同一人。",
            "- 除非分镜文案明确要求，不新增主角色，不替换既有角色形象。",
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
            "- 画面中严禁出现任何字幕、文字、标语、台词气泡、logo、水印、贴纸与可读字符。",
            "- 禁止在画面中渲染与分镜文本相关的文字信息。",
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
    buildKeyframePrompt(style, sceneText, sceneIndex) {
        return [
            `风格：${this.buildSceneStyle(style, sceneText)}`,
            sceneIndex ? `分镜：第${sceneIndex}镜` : "",
            `分镜内容：${sceneText}`,
            "镜头要求：电影感、构图清晰、主体突出、细节真实、光影自然、1080x1920竖屏。",
            ...this.buildSceneVisualHints(sceneText),
            ...this.buildCharacterActionAndWardrobeHints(sceneText, sceneIndex ?? 1),
            "- 背景必须根据当前分镜场景重建，禁止复用参考图中的背景、房间布局、景别和机位。",
            "- 该分镜的动作、服装、妆造、道具与景别必须服务当前场景，不要与其他分镜雷同。",
            "角色动作、肢体、服装与道具以分镜场景为准，避免照搬参考图中的姿态与穿搭。",
            "不要输出任何角色设定描述文本，角色一致性由参考图约束。",
        ]
            .filter(Boolean)
            .join("\n");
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
            .replaceAll(StoryboardService_1.LEGACY_STYLE_PHRASE, "")
            .replace(/温暖低饱和色调\s*[，,、;；]?\s*快剪日常碎片\+?慢镜头感悟时刻\s*[，,、;；]?\s*bgm轻柔转励志\s*[，,、;；]?\s*节奏张弛有度/g, "")
            .replace(/\s{2,}/g, " ")
            .replace(/^[，,、;；\s]+|[，,、;；\s]+$/g, "")
            .trim();
    }
    sanitizeKeyframePrompt(prompt) {
        if (!prompt)
            return "";
        const withoutLegacyCharacterSection = prompt
            .replaceAll(StoryboardService_1.LEGACY_STYLE_PHRASE, "")
            .replace(/温暖低饱和色调\s*[，,、;；]?\s*快剪日常碎片\+?慢镜头感悟时刻\s*[，,、;；]?\s*bgm轻柔转励志\s*[，,、;；]?\s*节奏张弛有度/g, "")
            .replace(/角色一致性约束[:：][\s\S]*?(?=分镜内容[:：])/g, "")
            .replace(/(?:^|\n)\s*-\s*.*参考图[:：].*(?=\n|$)/g, "")
            .replace(/(?:^|\n)\s*-\s*角色设定[:：].*(?=\n|$)/g, "")
            .replace(/(?:^|\n)\s*-\s*.*同一角色.*(?=\n|$)/g, "");
        return withoutLegacyCharacterSection
            .split("\n")
            .map((line) => line.trim())
            .filter(Boolean)
            .join("\n");
    }
    ensureNoTextConstraint(prompt) {
        if (!prompt)
            return "";
        if (prompt.includes("画面约束：")) {
            return prompt;
        }
        return this.withNoTextConstraint(prompt);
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
    async generateDirectedKeyframePrompt(input) {
        const prompt = await this.modelGatewayService.generateKeyframePrompt({
            style: input.style,
            sceneText: input.sceneText,
            sceneIndex: input.sceneIndex,
            sceneTotal: input.sceneTotal,
            characterConsistency: input.characterConsistency,
        });
        const normalized = this.sanitizeKeyframePrompt(prompt);
        if (!normalized) {
            return this.withNoTextConstraint(this.buildKeyframePrompt(input.style, input.sceneText, input.sceneIndex));
        }
        return this.ensureNoTextConstraint(normalized);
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
};
exports.StoryboardService = StoryboardService;
StoryboardService.GENERATE_RETRY_TIMES = 3;
StoryboardService.LEGACY_STYLE_PHRASE = "温暖低饱和色调，快剪日常碎片+慢镜头感悟时刻，bgm轻柔转励志，节奏张弛有度";
exports.StoryboardService = StoryboardService = StoryboardService_1 = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        jobs_service_1.JobsService,
        episodes_service_1.EpisodesService,
        model_gateway_service_1.ModelGatewayService,
        media_service_1.MediaService,
        audit_service_1.AuditService])
], StoryboardService);
//# sourceMappingURL=storyboard.service.js.map