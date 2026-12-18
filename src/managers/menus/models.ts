import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { modelBadges } from "../../ui/badges";
import { modelReady } from "../../ui/notifyMessages";
import { Action } from "../../enums/action";
import { Status } from "../../enums/status";
import { Model } from "../../models/model";
import { supportsModelLifecycle } from "../../utils/lifecycle";
import { EventManager } from "../events";
import type { ServerManager } from "../server";
import type { SettingsService } from "../../settings/settings";

/**
 * Interactive model selection/action flow for the `/krasichki` command.
 *
 * Owns the select-model → select-action loop and the per-status action
 * tables, plus the non-blocking model load pipeline (progress events,
 * inflight tracking, success/failure handling).
 *
 * Split out of `CommandManager`: command routing stays there;
 * this class is the self-contained interactive concern.
 * `ServerManager` is injected so load/refresh paths can reach the
 * server registry without coupling the menu to command routing.
 */
export class ModelsMenu {
  constructor(
    private readonly serverManager: ServerManager,
    private readonly settings: SettingsService,
    private readonly eventManager: EventManager,
  ) {}

  /**
   * Runs the interactive model selection menu.
   */
  async show(ctx: ExtensionCommandContext, pi: ExtensionAPI): Promise<void> {
    // Ensure we have the correct models first
    await this.serverManager.update(pi);

    // Show alerts
    for (const error of this.serverManager.getErrors())
      ctx.ui.notify(error, "error");

    for (const warning of this.serverManager.getWarnings())
      ctx.ui.notify(warning, "warning");

    // Process the execution
    const event = await this.selectionLoop(
      ctx,
      await this.serverManager.getAllModels(),
    );

    if (!event) return;
    const { action, model } = event;

    // Action: Cancel
    if (!action || action === Action.CANCEL) return;

    // Action: Info
    if (action === Action.INFO) {
      const info = await model.getInfo();
      ctx.ui.notify(info, "info");
      return;
    }

    // Action: Unload
    if (action === Action.UNLOAD) {
      this.eventManager.unloadModel(model, ctx, pi);
      return;
    }

    // Action: Reload
    if (action === Action.RELOAD) {
      this.eventManager.reloadModel(model, ctx, pi);
      return;
    }

    // Action: Switch
    if (action === Action.SWITCH) {
      const status = await model.getStatus();

      // A model that is already loading on a mode we load ourselves can now
      // add feedback. Elsewhere (the platform) the load belongs to the
      // server: switching is all that is left to do, and asking would send
      // a warm-up request of its own.
      if (status === Status.LOADING && supportsModelLifecycle(model.server.mode))
        return this.eventManager.loadWithFeedback(model, ctx, pi);

      const { serverId } = model;
      const piModel = ctx.modelRegistry.find(serverId, model.id);
      if (!piModel)
        throw new Error(`Cannot find model ${model.name} in pi registry`);

      await pi.setModel(piModel);
      ctx.ui.notify(modelReady(model.name), "info");
      return;
    }

    // Actions: Load / Load & Switch / Retry
    const loadActions = [Action.LOAD, Action.LOAD_AND_SWITCH, Action.RETRY];
    if (loadActions.includes(action)) {
      // Load the model without blocking the UI (intentionally not awaiting it)
      this.eventManager.loadWithFeedback(model, ctx, pi);
    }
  }

  /**
   * Handles the menu for model selection.
   * Loops: select model → select action → handle action.
   *
   * Escape on actions menu goes back to model selection.
   * Escape on model selection exits.
   *
   * @returns The selected action and model
   */
  private async selectionLoop(
    ctx: ExtensionCommandContext,
    models: Model[],
  ): Promise<{ action: Action; model: Model } | null> {
    while (true) {
      // Select the model
      const model = await this.selectModel(ctx, models);
      if (!model) return null;

      // Select the action
      const actions = await this.getActionsForModel(model);
      const action = await this.selectAction(ctx, model, actions);
      if (action === null) {
        // Escape key pressed => back to model selection
        continue;
      }

      // Return the selected action and model
      return { action, model };
    }
  }

