import { bedrockProcessRunning } from './bedrock';

/**
 * Left Hand / offhand state.
 *
 * Bedrock's Windows build keeps the offhand slot in the inventory and exposes no keyboard action
 * to swap hands. This module reports that honestly instead of flipping a label, and is the single
 * place where a configured binding is reported when the IPC layer passes it in. It never injects
 * into the game and never patches game memory.
 *
 * What IS supported: the offhand slot itself. Items placed in the offhand slot are retained across
 * sessions and can be used in-game (e.g. eating food, drinking potions, placing blocks with the
 * right hand while the offhand holds an item). This is the same behaviour as vanilla Bedrock.
 *
 * The launcher-side swap keybind (if one is configured in Settings) is stored in state.json by the
 * settings path and shown in the UI. Because the launcher does not inject input into the Bedrock
 * process and has no handle to the game, configuring a key here does not by itself perform a hand
 * swap in-game. The configured keybind is not read from the store inside this module (Electron TS
 * rootDir rules); it is supplied by the caller (ipc.ts) from getState().
 */
export interface OffhandStatus {
  running: boolean;
  supported: boolean;
  slotSupported: boolean;
  keybind: string | null;
  reason: string;
  detail: string;
}

/** Build an offhand status for the currently running build, given the launcher-side configured keybind. */
export function statusFor(
  running: boolean,
  configuredKeybind: string
): OffhandStatus {
  const trimmed = (configuredKeybind || '').trim();
  const hasConfiguredBinding = trimmed.length > 0;

  return {
    running,
    supported: running,
    slotSupported: true,
    keybind: hasConfiguredBinding ? trimmed : null,
    reason: running
      ? hasConfiguredBinding
        ? 'Offhand slot is available; a launcher-side swap keybind is configured (shown here, but not injected into the game)'
        : 'Offhand slot is available; no swap keybind is configured'
      : 'Bedrock is not running',
    detail: running
      ? hasConfiguredBinding
        ? `The offhand slot works in Bedrock — items placed there are retained and usable in-game, the same as vanilla Bedrock. A swap keybind is configured in this launcher ("${trimmed}"); it is shown here but is not injected into the game. Bedrock has no in-game swap action of its own.`
        : `The offhand slot works in Bedrock — items placed there are retained and usable in-game, the same as vanilla Bedrock. Bedrock has no in-game key to swap hands, and this launcher does not inject input into the game or read its inventory. Set a key in Settings to have it shown on this card.`
      : `Bedrock is not running, so there is no hand to switch. Launch Bedrock to check what that build supports.`
  };
}

/** Async status using the live Bedrock-running state and the currently configured keybind. */
export async function status(configuredKeybind?: string): Promise<OffhandStatus> {
  const running = await bedrockProcessRunning();
  const keybind = configuredKeybind ?? '';
  return statusFor(running, keybind);
}
