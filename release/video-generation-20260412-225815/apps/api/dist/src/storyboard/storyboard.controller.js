"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StoryboardController = void 0;
const common_1 = require("@nestjs/common");
const current_user_decorator_1 = require("../common/decorators/current-user.decorator");
const roles_decorator_1 = require("../common/decorators/roles.decorator");
const role_enum_1 = require("../common/enums/role.enum");
const jwt_auth_guard_1 = require("../common/guards/jwt-auth.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const confirm_scene_prompts_dto_1 = require("./dto/confirm-scene-prompts.dto");
const generate_keyframes_dto_1 = require("./dto/generate-keyframes.dto");
const generate_scene_prompts_dto_1 = require("./dto/generate-scene-prompts.dto");
const update_scene_prompt_dto_1 = require("./dto/update-scene-prompt.dto");
const update_keyframe_dto_1 = require("./dto/update-keyframe.dto");
const storyboard_service_1 = require("./storyboard.service");
let StoryboardController = class StoryboardController {
    constructor(storyboardService) {
        this.storyboardService = storyboardService;
    }
    generate(episodeId, userId, dto) {
        return this.storyboardService.enqueueGenerate(episodeId, userId, dto);
    }
    generateScenePrompts(episodeId, userId, dto) {
        return this.storyboardService.generateScenePrompts(episodeId, userId, dto);
    }
    updateScenePrompt(sceneId, userId, dto) {
        return this.storyboardService.updateScenePrompt(sceneId, userId, dto);
    }
    confirmScenePrompts(episodeId, userId, dto) {
        return this.storyboardService.confirmScenePrompts(episodeId, userId, dto);
    }
    updateKeyframe(sceneId, userId, dto) {
        return this.storyboardService.regenerate(sceneId, userId, dto);
    }
};
exports.StoryboardController = StoryboardController;
__decorate([
    (0, common_1.Post)("episodes/:id/scenes/keyframes/generate"),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, current_user_decorator_1.CurrentUser)("sub")),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, generate_keyframes_dto_1.GenerateKeyframesDto]),
    __metadata("design:returntype", void 0)
], StoryboardController.prototype, "generate", null);
__decorate([
    (0, common_1.Post)("episodes/:id/scenes/prompts/generate"),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, current_user_decorator_1.CurrentUser)("sub")),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, generate_scene_prompts_dto_1.GenerateScenePromptsDto]),
    __metadata("design:returntype", void 0)
], StoryboardController.prototype, "generateScenePrompts", null);
__decorate([
    (0, common_1.Put)("scenes/:id/prompt"),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, current_user_decorator_1.CurrentUser)("sub")),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, update_scene_prompt_dto_1.UpdateScenePromptDto]),
    __metadata("design:returntype", void 0)
], StoryboardController.prototype, "updateScenePrompt", null);
__decorate([
    (0, common_1.Put)("episodes/:id/scenes/prompts/confirm"),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, current_user_decorator_1.CurrentUser)("sub")),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, confirm_scene_prompts_dto_1.ConfirmScenePromptsDto]),
    __metadata("design:returntype", void 0)
], StoryboardController.prototype, "confirmScenePrompts", null);
__decorate([
    (0, common_1.Put)("scenes/:id/keyframe"),
    __param(0, (0, common_1.Param)("id")),
    __param(1, (0, current_user_decorator_1.CurrentUser)("sub")),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, update_keyframe_dto_1.UpdateKeyframeDto]),
    __metadata("design:returntype", void 0)
], StoryboardController.prototype, "updateKeyframe", null);
exports.StoryboardController = StoryboardController = __decorate([
    (0, common_1.Controller)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)(role_enum_1.RoleCode.Admin, role_enum_1.RoleCode.Editor),
    __metadata("design:paramtypes", [storyboard_service_1.StoryboardService])
], StoryboardController);
//# sourceMappingURL=storyboard.controller.js.map