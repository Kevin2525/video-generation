import { Module } from '@nestjs/common';
import { EpisodesModule } from '../episodes/episodes.module';
import { JobsModule } from '../jobs/jobs.module';
import { ModelGatewayModule } from '../model-gateway/model-gateway.module';
import { ComposeController } from './compose.controller';
import { ComposeRendererService } from './compose-renderer.service';
import { ComposeService } from './compose.service';

@Module({
  imports: [JobsModule, EpisodesModule, ModelGatewayModule],
  controllers: [ComposeController],
  providers: [ComposeService, ComposeRendererService],
  exports: [ComposeService, ComposeRendererService],
})
export class ComposeModule {}
