import type { KrasichkiSettings } from "../../interfaces/settings";
import { SettingsItem, type ValidationResult } from "../base";

export class EnableSSESettingsItem extends SettingsItem<boolean> {
  readonly id = "enableSSE";
  readonly label = "Enable SSE";
  readonly description = "Use SSE to track model loading progress (next open)";
  readonly values = ["on", "off"];

  static get defaultValue(): boolean {
    return true;
  }

  format(config: KrasichkiSettings): string {
    return (config[this.id] ?? EnableSSESettingsItem.defaultValue)
      ? "on"
      : "off";
  }

  setConfig(_config: KrasichkiSettings, value: string): ValidationResult {
    return {
      valid: true,
      config: { enableSSE: value === "on" },
    };
  }
}
