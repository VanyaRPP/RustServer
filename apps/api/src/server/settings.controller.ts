import { BadRequestException, Body, Controller, Get, Put } from '@nestjs/common';
import type { EditableSettings, SaveSettingsResult, SettingsOverview } from '@rust-panel/shared';
import { ConsoleService } from '../console/console.service';
import { PanelConfigService } from '../settings/panel-config.service';
import { EditableSettingsDto } from '../settings/settings.dto';
import { SettingsService, type ServerSettings } from '../settings/settings.service';
import { ServerService } from './server.service';

/** Only the fields the panel edits (drops the RCON password and anything a client adds). */
function editable(s: EditableSettings): EditableSettings {
  const { hostname, description, maxPlayers, worldSize, seed, port, rconPort } = s;
  return { hostname, description, maxPlayers, worldSize, seed, port, rconPort };
}

@Controller('settings')
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly panelConfig: PanelConfigService,
    private readonly server: ServerService,
    private readonly log: ConsoleService,
  ) {}

  @Get()
  async get(): Promise<SettingsOverview> {
    return {
      server: editable(await this.settings.load()),
      rustMapsKeySet: (await this.panelConfig.rustMapsKey()) !== null,
    };
  }

  /** Saves the settings. They apply the next time the server starts. */
  @Put()
  async save(@Body() body: EditableSettingsDto): Promise<SaveSettingsResult> {
    if (body.port === body.rconPort) throw new BadRequestException('Порт гри і порт RCON мають бути різними.');

    const before = await this.settings.load();
    const next: ServerSettings = { ...before, ...editable(body) };
    await this.settings.save(next);
    this.server.settingsChanged(next);

    const newWorld = before.seed !== next.seed || before.worldSize !== next.worldSize;
    const restartRequired = this.server.isActive();
    this.log.write(
      'panel',
      [
        'Налаштування збережено.',
        newWorld ? `Нова карта: розмір ${next.worldSize}, сід ${next.seed}.` : '',
        restartRequired ? 'Застосуються після перезапуску сервера.' : 'Застосуються під час наступного запуску.',
      ]
        .filter(Boolean)
        .join(' '),
    );
    return { newWorld, restartRequired };
  }
}
