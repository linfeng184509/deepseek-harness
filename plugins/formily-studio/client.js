window.__ModuleLoader__.load({
  id: '@local/formily-studio',
  factory(require) {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    "use strict";
    var __create = Object.create;
    var __defProp = Object.defineProperty;
    var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames = Object.getOwnPropertyNames;
    var __getProtoOf = Object.getPrototypeOf;
    var __hasOwnProp = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames(from))
          if (!__hasOwnProp.call(to, key) && key !== except)
            __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

    // src/client.jsx
    var client_exports = {};
    __export(client_exports, {
      apply: () => apply,
      inject: () => inject
    });
    module.exports = __toCommonJS(client_exports);
    var import_react = __toESM(require("react"), 1);
    var NS = "formilyStudio";
    var TAB_KIND = "formily-studio";
    var TAB_ID = "@local/formily-studio";
    function isRecord(value) {
      return value !== null && typeof value === "object" && !Array.isArray(value);
    }
    var EN = {
      panel: "Formily forms",
      title: "Formily studio",
      subtitle: "Design Formily JSON Schema forms, preview them with Formily, and export schema and React code for frontend development.",
      designer: "Designer",
      reloadDesigner: "Reload from workspace",
      saveDesigner: "Save",
      publishDesigner: "Publish",
      languageZh: "\u7B80\u4F53\u4E2D\u6587",
      languageEn: "English",
      saving: "Saving\u2026",
      saved: "Saved to workspace",
      saveFailed: "Save failed",
      designerError: "Designer error",
      workspaceChanged: "Workspace changed; reload to apply",
      emptyTitle: "No Formily form yet",
      emptyBody: "Ask the agent to build a form. It updates the schema with the Formily tools and this panel follows it automatically.",
      emptyExample: "Example: \u201C\u5E2E\u6211\u505A\u4E00\u4E2A\u7528\u6237\u6CE8\u518C\u8868\u5355\uFF1A\u59D3\u540D\u3001\u90AE\u7BB1\u3001\u89D2\u8272\uFF08\u7BA1\u7406\u5458/\u6210\u5458\uFF09\u3001\u8BA2\u9605\u901A\u77E5\u3002\u201D",
      refresh: "Refresh",
      loading: "Loading form\u2026",
      error: "The Formily state route did not answer. Rebuild or re-enable the bundle, then refresh.",
      form: "Form"
    };
    var ZH = {
      panel: "Formily \u8868\u5355",
      title: "Formily \u8868\u5355",
      subtitle: "\u7528 Formily JSON Schema \u8BBE\u8BA1\u8868\u5355\uFF0C\u5728 DSH \u4E2D\u5B9E\u65F6\u9884\u89C8\uFF0C\u5E76\u5BFC\u51FA Schema \u4E0E React \u4EE3\u7801\u7528\u4E8E\u524D\u7AEF\u5F00\u53D1\u3002",
      designer: "\u8BBE\u8BA1\u5668",
      reloadDesigner: "\u4ECE\u5DE5\u4F5C\u533A\u91CD\u65B0\u52A0\u8F7D",
      saveDesigner: "\u4FDD\u5B58",
      publishDesigner: "\u53D1\u5E03",
      languageZh: "\u7B80\u4F53\u4E2D\u6587",
      languageEn: "English",
      saving: "\u4FDD\u5B58\u4E2D\u2026",
      saved: "\u5DF2\u4FDD\u5B58\u5230\u5DE5\u4F5C\u533A",
      saveFailed: "\u4FDD\u5B58\u5931\u8D25",
      designerError: "\u8BBE\u8BA1\u5668\u9519\u8BEF",
      workspaceChanged: "\u5DE5\u4F5C\u533A\u5DF2\u66F4\u65B0\uFF0C\u70B9\u51FB\u4ECE\u5DE5\u4F5C\u533A\u91CD\u65B0\u52A0\u8F7D",
      emptyTitle: "\u8FD8\u6CA1\u6709 Formily \u8868\u5355",
      emptyBody: "\u5728\u5BF9\u8BDD\u4E2D\u8BA9\u6A21\u578B\u8BBE\u8BA1\u4E00\u4E2A\u8868\u5355\u3002\u5B83\u4F1A\u7528 Formily \u5DE5\u5177\u66F4\u65B0 Schema\uFF0C\u8FD9\u4E2A\u9762\u677F\u4F1A\u81EA\u52A8\u540C\u6B65\u3002",
      emptyExample: "\u4F8B\u5982\uFF1A\u201C\u5E2E\u6211\u505A\u4E00\u4E2A\u7528\u6237\u6CE8\u518C\u8868\u5355\uFF1A\u59D3\u540D\u3001\u90AE\u7BB1\u3001\u89D2\u8272\uFF08\u7BA1\u7406\u5458/\u6210\u5458\uFF09\u3001\u8BA2\u9605\u901A\u77E5\u3002\u201D",
      refresh: "\u5237\u65B0",
      loading: "\u6B63\u5728\u8BFB\u53D6\u8868\u5355\u2026",
      error: "\u65E0\u6CD5\u8BFB\u53D6 Formily \u72B6\u6001\u3002\u8BF7\u786E\u8BA4\u63D2\u4EF6\u5DF2\u542F\u7528\uFF0C\u7136\u540E\u5237\u65B0\u9875\u9762\u3002",
      form: "\u8868\u5355"
    };
    var pageStyles = {
      display: "flex",
      flexDirection: "column",
      width: "100%",
      height: "100%",
      minWidth: 0,
      minHeight: 0,
      overflow: "hidden",
      color: "var(--dsw-alias-label-primary)",
      background: "var(--dsw-alias-bg-base)",
      fontSize: 13,
      lineHeight: 1.5
    };
    function ToolbarButton({ label, onClick, title }) {
      return /* @__PURE__ */ import_react.default.createElement(
        "button",
        {
          type: "button",
          title: title || label,
          onClick,
          style: {
            height: 28,
            padding: "0 10px",
            borderRadius: 7,
            border: "1px solid var(--dsw-alias-border-l2)",
            background: "transparent",
            color: "var(--dsw-alias-label-primary)",
            fontSize: 12,
            cursor: "pointer"
          }
        },
        label
      );
    }
    function PanelIcon({ size }) {
      return /* @__PURE__ */ import_react.default.createElement("svg", { viewBox: "0 0 36 36", width: size || 20, height: size || 20, "aria-hidden": "true", style: { display: "block", overflow: "visible" } }, /* @__PURE__ */ import_react.default.createElement("rect", { x: "5", y: "5", width: "26", height: "26", rx: "5", fill: "none", stroke: "currentColor", strokeWidth: "1.6", opacity: "0.9" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M10 13 H26", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", opacity: "0.75" }), /* @__PURE__ */ import_react.default.createElement("rect", { x: "10", y: "17", width: "6", height: "5", rx: "1.2", fill: "none", stroke: "currentColor", strokeWidth: "1.4" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M20 18.2 H26", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M20 21 H24", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", opacity: "0.65" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M10 27 H26", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", opacity: "0.55" }));
    }
    function useWide() {
      const [wide, setWide] = import_react.default.useState(() => typeof window === "undefined" ? true : window.innerWidth >= 900);
      import_react.default.useEffect(() => {
        const update = () => setWide(window.innerWidth >= 900);
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
      }, []);
      return wide;
    }
    function useFormilyState(reloadKey, formId, cwd) {
      const [state, setState] = import_react.default.useState(null);
      const [error, setError] = import_react.default.useState("");
      const last = import_react.default.useRef("");
      import_react.default.useEffect(() => {
        let alive = true;
        let timer;
        const load = async () => {
          try {
            const params = [];
            if (formId) params.push(`id=${encodeURIComponent(formId)}`);
            if (cwd) params.push(`cwd=${encodeURIComponent(cwd)}`);
            const query = params.length > 0 ? `?${params.join("&")}` : "";
            const response = await fetch(`/formily-studio/state${query}`, { cache: "no-store", headers: { accept: "application/json" } });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            if (!alive) return;
            const serialized = JSON.stringify(data);
            if (serialized !== last.current) {
              last.current = serialized;
              setState(data);
            }
            setError("");
          } catch (failure) {
            if (!alive) return;
            setError(String(failure?.message || failure));
          }
          if (alive) timer = setTimeout(load, 2500);
        };
        load();
        return () => {
          alive = false;
          if (timer) clearTimeout(timer);
        };
      }, [reloadKey, formId, cwd]);
      return { state, error };
    }
    function EmptyState({ error, onReload, t }) {
      return /* @__PURE__ */ import_react.default.createElement("div", { style: { display: "flex", flexDirection: "column", alignItems: "flex-start", justifyContent: "center", flex: 1, minHeight: 0, padding: "40px 28px", color: "var(--dsw-alias-label-secondary)" } }, /* @__PURE__ */ import_react.default.createElement("div", { style: { marginBottom: 14, color: "var(--dsw-alias-label-tertiary)" } }, /* @__PURE__ */ import_react.default.createElement(PanelIcon, { size: 44 })), /* @__PURE__ */ import_react.default.createElement("h2", { style: { margin: "0 0 6px", fontSize: 16, fontWeight: 500, color: "var(--dsw-alias-label-primary)" } }, t("emptyTitle")), error ? /* @__PURE__ */ import_react.default.createElement("p", { style: { margin: "0 0 10px", maxWidth: 520, fontSize: 12, lineHeight: "19px", color: "var(--dsw-alias-state-error-primary)" } }, t("error"), " ", error) : null, /* @__PURE__ */ import_react.default.createElement("p", { style: { margin: "0 0 8px", maxWidth: 520, fontSize: 13, lineHeight: "20px" } }, t("emptyBody")), /* @__PURE__ */ import_react.default.createElement("p", { style: { margin: "0 0 16px", maxWidth: 560, fontSize: 12, lineHeight: "19px", color: "var(--dsw-alias-label-tertiary)" } }, t("emptyExample")), /* @__PURE__ */ import_react.default.createElement(ToolbarButton, { label: t("refresh"), onClick: onReload }));
    }
    function LoadingState({ t }) {
      return /* @__PURE__ */ import_react.default.createElement(
        "div",
        {
          role: "status",
          "aria-label": t("loading"),
          style: { display: "flex", flex: 1, alignItems: "center", justifyContent: "center", color: "var(--dsw-alias-label-tertiary)" }
        },
        /* @__PURE__ */ import_react.default.createElement("svg", { width: "18", height: "18", viewBox: "0 0 18 18", "aria-hidden": "true" }, /* @__PURE__ */ import_react.default.createElement("circle", { cx: "9", cy: "9", r: "7", fill: "none", stroke: "currentColor", strokeWidth: "1.5", opacity: "0.25" }), /* @__PURE__ */ import_react.default.createElement("path", { d: "M9 2 A7 7 0 0 1 16 9", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round" }, /* @__PURE__ */ import_react.default.createElement("animateTransform", { attributeName: "transform", type: "rotate", from: "0 9 9", to: "360 9 9", dur: "0.9s", repeatCount: "indefinite" })))
      );
    }
    var DESIGNER_ROOT = "/formily-studio/designer";
    var DESIGNER_APP_ID = "formily-designer-app";
    var DESIGNER_STORAGE_KEY = "formily-schema";
    var DESIGNER_THEME = `
    #formily-designer-app {
      position: relative;
      width: 100%;
      height: 100%;
      min-height: 0;
      overflow: hidden;
    }
    #formily-designer-app .dn-main-panel-container.root.fixed {
      position: absolute;
      inset: 0;
      z-index: auto;
    }
    #formily-designer-app .dn-main-panel-header {
      display: none;
    }
    #formily-designer-app.formily-preview-only .dn-composite-panel,
    #formily-designer-app.formily-preview-only .dn-settings-panel,
    #formily-designer-app.formily-preview-only .dn-toolbar-panel {
      display: none;
    }
    #formily-designer-app.formily-preview-only .dn-workspace-panel {
      flex: 1;
      width: 100%;
    }
    `;
    function createDesignerController() {
      const listeners = /* @__PURE__ */ new Set();
      const api = {
        status: { kind: "idle", message: "" },
        container: null,
        app: null,
        engine: null,
        toSchema: null,
        toTree: null,
        setLanguageFn: null,
        getLanguageFn: null,
        styleLink: null,
        themeStyle: null,
        importPromise: null,
        loaded: false,
        disposed: false,
        detachRequested: false,
        formId: "",
        formProps: {},
        cwd: "",
        loadedFormId: "",
        loadedUpdatedAt: "",
        lastLoadedSchema: null,
        apiConfig: {},
        pending: null,
        view: "DESIGNABLE",
        originalMonaco: void 0,
        monacoCaptured: false,
        saveHook: null,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        emit() {
          for (const listener of listeners) {
            try {
              listener(api.status);
            } catch (error) {
              void error;
            }
          }
        },
        setStatus(kind, message = "") {
          api.status = { kind, message, at: Date.now() };
          api.emit();
        },
        ensureContainer() {
          if (api.container === null) {
            const container = document.createElement("div");
            container.id = DESIGNER_APP_ID;
            container.style.width = "100%";
            container.style.height = "100%";
            container.style.minHeight = "0";
            container.style.overflow = "hidden";
            api.container = container;
          }
          return api.container;
        },
        injectStyles() {
          if (api.styleLink === null) {
            const existingLink = document.querySelector('link[data-formily-designer="style"]');
            if (existingLink !== null) {
              api.styleLink = existingLink;
            } else {
              const link = document.createElement("link");
              link.rel = "stylesheet";
              link.href = `${DESIGNER_ROOT}/assets/designer.css`;
              link.dataset.formilyDesigner = "style";
              document.head.appendChild(link);
              api.styleLink = link;
            }
          }
          if (api.themeStyle === null) {
            const existingStyle = document.querySelector('style[data-formily-designer="theme"]');
            if (existingStyle !== null) {
              api.themeStyle = existingStyle;
            } else {
              const style = document.createElement("style");
              style.dataset.formilyDesigner = "theme";
              style.textContent = DESIGNER_THEME;
              document.head.appendChild(style);
              api.themeStyle = style;
            }
          }
        },
        removeStyles() {
          api.styleLink?.remove();
          api.themeStyle?.remove();
          api.styleLink = null;
          api.themeStyle = null;
        },
        setupMonacoEnvironment() {
          if (!api.monacoCaptured) {
            api.originalMonaco = window.MonacoEnvironment;
            api.monacoCaptured = true;
          }
          const original = window.MonacoEnvironment;
          window.MonacoEnvironment = {
            ...original && typeof original === "object" ? original : {},
            globalAPI: false,
            getWorkerUrl(moduleId, label) {
              return label === "json" ? `${DESIGNER_ROOT}/monacoeditorwork/json.worker.bundle.js` : `${DESIGNER_ROOT}/monacoeditorwork/editor.worker.bundle.js`;
            }
          };
        },
        restoreMonacoEnvironment() {
          if (!api.monacoCaptured) return;
          if (api.originalMonaco === void 0) delete window.MonacoEnvironment;
          else window.MonacoEnvironment = api.originalMonaco;
          api.originalMonaco = void 0;
          api.monacoCaptured = false;
        },
        async request(options = {}) {
          const config = isRecord(api.apiConfig) ? api.apiConfig : {};
          const baseUrl = typeof config.baseUrl === "string" ? config.baseUrl : "";
          let path = typeof options.path === "string" ? options.path : "";
          for (const [key, value] of Object.entries(isRecord(options.params) ? options.params : {})) {
            if (value !== void 0 && value !== null) path = path.replaceAll(`{${key}}`, encodeURIComponent(String(value)));
          }
          const url = new URL(path, baseUrl || window.location.origin);
          for (const [key, value] of Object.entries(isRecord(options.query) ? options.query : {})) {
            if (value !== void 0 && value !== null) url.searchParams.set(key, String(value));
          }
          const method = typeof options.method === "string" ? options.method.toUpperCase() : "GET";
          const headers = {
            ...isRecord(config.headers) ? config.headers : {},
            ...isRecord(options.headers) ? options.headers : {}
          };
          const init = { method, headers };
          if (options.body !== void 0) {
            if (!Object.keys(headers).some((key) => key.toLowerCase() === "content-type")) headers["Content-Type"] = "application/json";
            init.body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
          }
          const response = await fetch(url, init);
          if (!response.ok) {
            let detail = "";
            try {
              detail = await response.text();
            } catch (error) {
              void error;
            }
            throw new Error(`API ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
          }
          const contentType = response.headers.get("content-type") || "";
          return contentType.includes("application/json") ? response.json() : response.text();
        },
        installSaveHook() {
          api.saveHook = (payload) => {
            void api.saveFromDesigner(payload);
          };
          window.__FORMILY_DESIGNER_SAVE__ = api.saveHook;
        },
        removeSaveHook() {
          if (api.saveHook !== null && window.__FORMILY_DESIGNER_SAVE__ === api.saveHook) {
            delete window.__FORMILY_DESIGNER_SAVE__;
          }
          api.saveHook = null;
        },
        storageValue(schema, formProps) {
          return JSON.stringify({ form: formProps ?? {}, schema });
        },
        loadSchema(schema, formProps, updatedAt, initialValues = {}, apiConfig = {}) {
          if (!api.loaded || api.engine === null || api.toTree === null) return;
          api.apiConfig = isRecord(apiConfig) ? apiConfig : {};
          const form = { ...isRecord(formProps) ? formProps : {} };
          if (isRecord(initialValues)) form.initialValues = initialValues;
          api.engine.setCurrentTree(api.toTree({ form, schema }));
          api.lastLoadedSchema = JSON.parse(JSON.stringify(api.toSchema(api.engine.getCurrentTree()).schema));
          api.loadedUpdatedAt = updatedAt ?? "";
          try {
            localStorage.setItem(DESIGNER_STORAGE_KEY, api.storageValue(schema, form));
          } catch (error) {
            void error;
          }
        },
        setView(view) {
          api.view = view;
          if (api.container !== null) api.container.classList.toggle("formily-preview-only", view === "PREVIEW");
          if (api.engine !== null && api.engine.workbench) api.engine.workbench.type = view;
        },
        applyPending() {
          if (!api.loaded || api.pending === null) return;
          const pending = api.pending;
          api.pending = null;
          api.loadSchema(pending.schema, pending.formProps, pending.updatedAt, pending.initialValues, pending.apiConfig);
          api.loadedFormId = pending.formId;
        },
        adoptExisting() {
          if (api.loaded) return true;
          const node = document.querySelector("#formily-designer-app");
          const existing = window.__FORMILY_DESIGNER__ ?? node?.__FORMILY_DESIGNER__;
          if (existing && !existing.container) existing.container = node ?? void 0;
          if (existing && !window.__FORMILY_DESIGNER__) window.__FORMILY_DESIGNER__ = existing;
          if (!existing || !existing.app || !existing.engine || !existing.container) return false;
          if (!existing.container._vnode) return false;
          if (typeof existing.toSchema !== "function" || typeof existing.toTree !== "function") return false;
          api.app = existing.app;
          api.engine = existing.engine;
          api.toSchema = existing.toSchema;
          api.toTree = existing.toTree;
          api.setLanguageFn = typeof existing.setLanguage === "function" ? existing.setLanguage : null;
          api.getLanguageFn = typeof existing.getLanguage === "function" ? existing.getLanguage : null;
          api.container = existing.container;
          api.loaded = true;
          api.injectStyles();
          api.setupMonacoEnvironment();
          api.installSaveHook();
          existing.request = (options) => api.request(options);
          return true;
        },
        ensureApp() {
          if (api.loaded) return Promise.resolve();
          if (api.importPromise !== null) return api.importPromise;
          api.importPromise = (async () => {
            if (api.disposed) return;
            api.injectStyles();
            api.setupMonacoEnvironment();
            api.installSaveHook();
            if (api.pending !== null) {
              try {
                localStorage.setItem(DESIGNER_STORAGE_KEY, api.storageValue(api.pending.schema, api.pending.formProps));
              } catch (error) {
                void error;
              }
            }
            await import(`${DESIGNER_ROOT}/assets/designer.js`);
            const readExposed = () => api.container?.__FORMILY_DESIGNER__ ?? window.__FORMILY_DESIGNER__;
            const exposed = readExposed();
            if (!exposed || !exposed.engine || typeof exposed.toSchema !== "function" || typeof exposed.toTree !== "function") {
              throw new Error("the embedded Formily designer did not expose its engine; refresh the page to reload it");
            }
            exposed.container = api.container;
            api.app = exposed.app;
            api.engine = exposed.engine;
            api.toSchema = exposed.toSchema;
            api.toTree = exposed.toTree;
            api.setLanguageFn = typeof exposed.setLanguage === "function" ? exposed.setLanguage : null;
            api.getLanguageFn = typeof exposed.getLanguage === "function" ? exposed.getLanguage : null;
            api.loaded = true;
            exposed.request = (options) => api.request(options);
            if (!window.__FORMILY_DESIGNER__) window.__FORMILY_DESIGNER__ = exposed;
            api.applyPending();
            api.setView(api.view);
            api.setStatus("idle");
            api.emit();
            if (api.detachRequested || api.disposed) {
              api.container?.remove();
              api.detachRequested = false;
            }
          })().catch((error) => {
            api.importPromise = null;
            api.setStatus("load-error", String(error?.message || error));
            throw error;
          });
          return api.importPromise;
        },
        attach(host, schema, formId, formProps, cwd, view = "DESIGNABLE", updatedAt = "", initialValues = {}, apiConfig = {}) {
          if (api.disposed) return;
          api.formId = formId;
          api.formProps = formProps ?? {};
          api.cwd = cwd ?? "";
          api.view = view;
          api.adoptExisting();
          const container = api.ensureContainer();
          container.classList.toggle("formily-preview-only", view === "PREVIEW");
          if (container.parentElement !== host) host.appendChild(container);
          api.detachRequested = false;
          if (api.loaded) {
            if (api.loadedFormId !== formId) {
              api.loadSchema(schema, formProps, updatedAt, initialValues, apiConfig);
              api.loadedFormId = formId;
              api.setStatus("idle");
            }
            api.setView(view);
          } else {
            api.pending = { schema, formProps, formId, updatedAt, initialValues, apiConfig };
          }
          api.ensureApp().catch((error) => {
            void error;
          });
        },
        detach() {
          if (api.container === null) return;
          if (api.loaded) api.container.remove();
          else api.detachRequested = true;
        },
        reload(schema, formId, formProps, updatedAt = "", initialValues = {}, apiConfig = {}) {
          api.formId = formId;
          api.formProps = formProps ?? {};
          api.adoptExisting();
          if (api.loaded) {
            api.loadSchema(schema, formProps, updatedAt, initialValues, apiConfig);
            api.loadedFormId = formId;
            api.setStatus("idle");
          } else {
            api.pending = { schema, formProps, formId, updatedAt, initialValues, apiConfig };
            try {
              localStorage.setItem(DESIGNER_STORAGE_KEY, api.storageValue(schema, formProps));
            } catch (error) {
              void error;
            }
          }
        },
        sync(schema, formId, formProps, updatedAt, initialValues = {}, apiConfig = {}) {
          if (!api.loaded) {
            api.adoptExisting();
            if (!api.loaded) return false;
          }
          if (api.loadedFormId !== formId) return false;
          if (updatedAt === api.loadedUpdatedAt) return false;
          const current = api.toSchema(api.engine.getCurrentTree()).schema;
          const dirty = api.lastLoadedSchema !== null && JSON.stringify(current) !== JSON.stringify(api.lastLoadedSchema);
          if (dirty) {
            api.setStatus("stale", "");
            return false;
          }
          api.loadSchema(schema, formProps, updatedAt, initialValues, apiConfig);
          api.loadedFormId = formId;
          api.setStatus("idle");
          return true;
        },
        setLanguage(language) {
          if (typeof api.setLanguageFn === "function") api.setLanguageFn(language);
        },
        getLanguage() {
          if (typeof api.getLanguageFn !== "function") return "zh-cn";
          try {
            return String(api.getLanguageFn()).toLowerCase();
          } catch (error) {
            void error;
            return "zh-cn";
          }
        },
        saveCurrent() {
          if (!api.loaded || api.engine === null || api.toSchema === null) {
            api.setStatus("error", "the designer is not ready");
            return Promise.resolve();
          }
          const result = api.toSchema(api.engine.getCurrentTree());
          try {
            localStorage.setItem(DESIGNER_STORAGE_KEY, JSON.stringify(result));
          } catch (error) {
            void error;
          }
          return api.saveToWorkspace(result.schema, result.form ?? {});
        },
        async saveFromDesigner(payload) {
          let parsed;
          try {
            parsed = typeof payload === "string" ? JSON.parse(payload) : payload;
          } catch (error) {
            void error;
            api.setStatus("error", "the designer produced invalid schema JSON");
            return;
          }
          if (!parsed || typeof parsed !== "object" || !parsed.schema) {
            api.setStatus("error", "the designer produced no schema");
            return;
          }
          await api.saveToWorkspace(parsed.schema, parsed.form ?? {});
        },
        async saveToWorkspace(schema, formProps) {
          if (api.formId === "") {
            api.setStatus("error", "no form is selected");
            return;
          }
          api.setStatus("saving");
          try {
            const query = api.cwd === "" ? "" : `?cwd=${encodeURIComponent(api.cwd)}`;
            const form = isRecord(formProps) ? formProps : {};
            const { initialValues, ...cleanFormProps } = form;
            const body = { id: api.formId, schema, formProps: cleanFormProps };
            if (isRecord(initialValues)) body.initialValues = initialValues;
            const response = await fetch(`/formily-studio/save${query}`, {
              method: "POST",
              headers: { "Content-Type": "application/json", accept: "application/json" },
              body: JSON.stringify(body)
            });
            let data = {};
            try {
              data = await response.json();
            } catch (error) {
              void error;
            }
            if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
            api.lastLoadedSchema = JSON.parse(JSON.stringify(schema));
            api.loadedUpdatedAt = typeof data.updatedAt === "string" ? data.updatedAt : api.loadedUpdatedAt;
            api.setStatus("saved");
          } catch (error) {
            api.setStatus("error", String(error?.message || error));
          }
        },
        dispose() {
          api.disposed = true;
          api.container?.remove();
          api.removeSaveHook();
          api.restoreMonacoEnvironment();
          api.container = null;
          api.app = null;
          api.engine = null;
          listeners.clear();
        }
      };
      return api;
    }
    function Page(props) {
      const t = props.t;
      const designer = props.designer;
      const wide = useWide();
      const useSessions = props.useSessions;
      const cwdFromSessions = typeof useSessions === "function" ? useSessions((state2) => {
        const rows = Object.values(state2.byId || {});
        const current = rows.find((row) => (row.retainedBy && row.retainedBy.mainView || 0) > 0);
        return current && typeof current.cwd === "string" ? current.cwd : "";
      }) : "";
      const cwd = typeof props.cwd === "string" ? props.cwd : cwdFromSessions;
      const [reloadKey, setReloadKey] = import_react.default.useState(0);
      const [formId, setFormId] = import_react.default.useState("");
      const [designerStatus, setDesignerStatus] = import_react.default.useState(() => designer?.status ?? { kind: "idle", message: "" });
      const [designerLanguage, setDesignerLanguage] = import_react.default.useState("zh-cn");
      const designerHostRef = import_react.default.useRef(null);
      const { state, error } = useFormilyState(reloadKey, formId, cwd);
      const active = state && state.active;
      const onReload = () => setReloadKey((value) => value + 1);
      import_react.default.useEffect(() => {
        if (!designer) return void 0;
        const update = (status) => {
          setDesignerStatus(status);
          if (typeof designer.getLanguage === "function") {
            const language = designer.getLanguage();
            if (typeof language === "string" && language !== "") setDesignerLanguage(language);
          }
        };
        setDesignerStatus(designer.status);
        if (typeof designer.getLanguage === "function") setDesignerLanguage(designer.getLanguage());
        return designer.subscribe(update);
      }, [designer]);
      import_react.default.useEffect(() => {
        if (!active || !designer) return void 0;
        const host = designerHostRef.current;
        if (!host) return void 0;
        designer.attach(host, active.schema, active.id, active.formProps ?? {}, cwd, "DESIGNABLE", active.updatedAt, active.initialValues ?? {}, active.api ?? {});
        return () => designer.detach();
      }, [active?.id, cwd, designer]);
      import_react.default.useEffect(() => {
        if (!active || !designer) return;
        designer.sync(active.schema, active.id, active.formProps ?? {}, active.updatedAt, active.initialValues ?? {}, active.api ?? {});
      }, [active?.updatedAt, active?.id, cwd, designer]);
      if (!active && state === null && error === "") {
        return /* @__PURE__ */ import_react.default.createElement("div", { style: pageStyles }, /* @__PURE__ */ import_react.default.createElement(LoadingState, { t }));
      }
      if (!active) {
        return /* @__PURE__ */ import_react.default.createElement("div", { style: pageStyles }, /* @__PURE__ */ import_react.default.createElement(EmptyState, { error, onReload, t }));
      }
      const statusColor = designerStatus.kind === "error" || designerStatus.kind === "load-error" ? "var(--dsw-alias-state-error-primary)" : designerStatus.kind === "stale" ? "var(--dsw-alias-state-warn-primary)" : designerStatus.kind === "saved" ? "var(--dsw-alias-state-success-primary)" : "var(--dsw-alias-label-tertiary)";
      const statusText = designerStatus.kind === "saving" ? t("saving") : designerStatus.kind === "saved" ? t("saved") : designerStatus.kind === "stale" ? t("workspaceChanged") : designerStatus.kind === "load-error" ? `${t("designerError")}${designerStatus.message ? `: ${designerStatus.message}` : ""}` : designerStatus.kind === "error" ? `${t("saveFailed")}${designerStatus.message ? `: ${designerStatus.message}` : ""}` : "";
      return /* @__PURE__ */ import_react.default.createElement("div", { style: pageStyles }, /* @__PURE__ */ import_react.default.createElement("header", { style: { flex: "none", padding: wide ? "12px 16px 8px" : "10px 10px 8px", borderBottom: "1px solid var(--dsw-alias-border-l1)" } }, /* @__PURE__ */ import_react.default.createElement("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 } }, /* @__PURE__ */ import_react.default.createElement("h1", { style: { margin: 0, flex: 1, minWidth: 120, fontSize: 16, lineHeight: "22px", fontWeight: 500 } }, active.name), state.forms.length > 1 ? /* @__PURE__ */ import_react.default.createElement(
        "select",
        {
          value: active.id,
          onChange: (event) => setFormId(event.target.value),
          title: t("form"),
          style: { height: 26, borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-2)", color: "var(--dsw-alias-label-primary)", fontSize: 12 }
        },
        state.forms.map((form) => /* @__PURE__ */ import_react.default.createElement("option", { key: form.id, value: form.id }, `${form.name} (${form.id})`))
      ) : null, /* @__PURE__ */ import_react.default.createElement("span", { style: { flex: 1 } }), /* @__PURE__ */ import_react.default.createElement(
        "select",
        {
          value: designerLanguage,
          onChange: (event) => {
            const language = event.target.value;
            setDesignerLanguage(language);
            if (designer) designer.setLanguage(language);
          },
          title: t("designer"),
          style: { height: 26, borderRadius: 6, border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-layer-2)", color: "var(--dsw-alias-label-primary)", fontSize: 12 }
        },
        /* @__PURE__ */ import_react.default.createElement("option", { value: "zh-cn" }, t("languageZh")),
        /* @__PURE__ */ import_react.default.createElement("option", { value: "en-us" }, t("languageEn"))
      ), /* @__PURE__ */ import_react.default.createElement(ToolbarButton, { label: t("saveDesigner"), onClick: () => {
        if (designer) void designer.saveCurrent();
      } }), /* @__PURE__ */ import_react.default.createElement(ToolbarButton, { label: t("publishDesigner"), onClick: () => {
        if (designer) void designer.saveCurrent();
      } }), /* @__PURE__ */ import_react.default.createElement(ToolbarButton, { label: t("reloadDesigner"), onClick: () => {
        if (designer) designer.reload(active.schema, active.id, active.formProps ?? {}, active.updatedAt, active.initialValues ?? {}, active.api ?? {});
      } })), statusText !== "" ? /* @__PURE__ */ import_react.default.createElement("div", { style: { marginTop: 6, fontSize: 11, lineHeight: "16px", color: statusColor } }, statusText) : null), /* @__PURE__ */ import_react.default.createElement("div", { style: { flex: 1, minHeight: 0, overflow: "hidden" } }, /* @__PURE__ */ import_react.default.createElement("div", { ref: designerHostRef, style: { width: "100%", height: "100%", minHeight: 0 } })));
    }
    var inject = ["slots"];
    function apply(ctx) {
      const designer = createDesignerController();
      ctx.effect(() => () => designer.dispose(), "formily-studio: designer");
      const locale = ctx.get("locale");
      let t = (key) => ZH[key] ?? EN[key] ?? key;
      if (locale) {
        ctx.effect(() => locale.register(NS, "en", EN), "formily-studio: en dictionary");
        ctx.effect(() => locale.register(NS, "zh", ZH), "formily-studio: zh dictionary");
        t = locale.bind(NS);
      }
      let nativeDispose = null;
      ctx.inject(["sidebarRightTabs"], (rightCtx) => {
        if (ctx.get("betterSidebar") !== void 0) return;
        const disposeType = rightCtx.effect(() => rightCtx.sidebarRightTabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          title: () => t("panel"),
          guide: [{
            id: TAB_KIND,
            order: 40,
            title: () => t("panel"),
            description: () => t("subtitle"),
            icon: PanelIcon
          }]
        }), "formily-studio: right tab");
        const disposeBody = rightCtx.effect(() => rightCtx.slots.inject("sidebar.right.pane.tab", () => rightCtx.slots.register({
          name: "sidebar.right.pane.tab",
          key: TAB_ID,
          locale: NS,
          inject: () => ({ designer })
        }, Page)), "formily-studio: right tab body");
        nativeDispose = () => {
          disposeType();
          disposeBody();
        };
        rightCtx.effect(() => () => {
          nativeDispose = null;
        }, "formily-studio: native fallback state");
      });
      ctx.inject(["betterSidebar"], (betterCtx) => {
        if (nativeDispose !== null) {
          nativeDispose();
          nativeDispose = null;
        }
        betterCtx.effect(() => betterCtx.betterSidebar.registerTab({
          id: TAB_ID,
          title: () => t("panel"),
          description: () => t("subtitle"),
          icon: (size) => import_react.default.createElement(PanelIcon, { size }),
          order: 40,
          single: true,
          component: ({ scope }) => import_react.default.createElement(Page, { t, designer, cwd: scope?.cwd ?? "" })
        }), "formily-studio: better-sidebar tab");
      });
    }
    return module.exports
  },
})
