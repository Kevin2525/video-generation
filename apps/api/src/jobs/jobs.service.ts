import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import { JobStatus, Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { QueueName, JobName } from '../common/enums/jobs.enum';
import { PrismaService } from '../prisma/prisma.service';
import { CreateJobDto } from './dto/create-job.dto';

@Injectable()
export class JobsService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectQueue(QueueName.JobTasks) private readonly queue: Queue,
  ) {}

  async createAndEnqueue(dto: CreateJobDto) {
    const jobTask = await this.prisma.jobTask.create({
      data: {
        type: dto.type,
        provider: dto.provider,
        status: JobStatus.PENDING,
        payload: dto.payload as Prisma.InputJsonValue,
        createdBy: dto.createdBy,
        episodeId: dto.episodeId,
        sceneId: dto.sceneId,
        compositionId: dto.compositionId,
      },
    });

    await this.queue.add(
      JobName.RunTask,
      { taskId: jobTask.id },
      { removeOnComplete: true, removeOnFail: false },
    );

    return jobTask;
  }

  async get(taskId: string) {
    const task = await this.prisma.jobTask.findUnique({
      where: { id: taskId },
    });
    if (!task) {
      throw new NotFoundException('Job task not found');
    }
    return task;
  }

  async retry(taskId: string) {
    const task = await this.get(taskId);
    if (task.status !== JobStatus.FAILED) {
      return task;
    }
    if (task.retryCount >= task.maxRetries) {
      return task;
    }

    const updated = await this.prisma.jobTask.update({
      where: { id: task.id },
      data: {
        status: JobStatus.PENDING,
        errorMessage: null,
        providerError: Prisma.JsonNull,
        finishedAt: null,
      },
    });

    await this.queue.add(JobName.RunTask, { taskId: updated.id }, { removeOnComplete: true });
    return updated;
  }
}
