import { IsBoolean, IsOptional } from "class-validator";

export class GenerateScenePromptsDto {
  @IsOptional()
  @IsBoolean()
  forceRegenerate?: boolean;
}
