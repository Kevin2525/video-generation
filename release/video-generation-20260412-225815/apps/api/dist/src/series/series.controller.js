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
exports.SeriesController = void 0;
const common_1 = require("@nestjs/common");
const current_user_decorator_1 = require("../common/decorators/current-user.decorator");
const roles_decorator_1 = require("../common/decorators/roles.decorator");
const role_enum_1 = require("../common/enums/role.enum");
const jwt_auth_guard_1 = require("../common/guards/jwt-auth.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const add_series_character_dto_1 = require("./dto/add-series-character.dto");
const create_series_dto_1 = require("./dto/create-series.dto");
const generate_character_image_dto_1 = require("./dto/generate-character-image.dto");
const generate_series_framework_dto_1 = require("./dto/generate-series-framework.dto");
const list_series_dto_1 = require("./dto/list-series.dto");
const series_service_1 = require("./series.service");
let SeriesController = class SeriesController {
    constructor(seriesService) {
        this.seriesService = seriesService;
    }
    create(userId, dto) {
        return this.seriesService.create(userId, dto);
    }
    generateCharacterImage(userId, dto) {
        return this.seriesService.generateCharacterImage(userId, dto);
    }
    generateFramework(userId, dto) {
        return this.seriesService.generateFramework(userId, dto);
    }
    addCharacter(id, userId, dto) {
        return this.seriesService.addCharacter(id, userId, dto);
    }
    list(query) {
        return this.seriesService.list(query);
    }
    getById(id) {
        return this.seriesService.getById(id);
    }
    copy(id, userId) {
        return this.seriesService.copy(id, userId);
    }
};
exports.SeriesController = SeriesController;
__decorate([
    (0, common_1.Post)(),
    __param(0, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, create_series_dto_1.CreateSeriesDto]),
    __metadata("design:returntype", void 0)
], SeriesController.prototype, "create", null);
__decorate([
    (0, common_1.Post)('characters/generate-image'),
    __param(0, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, generate_character_image_dto_1.GenerateCharacterImageDto]),
    __metadata("design:returntype", void 0)
], SeriesController.prototype, "generateCharacterImage", null);
__decorate([
    (0, common_1.Post)('framework/generate'),
    __param(0, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, generate_series_framework_dto_1.GenerateSeriesFrameworkDto]),
    __metadata("design:returntype", void 0)
], SeriesController.prototype, "generateFramework", null);
__decorate([
    (0, common_1.Post)(':id/characters'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String, add_series_character_dto_1.AddSeriesCharacterDto]),
    __metadata("design:returntype", void 0)
], SeriesController.prototype, "addCharacter", null);
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [list_series_dto_1.ListSeriesDto]),
    __metadata("design:returntype", void 0)
], SeriesController.prototype, "list", null);
__decorate([
    (0, common_1.Get)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], SeriesController.prototype, "getById", null);
__decorate([
    (0, common_1.Post)(':id/copy'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, current_user_decorator_1.CurrentUser)('sub')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", void 0)
], SeriesController.prototype, "copy", null);
exports.SeriesController = SeriesController = __decorate([
    (0, common_1.Controller)('series'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)(role_enum_1.RoleCode.Admin, role_enum_1.RoleCode.Editor),
    __metadata("design:paramtypes", [series_service_1.SeriesService])
], SeriesController);
//# sourceMappingURL=series.controller.js.map