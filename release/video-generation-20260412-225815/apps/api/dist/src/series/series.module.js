"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SeriesModule = void 0;
const common_1 = require("@nestjs/common");
const media_module_1 = require("../media/media.module");
const model_gateway_module_1 = require("../model-gateway/model-gateway.module");
const series_controller_1 = require("./series.controller");
const series_service_1 = require("./series.service");
let SeriesModule = class SeriesModule {
};
exports.SeriesModule = SeriesModule;
exports.SeriesModule = SeriesModule = __decorate([
    (0, common_1.Module)({
        imports: [media_module_1.MediaModule, model_gateway_module_1.ModelGatewayModule],
        controllers: [series_controller_1.SeriesController],
        providers: [series_service_1.SeriesService],
        exports: [series_service_1.SeriesService],
    })
], SeriesModule);
//# sourceMappingURL=series.module.js.map