import React, { useState, useEffect, useRef } from "react";
import {
  MessageSquare,
  Send,
  Trash2,
  Cpu,
  Server,
  AlertCircle,
  CheckCircle2,
  Sliders,
  Sparkles,
  Square,
  Play,
  RotateCcw,
  Plus,
  HelpCircle,
  HelpCircle as QuestionIcon,
  ChevronRight,
  Terminal,
  Moon,
  Info
} from "lucide-react";
import { Message, Model, ServerConfig, ServerHealth, ChatParameters } from "./types";
import { FormattedMessage } from "./components/FormattedMessage";
import {
  fetchHealth,
  fetchConfig,
  fetchModels,
  fetchModelsDirect,
  sendChatMessage
} from "./utils";

// Starter prompts suggestions
const STARTER_PROMPTS = [
  {
    title: "TypeScript Senior dev",
    prompt: "Write a high-performance utility in TypeScript to debounce rapid callback requests, supporting both immediate execution and generic arguments. Include extensive typings and examples.",
    icon: Terminal,
    color: "text-amber-500 bg-amber-50"
  },
  {
    title: "Explain Complex Topic",
    prompt: "Explain how large language models (LLMs) use temperature and top-p sampling to control token selection and response creativity. Use a restaurant or cooking analogy.",
    icon: Sparkles,
    color: "text-purple-500 bg-purple-50"
  },
  {
    title: "Refactor & Polish Code",
    prompt: "Review this JavaScript function for optimization and explain how to improve it:\n```js\nfunction findDuplicates(arr) {\n  let dups = [];\n  for(let i=0; i<arr.length; i++) {\n    for(let j=i+1; j<arr.length; j++) {\n      if(arr[i] === arr[j] && !dups.includes(arr[i])) {\n         dups.push(arr[i]);\n      }\n    }\n  }\n  return dups;\n}\n```",
    icon: Cpu,
    color: "text-emerald-500 bg-emerald-50"
  }
];

