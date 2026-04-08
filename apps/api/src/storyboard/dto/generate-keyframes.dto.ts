import { IsArray, IsOptional, IsString } from 'class-validator';

export class GenerateKeyframesDto {
  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedCharacterIds?: string[];
}
