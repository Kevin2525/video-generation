import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { ModelGatewayModule } from '../model-gateway/model-gateway.module';
import { SeriesController } from './series.controller';
import { SeriesService } from './series.service';

@Module({
  imports: [MediaModule, ModelGatewayModule],
  controllers: [SeriesController],
  providers: [SeriesService],
  exports: [SeriesService],
})
export class SeriesModule {}
