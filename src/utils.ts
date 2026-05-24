import { Message, ChatParameters } from "./types";

// Fetch backend health (Express server and Ollama proxy)
export async function fetchHealth() {
  const res = await fetch("/api/health");
  if (!res.ok) {
    throw new Error(`Failed to get health status: ${res.statusText}`);
  }
  return res.json();
}

// Fetch proxy configuration parameters
export async function fetchConfig() {
  const res = await fetch("/api/config");
  if (!res.ok) {
    throw new Error(`Failed to get config metadata: ${res.statusText}`);
  }
  return res.json();
}

// Fetch OpenAI formatted models
export async function fetchModels() {
  const res = await fetch("/api/v1/models");
  if (!res.ok) {
    throw new Error(`Failed to get models (v1): ${res.statusText}`);
  }
  return res.json();
}

// Fetch Ollama direct format models
export async function fetchModelsDirect() {
  const res = await fetch("/api/models");
  if (!res.ok) {
    throw new Error(`Failed to get models: ${res.statusText}`);
  }
  return res.json();
}

// Stream or fetch completions with full abort control & error handler
export async function sendChatMessage(
  messages: { role: string; content: string }[],
  model: string,
  params: ChatParameters,
  onChunk: (chunk: string) => void,
  onDone: () => void,
  onError: (err: Error) => void,
  signal?: AbortSignal
) {
  try {
    const formattedMessages = [
      ...(params.system_prompt ? [{ role: "system", content: params.system_prompt }] : []),
      ...messages,
    ];

    const res = await fetch("/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: formattedMessages,
        temperature: params.temperature,
        top_p: params.top_p,
        max_tokens: params.max_tokens,
        stream: params.stream,
      }),
      signal,
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || `Server Error ${res.status}: ${res.statusText}`);
    }

    if (params.stream) {
      if (!res.body) {
        throw new Error("ReadableStream response body is not available in the workspace browser profile.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        
        // Keep the last potentially incomplete line in the buffer
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          if (trimmed === "data: [DONE]") continue;

          if (trimmed.startsWith("data: ")) {
            try {
              const jsonStr = trimmed.substring(5).trim(); // Remove "data:" prefix
              const parsed = JSON.parse(jsonStr);
              const delta = parsed.choices?.[0]?.delta?.content || "";
              if (delta) {
                onChunk(delta);
              }
            } catch (e) {
              console.warn("Could not process stream segment parser detail:", trimmed, e);
            }
          }
        }
      }

      // Read remaining buffers
      if (buffer && buffer.startsWith("data: ")) {
        try {
          const jsonStr = buffer.substring(5).trim();
          if (jsonStr !== "[DONE]") {
            const parsed = JSON.parse(jsonStr);
            const delta = parsed.choices?.[0]?.delta?.content || "";
            if (delta) onChunk(delta);
          }
        } catch (e) {
          // Ignore parse errors on terminal cleanups
        }
      }

      onDone();
    } else {
      const data = await res.json();
      const content = data.choices?.[0]?.message?.content || "";
      onChunk(content);
      onDone();
    }
  } catch (err: any) {
    if (err.name === "AbortError") {
      return; // Gracefully handle standard request terminations
    }
    onError(err);
  }
}
