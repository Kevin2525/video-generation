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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ComposeService = void 0;
const client_1 = require("@prisma/client");
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const episodes_service_1 = require("../episodes/episodes.service");
const jobs_service_1 = require("../jobs/jobs.service");
const model_gateway_service_1 = require("../model-gateway/model-gateway.service");
const prisma_service_1 = require("../prisma/prisma.service");
let ComposeService = class ComposeService {
    constructor(prisma, jobsService, episodesService, auditService, modelGatewayService) {
        this.prisma = prisma;
        this.jobsService = jobsService;
        this.episodesService = episodesService;
        this.auditService = auditService;
        this.modelGatewayService = modelGatewayService;
    }
    async enqueueCompose(episodeId, userId, dto) {
        await this.episodesService.getEpisode(episodeId);
        const narrationMode = dto.narrationMode ?? 'tts';
        const ttsCapability = await this.modelGatewayService.ttsCapabilities();
        if (narrationMode === 'tts' &&
            !ttsCapability.available) {
            throw new common_1.BadRequestException('当前环境未配置 TTS Provider，请切换为“上传音频”并上传旁白后再重试');
        }
        if (narrationMode === 'upload' && !dto.narrationAssetId) {
            throw new common_1.BadRequestException('当前为上传旁白模式，请先上传旁白音频后再生成成片');
        }
        const composition = await this.prisma.composition.create({
            data: {
                episodeId,
                transitionConfig: {
                    ...(dto.transitionConfig ?? {}),
                    previewOnly: dto.previewOnly ?? false,
                    previewDurationSec: dto.previewDurationSec,
                },
                subtitleConfig: dto.subtitleConfig,
                narrationAssetId: dto.narrationAssetId,
                status: client_1.JobStatus.PENDING,
            },
        });
        return this.jobsService.createAndEnqueue({
            type: client_1.JobType.COMPOSITION,
            provider: 'ffmpeg',
            payload: {
                episodeId,
                compositionId: composition.id,
                narrationMode: dto.narrationMode ?? 'tts',
                narrationAssetId: dto.narrationAssetId,
                voice: dto.voice ?? 'female_warm_zh',
                previewOnly: dto.previewOnly ?? false,
                previewDurationSec: dto.previewDurationSec,
            },
            createdBy: userId,
            episodeId,
            compositionId: composition.id,
        });
    }
    async confirm(episodeId, userId, dto) {
        const composition = dto.compositionId
            ? await this.prisma.composition.findFirst({
                where: { id: dto.compositionId, episodeId },
            })
            : await this.prisma.composition.findFirst({
                where: { episodeId },
                orderBy: { createdAt: 'desc' },
            });
        if (!composition) {
            throw new common_1.NotFoundException('Composition not found');
        }
        const updated = await this.prisma.composition.update({
            where: { id: composition.id },
            data: { status: client_1.JobStatus.SUCCEEDED },
        });
        await this.episodesService.updateStatus(episodeId, client_1.EpisodeStatus.PUBLISHED);
        await this.auditService.log(userId, 'COMPOSITION_CONFIRMED', 'compositions', composition.id, {
            episodeId,
        });
        return updated;
    }
};
exports.ComposeService = ComposeService;
exports.ComposeService = ComposeService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        jobs_service_1.JobsService,
        episodes_service_1.EpisodesService,
        audit_service_1.AuditService,
        model_gateway_service_1.ModelGatewayService])
], ComposeService);
//# sourceMappingURL=compose.service.js.map