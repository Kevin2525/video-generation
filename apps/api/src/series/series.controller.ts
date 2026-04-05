import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { CreateSeriesDto } from './dto/create-series.dto';
import { ListSeriesDto } from './dto/list-series.dto';
import { SeriesService } from './series.service';

@Controller('series')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(RoleCode.Admin, RoleCode.Editor)
export class SeriesController {
  constructor(private readonly seriesService: SeriesService) {}

  @Post()
  create(@CurrentUser('sub') userId: string, @Body() dto: CreateSeriesDto) {
    return this.seriesService.create(userId, dto);
  }

  @Get()
  list(@Query() query: ListSeriesDto) {
    return this.seriesService.list(query);
  }

  @Get(':id')
  getById(@Param('id') id: string) {
    return this.seriesService.getById(id);
  }

  @Post(':id/copy')
  copy(@Param('id') id: string, @CurrentUser('sub') userId: string) {
    return this.seriesService.copy(id, userId);
  }
}
