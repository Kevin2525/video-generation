import { IsBoolean, IsOptional, IsString } from "class-validator";

export class UpdateScenePromptDto {
  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsBoolean()
  regenerate?: boolean;
}
