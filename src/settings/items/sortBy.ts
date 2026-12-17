import type { KrasichkiSettings } from "../../interfaces/settings";
import type { SortBy } from "../../interfaces/sortBy";
import { SettingsItem, type ValidationResult } from "../base";
import { invertLabels, SORT_BY_LABELS } from "../options";

export class SortBySettingsItem extends SettingsItem<SortBy> {
  readonly id = "sortBy";
  readonly label = "Sort models by";
  readonly description = "Order of models in /krasichki (next open)";
  readonly values = Object.values(SORT_BY_LABELS);

  static get defaultValue(): SortBy {
    return "asc";
  }

  format(config: KrasichkiSettings): string {
    const value = config[this.id];
    return value
      ? SORT_BY_LABELS[value]
      : SORT_BY_LABELS[SortBySettingsItem.defaultValue];
  }

  setConfig(_config: KrasichkiSettings, value: string): ValidationResult {
    const inverted = invertLabels(SORT_BY_LABELS);
    const parsed = inverted[value];
    if (!parsed) {
      return { valid: false, errors: [`Invalid sort order: "${value}"`] };
    }
    return {
      valid: true,
      config: { sortBy: parsed },
    };
  }
}
