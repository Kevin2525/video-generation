import { IsOptional, IsString } from 'class-validator';

export class GenerateKeyframesDto {
  @IsOptional()
  @IsString()
  provider?: string;
}
