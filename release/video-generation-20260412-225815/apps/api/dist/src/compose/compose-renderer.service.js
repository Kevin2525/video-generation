"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ComposeRendererService = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const axios_1 = __importDefault(require("axios"));
const child_process_1 = require("child_process");
const fs_1 = require("fs");
const os_1 = require("os");
const path_1 = require("path");
const ffmpeg_bin_1 = require("../common/ffmpeg/ffmpeg-bin");
let ComposeRendererService = class ComposeRendererService {
    constructor(configService) {
        this.ffmpegBins = (0, ffmpeg_bin_1.resolveFfmpegBinCandidates)(configService);
    }
    async compose(clipUrls, narrationUrl) {
        if (clipUrls.length === 0) {
            throw new common_1.InternalServerErrorException('No clips found for composition');
        }
        const workDir = await fs_1.promises.mkdtemp((0, path_1.join)((0, os_1.tmpdir)(), 'video-compose-'));
        const clipPaths = [];
        for (let i = 0; i < clipUrls.length; i += 1) {
            const filePath = (0, path_1.join)(workDir, `clip-${i}.mp4`);
            await this.download(clipUrls[i], filePath);
            clipPaths.push(filePath);
        }
        const listPath = (0, path_1.join)(workDir, 'clips.txt');
        const listContent = clipPaths.map((path) => `file '${path.replace(/'/g, "'\\''")}'`).join('\n');
        await fs_1.promises.writeFile(listPath, listContent, 'utf8');
        const mergedPath = (0, path_1.join)(workDir, 'merged.mp4');
        await this.exec([
            '-y',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            listPath,
            '-c',
            'copy',
            mergedPath,
        ]);
        if (!narrationUrl) {
            return { outputPath: mergedPath, workDir };
        }
        const narrationPath = (0, path_1.join)(workDir, 'narration.mp3');
        await this.download(narrationUrl, narrationPath);
        const finalPath = (0, path_1.join)(workDir, 'final.mp4');
        await this.exec([
            '-y',
            '-i',
            mergedPath,
            '-i',
            narrationPath,
            '-map',
            '0:v:0',
            '-map',
            '1:a:0',
            '-shortest',
            '-c:v',
            'copy',
            '-c:a',
            'aac',
            finalPath,
        ]);
        return { outputPath: finalPath, workDir };
    }
    async cleanup(workDir) {
        await fs_1.promises.rm(workDir, { recursive: true, force: true });
    }
    async download(url, outputPath) {
        const response = await axios_1.default.get(url, { responseType: 'arraybuffer' });
        await fs_1.promises.writeFile(outputPath, Buffer.from(response.data));
    }
    exec(args) {
        return this.execWithFallback(args);
    }
    async execWithFallback(args) {
        let lastMissingError = null;
        for (const bin of this.ffmpegBins) {
            try {
                await this.execSingle(bin, args);
                return;
            }
            catch (error) {
                if ((0, ffmpeg_bin_1.isFfmpegNotFoundError)(error)) {
                    lastMissingError = (0, ffmpeg_bin_1.normalizeFfmpegSpawnError)(error, bin);
                    continue;
                }
                throw (0, ffmpeg_bin_1.normalizeFfmpegSpawnError)(error, bin);
            }
        }
        throw (lastMissingError ??
            new Error(`ffmpeg binary not found. attempted bins: ${this.ffmpegBins.join(', ')}`));
    }
    execSingle(bin, args) {
        return new Promise((resolve, reject) => {
            const child = (0, child_process_1.spawn)(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
            let stderr = '';
            child.stderr.on('data', (chunk) => {
                stderr += chunk.toString();
            });
            child.on('error', reject);
            child.on('close', (code) => {
                if (code === 0) {
                    resolve();
                }
                else {
                    reject(new Error(`ffmpeg exited ${code}: ${stderr}`));
                }
            });
        });
    }
};
exports.ComposeRendererService = ComposeRendererService;
exports.ComposeRendererService = ComposeRendererService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], ComposeRendererService);
//# sourceMappingURL=compose-renderer.service.js.map