import { IsArray, IsOptional, IsString } from 'class-validator';

export class GenerateScriptDto {
  @IsOptional()
  @IsArray()
  textInputs?: string[];

  @IsOptional()
  @IsArray()
  referenceMediaIds?: string[];
}
