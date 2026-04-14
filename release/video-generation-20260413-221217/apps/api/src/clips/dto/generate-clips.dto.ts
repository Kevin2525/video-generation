import { IsIn, IsOptional } from 'class-validator';

export class GenerateClipsDto {
  @IsOptional()
  @IsIn(['doubao', 'seeddance'])
  provider?: 'doubao' | 'seeddance';
}
