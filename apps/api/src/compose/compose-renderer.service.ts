import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  isFfmpegNotFoundError,
  normalizeFfmpegSpawnError,
  resolveFfmpegBinCandidates,
} from '../common/ffmpeg/ffmpeg-bin';

@Injectable()
export class ComposeRendererService {
  private readonly ffmpegBins: string[];

  constructor(configService: ConfigService) {
    this.ffmpegBins = resolveFfmpegBinCandidates(configService);
  }

  async compose(clipUrls: string[], narrationUrl?: string): Promise<{ outputPath: string; workDir: string }> {
    if (clipUrls.length === 0) {
      throw new InternalServerErrorException('No clips found for composition');
    }

    const workDir = await fs.mkdtemp(join(tmpdir(), 'video-compose-'));
    const clipPaths: string[] = [];
    for (let i = 0; i < clipUrls.length; i += 1) {
      const filePath = join(workDir, `clip-${i}.mp4`);
      await this.download(clipUrls[i], filePath);
      clipPaths.push(filePath);
    }

    const listPath = join(workDir, 'clips.txt');
    const listContent = clipPaths.map((path) => `file '${path.replace(/'/g, "'\\''")}'`).join('\n');
    await fs.writeFile(listPath, listContent, 'utf8');

    const mergedPath = join(workDir, 'merged.mp4');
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

    const narrationPath = join(workDir, 'narration.mp3');
    await this.download(narrationUrl, narrationPath);
    const finalPath = join(workDir, 'final.mp4');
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

  async cleanup(workDir: string) {
    await fs.rm(workDir, { recursive: true, force: true });
  }

  private async download(url: string, outputPath: string) {
    const response = await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer' });
    await fs.writeFile(outputPath, Buffer.from(response.data));
  }

  private exec(args: string[]) {
    return this.execWithFallback(args);
  }

  private async execWithFallback(args: string[]) {
    let lastMissingError: Error | null = null;
    for (const bin of this.ffmpegBins) {
      try {
        await this.execSingle(bin, args);
        return;
      } catch (error) {
        if (isFfmpegNotFoundError(error)) {
          lastMissingError = normalizeFfmpegSpawnError(error, bin);
          continue;
        }
        throw normalizeFfmpegSpawnError(error, bin);
      }
    }
    throw (
      lastMissingError ??
      new Error(`ffmpeg binary not found. attempted bins: ${this.ffmpegBins.join(', ')}`)
    );
  }

  private execSingle(bin: string, args: string[]) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`ffmpeg exited ${code}: ${stderr}`));
        }
      });
    });
  }
}
