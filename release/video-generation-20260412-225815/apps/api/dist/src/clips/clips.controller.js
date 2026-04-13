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
exports.ClipsController = void 0;
const common_1 = require("@nestjs/common");
const current_user_decorator_1 = require("../common/decorators/current-user.decorator");
const roles_decorator_1 = require("../common/decorators/roles.decorator");
const role_enum_1 = require("../common/enums/role.enum");
const jwt_auth_guard_1 = require("../common/guards/jwt-auth.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const generate_clips_dto_1 = require("./dto/generate-clips.dto");
const update_clip_dto_1 = require("./dto/update-clip.dto");
const generate_clip_prompts_dto_1 = require("./dto/generate-clip-prompts.dto");
const update_clip_prompt_dto_1 = require("./dto/update-clip-prompt.dto");
const confirm_clip_prompts_dto_1 = require("./dto/confirm-clip-prompts.dto");
const clips_service_1 = require("./clips.service");
let ClipsController = class ClipsController {
    constructor(clipsService) {
        this.clipsService = clipsService;
    }
    generate(episodeId, userId, dto) {
        return this.clipsService.enqueueGenerate(episodeId, userId, dto);
    }
    generateClipPrompts(episodeId, userId, dto) {
        return this.clipsService.generateClipPrompts(episodeId, userId, dto);
    }
    updateClipPrompt(sceneId, userId, dto) {
        return this.clipsService.updateClipPrompt(sceneId, userId, dto);
    }
    confirmClipPrompts(episodeId, userId, dto) {
        return this.clipsService.confirmClipPrompts(episodeId, userId, dto);
    }
    updateClip(sceneId, userId, dto) {
        return this.clipsService.regenerate(sceneId, userId, dto);
    }
};
exports.ClipsController = ClipsController;
__decorate([
    (0, common_1.Post)('episodes/:id/scenes/clips/generate'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, generate_clips_dto_1.GenerateClipsDto]),
    __metadata("design:returntype", void 0)
], ClipsController.prototype, "generate", null);
__decorate([
    (0, common_1.Post)('episodes/:id/scenes/clips/prompts/generate'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, generate_clip_prompts_dto_1.GenerateClipPromptsDto]),
    __metadata("design:returntype", void 0)
], ClipsController.prototype, "generateClipPrompts", null);
__decorate([
    (0, common_1.Put)('scenes/:id/clip-prompt'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, update_clip_prompt_dto_1.UpdateClipPromptDto]),
    __metadata("design:returntype", void 0)
], ClipsController.prototype, "updateClipPrompt", null);
__decorate([
    (0, common_1.Put)('episodes/:id/scenes/clips/prompts/confirm'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, confirm_clip_prompts_dto_1.ConfirmClipPromptsDto]),
    __metadata("design:returntype", void 0)
], ClipsController.prototype, "confirmClipPrompts", null);
__decorate([
    (0, common_1.Put)('scenes/:id/clip'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, update_clip_dto_1.UpdateClipDto]),
    __metadata("design:returntype", void 0)
], ClipsController.prototype, "updateClip", null);
exports.ClipsController = ClipsController = __decorate([
    (0, common_1.Controller)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)(role_enum_1.RoleCode.Admin, role_enum_1.RoleCode.Editor),
    __metadata("design:paramtypes", [clips_service_1.ClipsService])
], ClipsController);
//# sourceMappingURL=clips.controller.js.map