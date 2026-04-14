import { IsOptional, IsString } from 'class-validator';

export class UpdateKeyframeDto {
  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsString()
  referenceImageUrl?: string;
}
