import { Type } from "class-transformer";
import { IsArray, IsString, ValidateNested } from "class-validator";

class ScenePromptItemDto {
  @IsString()
  sceneId!: string;

  @IsString()
  prompt!: string;
}

export class ConfirmScenePromptsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ScenePromptItemDto)
  prompts!: ScenePromptItemDto[];
}
