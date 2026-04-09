import { IsBoolean, IsOptional } from "class-validator";

export class GenerateClipPromptsDto {
  @IsOptional()
  @IsBoolean()
  forceRegenerate?: boolean;
}

