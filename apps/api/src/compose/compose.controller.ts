import { Body, Controller, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { ModelGatewayService } from '../model-gateway/model-gateway.service';
import { ConfirmCompositionDto } from './dto/confirm-composition.dto';
import { CreateCompositionDto } from './dto/create-composition.dto';
import { ComposeService } from './compose.service';

@Controller('episodes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.Admin, RoleCode.Editor)
export class ComposeController {
  constructor(
    private readonly composeService: ComposeService,
    private readonly modelGatewayService: ModelGatewayService,
  ) {}

  @Get('compose/capabilities')
  async capabilities() {
    const capability = await this.modelGatewayService.ttsCapabilities();
    return {
      ttsAvailable: capability.available,
      ttsProviders: capability.providers,
      preferredTtsProvider: capability.preferredProvider,
      voiceOptions: capability.voiceOptions ?? [],
    };
  }

  @Post(':id/compose')
  compose(
    @Param('id') episodeId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: CreateCompositionDto,
  ) {
    return this.composeService.enqueueCompose(episodeId, userId, dto);
  }

  @Put(':id/compose/confirm')
  confirm(
    @Param('id') episodeId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: ConfirmCompositionDto,
  ) {
    return this.composeService.confirm(episodeId, userId, dto);
  }
}
