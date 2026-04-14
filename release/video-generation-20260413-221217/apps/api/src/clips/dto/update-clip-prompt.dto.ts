import { IsBoolean, IsOptional, IsString } from "class-validator";

export class UpdateClipPromptDto {
  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsBoolean()
  regenerate?: boolean;
}

