import { Body, Controller, Param, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { ConfirmScriptDto } from './dto/confirm-script.dto';
import { GenerateScriptDto } from './dto/generate-script.dto';
import { ScriptsService } from './scripts.service';

@Controller('episodes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.Admin, RoleCode.Editor)
export class ScriptsController {
  constructor(private readonly scriptsService: ScriptsService) {}

  @Post(':id/script/generate')
  generate(
    @Param('id') episodeId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: GenerateScriptDto,
  ) {
    return this.scriptsService.enqueueGenerate(episodeId, userId, dto);
  }

  @Put(':id/script/confirm')
  confirm(
    @Param('id') episodeId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: ConfirmScriptDto,
  ) {
    return this.scriptsService.confirm(episodeId, userId, dto);
  }
}
