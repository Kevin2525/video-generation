import { Module } from '@nestjs/common';
import { MediaController, MediaPublicController } from './media.controller';
import { MediaService } from './media.service';

@Module({
  controllers: [MediaController, MediaPublicController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
