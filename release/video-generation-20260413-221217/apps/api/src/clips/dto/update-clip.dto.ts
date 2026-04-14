import { IsIn, IsOptional, IsString, Max, Min } from 'class-validator';

export class UpdateClipDto {
  @IsOptional()
  @IsString()
  prompt?: string;

  @IsOptional()
  @IsIn(['doubao', 'seeddance'])
  provider?: 'doubao' | 'seeddance';

  @IsOptional()
  @Min(3)
  @Max(5)
  durationSec?: number;
}
