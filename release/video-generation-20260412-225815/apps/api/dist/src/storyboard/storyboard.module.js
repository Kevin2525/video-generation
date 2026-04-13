"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.StoryboardModule = void 0;
const common_1 = require("@nestjs/common");
const episodes_module_1 = require("../episodes/episodes.module");
const jobs_module_1 = require("../jobs/jobs.module");
const media_module_1 = require("../media/media.module");
const model_gateway_module_1 = require("../model-gateway/model-gateway.module");
const storyboard_controller_1 = require("./storyboard.controller");
const storyboard_service_1 = require("./storyboard.service");
let StoryboardModule = class StoryboardModule {
};
exports.StoryboardModule = StoryboardModule;
exports.StoryboardModule = StoryboardModule = __decorate([
    (0, common_1.Module)({
        imports: [jobs_module_1.JobsModule, episodes_module_1.EpisodesModule, model_gateway_module_1.ModelGatewayModule, media_module_1.MediaModule],
        controllers: [storyboard_controller_1.StoryboardController],
        providers: [storyboard_service_1.StoryboardService],
        exports: [storyboard_service_1.StoryboardService],
    })
], StoryboardModule);
//# sourceMappingURL=storyboard.module.js.map