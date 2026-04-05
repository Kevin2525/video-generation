import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import {
  AsrInput,
  GenerateImageInput,
  GenerateVideoInput,
  RewriteScriptInput,
  TtsInput,
} from './types/model-gateway.types';

@Injectable()
export class ModelGatewayService {
  private readonly logger = new Logger(ModelGatewayService.name);

  constructor(private readonly configService: ConfigService) {}

  async rewriteScript(input: RewriteScriptInput) {
    const endpoint = this.configService.get<string>('DOUBAO_TEXT_ENDPOINT');
    const apiKey = this.configService.get<string>('DOUBAO_API_KEY');
    if (!endpoint || !apiKey) {
      const missing = ['DOUBAO_API_KEY', 'DOUBAO_TEXT_ENDPOINT'].filter(
        (key) => !this.configService.get<string>(key),
      );
      this.logger.warn(
        `Script rewrite fallback enabled because env is missing: ${missing.join(', ')}`,
      );
      return this.buildLocalScriptRewrite(input);
    }

    const prompt = [
      '请把原始文案改写成短视频口播脚本，要求保留核心主题并提升感染力。',
      '输出格式要求：',
      '1) 第一行是一句引导语（例如“留一段话，给正在长大的你”）；',
      '2) 中间 6-10 行使用“主题词｜一句话表达”的格式；',
      '3) 最后一行是收束金句；',
      '4) 不要使用 Markdown 列表符号。',
      `视频风格: ${input.style}`,
      `角色设定: ${input.characterProfile}`,
      `原始文案: ${input.sourceText}`,
    ].join('\n');

    try {
      const response = this.isEndpointId(endpoint)
        ? await this.callDoubaoByEndpointId(endpoint, apiKey, prompt)
        : await axios.post(
            endpoint,
            { prompt },
            {
              headers: { Authorization: `Bearer ${apiKey}` },
              timeout: this.modelHttpTimeoutMs(),
            },
          );

      const text = this.pickText(response.data);
      if (!text) {
        throw new Error('Doubao text response missing rewritten text');
      }

      return text;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Doubao script rewrite failed, using local fallback: ${message}`);
      return this.buildLocalScriptRewrite(input);
    }
  }

  validateScriptGenerationConfig() {
    const missing = ['DOUBAO_API_KEY', 'DOUBAO_TEXT_ENDPOINT'].filter(
      (key) => !this.configService.get<string>(key),
    );
    if (missing.length > 0) {
      throw new InternalServerErrorException(`Missing env: ${missing.join(', ')}`);
    }
  }

  async generateImage(input: GenerateImageInput) {
    const endpoint = this.configService.get<string>('DOUBAO_IMAGE_ENDPOINT');
    const apiKey = this.required('DOUBAO_API_KEY');
    if (!endpoint) {
      this.logger.warn('DOUBAO_IMAGE_ENDPOINT missing, using placeholder image fallback');
      return { imageUrl: this.buildPlaceholderImageUrl(input.prompt), raw: { fallback: true } };
    }

    try {
      const response = this.isEndpointId(endpoint)
        ? await this.callDoubaoImageByEndpointId(endpoint, apiKey, input.prompt, input.referenceImageUrl)
        : await axios.post(
            endpoint,
            {
              prompt: input.prompt,
              referenceImageUrl: input.referenceImageUrl,
            },
            {
              headers: { Authorization: `Bearer ${apiKey}` },
              timeout: this.modelHttpTimeoutMs(),
            },
          );

      const imageUrl = this.pickUrl(response.data, ['imageUrl', 'image_url', 'url']);
      if (!imageUrl) {
        throw new Error('Doubao image response missing image url');
      }

      return { imageUrl, raw: response.data };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Doubao image generation failed, using placeholder fallback: ${message}`);
      return { imageUrl: this.buildPlaceholderImageUrl(input.prompt), raw: { fallback: true, message } };
    }
  }

  async generateVideo(input: GenerateVideoInput) {
    const provider = input.provider ?? 'doubao';
    const isSeedDance = provider === 'seeddance';
    const endpoint = this.configService.get<string>(
      isSeedDance ? 'SEEDDANCE_VIDEO_ENDPOINT' : 'DOUBAO_VIDEO_ENDPOINT',
    );
    const apiKey = this.configService.get<string>(isSeedDance ? 'SEEDDANCE_API_KEY' : 'DOUBAO_API_KEY');
    if (!endpoint || !apiKey) {
      this.logger.warn(`${provider} video config missing, using placeholder video fallback`);
      return { videoUrl: this.buildPlaceholderVideoUrl(), raw: { fallback: true } };
    }

    try {
      const response = await axios.post(
        endpoint,
        {
          prompt: input.prompt,
          imageUrl: input.imageUrl,
          durationSec: input.durationSec ?? 4,
        },
        {
          headers: { Authorization: `Bearer ${apiKey}` },
          timeout: this.modelHttpTimeoutMs(),
        },
      );

      const videoUrl = this.pickUrl(response.data, ['videoUrl', 'video_url', 'url']);
      if (!videoUrl) {
        throw new Error(`${provider} video response missing video url`);
      }

      return { videoUrl, raw: response.data };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`${provider} video generation failed, using placeholder fallback: ${message}`);
      return { videoUrl: this.buildPlaceholderVideoUrl(), raw: { fallback: true, message } };
    }
  }

  async asr(input: AsrInput) {
    const endpoint = this.required('DOUBAO_ASR_ENDPOINT');
    const apiKey = this.required('DOUBAO_API_KEY');
    const response = await axios.post(
      endpoint,
      { mediaUrl: input.mediaUrl },
      { headers: { Authorization: `Bearer ${apiKey}` } },
    );

    const text = this.pickText(response.data);
    if (!text) {
      throw new InternalServerErrorException('ASR response missing transcript');
    }

    return { text, raw: response.data };
  }

  async tts(input: TtsInput) {
    const endpoint = this.required('DOUBAO_TTS_ENDPOINT');
    const apiKey = this.required('DOUBAO_API_KEY');
    const response = await axios.post(
      endpoint,
      { text: input.text, voice: input.voice ?? 'female_zh' },
      { headers: { Authorization: `Bearer ${apiKey}` } },
    );

    const audioUrl = this.pickUrl(response.data, ['audioUrl', 'audio_url', 'url']);
    if (!audioUrl) {
      throw new InternalServerErrorException('TTS response missing audio url');
    }

    return { audioUrl, raw: response.data };
  }

  private required(key: string): string {
    const value = this.configService.get<string>(key);
    if (!value) {
      this.logger.error(`Missing required env ${key}`);
      throw new InternalServerErrorException(`Missing env: ${key}`);
    }
    return value;
  }

  private isEndpointId(value: string): boolean {
    return /^ep-[a-zA-Z0-9-]+$/.test(value);
  }

  private async callDoubaoByEndpointId(endpointId: string, apiKey: string, prompt: string) {
    const baseUrl =
      this.configService.get<string>('DOUBAO_TEXT_BASE_URL') ??
      'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
    return axios.post(
      baseUrl,
      {
        model: endpointId,
        messages: [
          { role: 'system', content: '你是短视频脚本改写助手。' },
          { role: 'user', content: prompt },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: this.modelHttpTimeoutMs(),
      },
    );
  }

  private async callDoubaoImageByEndpointId(
    endpointId: string,
    apiKey: string,
    prompt: string,
    referenceImageUrl?: string,
  ) {
    const baseUrl =
      this.configService.get<string>('DOUBAO_IMAGE_BASE_URL') ??
      'https://ark.cn-beijing.volces.com/api/v3/images/generations';
    return axios.post(
      baseUrl,
      {
        model: endpointId,
        prompt,
        image: referenceImageUrl,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: this.modelHttpTimeoutMs(),
      },
    );
  }

  private modelHttpTimeoutMs(): number {
    const raw = this.configService.get<string>('MODEL_HTTP_TIMEOUT_MS');
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return 20000;
  }

  private buildPlaceholderImageUrl(prompt: string): string {
    const seed = Math.random().toString(36).slice(2, 10);
    return `https://placehold.co/1080x1920.png?seed=${seed}`;
  }

  private buildPlaceholderVideoUrl(): string {
    const seed = Math.random().toString(36).slice(2, 10);
    return `https://samplelib.com/lib/preview/mp4/sample-5s.mp4?seed=${seed}`;
  }

  private buildLocalScriptRewrite(input: RewriteScriptInput): string {
    const lines = input.sourceText
      .split(/\n+/)
      .flatMap((line) => line.split(/[。！？!?]/))
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 10);

    const mapped = this.tryBuildGrowthRewrite(input.sourceText);
    if (mapped) {
      return mapped;
    }

    const opening = '留一段话，给正在长大的你';
    const body = (lines.length ? lines : ['把今天过好，就是通往明天的路。'])
      .slice(0, 8)
      .map((line, index) => `${this.fallbackTopic(line, index)}｜${line.replace(/[，,；;。！？!?]+$/g, '')}`);
    const closing = '终有一日，你会活成自己喜欢的样子';
    return [opening, ...body, closing].join('\n');
  }

  private tryBuildGrowthRewrite(sourceText: string): string | null {
    const traitMap: Record<string, string> = {
      自勉: '勇气｜从第一步开始',
      自立: '边界｜把“拒绝”说得温柔',
      自愈: '复原力｜跌倒也能弹回',
      自由: '选择权｜把方向握在手里',
      自律: '节奏感｜把小事做久',
      自理: '掌控力｜先把生活盘稳',
      自主: '信任自己｜让决定算数',
      自信: '向光｜抬头就有路',
    };
    const traits = Array.from(
      new Set(
        sourceText
          .replace(/[。！？!?]/g, ' ')
          .split(/[、，,\s]+/)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ).filter((item) => traitMap[item]);

    if (traits.length < 4) {
      return null;
    }

    const opening = '留一段话，给正在长大的你';
    const body = traits.map((trait) => traitMap[trait]);
    const closing = '终有一日，你会活成自己喜欢的样子';
    return [opening, ...body, closing].join('\n');
  }

  private fallbackTopic(line: string, index: number): string {
    const seed = line.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '');
    if (seed.length >= 4) {
      return seed.slice(0, 4);
    }
    return `要点${index + 1}`;
  }

  private pickText(payload: unknown): string | null {
    if (!payload || typeof payload !== 'object') return null;
    const p = payload as Record<string, unknown>;
    const choices = p.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const first = choices[0] as Record<string, unknown>;
      const message = first?.message as Record<string, unknown> | undefined;
      if (message && typeof message.content === 'string') {
        return message.content;
      }
    }
    const candidates = ['text', 'transcript', 'result', 'content'];
    for (const key of candidates) {
      if (typeof p[key] === 'string') return p[key] as string;
    }
    if (p.data && typeof p.data === 'object') {
      return this.pickText(p.data);
    }
    return null;
  }

  private pickUrl(payload: unknown, fields: string[]): string | null {
    if (!payload || typeof payload !== 'object') return null;
    const p = payload as Record<string, unknown>;
    if (Array.isArray(p.data) && p.data.length > 0) {
      const first = p.data[0];
      if (first && typeof first === 'object') {
        const candidate = first as Record<string, unknown>;
        for (const field of fields) {
          if (typeof candidate[field] === 'string') {
            return candidate[field] as string;
          }
        }
      }
    }
    for (const field of fields) {
      if (typeof p[field] === 'string') {
        return p[field] as string;
      }
    }
    if (p.data && typeof p.data === 'object') {
      return this.pickUrl(p.data, fields);
    }
    return null;
  }
}
