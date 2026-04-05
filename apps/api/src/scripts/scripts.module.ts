import { Module } from '@nestjs/common';
import { EpisodesModule } from '../episodes/episodes.module';
import { JobsModule } from '../jobs/jobs.module';
import { ModelGatewayModule } from '../model-gateway/model-gateway.module';
import { ScriptsController } from './scripts.controller';
import { ScriptsService } from './scripts.service';

@Module({
  imports: [JobsModule, EpisodesModule, ModelGatewayModule],
  controllers: [ScriptsController],
  providers: [ScriptsService],
  exports: [ScriptsService],
})
export class ScriptsModule {}
