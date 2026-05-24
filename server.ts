import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";

async function startServer() {
  const app = express();
  const PORT = 3000;
  const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:8000";

  // Use Express JSON middleware for POST requests
  app.use(express.json());

  // --- API Proxy Routes ---

  // Health check - checks both our Express server and the backend Ollama server
  app.get("/api/health", async (req, res) => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000); // 2-second timeout

      const response = await fetch(`${OLLAMA_URL}/health`, { signal: controller.signal });
      clearTimeout(timeoutId);

      let details = {};
      try {
        details = await response.json();
      } catch (e) {
        details = { status: response.statusText };
      }

      res.json({
        status: "ok",
        ollama_server: "connected",
        details
      });
    } catch (err: any) {
      res.json({
        status: "ok",
        ollama_server: "disconnected",
        error: err.name === "AbortError" ? "Timeout waiting for local Ollama proxy" : err.message
      });
    }
  });

  // Get Server Configuration
  app.get("/api/config", async (req, res) => {
    try {
      const response = await fetch(`${OLLAMA_URL}/config`);
      const data = await response.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch server config", details: err.message });
    }
  });

  // List Models (Ollama Free direct format)
  app.get("/api/models", async (req, res) => {
    try {
      const response = await fetch(`${OLLAMA_URL}/models`);
      const data = await response.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch models", details: err.message });
    }
  });

  // List Models (OpenAI compatible format)
  app.get("/api/v1/models", async (req, res) => {
    try {
      const response = await fetch(`${OLLAMA_URL}/v1/models`);
      const data = await response.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch OpenAI-compatible models", details: err.message });
    }
  });

  // Chat Completions (OpenAI compatible formats)
  app.post("/api/v1/chat/completions", async (req, res) => {
    try {
      const response = await fetch(`${OLLAMA_URL}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(req.body),
      });

      if (!response.ok) {
        const errorText = await response.text();
        return res.status(response.status).send(errorText);
      }

      // Handle streaming if requested or returned
      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("text/event-stream") || req.body.stream === true) {
        res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.setHeader("Transfer-Encoding", "chunked");

        if (response.body) {
          const reader = response.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(value);
          }
        }
        res.end();
      } else {
        const data = await response.json();
        res.json(data);
      }
    } catch (err: any) {
      console.error("Error redirecting chat completions:", err);
      res.status(500).json({ error: "Error communicating with Ollama server", details: err.message });
    }
  });

  // --- Vite Asset / SPA Middleware ---

  if (process.env.NODE_ENV !== "production") {
    // Vite Dev Server middleware mode
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Production static serving
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "127.0.0.1", () => {
    console.log(`Express node server listening on http://127.0.0.1:${PORT}`);
  });
}

startServer();