  /**
   * Select a model from the list. Returns null if user cancels.
   *
   * @returns The model selected by the user
   */
  private async selectModel(
    ctx: ExtensionCommandContext,
    models: Model[],
  ): Promise<Model | null> {
    const showServerUrls = await this.settings.resolveShowServerUrls();
    const showServerModes = await this.settings.resolveShowServerModes();

    const rows = await Promise.all(
      models.map(async (model) => ({
        label: (await model.getLabel()).trim(),
        // Quant and engine as plates of their own, next to the name.
        badges: modelBadges(model.quant, model.engine),
        name: model.name,
        id: model.id,
        serverUrl: model.serverUrl,
        mode: model.server.mode,
      })),
    );

    // Twin models (same name, same server) render rows that differ only by
    // the status icon — which says nothing about identity, so the user
    // cannot tell which file is loaded. Append the model ID to all of a
    // twin group's rows, regardless of status. Same-name models on
    // different servers stay unsuffixed: the server suffix tells them
    // apart. (PLAN.md item 9: no warning notification, the suffix suffices.)
    const twinKeys = new Set<string>();
    const seenKeys = new Set<string>();
    for (const { name, serverUrl } of rows) {
      const key = `${serverUrl}\u0000${name}`;
      if (seenKeys.has(key)) twinKeys.add(key);
      seenKeys.add(key);
    }
    const twinSuffix = ({ name, id, serverUrl }: (typeof rows)[number]) =>
      twinKeys.has(`${serverUrl}\u0000${name}`) ? ` (${id})` : "";

    // Pad on visible width: badges carry ANSI, and emoji take two cells —
    // UTF-16 length would misalign every row that has either.
    const labelWidth = Math.max(
      ...rows.map(({ label }) => visibleWidth(label)),
    );
    const badgeWidth = Math.max(
      0,
      ...rows.map(({ badges }) => visibleWidth(badges)),
    );

    // Decorate the label so the spacing makes it seem more like a table
    const choices = rows.map((row) => {
      const extraPadding = 2;
      const padLen = labelWidth - visibleWidth(row.label) + extraPadding;
      const modeSuffix = showServerModes ? ` (${row.mode})` : "";
      const serverSuffix = showServerUrls
        ? ` [Server: ${row.serverUrl}${modeSuffix}]`
        : "";
      const badges = row.badges
        ? `${row.badges}${" ".repeat(badgeWidth - visibleWidth(row.badges))} `
        : "";
      return `${row.label}${" ".repeat(padLen)}${badges}${serverSuffix}${twinSuffix(row)}`;
    });

    const choice = await ctx.ui.select("Available models:", choices);
    if (!choice) return null;
    const idx = choices.indexOf(choice);

    return models[idx];
  }

  /**
   * Get available actions for a model based on its mode and status.
   *
   * Single and legacy servers load their model at process startup and their
   * `unloadModel` is a no-op, so neither Unload nor Reload (unload → load) is
   * offered for them — only lifecycle-free actions remain. Models that are
   * not agent models (images, and the kinds pi has no use for) get Info and
   * Cancel only.
   *
   * @returns A mapping of actions for each status
   */
  private async getActionsForModel(model: Model): Promise<Array<Action>> {
    const base = [Action.INFO, Action.CANCEL];

    // An image model is not an agent model, and a model pi has no use for is
    // not registered at all: there is nothing to switch to, and warming one
    // up would send a chat request it cannot answer.
    const role = model.role;
    if (role === "image" || role === "other") return base;

    const supportsLifecycle = supportsModelLifecycle(model.server.mode);

    const actions: Record<Status, Array<Action>> = {
      [Status.LOADED]: supportsLifecycle
        ? [Action.SWITCH, Action.UNLOAD, Action.RELOAD, ...base]
        : [Action.SWITCH, ...base],
      [Status.LOADING]: [Action.SWITCH, ...base],
      [Status.FAILED]: [Action.RETRY, ...base],
      [Status.SLEEPING]: supportsLifecycle
        ? [Action.SWITCH, Action.UNLOAD, Action.RELOAD, ...base]
        : [Action.SWITCH, ...base],
      [Status.UNLOADED]: [Action.LOAD_AND_SWITCH, Action.LOAD, ...base],
      [Status.UNMANAGED]: [Action.SWITCH, ...base],
    };

    const status = await model.getStatus();
    return actions[status];
  }

  /**
   * Selects an action for a model.
   *
   * @returns The selected action
   */
  private async selectAction(
    ctx: ExtensionCommandContext,
    model: Model,
    actions: Array<Action>,
  ): Promise<Action | null> {
    const labels = actions.map((a) => String(a));
    const choice = await ctx.ui.select(`${model.name}`, labels);
    if (!choice) return null;

    const idx = labels.indexOf(choice);
    return actions[idx];
  }
}
