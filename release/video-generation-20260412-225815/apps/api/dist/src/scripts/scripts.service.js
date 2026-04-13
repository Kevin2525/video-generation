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
exports.ScriptsService = void 0;
const client_1 = require("@prisma/client");
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const episodes_service_1 = require("../episodes/episodes.service");
const jobs_service_1 = require("../jobs/jobs.service");
const prisma_service_1 = require("../prisma/prisma.service");
let ScriptsService = class ScriptsService {
    constructor(prisma, jobsService, episodesService, auditService) {
        this.prisma = prisma;
        this.jobsService = jobsService;
        this.episodesService = episodesService;
        this.auditService = auditService;
    }
    async enqueueGenerate(episodeId, userId, dto) {
        await this.episodesService.getEpisode(episodeId);
        const textInputs = (dto.textInputs ?? [])
            .map((text) => text.trim())
            .filter(Boolean);
        const referenceMediaIds = (dto.referenceMediaIds ?? [])
            .map((id) => id.trim())
            .filter(Boolean);
        if (textInputs.length === 0 && referenceMediaIds.length === 0) {
            throw new common_1.BadRequestException("请至少输入文案，或提供可ASR的参考媒体");
        }
        return this.jobsService.createAndEnqueue({
            type: client_1.JobType.SCRIPT_GENERATION,
            provider: "doubao",
            payload: {
                episodeId,
                textInputs,
                referenceMediaIds,
            },
            createdBy: userId,
            episodeId,
        });
    }
    async confirm(episodeId, userId, dto) {
        const script = dto.scriptId
            ? await this.prisma.episodeScript.findFirst({
                where: { id: dto.scriptId, episodeId },
            })
            : await this.prisma.episodeScript.findFirst({
                where: { episodeId },
                orderBy: { version: "desc" },
            });
        if (!script) {
            throw new common_1.NotFoundException("Script not found");
        }
        const updated = await this.prisma.episodeScript.update({
            where: { id: script.id },
            data: { confirmedText: dto.confirmedText },
        });
        await this.prisma.storyboardScene.updateMany({
            where: { episodeId },
            data: {
                keyframePrompt: null,
                keyframePromptConfirmed: false,
            },
        });
        await this.episodesService.updateStatus(episodeId, client_1.EpisodeStatus.SCRIPTED);
        await this.auditService.log(userId, "SCRIPT_CONFIRMED", "episode_scripts", script.id, {
            episodeId,
            version: updated.version,
        });
        return updated;
    }
};
exports.ScriptsService = ScriptsService;
exports.ScriptsService = ScriptsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        jobs_service_1.JobsService,
        episodes_service_1.EpisodesService,
        audit_service_1.AuditService])
], ScriptsService);
//# sourceMappingURL=scripts.service.js.map