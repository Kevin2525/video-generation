import {
  Injectable,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import axios from "axios";
import { spawn } from "child_process";
import { homedir, tmpdir } from "os";
import { join } from "path";
import {
  AsrInput,
  GenerateImageInput,
  GenerateImageResult,
  GenerateKeyframePromptInput,
  GenerateVideoPromptInput,
  GenerateSeriesFrameworkInput,
  GenerateSeriesFrameworkResult,
  GenerateVideoInput,
  RewriteScriptInput,
  TtsInput,
  TtsResult,
} from "./types/model-gateway.types";
import { randomUUID } from "crypto";
import { readFile, unlink } from "fs/promises";
import { EdgeTTS } from "node-edge-tts";

@Injectable()
export class ModelGatewayService {
  private readonly logger = new Logger(ModelGatewayService.name);
  private infshLoginChecked = false;
  private infshUnavailable = false;

  constructor(private readonly configService: ConfigService) {}

  async rewriteScript(input: RewriteScriptInput) {
    const endpoint = this.configService.get<string>("DOUBAO_TEXT_ENDPOINT");
    const apiKey = this.configService.get<string>("DOUBAO_API_KEY");
    if (!endpoint || !apiKey) {
      const missing = ["DOUBAO_API_KEY", "DOUBAO_TEXT_ENDPOINT"].filter(
        (key) => !this.configService.get<string>(key),
      );
      this.logger.warn(
        `Script rewrite fallback enabled because env is missing: ${missing.join(", ")}`,
      );
      return this.buildLocalScriptRewrite(input);
    }

    const prompt = [
      "请把原始文案改写成短视频口播脚本，要求保留核心主题并提升感染力。",
      "输出格式要求：",
      "1) 第一行是一句引导语（例如“留一段话，给正在长大的你”）；",
      "2) 中间 6-10 行使用“主题词｜一句话表达”的格式；",
      "3) 最后一行是收束金句；",
      "4) 不要使用 Markdown 列表符号。",
      `视频风格: ${input.style}`,
      `角色设定: ${input.characterProfile}`,
      `原始文案: ${input.sourceText}`,
    ].join("\n");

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
        throw new Error("Doubao text response missing rewritten text");
      }

      return text;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Doubao script rewrite failed, using local fallback: ${message}`,
      );
      return this.buildLocalScriptRewrite(input);
    }
  }

  async generateSeriesFramework(
    input: GenerateSeriesFrameworkInput,
  ): Promise<GenerateSeriesFrameworkResult> {
    const endpoint = this.configService.get<string>("DOUBAO_TEXT_ENDPOINT");
    const apiKey = this.configService.get<string>("DOUBAO_API_KEY");
    if (!endpoint || !apiKey) {
      const missing = ["DOUBAO_API_KEY", "DOUBAO_TEXT_ENDPOINT"].filter(
        (key) => !this.configService.get<string>(key),
      );
      throw new InternalServerErrorException(
        `Missing env: ${missing.join(", ")}`,
      );
    }

    const prompt = [
      "你是短视频系列策划助手。",
      "根据用户关键词，生成“视频风格”和“系列描述”。",
      "输出要求：只输出 JSON，不要输出额外文字。",
      'JSON Schema: {"style":"...","description":"..."}',
      "style 要求：20-60字，偏视觉与节奏描述。",
      "description 要求：50-140字，描述系列主题、角色关系和内容方向。",
      `关键词: ${input.keywords.join("、")}`,
      input.title ? `系列标题: ${input.title}` : "",
      input.characterHints ? `角色线索: ${input.characterHints}` : "",
    ]
      .filter(Boolean)
      .join("\n");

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
        throw new Error("Doubao text response missing content");
      }

      const parsed = this.parseSeriesFrameworkText(text);
      if (!parsed.style || !parsed.description) {
        throw new Error(
          "Doubao framework response missing style or description",
        );
      }

      return {
        style: parsed.style,
        description: parsed.description,
        provider: "doubao",
        raw: response.data,
      };
    } catch (error) {
      const message = this.formatProviderError(error);
      throw new InternalServerErrorException(
        `Doubao framework generation failed: ${message}`,
      );
    }
  }

  async generateVideoPrompt(input: GenerateVideoPromptInput) {
    const endpoint = this.configService.get<string>("DOUBAO_TEXT_ENDPOINT");
    const apiKey = this.configService.get<string>("DOUBAO_API_KEY");
    if (!endpoint || !apiKey) {
      return this.buildProfessionalVideoPrompt(input);
    }

    const prompt = [
      "你是专业视频提示语生成器（video prompt skill）。",
      "请把分镜文案转换为可用于文生视频模型的高质量提示语。",
      "要求：",
      "1) 一行输出，不要 JSON，不要 Markdown；",
      "2) 明确主体动作、场景环境、光线、镜头语言、质感与情绪；",
      "3) 保持角色主体一致，但服装与妆造可随场景变化；",
      "4) 结果必须适配 1080x1920 竖屏；",
      "5) 禁止出现任何文字、字幕、logo、水印相关描述。",
      `视频风格: ${input.style}`,
      input.sceneIndex && input.sceneTotal
        ? `分镜序号: 第${input.sceneIndex}镜 / 共${input.sceneTotal}镜`
        : "",
      `角色一致性约束: ${input.characterConsistency}`,
      `分镜文案: ${input.sceneText}`,
      input.keyframePrompt
        ? `关键帧提示语(静态参考): ${input.keyframePrompt}`
        : "",
      input.keyframeImageReference
        ? `关键帧图片参考: ${input.keyframeImageReference}`
        : "",
    ].join("\n");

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
        throw new Error("video prompt response missing text");
      }
      return text.trim();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Video prompt generation failed, using local fallback: ${message}`,
      );
      return this.buildProfessionalVideoPrompt(input);
    }
  }

  async generateKeyframePrompt(input: GenerateKeyframePromptInput) {
    const endpoint = this.configService.get<string>("DOUBAO_TEXT_ENDPOINT");
    const apiKey = this.configService.get<string>("DOUBAO_API_KEY");
    if (!endpoint || !apiKey) {
      return this.buildProfessionalKeyframePrompt(input);
    }

    const prompt = [
      "你是短视频资深导演，负责把分镜文案转成可用于文生图模型的关键帧提示语。",
      "输出要求：",
      "1) 直接输出提示语正文，不要 JSON，不要 Markdown；",
      "2) 重点包含镜头语言、场景光线、人物动作与情绪；",
      "3) 角色身份与参考角色保持一致，但服装妆造可按场景变化；",
      "4) 必须适配 1080x1920 竖屏关键帧；",
      "5) 画面中禁止任何字幕、文字、logo、水印或可读字符。",
      `视频风格: ${input.style}`,
      `分镜序号: 第${input.sceneIndex}镜 / 共${input.sceneTotal}镜`,
      `角色一致性约束: ${input.characterConsistency}`,
      `分镜文案: ${input.sceneText}`,
    ].join("\n");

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
        throw new Error("keyframe prompt response missing text");
      }
      return text.trim();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Keyframe prompt generation failed, using local fallback: ${message}`,
      );
      return this.buildProfessionalKeyframePrompt(input);
    }
  }

  validateScriptGenerationConfig() {
    const missing = ["DOUBAO_API_KEY", "DOUBAO_TEXT_ENDPOINT"].filter(
      (key) => !this.configService.get<string>(key),
    );
    if (missing.length > 0) {
      throw new InternalServerErrorException(
        `Missing env: ${missing.join(", ")}`,
      );
    }
  }

  async generateImage(input: GenerateImageInput): Promise<GenerateImageResult> {
    const imageProvider = (
      input.provider ??
      this.configService.get<string>("IMAGE_PROVIDER") ??
      "doubao"
    ).toLowerCase();
    const strictProvider = input.strictProvider === true;

    if (imageProvider === "infsh") {
      const infshResult = await this.tryGenerateImageWithInfsh(input);
      if (infshResult) {
        return infshResult;
      }
      if (strictProvider) {
        throw new InternalServerErrorException("Infsh image generation failed");
      }
    }

    const endpoint = this.configService.get<string>("DOUBAO_IMAGE_ENDPOINT");
    const apiKey = this.configService.get<string>("DOUBAO_API_KEY");
    if (!endpoint || !apiKey) {
      if (strictProvider) {
        const missing = ["DOUBAO_API_KEY", "DOUBAO_IMAGE_ENDPOINT"].filter(
          (key) => !this.configService.get<string>(key),
        );
        throw new InternalServerErrorException(
          `Missing env: ${missing.join(", ")}`,
        );
      }
      this.logger.warn(
        "DOUBAO_IMAGE_ENDPOINT or DOUBAO_API_KEY missing, using placeholder image fallback",
      );
      return {
        imageUrl: this.buildPlaceholderImageUrl(input.prompt),
        raw: { fallback: true, provider: "fallback" },
        provider: "fallback",
      };
    }

    const imageTimeoutMs = this.imageHttpTimeoutMs();
    const maxRetries = this.imageGenerateMaxRetries();
    let lastError: unknown;
    const requestImage = async (referenceImageUrl?: string) => {
      return this.isEndpointId(endpoint)
        ? this.callDoubaoImageByEndpointId(
            endpoint,
            apiKey,
            input.prompt,
            referenceImageUrl,
            imageTimeoutMs,
          )
        : axios.post(
            endpoint,
            {
              prompt: input.prompt,
              referenceImageUrl,
            },
            {
              headers: { Authorization: `Bearer ${apiKey}` },
              timeout: imageTimeoutMs,
            },
          );
    };

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        const response = await requestImage(input.referenceImageUrl);

        const imageUrl = this.pickUrl(response.data, [
          "imageUrl",
          "image_url",
          "url",
        ]);
        if (!imageUrl) {
          throw new Error("Doubao image response missing image url");
        }

        return {
          imageUrl,
          raw: { ...((response.data as object) ?? {}), provider: "doubao" },
          provider: "doubao",
        };
      } catch (error) {
        let effectiveError: unknown = error;
        if (
          input.referenceImageUrl &&
          this.isReferenceImageDownloadError(error)
        ) {
          this.logger.warn(
            "Doubao image reference download failed, retrying once without reference image",
          );
          try {
            const responseWithoutReference = await requestImage();
            const imageUrlWithoutReference = this.pickUrl(
              responseWithoutReference.data,
              ["imageUrl", "image_url", "url"],
            );
            if (!imageUrlWithoutReference) {
              throw new Error(
                "Doubao image response missing image url after reference fallback",
              );
            }
            return {
              imageUrl: imageUrlWithoutReference,
              raw: {
                ...((responseWithoutReference.data as object) ?? {}),
                provider: "doubao",
                referenceFallback: true,
              },
              provider: "doubao",
            };
          } catch (fallbackError) {
            effectiveError = fallbackError;
          }
        }

        lastError = effectiveError;
        const shouldRetry = this.shouldRetryImageError(effectiveError);
        if (!shouldRetry || attempt >= maxRetries) {
          break;
        }
        const waitMs = this.imageRetryBackoffMs(attempt);
        const reason = this.formatProviderError(effectiveError);
        this.logger.warn(
          `Doubao image generation attempt ${attempt}/${maxRetries} failed, retrying in ${waitMs}ms: ${reason}`,
        );
        await this.sleep(waitMs);
      }
    }

    const message = this.formatProviderError(lastError);
    if (strictProvider) {
      if (
        message.includes("image generation is only supported by certain models")
      ) {
        throw new InternalServerErrorException(
          "Doubao image generation failed: DOUBAO_IMAGE_ENDPOINT 不是图像模型 Endpoint，请切换为豆包文生图模型的 Endpoint ID",
        );
      }
      if (this.isTimeoutError(lastError)) {
        throw new InternalServerErrorException(
          `Doubao image generation failed: timeout after ${imageTimeoutMs}ms (retried ${maxRetries} times). 可配置 DOUBAO_IMAGE_TIMEOUT_MS（例如 90000）后重试`,
        );
      }
      throw new InternalServerErrorException(
        `Doubao image generation failed: ${message}`,
      );
    }
    this.logger.warn(
      `Doubao image generation failed, using placeholder fallback: ${message}`,
    );
    return {
      imageUrl: this.buildPlaceholderImageUrl(input.prompt),
      raw: { fallback: true, message, provider: "fallback" },
      provider: "fallback",
    };
  }

  async generateVideo(input: GenerateVideoInput) {
    const provider = input.provider ?? "doubao";
    const isSeedDance = provider === "seeddance";
    const videoTimeoutMs = this.videoHttpTimeoutMs(provider);
    const endpoint = this.configService.get<string>(
      isSeedDance ? "SEEDDANCE_VIDEO_ENDPOINT" : "DOUBAO_VIDEO_ENDPOINT",
    );
    const apiKey = this.configService.get<string>(
      isSeedDance ? "SEEDDANCE_API_KEY" : "DOUBAO_API_KEY",
    );
    if (!endpoint || !apiKey) {
      const missing = [
        isSeedDance ? "SEEDDANCE_VIDEO_ENDPOINT" : "DOUBAO_VIDEO_ENDPOINT",
        isSeedDance ? "SEEDDANCE_API_KEY" : "DOUBAO_API_KEY",
      ].filter((key) => !this.configService.get<string>(key));
      throw new InternalServerErrorException(
        `Missing env: ${missing.join(", ")}`,
      );
    }

    try {
      const response =
        !isSeedDance && this.isEndpointId(endpoint)
          ? await this.callDoubaoVideoByEndpointId(
              endpoint,
              apiKey,
              input.prompt,
              input.imageUrl,
              input.durationSec ?? 4,
              videoTimeoutMs,
            )
          : await axios.post(
              endpoint,
              {
                prompt: input.prompt,
                imageUrl: input.imageUrl,
                durationSec: input.durationSec ?? 4,
                width: input.width ?? 1080,
                height: input.height ?? 1920,
                size: `${input.width ?? 1080}x${input.height ?? 1920}`,
                resolution: `${input.width ?? 1080}x${input.height ?? 1920}`,
              },
              {
                headers: { Authorization: `Bearer ${apiKey}` },
                timeout: videoTimeoutMs,
              },
            );

      const videoUrl = this.pickUrl(response.data, [
        "videoUrl",
        "video_url",
        "url",
        "video",
      ]);
      if (!videoUrl) {
        throw new Error(`${provider} video response missing video url`);
      }

      return {
        videoUrl,
        raw: { ...((response.data as object) ?? {}), provider },
      };
    } catch (error) {
      const message = this.formatProviderError(error);
      throw new InternalServerErrorException(
        `${provider} video generation failed: ${message}`,
      );
    }
  }

  async asr(input: AsrInput) {
    const endpoint = this.required("DOUBAO_ASR_ENDPOINT");
    const apiKey = this.required("DOUBAO_API_KEY");
    const response = await axios.post(
      endpoint,
      { mediaUrl: input.mediaUrl },
      { headers: { Authorization: `Bearer ${apiKey}` } },
    );

    const text = this.pickText(response.data);
    if (!text) {
      throw new InternalServerErrorException("ASR response missing transcript");
    }

    return { text, raw: response.data };
  }

  async tts(input: TtsInput): Promise<TtsResult> {
    const providers = this.resolveTtsProviders();
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        if (provider === "doubao") {
          return await this.ttsWithDoubao(input);
        }
        if (provider === "elevenlabs") {
          return await this.ttsWithElevenLabs(input);
        }
        if (provider === "edge-tts") {
          return await this.ttsWithEdge(input);
        }
      } catch (error) {
        const message = this.formatProviderError(error);
        failures.push(`${provider}: ${message}`);
      }
    }

    throw new InternalServerErrorException(
      failures.length > 0
        ? `TTS failed for all providers: ${failures.join(" | ")}`
        : "TTS failed: no available provider",
    );
  }

  async ttsCapabilities() {
    const providers = this.resolveTtsProviders();
    return {
      available: providers.length > 0,
      providers,
      preferredProvider: providers[0] ?? null,
      voiceOptions: this.resolveTtsVoiceOptions(providers[0]),
    };
  }

  private resolveTtsProviders(): Array<"doubao" | "elevenlabs" | "edge-tts"> {
    const provider = (
      this.configService.get<string>("TTS_PROVIDER") ?? "auto"
    ).trim().toLowerCase();
    const hasDoubaoTts = Boolean(
      this.configService.get<string>("DOUBAO_TTS_ENDPOINT")?.trim() &&
        this.configService.get<string>("DOUBAO_API_KEY")?.trim(),
    );
    const hasElevenLabs = Boolean(
      this.configService.get<string>("ELEVENLABS_API_KEY")?.trim(),
    );
    const edgeEnabledRaw = (
      this.configService.get<string>("TTS_EDGE_ENABLED") ?? "true"
    ).trim().toLowerCase();
    const edgeEnabled = !["0", "false", "off"].includes(edgeEnabledRaw);
    if (provider === "doubao") {
      return hasDoubaoTts ? ["doubao"] : [];
    }
    if (provider === "elevenlabs" || provider === "eleven") {
      return hasElevenLabs ? ["elevenlabs"] : [];
    }
    if (provider === "edge" || provider === "edge-tts") {
      return edgeEnabled ? ["edge-tts"] : [];
    }
    const providers: Array<"doubao" | "elevenlabs" | "edge-tts"> = [];
    if (hasDoubaoTts) {
      providers.push("doubao");
    }
    if (hasElevenLabs) {
      providers.push("elevenlabs");
    }
    if (edgeEnabled) {
      providers.push("edge-tts");
    }
    return providers;
  }

  private async ttsWithDoubao(input: TtsInput): Promise<TtsResult> {
    const endpoint = this.required("DOUBAO_TTS_ENDPOINT");
    const apiKey = this.required("DOUBAO_API_KEY");
    const voice = this.resolveDoubaoTtsVoice(input.voice);
    const response = await axios.post(
      endpoint,
      { text: input.text, voice },
      { headers: { Authorization: `Bearer ${apiKey}` } },
    );

    const audioUrl = this.pickUrl(response.data, [
      "audioUrl",
      "audio_url",
      "url",
    ]);
    if (!audioUrl) {
      throw new InternalServerErrorException("TTS response missing audio url");
    }

    return { provider: "doubao", audioUrl, raw: response.data };
  }

  private async ttsWithElevenLabs(input: TtsInput): Promise<TtsResult> {
    const apiKey = this.configService.get<string>("ELEVENLABS_API_KEY")?.trim();
    if (!apiKey) {
      throw new InternalServerErrorException("Missing env: ELEVENLABS_API_KEY");
    }
    const text = input.text?.trim();
    if (!text) {
      throw new InternalServerErrorException("TTS text is empty");
    }
    const voiceId = this.resolveElevenLabsVoiceId(input.voice);
    const modelId =
      this.configService.get<string>("ELEVENLABS_MODEL_ID")?.trim() ||
      "eleven_multilingual_v2";
    const outputFormat =
      this.configService.get<string>("ELEVENLABS_OUTPUT_FORMAT")?.trim() ||
      "mp3_44100_128";
    const baseUrl =
      this.configService.get<string>("ELEVENLABS_TTS_BASE_URL")?.trim() ||
      "https://api.elevenlabs.io/v1/text-to-speech";
    const response = await axios.post<ArrayBuffer>(
      `${baseUrl.replace(/\/+$/, "")}/${voiceId}`,
      {
        text,
        model_id: modelId,
        output_format: outputFormat,
        voice_settings: {
          stability: 0.36,
          similarity_boost: 0.78,
          style: 0.42,
          speaker_boost: true,
        },
      },
      {
        responseType: "arraybuffer",
        timeout: this.modelHttpTimeoutMs(),
        headers: {
          "xi-api-key": apiKey,
          Accept: "audio/mpeg",
          "Content-Type": "application/json",
        },
      },
    );
    const audioBuffer = Buffer.from(response.data);
    if (!audioBuffer.length) {
      throw new InternalServerErrorException(
        "ElevenLabs TTS response missing audio data",
      );
    }
    return {
      provider: "elevenlabs",
      audioBuffer,
      mimeType: "audio/mpeg",
      filename: `narration-elevenlabs-${Date.now()}.mp3`,
      raw: {
        voiceId,
        modelId,
        outputFormat,
      },
    };
  }

  private async ttsWithEdge(input: TtsInput): Promise<TtsResult> {
    const text = input.text?.trim();
    if (!text) {
      throw new InternalServerErrorException("TTS text is empty");
    }
    const profile = this.resolveEdgeTtsProfile(input.voice);
    const voice = profile.voice;
    const lang = this.resolveEdgeTtsLang(voice);
    const outputPath = join(tmpdir(), `video-gen-tts-${randomUUID()}.mp3`);
    const tts = new EdgeTTS({
      voice,
      lang,
      outputFormat: "audio-24khz-48kbitrate-mono-mp3",
      rate: profile.rate,
      pitch: profile.pitch,
      volume: profile.volume,
      timeout: this.modelHttpTimeoutMs(),
    });

    try {
      await tts.ttsPromise(text, outputPath);
      const audioBuffer = await readFile(outputPath);
      if (!audioBuffer.length) {
        throw new Error("edge-tts returned empty audio buffer");
      }
      return {
        provider: "edge-tts",
        audioBuffer,
        mimeType: "audio/mpeg",
        filename: `narration-${Date.now()}.mp3`,
        raw: {
          voice,
          lang,
          profileKey: profile.key,
          profileLabel: profile.label,
          rate: profile.rate,
          pitch: profile.pitch,
          volume: profile.volume,
        },
      };
    } finally {
      await unlink(outputPath).catch(() => undefined);
    }
  }

  private resolveEdgeTtsProfile(voice?: string) {
    const defaultRate =
      this.configService.get<string>("EDGE_TTS_DEFAULT_RATE")?.trim() || "-6%";
    const defaultPitch =
      this.configService.get<string>("EDGE_TTS_DEFAULT_PITCH")?.trim() ||
      "default";
    const defaultVolume =
      this.configService.get<string>("EDGE_TTS_DEFAULT_VOLUME")?.trim() ||
      "+4%";
    const configuredDefaultVoice =
      this.configService.get<string>("EDGE_TTS_DEFAULT_VOICE")?.trim() ||
      "zh-CN-XiaoyiNeural";
    const presets: Record<
      string,
      {
        key: string;
        label: string;
        voice: string;
        rate: string;
        pitch: string;
        volume: string;
      }
    > = {
      female_warm_zh: {
        key: "female_warm_zh",
        label: "温暖女声（情感）",
        voice: "zh-CN-XiaoyiNeural",
        rate: "-9%",
        pitch: "+0Hz",
        volume: "+5%",
      },
      female_story_zh: {
        key: "female_story_zh",
        label: "叙事女声（治愈）",
        voice: "zh-CN-XiaoxiaoNeural",
        rate: "-7%",
        pitch: "+2Hz",
        volume: "+4%",
      },
      male_calm_zh: {
        key: "male_calm_zh",
        label: "沉稳男声（温厚）",
        voice: "zh-CN-YunxiNeural",
        rate: "-10%",
        pitch: "-2Hz",
        volume: "+5%",
      },
      female_neutral_zh: {
        key: "female_neutral_zh",
        label: "标准女声",
        voice: "zh-CN-XiaoxiaoNeural",
        rate: defaultRate,
        pitch: defaultPitch,
        volume: defaultVolume,
      },
      male_neutral_zh: {
        key: "male_neutral_zh",
        label: "标准男声",
        voice: "zh-CN-YunxiNeural",
        rate: defaultRate,
        pitch: defaultPitch,
        volume: defaultVolume,
      },
    };
    const alias: Record<string, string> = {
      female_zh: "female_warm_zh",
      female_zh_cn: "female_warm_zh",
      female: "female_warm_zh",
      male_zh: "male_calm_zh",
      male_zh_cn: "male_calm_zh",
      male: "male_calm_zh",
    };
    const normalized = voice?.trim();
    if (!normalized) {
      return presets.female_warm_zh;
    }
    const key = normalized.toLowerCase();
    const presetKey = alias[key] ?? key;
    if (presets[presetKey]) {
      return presets[presetKey];
    }
    if (normalized.startsWith("edge:")) {
      const customVoice = normalized.slice("edge:".length).trim();
      if (customVoice) {
        return {
          key: "custom",
          label: "自定义 Edge 声音",
          voice: customVoice,
          rate: defaultRate,
          pitch: defaultPitch,
          volume: defaultVolume,
        };
      }
    }
    return {
      key: "custom",
      label: "自定义 Edge 声音",
      voice: normalized || configuredDefaultVoice,
      rate: defaultRate,
      pitch: defaultPitch,
      volume: defaultVolume,
    };
  }

  private resolveTtsVoiceOptions(
    preferredProvider?: "doubao" | "elevenlabs" | "edge-tts",
  ) {
    if (preferredProvider === "elevenlabs") {
      return [
        { value: "female_warm_zh", label: "情感女声（推荐）" },
        { value: "male_calm_zh", label: "沉稳男声（推荐）" },
        { value: "female_neutral_zh", label: "标准女声" },
        { value: "male_neutral_zh", label: "标准男声" },
      ];
    }
    if (preferredProvider === "doubao") {
      return [
        { value: "female_zh", label: "女声（柔和）" },
        { value: "male_zh", label: "男声（沉稳）" },
      ];
    }
    return [
      { value: "female_warm_zh", label: "温暖女声（情感）" },
      { value: "female_story_zh", label: "叙事女声（治愈）" },
      { value: "male_calm_zh", label: "沉稳男声（温厚）" },
      { value: "female_neutral_zh", label: "标准女声" },
      { value: "male_neutral_zh", label: "标准男声" },
    ];
  }

  private resolveDoubaoTtsVoice(voice?: string) {
    const normalized = voice?.trim().toLowerCase();
    const alias: Record<string, string> = {
      female_warm_zh: "female_zh",
      female_story_zh: "female_zh",
      female_neutral_zh: "female_zh",
      female_zh: "female_zh",
      male_calm_zh: "male_zh",
      male_neutral_zh: "male_zh",
      male_zh: "male_zh",
      female: "female_zh",
      male: "male_zh",
    };
    if (!normalized) return "female_zh";
    return alias[normalized] ?? "female_zh";
  }

  private resolveElevenLabsVoiceId(voice?: string) {
    const configured =
      this.configService.get<string>("ELEVENLABS_VOICE_ID")?.trim() ||
      "EXAVITQu4vr4xnSDxMaL";
    const normalized = voice?.trim();
    if (!normalized) {
      return configured;
    }
    const alias: Record<string, string> = {
      female_warm_zh: configured,
      female_story_zh: configured,
      female_neutral_zh: configured,
      female_zh: configured,
      male_calm_zh: configured,
      male_neutral_zh: configured,
      male_zh: configured,
      female: configured,
      male: configured,
    };
    if (alias[normalized.toLowerCase()]) {
      return alias[normalized.toLowerCase()];
    }
    if (normalized.startsWith("eleven:")) {
      const custom = normalized.slice("eleven:".length).trim();
      if (custom) return custom;
    }
    return configured;
  }

  private resolveEdgeTtsLang(voice: string): string {
    const match = voice.match(/^[a-z]{2}-[A-Z]{2}/);
    if (match) {
      return match[0];
    }
    return "zh-CN";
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

  private async callDoubaoByEndpointId(
    endpointId: string,
    apiKey: string,
    prompt: string,
  ) {
    const baseUrl =
      this.configService.get<string>("DOUBAO_TEXT_BASE_URL") ??
      "https://ark.cn-beijing.volces.com/api/v3/chat/completions";
    return axios.post(
      baseUrl,
      {
        model: endpointId,
        messages: [
          { role: "system", content: "你是短视频脚本改写助手。" },
          { role: "user", content: prompt },
        ],
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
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
    timeoutMs?: number,
  ) {
    const baseUrl =
      this.configService.get<string>("DOUBAO_IMAGE_BASE_URL") ??
      "https://ark.cn-beijing.volces.com/api/v3/images/generations";
    const payload: Record<string, unknown> = {
      model: endpointId,
      prompt,
    };
    if (referenceImageUrl) {
      // Different doubao image endpoints may use different field names.
      // Send compatible aliases to maximize the chance that reference image conditioning is applied.
      payload.image = referenceImageUrl;
      payload.image_url = referenceImageUrl;
      payload.reference_image_url = referenceImageUrl;
      payload.referenceImageUrl = referenceImageUrl;
    }
    return axios.post(baseUrl, payload, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      timeout: timeoutMs ?? this.imageHttpTimeoutMs(),
    });
  }

  private async callDoubaoVideoByEndpointId(
    endpointId: string,
    apiKey: string,
    prompt: string,
    imageUrl?: string,
    durationSec = 4,
    timeoutMs?: number,
  ) {
    const taskBaseUrl =
      this.configService.get<string>("DOUBAO_VIDEO_BASE_URL") ??
      "https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks";
    const resolution = "1080p";
    const ratio = "9:16";
    const decoratedPrompt = `${prompt} --resolution ${resolution} --ratio ${ratio} --dur ${durationSec}`;
    const content: Array<Record<string, unknown>> = [
      { type: "text", text: decoratedPrompt },
    ];
    if (imageUrl) {
      content.push({
        type: "image_url",
        image_url: { url: imageUrl },
      });
    }

    const createResp = await axios.post(
      taskBaseUrl,
      {
        model: endpointId,
        content,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: timeoutMs ?? this.videoHttpTimeoutMs("doubao"),
      },
    );

    const taskId = this.pickString(createResp.data, [
      "id",
      "task_id",
      "taskId",
    ]);
    if (!taskId) {
      throw new Error("Doubao video create task response missing id");
    }

    const pollTimeoutMs = this.videoPollTimeoutMs();
    const pollIntervalMs = this.videoPollIntervalMs();
    const start = Date.now();
    let lastStatus = "unknown";
    while (Date.now() - start < pollTimeoutMs) {
      const statusResp = await axios.get(`${taskBaseUrl}/${taskId}`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        timeout: timeoutMs ?? this.videoHttpTimeoutMs("doubao"),
      });
      const statusPayload =
        statusResp.data?.data && typeof statusResp.data.data === "object"
          ? statusResp.data.data
          : statusResp.data;
      const status = (
        this.pickString(statusPayload, ["status", "state"]) ?? ""
      ).toLowerCase();
      if (status) {
        lastStatus = status;
      }
      if (
        status === "succeeded" ||
        status === "success" ||
        status === "completed"
      ) {
        return { ...statusResp, data: statusPayload };
      }
      if (
        status === "failed" ||
        status === "canceled" ||
        status === "cancelled"
      ) {
        const reason =
          this.pickString(statusPayload, [
            "message",
            "error_message",
            "reason",
          ]) ??
          this.pickString(statusResp.data?.error, ["message"]) ??
          "";
        throw new Error(
          `Doubao video task ${taskId} ended with status ${status}${reason ? `: ${reason}` : ""}`,
        );
      }
      await this.sleep(pollIntervalMs);
    }

    throw new Error(
      `Doubao video task ${taskId} polling timeout, last status=${lastStatus}`,
    );
  }

  private async tryGenerateImageWithInfsh(
    input: GenerateImageInput,
  ): Promise<GenerateImageResult | null> {
    if (this.infshUnavailable) {
      return null;
    }
    const enabledRaw = this.configService.get<string>("INFSH_IMAGE_ENABLED");
    if (
      enabledRaw &&
      ["0", "false", "off"].includes(enabledRaw.trim().toLowerCase())
    ) {
      return null;
    }

    const infshBin =
      this.configService.get<string>("INFSH_BIN") ??
      join(homedir(), ".local/bin/infsh");
    const imageApp =
      this.configService.get<string>("INFSH_IMAGE_APP") ?? "pruna/p-image";
    const imageEditApp = this.configService.get<string>("INFSH_IMAGE_EDIT_APP");
    const appId =
      input.referenceImageUrl && imageEditApp ? imageEditApp : imageApp;
    const aspectRatio = this.configService.get<string>("INFSH_IMAGE_ASPECT");
    const payload: Record<string, unknown> = { prompt: input.prompt };
    if (input.referenceImageUrl && imageEditApp) {
      payload.image_url = input.referenceImageUrl;
    }
    if (aspectRatio) {
      payload.aspect_ratio = aspectRatio;
    }

    try {
      await this.ensureInfshLogin(infshBin);
      const result = await this.execCommand(infshBin, [
        "app",
        "run",
        appId,
        "--json",
        "--input",
        JSON.stringify(payload),
      ]);
      const imageUrl = this.findFirstImageUrl(result.stdout);
      if (!imageUrl) {
        this.logger.warn(
          `infsh image app returned no image url: ${result.stdout.slice(0, 400)}`,
        );
        return null;
      }

      return {
        imageUrl,
        raw: {
          provider: "infsh",
          appId,
          payload,
          result: this.parseJsonLoose(result.stdout) ?? result.stdout,
        },
        provider: "infsh",
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `infsh image generation unavailable, fallback to doubao/placeholder: ${message}`,
      );
      this.infshUnavailable = true;
      return null;
    }
  }

  private async ensureInfshLogin(infshBin: string) {
    if (this.infshLoginChecked) return;

    const meResult = await this.execCommand(infshBin, ["me"], true);
    if (meResult.code === 0) {
      this.infshLoginChecked = true;
      return;
    }

    const apiKey =
      this.configService.get<string>("INFSH_API_KEY") ??
      this.configService.get<string>("INFERENCE_API_KEY");
    if (!apiKey) {
      throw new Error("INFSH_API_KEY is missing and infsh is not logged in");
    }

    const loginResult = await this.execCommand(
      infshBin,
      ["login", "--key", apiKey],
      true,
    );
    if (loginResult.code !== 0) {
      throw new Error(
        loginResult.stderr || loginResult.stdout || "infsh login failed",
      );
    }

    this.infshLoginChecked = true;
  }

  private parseJsonLoose(raw: string): unknown | null {
    const text = raw.trim();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      const firstBrace = text.indexOf("{");
      const lastBrace = text.lastIndexOf("}");
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          return JSON.parse(text.slice(firstBrace, lastBrace + 1));
        } catch {
          return null;
        }
      }
      const firstBracket = text.indexOf("[");
      const lastBracket = text.lastIndexOf("]");
      if (firstBracket !== -1 && lastBracket > firstBracket) {
        try {
          return JSON.parse(text.slice(firstBracket, lastBracket + 1));
        } catch {
          return null;
        }
      }
      return null;
    }
  }

  private findFirstImageUrl(rawOutput: string): string | null {
    const parsed = this.parseJsonLoose(rawOutput);
    const fromParsed = this.findImageUrlInValue(parsed);
    if (fromParsed) return fromParsed;

    const matches = rawOutput.match(/https?:\/\/[^\s"'`]+/g) ?? [];
    const imageLike =
      matches.find((item) =>
        /\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(item),
      ) ?? matches[0];
    if (!imageLike) return null;
    return imageLike.replace(/[),.;]+$/, "");
  }

  private findImageUrlInValue(value: unknown, key = ""): string | null {
    if (typeof value === "string") {
      if (!value.startsWith("http")) return null;
      if (/(image|preview|output|artifact|file|url)/i.test(key)) {
        return value;
      }
      if (/\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(value)) {
        return value;
      }
      return null;
    }

    if (Array.isArray(value)) {
      for (const item of value) {
        const found = this.findImageUrlInValue(item, key);
        if (found) return found;
      }
      return null;
    }

    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      for (const [k, v] of Object.entries(record)) {
        const found = this.findImageUrlInValue(v, k);
        if (found) return found;
      }
    }

    return null;
  }

  private execCommand(bin: string, args: string[], allowFailure = false) {
    return new Promise<{ code: number; stdout: string; stderr: string }>(
      (resolve, reject) => {
        const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (chunk) => {
          stdout += chunk.toString();
        });
        child.stderr.on("data", (chunk) => {
          stderr += chunk.toString();
        });
        child.on("error", (error) => {
          if (allowFailure) {
            resolve({ code: -1, stdout, stderr: `${stderr}${error.message}` });
            return;
          }
          reject(error);
        });
        child.on("close", (code) => {
          if ((code ?? -1) !== 0 && !allowFailure) {
            reject(
              new Error(
                stderr ||
                  stdout ||
                  `${bin} ${args.join(" ")} failed with ${code}`,
              ),
            );
            return;
          }
          resolve({ code: code ?? -1, stdout, stderr });
        });
      },
    );
  }

  private modelHttpTimeoutMs(): number {
    const raw = this.configService.get<string>("MODEL_HTTP_TIMEOUT_MS");
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return 20000;
  }

  private videoHttpTimeoutMs(provider?: string): number {
    const normalized = (provider ?? "").toLowerCase();
    const providerKey =
      normalized === "seeddance"
        ? "SEEDDANCE_VIDEO_TIMEOUT_MS"
        : "DOUBAO_VIDEO_TIMEOUT_MS";
    const providerRaw = this.configService.get<string>(providerKey);
    const providerParsed = Number(providerRaw);
    if (Number.isFinite(providerParsed) && providerParsed > 0) {
      return providerParsed;
    }

    const sharedRaw = this.configService.get<string>("VIDEO_HTTP_TIMEOUT_MS");
    const sharedParsed = Number(sharedRaw);
    if (Number.isFinite(sharedParsed) && sharedParsed > 0) {
      return sharedParsed;
    }

    const commonRaw = this.configService.get<string>("MODEL_HTTP_TIMEOUT_MS");
    const commonParsed = Number(commonRaw);
    if (Number.isFinite(commonParsed) && commonParsed > 0) {
      return commonParsed;
    }

    return 90000;
  }

  private imageHttpTimeoutMs(): number {
    const specificRaw = this.configService.get<string>(
      "DOUBAO_IMAGE_TIMEOUT_MS",
    );
    const specificParsed = Number(specificRaw);
    if (Number.isFinite(specificParsed) && specificParsed > 0) {
      return specificParsed;
    }
    const commonRaw = this.configService.get<string>("MODEL_HTTP_TIMEOUT_MS");
    const commonParsed = Number(commonRaw);
    if (Number.isFinite(commonParsed) && commonParsed > 0) {
      return commonParsed;
    }
    return 90000;
  }

  private imageGenerateMaxRetries(): number {
    const raw = this.configService.get<string>("DOUBAO_IMAGE_MAX_RETRIES");
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 1) {
      return Math.min(Math.floor(parsed), 5);
    }
    return 3;
  }

  private imageRetryBackoffMs(attempt: number): number {
    const base = 1200;
    return Math.min(base * 2 ** Math.max(attempt - 1, 0), 8000);
  }

  private isTimeoutError(error: unknown): boolean {
    if (!axios.isAxiosError(error)) {
      return false;
    }
    return (
      error.code === "ECONNABORTED" ||
      /timeout/i.test(error.message ?? "") ||
      /timed out/i.test(error.message ?? "")
    );
  }

  private shouldRetryImageError(error: unknown): boolean {
    if (!axios.isAxiosError(error)) {
      return false;
    }

    if (this.isTimeoutError(error)) {
      return true;
    }

    const status = error.response?.status;
    if (status && (status === 408 || status === 429 || status >= 500)) {
      return true;
    }

    if (!error.response) {
      const code = (error.code ?? "").toUpperCase();
      if (
        [
          "ETIMEDOUT",
          "ECONNRESET",
          "ECONNREFUSED",
          "EHOSTUNREACH",
          "ENOTFOUND",
          "EAI_AGAIN",
          "ERR_NETWORK",
        ].includes(code)
      ) {
        return true;
      }
    }

    return false;
  }

  private isReferenceImageDownloadError(error: unknown): boolean {
    const message = this.formatProviderError(error).toLowerCase();
    return (
      message.includes("downloading url") ||
      message.includes("error while downloading") ||
      message.includes("timeout while downloading")
    );
  }

  private formatProviderError(error: unknown): string {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      const data = error.response?.data;
      const raw =
        typeof data === "string"
          ? data
          : data && typeof data === "object"
            ? JSON.stringify(data)
            : error.message;
      return status ? `HTTP ${status}: ${raw}` : raw;
    }
    return error instanceof Error ? error.message : String(error);
  }

  private buildPlaceholderImageUrl(prompt: string): string {
    const seed = Math.random().toString(36).slice(2, 10);
    return `https://placehold.co/1080x1920.png?seed=${seed}`;
  }

  private videoPollTimeoutMs(): number {
    const raw = this.configService.get<string>("VIDEO_TASK_TIMEOUT_MS");
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return 180000;
  }

  private videoPollIntervalMs(): number {
    const raw = this.configService.get<string>("VIDEO_TASK_POLL_INTERVAL_MS");
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    return 3000;
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private buildProfessionalVideoPrompt(
    input: GenerateVideoPromptInput,
  ): string {
    return [
      `维持原有风格（${input.style}），`,
      input.sceneIndex && input.sceneTotal
        ? `第${input.sceneIndex}镜（共${input.sceneTotal}镜），`
        : "",
      `围绕分镜“${input.sceneText}”，`,
      input.keyframePrompt
        ? `以关键帧视觉基调“${input.keyframePrompt}”为静态参考并扩展为连贯动态镜头，`
        : "",
      "角色主体一致，服装与妆造根据场景自然变化，",
      "强调环境光与氛围（电影感、浅景深、细节清晰、高质感），",
      "镜头语言包含特写与平滑运动，节奏自然，",
      "1080x1920竖屏构图，干净背景，禁止任何字幕或可读文字。",
    ].join("");
  }

  private buildProfessionalKeyframePrompt(
    input: GenerateKeyframePromptInput,
  ): string {
    return [
      `风格：电影感写实，融合${input.style}调性。`,
      `分镜：第${input.sceneIndex}镜 / 共${input.sceneTotal}镜。`,
      `场景内容：${input.sceneText}。`,
      "镜头语言：主体清晰，前后景层次分明，光影自然，情绪稳定，细节真实。",
      "角色约束：保持同一人物身份，动作与服装根据当前场景变化，不照搬参考图背景。",
      "画面约束：1080x1920 竖屏，禁止任何字幕、文字、logo、水印与可读字符。",
    ].join("\n");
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

    const opening = "留一段话，给正在长大的你";
    const body = (lines.length ? lines : ["把今天过好，就是通往明天的路。"])
      .slice(0, 8)
      .map(
        (line, index) =>
          `${this.fallbackTopic(line, index)}｜${line.replace(/[，,；;。！？!?]+$/g, "")}`,
      );
    const closing = "终有一日，你会活成自己喜欢的样子";
    return [opening, ...body, closing].join("\n");
  }

  private tryBuildGrowthRewrite(sourceText: string): string | null {
    const traitMap: Record<string, string> = {
      自勉: "勇气｜从第一步开始",
      自立: "边界｜把“拒绝”说得温柔",
      自愈: "复原力｜跌倒也能弹回",
      自由: "选择权｜把方向握在手里",
      自律: "节奏感｜把小事做久",
      自理: "掌控力｜先把生活盘稳",
      自主: "信任自己｜让决定算数",
      自信: "向光｜抬头就有路",
    };
    const traits = Array.from(
      new Set(
        sourceText
          .replace(/[。！？!?]/g, " ")
          .split(/[、，,\s]+/)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    ).filter((item) => traitMap[item]);

    if (traits.length < 4) {
      return null;
    }

    const opening = "留一段话，给正在长大的你";
    const body = traits.map((trait) => traitMap[trait]);
    const closing = "终有一日，你会活成自己喜欢的样子";
    return [opening, ...body, closing].join("\n");
  }

  private fallbackTopic(line: string, index: number): string {
    const seed = line.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "");
    if (seed.length >= 4) {
      return seed.slice(0, 4);
    }
    return `要点${index + 1}`;
  }

  private parseSeriesFrameworkText(text: string): {
    style: string;
    description: string;
  } {
    const json = this.tryExtractJsonObject(text);
    if (json) {
      const style = this.pickStringField(json, ["style", "videoStyle", "风格"]);
      const description = this.pickStringField(json, [
        "description",
        "seriesDescription",
        "描述",
      ]);
      if (style || description) {
        return {
          style: style ?? "",
          description: description ?? "",
        };
      }
    }

    const lines = text
      .split(/\n+/)
      .map((item) => item.trim())
      .filter(Boolean);
    const styleLine = lines.find((line) =>
      /^(\*{0,2})?(风格|style)\s*[:：]/i.test(line),
    );
    const descLine = lines.find((line) =>
      /^(\*{0,2})?(描述|description)\s*[:：]/i.test(line),
    );
    if (styleLine || descLine) {
      return {
        style: styleLine
          ? styleLine.replace(/^(\*{0,2})?(风格|style)\s*[:：]\s*/i, "").trim()
          : "",
        description: descLine
          ? descLine
              .replace(/^(\*{0,2})?(描述|description)\s*[:：]\s*/i, "")
              .trim()
          : "",
      };
    }

    return {
      style: "",
      description: "",
    };
  }

  private pickStringField(
    payload: Record<string, unknown>,
    keys: string[],
  ): string | null {
    for (const key of keys) {
      if (typeof payload[key] === "string") {
        const value = (payload[key] as string).trim();
        if (value) return value;
      }
    }
    return null;
  }

  private tryExtractJsonObject(text: string): Record<string, unknown> | null {
    const trimmed = text
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    try {
      const parsed = JSON.parse(trimmed);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      const firstBrace = trimmed.indexOf("{");
      const lastBrace = trimmed.lastIndexOf("}");
      if (firstBrace === -1 || lastBrace <= firstBrace) return null;
      try {
        const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
  }

  private buildLocalSeriesFramework(keywords: string[]) {
    const cleaned = keywords.map((item) => item.trim()).filter(Boolean);
    const main = cleaned.slice(0, 6).join("、") || "成长、治愈、行动";
    return {
      style: `写实电影感，节奏明快，围绕「${main}」展开的竖屏叙事风格。`,
      description: `这是一个聚焦「${main}」的短视频系列，通过连续人物故事与真实情境，呈现可执行的方法和情绪共鸣，让观众在每一集都能获得一个具体启发。`,
    };
  }

  private pickText(payload: unknown): string | null {
    if (!payload || typeof payload !== "object") return null;
    const p = payload as Record<string, unknown>;
    const choices = p.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const first = choices[0] as Record<string, unknown>;
      const message = first?.message as Record<string, unknown> | undefined;
      if (message && typeof message.content === "string") {
        return message.content;
      }
    }
    const candidates = ["text", "transcript", "result", "content"];
    for (const key of candidates) {
      if (typeof p[key] === "string") return p[key] as string;
    }
    if (p.data && typeof p.data === "object") {
      return this.pickText(p.data);
    }
    return null;
  }

  private pickUrl(payload: unknown, fields: string[]): string | null {
    const found = this.pickString(payload, fields);
    if (found) return found;

    if (!payload || typeof payload !== "object") return null;
    const p = payload as Record<string, unknown>;
    if (Array.isArray(p.data) && p.data.length > 0) {
      const first = p.data[0];
      if (first && typeof first === "object") {
        const candidate = first as Record<string, unknown>;
        for (const field of fields) {
          if (typeof candidate[field] === "string") {
            return candidate[field] as string;
          }
        }
      }
    }
    for (const field of fields) {
      if (typeof p[field] === "string") {
        return p[field] as string;
      }
    }
    if (p.data && typeof p.data === "object") {
      return this.pickUrl(p.data, fields);
    }
    return null;
  }

  private pickString(payload: unknown, fields: string[]): string | null {
    if (payload == null) return null;
    if (typeof payload === "string") {
      const trimmed = payload.trim();
      return trimmed || null;
    }
    if (typeof payload === "number" || typeof payload === "boolean") {
      return String(payload);
    }

    const queue: unknown[] = [payload];
    const visited = new Set<unknown>();
    let depthGuard = 0;

    while (queue.length > 0 && depthGuard < 500) {
      depthGuard += 1;
      const current = queue.shift();
      if (!current || typeof current !== "object") continue;
      if (visited.has(current)) continue;
      visited.add(current);

      if (Array.isArray(current)) {
        for (const item of current) queue.push(item);
        continue;
      }

      const record = current as Record<string, unknown>;
      for (const field of fields) {
        const direct = record[field];
        if (typeof direct === "string" && direct.trim()) return direct.trim();
        if (typeof direct === "number" || typeof direct === "boolean")
          return String(direct);
      }

      for (const value of Object.values(record)) {
        queue.push(value);
      }
    }

    return null;
  }
}
