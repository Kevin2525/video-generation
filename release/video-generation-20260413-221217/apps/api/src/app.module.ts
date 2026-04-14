import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { SeriesModule } from './series/series.module';
import { EpisodesModule } from './episodes/episodes.module';
import { ScriptsModule } from './scripts/scripts.module';
import { StoryboardModule } from './storyboard/storyboard.module';
import { ClipsModule } from './clips/clips.module';
import { ComposeModule } from './compose/compose.module';
import { MediaModule } from './media/media.module';
import { JobsModule } from './jobs/jobs.module';
import { ModelGatewayModule } from './model-gateway/model-gateway.module';
import { AuditModule } from './audit/audit.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: {
          host: configService.get<string>('REDIS_HOST', '127.0.0.1'),
          port: configService.get<number>('REDIS_PORT', 6379),
          password: configService.get<string>('REDIS_PASSWORD') || undefined,
        },
      }),
    }),
    PrismaModule,
    AuthModule,
    SeriesModule,
    EpisodesModule,
    ScriptsModule,
    StoryboardModule,
    ClipsModule,
    ComposeModule,
    MediaModule,
    JobsModule,
    ModelGatewayModule,
    AuditModule,
  ],
})
export class AppModule {}
