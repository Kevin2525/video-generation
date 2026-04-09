import {
  ArrayMinSize,
  IsArray,
  IsString,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

class ConfirmClipPromptItemDto {
  @IsString()
  sceneId!: string;

  @IsString()
  prompt!: string;
}

export class ConfirmClipPromptsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ConfirmClipPromptItemDto)
  prompts!: ConfirmClipPromptItemDto[];
}

