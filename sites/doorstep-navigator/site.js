// Doorstep navigator page bootstrap.
// Order matters: the fetch guard (G3) is installed BEFORE the runtime is imported, so no
// runtime request can bypass it. This file may import private-state.js; site-actions.js
// (model-callable) may not.
import { Ledger } from "./js/ledger.js";
import { buildPlan, paintPlan } from "./js/plan-model.js";
import { onPlanInputsChange, publicInputs, recordSimulatedReceipt } from "./js/plan-inputs.js";
import { egressTokens, onPrivateChange, providerLoaded, resultsForRender } from "./js/private-state.js";
import { providerFor } from "./js/providers.js";
import { startDetailsPanel } from "./js/details-panel.js";
import { installEngineAdapter, installFetchGuard } from "./runtime-adapter.js";

export class Navigator {
  static GREETING = "I can ask local help providers what they offer this week, after you approve each one. Put your circumstances in Your details, not in this chat: the page checks which services fit you on this device.";
  static ledger = new Ledger();
  static engine = null;
  static adapter = null;

  static paint() {
    paintPlan(document, document.getElementById("plan"), buildPlan(resultsForRender(), publicInputs()));
    Navigator.ledger.paint(document, document.getElementById("ledger"), location.origin);
  }

  static async start() {
    installFetchGuard({ tokens: egressTokens, ledger: Navigator.ledger });
    startDetailsPanel(document);
    onPrivateChange(Navigator.paint);
    onPlanInputsChange(Navigator.paint);
    Navigator.ledger.onChange(() => Navigator.ledger.paint(document, document.getElementById("ledger"), location.origin));
    Navigator.paint();
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      Navigator.engine = booted.engine;
      Navigator.adapter = installEngineAdapter(booted.engine, {
        pageOrigin: location.origin,
        tokens: egressTokens,
        ledger: Navigator.ledger,
        providerFor: providerFor,
        onProviderLoaded: providerLoaded,
        onSimulatedReceipt: recordSimulatedReceipt,
      });
      const needsKey = !booted.engine.mockLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below. Your details panel and plan work without it."
        : "Assistant connected.";
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (!needsKey && first) {
        first.textContent = Navigator.GREETING;
      }
    } catch (error) {
      status.textContent = "The assistant could not load. Your details panel still works.";
      console.error("Assistant startup failed", error);
    }
  }
}

if (typeof window !== "undefined") {
  // Test hook: counters only, never details or results.
  window.__doorstep = {
    ledgerSummary: () => ({ checked: Navigator.ledger.checked, blocked: Navigator.ledger.blocked, entries: Navigator.ledger.entries.map((e) => ({ ...e })) }),
    adapterStats: () => Navigator.adapter?.stats,
    engine: () => Navigator.engine,
  };
  await Navigator.start();
}
