// Единая точка клиента для экранов: в тестах — локальный, в браузере — HTTP с фолбэком (D49).

import type { GameClient } from '@geo/shared';
import { HttpGameClient } from './http-game-client.js';
import { localGameClient } from './local-game-client.js';

const isTestRuntime =
  typeof process !== 'undefined' && typeof process.env?.VITEST === 'string';

export const gameClient: GameClient = isTestRuntime
  ? localGameClient
  : new HttpGameClient(localGameClient);

export { localGameClient };
