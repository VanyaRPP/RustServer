import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { code } from '../messages';

export class ConsoleCommandDto {
  @IsString()
  @IsNotEmpty({ message: code('console.emptyCommand') })
  @MaxLength(1000, { message: code('console.commandTooLong') })
  command!: string;
}
