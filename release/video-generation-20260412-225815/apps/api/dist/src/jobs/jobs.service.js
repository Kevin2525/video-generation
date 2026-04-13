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
Object.defineProperty(exports, "__esModule", { value: true });
exports.JobsService = void 0;
const bullmq_1 = require("@nestjs/bullmq");
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
const bullmq_2 = require("bullmq");
const jobs_enum_1 = require("../common/enums/jobs.enum");
const prisma_service_1 = require("../prisma/prisma.service");
let JobsService = class JobsService {
    constructor(prisma, queue) {
        this.prisma = prisma;
        this.queue = queue;
    }
    async createAndEnqueue(dto) {
        const jobTask = await this.prisma.jobTask.create({
            data: {
                type: dto.type,
                provider: dto.provider,
                status: client_1.JobStatus.PENDING,
                payload: dto.payload,
                createdBy: dto.createdBy,
                episodeId: dto.episodeId,
                sceneId: dto.sceneId,
                compositionId: dto.compositionId,
            },
        });
        await this.queue.add(jobs_enum_1.JobName.RunTask, { taskId: jobTask.id }, { removeOnComplete: true, removeOnFail: false });
        return jobTask;
    }
    async get(taskId) {
        const task = await this.prisma.jobTask.findUnique({
            where: { id: taskId },
        });
        if (!task) {
            throw new common_1.NotFoundException('Job task not found');
        }
        return task;
    }
    async retry(taskId) {
        const task = await this.get(taskId);
        if (task.status !== client_1.JobStatus.FAILED) {
            return task;
        }
        if (task.retryCount >= task.maxRetries) {
            return task;
        }
        const updated = await this.prisma.jobTask.update({
            where: { id: task.id },
            data: {
                status: client_1.JobStatus.PENDING,
                errorMessage: null,
                providerError: client_1.Prisma.JsonNull,
                finishedAt: null,
            },
        });
        await this.queue.add(jobs_enum_1.JobName.RunTask, { taskId: updated.id }, { removeOnComplete: true });
        return updated;
    }
    async cancelActiveKeyframeTasksByEpisode(episodeId, reason) {
        const activeTasks = await this.prisma.jobTask.findMany({
            where: {
                episodeId,
                type: client_1.JobType.KEYFRAME_GENERATION,
                status: { in: [client_1.JobStatus.PENDING, client_1.JobStatus.RUNNING] },
            },
            select: {
                id: true,
                status: true,
            },
        });
        if (activeTasks.length === 0) {
            return { total: 0, pending: 0, running: 0 };
        }
        const now = new Date();
        await this.prisma.jobTask.updateMany({
            where: {
                id: { in: activeTasks.map((item) => item.id) },
            },
            data: {
                status: client_1.JobStatus.CANCELED,
                errorMessage: reason,
                nextRunAt: null,
                finishedAt: now,
            },
        });
        const pending = activeTasks.filter((item) => item.status === client_1.JobStatus.PENDING).length;
        const running = activeTasks.filter((item) => item.status === client_1.JobStatus.RUNNING).length;
        return {
            total: activeTasks.length,
            pending,
            running,
        };
    }
};
exports.JobsService = JobsService;
exports.JobsService = JobsService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, bullmq_1.InjectQueue)(jobs_enum_1.QueueName.JobTasks)),
    __metadata("design:paramtypes", [prisma_service_1.PrismaService,
        bullmq_2.Queue])
], JobsService);
//# sourceMappingURL=jobs.service.js.map