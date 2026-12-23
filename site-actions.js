// Registers Neuro-triage's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// Every action wraps App.page from app.js (same URL as index.html loads, no ?v= query),
// so the assistant and the page's own buttons share one set of rules and one state.
import { App } from "./app.js";

const MODULES = ["irm", "ct"];
const RESULTS = ["Glioma", "Meningioma", "Pituitary", "No Tumor", "Hemorrhage", "Ischemia", "Normal", "review"];

/**
 * Describes the site's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.readStateAction());
    actions.register(SiteActions.protocolAction());
    actions.register(SiteActions.loadSampleAction());
    actions.register(SiteActions.runTriageAction());
    actions.register(SiteActions.fillCaseSheetAction());
    actions.register(SiteActions.finalizeAction());
  }

  static readStateAction() {
    return {
      name: "get_triage_state",
      description: "Read what the Neuro-triage page shows now: today's date, the active module (irm = brain MRI tumours, ct = non-contrast CT stroke), model status, the loaded image, the example images, the latest result (class, probability, probabilities, safety warnings, urgency banner, lesion outline measurements), the case sheet with its allowed decisions, the version, and whether the case is closed. Call it before answering about the image, the result or the case sheet, and again in each turn that needs it: the visitor also uses the page. Changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static protocolAction() {
    return {
      name: "get_protocol",
      description: "Read the guideline-based next steps (\"conduite à tenir\") for a result, with their sources and the draft/validation status. Without arguments it returns the sheet for the latest result on the page. Use module and result to read another sheet, for example what to do for an ischemic stroke. Changes nothing. The sheets are in French.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          module: { type: "string", enum: MODULES, description: "irm (tumours on MRI) or ct (stroke on CT). Default: the active module." },
          result: { type: "string", enum: RESULTS, description: "Result class; review = uncertain result. Default: the latest result." },
        },
      },
      execute: (args) => App.page.getProtocol(args),
    };
  }

  static loadSampleAction() {
    return {
      name: "load_sample",
      description: "Load one of the page's public example images into the viewer, switching to its module. Call it only when the visitor asks to try an example. Replaces the image and clears the previous result. Does not analyse: call website_run_triage next. The visitor's own images are dropped on the page by the visitor; you cannot upload files.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: { type: "string", enum: App.page.sampleIds(), description: "Example id from website_get_triage_state samples." },
        },
      },
      execute: (args) => App.page.loadSample(args.id),
    };
  }

  static runTriageAction() {
    return {
      name: "run_triage",
      description: "Analyse the image loaded on the page, in the visitor's browser (nothing is uploaded): exam-type check, classification, safety rules, lesion outline, and the next-steps sheet. Call it when the visitor asks to analyse. If the image looks like the other exam type, it refuses with detectedMode: tell the visitor, and run again with that module only if they agree. Returns the new page state, or ok false with a reason.",
      effect: "write",
      timeoutMs: 240000,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          module: { type: "string", enum: MODULES, description: "irm or ct. Default: the active module." },
        },
      },
      execute: (args) => App.page.runTriage(args),
    };
  }

  static fillCaseSheetAction() {
    return {
      name: "fill_case_sheet",
      description: "Fill fields of the case sheet on the page with values the visitor gave. Only the fields you pass change. For relative times (\"two hours ago\") pass symptomOnsetMinutesAgo or arrivalMinutesAgo instead of computing a date. Call it only when the visitor gives these details. Returns the new state with the timing check (time since symptom onset, thrombolysis window) and the new version. Does not close the case.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          caseId: { type: "string", maxLength: 60, description: "Case or file number the visitor gave." },
          symptomOnset: { type: "string", maxLength: 16, description: "CT only. Symptom onset or last seen well, local time, YYYY-MM-DDTHH:MM." },
          symptomOnsetMinutesAgo: { type: "integer", minimum: 0, maximum: 10080, description: "CT only. Use instead of symptomOnset when the visitor gives a relative time: \"two hours ago\" = 120. The page turns it into a local time." },
          arrivalMinutesAgo: { type: "integer", minimum: 0, maximum: 10080, description: "CT only. Use instead of arrival for a relative time, in minutes before now." },
          arrival: { type: "string", maxLength: 16, description: "CT only. Arrival at the emergency department, YYYY-MM-DDTHH:MM." },
          scanTime: { type: "string", maxLength: 16, description: "Time of the scan analysis, YYYY-MM-DDTHH:MM." },
          nextStep: { type: "string", maxLength: 10, description: "MRI only. Date of the next step (tumour board, consultation, control MRI), YYYY-MM-DD." },
          decision: { type: "string", maxLength: 120, description: "The clinician's decision, exactly one of caseSheet.decisionChoices from website_get_triage_state." },
          notes: { type: "string", maxLength: 1000, description: "Observations the visitor dictated." },
        },
      },
      execute: (args) => App.page.fillCaseSheet(args),
    };
  }

  static finalizeAction() {
    return {
      name: "finalize_report",
      description: "Close the case and download the case report file. Irreversible: the sheet locks. Needs an analysis and a decision on the case sheet. In the turn you call it, first call website_get_triage_state and wait for its result: pass its version, or the version from a website_fill_case_sheet change made after it. The browser asks the visitor to confirm. If the site says the decision rules out a lesion the tool suggested, call again with acknowledgeMismatch true only after the visitor confirms that is the medical decision.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: { type: "integer", minimum: 0, description: "The latest version in this turn, from website_get_triage_state or website_fill_case_sheet." },
          acknowledgeMismatch: { type: "boolean", description: "True only when the visitor confirmed a decision that rules out a lesion the tool suggested." },
        },
      },
      execute: (args) => App.page.finalizeCase(args),
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