export default function App() {
  // --- Persistent State hooks ---
  
  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = localStorage.getItem("ollama_chat_history");
    return saved ? JSON.parse(saved) : [];
  });

  const [parameters, setParameters] = useState<ChatParameters>(() => {
    const saved = localStorage.getItem("ollama_chat_parameters");
    return saved
      ? JSON.parse(saved)
      : {
          temperature: 0.7,
          max_tokens: 2048,
          top_p: 0.9,
          stream: true,
          system_prompt: ""
        };
  });

  const [selectedModel, setSelectedModel] = useState<string>(() => {
    const saved = localStorage.getItem("ollama_selected_model");
    return saved || "mistral:latest";
  });

  // --- Dynamic UI states ---
  const [inputText, setInputText] = useState("");
  const [models, setModels] = useState<Model[]>([]);
  const [directModels, setDirectModels] = useState<any[]>([]);
  const [showCustomModelInput, setShowCustomModelInput] = useState(false);
  const [customModelName, setCustomModelName] = useState("");
  
  const [serverConfig, setServerConfig] = useState<ServerConfig | null>(null);
  const [health, setHealth] = useState<ServerHealth>({
    status: "ok",
    ollama_server: "checking"
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [activeTab, setActiveTab] = useState<"chat" | "config" | "help">("chat");

  // Streaming specific states
  const [currentStreamingText, setCurrentStreamingText] = useState("");
  const [responseTimeSec, setResponseTimeSec] = useState<number | null>(null);

  // References
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const responseTimerRef = useRef<number | null>(null);

  // --- Sync with localStorage ---
  useEffect(() => {
    localStorage.setItem("ollama_chat_history", JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    localStorage.setItem("ollama_chat_parameters", JSON.stringify(parameters));
  }, [parameters]);

  useEffect(() => {
    localStorage.setItem("ollama_selected_model", selectedModel);
  }, [selectedModel]);

  // --- Auto scroll to bottom during chat ---
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, currentStreamingText]);

  // --- Fetch server setup ---
  const checkDiagnostics = async () => {
    setIsCheckingHealth(true);
    try {
      const healthData = await fetchHealth();
      setHealth(healthData);

      if (healthData.ollama_server === "connected") {
        // Fetch configuration
        try {
          const configData = await fetchConfig();
          setServerConfig(configData);
          if (configData.default_model && !localStorage.getItem("ollama_selected_model")) {
            setSelectedModel(configData.default_model);
          }
        } catch (e) {
          console.error("Config fetch error:", e);
        }

        // Fetch models models lists
        try {
          const v1ModelsData = await fetchModels();
          if (v1ModelsData.data) {
            setModels(v1ModelsData.data);
          }

          const directModelsData = await fetchModelsDirect();
          if (directModelsData.models) {
            setDirectModels(directModelsData.models);
          }
        } catch (e) {
          console.error("Models fetch error:", e);
        }
      } else {
        // Clear models list if server is disconnected
        setModels([]);
        setDirectModels([]);
      }
    } catch (err: any) {
      setHealth({
        status: "error",
        ollama_server: "disconnected",
        error: err.message
      });
    } finally {
      setIsCheckingHealth(false);
    }
  };

  useEffect(() => {
    checkDiagnostics();
  }, []);

  // --- Submission functions ---

  const handleSendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isGenerating) return;

    // Create unique message IDs
    const userMsgId = `msg-user-${Date.now()}`;
    const assistantMsgId = `msg-asst-${Date.now()}`;
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // 1. Add user message to array
    const userMessage: Message = {
      id: userMsgId,
      role: "user",
      content: trimmed,
      timestamp
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputText("");
    setIsGenerating(true);
    setCurrentStreamingText("");

    // Prepare message histories (only user/assistant roles parsed, excluding IDs)
    const historyPayload = [...messages, userMessage].map((m) => ({
      role: m.role,
      content: m.content
    }));

    // Setup abort controller
    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Track response clock
    const startTime = performance.now();
    let wordsCount = 0;

    await sendChatMessage(
      historyPayload,
      selectedModel,
      parameters,
      // onChunk
      (chunk) => {
        setCurrentStreamingText((prev) => prev + chunk);
      },
      // onDone
      () => {
        const endTime = performance.now();
        const duration = Number(((endTime - startTime) / 1000).toFixed(1));
        
        // Push final assistant message
        setCurrentStreamingText((finalValue) => {
          setMessages((prev) => [
            ...prev,
            {
              id: assistantMsgId,
              role: "assistant",
              content: finalValue,
              model: selectedModel,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
          ]);
          return ""; // Reset temporary visual text stream
        });

        setIsGenerating(false);
        abortControllerRef.current = null;
      },
      // onError
      (error) => {
        console.error("Streaming chat failed:", error);
        
        // Add visual error message to logs
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-error-${Date.now()}`,
            role: "assistant",
            content: `⚠️ **API Request Failed**\n\nCould not communicate with model \`${selectedModel}\` via backend proxy.\n\n**Details:** ${error.message}\n\nPlease check your model tag name and ensure the local Ollama server is running.`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);
        
        setIsGenerating(false);
        abortControllerRef.current = null;
      },
      controller.signal
    );
  };

  const stopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      
      // Keep what was streamed so far
      if (currentStreamingText) {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-asst-${Date.now()}`,
            role: "assistant",
            content: currentStreamingText + " *(Generation cancelled by user)*",
            model: selectedModel,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);
      }
      
      setIsGenerating(false);
      setCurrentStreamingText("");
      abortControllerRef.current = null;
    }
  };

  const handleClearHistory = () => {
    if (window.confirm("Are you sure you want to clear your chat history?")) {
      setMessages([]);
      setCurrentStreamingText("");
    }
  };

  const handleAddCustomModel = (e: React.FormEvent) => {
    e.preventDefault();
    const tag = customModelName.trim();
    if (tag) {
      setSelectedModel(tag);
      setCustomModelName("");
      setShowCustomModelInput(false);
    }
  };

  const handleParameterChange = <K extends keyof ChatParameters>(key: K, value: ChatParameters[K]) => {
    setParameters((prev) => ({
      ...prev,
      [key]: value
    }));
  };

  // Quick prompt triggers
  const triggerStarterPrompt = (promptText: string) => {
    setInputText(promptText);
    handleSendMessage(promptText);
  };

  return (
    <div className="flex flex-col h-screen bg-slate-50 text-slate-900 font-sans antialiased" id="ollama-workspace-root">
      
      {/* 1. Technical Header */}
      <header className="flex items-center justify-between px-6 py-4.5 bg-white border-b border-slate-200 shrink-0 shadow-xs" id="ollama-app-header">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 flex items-center justify-center rounded-xl bg-slate-950 text-white shadow-md">
            <Cpu className="w-5.5 h-5.5 text-sky-400 animate-pulse" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-950 tracking-tight flex items-center gap-2">
              Ollama Chat Console
              <span className="px-2 py-0.5 text-[10px] font-mono rounded-full bg-sky-50 text-sky-700 border border-sky-100 font-bold upper">
                Local AI Client
              </span>
            </h1>
            <p className="text-xs text-slate-500 font-medium">OpenAI-Compatible Local Host Playground</p>
          </div>
        </div>

        {/* Diagnostics & Connectivity */}
        <div className="flex items-center gap-4 text-xs">
          <div className="hidden md:flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50">
            <span className="font-mono text-slate-500 font-bold">Proxy Server:</span>
            <div className="flex items-center gap-1.5 font-semibold text-emerald-600">
              <CheckCircle2 className="w-4 h-4" />
              <span>Active</span>
            </div>
          </div>

          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border font-semibold ${
              health.ollama_server === "connected"
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : health.ollama_server === "checking"
                ? "bg-amber-50 text-amber-700 border-amber-200 animate-pulse"
                : "bg-rose-50 text-rose-700 border-rose-200"
            }`}
          >
            <Server className="w-3.5 h-3.5" />
            <span className="font-mono text-[11px] font-bold">Ollama (8000):</span>
            <div className="flex items-center gap-1">
              <span className="capitalize">{health.ollama_server}</span>
              {health.ollama_server === "disconnected" && (
                <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
              )}
            </div>
          </div>

          <button
            onClick={checkDiagnostics}
            disabled={isCheckingHealth}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 hover:text-slate-900 transition-all font-semibold disabled:opacity-60 cursor-pointer bg-white text-slate-700"
            title="Refresh connection state"
            id="btn-trigger-diagnostics"
          >
            <RotateCcw className={`w-3.5 h-3.5 ${isCheckingHealth ? "animate-spin text-sky-500" : ""}`} />
            <span>Diagnostics</span>
          </button>
        </div>
      </header>

      {/* 2. Main Workspace Layout */}
      <div className="flex flex-1 overflow-hidden" id="ollama-workspace-inner">
        
        {/* Left Side: Control Board */}
        <aside className="w-80 border-r border-slate-200 bg-white flex flex-col overflow-y-auto shrink-0 md:block hidden" id="ollama-sidebar-menu">
          
          {/* Navigation Tab toggler */}
          <div className="flex border-b border-slate-100 p-3 pb-0 bg-slate-50/50">
            <button
              onClick={() => setActiveTab("chat")}
              className={`flex-1 py-2 text-xs font-bold text-center border-b-2 transition-all ${
                activeTab === "chat"
                  ? "border-slate-900 text-slate-950 font-extrabold"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
              id="sidebar-tab-chat"
            >
              Control Center
            </button>
            <button
              onClick={() => setActiveTab("config")}
              className={`flex-1 py-2 text-xs font-bold text-center border-b-2 transition-all ${
                activeTab === "config"
                  ? "border-slate-900 text-slate-950 font-extrabold"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
              id="sidebar-tab-config"
            >
              Server Details
            </button>
            <button
              onClick={() => setActiveTab("help")}
              className={`flex-1 py-2 text-xs font-bold text-center border-b-2 transition-all ${
                activeTab === "help"
                  ? "border-slate-900 text-slate-950 font-extrabold"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
              id="sidebar-tab-help"
            >
              Setup Guide
            </button>
          </div>

          {activeTab === "chat" && (
            <div className="p-5 space-y-6">
              
              {/* Models selection section */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-slate-800 tracking-wider uppercase flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-slate-500" />
                    Target Model
                  </label>
                  <button
                    onClick={() => setShowCustomModelInput(!showCustomModelInput)}
                    className="text-[11px] text-sky-600 hover:text-sky-800 font-bold transition-colors flex items-center gap-0.5 cursor-pointer"
                    id="btn-toggle-custom-tag"
                  >
                    <Plus className="w-3 h-3" />
                    {showCustomModelInput ? "Select Existing" : "Custom Tag"}
                  </button>
                </div>

                {showCustomModelInput ? (
                  <form onSubmit={handleAddCustomModel} className="space-y-2" id="form-custom-model">
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        placeholder="e.g. gemma:2b, llama3"
                        value={customModelName}
                        onChange={(e) => setCustomModelName(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-slate-900 bg-white font-mono"
                        required
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="px-2.5 py-1.5 text-xs font-bold text-white bg-slate-950 hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
                      >
                        Use
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 font-medium tracking-normal leading-relaxed">
                      Enter any tag previously downloaded inside your local Ollama library (`ollama run tag`).
                    </p>
                  </form>
                ) : (
                  <div className="space-y-2">
                    <select
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-950 bg-white text-slate-900 font-mono font-medium shadow-2xs"
                      id="select-model-dropdown"
                    >
                      {models.length > 0 ? (
                        <optgroup label="OpenAI Format Models">
                          {models.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.id}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}

                      {directModels.length > 0 ? (
                        <optgroup label="Downloaded Ollama Models">
                          {directModels.map((m) => (
                            <option key={m.name || m.model} value={m.name || m.model}>
                              {m.name || m.model}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}

                      {!models.length && !directModels.length && (
                        <>
                          <option value="mistral:latest">mistral:latest (offline default)</option>
                          <option value="llama3:latest">llama3:latest</option>
                          <option value="gemma:2b">gemma:2b</option>
                          <option value="phi3:latest">phi3:latest</option>
                        </>
                      )}
                    </select>

                    <div className="flex items-center gap-1.5 p-2 rounded-lg bg-sky-50 border border-sky-100 text-[11px] text-sky-800">
                      <Info className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      <span className="font-medium">
                        Active Tag: <code className="font-bold underline">{selectedModel}</code>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="border-t border-slate-100 my-4" />

              {/* Advanced Parameters Section */}
              <div className="space-y-4">
                <label className="text-xs font-black text-slate-800 tracking-wider uppercase flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-slate-500" />
                  Hyperparameters
                </label>

                {/* Temperature slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-600 font-bold">Temperature</span>
                    <span className="font-mono text-slate-950 font-bold bg-slate-100 px-1.5 py-0.5 rounded text-[11px]">
                      {parameters.temperature}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.1"
                    value={parameters.temperature}
                    onChange={(e) => handleParameterChange("temperature", parseFloat(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                    <span>Deterministic</span>
                    <span>Creative</span>
                  </div>
                </div>

                {/* Top P slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-600 font-bold">Top P (Nucleus)</span>
                    <span className="font-mono text-slate-950 font-bold bg-slate-100 px-1.5 py-0.5 rounded text-[11px]">
                      {parameters.top_p}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={parameters.top_p}
                    onChange={(e) => handleParameterChange("top_p", parseFloat(e.target.value))}
                    className="w-full accent-slate-900 cursor-pointer"
                  />
                </div>

                {/* Max Tokens */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span className="text-slate-600 font-bold">Max Tokens</span>
                  </div>
                  <input
                    type="number"
                    value={parameters.max_tokens}
                    onChange={(e) => handleParameterChange("max_tokens", parseInt(e.target.value, 10) || 512)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-slate-950 font-mono text-slate-900 bg-white"
                  />
                </div>

                {/* Streaming toggle */}
                <div className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 bg-slate-50/50">
                  <div className="space-y-0.5">
                    <span className="text-xs font-bold text-slate-900">Word Streaming</span>
                    <p className="text-[10px] text-slate-500 font-medium">Auto-scroll & render chunks</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={parameters.stream}
                      onChange={(e) => handleParameterChange("stream", e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-slate-900"></div>
                  </label>
                </div>

                {/* System instructions textbox */}
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-700">System Instruction Prompt</span>
                  <textarea
                    rows={3}
                    placeholder="e.g. You are a senior coding assistant. Give direct solutions and omit verbose fluff."
                    value={parameters.system_prompt}
                    onChange={(e) => handleParameterChange("system_prompt", e.target.value)}
                    className="w-full p-2 text-xs rounded-lg border border-slate-300 focus:outline-none focus:border-slate-950 bg-white placeholder:text-slate-400 font-medium"
                  />
                </div>
              </div>

              <div className="border-t border-slate-100 my-4" />

              {/* Actions */}
              <button
                onClick={handleClearHistory}
                disabled={messages.length === 0}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 transition-all font-semibold hover:border-rose-300 bg-white disabled:opacity-50 disabled:hover:bg-white cursor-pointer"
                id="btn-clear-history"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Conversational Thread</span>
              </button>
            </div>
          )}

          {activeTab === "config" && (
            <div className="p-5 space-y-4">
              <label className="text-xs font-black text-slate-800 tracking-wider uppercase flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-slate-500" />
                Network Map Metadatas
              </label>

              {serverConfig ? (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-xs space-y-3">
                    <div className="space-y-1 border-b border-slate-200/60 pb-2">
                      <div className="text-slate-400 text-[10px] uppercase font-bold tracking-wider">Proxy Mapping</div>
                      <div className="text-slate-800 font-semibold break-all leading-relaxed">
                        /api/v1/* &rarr; http://127.0.0.1:8000/*
                      </div>
                    </div>

                    <div className="space-y-1 border-b border-slate-200/60 pb-2">
                      <div className="text-slate-400 text-[10px] uppercase font-bold tracking-wider">Default Core Model</div>
                      <div className="text-slate-800 font-semibold leading-relaxed">
                        {serverConfig.default_model || "mistral:latest"}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-slate-400 text-[10px] uppercase font-bold tracking-wider">Ollama Daemon Service</div>
                      <div className="text-slate-800 font-semibold break-all leading-relaxed">
                        {serverConfig.server_url || "http://127.0.0.1:8000"}
                      </div>
                    </div>
                  </div>

                  {directModels.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700">Storage Information</span>
                      <div className="max-h-[220px] overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                        {directModels.map((m: any, idx: number) => (
                          <div key={idx} className="p-2.5 bg-white space-y-1">
                            <div className="font-mono text-xs font-bold text-slate-800 flex items-center justify-between">
                              <span>{m.name}</span>
                              <span className="text-[10px] text-slate-400 font-normal">
                                {(m.size / (1024 * 1024 * 1024)).toFixed(2)} GB
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              Digest: <span className="font-mono">{m.digest?.substring(0, 15)}...</span>
                            </div>
                            {m.details && (
                              <div className="flex flex-wrap gap-1 mt-0.5">
                                <span className="px-1.5 py-0.5 rounded text-[9px] bg-slate-100 text-slate-600 font-medium font-mono">
                                  {m.details.parameter_size}
                                </span>
                                <span className="px-1.5 py-0.5 rounded text-[9px] bg-slate-100 text-slate-600 font-medium font-mono">
                                  {m.details.quantization_level}
                                </span>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 text-xs leading-relaxed space-y-2">
                  <AlertCircle className="w-4.5 h-4.5 text-orange-600" />
                  <p className="font-medium">
                    No active server configuration loaded. Currently using static standalone fallbacks.
                  </p>
                  <p className="font-normal text-[11px] text-orange-700">
                    Ensure your local Ollama proxy is available on port <code className="font-bold">8000</code> and tap the **Diagnostics** refresh trigger.
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === "help" && (
            <div className="p-5 space-y-4 text-xs text-slate-600 leading-relaxed">
              <div className="space-y-2">
                <span className="text-xs font-black text-slate-800 tracking-wider uppercase flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 text-slate-500" />
                  Local Connection Setup
                </span>
                <p>
                  OllamaFree is an OpenAI-compatible lightweight proxy built on Ollama. 
                  This application forwards prompt frames automatically from our Express container to your workstation.
                </p>
              </div>

              <div className="space-y-2.5 mt-4">
                <span className="text-xs font-bold text-slate-800 border-b border-slate-100 pb-1 block">
                  How to start Ollama locally:
                </span>
                <ol className="list-decimal pl-4.5 space-y-2">
                  <li>
                    Ensure Ollama is downloaded on your machine (from <a href="https://ollama.com" target="_blank" className="text-sky-600 font-semibold underline">ollama.com</a>).
                  </li>
                  <li>
                    Pull your target model. For example, run in your terminal:
                    <div className="font-mono text-[10px] p-1.5 bg-slate-900 text-slate-200 rounded mt-1 overflow-x-auto">
                      ollama pull mistral
                    </div>
                  </li>
                  <li>
                    Verify that your OllamaFree Proxy is running on port <code className="font-mono font-bold">8000</code> correctly.
                  </li>
                </ol>
              </div>

              <div className="border-t border-slate-100 my-4" />

              <div className="space-y-1.5">
                <span className="text-[11px] font-mono text-slate-400 font-bold uppercase tracking-wider">Troubleshooting API</span>
                <p>
                  If you encounter "API Request Failed" errors, check that the model tag name selected exactly matches what you have inside downloaded local models output (`ollama list`).
                </p>
              </div>
            </div>
          )}
        </aside>

        {/* Right Side: Chat Panel */}
        <main className="flex-1 flex flex-col min-w-0 bg-slate-50 relative" id="ollama-chat-feed-view">
          
          {/* Thread feed frame */}
          <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6" id="ollama-message-history">
            {messages.length === 0 ? (
              <div className="max-w-2xl mx-auto py-12 px-4 space-y-8" id="ollama-empty-stage">
                
                {/* Greeting Card */}
                <div className="text-center space-y-3.5">
                  <div className="inline-flex items-center justify-center h-12 w-12 rounded-2xl bg-slate-950 text-white shadow-lg shadow-slate-900/10">
                    <MessageSquare className="w-6 h-6 text-sky-400" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-xl font-bold tracking-tight text-slate-950">Ollama Conversation Console</h2>
                    <p className="text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
                      Interact with your locally running AI models. Submissions route dynamically through the local loopback proxy layer.
                    </p>
                  </div>
                </div>

                {/* Connection helper card (shown only if disconnected) */}
                {health.ollama_server !== "connected" && (
                  <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/50 space-y-3 shadow-xs">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <span className="text-xs font-bold text-rose-950">Ollama Proxy Server Unreachable</span>
                        <p className="text-xs text-rose-800 leading-relaxed font-normal">
                          This console expects the OllamaFree OpenAI proxy server to be available locally at <code className="font-mono bg-rose-100/60 px-1 py-0.5 rounded font-bold text-rose-900">http://127.0.0.1:8000</code>.
                        </p>
                      </div>
                    </div>
                    <div className="pl-7.5 space-y-1 text-xs text-rose-800 font-semibold">
                      <p>1. Start your local Ollama proxy server command.</p>
                      <p>2. Verify model tags in your computer terminal via <code className="font-mono bg-rose-100/60 px-1 py-0.5 rounded font-bold">ollama list</code>.</p>
                      <p>3. Tap the **Diagnostics** button at the top header to reconnect.</p>
                    </div>
                  </div>
                )}

                {/* Starter Prompts Deck */}
                <div className="space-y-3" id="starter-prompt-deck">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5 justify-center">
                    <Sparkles className="w-3.5 h-3.5 text-slate-500" />
                    Select a conversation starter
                  </h3>
                  <div className="grid grid-cols-1 gap-3.5">
                    {STARTER_PROMPTS.map((item, idx) => {
                      const IconComponent = item.icon;
                      return (
                        <button
                          key={idx}
                          onClick={() => triggerStarterPrompt(item.prompt)}
                          className="flex items-start gap-4 p-4 text-left rounded-xl border border-slate-200 bg-white hover:border-slate-400 hover:shadow-xs transition-all duration-200 group cursor-pointer"
                          id={`btn-starter-${idx}`}
                        >
                          <div className={`h-9 w-9 flex items-center justify-center rounded-lg shrink-0 mt-0.5 ${item.color}`}>
                            <IconComponent className="w-4.5 h-4.5" />
                          </div>
                          <div className="flex-1 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-950 group-hover:text-sky-700 transition-colors">
                                {item.title}
                              </span>
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                            </div>
                            <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                              {item.prompt}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

              </div>
            ) : (
              <div className="max-w-3xl mx-auto space-y-6" id="chat-conversation-container">
                {messages.map((message) => {
                  const isUser = message.role === "user";
                  return (
                    <div
                      key={message.id}
                      className={`flex gap-4 ${isUser ? "justify-end" : "justify-start"}`}
                      id={`bubble-${message.id}`}
                    >
                      {/* Avatar for AI */}
                      {!isUser && (
                        <div className="h-8.5 w-8.5 shrink-0 rounded-lg flex items-center justify-center bg-slate-900 border border-slate-800 text-white font-mono text-xs shadow-xs">
                          <Cpu className="w-4.5 h-4.5 text-sky-400" />
                        </div>
                      )}

                      <div className={`max-w-[85%] space-y-1.5`}>
                        <div
                          className={`rounded-2xl px-4 md:px-5 py-3.5 shadow-2xs ${
                            isUser
                              ? "bg-slate-950 text-white rounded-br-none"
                              : "bg-white border border-slate-200 rounded-bl-none text-slate-800"
                          }`}
                        >
                          {isUser ? (
                            <p className="text-sm whitespace-pre-wrap leading-relaxed">{message.content}</p>
                          ) : (
                            <FormattedMessage content={message.content} />
                          )}
                        </div>

                        {/* Metadata Tagline */}
                        <div className={`flex items-center gap-2 text-[10px] text-slate-400 ${isUser ? "justify-end" : "justify-start"}`}>
                          {!isUser && (
                            <>
                              <span className="font-mono bg-slate-100 hover:bg-slate-200 transition-colors text-slate-600 px-1.5 py-0.5 rounded border border-slate-200 flex items-center gap-1">
                                <Terminal className="w-2.5 h-2.5" />
                                {message.model || selectedModel}
                              </span>
                              <span>&bull;</span>
                            </>
                          )}
                          <span>{message.timestamp}</span>
                        </div>
                      </div>

                      {/* Avatar for User */}
                      {isUser && (
                        <div className="h-8.5 w-8.5 shrink-0 rounded-lg flex items-center justify-center bg-sky-600 font-bold text-white text-xs shadow-xs border border-sky-500 uppercase">
                          ME
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Simulated active streaming state chunker */}
                {isGenerating && currentStreamingText && (
                  <div className="flex gap-4 justify-start" id="bubble-generating-active">
                    <div className="h-8.5 w-8.5 shrink-0 rounded-lg flex items-center justify-center bg-slate-900 border border-slate-800 text-white font-mono text-xs animate-pulse">
                      <Cpu className="w-4.5 h-4.5 text-sky-400" />
                    </div>

                    <div className="max-w-[85%] space-y-1.5">
                      <div className="rounded-2xl px-4 md:px-5 py-3.5 bg-white border border-slate-200 rounded-bl-none shadow-2xs">
                        <FormattedMessage content={currentStreamingText} />
                        {/* Cursor Pulse Block */}
                        <span className="inline-block w-1.5 h-4 ml-1 bg-sky-500 animate-pulse align-middle" />
                      </div>

                      <div className="flex items-center gap-2 text-[10px] text-slate-400">
                        <span className="font-mono px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 flex items-center gap-1 animate-pulse">
                          <Terminal className="w-2.5 h-2.5" />
                          {selectedModel} (Streaming...)
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Waiting indicator if request launched but no chunk yet */}
                {isGenerating && !currentStreamingText && (
                  <div className="flex gap-4 justify-start" id="bubble-generating-pre-stream">
                    <div className="h-8.5 w-8.5 shrink-0 rounded-lg flex items-center justify-center bg-slate-900 border border-slate-800 text-white font-mono text-xs">
                      <Cpu className="w-4.5 h-4.5 text-sky-300 animate-spin" />
                    </div>

                    <div className="max-w-[85%] space-y-1.5">
                      <div className="rounded-2xl px-4 py-3.5 bg-white border border-slate-200 rounded-bl-none shadow-2xs flex items-center gap-2.5">
                        <div className="flex space-x-1.5">
                          <div className="w-2.5 h-2.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                          <div className="w-2.5 h-2.5 bg-slate-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                          <div className="w-2.5 h-2.5 bg-slate-400 rounded-full animate-bounce" />
                        </div>
                        <span className="text-xs text-slate-500 font-semibold">Contacting local daemon on port 8000...</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
            
            {/* Thread alignment anchor */}
            <div ref={chatBottomRef} />
          </div>

          {/* 3. Input Console Frame */}
          <div className="p-4 md:p-6 bg-white border-t border-slate-200 shrink-0" id="ollama-prompt-dock">
            <div className="max-w-3xl mx-auto space-y-2.5">
              
              {/* Form trigger panel */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage(inputText);
                }}
                className="relative rounded-2xl border border-slate-300 focus-within:border-slate-950 focus-within:ring-1 focus-within:ring-slate-950 bg-white shadow-xs overflow-hidden transition-all flex items-end p-2.5"
                id="form-prompt-input"
              >
                <textarea
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    // Send message on Enter without shift key
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage(inputText);
                    }
                  }}
                  rows={2}
                  placeholder={`Send a prompt to ${selectedModel}... (Enter to send, Shift+Enter for new line)`}
                  disabled={isGenerating && !currentStreamingText}
                  className="flex-1 min-w-0 resize-none max-h-40 px-3.5 py-3 text-sm focus:outline-none placeholder:text-slate-400 text-slate-800 bg-white"
                  autoFocus
                  required
                />

                <div className="flex items-center gap-1.5 border-l border-slate-150 pl-2.5 shrink-0">
                  {isGenerating ? (
                    <button
                      type="button"
                      onClick={stopGeneration}
                      className="px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-800 transition-all text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      id="btn-stop-stream"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!inputText.trim()}
                      className="px-4 py-2.5 rounded-xl text-white bg-slate-950 hover:bg-slate-900 focus:ring-1 focus:ring-slate-950/50 transition-all text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 disabled:hover:bg-slate-950 cursor-pointer"
                      id="btn-submit-message"
                    >
                      <span>Submit</span>
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </form>

              {/* Status and Parameters Mini-Indicator Footer */}
              <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-400 px-1 font-semibold">
                <span className="flex items-center gap-1 shrink-0 text-slate-400">
                  <Terminal className="w-3 h-3 text-slate-400" />
                  Request parameters: Temp = {parameters.temperature}, Top-P = {parameters.top_p}, Space Limit = {parameters.max_tokens}, Streaming = {parameters.stream ? "ON" : "OFF"}
                </span>

                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      if (confirm("Reset parameters to default values?")) {
                        setParameters({
                          temperature: 0.7,
                          max_tokens: 2048,
                          top_p: 0.9,
                          stream: true,
                          system_prompt: ""
                        });
                      }
                    }}
                    className="hover:text-slate-700 underline focus:outline-none cursor-pointer"
                  >
                    Reset Defaults
                  </button>
                </div>
              </div>

            </div>
          </div>

        </main>
      </div>

    </div>
  );
}
