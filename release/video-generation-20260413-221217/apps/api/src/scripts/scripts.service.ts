import { EpisodeStatus, JobType } from "@prisma/client";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import { EpisodesService } from "../episodes/episodes.service";
import { JobsService } from "../jobs/jobs.service";
import { PrismaService } from "../prisma/prisma.service";
import { ConfirmScriptDto } from "./dto/confirm-script.dto";
import { GenerateScriptDto } from "./dto/generate-script.dto";

@Injectable()
export class ScriptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobsService: JobsService,
    private readonly episodesService: EpisodesService,
    private readonly auditService: AuditService,
  ) {}

  async enqueueGenerate(
    episodeId: string,
    userId: string,
    dto: GenerateScriptDto,
  ) {
    await this.episodesService.getEpisode(episodeId);
    const textInputs = (dto.textInputs ?? [])
      .map((text) => text.trim())
      .filter(Boolean);
    const referenceMediaIds = (dto.referenceMediaIds ?? [])
      .map((id) => id.trim())
      .filter(Boolean);
    if (textInputs.length === 0 && referenceMediaIds.length === 0) {
      throw new BadRequestException("请至少输入文案，或提供可ASR的参考媒体");
    }

    return this.jobsService.createAndEnqueue({
      type: JobType.SCRIPT_GENERATION,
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

  async confirm(episodeId: string, userId: string, dto: ConfirmScriptDto) {
    const script = dto.scriptId
      ? await this.prisma.episodeScript.findFirst({
          where: { id: dto.scriptId, episodeId },
        })
      : await this.prisma.episodeScript.findFirst({
          where: { episodeId },
          orderBy: { version: "desc" },
        });
    if (!script) {
      throw new NotFoundException("Script not found");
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

    await this.episodesService.updateStatus(episodeId, EpisodeStatus.SCRIPTED);
    await this.auditService.log(
      userId,
      "SCRIPT_CONFIRMED",
      "episode_scripts",
      script.id,
      {
        episodeId,
        version: updated.version,
      },
    );

    return updated;
  }
}
