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
exports.ScriptsController = void 0;
const common_1 = require("@nestjs/common");
const current_user_decorator_1 = require("../common/decorators/current-user.decorator");
const roles_decorator_1 = require("../common/decorators/roles.decorator");
const role_enum_1 = require("../common/enums/role.enum");
const jwt_auth_guard_1 = require("../common/guards/jwt-auth.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const confirm_script_dto_1 = require("./dto/confirm-script.dto");
const generate_script_dto_1 = require("./dto/generate-script.dto");
const scripts_service_1 = require("./scripts.service");
let ScriptsController = class ScriptsController {
    constructor(scriptsService) {
        this.scriptsService = scriptsService;
    }
    generate(episodeId, userId, dto) {
        return this.scriptsService.enqueueGenerate(episodeId, userId, dto);
    }
    confirm(episodeId, userId, dto) {
        return this.scriptsService.confirm(episodeId, userId, dto);
    }
};
exports.ScriptsController = ScriptsController;
__decorate([
    (0, common_1.Post)(':id/script/generate'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, generate_script_dto_1.GenerateScriptDto]),
    __metadata("design:returntype", void 0)
], ScriptsController.prototype, "generate", null);
__decorate([
    (0, common_1.Put)(':id/script/confirm'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, confirm_script_dto_1.ConfirmScriptDto]),
    __metadata("design:returntype", void 0)
], ScriptsController.prototype, "confirm", null);
exports.ScriptsController = ScriptsController = __decorate([
    (0, common_1.Controller)('episodes'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)(role_enum_1.RoleCode.Admin, role_enum_1.RoleCode.Editor),
    __metadata("design:paramtypes", [scripts_service_1.ScriptsService])
], ScriptsController);
//# sourceMappingURL=scripts.controller.js.map