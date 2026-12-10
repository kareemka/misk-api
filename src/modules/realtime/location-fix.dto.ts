import { IsLatitude, IsLongitude, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class LocationFixDto {
  @IsNumber()
  @IsLatitude()
  lat!: number;

  @IsNumber()
  @IsLongitude()
  lng!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(360)
  hdg?: number;

  /** km/h */
  @IsOptional()
  @IsNumber()
  @Min(0)
  spd?: number;
}
