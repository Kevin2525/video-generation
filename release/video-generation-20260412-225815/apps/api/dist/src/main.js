"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const config_1 = require("@nestjs/config");
const app_module_1 = require("./app.module");
const secrets_1 = require("./common/config/secrets");
async function bootstrap() {
    (0, secrets_1.bootstrapSecretsEnv)();
    const app = await core_1.NestFactory.create(app_module_1.AppModule);
    const config = app.get(config_1.ConfigService);
    app.setGlobalPrefix('api');
    app.enableCors({
        origin: config.get('CORS_ORIGIN', 'http://localhost:3000'),
        credentials: true,
    });
    app.useGlobalPipes(new common_1.ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
    }));
    const port = config.get('PORT', 4000);
    await app.listen(port);
}
bootstrap();
//# sourceMappingURL=main.js.map