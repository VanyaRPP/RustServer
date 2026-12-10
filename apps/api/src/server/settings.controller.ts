import { existsSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import path from 'node:path';
import { Body, Controller, Get, Put } from '@nestjs/common';
import type {
  DataFolderInfo,
  EditableSettings,
  SaveGameRulesResult,
  SaveSettingsResult,
  SettingsOverview,
} from '@rust-panel/shared';
import { RUNTIME_DIR } from '../config';
import { ConsoleService } from '../console/console.service';
import { badRequest, msg } from '../messages';
import { invalidGameRule, sanitizeGameRules } from '../settings/game-rules';
import { PanelConfigService } from '../settings/panel-config.service';
import { EditableSettingsDto } from '../settings/settings.dto';
import { SettingsService, type ServerSettings } from '../settings/settings.service';
import { ServerService } from './server.service';

/** Only the fields the panel edits (drops the RCON password and anything a client adds). */
function editable(s: EditableSettings): EditableSettings {
  const { hostname, description, maxPlayers, worldSize, seed, port, rconPort } = s;
  return { hostname, description, maxPlayers, worldSize, seed, port, rconPort };
}

/** The data folder and the free space on its drive (asked of the nearest folder that exists). */
async function dataFolder(): Promise<DataFolderInfo> {
  let existing = RUNTIME_DIR;
  while (!existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  try {
    const stats = await statfs(existing);
    return { path: RUNTIME_DIR, freeBytes: stats.bavail * stats.bsize };
  } catch {
    return { path: RUNTIME_DIR, freeBytes: null };
  }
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
    const settings = await this.settings.load();
    return {
      server: editable(settings),
      gameRules: settings.gameRules,
      rustMapsKeySet: (await this.panelConfig.rustMapsKey()) !== null,
      dataFolder: await dataFolder(),
    };
  }

  /** Saves the settings. They apply the next time the server starts. */
  @Put()
  async save(@Body() body: EditableSettingsDto): Promise<SaveSettingsResult> {
    if (body.port === body.rconPort) throw badRequest('settings.samePorts');

    const before = await this.settings.load();
    const next: ServerSettings = { ...before, ...editable(body) };
    await this.settings.save(next);
    this.server.settingsChanged(next);

    const newWorld = before.seed !== next.seed || before.worldSize !== next.worldSize;
    const restartRequired = this.server.isActive();
    this.log.write('panel', msg(restartRequired ? 'settings.savedRestart' : 'settings.savedNextStart'));
    if (newWorld) this.log.write('panel', msg('settings.newWorld', { size: next.worldSize, seed: next.seed }));
    return { newWorld, restartRequired };
  }

  /**
   * Saves the game rules and, on a running server, sets them at once. Checked by game-rules.ts,
   * the one place their limits are written down (so no DTO class here).
   */
  @Put('game-rules')
  async saveGameRules(@Body() body: Record<string, unknown>): Promise<SaveGameRulesResult> {
    const wrong = invalidGameRule(body ?? {});
    if (wrong) throw badRequest('validation.gameRule', { rule: wrong });
    const before = await this.settings.load();
    const gameRules = sanitizeGameRules(body, before.gameRules);
    await this.settings.save({ ...before, gameRules });
    this.server.settingsChanged({ ...before, gameRules });

    const appliedNow = this.server.isRunning() && (await this.server.applyGameRules(gameRules));
    this.log.write('panel', msg(appliedNow ? 'settings.gameRulesApplied' : 'settings.gameRulesSaved'));
    return { appliedNow };
  }
}
