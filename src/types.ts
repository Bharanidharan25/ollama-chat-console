export interface Message {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  model?: string;
  timestamp: string;
}

export interface Model {
  id: string;
  object: "model";
  created?: number;
  owned_by?: string;
}

export interface OllamaModelDirect {
  name: string;
  modified_at: string;
  size: number;
  digest: string;
  details?: {
    format: string;
    family: string;
    families: string[] | null;
    parameter_size: string;
    quantization_level: string;
  };
}

export interface ServerConfig {
  default_model?: string;
  server_url?: string;
  endpoints?: string[];
  [key: string]: any;
}

export interface ServerHealth {
  status: "ok" | "error";
  ollama_server: "connected" | "disconnected" | "checking";
  details?: any;
  error?: string;
}

export interface ChatParameters {
  temperature: number;
  max_tokens: number;
  top_p: number;
  stream: boolean;
  system_prompt: string;
}
