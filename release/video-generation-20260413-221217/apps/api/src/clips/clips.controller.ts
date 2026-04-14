import { Body, Controller, Param, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { GenerateClipsDto } from './dto/generate-clips.dto';
import { UpdateClipDto } from './dto/update-clip.dto';
import { GenerateClipPromptsDto } from './dto/generate-clip-prompts.dto';
import { UpdateClipPromptDto } from './dto/update-clip-prompt.dto';
import { ConfirmClipPromptsDto } from './dto/confirm-clip-prompts.dto';
import { ClipsService } from './clips.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.Admin, RoleCode.Editor)
export class ClipsController {
  constructor(private readonly clipsService: ClipsService) {}

  @Post('episodes/:id/scenes/clips/generate')
  generate(
    @Param('id') episodeId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: GenerateClipsDto,
  ) {
    return this.clipsService.enqueueGenerate(episodeId, userId, dto);
  }

  @Post('episodes/:id/scenes/clips/prompts/generate')
  generateClipPrompts(
    @Param('id') episodeId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: GenerateClipPromptsDto,
  ) {
    return this.clipsService.generateClipPrompts(episodeId, userId, dto);
  }

  @Put('scenes/:id/clip-prompt')
  updateClipPrompt(
    @Param('id') sceneId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: UpdateClipPromptDto,
  ) {
    return this.clipsService.updateClipPrompt(sceneId, userId, dto);
  }

  @Put('episodes/:id/scenes/clips/prompts/confirm')
  confirmClipPrompts(
    @Param('id') episodeId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: ConfirmClipPromptsDto,
  ) {
    return this.clipsService.confirmClipPrompts(episodeId, userId, dto);
  }

  @Put('scenes/:id/clip')
  updateClip(
    @Param('id') sceneId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: UpdateClipDto,
  ) {
    return this.clipsService.regenerate(sceneId, userId, dto);
  }
}
