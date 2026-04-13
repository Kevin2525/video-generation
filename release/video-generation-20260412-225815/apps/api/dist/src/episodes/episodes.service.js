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
exports.EpisodesService = void 0;
const client_1 = require("@prisma/client");
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const prisma_service_1 = require("../prisma/prisma.service");
let EpisodesService = class EpisodesService {
    constructor(prisma, auditService) {
        this.prisma = prisma;
        this.auditService = auditService;
    }
    async create(seriesId, userId, dto) {
        const series = await this.prisma.videoSeries.findUnique({ where: { id: seriesId } });
        if (!series) {
            throw new common_1.NotFoundException('Series not found');
        }
        const episode = await this.prisma.$transaction(async (tx) => {
            const created = await tx.episode.create({
                data: {
                    seriesId,
                    title: dto.title,
                    createdBy: userId,
                    status: client_1.EpisodeStatus.DRAFT,
                },
            });
            await tx.videoSeries.update({
                where: { id: seriesId },
                data: { videoCount: { increment: 1 } },
            });
            return created;
        });
        await this.auditService.log(userId, 'EPISODE_CREATED', 'episodes', episode.id, {
            seriesId,
            title: episode.title,
        });
        return episode;
    }
    listBySeries(seriesId) {
        return this.prisma.episode.findMany({
            where: { seriesId },
            include: {
                scripts: { orderBy: { createdAt: 'desc' }, take: 1 },
                compositions: { orderBy: { createdAt: 'desc' }, take: 1 },
            },
            orderBy: { createdAt: 'desc' },
        });
    }
    async getEpisode(episodeId) {
        const episode = await this.prisma.episode.findUnique({
            where: { id: episodeId },
            include: {
                series: {
                    include: {
                        characters: {
                            orderBy: { sortOrder: 'asc' },
                            include: { imageAsset: true },
                        },
                    },
                },
                scripts: { orderBy: { version: 'desc' } },
                scenes: {
                    orderBy: { sceneIndex: 'asc' },
                    include: {
                        keyframes: { orderBy: { version: 'desc' }, include: { media: true } },
                        clips: { orderBy: { version: 'desc' }, include: { media: true } },
                    },
                },
                compositions: {
                    orderBy: { createdAt: 'desc' },
                    include: { narration: true, output: true },
                },
            },
        });
        if (!episode) {
            throw new common_1.NotFoundException('Episode not found');
        }
        return episode;
    }
    updateStatus(episodeId, status) {
        return this.prisma.episode.update({
            where: { id: episodeId },
            data: { status },
        });
    }
};
exports.EpisodesService = EpisodesService;
exports.EpisodesService = EpisodesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        audit_service_1.AuditService])
], EpisodesService);
//# sourceMappingURL=episodes.service.js.map