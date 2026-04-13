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
exports.ComposeController = void 0;
const common_1 = require("@nestjs/common");
const current_user_decorator_1 = require("../common/decorators/current-user.decorator");
const roles_decorator_1 = require("../common/decorators/roles.decorator");
const role_enum_1 = require("../common/enums/role.enum");
const jwt_auth_guard_1 = require("../common/guards/jwt-auth.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const model_gateway_service_1 = require("../model-gateway/model-gateway.service");
const confirm_composition_dto_1 = require("./dto/confirm-composition.dto");
const create_composition_dto_1 = require("./dto/create-composition.dto");
const compose_service_1 = require("./compose.service");
let ComposeController = class ComposeController {
    constructor(composeService, modelGatewayService) {
        this.composeService = composeService;
        this.modelGatewayService = modelGatewayService;
    }
    async capabilities() {
        const capability = await this.modelGatewayService.ttsCapabilities();
        return {
            ttsAvailable: capability.available,
            ttsProviders: capability.providers,
            preferredTtsProvider: capability.preferredProvider,
            voiceOptions: capability.voiceOptions ?? [],
        };
    }
    compose(episodeId, userId, dto) {
        return this.composeService.enqueueCompose(episodeId, userId, dto);
    }
    confirm(episodeId, userId, dto) {
        return this.composeService.confirm(episodeId, userId, dto);
    }
};
exports.ComposeController = ComposeController;
__decorate([
    (0, common_1.Get)('compose/capabilities'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], ComposeController.prototype, "capabilities", null);
__decorate([
    (0, common_1.Post)(':id/compose'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, create_composition_dto_1.CreateCompositionDto]),
    __metadata("design:returntype", void 0)
], ComposeController.prototype, "compose", null);
__decorate([
    (0, common_1.Put)(':id/compose/confirm'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, confirm_composition_dto_1.ConfirmCompositionDto]),
    __metadata("design:returntype", void 0)
], ComposeController.prototype, "confirm", null);
exports.ComposeController = ComposeController = __decorate([
    (0, common_1.Controller)('episodes'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)(role_enum_1.RoleCode.Admin, role_enum_1.RoleCode.Editor),
    __metadata("design:paramtypes", [compose_service_1.ComposeService,
        model_gateway_service_1.ModelGatewayService])
], ComposeController);
//# sourceMappingURL=compose.controller.js.map