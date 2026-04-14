import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { QueueName } from '../common/enums/jobs.enum';
import { MediaModule } from '../media/media.module';
import { ModelGatewayModule } from '../model-gateway/model-gateway.module';
import { JobsController } from './jobs.controller';
import { JobTaskProcessor } from './processors/job-task.processor';
import { JobsService } from './jobs.service';

@Module({
  imports: [
    BullModule.registerQueue({
      name: QueueName.JobTasks,
    }),
    ModelGatewayModule,
    MediaModule,
  ],
  controllers: [JobsController],
  providers: [JobsService, JobTaskProcessor],
  exports: [JobsService],
})
export class JobsModule {}
