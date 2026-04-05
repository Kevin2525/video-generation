import { Body, Controller, Param, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { GenerateClipsDto } from './dto/generate-clips.dto';
import { UpdateClipDto } from './dto/update-clip.dto';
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

  @Put('scenes/:id/clip')
  updateClip(
    @Param('id') sceneId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: UpdateClipDto,
  ) {
    return this.clipsService.regenerate(sceneId, userId, dto);
  }
}
