import { IsOptional, IsString } from 'class-validator';

export class ConfirmScriptDto {
  @IsOptional()
  @IsString()
  scriptId?: string;

  @IsString()
  confirmedText!: string;
}
