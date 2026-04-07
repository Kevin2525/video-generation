# 视频生成系统（Web 后台 MVP）

## 技术栈
- 前端：Next.js 15 (`apps/web`)
- 后端：NestJS 11 + Prisma + BullMQ (`apps/api`)
- 存储：MySQL + Redis + MinIO(S3 兼容)
- 任务：异步队列 + 状态机 (`PENDING -> RUNNING -> SUCCEEDED | FAILED | CANCELED`)
- 模型：豆包（文生图/文生视频/ASR/TTS）+ SeedDance（文生视频）统一网关

## 快速启动
1. 启动基础设施
```bash
cp infra/.env.example infra/.env
docker compose --env-file infra/.env -f infra/docker-compose.yml up -d
```

2. 安装依赖
```bash
npm install
```

3. 配置环境变量
```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
```

4. 配置密文密钥（禁止明文敏感信息）
```bash
# 生成主密钥（示例）
export SECRETS_MASTER_KEY="$(openssl rand -base64 32)"

# 生成密文字段（示例）
npm run secrets:encrypt -w apps/api -- JWT_SECRET "replace-with-jwt-secret"
npm run secrets:encrypt -w apps/api -- DOUBAO_API_KEY "replace-with-doubao-key"
npm run secrets:encrypt -w apps/api -- S3_ACCESS_KEY "replace-with-s3-access"
npm run secrets:encrypt -w apps/api -- S3_SECRET_KEY "replace-with-s3-secret"
npm run secrets:encrypt -w apps/api -- DATABASE_URL "mysql://user:password@127.0.0.1:3306/video_generation"
npm run secrets:encrypt -w apps/api -- SEED_ADMIN_PASSWORD "replace-with-admin-password"
```

将上述输出的 `*_ENC=enc:v1:...` 写入 `apps/api/.env`，不要写入明文 `API key / password / secret`。

5. 初始化数据库与管理员
```bash
npm run prisma:generate -w apps/api
npm run prisma:push -w apps/api
npm run prisma:seed -w apps/api
```

6. 启动前后端
```bash
npm run dev:api
npm run dev:web
```

## 核心 API（v1）
- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/series`
- `GET /api/series?keyword&sort`
- `POST /api/series/:id/copy`
- `POST /api/series/:id/episodes`
- `GET /api/series/:id/episodes`
- `GET /api/episodes/:id`
- `POST /api/episodes/:id/script/generate`
- `PUT /api/episodes/:id/script/confirm`
- `POST /api/episodes/:id/scenes/keyframes/generate`
- `PUT /api/scenes/:id/keyframe`
- `POST /api/episodes/:id/scenes/clips/generate`
- `PUT /api/scenes/:id/clip`
- `POST /api/episodes/:id/compose`
- `PUT /api/episodes/:id/compose/confirm`
- `GET /api/jobs/:jobId`
- `POST /api/jobs/:jobId/retry`
- `POST /api/media/upload-url`
- `POST /api/media/register`
- `GET /api/media/:id/presigned-url`
