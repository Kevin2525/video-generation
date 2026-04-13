# Video Generation 部署说明

## 1. 环境要求
- Node.js 20+
- MySQL / Redis / MinIO（可使用 `infra/docker-compose.yml` 启动）

## 2. 解压后安装生产依赖
```bash
npm ci --omit=dev
```

## 3. 配置环境变量
- 复制并配置：`apps/api/.env.example -> apps/api/.env`
- 复制并配置：`apps/web/.env.example -> apps/web/.env.local`
- 注意：敏感信息建议使用 `_ENC` 或 `_FILE` 方式，不要明文入库。

## 4. 数据库初始化（首次部署）
```bash
npm run prisma:generate -w apps/api
npm run prisma:push -w apps/api
npm run prisma:seed -w apps/api
```

## 5. 启动服务
- API:
```bash
./bin/start-api.sh
```
- Web:
```bash
./bin/start-web.sh
```

可用 PM2/systemd 托管以上两个进程。
