import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RoleCode } from '../common/enums/role.enum';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AddSeriesCharacterDto } from './dto/add-series-character.dto';
import { CreateSeriesDto } from './dto/create-series.dto';
import { GenerateCharacterImageDto } from './dto/generate-character-image.dto';
import { GenerateSeriesFrameworkDto } from './dto/generate-series-framework.dto';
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

  @Post('characters/generate-image')
  generateCharacterImage(@CurrentUser('sub') userId: string, @Body() dto: GenerateCharacterImageDto) {
    return this.seriesService.generateCharacterImage(userId, dto);
  }

  @Post('framework/generate')
  generateFramework(@CurrentUser('sub') userId: string, @Body() dto: GenerateSeriesFrameworkDto) {
    return this.seriesService.generateFramework(userId, dto);
  }

  @Post(':id/characters')
  addCharacter(
    @Param('id') id: string,
    @CurrentUser('sub') userId: string,
    @Body() dto: AddSeriesCharacterDto,
  ) {
    return this.seriesService.addCharacter(id, userId, dto);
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
