import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConsoleCommandDto {
  @IsString()
  @IsNotEmpty({ message: 'Порожня команда.' })
  @MaxLength(1000, { message: 'Команда задовга (до 1000 символів).' })
  command!: string;
}
