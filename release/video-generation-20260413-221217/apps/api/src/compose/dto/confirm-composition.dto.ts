import { IsOptional, IsString } from 'class-validator';

export class ConfirmCompositionDto {
  @IsOptional()
  @IsString()
  compositionId?: string;
}
