import { SeriesCharacterInputDto } from './series-character-input.dto';
export declare class CreateSeriesDto {
    title: string;
    description?: string;
    style: string;
    characterProfile?: string;
    coverAssetId?: string;
    referenceAssetIds?: string[];
    characters?: SeriesCharacterInputDto[];
}
