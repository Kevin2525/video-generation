"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const bullmq_1 = require("@nestjs/bullmq");
const prisma_module_1 = require("./prisma/prisma.module");
const auth_module_1 = require("./auth/auth.module");
const series_module_1 = require("./series/series.module");
const episodes_module_1 = require("./episodes/episodes.module");
const scripts_module_1 = require("./scripts/scripts.module");
const storyboard_module_1 = require("./storyboard/storyboard.module");
const clips_module_1 = require("./clips/clips.module");
const compose_module_1 = require("./compose/compose.module");
const media_module_1 = require("./media/media.module");
const jobs_module_1 = require("./jobs/jobs.module");
const model_gateway_module_1 = require("./model-gateway/model-gateway.module");
const audit_module_1 = require("./audit/audit.module");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            config_1.ConfigModule.forRoot({ isGlobal: true }),
            bullmq_1.BullModule.forRootAsync({
                inject: [config_1.ConfigService],
                useFactory: (configService) => ({
                    connection: {
                        host: configService.get('REDIS_HOST', '127.0.0.1'),
                        port: configService.get('REDIS_PORT', 6379),
                        password: configService.get('REDIS_PASSWORD') || undefined,
                    },
                }),
            }),
            prisma_module_1.PrismaModule,
            auth_module_1.AuthModule,
            series_module_1.SeriesModule,
            episodes_module_1.EpisodesModule,
            scripts_module_1.ScriptsModule,
            storyboard_module_1.StoryboardModule,
            clips_module_1.ClipsModule,
            compose_module_1.ComposeModule,
            media_module_1.MediaModule,
            jobs_module_1.JobsModule,
            model_gateway_module_1.ModelGatewayModule,
            audit_module_1.AuditModule,
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map