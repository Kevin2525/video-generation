import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CreateEpisodeDto } from './dto/create-episode.dto';
import { EpisodesService } from './episodes.service';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.Admin, RoleCode.Editor)
export class EpisodesController {
  constructor(private readonly episodesService: EpisodesService) {}

  @Post('series/:seriesId/episodes')
  create(
    @Param('seriesId') seriesId: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: CreateEpisodeDto,
  ) {
    return this.episodesService.create(seriesId, userId, dto);
  }

  @Get('series/:seriesId/episodes')
  listBySeries(@Param('seriesId') seriesId: string) {
    return this.episodesService.listBySeries(seriesId);
  }

  @Get('episodes/:id')
  getEpisode(@Param('id') id: string) {
    return this.episodesService.getEpisode(id);
  }
}
