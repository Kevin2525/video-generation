import { Body, Controller, Param, Post, Put, UseGuards } from "@nestjs/common";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import { Roles } from "../common/decorators/roles.decorator";
import { RoleCode } from "../common/enums/role.enum";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { ConfirmScenePromptsDto } from "./dto/confirm-scene-prompts.dto";
import { GenerateKeyframesDto } from "./dto/generate-keyframes.dto";
import { GenerateScenePromptsDto } from "./dto/generate-scene-prompts.dto";
import { UpdateScenePromptDto } from "./dto/update-scene-prompt.dto";
import { UpdateKeyframeDto } from "./dto/update-keyframe.dto";
import { StoryboardService } from "./storyboard.service";

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.Admin, RoleCode.Editor)
export class StoryboardController {
  constructor(private readonly storyboardService: StoryboardService) {}

  @Post("episodes/:id/scenes/keyframes/generate")
  generate(
    @Param("id") episodeId: string,
    @CurrentUser("sub") userId: string,
    @Body() dto: GenerateKeyframesDto,
  ) {
    return this.storyboardService.enqueueGenerate(episodeId, userId, dto);
  }

  @Post("episodes/:id/scenes/prompts/generate")
  generateScenePrompts(
    @Param("id") episodeId: string,
    @CurrentUser("sub") userId: string,
    @Body() dto: GenerateScenePromptsDto,
  ) {
    return this.storyboardService.generateScenePrompts(episodeId, userId, dto);
  }

  @Put("scenes/:id/prompt")
  updateScenePrompt(
    @Param("id") sceneId: string,
    @CurrentUser("sub") userId: string,
    @Body() dto: UpdateScenePromptDto,
  ) {
    return this.storyboardService.updateScenePrompt(sceneId, userId, dto);
  }

  @Put("episodes/:id/scenes/prompts/confirm")
  confirmScenePrompts(
    @Param("id") episodeId: string,
    @CurrentUser("sub") userId: string,
    @Body() dto: ConfirmScenePromptsDto,
  ) {
    return this.storyboardService.confirmScenePrompts(episodeId, userId, dto);
  }

  @Put("scenes/:id/keyframe")
  updateKeyframe(
    @Param("id") sceneId: string,
    @CurrentUser("sub") userId: string,
    @Body() dto: UpdateKeyframeDto,
  ) {
    return this.storyboardService.regenerate(sceneId, userId, dto);
  }
}
